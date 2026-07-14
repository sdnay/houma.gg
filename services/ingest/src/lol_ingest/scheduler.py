from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal, Protocol, cast
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row

from lol_ingest.freshness import FreshnessStatus, PersistedFreshness

ScheduleStatus = Literal["current", "stale", "missing", "ahead", "failed"]


@dataclass(frozen=True, slots=True)
class ClaimedFreshnessSchedule:
    id: int
    locale: str
    interval_seconds: int
    previous_status: ScheduleStatus | None


@dataclass(frozen=True, slots=True)
class SchedulerOutcome:
    state: str
    schedule_id: int | None = None
    freshness: PersistedFreshness | None = None
    error_code: str | None = None


class FreshnessChecker(Protocol):
    def check(self, locale: str) -> PersistedFreshness: ...


class SchedulerStore(Protocol):
    def claim_due(self) -> ClaimedFreshnessSchedule | None: ...

    def complete(
        self,
        schedule: ClaimedFreshnessSchedule,
        freshness: PersistedFreshness,
    ) -> None: ...

    def fail(self, schedule: ClaimedFreshnessSchedule, error_code: str) -> None: ...


class IngestionSchedulerRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._worker_id = f"freshness-{uuid4()}"

    def claim_due(self) -> ClaimedFreshnessSchedule | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                with due as (
                  select id from riot_static.ingestion_schedules
                  where enabled and next_run_at <= %s
                    and (lease_expires_at is null or lease_expires_at <= %s)
                  order by next_run_at, id
                  for update skip locked
                  limit 1
                )
                update riot_static.ingestion_schedules schedule
                set lease_owner = %s,
                    lease_expires_at = %s,
                    last_started_at = %s,
                    updated_at = %s
                from due
                where schedule.id = due.id
                returning schedule.id, schedule.locale, schedule.interval_seconds,
                  schedule.last_status
                """,
                (now, now, self._worker_id, now + timedelta(minutes=5), now, now),
            ).fetchone()
        if row is None:
            return None
        return ClaimedFreshnessSchedule(
            id=int(row["id"]),
            locale=str(row["locale"]),
            interval_seconds=int(row["interval_seconds"]),
            previous_status=cast(ScheduleStatus | None, row["last_status"]),
        )

    def complete(
        self,
        schedule: ClaimedFreshnessSchedule,
        freshness: PersistedFreshness,
    ) -> None:
        report = freshness.report
        now = datetime.now(UTC)
        severity = _alert_severity(schedule.previous_status, report.status, report.lag_versions)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            updated = connection.execute(
                """
                update riot_static.ingestion_schedules
                set next_run_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    last_finished_at = %s,
                    last_status = %s,
                    last_error_code = null,
                    updated_at = %s
                where id = %s and lease_owner = %s
                returning id
                """,
                (
                    now + timedelta(seconds=schedule.interval_seconds),
                    now,
                    report.status,
                    now,
                    schedule.id,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Freshness schedule lease was lost before completion")
            if severity is not None:
                dedupe_key = (
                    f"{report.source}:{report.locale}:{report.status}:"
                    f"{report.official_version}:{report.ingested_version or 'none'}"
                )
                connection.execute(
                    """
                    insert into riot_static.freshness_alerts (
                      freshness_check_id, source, locale, severity, status,
                      official_version, ingested_version, lag_versions, dedupe_key
                    ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    on conflict (dedupe_key) do nothing
                    """,
                    (
                        freshness.id,
                        report.source,
                        report.locale,
                        severity,
                        report.status,
                        report.official_version,
                        report.ingested_version,
                        report.lag_versions,
                        dedupe_key,
                    ),
                )

    def fail(self, schedule: ClaimedFreshnessSchedule, error_code: str) -> None:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            connection.execute(
                """
                update riot_static.ingestion_schedules
                set next_run_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    last_finished_at = %s,
                    last_status = 'failed',
                    last_error_code = %s,
                    updated_at = %s
                where id = %s and lease_owner = %s
                """,
                (now + timedelta(minutes=5), now, error_code, now, schedule.id, self._worker_id),
            )


def run_once(
    repository: SchedulerStore,
    checker: FreshnessChecker,
) -> SchedulerOutcome:
    schedule = repository.claim_due()
    if schedule is None:
        return SchedulerOutcome(state="idle")
    try:
        freshness = checker.check(schedule.locale)
        repository.complete(schedule, freshness)
    except Exception as error:
        error_code = _error_code(error)
        repository.fail(schedule, error_code)
        return SchedulerOutcome(
            state="failed",
            schedule_id=schedule.id,
            error_code=error_code,
        )
    return SchedulerOutcome(
        state="completed",
        schedule_id=schedule.id,
        freshness=freshness,
    )


def _alert_severity(
    previous_status: ScheduleStatus | None,
    status: FreshnessStatus,
    lag_versions: int | None,
) -> str | None:
    if status == "current":
        return "recovery" if previous_status not in (None, "current") else None
    if status == "missing" or (lag_versions is not None and lag_versions >= 2):
        return "critical"
    return "warning"


def _error_code(error: Exception) -> str:
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"FRESHNESS_{name}"[:80]
