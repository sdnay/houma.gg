from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from html import unescape
from typing import Any, Literal, cast
from urllib.parse import quote

import httpx
import psycopg
from psycopg.rows import dict_row
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

REGISTRY_KEY = "public_pro_accounts_v1"


def _to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class RegistryModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=_to_camel,
        populate_by_name=True,
        extra="forbid",
        frozen=True,
    )


class PublicProAccount(RegistryModel):
    provider: Literal["grid", "pandascore"]
    external_player_id: str = Field(min_length=1, max_length=160)
    platform_region: str = Field(pattern=r"^[A-Z0-9]{2,8}$")
    game_name: str = Field(min_length=1, max_length=80)
    tag_line: str = Field(min_length=1, max_length=16)
    account_type: Literal["official", "soloq", "bootcamp"]
    attestation: Literal[
        "player_published",
        "team_published",
        "tournament_published",
        "community_documented",
    ]
    source_url: HttpUrl
    observed_at: datetime


class ProAccountRegistryDocument(RegistryModel):
    schema_version: Literal[1]
    generated_at: datetime
    accounts: tuple[PublicProAccount, ...]

    @model_validator(mode="after")
    def validate_temporal_and_unique_contract(self) -> ProAccountRegistryDocument:
        now = datetime.now(UTC)
        generated_at = self.generated_at.astimezone(UTC)
        if generated_at > now + timedelta(minutes=5):
            raise ValueError("generatedAt cannot be in the future")
        keys: set[tuple[str, str, str, str, str]] = set()
        for account in self.accounts:
            if account.observed_at.astimezone(UTC) > generated_at + timedelta(minutes=5):
                raise ValueError("observedAt cannot be newer than generatedAt")
            key = (
                account.provider,
                account.external_player_id,
                account.platform_region,
                account.game_name.casefold(),
                account.tag_line.casefold(),
            )
            if key in keys:
                raise ValueError("duplicate account identity in registry")
            keys.add(key)
        return self


@dataclass(frozen=True, slots=True)
class DownloadedProAccountRegistry:
    document: ProAccountRegistryDocument
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class ClaimedProAccountRegistry:
    registry_key: str
    worker_id: str


@dataclass(frozen=True, slots=True)
class ProAccountRegistrySyncResult:
    state: str
    account_count: int
    projected_account_count: int
    conflict_count: int
    unresolved_player_count: int
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class LinkedEsportsPlayer:
    provider: Literal["grid", "pandascore"]
    external_player_id: str
    handle: str


class ProAccountRegistryClient:
    def __init__(self, *, source_url: str, timeout_seconds: float = 20) -> None:
        if not source_url.startswith("https://"):
            raise ValueError("Pro account registry URL must use HTTPS")
        self._source_url = source_url
        self._client = httpx.Client(
            timeout=timeout_seconds,
            follow_redirects=True,
            headers={"User-Agent": "lol-intelligence-platform/0.1"},
        )

    def __enter__(self) -> ProAccountRegistryClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    def fetch(self) -> DownloadedProAccountRegistry:
        response = self._client.get(self._source_url)
        response.raise_for_status()
        if len(response.content) > 5_000_000:
            raise ValueError("Pro account registry exceeds the 5 MB limit")
        return DownloadedProAccountRegistry(
            document=ProAccountRegistryDocument.model_validate_json(response.content),
            source_content_sha256=sha256(response.content).hexdigest(),
        )


class LeaguepediaProAccountClient:
    def __init__(self, *, api_url: str, timeout_seconds: float = 20) -> None:
        if not api_url.startswith("https://"):
            raise ValueError("Leaguepedia API URL must use HTTPS")
        self._api_url = api_url
        self._client = httpx.Client(
            timeout=timeout_seconds,
            follow_redirects=True,
            headers={"User-Agent": "lol-intelligence-platform/0.1 (public account registry)"},
        )

    def __enter__(self) -> LeaguepediaProAccountClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    def fetch(
        self,
        players: tuple[LinkedEsportsPlayer, ...],
    ) -> DownloadedProAccountRegistry:
        generated_at = datetime.now(UTC)
        by_handle: dict[str, list[LinkedEsportsPlayer]] = {}
        for player in players:
            by_handle.setdefault(player.handle.casefold(), []).append(player)
        unambiguous = {
            handle: candidates[0]
            for handle, candidates in by_handle.items()
            if len(candidates) == 1
        }
        accounts: list[PublicProAccount] = []
        handles = tuple(player.handle for player in unambiguous.values())
        for offset in range(0, len(handles), 20):
            rows = self._fetch_batch(handles[offset : offset + 20])
            for player_handle, soloqueue_ids in rows:
                source_player = unambiguous.get(player_handle.casefold())
                if source_player is None:
                    continue
                for platform_region, game_name, tag_line in parse_leaguepedia_soloqueue_ids(
                    soloqueue_ids
                ):
                    accounts.append(
                        PublicProAccount(
                            provider=source_player.provider,
                            external_player_id=source_player.external_player_id,
                            platform_region=platform_region,
                            game_name=game_name,
                            tag_line=tag_line,
                            account_type="soloq",
                            attestation="community_documented",
                            source_url=(
                                "https://lol.fandom.com/wiki/"
                                f"{quote(player_handle.replace(' ', '_'))}"
                            ),
                            observed_at=generated_at,
                        )
                    )
        document = ProAccountRegistryDocument(
            schema_version=1,
            generated_at=generated_at,
            accounts=tuple(accounts),
        )
        canonical = document.model_dump_json(by_alias=True)
        return DownloadedProAccountRegistry(
            document=document,
            source_content_sha256=sha256(canonical.encode("utf-8")).hexdigest(),
        )

    def _fetch_batch(self, handles: tuple[str, ...]) -> tuple[tuple[str, str], ...]:
        if not handles:
            return ()
        quoted_handles = ",".join(
            f"'{handle.replace(chr(39), chr(39) * 2)}'" for handle in handles
        )
        response = self._client.get(
            self._api_url,
            params={
                "action": "cargoquery",
                "tables": "Players",
                "fields": "ID,SoloqueueIds",
                "where": f"ID IN ({quoted_handles})",
                "limit": str(len(handles)),
                "format": "json",
            },
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict) or not isinstance(payload.get("cargoquery"), list):
            raise ValueError("Leaguepedia Cargo response is invalid")
        rows: list[tuple[str, str]] = []
        for item in payload["cargoquery"]:
            if not isinstance(item, dict) or not isinstance(item.get("title"), dict):
                continue
            title = item["title"]
            player_id = title.get("ID")
            soloqueue_ids = title.get("SoloqueueIds")
            if isinstance(player_id, str) and isinstance(soloqueue_ids, str):
                rows.append((player_id, soloqueue_ids))
        return tuple(rows)


_LEAGUEPEDIA_REGION_TO_PLATFORM = {
    "EUW": "EUW1",
    "EUNE": "EUN1",
    "NA": "NA1",
    "KR": "KR",
    "BR": "BR1",
    "TR": "TR1",
    "JP": "JP1",
    "OCE": "OC1",
    "LAN": "LA1",
    "LAS": "LA2",
    "RU": "RU",
}
_LEAGUEPEDIA_REGION_MARKER = re.compile(
    r"'{2,3}\s*(EUW|EUNE|NA|KR|BR|TR|JP|OCE|LAN|LAS|RU)\s*:?\s*'{2,3}\s*:?\s*",
    re.IGNORECASE,
)
_RIOT_ID = re.compile(r"^([^#]{1,80})#([^#\s]{1,16})$")


def parse_leaguepedia_soloqueue_ids(value: str) -> tuple[tuple[str, str, str], ...]:
    normalized = unescape(re.sub(r"<br\s*/?>", "\n", value, flags=re.IGNORECASE))
    normalized = _LEAGUEPEDIA_REGION_MARKER.sub(
        lambda match: f"\n@@{match.group(1).upper()}@@ ",
        normalized,
    )
    current_platform: str | None = None
    accounts: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    for line in normalized.splitlines():
        line = re.sub(r"\[\[(?:[^]|]+\|)?([^]]+)]]", r"\1", line).strip()
        marker = re.match(r"^@@([A-Z]+)@@\s*(.*)$", line)
        if marker:
            current_platform = _LEAGUEPEDIA_REGION_TO_PLATFORM.get(marker.group(1))
            line = marker.group(2)
        if current_platform is None:
            continue
        for candidate in line.split(","):
            riot_id = _RIOT_ID.fullmatch(candidate.strip())
            if riot_id is None:
                continue
            game_name = riot_id.group(1).strip()
            tag_line = riot_id.group(2).strip()
            key = (current_platform, game_name.casefold(), tag_line.casefold())
            if key in seen:
                continue
            seen.add(key)
            accounts.append((current_platform, game_name, tag_line))
    return tuple(accounts)


class ProAccountRegistryRepository:
    def __init__(self, database_url: str, *, registry_key: str = REGISTRY_KEY) -> None:
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{2,79}", registry_key):
            raise ValueError("registry_key is invalid")
        self._database_url = database_url
        self._registry_key = registry_key

    def list_linked_players(self, *, limit: int = 100) -> tuple[LinkedEsportsPlayer, ...]:
        if limit < 1 or limit > 500:
            raise ValueError("limit must be between 1 and 500")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                select distinct players.provider, players.external_player_id, players.handle
                from esports_reference.players players
                join app.player_esports_links links on links.esports_player_id = players.id
                where players.active
                order by players.provider, players.external_player_id
                limit %s
                """,
                (limit,),
            ).fetchall()
        return tuple(
            LinkedEsportsPlayer(
                provider=cast(Literal["grid", "pandascore"], row["provider"]),
                external_player_id=str(row["external_player_id"]),
                handle=str(row["handle"]),
            )
            for row in rows
        )

    def claim_due(
        self,
        *,
        worker_id: str,
        lease_seconds: int = 180,
    ) -> ClaimedProAccountRegistry | None:
        if not worker_id.strip() or len(worker_id) > 255:
            raise ValueError("worker_id must contain between 1 and 255 characters")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                update esports_reference.pro_account_registry_schedules
                set status = 'processing', lease_owner = %s,
                    lease_expires_at = now() + (%s * interval '1 second'),
                    last_started_at = now(), attempt_count = attempt_count + 1
                where registry_key = %s and next_run_at <= now()
                  and (
                    status in ('idle', 'backoff')
                    or (status = 'processing' and lease_expires_at <= now())
                  )
                returning registry_key
                """,
                (worker_id, lease_seconds, self._registry_key),
            ).fetchone()
        if row is None:
            return None
        return ClaimedProAccountRegistry(str(row["registry_key"]), worker_id)

    def sync(
        self,
        claim: ClaimedProAccountRegistry,
        registry: DownloadedProAccountRegistry,
        *,
        source_url: str,
        refresh_seconds: int,
    ) -> ProAccountRegistrySyncResult:
        if refresh_seconds < 900:
            raise ValueError("refresh_seconds must be at least 900")
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            schedule = connection.execute(
                """
                select last_source_content_sha256
                from esports_reference.pro_account_registry_schedules
                where registry_key = %s and status = 'processing' and lease_owner = %s
                for update
                """,
                (claim.registry_key, claim.worker_id),
            ).fetchone()
            if schedule is None:
                raise RuntimeError("Pro account registry lease was lost before sync")
            run = connection.execute(
                """
                insert into esports_reference.pro_account_registry_runs (
                  registry_key, schema_version, source_url, status
                ) values (%s, 1, %s, 'running') returning id
                """,
                (claim.registry_key, source_url),
            ).fetchone()
            if run is None:
                raise RuntimeError("Pro account registry run could not be created")
            run_id = int(run["id"])
            connection.execute(
                """
                update esports_reference.pro_player_accounts
                set active = false
                where registry_key = %s and active
                """,
                (claim.registry_key,),
            )
            unresolved = 0
            for account in registry.document.accounts:
                player = connection.execute(
                    """
                    select id from esports_reference.players
                    where provider = %s and external_player_id = %s and active
                    """,
                    (account.provider, account.external_player_id),
                ).fetchone()
                if player is None:
                    unresolved += 1
                    continue
                connection.execute(
                    """
                    insert into esports_reference.pro_player_accounts (
                      registry_key, esports_player_id, platform_region, game_name,
                      tag_line, account_type, attestation, source_url, observed_at,
                      source_content_sha256
                    ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    on conflict (
                      registry_key, esports_player_id, platform_region, game_name, tag_line
                    ) do update set
                      account_type = excluded.account_type,
                      attestation = excluded.attestation,
                      source_url = excluded.source_url,
                      observed_at = excluded.observed_at,
                      source_content_sha256 = excluded.source_content_sha256,
                      last_seen_at = now(), active = true
                    """,
                    (
                        claim.registry_key,
                        int(player["id"]),
                        account.platform_region,
                        account.game_name,
                        account.tag_line,
                        account.account_type,
                        account.attestation,
                        str(account.source_url),
                        account.observed_at,
                        registry.source_content_sha256,
                    ),
                )
            projected, conflicts = self._project_accounts(connection, claim.registry_key)
            state = (
                "unchanged"
                if schedule["last_source_content_sha256"] == registry.source_content_sha256
                else "completed"
            )
            account_count = len(registry.document.accounts)
            connection.execute(
                """
                update esports_reference.pro_account_registry_runs
                set status = %s, source_content_sha256 = %s,
                    account_count = %s, projected_account_count = %s,
                    conflict_count = %s, unresolved_player_count = %s,
                    finished_at = now()
                where id = %s and status = 'running'
                """,
                (
                    state,
                    registry.source_content_sha256,
                    account_count,
                    projected,
                    conflicts,
                    unresolved,
                    run_id,
                ),
            )
            connection.execute(
                """
                update esports_reference.pro_account_registry_schedules
                set status = 'idle', next_run_at = now() + (%s * interval '1 second'),
                    attempt_count = 0, lease_owner = null, lease_expires_at = null,
                    last_completed_at = now(), last_source_content_sha256 = %s,
                    last_account_count = %s, last_projected_account_count = %s,
                    last_conflict_count = %s, last_unresolved_player_count = %s,
                    last_error_code = null
                where registry_key = %s and status = 'processing' and lease_owner = %s
                """,
                (
                    refresh_seconds,
                    registry.source_content_sha256,
                    account_count,
                    projected,
                    conflicts,
                    unresolved,
                    claim.registry_key,
                    claim.worker_id,
                ),
            )
        return ProAccountRegistrySyncResult(
            state=state,
            account_count=account_count,
            projected_account_count=projected,
            conflict_count=conflicts,
            unresolved_player_count=unresolved,
            source_content_sha256=registry.source_content_sha256,
        )

    def fail(
        self,
        claim: ClaimedProAccountRegistry,
        error_code: str,
        *,
        retry_seconds: int = 900,
    ) -> None:
        with psycopg.connect(self._database_url) as connection:
            result = connection.execute(
                """
                update esports_reference.pro_account_registry_schedules
                set status = 'backoff', next_run_at = now() + (%s * interval '1 second'),
                    lease_owner = null, lease_expires_at = null, last_error_code = %s
                where registry_key = %s and status = 'processing' and lease_owner = %s
                """,
                (retry_seconds, error_code[:80], claim.registry_key, claim.worker_id),
            )
        if result.rowcount != 1:
            raise RuntimeError("Pro account registry lease was lost before failure")

    def _project_accounts(
        self,
        connection: psycopg.Connection[dict[str, Any]],
        registry_key: str,
    ) -> tuple[int, int]:
        rows = connection.execute(
            """
            select registry.id as registry_account_id, registry.platform_region,
              registry.game_name, registry.tag_line, registry.account_type,
              registry.attestation, registry.source_url, registry.observed_at,
              links.organization_id, links.player_id
            from esports_reference.pro_player_accounts registry
            join app.player_esports_links links
              on links.esports_player_id = registry.esports_player_id
            where registry.registry_key = %s and registry.active
            order by links.organization_id, links.player_id, registry.id
            """,
            (registry_key,),
        ).fetchall()
        projected = 0
        conflicts = 0
        for row in rows:
            existing = connection.execute(
                """
                select id, player_id, puuid from app.player_accounts
                where organization_id = %s and platform_region = %s
                  and game_name = %s and tag_line = %s
                """,
                (
                    row["organization_id"],
                    row["platform_region"],
                    row["game_name"],
                    row["tag_line"],
                ),
            ).fetchone()
            if existing is not None and int(existing["player_id"]) != int(row["player_id"]):
                conflicts += 1
                continue
            if existing is None:
                account = connection.execute(
                    """
                    insert into app.player_accounts (
                      organization_id, player_id, platform_region, game_name, tag_line,
                      account_type, status, confidence, source_type, last_seen_at
                    ) values (%s, %s, %s, %s, %s, %s, 'verified', 1,
                      'public_documentation', now())
                    returning id, puuid
                    """,
                    (
                        row["organization_id"],
                        row["player_id"],
                        row["platform_region"],
                        row["game_name"],
                        row["tag_line"],
                        row["account_type"],
                    ),
                ).fetchone()
                if account is None:
                    raise RuntimeError("Projected pro account could not be created")
                connection.execute(
                    """
                    insert into app.audit_events (
                      organization_id, actor_subject, action, entity_type, entity_id, metadata
                    ) values (%s, 'platform:pro-account-registry',
                      'player_account.public_registry_projected', 'player_account', %s,
                      jsonb_build_object(
                        'playerId', %s::text, 'registryKey', %s::text
                      ))
                    """,
                    (
                        row["organization_id"],
                        account["id"],
                        row["player_id"],
                        registry_key,
                    ),
                )
            else:
                account = connection.execute(
                    """
                    update app.player_accounts
                    set account_type = %s, status = 'verified', confidence = 1,
                        source_type = 'public_documentation', archived_at = null,
                        last_seen_at = now()
                    where id = %s returning id, puuid
                    """,
                    (row["account_type"], existing["id"]),
                ).fetchone()
            if account is None:
                raise RuntimeError("Projected pro account could not be updated")
            connection.execute(
                """
                insert into app.account_evidence (
                  organization_id, player_account_id, source_type, source_reference,
                  confidence, note, created_by_subject
                ) select %s, %s, 'public_documentation', %s, 1, %s,
                  'platform:pro-account-registry'
                where not exists (
                  select 1 from app.account_evidence
                  where organization_id = %s and player_account_id = %s
                    and source_type = 'public_documentation' and source_reference = %s
                )
                """,
                (
                    row["organization_id"],
                    account["id"],
                    row["source_url"],
                    f"{row['attestation']} observed {row['observed_at'].isoformat()}",
                    row["organization_id"],
                    account["id"],
                    row["source_url"],
                ),
            )
            regional_route = _regional_route(str(row["platform_region"]))
            if account["puuid"] is None and regional_route is not None:
                connection.execute(
                    """
                    insert into app.riot_account_resolution_jobs (
                      organization_id, player_account_id, regional_route
                    ) values (%s, %s, %s)
                    on conflict (organization_id, player_account_id) do update
                    set regional_route = excluded.regional_route,
                        status = 'queued', attempt_count = 0, next_attempt_at = now(),
                        lease_owner = null, lease_expires_at = null,
                        finished_at = null, last_error_code = null
                    where app.riot_account_resolution_jobs.status = 'failed'
                    """,
                    (row["organization_id"], account["id"], regional_route),
                )
            projected += 1
        return projected, conflicts


def _regional_route(platform_region: str) -> str | None:
    if platform_region in {"EUW1", "EUN1", "TR1", "RU"}:
        return "europe"
    if platform_region in {"NA1", "BR1", "LA1", "LA2"}:
        return "americas"
    if platform_region in {"KR", "JP1"}:
        return "asia"
    if platform_region in {"OC1", "PH2", "SG2", "TH2", "TW2", "VN2"}:
        return "sea"
    return None
