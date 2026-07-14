from __future__ import annotations

import pytest

from lol_ingest.player_baseline import PlayerBaselineCalculator, PlayerObservation


def test_player_baseline_computes_conservative_comfort_and_team_style() -> None:
    observations = [
        _observation("M1", 266, "TOP", True),
        _observation("M2", 266, "TOP", False),
        _observation("M3", 86, "TOP", True),
        _observation("M4", 266, "MID", True),
    ]

    baseline = PlayerBaselineCalculator().calculate(observations, (7,))[0]
    aatrox_top = next(
        metric
        for metric in baseline.player_metrics
        if metric.champion_id == 266 and metric.role == "TOP"
    )

    assert baseline.source_observation_count == 4
    assert aatrox_top.role_games == 3
    assert aatrox_top.games == 2
    assert aatrox_top.selection_rate == pytest.approx(2 / 3)
    assert aatrox_top.comfort_score == pytest.approx(aatrox_top.selection_rate_lower * 100)
    assert aatrox_top.comfort_score < aatrox_top.selection_rate * 100

    style = baseline.team_metrics[0]
    assert style.distinct_champions == 2
    assert style.flex_champions == 1
    assert style.pick_concentration == pytest.approx((3 / 4) ** 2 + (1 / 4) ** 2)
    assert style.role_distribution == {"MID": 0.25, "TOP": 0.75}


def test_player_baseline_emits_explicit_empty_runs_for_requested_organizations() -> None:
    baselines = PlayerBaselineCalculator().calculate([], (7, 9))

    assert [baseline.organization_id for baseline in baselines] == [7, 9]
    assert all(baseline.source_observation_count == 0 for baseline in baselines)
    assert all(baseline.player_metrics == () for baseline in baselines)


def _observation(match_id: str, champion_id: int, role: str, win: bool) -> PlayerObservation:
    return PlayerObservation(
        organization_id=7,
        player_id=11,
        team_id=13,
        match_id=match_id,
        patch="16.13",
        champion_id=champion_id,
        role=role,
        win=win,
    )
