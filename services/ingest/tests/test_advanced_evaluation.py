from __future__ import annotations

from lol_ingest.advanced_evaluation import (
    AdvancedEvaluationSpec,
    AdvancedModelEvaluator,
    AdvancedPrediction,
    ServingCostMetrics,
    jensen_shannon_prediction_drift,
)


def test_advanced_gate_promotes_a_stable_improvement() -> None:
    predictions = [
        AdvancedPrediction(
            outcome=index % 2,
            candidate_probability=0.0 if index % 2 == 0 else 1.0,
            baseline_probability=0.5,
        )
        for index in range(600)
    ]
    result = AdvancedModelEvaluator().evaluate(
        predictions,
        [prediction.candidate_probability for prediction in predictions],
        ServingCostMetrics(12, 50_000, 4, 12),
        _spec(),
    )

    assert result.status == "passed"
    assert result.promotion_decision == "promote"
    assert result.brier_delta is not None and result.brier_delta.upper < 0
    assert result.log_loss_delta is not None and result.log_loss_delta.upper < 0


def test_advanced_gate_rejects_latency_even_with_better_predictions() -> None:
    predictions = [
        AdvancedPrediction(index % 2, 0.1 if index % 2 == 0 else 0.9, 0.5)
        for index in range(600)
    ]
    result = AdvancedModelEvaluator().evaluate(
        predictions,
        [prediction.candidate_probability for prediction in predictions],
        ServingCostMetrics(12, 50_000, 40, 140),
        _spec(),
    )

    assert result.status == "failed"
    assert result.promotion_decision == "reject"
    assert result.reason is not None and "serving_budget" in result.reason


def test_advanced_gate_holds_insufficient_data() -> None:
    result = AdvancedModelEvaluator().evaluate(
        [],
        [],
        ServingCostMetrics(0, 0, 0, 0),
        _spec(),
    )

    assert result.status == "insufficient_data"
    assert result.promotion_decision == "hold"


def test_prediction_drift_is_symmetric_and_zero_for_identical_samples() -> None:
    left = [0.1, 0.2, 0.8, 0.9]
    right = [0.4, 0.5, 0.6, 0.7]

    assert jensen_shannon_prediction_drift(left, left, bins=5) == 0
    assert jensen_shannon_prediction_drift(
        left, right, bins=5
    ) == jensen_shannon_prediction_drift(right, left, bins=5)


def _spec() -> AdvancedEvaluationSpec:
    return AdvancedEvaluationSpec(
        candidate_family="sequence_transformer",
        algorithm_version="draft-transformer-v1",
        baseline_algorithm_version="draft-outcome-logistic-v1",
        bootstrap_repetitions=200,
        bootstrap_block_size=10,
    )
