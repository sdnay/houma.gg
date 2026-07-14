from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import uuid4

import psycopg
from psycopg import Cursor
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.riot_match_batch_models import RiotMatchBatchManifest

BatchRunStatus = Literal["completed", "partial", "failed"]
BatchEntryOutcome = Literal["completed", "unchanged", "failed", "not_attempted"]


@dataclass(frozen=True, slots=True)
class RiotMatchBatchCounts:
    completed: int
    unchanged: int
    failed: int
    not_attempted: int

    @property
    def total(self) -> int:
        return self.completed + self.unchanged + self.failed + self.not_attempted


@dataclass(frozen=True, slots=True)
class RiotMatchBatchResumeState:
    run_id: int
    pending_ordinals: tuple[int, ...]
    counts: RiotMatchBatchCounts
    attempt_count: int


class RiotMatchBatchRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._worker_id = f"match-batch-{uuid4()}"
        self._lease_duration = timedelta(minutes=5)

    def start_run(self, manifest: RiotMatchBatchManifest, *, source_name: str) -> int:
        if not source_name or len(source_name) > 255 or "/" in source_name or "\\" in source_name:
            raise ValueError("Match batch source name must be a safe basename")

        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            now = datetime.now(UTC)
            row = connection.execute(
                """
                insert into riot_match.batch_runs (
                  schema_version,
                  manifest_sha256,
                  source_name,
                  manifest,
                  status,
                  requested_count,
                  started_at,
                  lease_owner,
                  lease_expires_at,
                  heartbeat_at
                ) values (%s, %s, %s, %s, 'running', %s, %s, %s, %s, %s)
                returning id
                """,
                (
                    manifest.schema_version,
                    manifest.checksum,
                    source_name,
                    Jsonb(manifest.canonical_payload),
                    len(manifest.requests),
                    now,
                    self._worker_id,
                    now + self._lease_duration,
                    now,
                ),
            ).fetchone()
            if row is None:
                raise RuntimeError("Match batch run did not return an id")
            run_id = int(row["id"])
            with connection.cursor() as cursor:
                typed_cursor: Cursor[dict[str, Any]] = cursor
                typed_cursor.executemany(
                    """
                    insert into riot_match.batch_entries (
                      batch_run_id,
                      ordinal,
                      regional_route,
                      match_id,
                      outcome
                    ) values (%s, %s, %s, %s, 'pending')
                    """,
                    [
                        (
                            run_id,
                            ordinal,
                            request.regional_route,
                            request.match_id,
                        )
                        for ordinal, request in enumerate(manifest.requests, start=1)
                    ],
                )
        return run_id

    def resume_run(
        self,
        run_id: int,
        manifest: RiotMatchBatchManifest,
    ) -> RiotMatchBatchResumeState:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                update riot_match.batch_runs
                set lease_owner = %s,
                    lease_expires_at = %s,
                    heartbeat_at = %s,
                    attempt_count = attempt_count + 1
                where id = %s
                  and status = 'running'
                  and manifest_sha256 = %s
                  and schema_version = %s
                  and (lease_expires_at is null or lease_expires_at <= %s or lease_owner = %s)
                returning requested_count, completed_count, unchanged_count, failed_count,
                  not_attempted_count, attempt_count
                """,
                (
                    self._worker_id,
                    now + self._lease_duration,
                    now,
                    run_id,
                    manifest.checksum,
                    manifest.schema_version,
                    now,
                    self._worker_id,
                ),
            ).fetchone()
            if row is None:
                raise RuntimeError(
                    "Batch run is not resumable, is leased, or has a different manifest"
                )
            entries = connection.execute(
                """
                select ordinal, regional_route, match_id
                from riot_match.batch_entries
                where batch_run_id = %s
                order by ordinal
                """,
                (run_id,),
            ).fetchall()
            if len(entries) != int(row["requested_count"]):
                raise RuntimeError("Batch run entries do not match its requested count")
            for entry in entries:
                request = manifest.requests[int(entry["ordinal"]) - 1]
                if (
                    request.regional_route != entry["regional_route"]
                    or request.match_id != entry["match_id"]
                ):
                    raise RuntimeError("Batch manifest does not match persisted entries")
            pending = connection.execute(
                """
                select ordinal from riot_match.batch_entries
                where batch_run_id = %s and outcome = 'pending'
                order by ordinal
                """,
                (run_id,),
            ).fetchall()
        return RiotMatchBatchResumeState(
            run_id=run_id,
            pending_ordinals=tuple(int(entry["ordinal"]) for entry in pending),
            counts=RiotMatchBatchCounts(
                completed=int(row["completed_count"]),
                unchanged=int(row["unchanged_count"]),
                failed=int(row["failed_count"]),
                not_attempted=int(row["not_attempted_count"]),
            ),
            attempt_count=int(row["attempt_count"]),
        )

    def record_outcome(
        self,
        run_id: int,
        ordinal: int,
        *,
        outcome: BatchEntryOutcome,
        ingestion_job_id: int | None,
        error_code: str | None,
    ) -> None:
        if outcome in ("completed", "unchanged"):
            if ingestion_job_id is None or error_code is not None:
                raise ValueError("Successful batch entries require a job and no error code")
        elif outcome == "failed":
            if ingestion_job_id is None or error_code is None:
                raise ValueError("Failed batch entries require a job and an error code")
        elif ingestion_job_id is not None or error_code is None:
            raise ValueError("Not-attempted batch entries require only an error code")

        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            now = datetime.now(UTC)
            row = connection.execute(
                """
                update riot_match.batch_entries
                set outcome = %s,
                    ingestion_job_id = %s,
                    error_code = %s,
                    updated_at = %s
                where batch_run_id = %s and ordinal = %s and outcome = 'pending'
                returning ordinal
                """,
                (
                    outcome,
                    ingestion_job_id,
                    error_code,
                    now,
                    run_id,
                    ordinal,
                ),
            ).fetchone()
            if row is None:
                raise RuntimeError("Match batch entry is missing or already finalized")
            connection.execute(
                """
                update riot_match.batch_runs set heartbeat_at = %s, lease_expires_at = %s
                where id = %s and status = 'running' and lease_owner = %s
                """,
                (now, now + self._lease_duration, run_id, self._worker_id),
            )

    def finish_run(
        self,
        run_id: int,
        *,
        status: BatchRunStatus,
        counts: RiotMatchBatchCounts,
    ) -> None:
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                update riot_match.batch_runs
                set status = %s,
                    completed_count = %s,
                    unchanged_count = %s,
                    failed_count = %s,
                    not_attempted_count = %s,
                    finished_at = %s,
                    heartbeat_at = %s,
                    lease_owner = null,
                    lease_expires_at = null
                where id = %s and status = 'running' and requested_count = %s
                  and lease_owner = %s
                returning id
                """,
                (
                    status,
                    counts.completed,
                    counts.unchanged,
                    counts.failed,
                    counts.not_attempted,
                    datetime.now(UTC),
                    datetime.now(UTC),
                    run_id,
                    counts.total,
                    self._worker_id,
                ),
            ).fetchone()
            if row is None:
                raise RuntimeError(
                    "Match batch run is missing, finalized, or has invalid counts"
                )
