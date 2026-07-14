from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any, cast

import psycopg
from psycopg.rows import dict_row

from lol_ingest.esports_provider import (
    EsportsMatch,
    EsportsMatchPage,
    EsportsMatchScope,
    EsportsMatchTeam,
)


@dataclass(frozen=True, slots=True)
class ClaimedMatchCatalogPage:
    provider: str
    scope: EsportsMatchScope
    page: int
    page_size: int
    refresh_seconds: int
    lease_owner: str


@dataclass(frozen=True, slots=True)
class EsportsMatchSyncResult:
    sync_run_id: int
    match_count: int
    team_count: int
    source_content_sha256: str


class EsportsMatchRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def claim_due_page(
        self,
        *,
        worker_id: str,
        lease_seconds: int = 120,
    ) -> ClaimedMatchCatalogPage | None:
        if not worker_id.strip() or len(worker_id) > 160:
            raise ValueError("worker_id must contain between 1 and 160 characters")
        if lease_seconds < 30 or lease_seconds > 900:
            raise ValueError("lease_seconds must be between 30 and 900")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                with due as (
                  select provider, scope
                  from esports_reference.match_catalog_schedules
                  where next_run_at <= now()
                    and (
                      status in ('idle', 'backoff')
                      or (status = 'processing' and lease_expires_at <= now())
                    )
                  order by case scope when 'running' then 0 else 1 end, next_run_at, provider
                  for update skip locked
                  limit 1
                )
                update esports_reference.match_catalog_schedules schedules
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = now() + (%s * interval '1 second'),
                    last_started_at = now(),
                    attempt_count = schedules.attempt_count + 1,
                    updated_at = now()
                from due
                where schedules.provider = due.provider and schedules.scope = due.scope
                returning schedules.provider, schedules.scope, schedules.next_page,
                  schedules.page_size, schedules.refresh_seconds
                """,
                (worker_id, lease_seconds),
            ).fetchone()
        if row is None:
            return None
        return ClaimedMatchCatalogPage(
            provider=str(row["provider"]),
            scope=cast(EsportsMatchScope, str(row["scope"])),
            page=int(row["next_page"]),
            page_size=int(row["page_size"]),
            refresh_seconds=int(row["refresh_seconds"]),
            lease_owner=worker_id,
        )

    def sync_page(self, page: EsportsMatchPage) -> EsportsMatchSyncResult:
        content_sha256 = sha256(
            "|".join(match.source_content_sha256 for match in page.matches).encode()
        ).hexdigest()
        sync_run_id = self._start_run(page, content_sha256)
        try:
            match_count, team_count = self._persist_page(page)
        except Exception as error:
            self._finish_run(sync_run_id, "failed", content_sha256, _error_code(error))
            raise
        self._finish_run(sync_run_id, "completed", content_sha256, None)
        return EsportsMatchSyncResult(
            sync_run_id=sync_run_id,
            match_count=match_count,
            team_count=team_count,
            source_content_sha256=content_sha256,
        )

    def complete_page(
        self,
        claim: ClaimedMatchCatalogPage,
        *,
        next_page: int | None,
    ) -> None:
        delay = 1 if next_page is not None else claim.refresh_seconds
        with psycopg.connect(self._database_url) as connection:
            result = connection.execute(
                """
                update esports_reference.match_catalog_schedules
                set status = 'idle',
                    next_page = %s,
                    attempt_count = 0,
                    next_run_at = now() + (%s * interval '1 second'),
                    lease_owner = null,
                    lease_expires_at = null,
                    last_completed_at = now(),
                    last_error_code = null,
                    updated_at = now()
                where provider = %s and scope = %s
                  and status = 'processing' and lease_owner = %s
                """,
                (
                    next_page or 1,
                    delay,
                    claim.provider,
                    claim.scope,
                    claim.lease_owner,
                ),
            )
        if result.rowcount != 1:
            raise RuntimeError("Esports match catalog lease was lost before completion")

    def fail_page(self, claim: ClaimedMatchCatalogPage, error_code: str) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.match_catalog_schedules
                set status = 'backoff',
                    next_run_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    last_error_code = %s,
                    updated_at = now()
                where provider = %s and scope = %s
                  and status = 'processing' and lease_owner = %s
                """,
                (
                    datetime.now(UTC) + timedelta(minutes=2),
                    error_code[:80],
                    claim.provider,
                    claim.scope,
                    claim.lease_owner,
                ),
            )

    def _start_run(self, page: EsportsMatchPage, content_sha256: str) -> int:
        with psycopg.connect(self._database_url) as connection:
            row = connection.execute(
                """
                insert into esports_reference.sync_runs (
                  provider, resource_type, external_resource_id, status,
                  source_content_sha256
                ) values ('pandascore', 'competition_schedule', %s, 'running', %s)
                returning id
                """,
                (f"{page.scope}:{page.page}", content_sha256),
            ).fetchone()
        if row is None:
            raise RuntimeError("Esports match sync run could not be created")
        return int(row[0])

    def _persist_page(self, page: EsportsMatchPage) -> tuple[int, int]:
        team_count = 0
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            for match in page.matches:
                team_ids: list[int | None] = []
                for team in match.teams:
                    team_ids.append(self._upsert_team_identity(connection, team))
                    team_count += 1
                match_id = self._upsert_match(connection, match)
                connection.execute(
                    "delete from esports_reference.match_teams where match_id = %s",
                    (match_id,),
                )
                for position, (team, team_id) in enumerate(
                    zip(match.teams, team_ids, strict=True),
                    start=1,
                ):
                    connection.execute(
                        """
                        insert into esports_reference.match_teams (
                          match_id, position, team_id, external_team_id, name,
                          acronym, image_url, score, winner
                        ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            match_id,
                            position,
                            team_id,
                            team.external_id,
                            team.name,
                            team.acronym,
                            team.image_url,
                            team.score,
                            team.winner,
                        ),
                    )
        return len(page.matches), team_count

    def _upsert_team_identity(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        team: EsportsMatchTeam,
    ) -> int | None:
        if team.external_id is None or team.slug is None:
            return None
        content_sha256 = sha256(
            "|".join(
                str(value or "")
                for value in (
                    team.external_id,
                    team.slug,
                    team.name,
                    team.acronym,
                    team.region,
                    team.image_url,
                )
            ).encode()
        ).hexdigest()
        row = connection.execute(
            """
            insert into esports_reference.teams (
              provider, external_team_id, slug, name, acronym, region,
              catalog_region, image_url, source_content_sha256
            ) values ('pandascore', %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (provider, external_team_id) do update
            set slug = excluded.slug,
                name = excluded.name,
                acronym = excluded.acronym,
                region = excluded.region,
                catalog_region = excluded.catalog_region,
                image_url = excluded.image_url,
                last_seen_at = now(),
                active = true
            returning id
            """,
            (
                team.external_id,
                team.slug,
                team.name,
                team.acronym,
                team.region,
                team.catalog_region,
                team.image_url,
                content_sha256,
            ),
        ).fetchone()
        return int(row["id"]) if row else None

    def _upsert_match(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        match: EsportsMatch,
    ) -> int:
        row = connection.execute(
            """
            insert into esports_reference.matches (
              provider, external_match_id, slug, name, status, scheduled_at,
              begin_at, end_at, match_type, number_of_games, league_name,
              league_slug, league_image_url, series_name, tournament_name,
              catalog_region, live_supported, draft_feed_capability,
              source_content_sha256, provider_updated_at
            ) values (
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            on conflict (provider, external_match_id) do update
            set slug = excluded.slug,
                name = excluded.name,
                status = excluded.status,
                scheduled_at = excluded.scheduled_at,
                begin_at = excluded.begin_at,
                end_at = excluded.end_at,
                match_type = excluded.match_type,
                number_of_games = excluded.number_of_games,
                league_name = excluded.league_name,
                league_slug = excluded.league_slug,
                league_image_url = excluded.league_image_url,
                series_name = excluded.series_name,
                tournament_name = excluded.tournament_name,
                catalog_region = excluded.catalog_region,
                live_supported = excluded.live_supported,
                draft_feed_capability = excluded.draft_feed_capability,
                source_content_sha256 = excluded.source_content_sha256,
                provider_updated_at = excluded.provider_updated_at,
                last_seen_at = now()
            returning id
            """,
            (
                match.provider,
                match.external_id,
                match.slug,
                match.name,
                match.status,
                match.scheduled_at,
                match.begin_at,
                match.end_at,
                match.match_type,
                match.number_of_games,
                match.league_name,
                match.league_slug,
                match.league_image_url,
                match.series_name,
                match.tournament_name,
                match.catalog_region,
                match.live_supported,
                match.draft_feed_capability,
                match.source_content_sha256,
                match.provider_updated_at,
            ),
        ).fetchone()
        if row is None:
            raise RuntimeError("Esports match could not be persisted")
        return int(row["id"])

    def _finish_run(
        self,
        sync_run_id: int,
        status: str,
        content_sha256: str,
        error_code: str | None,
    ) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.sync_runs
                set status = %s, source_content_sha256 = %s,
                  error_code = %s, finished_at = now()
                where id = %s and status = 'running'
                """,
                (status, content_sha256, error_code, sync_run_id),
            )


def _error_code(error: Exception) -> str:
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"ESPORTS_MATCH_SYNC_{name}"[:80]
