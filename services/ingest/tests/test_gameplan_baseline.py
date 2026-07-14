from __future__ import annotations

from lol_ingest.gameplan_baseline import (
    GameplanBaselineCalculator,
    GameplanParticipant,
)


def test_gameplan_baseline_keeps_context_and_unordered_final_items() -> None:
    participants = _complete_match("match-1", True) + _complete_match("match-2", False)

    baseline = GameplanBaselineCalculator().calculate(
        participants,
        {"16.13": {3001, 3002, 3003}},
    )

    metric = next(item for item in baseline.metrics if item.champion_id == 1)
    assert baseline.source_match_count == 2
    assert baseline.source_observation_count == 20
    assert metric.ally_champion_ids == (2, 3, 4, 5)
    assert metric.opponent_champion_ids == (6, 7, 8, 9, 10)
    assert metric.item_ids == (3001, 3002)
    assert metric.games == 2
    assert metric.wins == 1


def test_gameplan_baseline_excludes_incomplete_item_sets() -> None:
    participants = _complete_match("match-1", True)

    baseline = GameplanBaselineCalculator().calculate(participants, {"16.13": {3001}})

    assert baseline.source_match_count == 1
    assert baseline.source_observation_count == 0
    assert baseline.metrics == ()


def _complete_match(match_id: str, blue_won: bool) -> list[GameplanParticipant]:
    roles = ["TOP", "JGL", "MID", "BOT", "SUP"]
    return [
        GameplanParticipant(
            match_id,
            "16.13",
            100 if champion_id <= 5 else 200,
            champion_id,
            roles[(champion_id - 1) % 5],
            blue_won if champion_id <= 5 else not blue_won,
            (3002, 3001, 0, 3340, 0, 0, 0),
        )
        for champion_id in range(1, 11)
    ]
