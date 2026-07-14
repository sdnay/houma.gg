from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

import psycopg
from psycopg.rows import dict_row

from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.statistical_baseline import (
    BaselinePersistResult,
    StatisticalBaselineService,
)


@dataclass(frozen=True, slots=True)
class AnalyticsRefreshWindow:
    patch: str
    date_from: datetime
    date_to: datetime
    queue_ids: tuple[int, ...]
    platforms: tuple[str, ...]


class AnalyticsRefreshSource(Protocol):
    def list_pending_windows(self, *, limit: int) -> tuple[AnalyticsRefreshWindow, ...]: ...


class StatisticalBaselineBuilder(Protocol):
    def build(self, spec: DraftDatasetSpec) -> BaselinePersistResult: ...


class AutomaticAnalyticsRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_pending_windows(self, *, limit: int = 4) -> tuple[AnalyticsRefreshWindow, ...]:
        if limit < 1 or limit > 20:
            raise ValueError("limit must be between 1 and 20")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                with observed as (
                  select matches.game_patch,
                    min(matches.game_creation) as date_from,
                    max(matches.game_creation) as date_to,
                    array_agg(distinct matches.queue_id order by matches.queue_id) as queue_ids,
                    array_agg(
                      distinct matches.platform_id order by matches.platform_id
                    ) as platforms,
                    max(matches.last_ingested_at) as source_updated_at
                  from riot_match.matches matches
                  join lateral (
                    select reports.status
                    from riot_match.normalization_reports reports
                    where reports.match_id = matches.match_id
                    order by reports.created_at desc, reports.ingestion_job_id desc
                    limit 1
                  ) quality on quality.status = 'passed'
                  group by matches.game_patch
                ), latest_runs as (
                  select patches.patch, max(runs.created_at) as baseline_created_at
                  from lol_analytics.baseline_runs runs
                  cross join lateral jsonb_array_elements_text(
                    runs.filters -> 'patches'
                  ) patches(patch)
                  where runs.algorithm_version = 'champion-baseline-v3'
                    and runs.status = 'completed'
                  group by patches.patch
                )
                select observed.game_patch, observed.date_from, observed.date_to,
                  observed.queue_ids, observed.platforms
                from observed
                left join latest_runs on latest_runs.patch = observed.game_patch
                where latest_runs.baseline_created_at is null
                  or observed.source_updated_at > latest_runs.baseline_created_at
                order by observed.date_to desc, observed.game_patch desc
                limit %s
                """,
                (limit,),
            ).fetchall()
        return tuple(
            AnalyticsRefreshWindow(
                patch=str(row["game_patch"]),
                date_from=row["date_from"],
                date_to=row["date_to"] + timedelta(microseconds=1),
                queue_ids=tuple(int(value) for value in row["queue_ids"]),
                platforms=tuple(str(value) for value in row["platforms"]),
            )
            for row in rows
        )


class AutomaticAnalyticsRefreshService:
    def __init__(
        self,
        source: AnalyticsRefreshSource,
        builder: StatisticalBaselineBuilder,
    ) -> None:
        self._source = source
        self._builder = builder

    @classmethod
    def from_database(cls, database_url: str) -> AutomaticAnalyticsRefreshService:
        return cls(
            AutomaticAnalyticsRepository(database_url),
            StatisticalBaselineService(database_url),
        )

    def refresh_pending(self, *, limit: int = 4) -> tuple[BaselinePersistResult, ...]:
        return tuple(
            self._builder.build(
                DraftDatasetSpec(
                    date_from=window.date_from,
                    date_to=window.date_to,
                    patches=(window.patch,),
                    queue_ids=window.queue_ids,
                    platforms=window.platforms,
                    quality_statuses=("passed",),
                )
            )
            for window in self._source.list_pending_windows(limit=limit)
        )
