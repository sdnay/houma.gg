from __future__ import annotations

import json
import os
import shutil
import tempfile
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from typing import Literal, cast

import psycopg
from psycopg.types.json import Jsonb
from sklearn.feature_extraction import DictVectorizer  # type: ignore[import-untyped]
from sklearn.linear_model import LogisticRegression  # type: ignore[import-untyped]

from lol_ingest.draft_dataset import DraftDatasetRepository, DraftDatasetSpec
from lol_ingest.statistical_backtest import PredictionMetrics, prediction_metrics
from lol_ingest.statistical_baseline import ROLE_MAP

OUTCOME_ALGORITHM_VERSION = "draft-outcome-logistic-v1"
OutcomeStatus = Literal["passed", "failed", "insufficient_data"]
ExportStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class DraftOutcomeBacktestSpec:
    dataset: DraftDatasetSpec
    train_end: datetime
    minimum_train_matches: int = 200
    minimum_test_matches: int = 100
    calibration_bins: int = 10
    regularization_c: float = 1.0

    def __post_init__(self) -> None:
        if self.train_end.tzinfo is None:
            raise ValueError("Outcome backtest train_end must include a timezone")
        if not self.dataset.date_from < self.train_end < self.dataset.date_to:
            raise ValueError("Outcome backtest train_end must be inside the dataset interval")
        if self.minimum_train_matches <= 0 or self.minimum_test_matches <= 0:
            raise ValueError("Outcome backtest minimum matches must be positive")
        if not 2 <= self.calibration_bins <= 50:
            raise ValueError("Outcome backtest calibration bins must be between 2 and 50")
        if self.regularization_c <= 0:
            raise ValueError("Outcome backtest regularization must be positive")

    @property
    def canonical_parameters(self) -> dict[str, object]:
        return {
            "algorithmVersion": OUTCOME_ALGORITHM_VERSION,
            "calibrationBins": self.calibration_bins,
            "datasetFilters": self.dataset.canonical_filters,
            "minimumTestMatches": self.minimum_test_matches,
            "minimumTrainMatches": self.minimum_train_matches,
            "regularizationC": self.regularization_c,
            "trainEnd": self.train_end.isoformat(),
        }


@dataclass(frozen=True, slots=True)
class OutcomeModelSnapshot:
    intercept: float
    coefficients: tuple[tuple[str, float], ...]


@dataclass(frozen=True, slots=True)
class DraftOutcomeBacktestResult:
    status: OutcomeStatus
    train_matches: int
    test_matches: int
    model_metrics: PredictionMetrics | None
    baseline_metrics: PredictionMetrics | None
    source_content_sha256: str
    reason: str | None
    model: OutcomeModelSnapshot | None


@dataclass(frozen=True, slots=True)
class DraftOutcomeExportResult:
    status: ExportStatus
    artifact_sha256: str
    output_directory: Path
    backtest: DraftOutcomeBacktestResult


class DraftOutcomeBacktester:
    def evaluate(
        self,
        records: Iterable[dict[str, object]],
        spec: DraftOutcomeBacktestSpec,
    ) -> DraftOutcomeBacktestResult:
        train_features: list[dict[str, float]] = []
        train_outcomes: list[int] = []
        test_features: list[dict[str, float]] = []
        test_outcomes: list[int] = []
        content_hash = sha256()
        for record in records:
            content_hash.update((_canonical_json(record) + "\n").encode())
            mapped = composition_features(record)
            if mapped is None:
                continue
            features, outcome = mapped
            creation = datetime.fromisoformat(str(record["gameCreation"]).replace("Z", "+00:00"))
            target_features = train_features if creation < spec.train_end else test_features
            target_outcomes = train_outcomes if creation < spec.train_end else test_outcomes
            target_features.append(features)
            target_outcomes.append(outcome)

        if len(train_features) < spec.minimum_train_matches:
            return _insufficient(
                len(train_features),
                len(test_features),
                content_hash.hexdigest(),
                "minimum_train_matches_not_met",
            )
        if len(test_features) < spec.minimum_test_matches:
            return _insufficient(
                len(train_features),
                len(test_features),
                content_hash.hexdigest(),
                "minimum_test_matches_not_met",
            )
        if len(set(train_outcomes)) < 2:
            return _insufficient(
                len(train_features),
                len(test_features),
                content_hash.hexdigest(),
                "training_requires_both_outcomes",
            )

        vectorizer = DictVectorizer(sparse=True, sort=True)
        train_matrix = vectorizer.fit_transform(train_features)
        test_matrix = vectorizer.transform(test_features)
        train_matrix.indices = train_matrix.indices.astype("int32")
        train_matrix.indptr = train_matrix.indptr.astype("int32")
        test_matrix.indices = test_matrix.indices.astype("int32")
        test_matrix.indptr = test_matrix.indptr.astype("int32")
        classifier = LogisticRegression(
            C=spec.regularization_c,
            l1_ratio=0,
            solver="liblinear",
            max_iter=1_000,
            random_state=0,
        )
        classifier.fit(train_matrix, train_outcomes)
        model_probabilities = [
            float(value) for value in classifier.predict_proba(test_matrix)[:, 1]
        ]
        fallback = sum(train_outcomes) / len(train_outcomes)
        model_metrics = prediction_metrics(
            test_outcomes, model_probabilities, spec.calibration_bins
        )
        baseline_metrics = prediction_metrics(
            test_outcomes, [fallback] * len(test_outcomes), spec.calibration_bins
        )
        coefficients = tuple(
            zip(
                vectorizer.get_feature_names_out().tolist(),
                (float(value) for value in classifier.coef_[0]),
                strict=True,
            )
        )
        snapshot = OutcomeModelSnapshot(float(classifier.intercept_[0]), coefficients)
        passed = (
            model_metrics.brier_score < baseline_metrics.brier_score
            and model_metrics.log_loss < baseline_metrics.log_loss
        )
        return DraftOutcomeBacktestResult(
            "passed" if passed else "failed",
            len(train_features),
            len(test_features),
            model_metrics,
            baseline_metrics,
            content_hash.hexdigest(),
            None,
            snapshot,
        )


class DraftOutcomeBacktestService:
    def __init__(self, database_url: str, output_root: Path) -> None:
        self._database_url = database_url
        self._repository = DraftDatasetRepository(database_url)
        self._output_root = output_root

    def run(self, spec: DraftOutcomeBacktestSpec) -> DraftOutcomeExportResult:
        result = DraftOutcomeBacktester().evaluate(
            self._repository.iter_records(spec.dataset), spec
        )
        payload = {
            "schemaVersion": 1,
            "kind": "draft_outcome_temporal_backtest",
            "parameters": spec.canonical_parameters,
            "result": _result_payload(result),
            "modelCard": {
                "model": OUTCOME_ALGORITHM_VERSION,
                "estimator": "scikit-learn LogisticRegression L2",
                "intendedUse": "Reference complete-draft blue-side win probability",
                "notIntendedFor": [
                    "partial-draft evaluation without explicit missing-feature handling",
                    "causal champion strength claims",
                    "professional recommendations without professional match data",
                    "gameplay automation",
                ],
                "features": ["signed champion-role selections", "patch identity"],
                "excludedPostDraftFeatures": [
                    "result except training target",
                    "game duration",
                    "kills and objectives",
                    "items and timeline events",
                ],
                "dataBoundaries": {
                    "containsPlayerIdentity": False,
                    "pickOrderAvailable": False,
                    "completeDraftOnly": True,
                    "temporalSplit": True,
                },
                "decisionRule": "brier_and_log_loss_strictly_below_training_global_rate",
            },
        }
        artifact_sha256 = sha256(_canonical_json(payload).encode()).hexdigest()
        root = self._output_root / "evaluations"
        root.mkdir(parents=True, exist_ok=True)
        destination = root / artifact_sha256
        temporary = Path(tempfile.mkdtemp(prefix=".draft-outcome-backtest-", dir=root))
        try:
            (temporary / "report.json").write_text(
                json.dumps(
                    {**payload, "artifactSha256": artifact_sha256},
                    ensure_ascii=True,
                    indent=2,
                    sort_keys=True,
                )
                + "\n",
                encoding="utf-8",
            )
            if destination.exists():
                shutil.rmtree(temporary)
                export_status: ExportStatus = "unchanged"
            else:
                os.replace(temporary, destination)
                export_status = "created"
        except Exception:
            if temporary.exists():
                shutil.rmtree(temporary)
            raise
        self._persist(spec, result, artifact_sha256)
        return DraftOutcomeExportResult(export_status, artifact_sha256, destination, result)

    def _persist(
        self,
        spec: DraftOutcomeBacktestSpec,
        result: DraftOutcomeBacktestResult,
        artifact_sha256: str,
    ) -> None:
        model_metrics = asdict(result.model_metrics) if result.model_metrics else None
        baseline_metrics = asdict(result.baseline_metrics) if result.baseline_metrics else None
        coefficients = (
            None
            if result.model is None
            else [
                {"feature": key, "coefficient": value} for key, value in result.model.coefficients
            ]
        )
        spec_sha256 = sha256(_canonical_json(spec.canonical_parameters).encode()).hexdigest()
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                insert into lol_analytics.draft_outcome_model_runs (
                  algorithm_version, filters, parameters, spec_sha256,
                  source_content_sha256, artifact_sha256, train_match_count,
                  test_match_count, evaluation_status, model_metrics, baseline_metrics,
                  failure_reason, intercept, coefficients
                ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (artifact_sha256) do nothing
                """,
                (
                    OUTCOME_ALGORITHM_VERSION,
                    Jsonb(spec.dataset.canonical_filters),
                    Jsonb(spec.canonical_parameters),
                    spec_sha256,
                    result.source_content_sha256,
                    artifact_sha256,
                    result.train_matches,
                    result.test_matches,
                    result.status,
                    Jsonb(model_metrics) if model_metrics else None,
                    Jsonb(baseline_metrics) if baseline_metrics else None,
                    result.reason,
                    result.model.intercept if result.model and result.status == "passed" else None,
                    Jsonb(coefficients) if coefficients and result.status == "passed" else None,
                ),
            )
            connection.commit()


def composition_features(record: dict[str, object]) -> tuple[dict[str, float], int] | None:
    teams = cast(list[dict[str, object]], record.get("teams", []))
    by_id = {int(cast(int, team["teamId"])): team for team in teams}
    blue, red = by_id.get(100), by_id.get(200)
    if not blue or not red or bool(blue["win"]) == bool(red["win"]):
        return None
    features: dict[str, float] = {f"patch:{record['gamePatch']}": 1.0}
    for sign, team in ((1.0, blue), (-1.0, red)):
        for pick in cast(list[dict[str, object]], team.get("picks", [])):
            role = ROLE_MAP.get(str(pick.get("teamPosition", "")))
            champion_id = int(cast(int, pick["championId"]))
            if role and champion_id > 0:
                key = f"champion_role:{champion_id}:{role}"
                features[key] = features.get(key, 0.0) + sign
    return features, int(bool(blue["win"]))


def _insufficient(
    train: int, test: int, source_hash: str, reason: str
) -> DraftOutcomeBacktestResult:
    return DraftOutcomeBacktestResult(
        "insufficient_data", train, test, None, None, source_hash, reason, None
    )


def _result_payload(result: DraftOutcomeBacktestResult) -> dict[str, object]:
    model = (
        None
        if result.model is None
        else {
            "intercept": result.model.intercept,
            "coefficients": [
                {"feature": key, "coefficient": value} for key, value in result.model.coefficients
            ],
        }
    )
    return {
        "status": result.status,
        "trainMatches": result.train_matches,
        "testMatches": result.test_matches,
        "modelMetrics": asdict(result.model_metrics) if result.model_metrics else None,
        "baselineMetrics": asdict(result.baseline_metrics) if result.baseline_metrics else None,
        "sourceContentSha256": result.source_content_sha256,
        "reason": result.reason,
        "model": model,
    }


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
