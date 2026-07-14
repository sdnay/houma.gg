from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from hashlib import sha256
from typing import Literal

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.statistical_baseline import ROLE_MAP, posterior_mean, wilson_interval

GAMEPLAN_ALGORITHM_VERSION = "contextual-final-items-v1"
GameplanPersistStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class GameplanParticipant:
    match_id: str
    patch: str
    team_id: int
    champion_id: int
    role: str
    won: bool
    item_ids: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class ContextualItemSetMetric:
    patch: str
    champion_id: int
    role: str
    ally_champion_ids: tuple[int, ...]
    opponent_champion_ids: tuple[int, ...]
    item_ids: tuple[int, ...]
    games: int
    wins: int
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float


@dataclass(frozen=True, slots=True)
class GameplanBaseline:
    source_match_count: int
    source_observation_count: int
    source_content_sha256: str
    metrics: tuple[ContextualItemSetMetric, ...]


@dataclass(frozen=True, slots=True)
class GameplanPersistResult:
    status: GameplanPersistStatus
    run_id: int
    source_match_count: int
    source_observation_count: int
    metric_count: int
    source_content_sha256: str


class GameplanBaselineRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def valid_item_ids(self, patches: tuple[str, ...]) -> dict[str, set[int]]:
        query = """
            select
              patches.version_major::text || '.' || patches.version_minor::text as patch,
              item_versions.item_id
            from riot_static.item_versions
            join riot_static.patches on patches.id = item_versions.patch_id
            where item_versions.locale = 'en_US'
              and item_versions.purchasable
              and coalesce((item_versions.maps ->> '11')::boolean, false)
              and (item_versions.total_gold >= 1600 or 'Boots' = any(item_versions.tags))
              and not (item_versions.tags && array['Consumable', 'Trinket']::text[])
              and (patches.version_major::text || '.' || patches.version_minor::text)
                = any(%s::text[])
        """
        result: dict[str, set[int]] = defaultdict(set)
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(query, (list(patches),))
            for patch, item_id in cursor.fetchall():
                result[str(patch)].add(int(item_id))
        return dict(result)

    def iter_participants(self, spec: DraftDatasetSpec) -> Iterator[GameplanParticipant]:
        query = """
            select matches.match_id, matches.game_patch, participants.team_id,
              participants.champion_id, participants.team_position,
              participants.win, participants.items
            from riot_match.matches
            join riot_match.participants on participants.match_id = matches.match_id
            join lateral (
              select status
              from riot_match.normalization_reports
              where normalization_reports.match_id = matches.match_id
              order by created_at desc, ingestion_job_id desc
              limit 1
            ) quality on true
            where matches.game_creation >= %s
              and matches.game_creation < %s
              and matches.game_patch = any(%s::text[])
              and (%s or matches.queue_id = any(%s::integer[]))
              and (%s or matches.platform_id = any(%s::text[]))
              and quality.status = any(%s::text[])
            order by matches.game_creation, matches.match_id, participants.participant_id
        """
        parameters = (
            spec.date_from,
            spec.date_to,
            list(spec.patches),
            not spec.queue_ids,
            list(spec.queue_ids),
            not spec.platforms,
            list(spec.platforms),
            list(spec.quality_statuses),
        )
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.cursor(name="gameplan_participants") as cursor,
        ):
            cursor.itersize = 1_000
            cursor.execute(query, parameters)
            for row in cursor:
                role = ROLE_MAP.get(str(row["team_position"]))
                if role:
                    yield GameplanParticipant(
                        match_id=str(row["match_id"]),
                        patch=str(row["game_patch"]),
                        team_id=int(row["team_id"]),
                        champion_id=int(row["champion_id"]),
                        role=role,
                        won=bool(row["win"]),
                        item_ids=tuple(int(value) for value in row["items"]),
                    )


class GameplanBaselineCalculator:
    def calculate(
        self,
        participants: Iterable[GameplanParticipant],
        valid_item_ids: dict[str, set[int]],
    ) -> GameplanBaseline:
        by_match: dict[str, list[GameplanParticipant]] = defaultdict(list)
        content_hash = sha256()
        for participant in participants:
            content_hash.update((_canonical_json(participant) + "\n").encode())
            by_match[participant.match_id].append(participant)

        counts: dict[
            tuple[str, int, str, tuple[int, ...], tuple[int, ...], tuple[int, ...]],
            list[int],
        ] = defaultdict(lambda: [0, 0])
        observation_count = 0
        eligible_matches = 0
        for rows in by_match.values():
            teams = {
                team_id: [row for row in rows if row.team_id == team_id]
                for team_id in (100, 200)
            }
            if any(len(team) != 5 for team in teams.values()):
                continue
            eligible_matches += 1
            for team_id, team in teams.items():
                opponents = teams[200 if team_id == 100 else 100]
                opponent_ids = tuple(sorted(row.champion_id for row in opponents))
                for participant in team:
                    item_ids = tuple(
                        sorted(
                            set(participant.item_ids)
                            & valid_item_ids.get(participant.patch, set())
                        )
                    )
                    if len(item_ids) < 2:
                        continue
                    allies = tuple(
                        sorted(row.champion_id for row in team if row is not participant)
                    )
                    key = (
                        participant.patch,
                        participant.champion_id,
                        participant.role,
                        allies,
                        opponent_ids,
                        item_ids,
                    )
                    counts[key][0] += 1
                    counts[key][1] += int(participant.won)
                    observation_count += 1

        metrics = tuple(self._metric(key, value) for key, value in sorted(counts.items()))
        return GameplanBaseline(
            source_match_count=eligible_matches,
            source_observation_count=observation_count,
            source_content_sha256=content_hash.hexdigest(),
            metrics=metrics,
        )

    def _metric(
        self,
        key: tuple[str, int, str, tuple[int, ...], tuple[int, ...], tuple[int, ...]],
        counts: list[int],
    ) -> ContextualItemSetMetric:
        patch, champion_id, role, allies, opponents, items = key
        games, wins = counts
        lower, upper = wilson_interval(wins, games)
        return ContextualItemSetMetric(
            patch,
            champion_id,
            role,
            allies,
            opponents,
            items,
            games,
            wins,
            posterior_mean(wins, games),
            lower,
            upper,
        )


class GameplanBaselineService:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._repository = GameplanBaselineRepository(database_url)

    def build(self, spec: DraftDatasetSpec) -> GameplanPersistResult:
        baseline = GameplanBaselineCalculator().calculate(
            self._repository.iter_participants(spec),
            self._repository.valid_item_ids(spec.patches),
        )
        return self._persist(spec, baseline)

    def _persist(self, spec: DraftDatasetSpec, baseline: GameplanBaseline) -> GameplanPersistResult:
        spec_sha256 = sha256(_canonical_json(spec.canonical_filters).encode()).hexdigest()
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                insert into lol_analytics.gameplan_runs (
                  algorithm_version, filters, parameters, spec_sha256,
                  source_match_count, source_observation_count,
                  source_content_sha256, status
                ) values (%s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (algorithm_version, spec_sha256, source_content_sha256)
                do nothing returning id
                """,
                (
                    GAMEPLAN_ALGORITHM_VERSION,
                    Jsonb(spec.canonical_filters),
                    Jsonb({
                        "itemSet": "unordered_final_inventory",
                        "minimumItems": 2,
                        "minimumTotalGold": 1600,
                        "bootsIncluded": True,
                    }),
                    spec_sha256,
                    baseline.source_match_count,
                    baseline.source_observation_count,
                    baseline.source_content_sha256,
                    "completed" if baseline.source_observation_count else "empty",
                ),
            )
            created = cursor.fetchone()
            if created is None:
                cursor.execute(
                    """select id from lol_analytics.gameplan_runs
                    where algorithm_version = %s and spec_sha256 = %s
                      and source_content_sha256 = %s""",
                    (GAMEPLAN_ALGORITHM_VERSION, spec_sha256, baseline.source_content_sha256),
                )
                existing = cursor.fetchone()
                if existing is None:
                    raise RuntimeError("Existing gameplan run could not be loaded")
                run_id = int(existing[0])
                status: GameplanPersistStatus = "unchanged"
            else:
                run_id = int(created[0])
                status = "created"
                cursor.executemany(
                    """
                    insert into lol_analytics.contextual_item_set_metrics values (
                      %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                    )
                    """,
                    [
                        (
                            run_id,
                            metric.patch,
                            metric.champion_id,
                            metric.role,
                            list(metric.ally_champion_ids),
                            list(metric.opponent_champion_ids),
                            list(metric.item_ids),
                            metric.games,
                            metric.wins,
                            metric.posterior_win_rate,
                            metric.win_rate_lower,
                            metric.win_rate_upper,
                        )
                        for metric in baseline.metrics
                    ],
                )
            connection.commit()
        return GameplanPersistResult(
            status,
            run_id,
            baseline.source_match_count,
            baseline.source_observation_count,
            len(baseline.metrics),
            baseline.source_content_sha256,
        )


def _canonical_json(value: object) -> str:
    if isinstance(value, GameplanParticipant):
        value = {
            "matchId": value.match_id,
            "patch": value.patch,
            "teamId": value.team_id,
            "championId": value.champion_id,
            "role": value.role,
            "won": value.won,
            "itemIds": value.item_ids,
        }
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
