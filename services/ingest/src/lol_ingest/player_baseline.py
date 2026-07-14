from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from hashlib import sha256
from typing import Any, Literal

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.statistical_baseline import posterior_mean, wilson_interval

PLAYER_ALGORITHM_VERSION = "player-comfort-v1"
PlayerRunStatus = Literal["created", "unchanged"]
ROLE_MAP = {
    "TOP": "TOP",
    "JUNGLE": "JGL",
    "MIDDLE": "MID",
    "BOTTOM": "BOT",
    "UTILITY": "SUP",
}


@dataclass(frozen=True, slots=True)
class PlayerObservation:
    organization_id: int
    player_id: int
    team_id: int | None
    match_id: str
    patch: str
    champion_id: int
    role: str
    win: bool


@dataclass(frozen=True, slots=True)
class PlayerChampionMetric:
    organization_id: int
    player_id: int
    team_id: int | None
    patch: str
    champion_id: int
    role: str
    role_games: int
    games: int
    wins: int
    selection_rate: float
    selection_rate_lower: float
    selection_rate_upper: float
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float
    comfort_score: float


@dataclass(frozen=True, slots=True)
class TeamStyleMetric:
    organization_id: int
    team_id: int
    patch: str
    player_game_observations: int
    distinct_champions: int
    flex_champions: int
    pick_concentration: float
    role_distribution: dict[str, float]


@dataclass(frozen=True, slots=True)
class OrganizationPlayerBaseline:
    organization_id: int
    source_observation_count: int
    source_content_sha256: str
    player_metrics: tuple[PlayerChampionMetric, ...]
    team_metrics: tuple[TeamStyleMetric, ...]


@dataclass(frozen=True, slots=True)
class PlayerBaselinePersistResult:
    organization_id: int
    status: PlayerRunStatus
    run_id: int
    source_observation_count: int
    player_metric_count: int
    team_metric_count: int


class PlayerBaselineRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def iter_observations(
        self, spec: DraftDatasetSpec, organization_ids: tuple[int, ...]
    ) -> Iterator[PlayerObservation]:
        query = """
            with unambiguous_links as (
              select
                organization_id,
                min(player_id) as player_id,
                min(team_id) as team_id,
                puuid
              from app_private.analytics_player_account_links()
              where organization_id = any(%s::bigint[])
                and account_status = 'verified'
              group by organization_id, puuid
              having count(distinct player_id) = 1
            )
            select
              links.organization_id,
              links.player_id,
              links.team_id,
              matches.match_id,
              matches.game_patch,
              (participant.value ->> 'championId')::integer as champion_id,
              participant.value ->> 'teamPosition' as team_position,
              (participant.value ->> 'win')::boolean as win
            from riot_match.matches
            join riot_match_private.source_documents documents
              on documents.id = matches.match_document_id
            cross join lateral jsonb_array_elements(
              documents.payload -> 'info' -> 'participants'
            ) participant(value)
            join unambiguous_links links on links.puuid = participant.value ->> 'puuid'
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
              and matches.queue_id = any(%s::integer[])
              and (%s or matches.platform_id = any(%s::text[]))
              and quality.status = any(%s::text[])
              and (participant.value ->> 'championId') ~ '^[0-9]+$'
            order by links.organization_id, matches.game_creation, matches.match_id, links.player_id
        """
        parameters = (
            list(organization_ids),
            spec.date_from,
            spec.date_to,
            list(spec.patches),
            list(spec.queue_ids),
            not spec.platforms,
            list(spec.platforms),
            list(spec.quality_statuses),
        )
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.cursor(name="player_baseline_observations") as cursor,
        ):
            cursor.itersize = 500
            cursor.execute(query, parameters)
            for row in cursor:
                role = ROLE_MAP.get(str(row["team_position"]))
                if role:
                    yield PlayerObservation(
                        organization_id=int(row["organization_id"]),
                        player_id=int(row["player_id"]),
                        team_id=int(row["team_id"]) if row["team_id"] is not None else None,
                        match_id=str(row["match_id"]),
                        patch=str(row["game_patch"]),
                        champion_id=int(row["champion_id"]),
                        role=role,
                        win=bool(row["win"]),
                    )


class PlayerBaselineCalculator:
    def calculate(
        self,
        observations: Iterable[PlayerObservation],
        organization_ids: tuple[int, ...],
    ) -> tuple[OrganizationPlayerBaseline, ...]:
        by_organization: dict[int, list[PlayerObservation]] = {
            organization_id: [] for organization_id in organization_ids
        }
        for observation in observations:
            if observation.organization_id in by_organization:
                by_organization[observation.organization_id].append(observation)
        return tuple(
            self._calculate_organization(organization_id, by_organization[organization_id])
            for organization_id in sorted(by_organization)
        )

    def _calculate_organization(
        self, organization_id: int, observations: list[PlayerObservation]
    ) -> OrganizationPlayerBaseline:
        role_games: dict[tuple[int, str, str], int] = defaultdict(int)
        champion_counts: dict[tuple[int, int | None, str, int, str], list[int]] = defaultdict(
            lambda: [0, 0]
        )
        team_observations: dict[tuple[int, str], list[PlayerObservation]] = defaultdict(list)
        content_hash = sha256()
        for observation in observations:
            content_hash.update((_canonical_json(observation) + "\n").encode())
            role_games[(observation.player_id, observation.patch, observation.role)] += 1
            key = (
                observation.player_id,
                observation.team_id,
                observation.patch,
                observation.champion_id,
                observation.role,
            )
            champion_counts[key][0] += 1
            champion_counts[key][1] += int(observation.win)
            if observation.team_id is not None:
                team_observations[(observation.team_id, observation.patch)].append(observation)

        player_metrics = tuple(
            self._player_metric(
                organization_id,
                key,
                counts,
                role_games[(key[0], key[2], key[4])],
            )
            for key, counts in sorted(champion_counts.items(), key=lambda item: str(item[0]))
        )
        team_metrics = tuple(
            self._team_metric(organization_id, team_id, patch, values)
            for (team_id, patch), values in sorted(team_observations.items())
        )
        return OrganizationPlayerBaseline(
            organization_id=organization_id,
            source_observation_count=len(observations),
            source_content_sha256=content_hash.hexdigest(),
            player_metrics=player_metrics,
            team_metrics=team_metrics,
        )

    def _player_metric(
        self,
        organization_id: int,
        key: tuple[int, int | None, str, int, str],
        counts: list[int],
        total_role_games: int,
    ) -> PlayerChampionMetric:
        player_id, team_id, patch, champion_id, role = key
        games, wins = counts
        selection_lower, selection_upper = wilson_interval(games, total_role_games)
        win_lower, win_upper = wilson_interval(wins, games)
        return PlayerChampionMetric(
            organization_id, player_id, team_id, patch, champion_id, role,
            total_role_games, games, wins, games / total_role_games,
            selection_lower, selection_upper, posterior_mean(wins, games),
            win_lower, win_upper, selection_lower * 100,
        )

    def _team_metric(
        self,
        organization_id: int,
        team_id: int,
        patch: str,
        observations: list[PlayerObservation],
    ) -> TeamStyleMetric:
        champion_counts: dict[int, int] = defaultdict(int)
        champion_roles: dict[int, set[str]] = defaultdict(set)
        role_counts: dict[str, int] = defaultdict(int)
        for observation in observations:
            champion_counts[observation.champion_id] += 1
            champion_roles[observation.champion_id].add(observation.role)
            role_counts[observation.role] += 1
        total = len(observations)
        concentration = sum((count / total) ** 2 for count in champion_counts.values())
        return TeamStyleMetric(
            organization_id=organization_id,
            team_id=team_id,
            patch=patch,
            player_game_observations=total,
            distinct_champions=len(champion_counts),
            flex_champions=sum(len(roles) > 1 for roles in champion_roles.values()),
            pick_concentration=concentration,
            role_distribution={role: count / total for role, count in sorted(role_counts.items())},
        )


class PlayerBaselineService:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._repository = PlayerBaselineRepository(database_url)

    def build(
        self, spec: DraftDatasetSpec, organization_ids: tuple[int, ...]
    ) -> tuple[PlayerBaselinePersistResult, ...]:
        baselines = PlayerBaselineCalculator().calculate(
            self._repository.iter_observations(spec, organization_ids), organization_ids
        )
        return tuple(self._persist(spec, baseline) for baseline in baselines)

    def _persist(
        self, spec: DraftDatasetSpec, baseline: OrganizationPlayerBaseline
    ) -> PlayerBaselinePersistResult:
        spec_sha256 = sha256(_canonical_json(spec.canonical_filters).encode()).hexdigest()
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                insert into app.player_statistical_runs (
                  organization_id, algorithm_version, filters, parameters, spec_sha256,
                  source_observation_count, source_content_sha256, status
                ) values (%s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (
                  organization_id, algorithm_version, spec_sha256, source_content_sha256
                ) do nothing returning id
                """,
                (
                    baseline.organization_id,
                    PLAYER_ALGORITHM_VERSION,
                    Jsonb(spec.canonical_filters),
                    Jsonb({
                        "comfortDefinition": "selection_rate_wilson_lower_bound_x100",
                        "accountStatuses": ["verified"],
                    }),
                    spec_sha256,
                    baseline.source_observation_count,
                    baseline.source_content_sha256,
                    "completed" if baseline.source_observation_count else "empty",
                ),
            )
            created = cursor.fetchone()
            if created is None:
                cursor.execute(
                    """select id from app.player_statistical_runs
                    where organization_id = %s and algorithm_version = %s
                      and spec_sha256 = %s and source_content_sha256 = %s""",
                    (
                        baseline.organization_id,
                        PLAYER_ALGORITHM_VERSION,
                        spec_sha256,
                        baseline.source_content_sha256,
                    ),
                )
                existing = cursor.fetchone()
                if existing is None:
                    raise RuntimeError("Existing player baseline run could not be loaded")
                run_id = int(existing[0])
                status: PlayerRunStatus = "unchanged"
            else:
                run_id = int(created[0])
                status = "created"
                self._insert_metrics(cursor, run_id, baseline)
            connection.commit()
        return PlayerBaselinePersistResult(
            baseline.organization_id,
            status,
            run_id,
            baseline.source_observation_count,
            len(baseline.player_metrics),
            len(baseline.team_metrics),
        )

    def _insert_metrics(
        self,
        cursor: psycopg.Cursor[Any],
        run_id: int,
        baseline: OrganizationPlayerBaseline,
    ) -> None:
        cursor.executemany(
            """
            insert into app.player_champion_metrics values (
              %s, %s, %s, %s, %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s, %s, %s, %s
            )
            """,
            [
                (metric.organization_id, run_id, metric.player_id, metric.team_id,
                 metric.patch, metric.champion_id, metric.role, metric.role_games,
                 metric.games, metric.wins, metric.selection_rate,
                 metric.selection_rate_lower, metric.selection_rate_upper,
                 metric.posterior_win_rate, metric.win_rate_lower,
                 metric.win_rate_upper, metric.comfort_score)
                for metric in baseline.player_metrics
            ],
        )
        cursor.executemany(
            """
            insert into app.team_style_metrics values (
              %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            """,
            [
                (metric.organization_id, run_id, metric.team_id, metric.patch,
                 metric.player_game_observations, metric.distinct_champions,
                 metric.flex_champions, metric.pick_concentration,
                 Jsonb(metric.role_distribution))
                for metric in baseline.team_metrics
            ],
        )


def _canonical_json(value: object) -> str:
    if isinstance(value, PlayerObservation):
        value = {
            "organizationId": value.organization_id,
            "playerId": value.player_id,
            "teamId": value.team_id,
            "matchId": value.match_id,
            "patch": value.patch,
            "championId": value.champion_id,
            "role": value.role,
            "win": value.win,
        }
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
