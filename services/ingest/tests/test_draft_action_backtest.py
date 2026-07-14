from __future__ import annotations

from datetime import UTC, datetime

from lol_ingest.draft_action_backtest import (
    DraftActionBacktester,
    DraftActionBacktestSpec,
    multiclass_metrics,
)
from lol_ingest.draft_action_baseline import (
    DraftActionBaselineSpec,
    DraftActionObservation,
)


def test_next_action_temporal_backtest_beats_uniform_distribution() -> None:
    result = DraftActionBacktester().evaluate(
        [
            _observation(1, datetime(2026, 1, 10, tzinfo=UTC), 103),
            _observation(2, datetime(2026, 1, 11, tzinfo=UTC), 103),
            _observation(3, datetime(2026, 2, 10, tzinfo=UTC), 103),
        ],
        _spec(),
        3,
    )

    assert result.status == "passed"
    assert result.model_metrics is not None
    assert result.baseline_metrics is not None
    assert result.model_metrics.log_loss < result.baseline_metrics.log_loss
    assert result.model_metrics.brier_score < result.baseline_metrics.brier_score


def test_next_action_backtest_refuses_empty_data() -> None:
    result = DraftActionBacktester().evaluate([], _spec(), 173)

    assert result.status == "insufficient_data"
    assert result.reason == "minimum_train_actions_not_met"


def test_multiclass_metrics_include_top_one_calibration() -> None:
    metrics = multiclass_metrics([(0.8, 0.68, True, 0.8), (0.6, 0.52, False, 0.7)], 5)

    assert metrics.observations == 2
    assert metrics.top_one_accuracy == 0.5
    assert metrics.expected_calibration_error > 0


def _spec() -> DraftActionBacktestSpec:
    return DraftActionBacktestSpec(
        source=DraftActionBaselineSpec(
            organization_ids=(7,),
            date_from=datetime(2026, 1, 1, tzinfo=UTC),
            date_to=datetime(2026, 3, 1, tzinfo=UTC),
            patches=("16.13",),
        ),
        train_end=datetime(2026, 2, 1, tzinfo=UTC),
        minimum_train_actions=1,
        minimum_test_actions=1,
        calibration_bins=5,
    )


def _observation(
    session_id: int, observed_at: datetime, champion_id: int
) -> DraftActionObservation:
    return DraftActionObservation(
        organization_id=7,
        session_id=session_id,
        patch="16.13",
        first_pick_side="blue",
        sequence=1,
        side="blue",
        action_type="ban",
        champion_id=champion_id,
        observed_at=observed_at,
    )
