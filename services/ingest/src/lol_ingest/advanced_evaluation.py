from __future__ import annotations

import json
import math
import random
from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
from typing import Literal

import psycopg
from psycopg.types.json import Jsonb

from lol_ingest.statistical_backtest import PredictionMetrics, prediction_metrics

CandidateFamily = Literal[
    "sequence_transformer",
    "hierarchical_bayesian",
    "champion_gnn",
    "mcts_value_policy",
    "fearless_series",
    "causal_adaptation",
]
EvaluationStatus = Literal["passed", "failed", "insufficient_data"]
PromotionDecision = Literal["promote", "reject", "hold"]


@dataclass(frozen=True, slots=True)
class AdvancedPrediction:
    outcome: int
    candidate_probability: float
    baseline_probability: float

    def __post_init__(self) -> None:
        if self.outcome not in (0, 1):
            raise ValueError("Advanced prediction outcome must be binary")
        if not 0 <= self.candidate_probability <= 1:
            raise ValueError("Candidate probability must be between zero and one")
        if not 0 <= self.baseline_probability <= 1:
            raise ValueError("Baseline probability must be between zero and one")


@dataclass(frozen=True, slots=True)
class ServingCostMetrics:
    train_seconds: float
    artifact_bytes: int
    serving_p50_ms: float
    serving_p95_ms: float

    def __post_init__(self) -> None:
        if self.train_seconds < 0 or self.artifact_bytes < 0:
            raise ValueError("Training cost and artifact size must be non-negative")
        if self.serving_p50_ms < 0 or self.serving_p95_ms < self.serving_p50_ms:
            raise ValueError("Serving latency metrics are invalid")


@dataclass(frozen=True, slots=True)
class AdvancedEvaluationSpec:
    candidate_family: CandidateFamily
    algorithm_version: str
    baseline_algorithm_version: str
    minimum_observations: int = 500
    calibration_bins: int = 10
    bootstrap_repetitions: int = 1_000
    bootstrap_block_size: int = 20
    confidence_level: float = 0.95
    maximum_ece_regression: float = 0.01
    maximum_serving_p95_ms: float = 100
    maximum_prediction_js_drift: float = 0.10

    def __post_init__(self) -> None:
        if self.minimum_observations <= 0 or self.bootstrap_repetitions < 100:
            raise ValueError("Advanced evaluation sample and bootstrap minimums are invalid")
        if self.bootstrap_block_size <= 0 or not 0.8 <= self.confidence_level < 1:
            raise ValueError("Advanced evaluation bootstrap parameters are invalid")


@dataclass(frozen=True, slots=True)
class PairedInterval:
    estimate: float
    lower: float
    upper: float
    confidence_level: float
    method: Literal["moving_block_bootstrap"] = "moving_block_bootstrap"


@dataclass(frozen=True, slots=True)
class AdvancedEvaluationResult:
    status: EvaluationStatus
    promotion_decision: PromotionDecision
    reason: str | None
    observation_count: int
    candidate_metrics: PredictionMetrics | None
    baseline_metrics: PredictionMetrics | None
    brier_delta: PairedInterval | None
    log_loss_delta: PairedInterval | None
    prediction_js_drift: float | None


class AdvancedModelEvaluator:
    def evaluate(
        self,
        predictions: list[AdvancedPrediction],
        reference_candidate_probabilities: list[float],
        costs: ServingCostMetrics,
        spec: AdvancedEvaluationSpec,
        *,
        seed: int = 0,
    ) -> AdvancedEvaluationResult:
        if len(predictions) < spec.minimum_observations:
            return AdvancedEvaluationResult(
                "insufficient_data",
                "hold",
                "minimum_observations_not_met",
                len(predictions),
                None,
                None,
                None,
                None,
                None,
            )
        outcomes = [prediction.outcome for prediction in predictions]
        candidate = [prediction.candidate_probability for prediction in predictions]
        baseline = [prediction.baseline_probability for prediction in predictions]
        candidate_metrics = prediction_metrics(outcomes, candidate, spec.calibration_bins)
        baseline_metrics = prediction_metrics(outcomes, baseline, spec.calibration_bins)
        brier_losses = [
            (prediction.candidate_probability - prediction.outcome) ** 2
            - (prediction.baseline_probability - prediction.outcome) ** 2
            for prediction in predictions
        ]
        log_losses = [
            _binary_log_loss(prediction.outcome, prediction.candidate_probability)
            - _binary_log_loss(prediction.outcome, prediction.baseline_probability)
            for prediction in predictions
        ]
        brier_delta = moving_block_bootstrap_interval(brier_losses, spec, seed)
        log_loss_delta = moving_block_bootstrap_interval(log_losses, spec, seed + 1)
        drift = jensen_shannon_prediction_drift(
            reference_candidate_probabilities,
            candidate,
            bins=spec.calibration_bins,
        )
        checks = {
            "brier_confidence_interval": brier_delta.upper < 0,
            "log_loss_confidence_interval": log_loss_delta.upper < 0,
            "calibration_regression": (
                candidate_metrics.expected_calibration_error
                <= baseline_metrics.expected_calibration_error + spec.maximum_ece_regression
            ),
            "serving_budget": costs.serving_p95_ms <= spec.maximum_serving_p95_ms,
            "prediction_drift": drift <= spec.maximum_prediction_js_drift,
        }
        failed = [name for name, passed in checks.items() if not passed]
        return AdvancedEvaluationResult(
            "failed" if failed else "passed",
            "reject" if failed else "promote",
            ",".join(failed) if failed else None,
            len(predictions),
            candidate_metrics,
            baseline_metrics,
            brier_delta,
            log_loss_delta,
            drift,
        )


def moving_block_bootstrap_interval(
    paired_losses: list[float],
    spec: AdvancedEvaluationSpec,
    seed: int,
) -> PairedInterval:
    if not paired_losses:
        raise ValueError("Paired bootstrap requires losses")
    randomizer = random.Random(seed)
    sample_size = len(paired_losses)
    block_size = min(spec.bootstrap_block_size, sample_size)
    block_starts = range(0, sample_size - block_size + 1)
    estimates: list[float] = []
    for _ in range(spec.bootstrap_repetitions):
        sample: list[float] = []
        while len(sample) < sample_size:
            start = randomizer.choice(block_starts)
            sample.extend(paired_losses[start : start + block_size])
        estimates.append(sum(sample[:sample_size]) / sample_size)
    alpha = (1 - spec.confidence_level) / 2
    estimates.sort()
    return PairedInterval(
        estimate=sum(paired_losses) / sample_size,
        lower=_quantile(estimates, alpha),
        upper=_quantile(estimates, 1 - alpha),
        confidence_level=spec.confidence_level,
    )


def jensen_shannon_prediction_drift(
    reference: list[float],
    candidate: list[float],
    *,
    bins: int,
) -> float:
    if not reference or not candidate or bins < 2:
        raise ValueError("Prediction drift requires two samples and at least two bins")
    left = _histogram(reference, bins)
    right = _histogram(candidate, bins)
    midpoint = [(a + b) / 2 for a, b in zip(left, right, strict=True)]
    return 0.5 * _kl_divergence(left, midpoint) + 0.5 * _kl_divergence(right, midpoint)


def advanced_evaluation_payload(
    result: AdvancedEvaluationResult,
    costs: ServingCostMetrics,
    spec: AdvancedEvaluationSpec,
) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "candidateFamily": spec.candidate_family,
        "algorithmVersion": spec.algorithm_version,
        "baselineAlgorithmVersion": spec.baseline_algorithm_version,
        "evaluation": asdict(result),
        "costs": asdict(costs),
        "gate": {
            "pairedMethod": "moving_block_bootstrap",
            "minimumObservations": spec.minimum_observations,
            "maximumEceRegression": spec.maximum_ece_regression,
            "maximumServingP95Ms": spec.maximum_serving_p95_ms,
            "maximumPredictionJsDrift": spec.maximum_prediction_js_drift,
        },
    }


def evaluation_artifact_sha256(payload: dict[str, object]) -> str:
    return sha256(
        json.dumps(payload, ensure_ascii=True, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


@dataclass(frozen=True, slots=True)
class AdvancedExperimentPersistResult:
    run_id: int
    artifact_sha256: str
    output_path: Path
    evaluation: AdvancedEvaluationResult


class AdvancedExperimentService:
    def __init__(self, database_url: str, output_root: Path) -> None:
        self._database_url = database_url
        self._output_root = output_root

    def evaluate_and_persist(
        self,
        predictions: list[AdvancedPrediction],
        reference_candidate_probabilities: list[float],
        costs: ServingCostMetrics,
        spec: AdvancedEvaluationSpec,
        *,
        dataset_spec: dict[str, object],
        temporal_split: dict[str, object],
        source_content_sha256: str,
        rollback_artifact_sha256: str | None,
    ) -> AdvancedExperimentPersistResult:
        _require_sha256(source_content_sha256, "source content")
        if rollback_artifact_sha256 is not None:
            _require_sha256(rollback_artifact_sha256, "rollback artifact")
        evaluation = AdvancedModelEvaluator().evaluate(
            predictions, reference_candidate_probabilities, costs, spec
        )
        if evaluation.promotion_decision == "promote" and rollback_artifact_sha256 is None:
            raise ValueError("A promoted experiment requires a rollback artifact")
        payload = {
            **advanced_evaluation_payload(evaluation, costs, spec),
            "datasetSpec": dataset_spec,
            "temporalSplit": temporal_split,
            "sourceContentSha256": source_content_sha256,
            "rollbackArtifactSha256": rollback_artifact_sha256,
        }
        artifact_sha256 = evaluation_artifact_sha256(payload)
        output_directory = self._output_root / "advanced-experiments" / artifact_sha256
        output_directory.mkdir(parents=True, exist_ok=True)
        output_path = output_directory / "report.json"
        output_path.write_text(
            json.dumps(
                {**payload, "artifactSha256": artifact_sha256},
                ensure_ascii=True,
                indent=2,
                sort_keys=True,
            )
            + "\n",
            encoding="utf-8",
        )
        spec_sha256 = sha256(
            json.dumps(
                {
                    "spec": asdict(spec),
                    "datasetSpec": dataset_spec,
                    "temporalSplit": temporal_split,
                },
                ensure_ascii=True,
                separators=(",", ":"),
                sort_keys=True,
            ).encode()
        ).hexdigest()
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                insert into lol_analytics.advanced_model_experiments (
                  candidate_family, algorithm_version, baseline_algorithm_version,
                  dataset_spec, temporal_split, spec_sha256, source_content_sha256,
                  artifact_sha256, observation_count, candidate_metrics,
                  baseline_metrics, paired_intervals, drift_metrics, cost_metrics,
                  evaluation_status, promotion_decision, reason,
                  rollback_artifact_sha256
                ) values (
                  %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                  %s, %s, %s, %s
                )
                on conflict (artifact_sha256) do nothing
                returning id
                """,
                (
                    spec.candidate_family,
                    spec.algorithm_version,
                    spec.baseline_algorithm_version,
                    Jsonb(dataset_spec),
                    Jsonb(temporal_split),
                    spec_sha256,
                    source_content_sha256,
                    artifact_sha256,
                    evaluation.observation_count,
                    Jsonb(asdict(evaluation.candidate_metrics))
                    if evaluation.candidate_metrics
                    else None,
                    Jsonb(asdict(evaluation.baseline_metrics))
                    if evaluation.baseline_metrics
                    else None,
                    Jsonb({
                        "brierDelta": asdict(evaluation.brier_delta)
                        if evaluation.brier_delta
                        else None,
                        "logLossDelta": asdict(evaluation.log_loss_delta)
                        if evaluation.log_loss_delta
                        else None,
                    }),
                    Jsonb({"predictionJensenShannon": evaluation.prediction_js_drift}),
                    Jsonb(asdict(costs)),
                    evaluation.status,
                    evaluation.promotion_decision,
                    evaluation.reason,
                    rollback_artifact_sha256,
                ),
            )
            row = cursor.fetchone()
            if row is None:
                cursor.execute(
                    """select id from lol_analytics.advanced_model_experiments
                    where artifact_sha256 = %s""",
                    (artifact_sha256,),
                )
                row = cursor.fetchone()
            if row is None:
                raise RuntimeError("Advanced experiment could not be loaded after persistence")
            run_id = int(row[0])
            connection.commit()
        return AdvancedExperimentPersistResult(
            run_id, artifact_sha256, output_path, evaluation
        )


def _binary_log_loss(outcome: int, probability: float) -> float:
    bounded = min(max(probability, 1e-15), 1 - 1e-15)
    return -(outcome * math.log(bounded) + (1 - outcome) * math.log(1 - bounded))


def _quantile(values: list[float], probability: float) -> float:
    position = (len(values) - 1) * probability
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return values[lower]
    weight = position - lower
    return values[lower] * (1 - weight) + values[upper] * weight


def _histogram(values: list[float], bins: int) -> list[float]:
    counts = [1e-12] * bins
    for value in values:
        counts[min(int(min(max(value, 0), 1) * bins), bins - 1)] += 1
    total = sum(counts)
    return [count / total for count in counts]


def _kl_divergence(left: list[float], right: list[float]) -> float:
    return sum(a * math.log(a / b) for a, b in zip(left, right, strict=True))


def _require_sha256(value: str, label: str) -> None:
    if len(value) != 64 or any(character not in "0123456789abcdef" for character in value):
        raise ValueError(f"{label} must be a lowercase SHA-256")
