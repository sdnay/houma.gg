from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol, cast

import httpx
import psycopg
from psycopg.rows import dict_row

from lol_ingest.riot_api import RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute


@dataclass(frozen=True, slots=True)
class ClaimedMatchDiscovery:
    id: int
    organization_id: int
    player_account_id: int
    regional_route: RegionalRoute
    puuid: str
    attempt_count: int


@dataclass(frozen=True, slots=True)
class MatchDiscoverySummary:
    processed_accounts: int
    discovered_matches: int
    queued_matches: int
    failed: int
    stopped_on_global_error: bool


class MatchIdSource(Protocol):
    def list_match_ids(
        self,
        *,
        regional_route: RegionalRoute,
        puuid: str,
        start_time: int,
        count: int,
    ) -> tuple[str, ...]: ...


class MatchDiscoveryStore(Protocol):
    def claim_next(self) -> ClaimedMatchDiscovery | None: ...

    def complete(
        self,
        request: ClaimedMatchDiscovery,
        match_ids: tuple[str, ...],
        *,
        refresh_seconds: int,
    ) -> int: ...

    def fail(
        self,
        request: ClaimedMatchDiscovery,
        error_code: str,
        *,
        retry: bool,
    ) -> None: ...


class RiotMatchDiscoveryRepository:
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

    def claim_next(self) -> ClaimedMatchDiscovery | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                with candidate as (
                  select jobs.id
                  from app.riot_match_discovery_jobs jobs
                  join app.player_accounts accounts
                    on accounts.organization_id = jobs.organization_id
                    and accounts.id = jobs.player_account_id
                  where jobs.attempt_count < 10
                    and accounts.archived_at is null
                    and accounts.puuid is not null
                    and accounts.status = 'verified'
                    and accounts.source_type in (
                      'organization', 'player_confirmed', 'public_documentation'
                    )
                    and (
                      (jobs.status = 'queued' and jobs.next_scan_at <= %s)
                      or (jobs.status = 'processing' and jobs.lease_expires_at <= %s)
                    )
                  order by jobs.next_scan_at, jobs.id
                  for update of jobs skip locked
                  limit 1
                )
                update app.riot_match_discovery_jobs jobs
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = %s,
                    attempt_count = jobs.attempt_count + 1,
                    last_error_code = null
                from candidate, app.player_accounts accounts
                where jobs.id = candidate.id
                  and accounts.organization_id = jobs.organization_id
                  and accounts.id = jobs.player_account_id
                returning jobs.id, jobs.organization_id, jobs.player_account_id,
                  jobs.regional_route, accounts.puuid, jobs.attempt_count
                """,
                (
                    now,
                    now,
                    self._worker_id,
                    now + timedelta(seconds=self._lease_seconds),
                ),
            ).fetchone()
        if row is None:
            return None
        return ClaimedMatchDiscovery(
            id=int(row["id"]),
            organization_id=int(row["organization_id"]),
            player_account_id=int(row["player_account_id"]),
            regional_route=cast(RegionalRoute, row["regional_route"]),
            puuid=str(row["puuid"]),
            attempt_count=int(row["attempt_count"]),
        )

    def complete(
        self,
        request: ClaimedMatchDiscovery,
        match_ids: tuple[str, ...],
        *,
        refresh_seconds: int,
    ) -> int:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            source = connection.execute(
                """
                insert into app.data_sources (
                  organization_id, name, system_key, authorization_basis,
                  authorization_reference, purpose, retention_days, status,
                  status_reason, created_by_subject, reviewed_by_subject, reviewed_at
                ) values (
                  %s, 'Verified roster Riot accounts', 'verified_roster_accounts_v1',
                  'organization_owned', 'Organization-verified player Riot IDs',
                  'Automatic bounded Match-V5 history for club analysis', 365,
                  'active', 'Automatically governed from verified organization accounts',
                  'system:riot-match-discovery', 'system:riot-match-discovery', %s
                )
                on conflict (organization_id, system_key) where system_key is not null do update
                set status = case
                      when app.data_sources.status in ('suspended', 'revoked')
                        then app.data_sources.status
                      else 'active'
                    end,
                    reviewed_by_subject = coalesce(
                      app.data_sources.reviewed_by_subject,
                      excluded.reviewed_by_subject
                    ),
                    reviewed_at = coalesce(app.data_sources.reviewed_at, excluded.reviewed_at)
                returning id, status
                """,
                (request.organization_id, now),
            ).fetchone()
            if source is None or source[1] != "active":
                raise RuntimeError("Automatic Riot match source is not active")

            queued = 0
            for match_id in match_ids:
                request_row = connection.execute(
                    """
                    with inserted as (
                      insert into app.match_ingestion_requests (
                        organization_id, data_source_id, regional_route, match_id,
                        priority, requested_by_subject
                      ) values (%s, %s, %s, %s, 50, 'system:riot-match-discovery')
                      on conflict (organization_id, data_source_id, regional_route, match_id)
                      do nothing
                      returning id, true as created
                    )
                    select id, created from inserted
                    union all
                    select id, false as created
                    from app.match_ingestion_requests
                    where organization_id = %s and data_source_id = %s
                      and regional_route = %s and match_id = %s
                      and not exists (select 1 from inserted)
                    limit 1
                    """,
                    (
                        request.organization_id,
                        int(source[0]),
                        request.regional_route,
                        match_id,
                        request.organization_id,
                        int(source[0]),
                        request.regional_route,
                        match_id,
                    ),
                ).fetchone()
                if request_row is None:
                    raise RuntimeError("Discovered Riot match request could not be resolved")
                queued += int(bool(request_row[1]))
                connection.execute(
                    """
                    insert into app.player_account_match_discoveries (
                      organization_id, player_account_id, ingestion_request_id,
                      first_discovered_at, last_seen_at
                    ) values (%s, %s, %s, %s, %s)
                    on conflict (organization_id, player_account_id, ingestion_request_id)
                    do update set last_seen_at = excluded.last_seen_at
                    """,
                    (
                        request.organization_id,
                        request.player_account_id,
                        int(request_row[0]),
                        now,
                        now,
                    ),
                )

            updated = connection.execute(
                """
                update app.riot_match_discovery_jobs
                set status = 'queued', attempt_count = 0,
                    next_scan_at = %s, lease_owner = null, lease_expires_at = null,
                    last_error_code = null, last_scanned_at = %s,
                    last_discovered_count = %s, last_queued_count = %s
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (
                    now + timedelta(seconds=refresh_seconds),
                    now,
                    len(match_ids),
                    queued,
                    request.id,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Riot match discovery lease was lost before completion")
        return queued

    def fail(
        self,
        request: ClaimedMatchDiscovery,
        error_code: str,
        *,
        retry: bool,
    ) -> None:
        now = datetime.now(UTC)
        should_retry = retry and request.attempt_count < 10
        delay_seconds = min(60 * (2 ** max(request.attempt_count - 1, 0)), 3600)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            updated = connection.execute(
                """
                update app.riot_match_discovery_jobs
                set status = %s, next_scan_at = %s,
                    lease_owner = null, lease_expires_at = null,
                    last_error_code = %s
                where id = %s and status = 'processing' and lease_owner = %s
                returning id
                """,
                (
                    "queued" if should_retry else "failed",
                    now + timedelta(seconds=delay_seconds),
                    error_code,
                    request.id,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Riot match discovery lease was lost before failure")


def run_riot_match_discovery(
    store: MatchDiscoveryStore,
    source: MatchIdSource,
    *,
    max_accounts: int,
    count_per_account: int,
    lookback_days: int,
    refresh_seconds: int,
    now: datetime | None = None,
) -> MatchDiscoverySummary:
    if max_accounts < 1 or max_accounts > 25:
        raise ValueError("max_accounts must be between 1 and 25")
    if count_per_account < 1 or count_per_account > 100:
        raise ValueError("count_per_account must be between 1 and 100")
    if lookback_days < 1 or lookback_days > 365:
        raise ValueError("lookback_days must be between 1 and 365")
    if refresh_seconds < 900 or refresh_seconds > 604800:
        raise ValueError("refresh_seconds must be between 900 and 604800")

    clock = now or datetime.now(UTC)
    start_time = int((clock - timedelta(days=lookback_days)).timestamp())
    processed = discovered = queued = failed = 0
    stopped_on_global_error = False
    while processed < max_accounts:
        request = store.claim_next()
        if request is None:
            break
        processed += 1
        try:
            match_ids = source.list_match_ids(
                regional_route=request.regional_route,
                puuid=request.puuid,
                start_time=start_time,
                count=count_per_account,
            )
            queued += store.complete(
                request,
                match_ids,
                refresh_seconds=refresh_seconds,
            )
            discovered += len(match_ids)
        except Exception as error:
            error_code, retry, global_error = classify_match_discovery_failure(error)
            store.fail(request, error_code, retry=retry)
            failed += 1
            if global_error:
                stopped_on_global_error = True
                break
    return MatchDiscoverySummary(
        processed_accounts=processed,
        discovered_matches=discovered,
        queued_matches=queued,
        failed=failed,
        stopped_on_global_error=stopped_on_global_error,
    )


def classify_match_discovery_failure(error: Exception) -> tuple[str, bool, bool]:
    if isinstance(error, RiotApiError):
        global_error = error.status_code in (401, 403, 429) or error.status_code >= 500
        return error.code, global_error, global_error
    if isinstance(error, RiotApiValidationError):
        return "RIOT_MATCH_ID_SOURCE_INVALID", False, False
    if isinstance(error, httpx.TransportError):
        return "RIOT_API_TRANSPORT_FAILED", True, True
    return "RIOT_MATCH_DISCOVERY_FAILED", False, False
