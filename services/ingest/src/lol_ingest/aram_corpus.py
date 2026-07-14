from __future__ import annotations

import math
from dataclasses import dataclass
from hashlib import sha256
from typing import Literal, Protocol, cast

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.riot_match_models import RegionalRoute

ALGORITHM_VERSION = "aram-global-corpus-v1"
PRIOR_ALPHA = 0.5
PRIOR_BETA = 0.5
WILSON_Z = 1.959963984540054
RefreshStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class AramCorpusWindow:
    patch: str
    queue_id: int


@dataclass(frozen=True, slots=True)
class AramCoverageMetric:
    regional_route: RegionalRoute
    matches: int
    participants: int
    first_game_at: object
    last_game_at: object


@dataclass(frozen=True, slots=True)
class AramChampionMetric:
    champion_id: int
    observations: int
    wins: int
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float


@dataclass(frozen=True, slots=True)
class AramItemMetric:
    champion_id: int
    item_id: int
    champion_observations: int
    item_observations: int
    wins: int
    selection_rate: float
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float


@dataclass(frozen=True, slots=True)
class AramCorpusSnapshot:
    window: AramCorpusWindow
    source_match_count: int
    source_participant_count: int
    source_content_sha256: str
    coverage: tuple[AramCoverageMetric, ...]
    champions: tuple[AramChampionMetric, ...]
    items: tuple[AramItemMetric, ...]


@dataclass(frozen=True, slots=True)
class AramCorpusRefreshResult:
    status: RefreshStatus
    run_id: int
    patch: str
    queue_id: int
    source_match_count: int
    source_participant_count: int
    champion_metric_count: int
    item_metric_count: int
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class AramCorpusRefreshSummary:
    synchronized_matches: int
    results: tuple[AramCorpusRefreshResult, ...]


class AramCorpusStore(Protocol):
    def synchronize_matches(self) -> int: ...

    def list_candidate_windows(self, *, limit: int) -> tuple[AramCorpusWindow, ...]: ...

    def build_snapshot(self, window: AramCorpusWindow) -> AramCorpusSnapshot: ...

    def persist(self, snapshot: AramCorpusSnapshot) -> AramCorpusRefreshResult: ...


class AramCorpusRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def synchronize_matches(self) -> int:
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            removed = connection.execute(
                """
                delete from lol_analytics.aram_corpus_matches corpus
                where not exists (
                  select 1
                  from riot_match.matches matches
                  join lol_analytics.aram_queue_registry queues
                    on queues.queue_id = matches.queue_id and queues.active
                  join lateral (
                    select reports.status
                    from riot_match.normalization_reports reports
                    where reports.match_id = matches.match_id
                    order by reports.created_at desc, reports.ingestion_job_id desc
                    limit 1
                  ) quality on quality.status = 'passed'
                  where matches.match_id = corpus.match_id
                )
                """
            ).rowcount
            upserted = connection.execute(
                """
                insert into lol_analytics.aram_corpus_matches (
                  match_id, queue_id, patch, regional_route, game_creation,
                  source_last_ingested_at, quality_status
                )
                select matches.match_id, matches.queue_id, matches.game_patch,
                  matches.regional_route, matches.game_creation,
                  matches.last_ingested_at, quality.status
                from riot_match.matches matches
                join lol_analytics.aram_queue_registry queues
                  on queues.queue_id = matches.queue_id and queues.active
                join lateral (
                  select reports.status
                  from riot_match.normalization_reports reports
                  where reports.match_id = matches.match_id
                  order by reports.created_at desc, reports.ingestion_job_id desc
                  limit 1
                ) quality on quality.status = 'passed'
                on conflict (match_id) do update
                set queue_id = excluded.queue_id,
                    patch = excluded.patch,
                    regional_route = excluded.regional_route,
                    game_creation = excluded.game_creation,
                    source_last_ingested_at = excluded.source_last_ingested_at,
                    quality_status = excluded.quality_status
                where lol_analytics.aram_corpus_matches.source_last_ingested_at
                  < excluded.source_last_ingested_at
                """
            ).rowcount
        return removed + upserted

    def list_candidate_windows(self, *, limit: int) -> tuple[AramCorpusWindow, ...]:
        if limit < 1 or limit > 20:
            raise ValueError("limit must be between 1 and 20")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                with source_windows as (
                  select patch, queue_id, max(source_last_ingested_at) as source_updated_at,
                    max(game_creation) as latest_game_at
                  from lol_analytics.aram_corpus_matches
                  group by patch, queue_id
                ), latest_runs as (
                  select distinct on (patch, queue_id)
                    patch, queue_id, created_at
                  from lol_analytics.aram_corpus_runs
                  where algorithm_version = %s and status = 'completed'
                  order by patch, queue_id, created_at desc, id desc
                )
                select source.patch, source.queue_id
                from source_windows source
                left join latest_runs latest
                  on latest.patch = source.patch and latest.queue_id = source.queue_id
                order by
                  (latest.created_at is null or source.source_updated_at > latest.created_at) desc,
                  source.latest_game_at desc,
                  source.patch desc,
                  source.queue_id
                limit %s
                """,
                (ALGORITHM_VERSION, limit),
            ).fetchall()
        return tuple(
            AramCorpusWindow(patch=str(row["patch"]), queue_id=int(row["queue_id"]))
            for row in rows
        )

    def build_snapshot(self, window: AramCorpusWindow) -> AramCorpusSnapshot:
        fingerprint = sha256()
        source_match_count = 0
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            with connection.cursor(name="aram_corpus_fingerprint") as cursor:
                cursor.execute(
                    """
                    select corpus.match_id, matches.match_sha256, matches.timeline_sha256
                    from lol_analytics.aram_corpus_matches corpus
                    join riot_match.matches matches on matches.match_id = corpus.match_id
                    where corpus.patch = %s and corpus.queue_id = %s
                    order by corpus.match_id
                    """,
                    (window.patch, window.queue_id),
                )
                for row in cursor:
                    source_match_count += 1
                    fingerprint.update(
                        (
                            f"{row['match_id']}|{row['match_sha256']}|"
                            f"{row['timeline_sha256'] or ''}\n"
                        ).encode("ascii")
                    )

            coverage_rows = connection.execute(
                """
                select corpus.regional_route,
                  count(distinct corpus.match_id)::integer as matches,
                  count(participants.participant_id)::integer as participants,
                  min(corpus.game_creation) as first_game_at,
                  max(corpus.game_creation) as last_game_at
                from lol_analytics.aram_corpus_matches corpus
                join riot_match.participants participants on participants.match_id = corpus.match_id
                where corpus.patch = %s and corpus.queue_id = %s
                group by corpus.regional_route
                order by corpus.regional_route
                """,
                (window.patch, window.queue_id),
            ).fetchall()
            champion_rows = connection.execute(
                """
                select participants.champion_id,
                  count(*)::integer as observations,
                  count(*) filter (where participants.win)::integer as wins
                from lol_analytics.aram_corpus_matches corpus
                join riot_match.participants participants on participants.match_id = corpus.match_id
                join riot_static.champions champions on champions.id = participants.champion_id
                where corpus.patch = %s and corpus.queue_id = %s
                group by participants.champion_id
                order by participants.champion_id
                """,
                (window.patch, window.queue_id),
            ).fetchall()
            item_rows = connection.execute(
                """
                with champion_totals as (
                  select participants.champion_id, count(*)::integer as observations
                  from lol_analytics.aram_corpus_matches corpus
                  join riot_match.participants participants
                    on participants.match_id = corpus.match_id
                  join riot_static.champions champions
                    on champions.id = participants.champion_id
                  where corpus.patch = %s and corpus.queue_id = %s
                  group by participants.champion_id
                )
                select participants.champion_id, inventory.item_id,
                  totals.observations as champion_observations,
                  count(*)::integer as item_observations,
                  count(*) filter (where participants.win)::integer as wins
                from lol_analytics.aram_corpus_matches corpus
                join riot_match.participants participants on participants.match_id = corpus.match_id
                join champion_totals totals on totals.champion_id = participants.champion_id
                cross join lateral (
                  select distinct observed.item_id
                  from unnest(participants.items) as observed(item_id)
                  join riot_static.items known_items on known_items.id = observed.item_id
                  where observed.item_id > 0
                ) inventory
                where corpus.patch = %s and corpus.queue_id = %s
                group by participants.champion_id, inventory.item_id, totals.observations
                order by participants.champion_id, inventory.item_id
                """,
                (window.patch, window.queue_id, window.patch, window.queue_id),
            ).fetchall()

        coverage = tuple(
            AramCoverageMetric(
                regional_route=cast(RegionalRoute, row["regional_route"]),
                matches=int(row["matches"]),
                participants=int(row["participants"]),
                first_game_at=row["first_game_at"],
                last_game_at=row["last_game_at"],
            )
            for row in coverage_rows
        )
        champions = tuple(
            champion_metric(
                champion_id=int(row["champion_id"]),
                observations=int(row["observations"]),
                wins=int(row["wins"]),
            )
            for row in champion_rows
        )
        items = tuple(
            item_metric(
                champion_id=int(row["champion_id"]),
                item_id=int(row["item_id"]),
                champion_observations=int(row["champion_observations"]),
                item_observations=int(row["item_observations"]),
                wins=int(row["wins"]),
            )
            for row in item_rows
        )
        source_participant_count = sum(metric.participants for metric in coverage)
        if source_match_count < 1 or source_participant_count < 1:
            raise RuntimeError("ARAM corpus window became empty during refresh")
        return AramCorpusSnapshot(
            window=window,
            source_match_count=source_match_count,
            source_participant_count=source_participant_count,
            source_content_sha256=fingerprint.hexdigest(),
            coverage=coverage,
            champions=champions,
            items=items,
        )

    def persist(self, snapshot: AramCorpusSnapshot) -> AramCorpusRefreshResult:
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            created = connection.execute(
                """
                insert into lol_analytics.aram_corpus_runs (
                  algorithm_version, patch, queue_id, source_match_count,
                  source_participant_count, source_content_sha256, parameters, status
                ) values (%s, %s, %s, %s, %s, %s, %s, 'completed')
                on conflict (algorithm_version, patch, queue_id, source_content_sha256)
                do nothing
                returning id
                """,
                (
                    ALGORITHM_VERSION,
                    snapshot.window.patch,
                    snapshot.window.queue_id,
                    snapshot.source_match_count,
                    snapshot.source_participant_count,
                    snapshot.source_content_sha256,
                    Jsonb(
                        {
                            "posterior": {"alpha": PRIOR_ALPHA, "beta": PRIOR_BETA},
                            "uncertainty": {"method": "wilson_score", "z": WILSON_Z},
                            "inventorySemantics": "unordered_final_inventory",
                            "coverageSemantics": "observed_not_exhaustive",
                            "augmentOutcomeMetrics": False,
                        }
                    ),
                ),
            ).fetchone()
            status: RefreshStatus = "created"
            if created is None:
                existing = connection.execute(
                    """
                    select id from lol_analytics.aram_corpus_runs
                    where algorithm_version = %s and patch = %s and queue_id = %s
                      and source_content_sha256 = %s
                    """,
                    (
                        ALGORITHM_VERSION,
                        snapshot.window.patch,
                        snapshot.window.queue_id,
                        snapshot.source_content_sha256,
                    ),
                ).fetchone()
                if existing is None:
                    raise RuntimeError("Existing ARAM corpus run could not be loaded")
                run_id = int(existing[0])
                status = "unchanged"
            else:
                run_id = int(created[0])
                self._persist_metrics(connection, run_id, snapshot)

        return AramCorpusRefreshResult(
            status=status,
            run_id=run_id,
            patch=snapshot.window.patch,
            queue_id=snapshot.window.queue_id,
            source_match_count=snapshot.source_match_count,
            source_participant_count=snapshot.source_participant_count,
            champion_metric_count=len(snapshot.champions),
            item_metric_count=len(snapshot.items),
            source_content_sha256=snapshot.source_content_sha256,
        )

    @staticmethod
    def _persist_metrics(
        connection: psycopg.Connection[tuple[object, ...]],
        run_id: int,
        snapshot: AramCorpusSnapshot,
    ) -> None:
        with connection.cursor() as cursor:
            cursor.executemany(
                """
                insert into lol_analytics.aram_corpus_coverage (
                  corpus_run_id, regional_route, matches, participants,
                  first_game_at, last_game_at
                ) values (%s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        run_id,
                        metric.regional_route,
                        metric.matches,
                        metric.participants,
                        metric.first_game_at,
                        metric.last_game_at,
                    )
                    for metric in snapshot.coverage
                ],
            )
            cursor.executemany(
                """
                insert into lol_analytics.aram_champion_metrics (
                  corpus_run_id, champion_id, observations, wins,
                  posterior_win_rate, win_rate_lower, win_rate_upper
                ) values (%s, %s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        run_id,
                        metric.champion_id,
                        metric.observations,
                        metric.wins,
                        metric.posterior_win_rate,
                        metric.win_rate_lower,
                        metric.win_rate_upper,
                    )
                    for metric in snapshot.champions
                ],
            )
            if snapshot.items:
                cursor.executemany(
                    """
                    insert into lol_analytics.aram_champion_item_metrics (
                      corpus_run_id, champion_id, item_id, champion_observations,
                      item_observations, wins, selection_rate, posterior_win_rate,
                      win_rate_lower, win_rate_upper, inventory_semantics
                    ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                      'unordered_final_inventory')
                    """,
                    [
                        (
                            run_id,
                            metric.champion_id,
                            metric.item_id,
                            metric.champion_observations,
                            metric.item_observations,
                            metric.wins,
                            metric.selection_rate,
                            metric.posterior_win_rate,
                            metric.win_rate_lower,
                            metric.win_rate_upper,
                        )
                        for metric in snapshot.items
                    ],
                )


class AramCorpusRefreshService:
    def __init__(self, store: AramCorpusStore) -> None:
        self._store = store

    @classmethod
    def from_database(cls, database_url: str) -> AramCorpusRefreshService:
        return cls(AramCorpusRepository(database_url))

    def refresh(self, *, limit: int = 4) -> AramCorpusRefreshSummary:
        if limit < 1 or limit > 20:
            raise ValueError("limit must be between 1 and 20")
        synchronized_matches = self._store.synchronize_matches()
        results = tuple(
            self._store.persist(self._store.build_snapshot(window))
            for window in self._store.list_candidate_windows(limit=limit)
        )
        return AramCorpusRefreshSummary(
            synchronized_matches=synchronized_matches,
            results=results,
        )


def champion_metric(*, champion_id: int, observations: int, wins: int) -> AramChampionMetric:
    posterior, lower, upper = outcome_estimates(wins, observations)
    return AramChampionMetric(
        champion_id=champion_id,
        observations=observations,
        wins=wins,
        posterior_win_rate=posterior,
        win_rate_lower=lower,
        win_rate_upper=upper,
    )


def item_metric(
    *,
    champion_id: int,
    item_id: int,
    champion_observations: int,
    item_observations: int,
    wins: int,
) -> AramItemMetric:
    if champion_observations < item_observations:
        raise ValueError("Item observations cannot exceed champion observations")
    posterior, lower, upper = outcome_estimates(wins, item_observations)
    return AramItemMetric(
        champion_id=champion_id,
        item_id=item_id,
        champion_observations=champion_observations,
        item_observations=item_observations,
        wins=wins,
        selection_rate=item_observations / champion_observations,
        posterior_win_rate=posterior,
        win_rate_lower=lower,
        win_rate_upper=upper,
    )


def outcome_estimates(wins: int, observations: int) -> tuple[float, float, float]:
    if observations < 1 or wins < 0 or wins > observations:
        raise ValueError("Outcome counts are invalid")
    posterior = (wins + PRIOR_ALPHA) / (observations + PRIOR_ALPHA + PRIOR_BETA)
    observed = wins / observations
    z_squared = WILSON_Z * WILSON_Z
    denominator = 1 + z_squared / observations
    centre = observed + z_squared / (2 * observations)
    margin = WILSON_Z * math.sqrt(
        (observed * (1 - observed) + z_squared / (4 * observations)) / observations
    )
    lower = max(0.0, (centre - margin) / denominator)
    upper = min(1.0, (centre + margin) / denominator)
    return posterior, lower, upper
