from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

RegionalRoute = Literal["americas", "asia", "europe", "sea"]
MatchDocumentType = Literal["match", "timeline"]
TeamId = Literal[100, 200]
REGIONAL_ROUTES = frozenset({"americas", "asia", "europe", "sea"})
MATCH_ID_PATTERN = r"^[A-Z0-9]+_[0-9]+$"
MATCH_ID_REGEX = re.compile(MATCH_ID_PATTERN)


def validate_match_identity(regional_route: str, match_id: str) -> None:
    if regional_route not in REGIONAL_ROUTES:
        raise ValueError("Unsupported Riot regional route")
    if MATCH_ID_REGEX.fullmatch(match_id) is None:
        raise ValueError("Match id has an invalid format")


class MatchMetadata(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    data_version: str = Field(alias="dataVersion", min_length=1, max_length=20)
    match_id: str = Field(alias="matchId", pattern=MATCH_ID_PATTERN)
    participants: list[str] = Field(default_factory=list)


class MatchBan(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    champion_id: int = Field(default=0, alias="championId", ge=-1)
    pick_turn: int = Field(default=0, alias="pickTurn", ge=0)


class MatchTeam(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    team_id: TeamId = Field(alias="teamId")
    win: bool = False
    bans: list[MatchBan] = Field(default_factory=list)


class MatchParticipant(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    participant_id: int = Field(alias="participantId", ge=1, le=20)
    puuid: str = Field(min_length=1, max_length=128)
    team_id: TeamId = Field(alias="teamId")
    champion_id: int = Field(alias="championId", gt=0)
    champion_name: str = Field(alias="championName", min_length=1, max_length=120)
    team_position: str = Field(default="", alias="teamPosition", max_length=20)
    individual_position: str = Field(default="", alias="individualPosition", max_length=20)
    win: bool = False
    kills: int = Field(default=0, ge=0)
    deaths: int = Field(default=0, ge=0)
    assists: int = Field(default=0, ge=0)
    item0: int = Field(default=0, ge=0)
    item1: int = Field(default=0, ge=0)
    item2: int = Field(default=0, ge=0)
    item3: int = Field(default=0, ge=0)
    item4: int = Field(default=0, ge=0)
    item5: int = Field(default=0, ge=0)
    item6: int = Field(default=0, ge=0)

    @property
    def items(self) -> tuple[int, int, int, int, int, int, int]:
        return (
            self.item0,
            self.item1,
            self.item2,
            self.item3,
            self.item4,
            self.item5,
            self.item6,
        )


class MatchInfo(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    game_id: int = Field(alias="gameId")
    platform_id: str = Field(alias="platformId", pattern=r"^[A-Z0-9]{2,8}$")
    game_creation: int = Field(alias="gameCreation", ge=0)
    game_start_timestamp: int | None = Field(default=None, alias="gameStartTimestamp", ge=0)
    game_end_timestamp: int | None = Field(default=None, alias="gameEndTimestamp", ge=0)
    game_duration: int = Field(alias="gameDuration", ge=0)
    game_mode: str = Field(alias="gameMode", min_length=1, max_length=40)
    game_type: str = Field(alias="gameType", min_length=1, max_length=40)
    game_version: str = Field(alias="gameVersion", min_length=1, max_length=80)
    map_id: int = Field(alias="mapId", ge=0)
    queue_id: int = Field(alias="queueId", ge=0)
    tournament_code: str | None = Field(default=None, alias="tournamentCode", max_length=120)
    participants: list[MatchParticipant] = Field(min_length=1, max_length=20)
    teams: list[MatchTeam] = Field(min_length=1, max_length=4)


class MatchDocument(BaseModel):
    model_config = ConfigDict(extra="allow")

    metadata: MatchMetadata
    info: MatchInfo

    @model_validator(mode="after")
    def validate_team_references(self) -> MatchDocument:
        team_ids = [team.team_id for team in self.info.teams]
        if set(team_ids) != {100, 200} or len(team_ids) != 2:
            raise ValueError("Standard LoL matches must contain teams 100 and 200 exactly once")

        participant_ids = [participant.participant_id for participant in self.info.participants]
        if len(set(participant_ids)) != len(participant_ids):
            raise ValueError("Participant ids must be unique within a match")

        invalid = [
            participant.participant_id
            for participant in self.info.participants
            if participant.team_id not in set(team_ids)
        ]
        if invalid:
            raise ValueError(f"Participants reference missing teams: {invalid[:5]}")
        return self


class TimelineMetadata(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    data_version: str = Field(alias="dataVersion", min_length=1, max_length=20)
    match_id: str = Field(alias="matchId", pattern=MATCH_ID_PATTERN)
    participants: list[str] = Field(default_factory=list)


class TimelineInfo(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    frame_interval: int = Field(alias="frameInterval", gt=0)
    frames: list[dict[str, Any]] = Field(default_factory=list)


class TimelineDocument(BaseModel):
    model_config = ConfigDict(extra="allow")

    metadata: TimelineMetadata
    info: TimelineInfo


@dataclass(frozen=True, slots=True)
class RiotSourceDocument:
    document_type: MatchDocumentType
    source_url: str
    content: bytes
    payload: dict[str, Any]
    fetched_at: datetime

    @property
    def checksum(self) -> str:
        return sha256(self.content).hexdigest()

    @property
    def byte_size(self) -> int:
        return len(self.content)


@dataclass(frozen=True, slots=True)
class RiotMatchSnapshot:
    regional_route: RegionalRoute
    match_id: str
    match: MatchDocument
    timeline: TimelineDocument
    documents: tuple[RiotSourceDocument, RiotSourceDocument]

    def __post_init__(self) -> None:
        if self.match.metadata.match_id != self.match_id:
            raise ValueError("Match document id does not match the snapshot")
        if self.timeline.metadata.match_id != self.match_id:
            raise ValueError("Timeline document id does not match the snapshot")
        if {document.document_type for document in self.documents} != {"match", "timeline"}:
            raise ValueError("A Match-V5 snapshot requires one match and one timeline document")
