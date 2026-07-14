from __future__ import annotations

import re
from dataclasses import dataclass

from lol_ingest.riot_match_models import RiotMatchSnapshot

EVENT_TYPE_PATTERN = re.compile(r"^[A-Z0-9_]{2,80}$")


class TimelineNormalizationError(ValueError):
    """Raised when a timeline cannot be normalized without guessing."""


@dataclass(frozen=True, slots=True)
class NormalizedDraftBan:
    team_id: int
    pick_turn: int
    champion_id: int | None
    is_skipped: bool


@dataclass(frozen=True, slots=True)
class NormalizedParticipantFrame:
    participant_id: int
    level: int | None
    xp: int | None
    total_gold: int | None
    current_gold: int | None
    minions_killed: int | None
    jungle_minions_killed: int | None
    position_x: int | None
    position_y: int | None


@dataclass(frozen=True, slots=True)
class NormalizedTimelineEvent:
    event_index: int
    timestamp_ms: int
    event_type: str
    participant_id: int | None
    killer_id: int | None
    victim_id: int | None
    creator_id: int | None
    assisting_participant_ids: tuple[int, ...]
    item_id: int | None
    before_item_id: int | None
    after_item_id: int | None
    skill_slot: int | None
    level_up_type: str | None
    killer_team_id: int | None
    monster_type: str | None
    monster_sub_type: str | None
    building_type: str | None
    tower_type: str | None
    lane_type: str | None
    ward_type: str | None
    position_x: int | None
    position_y: int | None


@dataclass(frozen=True, slots=True)
class NormalizedTimelineFrame:
    frame_index: int
    timestamp_ms: int
    participants: tuple[NormalizedParticipantFrame, ...]
    events: tuple[NormalizedTimelineEvent, ...]


@dataclass(frozen=True, slots=True)
class NormalizedTimeline:
    draft_bans: tuple[NormalizedDraftBan, ...]
    frames: tuple[NormalizedTimelineFrame, ...]


def normalize_timeline(snapshot: RiotMatchSnapshot) -> NormalizedTimeline:
    participant_ids = {
        participant.participant_id for participant in snapshot.match.info.participants
    }
    frames: list[NormalizedTimelineFrame] = []
    previous_timestamp = -1

    for frame_index, source_frame in enumerate(snapshot.timeline.info.frames):
        timestamp_ms = _required_int(source_frame.get("timestamp"), "frame timestamp", minimum=0)
        if timestamp_ms < previous_timestamp:
            raise TimelineNormalizationError("Timeline frame timestamps must be monotonic")
        previous_timestamp = timestamp_ms

        source_participants = source_frame.get("participantFrames", {})
        if not isinstance(source_participants, dict):
            raise TimelineNormalizationError("Timeline participantFrames must be an object")
        participants = tuple(
            sorted(
                (
                    _normalize_participant_frame(key, value, participant_ids)
                    for key, value in source_participants.items()
                ),
                key=lambda frame: frame.participant_id,
            )
        )
        if len({frame.participant_id for frame in participants}) != len(participants):
            raise TimelineNormalizationError("Timeline participant frame ids must be unique")

        source_events = source_frame.get("events", [])
        if not isinstance(source_events, list):
            raise TimelineNormalizationError("Timeline events must be an array")
        events = tuple(
            _normalize_event(event_index, event, participant_ids)
            for event_index, event in enumerate(source_events)
        )
        frames.append(
            NormalizedTimelineFrame(
                frame_index=frame_index,
                timestamp_ms=timestamp_ms,
                participants=participants,
                events=events,
            )
        )

    return NormalizedTimeline(
        draft_bans=_normalize_draft_bans(snapshot),
        frames=tuple(frames),
    )


def _normalize_draft_bans(snapshot: RiotMatchSnapshot) -> tuple[NormalizedDraftBan, ...]:
    bans: list[NormalizedDraftBan] = []
    identities: set[tuple[int, int]] = set()
    for team in snapshot.match.info.teams:
        for ban in team.bans:
            if not 1 <= ban.pick_turn <= 20:
                raise TimelineNormalizationError("Draft ban pickTurn must be between 1 and 20")
            identity = (team.team_id, ban.pick_turn)
            if identity in identities:
                raise TimelineNormalizationError("Draft ban pickTurn must be unique per team")
            identities.add(identity)
            is_skipped = ban.champion_id <= 0
            bans.append(
                NormalizedDraftBan(
                    team_id=team.team_id,
                    pick_turn=ban.pick_turn,
                    champion_id=None if is_skipped else ban.champion_id,
                    is_skipped=is_skipped,
                )
            )
    return tuple(sorted(bans, key=lambda ban: (ban.pick_turn, ban.team_id)))


def _normalize_participant_frame(
    key: object,
    value: object,
    participant_ids: set[int],
) -> NormalizedParticipantFrame:
    if not isinstance(value, dict):
        raise TimelineNormalizationError("Timeline participant frame must be an object")
    if isinstance(key, bool) or not isinstance(key, (str, int)):
        raise TimelineNormalizationError("Timeline participant frame key must be an integer")
    try:
        key_participant_id = int(key)
    except (TypeError, ValueError) as error:
        raise TimelineNormalizationError(
            "Timeline participant frame key must be an integer"
        ) from error
    participant_id = _optional_int(value.get("participantId"), "participantId", minimum=1)
    participant_id = key_participant_id if participant_id is None else participant_id
    if participant_id != key_participant_id or participant_id not in participant_ids:
        raise TimelineNormalizationError("Timeline participant frame references an unknown player")
    position_x, position_y = _position(value.get("position"))
    return NormalizedParticipantFrame(
        participant_id=participant_id,
        level=_optional_int(value.get("level"), "level", minimum=1, maximum=30),
        xp=_optional_int(value.get("xp"), "xp", minimum=0),
        total_gold=_optional_int(value.get("totalGold"), "totalGold", minimum=0),
        current_gold=_optional_int(value.get("currentGold"), "currentGold", minimum=0),
        minions_killed=_optional_int(value.get("minionsKilled"), "minionsKilled", minimum=0),
        jungle_minions_killed=_optional_int(
            value.get("jungleMinionsKilled"),
            "jungleMinionsKilled",
            minimum=0,
        ),
        position_x=position_x,
        position_y=position_y,
    )


def _normalize_event(
    event_index: int,
    value: object,
    participant_ids: set[int],
) -> NormalizedTimelineEvent:
    if not isinstance(value, dict):
        raise TimelineNormalizationError("Timeline event must be an object")
    event_type = value.get("type")
    if not isinstance(event_type, str) or EVENT_TYPE_PATTERN.fullmatch(event_type) is None:
        raise TimelineNormalizationError("Timeline event type is invalid")
    participant_id = _participant_reference(
        value.get("participantId"), participant_ids, allow_zero=True
    )
    killer_id = _participant_reference(value.get("killerId"), participant_ids, allow_zero=True)
    victim_id = _participant_reference(value.get("victimId"), participant_ids)
    creator_id = _participant_reference(value.get("creatorId"), participant_ids, allow_zero=True)
    assists = _participant_references(value.get("assistingParticipantIds"), participant_ids)
    killer_team_id = _optional_int(value.get("killerTeamId"), "killerTeamId", minimum=100)
    if killer_team_id not in (None, 100, 200):
        raise TimelineNormalizationError("Timeline killerTeamId must be 100 or 200")
    position_x, position_y = _position(value.get("position"))
    return NormalizedTimelineEvent(
        event_index=event_index,
        timestamp_ms=_required_int(value.get("timestamp"), "event timestamp", minimum=0),
        event_type=event_type,
        participant_id=participant_id,
        killer_id=killer_id,
        victim_id=victim_id,
        creator_id=creator_id,
        assisting_participant_ids=assists,
        item_id=_optional_int(value.get("itemId"), "itemId", minimum=0),
        before_item_id=_optional_int(value.get("beforeId"), "beforeId", minimum=0),
        after_item_id=_optional_int(value.get("afterId"), "afterId", minimum=0),
        skill_slot=_optional_int(value.get("skillSlot"), "skillSlot", minimum=0, maximum=8),
        level_up_type=_optional_text(value.get("levelUpType"), "levelUpType", maximum=40),
        killer_team_id=killer_team_id,
        monster_type=_optional_text(value.get("monsterType"), "monsterType", maximum=80),
        monster_sub_type=_optional_text(
            value.get("monsterSubType"),
            "monsterSubType",
            maximum=80,
        ),
        building_type=_optional_text(value.get("buildingType"), "buildingType", maximum=80),
        tower_type=_optional_text(value.get("towerType"), "towerType", maximum=80),
        lane_type=_optional_text(value.get("laneType"), "laneType", maximum=80),
        ward_type=_optional_text(value.get("wardType"), "wardType", maximum=80),
        position_x=position_x,
        position_y=position_y,
    )


def _participant_reference(
    value: object,
    participant_ids: set[int],
    *,
    allow_zero: bool = False,
) -> int | None:
    participant_id = _optional_int(
        value,
        "participant reference",
        minimum=0 if allow_zero else 1,
        maximum=20,
    )
    if participant_id == 0:
        return None
    if participant_id is not None and participant_id not in participant_ids:
        raise TimelineNormalizationError("Timeline event references an unknown participant")
    return participant_id


def _participant_references(value: object, participant_ids: set[int]) -> tuple[int, ...]:
    if value is None:
        return ()
    if not isinstance(value, list):
        raise TimelineNormalizationError("Timeline assisting participant ids must be an array")
    references = tuple(
        _required_int(participant_id, "assisting participant id", minimum=1, maximum=20)
        for participant_id in value
    )
    if len(set(references)) != len(references) or not set(references).issubset(participant_ids):
        raise TimelineNormalizationError("Timeline assisting participant ids are invalid")
    return references


def _position(value: object) -> tuple[int | None, int | None]:
    if value is None:
        return None, None
    if not isinstance(value, dict):
        raise TimelineNormalizationError("Timeline position must be an object")
    return (
        _optional_int(value.get("x"), "position x"),
        _optional_int(value.get("y"), "position y"),
    )


def _required_int(
    value: object,
    name: str,
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> int:
    parsed = _optional_int(value, name, minimum=minimum, maximum=maximum)
    if parsed is None:
        raise TimelineNormalizationError(f"Timeline {name} is required")
    return parsed


def _optional_int(
    value: object,
    name: str,
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise TimelineNormalizationError(f"Timeline {name} must be an integer")
    if minimum is not None and value < minimum:
        raise TimelineNormalizationError(f"Timeline {name} is below its minimum")
    if maximum is not None and value > maximum:
        raise TimelineNormalizationError(f"Timeline {name} exceeds its maximum")
    return value


def _optional_text(value: object, name: str, *, maximum: int) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or not value or len(value) > maximum:
        raise TimelineNormalizationError(f"Timeline {name} is invalid")
    return value
