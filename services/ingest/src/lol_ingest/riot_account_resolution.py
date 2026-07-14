from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol, cast

import httpx
import psycopg
from psycopg.rows import dict_row

from lol_ingest.riot_api import RiotAccountIdentity, RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute


@dataclass(frozen=True, slots=True)
class ClaimedAccountResolution:
    id: int
    organization_id: int
    player_account_id: int
    regional_route: RegionalRoute
    game_name: str
    tag_line: str
    attempt_count: int


@dataclass(frozen=True, slots=True)
class AccountResolutionSummary:
    processed: int
    completed: int
    failed: int
    stopped_on_global_error: bool


class RiotAccountSource(Protocol):
    def resolve_account(
        self,
        *,
        regional_route: RegionalRoute,
        game_name: str,
        tag_line: str,
    ) -> RiotAccountIdentity: ...


class AccountResolutionStore(Protocol):
    def claim_next(self) -> ClaimedAccountResolution | None: ...

    def complete(
        self,
        request: ClaimedAccountResolution,
        identity: RiotAccountIdentity,
    ) -> None: ...

    def fail(
        self,
        request: ClaimedAccountResolution,
        error_code: str,
        *,
        retry: bool,
    ) -> None: ...


class RiotAccountResolutionRepository:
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

    def claim_next(self) -> ClaimedAccountResolution | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                with candidate as (
                  select jobs.id
                  from app.riot_account_resolution_jobs jobs
                  join app.player_accounts accounts
                    on accounts.organization_id = jobs.organization_id
                    and accounts.id = jobs.player_account_id
                  where jobs.attempt_count < 10
                    and accounts.archived_at is null
                    and accounts.puuid is null
                    and accounts.status = 'verified'
                    and accounts.source_type in (
                      'organization', 'player_confirmed', 'public_documentation'
                    )
                    and (
                      (jobs.status = 'queued' and jobs.next_attempt_at <= %s)
                      or (jobs.status = 'processing' and jobs.lease_expires_at <= %s)
                    )
                  order by jobs.next_attempt_at, jobs.requested_at, jobs.id
                  for update of jobs skip locked
                  limit 1
                )
                update app.riot_account_resolution_jobs jobs
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = %s,
                    attempt_count = jobs.attempt_count + 1,
                    started_at = coalesce(jobs.started_at, %s),
                    finished_at = null,
                    last_error_code = null
                from candidate, app.player_accounts accounts
                where jobs.id = candidate.id
                  and accounts.organization_id = jobs.organization_id
                  and accounts.id = jobs.player_account_id
                returning jobs.id, jobs.organization_id, jobs.player_account_id,
                  jobs.regional_route, accounts.game_name, accounts.tag_line,
                  jobs.attempt_count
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
        return ClaimedAccountResolution(
            id=int(row["id"]),
            organization_id=int(row["organization_id"]),
            player_account_id=int(row["player_account_id"]),
            regional_route=cast(RegionalRoute, row["regional_route"]),
            game_name=str(row["game_name"]),
            tag_line=str(row["tag_line"]),
            attempt_count=int(row["attempt_count"]),
        )

    def complete(
        self,
        request: ClaimedAccountResolution,
        identity: RiotAccountIdentity,
    ) -> None:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated_account = connection.execute(
                """
                update app.player_accounts
                set puuid = %s, verified_at = coalesce(verified_at, %s), last_seen_at = %s
                where id = %s and organization_id = %s
                  and archived_at is null and status = 'verified' and puuid is null
                returning id
                """,
                (
                    identity.puuid,
                    now,
                    now,
                    request.player_account_id,
                    request.organization_id,
                ),
            ).fetchone()
            if updated_account is None:
                raise RuntimeError("Riot account changed before resolution completion")
            connection.execute(
                """
                insert into app.riot_match_discovery_jobs (
                  organization_id, player_account_id, regional_route
                ) values (%s, %s, %s)
                on conflict (organization_id, player_account_id) do update
                set regional_route = excluded.regional_route,
                    status = 'queued',
                    attempt_count = 0,
                    next_scan_at = least(app.riot_match_discovery_jobs.next_scan_at, %s),
                    lease_owner = null,
                    lease_expires_at = null,
                    last_error_code = null
                """,
                (
                    request.organization_id,
                    request.player_account_id,
                    request.regional_route,
                    now,
                ),
            )
            updated_job = connection.execute(
                """
                update app.riot_account_resolution_jobs
                set status = 'completed', lease_owner = null, lease_expires_at = null,
                    finished_at = %s, last_error_code = null
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (now, request.id, self._worker_id),
            ).fetchone()
            if updated_job is None:
                raise RuntimeError("Riot account resolution lease was lost before completion")

    def fail(
        self,
        request: ClaimedAccountResolution,
        error_code: str,
        *,
        retry: bool,
    ) -> None:
        now = datetime.now(UTC)
        should_retry = retry and request.attempt_count < 10
        delay_seconds = min(30 * (2 ** max(request.attempt_count - 1, 0)), 3600)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated = connection.execute(
                """
                update app.riot_account_resolution_jobs
                set status = %s, next_attempt_at = %s,
                    lease_owner = null, lease_expires_at = null,
                    finished_at = %s, last_error_code = %s
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (
                    "queued" if should_retry else "failed",
                    now + timedelta(seconds=delay_seconds),
                    None if should_retry else now,
                    error_code,
                    request.id,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Riot account resolution lease was lost before failure")


def run_riot_account_resolution(
    store: AccountResolutionStore,
    source: RiotAccountSource,
    *,
    max_jobs: int,
) -> AccountResolutionSummary:
    if max_jobs < 1 or max_jobs > 100:
        raise ValueError("max_jobs must be between 1 and 100")
    processed = 0
    completed = 0
    failed = 0
    stopped_on_global_error = False
    while processed < max_jobs:
        request = store.claim_next()
        if request is None:
            break
        processed += 1
        try:
            identity = source.resolve_account(
                regional_route=request.regional_route,
                game_name=request.game_name,
                tag_line=request.tag_line,
            )
            store.complete(request, identity)
        except Exception as error:
            error_code, retry, global_error = classify_account_resolution_failure(error)
            store.fail(request, error_code, retry=retry)
            failed += 1
            if global_error:
                stopped_on_global_error = True
                break
            continue
        completed += 1
    return AccountResolutionSummary(
        processed=processed,
        completed=completed,
        failed=failed,
        stopped_on_global_error=stopped_on_global_error,
    )


def classify_account_resolution_failure(error: Exception) -> tuple[str, bool, bool]:
    if isinstance(error, RiotApiError):
        global_error = error.status_code in (401, 403, 429) or error.status_code >= 500
        return error.code, global_error, global_error
    if isinstance(error, RiotApiValidationError):
        return "RIOT_ACCOUNT_SOURCE_INVALID", False, False
    if isinstance(error, httpx.TransportError):
        return "RIOT_API_TRANSPORT_FAILED", True, True
    return "RIOT_ACCOUNT_RESOLUTION_FAILED", False, False
