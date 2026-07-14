from __future__ import annotations

from typing import cast

import pytest

from lol_ingest.statistical_baseline import (
    StatisticalBaselineCalculator,
    posterior_mean,
    wilson_interval,
)


def test_baseline_calculates_presence_role_rates_and_smoothed_win_rate() -> None:
    baseline = StatisticalBaselineCalculator().calculate(
        [
            _record("EUW1_1", True, 266, False, 86, 103),
            _record("EUW1_2", False, 266, True, 86, 103),
        ]
    )

    aatrox = next(metric for metric in baseline.patch_metrics if metric.champion_id == 266)
    assert baseline.source_match_count == 2
    assert len(baseline.source_content_sha256) == 64
    assert aatrox.team_opportunities == 4
    assert aatrox.picks == 2
    assert aatrox.wins == 1
    assert aatrox.pick_rate == pytest.approx(0.5)
    assert aatrox.pick_priority_score == pytest.approx(aatrox.pick_rate_lower * 100)
    assert aatrox.meta_priority_score <= aatrox.presence_rate * 100
    assert aatrox.posterior_win_rate == pytest.approx(0.5)
    assert aatrox.win_rate_lower < 0.5 < aatrox.win_rate_upper

    top = next(
        metric
        for metric in baseline.role_metrics
        if metric.champion_id == 266 and metric.role == "TOP"
    )
    assert top.role_opportunities == 4
    assert top.pick_rate == pytest.approx(0.5)
    assert top.role_priority_score == pytest.approx(top.pick_rate_lower * 100)


def test_baseline_keeps_ban_only_champions_and_unknown_win_uncertainty() -> None:
    baseline = StatisticalBaselineCalculator().calculate(
        [_record("EUW1_1", True, 266, False, 86, 103)]
    )
    ahri = next(metric for metric in baseline.patch_metrics if metric.champion_id == 103)

    assert ahri.picks == 0
    assert ahri.bans == 2
    assert ahri.posterior_win_rate == pytest.approx(0.5)
    assert (ahri.win_rate_lower, ahri.win_rate_upper) == (0.0, 1.0)


def test_binomial_helpers_are_bounded_for_small_samples() -> None:
    assert posterior_mean(0, 0) == pytest.approx(0.5)
    assert posterior_mean(10, 10) < 1
    lower, upper = wilson_interval(0, 1)
    assert lower == 0
    assert 0 < upper < 1


def test_baseline_builds_canonical_synergies_and_directional_counters() -> None:
    record = _record("EUW1_1", True, 266, False, 86, 25)
    teams = cast(list[dict[str, object]], record["teams"])
    cast(list[dict[str, object]], teams[0]["picks"]).append(
        {"participantId": 2, "championId": 103, "teamPosition": "MIDDLE"}
    )
    cast(list[dict[str, object]], teams[1]["picks"]).append(
        {"participantId": 7, "championId": 61, "teamPosition": "MIDDLE"}
    )

    baseline = StatisticalBaselineCalculator().calculate([record])

    synergy = next(
        metric
        for metric in baseline.synergy_metrics
        if {metric.champion_a_id, metric.champion_b_id} == {266, 103}
    )
    assert synergy.games == 1
    assert synergy.wins == 1
    assert (synergy.champion_a_id, synergy.champion_b_id) == (103, 266)
    assert -1 <= synergy.synergy_lift <= 1

    counter = next(
        metric
        for metric in baseline.counter_metrics
        if metric.champion_id == 266 and metric.opponent_champion_id == 86
    )
    reverse = next(
        metric
        for metric in baseline.counter_metrics
        if metric.champion_id == 86 and metric.opponent_champion_id == 266
    )
    assert (counter.games, counter.wins) == (1, 1)
    assert (reverse.games, reverse.wins) == (1, 0)


def _record(
    match_id: str,
    blue_win: bool,
    blue_champion: int,
    red_win: bool,
    red_champion: int,
    banned_champion: int,
) -> dict[str, object]:
    return {
        "matchId": match_id,
        "gamePatch": "16.13",
        "teams": [
            {
                "teamId": 100,
                "win": blue_win,
                "bans": [
                    {"pickTurn": 1, "championId": banned_champion, "isSkipped": False}
                ],
                "picks": [
                    {
                        "participantId": 1,
                        "championId": blue_champion,
                        "teamPosition": "TOP",
                    }
                ],
            },
            {
                "teamId": 200,
                "win": red_win,
                "bans": [
                    {"pickTurn": 1, "championId": banned_champion, "isSkipped": False}
                ],
                "picks": [
                    {
                        "participantId": 6,
                        "championId": red_champion,
                        "teamPosition": "TOP",
                    }
                ],
            },
        ],
        "provenance": {"matchSha256": "a" * 64},
    }
