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
from typing import Literal

from lol_ingest.draft_action_baseline import (
    DIRICHLET_ALPHA,
    DRAFT_ACTION_ALGORITHM_VERSION,
    DraftActionBaselineRepository,
    DraftActionBaselineSpec,
    DraftActionObservation,
)

EvaluationStatus = Literal["passed", "failed", "insufficient_data"]
ExportStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class DraftActionBacktestSpec:
    source: DraftActionBaselineSpec
    train_end: datetime
    minimum_train_actions: int = 100
    minimum_test_actions: int = 100
    calibration_bins: int = 10

    def __post_init__(self) -> None:
        if self.train_end.tzinfo is None:
            raise ValueError("Draft action backtest train_end must include a timezone")
        if not self.source.date_from < self.train_end < self.source.date_to:
            raise ValueError("Draft action backtest train_end must be inside the source interval")
        if self.minimum_train_actions <= 0 or self.minimum_test_actions <= 0:
            raise ValueError("Draft action backtest minimum actions must be positive")

    @property
    def canonical_parameters(self) -> dict[str, object]:
        return {
            "algorithmVersion": DRAFT_ACTION_ALGORITHM_VERSION,
            "calibrationBins": self.calibration_bins,
            "minimumTestActions": self.minimum_test_actions,
            "minimumTrainActions": self.minimum_train_actions,
            "sourceFilters": self.source.canonical_filters,
            "trainEnd": self.train_end.isoformat(),
        }


@dataclass(frozen=True, slots=True)
class MulticlassMetrics:
    observations: int
    log_loss: float
    brier_score: float
    top_one_accuracy: float
    expected_calibration_error: float


@dataclass(frozen=True, slots=True)
class DraftActionBacktestResult:
    status: EvaluationStatus
    train_actions: int
    test_actions: int
    model_metrics: MulticlassMetrics | None
    baseline_metrics: MulticlassMetrics | None
    source_content_sha256: str
    reason: str | None


@dataclass(frozen=True, slots=True)
class DraftActionBacktestExport:
    status: ExportStatus
    artifact_sha256: str
    output_directory: Path
    backtest: DraftActionBacktestResult


class DraftActionBacktester:
    def evaluate(
        self,
        observations: Iterable[DraftActionObservation],
        spec: DraftActionBacktestSpec,
        universe_size: int,
    ) -> DraftActionBacktestResult:
        train: dict[tuple[str, str, int], dict[int, int]] = defaultdict(lambda: defaultdict(int))
        test: list[DraftActionObservation] = []
        content_hash = sha256()
        train_actions = 0
        for observation in observations:
            content_hash.update((_canonical_observation(observation) + "\n").encode())
            key = (observation.patch, observation.first_pick_side, observation.sequence)
            if observation.observed_at < spec.train_end:
                train[key][observation.champion_id] += 1
                train_actions += 1
            else:
                test.append(observation)

        if train_actions < spec.minimum_train_actions:
            return self._insufficient(
                train_actions, len(test), content_hash.hexdigest(),
                "minimum_train_actions_not_met",
            )
        if len(test) < spec.minimum_test_actions:
            return self._insufficient(
                train_actions, len(test), content_hash.hexdigest(),
                "minimum_test_actions_not_met",
            )

        model_rows: list[tuple[float, float, bool, float]] = []
        uniform_probability = 1 / universe_size
        uniform_squared_sum = universe_size * uniform_probability**2
        baseline_rows = [
            (uniform_probability, uniform_squared_sum, False, uniform_probability)
            for _ in test
        ]
        for observation in test:
            counts = train.get(
                (observation.patch, observation.first_pick_side, observation.sequence), {}
            )
            total = sum(counts.values())
            denominator = total + DIRICHLET_ALPHA * universe_size
            unseen = DIRICHLET_ALPHA / denominator
            probabilities = {
                champion_id: (count + DIRICHLET_ALPHA) / denominator
                for champion_id, count in counts.items()
            }
            actual_probability = probabilities.get(observation.champion_id, unseen)
            squared_sum = sum(value * value for value in probabilities.values())
            squared_sum += (universe_size - len(probabilities)) * unseen * unseen
            if probabilities:
                predicted_id, confidence = max(
                    probabilities.items(), key=lambda item: (item[1], -item[0])
                )
                correct = predicted_id == observation.champion_id
            else:
                confidence = unseen
                correct = False
            model_rows.append((actual_probability, squared_sum, correct, confidence))

        model = multiclass_metrics(model_rows, spec.calibration_bins)
        baseline = multiclass_metrics(baseline_rows, spec.calibration_bins)
        passed = model.log_loss < baseline.log_loss and model.brier_score < baseline.brier_score
        return DraftActionBacktestResult(
            "passed" if passed else "failed", train_actions, len(test), model, baseline,
            content_hash.hexdigest(), None,
        )

    def _insufficient(
        self, train: int, test: int, content_sha256: str, reason: str
    ) -> DraftActionBacktestResult:
        return DraftActionBacktestResult(
            "insufficient_data", train, test, None, None, content_sha256, reason
        )


class DraftActionBacktestService:
    def __init__(self, database_url: str, output_root: Path) -> None:
        self._repository = DraftActionBaselineRepository(database_url)
        self._output_root = output_root

    def run(self, spec: DraftActionBacktestSpec) -> DraftActionBacktestExport:
        result = DraftActionBacktester().evaluate(
            self._repository.iter_observations(spec.source),
            spec,
            self._repository.candidate_universe_size(),
        )
        payload = {
            "schemaVersion": 1,
            "kind": "manual_draft_next_action_temporal_backtest",
            "parameters": spec.canonical_parameters,
            "result": {
                "status": result.status,
                "trainActions": result.train_actions,
                "testActions": result.test_actions,
                "modelMetrics": asdict(result.model_metrics) if result.model_metrics else None,
                "baselineMetrics": asdict(result.baseline_metrics)
                if result.baseline_metrics else None,
                "sourceContentSha256": result.source_content_sha256,
                "reason": result.reason,
            },
            "modelCard": {
                "model": DRAFT_ACTION_ALGORITHM_VERSION,
                "intendedUse": (
                    "Reference next-action distribution by First Selection "
                    "and explicit draft turn"
                ),
                "notIntendedFor": [
                    "Match-V5 pick-order reconstruction",
                    "professional opponent prediction without professional manual sessions",
                    "gameplay automation",
                ],
                "source": "manual_completed_sessions",
                "pickOrderAvailable": True,
                "decisionRule": "log_loss_and_multiclass_brier_below_uniform_baseline",
            },
        }
        artifact_sha256 = sha256(_canonical_json(payload).encode()).hexdigest()
        destination = self._write_artifact(artifact_sha256, payload)
        status: ExportStatus = "unchanged" if destination[1] else "created"
        return DraftActionBacktestExport(status, artifact_sha256, destination[0], result)

    def _write_artifact(
        self, artifact_sha256: str, payload: dict[str, object]
    ) -> tuple[Path, bool]:
        root = self._output_root / "evaluations"
        root.mkdir(parents=True, exist_ok=True)
        destination = root / artifact_sha256
        temporary = Path(tempfile.mkdtemp(prefix=".draft-action-backtest-", dir=root))
        try:
            (temporary / "report.json").write_text(
                json.dumps({**payload, "artifactSha256": artifact_sha256}, ensure_ascii=True,
                           indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            if destination.exists():
                shutil.rmtree(temporary)
                return destination, True
            os.replace(temporary, destination)
            return destination, False
        except Exception:
            if temporary.exists():
                shutil.rmtree(temporary)
            raise


def multiclass_metrics(
    rows: list[tuple[float, float, bool, float]], bins: int
) -> MulticlassMetrics:
    if not rows:
        raise ValueError("Multiclass metrics require observations")
    epsilon = 1e-15
    log_loss = -sum(math.log(max(actual, epsilon)) for actual, _, _, _ in rows) / len(rows)
    brier = sum(squared - 2 * actual + 1 for actual, squared, _, _ in rows) / len(rows)
    accuracy = sum(correct for _, _, correct, _ in rows) / len(rows)
    buckets: list[list[tuple[bool, float]]] = [[] for _ in range(bins)]
    for _, _, correct, confidence in rows:
        buckets[min(int(confidence * bins), bins - 1)].append((correct, confidence))
    ece = sum(
        len(bucket) / len(rows)
        * abs(
            sum(confidence for _, confidence in bucket) / len(bucket)
            - sum(correct for correct, _ in bucket) / len(bucket)
        )
        for bucket in buckets
        if bucket
    )
    return MulticlassMetrics(len(rows), log_loss, brier, accuracy, ece)


def _canonical_observation(value: DraftActionObservation) -> str:
    return _canonical_json({
        "organizationId": value.organization_id,
        "sessionId": value.session_id,
        "patch": value.patch,
        "sequence": value.sequence,
        "firstPickSide": value.first_pick_side,
        "championId": value.champion_id,
        "observedAt": value.observed_at.isoformat(),
    })


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
