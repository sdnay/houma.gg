from __future__ import annotations

from datetime import UTC, datetime

import pytest

from lol_ingest.draft_action_baseline import (
    DraftActionBaselineCalculator,
    DraftActionObservation,
)


def test_draft_action_baseline_builds_smoothed_candidate_distribution() -> None:
    observations = [
        _observation(1, 1, 103),
        _observation(2, 1, 103),
        _observation(3, 1, 266),
    ]

    baseline = DraftActionBaselineCalculator().calculate(observations, (7,), 173)[0]
    context = baseline.contexts[0]
    ahri = next(metric for metric in baseline.candidates if metric.champion_id == 103)

    assert baseline.source_session_count == 3
    assert baseline.source_action_count == 3
    assert context.observations == 3
    assert context.observed_champions == 2
    assert ahri.posterior_probability > context.unseen_champion_probability
    total_probability = sum(metric.posterior_probability for metric in baseline.candidates)
    total_probability += (173 - context.observed_champions) * context.unseen_champion_probability
    assert total_probability == pytest.approx(1)


def test_draft_action_baseline_keeps_requested_empty_organizations() -> None:
    baselines = DraftActionBaselineCalculator().calculate([], (7, 9), 173)

    assert [baseline.organization_id for baseline in baselines] == [7, 9]
    assert all(baseline.contexts == () for baseline in baselines)


def test_draft_action_baseline_separates_first_selection_orders() -> None:
    observations = [
        _observation(1, 1, 103, "blue"),
        _observation(2, 1, 266, "red"),
    ]

    baseline = DraftActionBaselineCalculator().calculate(observations, (7,), 173)[0]

    assert {context.first_pick_side for context in baseline.contexts} == {"blue", "red"}
    assert len(baseline.contexts) == 2


def _observation(
    session_id: int, sequence: int, champion_id: int, first_pick_side: str = "blue"
) -> DraftActionObservation:
    return DraftActionObservation(
        organization_id=7,
        session_id=session_id,
        patch="16.13",
        first_pick_side=first_pick_side,
        sequence=sequence,
        side="blue",
        action_type="ban",
        champion_id=champion_id,
        observed_at=datetime(2026, 1, session_id, tzinfo=UTC),
    )
