from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol, cast

import httpx
import psycopg
from psycopg.rows import dict_row

from lol_ingest.riot_api import RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute
from lol_ingest.riot_match_repository import RiotMatchIngestionResult


@dataclass(frozen=True, slots=True)
class ClaimedIngestionRequest:
    id: int
    organization_id: int
    data_source_id: int
    regional_route: RegionalRoute
    match_id: str
    attempt_count: int


@dataclass(frozen=True, slots=True)
class OrganizationIngestionSummary:
    processed: int
    completed: int
    unchanged: int
    failed: int


class MatchPipeline(Protocol):
    def run(
        self,
        *,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> RiotMatchIngestionResult: ...


class OrganizationIngestionStore(Protocol):
    def claim_next(self) -> ClaimedIngestionRequest | None: ...

    def complete(
        self,
        request: ClaimedIngestionRequest,
        result: RiotMatchIngestionResult,
    ) -> None: ...

    def fail(self, request: ClaimedIngestionRequest, error_code: str) -> None: ...


class OrganizationIngestionRepository:
    def __init__(
        self,
        database_url: str,
        *,
        worker_id: str,
        lease_seconds: int = 300,
    ) -> None:
        if not worker_id.strip() or len(worker_id) > 255:
            raise ValueError("worker_id must contain between 1 and 255 characters")
        if lease_seconds < 30 or lease_seconds > 3600:
            raise ValueError("lease_seconds must be between 30 and 3600")
        self._database_url = database_url
        self._worker_id = worker_id
        self._lease_seconds = lease_seconds

    def claim_next(self) -> ClaimedIngestionRequest | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                with candidate as (
                  select requests.id
                  from app.match_ingestion_requests requests
                  join app.data_sources sources on sources.id = requests.data_source_id
                  where sources.status = 'active'
                    and requests.attempt_count < 10
                    and (
                      requests.status = 'queued'
                      or (
                        requests.status = 'processing'
                        and requests.lease_expires_at <= %s
                      )
                    )
                  order by requests.priority desc, requests.requested_at, requests.id
                  for update of requests skip locked
                  limit 1
                )
                update app.match_ingestion_requests requests
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = %s,
                    attempt_count = requests.attempt_count + 1,
                    started_at = coalesce(requests.started_at, %s),
                    finished_at = null,
                    last_error_code = null
                from candidate
                where requests.id = candidate.id
                returning requests.id, requests.organization_id, requests.data_source_id,
                  requests.regional_route, requests.match_id, requests.attempt_count
                """,
                (
                    now,
                    self._worker_id,
                    now + timedelta(seconds=self._lease_seconds),
                    now,
                ),
            ).fetchone()
        if row is None:
            return None
        return ClaimedIngestionRequest(
            id=int(row["id"]),
            organization_id=int(row["organization_id"]),
            data_source_id=int(row["data_source_id"]),
            regional_route=cast(RegionalRoute, row["regional_route"]),
            match_id=str(row["match_id"]),
            attempt_count=int(row["attempt_count"]),
        )

    def complete(
        self,
        request: ClaimedIngestionRequest,
        result: RiotMatchIngestionResult,
    ) -> None:
        if result.match_id != request.match_id:
            raise ValueError("Ingestion result does not match the claimed request")
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            source = connection.execute(
                """
                select sources.retention_days
                from app.match_ingestion_requests requests
                join app.data_sources sources on sources.id = requests.data_source_id
                where requests.id = %s
                  and requests.organization_id = %s
                  and requests.data_source_id = %s
                  and requests.status = 'processing'
                  and requests.lease_owner = %s
                  and sources.status = 'active'
                for update of requests, sources
                """,
                (
                    request.id,
                    request.organization_id,
                    request.data_source_id,
                    self._worker_id,
                ),
            ).fetchone()
            if source is None:
                raise RuntimeError("Ingestion request lease or source authorization was lost")
            access_expires_at = now + timedelta(days=int(source["retention_days"]))
            connection.execute(
                """
                insert into app.organization_matches (
                  organization_id, match_id, data_source_id, ingestion_request_id,
                  access_granted_at, access_expires_at
                ) values (%s, %s, %s, %s, %s, %s)
                on conflict (organization_id, match_id, data_source_id) do update
                set ingestion_request_id = excluded.ingestion_request_id,
                    access_granted_at = excluded.access_granted_at,
                    access_expires_at = excluded.access_expires_at
                """,
                (
                    request.organization_id,
                    request.match_id,
                    request.data_source_id,
                    request.id,
                    now,
                    access_expires_at,
                ),
            )
            updated = connection.execute(
                """
                update app.match_ingestion_requests
                set status = %s,
                    ingestion_job_id = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    finished_at = %s,
                    last_error_code = null
                where id = %s and lease_owner = %s and status = 'processing'
                returning id
                """,
                (result.status, result.job_id, now, request.id, self._worker_id),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Ingestion request lease was lost before completion")
            connection.execute(
                "update app.data_sources set last_used_at = %s where id = %s",
                (now, request.data_source_id),
            )

    def fail(self, request: ClaimedIngestionRequest, error_code: str) -> None:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated = connection.execute(
                """
                update app.match_ingestion_requests
                set status = 'failed',
                    lease_owner = null,
                    lease_expires_at = null,
                    finished_at = %s,
                    last_error_code = %s
                where id = %s and lease_owner = %s and status = 'processing'
                returning id
                """,
                (now, error_code, request.id, self._worker_id),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Ingestion request lease was lost before failure recording")


def run_organization_ingestion(
    repository: OrganizationIngestionStore,
    pipeline: MatchPipeline,
    *,
    max_jobs: int,
) -> OrganizationIngestionSummary:
    if max_jobs < 1 or max_jobs > 100:
        raise ValueError("max_jobs must be between 1 and 100")
    completed = 0
    unchanged = 0
    failed = 0
    processed = 0
    while processed < max_jobs:
        request = repository.claim_next()
        if request is None:
            break
        processed += 1
        try:
            result = pipeline.run(
                regional_route=request.regional_route,
                match_id=request.match_id,
            )
            repository.complete(request, result)
        except Exception as error:
            repository.fail(request, classify_organization_ingestion_failure(error))
            failed += 1
            continue
        if result.status == "completed":
            completed += 1
        else:
            unchanged += 1
    return OrganizationIngestionSummary(
        processed=processed,
        completed=completed,
        unchanged=unchanged,
        failed=failed,
    )


def classify_organization_ingestion_failure(error: Exception) -> str:
    if isinstance(error, RiotApiError):
        return error.code
    if isinstance(error, RiotApiValidationError):
        return "RIOT_MATCH_SOURCE_INVALID"
    if isinstance(error, httpx.TransportError):
        return "RIOT_API_TRANSPORT_FAILED"
    return "ORGANIZATION_MATCH_INGESTION_FAILED"
