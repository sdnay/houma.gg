from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol

import httpx
import psycopg
from psycopg.rows import dict_row

from lol_ingest.esports_catalog import EsportsCatalogSyncResult
from lol_ingest.esports_provider import EsportsProviderError, EsportsTeam


@dataclass(frozen=True, slots=True)
class ClaimedClubDiscovery:
    id: int
    organization_id: int
    query: str
    attempt_count: int


@dataclass(frozen=True, slots=True)
class ClubDiscoverySummary:
    processed: int
    completed: int
    failed: int
    discovered_teams: int


class ClubDiscoveryProvider(Protocol):
    def search_teams(self, query: str, *, limit: int = 10) -> tuple[EsportsTeam, ...]: ...

    def fetch_team(self, identifier: str) -> EsportsTeam: ...


class ClubDiscoveryCatalog(Protocol):
    def sync_team(self, team: EsportsTeam) -> EsportsCatalogSyncResult: ...


class ClubDiscoveryStore(Protocol):
    def claim_next(self) -> ClaimedClubDiscovery | None: ...

    def complete(self, request: ClaimedClubDiscovery, result_count: int) -> None: ...

    def fail(self, request: ClaimedClubDiscovery, error_code: str) -> None: ...


class ClubDiscoveryRepository:
    def __init__(
        self,
        database_url: str,
        *,
        worker_id: str,
        lease_seconds: int = 180,
    ) -> None:
        if not worker_id.strip() or len(worker_id) > 255:
            raise ValueError("worker_id must contain between 1 and 255 characters")
        if lease_seconds < 30 or lease_seconds > 900:
            raise ValueError("lease_seconds must be between 30 and 900")
        self._database_url = database_url
        self._worker_id = worker_id
        self._lease_seconds = lease_seconds

    def claim_next(self) -> ClaimedClubDiscovery | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                with candidate as (
                  select id
                  from app.club_discovery_requests
                  where attempt_count < 10
                    and (
                      (status = 'queued' and next_attempt_at <= %s)
                      or (status = 'processing' and lease_expires_at <= %s)
                    )
                  order by next_attempt_at, requested_at, id
                  for update skip locked
                  limit 1
                )
                update app.club_discovery_requests requests
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = %s,
                    attempt_count = requests.attempt_count + 1,
                    started_at = coalesce(requests.started_at, %s),
                    finished_at = null,
                    last_error_code = null
                from candidate
                where requests.id = candidate.id
                returning requests.id, requests.organization_id, requests.query,
                  requests.attempt_count
                """,
                (
                    now,
                    now,
                    self._worker_id,
                    now + timedelta(seconds=self._lease_seconds),
                    now,
                ),
            ).fetchone()
        if row is None:
            return None
        return ClaimedClubDiscovery(
            id=int(row["id"]),
            organization_id=int(row["organization_id"]),
            query=str(row["query"]),
            attempt_count=int(row["attempt_count"]),
        )

    def complete(self, request: ClaimedClubDiscovery, result_count: int) -> None:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated = connection.execute(
                """
                update app.club_discovery_requests
                set status = 'completed', result_count = %s,
                    lease_owner = null, lease_expires_at = null,
                    finished_at = %s, last_error_code = null
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (result_count, now, request.id, self._worker_id),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Club discovery lease was lost before completion")

    def fail(self, request: ClaimedClubDiscovery, error_code: str) -> None:
        now = datetime.now(UTC)
        terminal = request.attempt_count >= 10
        delay_seconds = min(30 * (2 ** max(request.attempt_count - 1, 0)), 3600)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated = connection.execute(
                """
                update app.club_discovery_requests
                set status = %s,
                    next_attempt_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    finished_at = %s,
                    last_error_code = %s
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (
                    "failed" if terminal else "queued",
                    now + timedelta(seconds=delay_seconds),
                    now if terminal else None,
                    error_code,
                    request.id,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Club discovery lease was lost before failure recording")


def run_club_discovery(
    store: ClubDiscoveryStore,
    provider: ClubDiscoveryProvider,
    catalog: ClubDiscoveryCatalog,
    *,
    max_jobs: int = 5,
) -> ClubDiscoverySummary:
    if max_jobs < 1 or max_jobs > 25:
        raise ValueError("max_jobs must be between 1 and 25")
    processed = 0
    completed = 0
    failed = 0
    discovered_teams = 0
    while processed < max_jobs:
        request = store.claim_next()
        if request is None:
            break
        processed += 1
        try:
            teams = provider.search_teams(request.query, limit=10)
            for candidate in teams:
                team = (
                    candidate
                    if candidate.players
                    else provider.fetch_team(candidate.external_id)
                )
                catalog.sync_team(team)
            store.complete(request, len(teams))
        except Exception as error:
            store.fail(request, classify_club_discovery_failure(error))
            failed += 1
            continue
        completed += 1
        discovered_teams += len(teams)
    return ClubDiscoverySummary(
        processed=processed,
        completed=completed,
        failed=failed,
        discovered_teams=discovered_teams,
    )


def classify_club_discovery_failure(error: Exception) -> str:
    if isinstance(error, EsportsProviderError):
        return error.code
    if isinstance(error, httpx.TransportError):
        return "ESPORTS_PROVIDER_TRANSPORT_FAILED"
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"CLUB_DISCOVERY_{name}"[:80]
