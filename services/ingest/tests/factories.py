from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

from lol_ingest.models import (
    ChampionCatalog,
    DataDragonSnapshot,
    DocumentType,
    ItemCatalog,
    SourceDocument,
)
from lol_ingest.riot_match_models import (
    MatchDocument,
    MatchDocumentType,
    RiotMatchSnapshot,
    RiotSourceDocument,
    TimelineDocument,
)

FIXED_TIME = datetime(2026, 7, 12, 12, 0, tzinfo=UTC)
TEST_MATCH_ID = "EUW1_9999999999"


def champion_payload(
    version: str,
    champion_ids: tuple[int, ...] = (990001, 990002),
) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for index, champion_id in enumerate(champion_ids, start=1):
        data_dragon_id = f"TestChampion{index}"
        data[data_dragon_id] = {
            "id": data_dragon_id,
            "key": str(champion_id),
            "name": f"Test Champion {index}",
            "title": "the deterministic",
            "blurb": "A source-backed test champion.",
            "tags": ["Mage"],
            "partype": "Mana",
            "info": {"attack": 3, "defense": 2, "magic": 8, "difficulty": 4},
            "image": {"full": f"{data_dragon_id}.png"},
            "stats": {"hp": 600.0, "movespeed": 335.0},
        }
    return {
        "type": "champion",
        "format": "standAloneComplex",
        "version": version,
        "data": data,
    }


def item_payload(
    version: str,
    item_ids: tuple[int, ...] = (990101, 990102),
) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for index, item_id in enumerate(item_ids, start=1):
        data[str(item_id)] = {
            "name": f"Test Item {index}",
            "description": "<mainText>A deterministic item.</mainText>",
            "plaintext": "A deterministic item.",
            "image": {"full": f"{item_id}.png"},
            "gold": {"base": 300, "purchasable": True, "total": 900, "sell": 630},
            "tags": ["AbilityPower"],
            "maps": {"11": True, "12": True},
            "stats": {"FlatMagicDamageMod": 40.0},
            "from": ["1001", "1001", "invalid"],
            "into": ["3001"],
        }
    return {"type": "item", "version": version, "data": data}


def make_snapshot(
    *,
    version: str = "99.99.901",
    locale: str = "en_US",
    champion_ids: tuple[int, ...] = (990001, 990002),
    item_ids: tuple[int, ...] = (990101, 990102),
) -> DataDragonSnapshot:
    versions_payload = [version, "99.99.900"]
    champions_payload = champion_payload(version, champion_ids)
    items_payload = item_payload(version, item_ids)
    for item in items_payload["data"].values():
        item["from"] = []
        item["into"] = []
    if len(item_ids) > 1:
        items_payload["data"][str(item_ids[0])]["into"] = [str(item_ids[1])]
        items_payload["data"][str(item_ids[1])]["from"] = [str(item_ids[0])]
    champions = ChampionCatalog.model_validate(champions_payload)
    items = ItemCatalog.model_validate(items_payload)
    documents = (
        make_document("versions", f"https://example.test/api/{version}.json", versions_payload),
        make_document(
            "champions",
            f"https://example.test/cdn/{version}/{locale}/champion.json",
            champions_payload,
        ),
        make_document(
            "items",
            f"https://example.test/cdn/{version}/{locale}/item.json",
            items_payload,
        ),
    )
    return DataDragonSnapshot(
        version=version,
        locale=locale,
        versions=tuple(versions_payload),
        champions=tuple(
            sorted(champions.data.values(), key=lambda champion: champion.champion_id)
        ),
        items=tuple(
            sorted(
                ((int(item_id), item) for item_id, item in items.data.items()),
                key=lambda entry: entry[0],
            )
        ),
        documents=documents,
        discovered_at=FIXED_TIME,
    )


def make_document(
    document_type: DocumentType,
    source_url: str,
    payload: list[Any] | dict[str, Any],
) -> SourceDocument:
    content = json.dumps(payload, ensure_ascii=True, separators=(",", ":"), sort_keys=True).encode()
    return SourceDocument(
        document_type=document_type,
        source_url=source_url,
        content=content,
        payload=payload,
        fetched_at=FIXED_TIME,
    )


def match_payload(
    match_id: str = TEST_MATCH_ID,
    *,
    first_participant_kills: int = 7,
) -> dict[str, Any]:
    puuids = [f"test-private-puuid-{index}" for index in range(1, 11)]
    positions = ("TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY")
    participants: list[dict[str, Any]] = []
    for index in range(1, 11):
        team_id = 100 if index <= 5 else 200
        position = positions[(index - 1) % 5]
        participants.append(
            {
                "participantId": index,
                "teamId": team_id,
                "championId": 265 + index,
                "championName": f"FixtureChampion{index}",
                "teamPosition": position,
                "individualPosition": position,
                "win": team_id == 100,
                "kills": first_participant_kills if index == 1 else index % 6,
                "deaths": index % 5,
                "assists": 10 + index,
                "item0": 3000 + index,
                "item1": 3100 + index,
                "item2": 0,
                "item3": 0,
                "item4": 0,
                "item5": 0,
                "item6": 3340,
                "puuid": puuids[index - 1],
                "summonerName": f"Private Summoner {index}",
                "riotIdGameName": f"Private Player {index}",
                "riotIdTagline": "QA",
            }
        )

    return {
        "metadata": {
            "dataVersion": "2",
            "matchId": match_id,
            "participants": puuids,
        },
        "info": {
            "gameId": 9_999_999_999,
            "platformId": "EUW1",
            "gameCreation": 1_760_000_000_000,
            "gameStartTimestamp": 1_760_000_010_000,
            "gameEndTimestamp": 1_760_001_810_000,
            "gameDuration": 1_800,
            "gameMode": "CLASSIC",
            "gameType": "MATCHED_GAME",
            "gameVersion": "16.13.1.1234567",
            "mapId": 11,
            "queueId": 420,
            "tournamentCode": "PRIVATE-TOURNAMENT-CODE",
            "participants": participants,
            "teams": [
                {
                    "teamId": 100,
                    "win": True,
                    "bans": [{"championId": 1, "pickTurn": 1}],
                },
                {
                    "teamId": 200,
                    "win": False,
                    "bans": [{"championId": 2, "pickTurn": 2}],
                },
            ],
        },
    }


def timeline_payload(match_id: str = TEST_MATCH_ID) -> dict[str, Any]:
    puuids = [f"test-private-puuid-{index}" for index in range(1, 11)]
    return {
        "metadata": {
            "dataVersion": "2",
            "matchId": match_id,
            "participants": puuids,
        },
        "info": {
            "frameInterval": 60_000,
            "frames": [
                {
                    "timestamp": 0,
                    "participantFrames": {
                        "1": {
                            "participantId": 1,
                            "puuid": puuids[0],
                            "level": 1,
                            "xp": 0,
                            "totalGold": 500,
                            "currentGold": 500,
                            "minionsKilled": 0,
                            "jungleMinionsKilled": 0,
                            "position": {"x": 500, "y": 500},
                        }
                    },
                    "events": [
                        {
                            "type": "ITEM_PURCHASED",
                            "timestamp": 100,
                            "participantId": 1,
                            "itemId": 1001,
                        },
                        {
                            "type": "CHAMPION_KILL",
                            "timestamp": 30_000,
                            "killerId": 1,
                            "victimId": 6,
                            "assistingParticipantIds": [2],
                            "position": {"x": 7500, "y": 7500},
                        },
                    ],
                },
                {
                    "timestamp": 60_000,
                    "participantFrames": {
                        "1": {
                            "participantId": 1,
                            "puuid": puuids[0],
                            "level": 2,
                            "xp": 280,
                            "totalGold": 850,
                            "currentGold": 0,
                            "minionsKilled": 5,
                            "jungleMinionsKilled": 0,
                            "position": {"x": 7000, "y": 7000},
                        }
                    },
                    "events": [
                        {
                            "type": "SKILL_LEVEL_UP",
                            "timestamp": 55_000,
                            "participantId": 1,
                            "skillSlot": 1,
                            "levelUpType": "NORMAL",
                        }
                    ],
                },
            ],
        },
    }


def make_match_snapshot(
    match_id: str = TEST_MATCH_ID,
    *,
    first_participant_kills: int = 7,
) -> RiotMatchSnapshot:
    match_source = match_payload(
        match_id,
        first_participant_kills=first_participant_kills,
    )
    timeline_source = timeline_payload(match_id)
    match_document = _make_riot_document(
        "match",
        f"https://europe.api.riotgames.com/lol/match/v5/matches/{match_id}",
        match_source,
    )
    timeline_document = _make_riot_document(
        "timeline",
        f"https://europe.api.riotgames.com/lol/match/v5/matches/{match_id}/timeline",
        timeline_source,
    )
    return RiotMatchSnapshot(
        regional_route="europe",
        match_id=match_id,
        match=MatchDocument.model_validate(match_source),
        timeline=TimelineDocument.model_validate(timeline_source),
        documents=(match_document, timeline_document),
    )


def _make_riot_document(
    document_type: MatchDocumentType,
    source_url: str,
    payload: dict[str, Any],
) -> RiotSourceDocument:
    content = json.dumps(payload, ensure_ascii=True, separators=(",", ":"), sort_keys=True).encode()
    return RiotSourceDocument(
        document_type=document_type,
        source_url=source_url,
        content=content,
        payload=payload,
        fetched_at=FIXED_TIME,
    )
