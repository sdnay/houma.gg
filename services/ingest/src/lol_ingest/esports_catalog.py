from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any

import psycopg
from psycopg.rows import dict_row

from lol_ingest.esports_provider import EsportsPlayer, EsportsTeam


@dataclass(frozen=True, slots=True)
class EsportsCatalogSyncResult:
    sync_run_id: int
    team_id: int
    player_count: int
    projected_organization_count: int
    status: str
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class ClaimedCatalogPage:
    provider: str
    page: int
    page_size: int
    lease_owner: str


class EsportsCatalogRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def sync_team(self, team: EsportsTeam) -> EsportsCatalogSyncResult:
        sync_run_id = self._start_run(team)
        try:
            result = self._persist(sync_run_id, team)
        except Exception as error:
            self._fail_run(sync_run_id, _error_code(error))
            raise
        self._finish_run(sync_run_id, result.status, team.source_content_sha256)
        return result

    def claim_due_catalog_page(
        self,
        *,
        worker_id: str,
        lease_seconds: int = 120,
    ) -> ClaimedCatalogPage | None:
        if not worker_id.strip() or len(worker_id) > 160:
            raise ValueError("worker_id must contain between 1 and 160 characters")
        if lease_seconds < 30 or lease_seconds > 900:
            raise ValueError("lease_seconds must be between 30 and 900")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                with due as (
                  select provider
                  from esports_reference.catalog_schedules
                  where next_run_at <= now()
                    and (
                      status in ('idle', 'backoff')
                      or (status = 'processing' and lease_expires_at <= now())
                    )
                  order by next_run_at, provider
                  for update skip locked
                  limit 1
                )
                update esports_reference.catalog_schedules schedules
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = now() + (%s * interval '1 second'),
                    last_started_at = now(),
                    attempt_count = schedules.attempt_count + 1,
                    updated_at = now()
                from due
                where schedules.provider = due.provider
                returning schedules.provider, schedules.next_page, schedules.page_size
                """,
                (worker_id, lease_seconds),
            ).fetchone()
        if row is None:
            return None
        return ClaimedCatalogPage(
            provider=str(row["provider"]),
            page=int(row["next_page"]),
            page_size=int(row["page_size"]),
            lease_owner=worker_id,
        )

    def complete_catalog_page(
        self,
        claim: ClaimedCatalogPage,
        *,
        next_page: int | None,
        refresh_seconds: int,
    ) -> None:
        if refresh_seconds < 300:
            raise ValueError("refresh_seconds must be at least 300")
        delay = 1 if next_page is not None else refresh_seconds
        with psycopg.connect(self._database_url) as connection:
            result = connection.execute(
                """
                update esports_reference.catalog_schedules
                set status = 'idle',
                    next_page = %s,
                    attempt_count = 0,
                    next_run_at = now() + (%s * interval '1 second'),
                    lease_owner = null,
                    lease_expires_at = null,
                    last_completed_at = now(),
                    last_error_code = null,
                    updated_at = now()
                where provider = %s and status = 'processing' and lease_owner = %s
                """,
                (next_page or 1, delay, claim.provider, claim.lease_owner),
            )
        if result.rowcount != 1:
            raise RuntimeError("Esports catalog lease was lost before completion")

    def fail_catalog_page(self, claim: ClaimedCatalogPage, error_code: str) -> None:
        next_attempt = datetime.now(UTC) + timedelta(minutes=5)
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.catalog_schedules
                set status = 'backoff',
                    next_run_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    last_error_code = %s,
                    updated_at = now()
                where provider = %s and status = 'processing' and lease_owner = %s
                """,
                (next_attempt, error_code[:80], claim.provider, claim.lease_owner),
            )

    def list_due_linked_team_identifiers(
        self,
        *,
        stale_before: datetime,
        limit: int = 25,
    ) -> tuple[str, ...]:
        if limit < 1 or limit > 100:
            raise ValueError("limit must be between 1 and 100")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                select distinct teams.external_team_id, teams.last_seen_at
                from esports_reference.teams teams
                where teams.active and teams.provider = 'pandascore'
                  and (
                    exists (
                      select 1 from app.organization_club_links links
                      where links.esports_team_id = teams.id and links.auto_sync
                    )
                    or exists (
                      select 1 from app.organization_scouting_teams scouting
                      where scouting.esports_team_id = teams.id and scouting.active
                    )
                  )
                  and teams.last_seen_at <= %s
                order by teams.last_seen_at, teams.external_team_id
                limit %s
                """,
                (stale_before, limit),
            ).fetchall()
        return tuple(str(row["external_team_id"]) for row in rows)

    def _start_run(self, team: EsportsTeam) -> int:
        with psycopg.connect(self._database_url) as connection:
            row = connection.execute(
                """
                insert into esports_reference.sync_runs (
                  provider, resource_type, external_resource_id, status
                ) values (%s, 'team_roster', %s, 'running')
                returning id
                """,
                (team.provider, team.external_id),
            ).fetchone()
        if row is None:
            raise RuntimeError("Esports sync run could not be created")
        return int(row[0])

    def _persist(self, sync_run_id: int, team: EsportsTeam) -> EsportsCatalogSyncResult:
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            previous = connection.execute(
                """
                select id, source_content_sha256
                from esports_reference.teams
                where provider = %s and external_team_id = %s
                """,
                (team.provider, team.external_id),
            ).fetchone()
            team_row = connection.execute(
                """
                insert into esports_reference.teams (
                  provider, external_team_id, slug, name, acronym, region,
                  catalog_region, image_url,
                  source_content_sha256
                ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (provider, external_team_id) do update
                set slug = excluded.slug,
                    name = excluded.name,
                    acronym = excluded.acronym,
                    region = excluded.region,
                    catalog_region = excluded.catalog_region,
                    image_url = excluded.image_url,
                    source_content_sha256 = excluded.source_content_sha256,
                    last_seen_at = now(),
                    active = true
                returning id
                """,
                (
                    team.provider,
                    team.external_id,
                    team.slug,
                    team.name,
                    team.acronym,
                    team.region,
                    team.catalog_region,
                    team.image_url,
                    team.source_content_sha256,
                ),
            ).fetchone()
            if team_row is None:
                raise RuntimeError("Esports team could not be persisted")
            team_id = int(team_row["id"])
            player_ids = tuple(
                self._upsert_player(connection, team.provider, player)
                for player in team.players
            )
            connection.execute(
                """
                update esports_reference.roster_memberships
                set active_to = now()
                where team_id = %s and active_to is null
                  and not (player_id = any(%s::bigint[]))
                """,
                (team_id, list(player_ids)),
            )
            for player_id, player in zip(player_ids, team.players, strict=True):
                connection.execute(
                    """
                    insert into esports_reference.roster_memberships (
                      team_id, player_id, role, source_sync_run_id
                    )
                    select %s, %s, %s, %s
                    where not exists (
                      select 1 from esports_reference.roster_memberships
                      where team_id = %s and player_id = %s and active_to is null
                    )
                    """,
                    (team_id, player_id, player.role, sync_run_id, team_id, player_id),
                )
            projected = self._project_linked_organizations(
                connection,
                team_id,
                team,
                player_ids,
            )
        status = (
            "unchanged"
            if previous and previous["source_content_sha256"] == team.source_content_sha256
            else "completed"
        )
        return EsportsCatalogSyncResult(
            sync_run_id=sync_run_id,
            team_id=team_id,
            player_count=len(team.players),
            projected_organization_count=projected,
            status=status,
            source_content_sha256=team.source_content_sha256,
        )

    def _upsert_player(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        provider: str,
        player: EsportsPlayer,
    ) -> int:
        content_sha256 = _player_sha256(player)
        row = connection.execute(
            """
            insert into esports_reference.players (
              provider, external_player_id, slug, handle, first_name, last_name,
              role, nationality, image_url, source_content_sha256
            ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (provider, external_player_id) do update
            set slug = excluded.slug,
                handle = excluded.handle,
                first_name = excluded.first_name,
                last_name = excluded.last_name,
                role = excluded.role,
                nationality = excluded.nationality,
                image_url = excluded.image_url,
                source_content_sha256 = excluded.source_content_sha256,
                last_seen_at = now(),
                active = true
            returning id
            """,
            (
                provider,
                player.external_id,
                player.slug,
                player.handle,
                player.first_name,
                player.last_name,
                player.role,
                player.nationality,
                player.image_url,
                content_sha256,
            ),
        ).fetchone()
        if row is None:
            raise RuntimeError("Esports player could not be persisted")
        return int(row["id"])

    def _project_linked_organizations(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        esports_team_id: int,
        team: EsportsTeam,
        esports_player_ids: tuple[int, ...],
    ) -> int:
        organizations = connection.execute(
            """
            select organization_id
            from app.organization_club_links
            where esports_team_id = %s and auto_sync
            union
            select organization_id
            from app.organization_scouting_teams
            where esports_team_id = %s and active
            """,
            (esports_team_id, esports_team_id),
        ).fetchall()
        for organization in organizations:
            organization_id = int(organization["organization_id"])
            tenant_team_id = self._project_team(
                connection,
                organization_id,
                esports_team_id,
                team,
            )
            for esports_player_id, player in zip(
                esports_player_ids,
                team.players,
                strict=True,
            ):
                self._project_player(
                    connection,
                    organization_id,
                    tenant_team_id,
                    esports_player_id,
                    player,
                )
            connection.execute(
                """
                update app.players players
                set team_id = null
                from app.player_esports_links links
                where links.organization_id = %s
                  and players.organization_id = links.organization_id
                  and players.id = links.player_id
                  and players.team_id = %s
                  and not (links.esports_player_id = any(%s::bigint[]))
                """,
                (organization_id, tenant_team_id, list(esports_player_ids)),
            )
            connection.execute(
                """
                update app.organization_club_links
                set last_projected_at = now()
                where organization_id = %s and esports_team_id = %s
                """,
                (organization_id, esports_team_id),
            )
            connection.execute(
                """
                update app.organization_scouting_teams
                set last_projected_at = now()
                where organization_id = %s and esports_team_id = %s and active
                """,
                (organization_id, esports_team_id),
            )
        return len(organizations)

    def _project_team(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        organization_id: int,
        esports_team_id: int,
        team: EsportsTeam,
    ) -> int:
        linked = connection.execute(
            """
            select team_id from app.team_esports_links
            where organization_id = %s and esports_team_id = %s
            """,
            (organization_id, esports_team_id),
        ).fetchone()
        if linked:
            team_id = int(linked["team_id"])
            connection.execute(
                """
                update app.teams set name = %s, region = %s, archived_at = null
                where organization_id = %s and id = %s
                """,
                (team.name, _app_region(team.region), organization_id, team_id),
            )
            return team_id
        row = connection.execute(
            """
            insert into app.teams (organization_id, name, slug, region)
            values (%s, %s, %s, %s)
            on conflict (organization_id, slug) do update
            set name = excluded.name, region = excluded.region, archived_at = null
            returning id
            """,
            (organization_id, team.name, _slug(team.slug), _app_region(team.region)),
        ).fetchone()
        if row is None:
            raise RuntimeError("Tenant team projection failed")
        team_id = int(row["id"])
        connection.execute(
            """
            insert into app.team_esports_links (organization_id, team_id, esports_team_id)
            values (%s, %s, %s)
            on conflict (organization_id, team_id) do update
            set esports_team_id = excluded.esports_team_id
            """,
            (organization_id, team_id, esports_team_id),
        )
        return team_id

    def _project_player(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        organization_id: int,
        tenant_team_id: int,
        esports_player_id: int,
        player: EsportsPlayer,
    ) -> None:
        linked = connection.execute(
            """
            select player_id from app.player_esports_links
            where organization_id = %s and esports_player_id = %s
            """,
            (organization_id, esports_player_id),
        ).fetchone()
        role = player.role if player.role in {"TOP", "JGL", "MID", "BOT", "SUP"} else None
        if linked:
            connection.execute(
                """
                update app.players
                set team_id = %s, handle = %s, primary_role = %s,
                  country_code = %s, archived_at = null
                where organization_id = %s and id = %s
                """,
                (
                    tenant_team_id,
                    player.handle,
                    role,
                    player.nationality,
                    organization_id,
                    int(linked["player_id"]),
                ),
            )
            return
        row = connection.execute(
            """
            insert into app.players (
              organization_id, team_id, handle, legal_name, primary_role, country_code
            ) values (%s, %s, %s, %s, %s, %s)
            on conflict (organization_id, handle) do update
            set team_id = excluded.team_id,
                primary_role = excluded.primary_role,
                country_code = excluded.country_code,
                archived_at = null
            returning id
            """,
            (
                organization_id,
                tenant_team_id,
                player.handle,
                _legal_name(player),
                role,
                player.nationality,
            ),
        ).fetchone()
        if row is None:
            raise RuntimeError("Tenant player projection failed")
        connection.execute(
            """
            insert into app.player_esports_links (
              organization_id, player_id, esports_player_id
            ) values (%s, %s, %s)
            on conflict (organization_id, player_id) do update
            set esports_player_id = excluded.esports_player_id
            """,
            (organization_id, int(row["id"]), esports_player_id),
        )

    def _finish_run(self, sync_run_id: int, status: str, content_sha256: str) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.sync_runs
                set status = %s, source_content_sha256 = %s, finished_at = now()
                where id = %s and status = 'running'
                """,
                (status, content_sha256, sync_run_id),
            )

    def _fail_run(self, sync_run_id: int, error_code: str) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.sync_runs
                set status = 'failed', error_code = %s, finished_at = now()
                where id = %s and status = 'running'
                """,
                (error_code, sync_run_id),
            )


def _player_sha256(player: EsportsPlayer) -> str:
    canonical = "|".join(
        str(value or "")
        for value in (
            player.external_id,
            player.slug,
            player.handle,
            player.first_name,
            player.last_name,
            player.role,
            player.nationality,
            player.image_url,
        )
    )
    return sha256(canonical.encode()).hexdigest()


def _slug(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return normalized[:120] or "esports-team"


def _app_region(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = re.sub(r"[^A-Z0-9]", "", value.upper())
    return normalized if 2 <= len(normalized) <= 8 else None


def _legal_name(player: EsportsPlayer) -> str | None:
    value = " ".join(part for part in (player.first_name, player.last_name) if part)
    return value if len(value) >= 2 else None


def _error_code(error: Exception) -> str:
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"ESPORTS_SYNC_{name}"[:80]
