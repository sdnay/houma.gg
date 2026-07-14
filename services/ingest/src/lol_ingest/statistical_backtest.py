from __future__ import annotations

import json
import math
import os
import shutil
import tempfile
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from typing import Literal, cast

from lol_ingest.draft_dataset import DraftDatasetRepository, DraftDatasetSpec
from lol_ingest.statistical_baseline import ALGORITHM_VERSION, ROLE_MAP, posterior_mean

BacktestStatus = Literal["passed", "failed", "insufficient_data"]
ExportStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class BacktestSpec:
    dataset: DraftDatasetSpec
    train_end: datetime
    minimum_train_observations: int = 100
    minimum_test_observations: int = 100
    calibration_bins: int = 10

    def __post_init__(self) -> None:
        if self.train_end.tzinfo is None:
            raise ValueError("Backtest train_end must include a timezone")
        if not self.dataset.date_from < self.train_end < self.dataset.date_to:
            raise ValueError("Backtest train_end must be inside the dataset interval")
        if self.minimum_train_observations <= 0 or self.minimum_test_observations <= 0:
            raise ValueError("Backtest minimum observations must be positive")
        if not 2 <= self.calibration_bins <= 50:
            raise ValueError("Backtest calibration bins must be between 2 and 50")

    @property
    def canonical_parameters(self) -> dict[str, object]:
        return {
            "algorithmVersion": ALGORITHM_VERSION,
            "calibrationBins": self.calibration_bins,
            "datasetFilters": self.dataset.canonical_filters,
            "minimumTestObservations": self.minimum_test_observations,
            "minimumTrainObservations": self.minimum_train_observations,
            "trainEnd": self.train_end.isoformat(),
        }


@dataclass(frozen=True, slots=True)
class PredictionMetrics:
    observations: int
    brier_score: float
    log_loss: float
    expected_calibration_error: float


@dataclass(frozen=True, slots=True)
class StatisticalBacktestResult:
    status: BacktestStatus
    train_observations: int
    test_observations: int
    model_metrics: PredictionMetrics | None
    baseline_metrics: PredictionMetrics | None
    source_content_sha256: str
    reason: str | None


@dataclass(frozen=True, slots=True)
class BacktestExportResult:
    status: ExportStatus
    artifact_sha256: str
    output_directory: Path
    backtest: StatisticalBacktestResult


class StatisticalBacktester:
    def evaluate(
        self,
        records: Iterable[dict[str, object]],
        spec: BacktestSpec,
    ) -> StatisticalBacktestResult:
        train_counts: dict[tuple[str, int, str], list[int]] = defaultdict(lambda: [0, 0])
        global_train = [0, 0]
        test: list[tuple[tuple[str, int, str], int]] = []
        content_hash = sha256()

        for record in records:
            content_hash.update((_canonical_json(record) + "\n").encode())
            creation = datetime.fromisoformat(str(record["gameCreation"]).replace("Z", "+00:00"))
            patch = str(record["gamePatch"])
            for team in cast(list[dict[str, object]], record["teams"]):
                outcome = int(bool(team["win"]))
                for pick in cast(list[dict[str, object]], team["picks"]):
                    role = ROLE_MAP.get(str(pick.get("teamPosition", "")))
                    if not role:
                        continue
                    key = (patch, int(cast(int, pick["championId"])), role)
                    if creation < spec.train_end:
                        train_counts[key][0] += 1
                        train_counts[key][1] += outcome
                        global_train[0] += 1
                        global_train[1] += outcome
                    else:
                        test.append((key, outcome))

        train_observations = global_train[0]
        if train_observations < spec.minimum_train_observations:
            return StatisticalBacktestResult(
                "insufficient_data", train_observations, len(test), None, None,
                content_hash.hexdigest(), "minimum_train_observations_not_met",
            )
        if len(test) < spec.minimum_test_observations:
            return StatisticalBacktestResult(
                "insufficient_data", train_observations, len(test), None, None,
                content_hash.hexdigest(), "minimum_test_observations_not_met",
            )

        fallback = posterior_mean(global_train[1], global_train[0])
        model_probabilities = [
            posterior_mean(train_counts[key][1], train_counts[key][0])
            if key in train_counts else fallback
            for key, _ in test
        ]
        outcomes = [outcome for _, outcome in test]
        baseline_probabilities = [fallback] * len(test)
        model_metrics = prediction_metrics(outcomes, model_probabilities, spec.calibration_bins)
        baseline_metrics = prediction_metrics(
            outcomes, baseline_probabilities, spec.calibration_bins
        )
        return StatisticalBacktestResult(
            "passed" if model_metrics.brier_score < baseline_metrics.brier_score else "failed",
            train_observations,
            len(test),
            model_metrics,
            baseline_metrics,
            content_hash.hexdigest(),
            None,
        )


class StatisticalBacktestService:
    def __init__(self, database_url: str, output_root: Path) -> None:
        self._repository = DraftDatasetRepository(database_url)
        self._output_root = output_root

    def run(self, spec: BacktestSpec) -> BacktestExportResult:
        backtest = StatisticalBacktester().evaluate(
            self._repository.iter_records(spec.dataset), spec
        )
        payload = {
            "schemaVersion": 1,
            "kind": "champion_role_temporal_backtest",
            "parameters": spec.canonical_parameters,
            "result": _backtest_payload(backtest),
            "modelCard": {
                "model": ALGORITHM_VERSION,
                "intendedUse": "Reference champion-role win probability baseline",
                "notIntendedFor": [
                    "causal champion strength claims",
                    "professional draft prediction without professional match data",
                    "gameplay automation",
                ],
                "dataBoundaries": {
                    "containsPlayerIdentity": False,
                    "pickOrderAvailable": False,
                    "temporalSplit": True,
                },
                "decisionRule": "model_brier_score_strictly_below_global_rate_baseline",
            },
        }
        artifact_sha256 = sha256(_canonical_json(payload).encode()).hexdigest()
        root = self._output_root / "evaluations"
        root.mkdir(parents=True, exist_ok=True)
        destination = root / artifact_sha256
        temporary = Path(tempfile.mkdtemp(prefix=".statistical-backtest-", dir=root))
        try:
            (temporary / "report.json").write_text(
                json.dumps(
                    {**payload, "artifactSha256": artifact_sha256},
                    ensure_ascii=True,
                    indent=2,
                    sort_keys=True,
                ) + "\n",
                encoding="utf-8",
            )
            if destination.exists():
                shutil.rmtree(temporary)
                status: ExportStatus = "unchanged"
            else:
                os.replace(temporary, destination)
                status = "created"
        except Exception:
            if temporary.exists():
                shutil.rmtree(temporary)
            raise
        return BacktestExportResult(status, artifact_sha256, destination, backtest)


def prediction_metrics(
    outcomes: list[int], probabilities: list[float], bins: int
) -> PredictionMetrics:
    if not outcomes or len(outcomes) != len(probabilities):
        raise ValueError("Prediction metrics require aligned non-empty observations")
    epsilon = 1e-15
    brier = sum(
        (probability - outcome) ** 2
        for outcome, probability in zip(outcomes, probabilities, strict=True)
    ) / len(outcomes)
    log_loss = -sum(
        outcome * math.log(min(max(probability, epsilon), 1 - epsilon))
        + (1 - outcome) * math.log(min(max(1 - probability, epsilon), 1 - epsilon))
        for outcome, probability in zip(outcomes, probabilities, strict=True)
    ) / len(outcomes)
    buckets: list[list[tuple[int, float]]] = [[] for _ in range(bins)]
    for outcome, probability in zip(outcomes, probabilities, strict=True):
        buckets[min(int(probability * bins), bins - 1)].append((outcome, probability))
    ece = sum(
        len(bucket) / len(outcomes)
        * abs(
            sum(probability for _, probability in bucket) / len(bucket)
            - sum(outcome for outcome, _ in bucket) / len(bucket)
        )
        for bucket in buckets
        if bucket
    )
    return PredictionMetrics(len(outcomes), brier, log_loss, ece)


def _backtest_payload(backtest: StatisticalBacktestResult) -> dict[str, object]:
    return {
        "status": backtest.status,
        "trainObservations": backtest.train_observations,
        "testObservations": backtest.test_observations,
        "modelMetrics": asdict(backtest.model_metrics) if backtest.model_metrics else None,
        "baselineMetrics": asdict(backtest.baseline_metrics)
        if backtest.baseline_metrics else None,
        "sourceContentSha256": backtest.source_content_sha256,
        "reason": backtest.reason,
    }


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
