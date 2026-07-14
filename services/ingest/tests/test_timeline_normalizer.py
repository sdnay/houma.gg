from dataclasses import replace

import pytest

from lol_ingest.riot_match_models import MatchDocument, TimelineDocument
from lol_ingest.timeline_normalizer import TimelineNormalizationError, normalize_timeline
from tests.factories import make_match_snapshot, match_payload, timeline_payload


def test_normalizer_curates_bans_frames_and_allowlisted_events() -> None:
    normalized = normalize_timeline(make_match_snapshot())

    assert [(ban.team_id, ban.pick_turn, ban.champion_id) for ban in normalized.draft_bans] == [
        (100, 1, 1),
        (200, 2, 2),
    ]
    assert len(normalized.frames) == 2
    assert normalized.frames[0].participants[0].total_gold == 500
    assert [event.event_type for frame in normalized.frames for event in frame.events] == [
        "ITEM_PURCHASED",
        "CHAMPION_KILL",
        "SKILL_LEVEL_UP",
    ]
    kill = normalized.frames[0].events[1]
    assert kill.killer_id == 1
    assert kill.victim_id == 6
    assert kill.assisting_participant_ids == (2,)
    assert not hasattr(kill, "puuid")


def test_normalizer_rejects_unknown_participant_references() -> None:
    snapshot = make_match_snapshot()
    payload = timeline_payload()
    payload["info"]["frames"][0]["events"][1]["victimId"] = 11
    invalid = replace(
        snapshot,
        timeline=TimelineDocument.model_validate(payload),
    )

    with pytest.raises(TimelineNormalizationError, match="unknown participant"):
        normalize_timeline(invalid)


def test_normalizer_rejects_non_monotonic_frames_and_invalid_ban_turns() -> None:
    snapshot = make_match_snapshot()
    timeline_source = timeline_payload()
    timeline_source["info"]["frames"][0]["timestamp"] = 100
    timeline_source["info"]["frames"][1]["timestamp"] = 0
    non_monotonic = replace(
        snapshot,
        timeline=TimelineDocument.model_validate(timeline_source),
    )
    with pytest.raises(TimelineNormalizationError, match="monotonic"):
        normalize_timeline(non_monotonic)

    match_source = match_payload()
    match_source["info"]["teams"][0]["bans"][0]["pickTurn"] = 0
    invalid_ban = replace(
        snapshot,
        match=MatchDocument.model_validate(match_source),
    )
    with pytest.raises(TimelineNormalizationError, match="pickTurn"):
        normalize_timeline(invalid_ban)


def test_normalizer_preserves_unattributed_system_events_without_guessing() -> None:
    snapshot = make_match_snapshot()
    payload = timeline_payload()
    payload["info"]["frames"][0]["events"].extend(
        [
            {
                "type": "ITEM_PURCHASED",
                "timestamp": 0,
                "participantId": 0,
                "itemId": 3865,
            },
            {
                "type": "BUILDING_KILL",
                "timestamp": 0,
                "killerId": 0,
                "buildingType": "TOWER_BUILDING",
            },
        ]
    )
    live_shape = replace(
        snapshot,
        timeline=TimelineDocument.model_validate(payload),
    )

    normalized = normalize_timeline(live_shape)
    item_event, building_event = normalized.frames[0].events[-2:]

    assert item_event.participant_id is None
    assert item_event.item_id == 3865
    assert building_event.killer_id is None
