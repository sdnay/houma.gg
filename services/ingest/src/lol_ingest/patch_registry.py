from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.models import DataDragonVersionsRegistry

SEMANTIC_VERSION_PATTERN = re.compile(r"^([0-9]+)\.([0-9]+)\.([0-9]+)$")


@dataclass(frozen=True, slots=True)
class ClaimedPatchRegistrySchedule:
    source: str
    interval_seconds: int


@dataclass(frozen=True, slots=True)
class PatchRegistrySyncResult:
    sync_id: int
    version_count: int
    semantic_version_count: int
    legacy_version_count: int
    registry_sha256: str


@dataclass(frozen=True, slots=True)
class PatchRegistryOutcome:
    state: str
    result: PatchRegistrySyncResult | None = None
    error_code: str | None = None


class PatchRegistrySource(Protocol):
    def fetch_versions_registry(self) -> DataDragonVersionsRegistry: ...


class PatchRegistryStore(Protocol):
    def claim_due(self) -> ClaimedPatchRegistrySchedule | None: ...

    def complete(
        self,
        schedule: ClaimedPatchRegistrySchedule,
        registry: DataDragonVersionsRegistry,
    ) -> PatchRegistrySyncResult: ...

    def fail(self, schedule: ClaimedPatchRegistrySchedule, error_code: str) -> None: ...


class PatchRegistryRepository:
    def __init__(self, database_url: str, *, worker_id: str | None = None) -> None:
        self._database_url = database_url
        self._worker_id = worker_id or f"patch-registry-{uuid4()}"

    def claim_due(self) -> ClaimedPatchRegistrySchedule | None:
        now = datetime.now(UTC)
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                update riot_static.patch_registry_schedules
                set lease_owner = %s, lease_expires_at = %s,
                    last_started_at = %s, updated_at = %s
                where source = 'data_dragon' and next_run_at <= %s
                  and (lease_expires_at is null or lease_expires_at <= %s)
                returning source, interval_seconds
                """,
                (self._worker_id, now + timedelta(minutes=5), now, now, now, now),
            ).fetchone()
        if row is None:
            return None
        return ClaimedPatchRegistrySchedule(
            source=str(row["source"]),
            interval_seconds=int(row["interval_seconds"]),
        )

    def complete(
        self,
        schedule: ClaimedPatchRegistrySchedule,
        registry: DataDragonVersionsRegistry,
    ) -> PatchRegistrySyncResult:
        if schedule.source != "data_dragon":
            raise ValueError("Unsupported patch registry source")
        now = datetime.now(UTC)
        parsed = tuple(_parse_registry_version(version) for version in registry.versions)
        semantic_count = sum(entry[0] == "semantic" for entry in parsed)
        legacy_count = len(parsed) - semantic_count

        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            document_row = connection.execute(
                """
                with inserted as (
                  insert into riot_static.source_documents (
                    sha256, byte_size, payload, first_source_url, first_fetched_at
                  ) values (%s, %s, %s, %s, %s)
                  on conflict (sha256) do nothing
                  returning id
                )
                select id from inserted
                union all
                select id from riot_static.source_documents where sha256 = %s
                limit 1
                """,
                (
                    registry.document.checksum,
                    registry.document.byte_size,
                    Jsonb(registry.document.payload),
                    registry.document.source_url,
                    registry.document.fetched_at,
                    registry.document.checksum,
                ),
            ).fetchone()
            if document_row is None:
                raise RuntimeError("Patch registry document upsert did not return an id")
            sync_row = connection.execute(
                """
                with inserted as (
                  insert into riot_static.patch_registry_syncs (
                    source_document_id, registry_sha256, version_count,
                    semantic_version_count, legacy_version_count, fetched_at
                  ) values (%s, %s, %s, %s, %s, %s)
                  on conflict (registry_sha256) do nothing
                  returning id
                )
                select id from inserted
                union all
                select id from riot_static.patch_registry_syncs
                where registry_sha256 = %s
                limit 1
                """,
                (
                    int(document_row["id"]),
                    registry.document.checksum,
                    len(parsed),
                    semantic_count,
                    legacy_count,
                    registry.document.fetched_at,
                    registry.document.checksum,
                ),
            ).fetchone()
            if sync_row is None:
                raise RuntimeError("Patch registry sync upsert did not return an id")
            sync_id = int(sync_row["id"])

            connection.execute(
                "update riot_static.patch_registry_entries set is_available = false"
            )
            for position, (version, identity) in enumerate(
                zip(registry.versions, parsed, strict=True)
            ):
                family, major, minor, build = identity
                connection.execute(
                    """
                    insert into riot_static.patch_registry_entries (
                      version, version_family, version_major, version_minor, version_build,
                      registry_position, latest_sync_id, is_available,
                      first_discovered_at, last_seen_at
                    ) values (%s, %s, %s, %s, %s, %s, %s, true, %s, %s)
                    on conflict (version) do update
                    set version_family = excluded.version_family,
                        version_major = excluded.version_major,
                        version_minor = excluded.version_minor,
                        version_build = excluded.version_build,
                        registry_position = excluded.registry_position,
                        latest_sync_id = excluded.latest_sync_id,
                        is_available = true,
                        last_seen_at = excluded.last_seen_at
                    """,
                    (
                        version,
                        family,
                        major,
                        minor,
                        build,
                        position,
                        sync_id,
                        registry.document.fetched_at,
                        registry.document.fetched_at,
                    ),
                )

            updated = connection.execute(
                """
                update riot_static.patch_registry_schedules
                set next_run_at = %s, lease_owner = null, lease_expires_at = null,
                    last_sync_id = %s, last_finished_at = %s,
                    last_error_code = null, updated_at = %s
                where source = %s and lease_owner = %s
                returning source
                """,
                (
                    now + timedelta(seconds=schedule.interval_seconds),
                    sync_id,
                    now,
                    now,
                    schedule.source,
                    self._worker_id,
                ),
            ).fetchone()
            if updated is None:
                raise RuntimeError("Patch registry schedule lease was lost before completion")

        return PatchRegistrySyncResult(
            sync_id=sync_id,
            version_count=len(parsed),
            semantic_version_count=semantic_count,
            legacy_version_count=legacy_count,
            registry_sha256=registry.document.checksum,
        )

    def fail(self, schedule: ClaimedPatchRegistrySchedule, error_code: str) -> None:
        now = datetime.now(UTC)
        with psycopg.connect(self._database_url) as connection, connection.transaction():
            connection.execute(
                """
                update riot_static.patch_registry_schedules
                set next_run_at = %s, lease_owner = null, lease_expires_at = null,
                    last_finished_at = %s, last_error_code = %s, updated_at = %s
                where source = %s and lease_owner = %s
                """,
                (
                    now + timedelta(minutes=5),
                    now,
                    error_code,
                    now,
                    schedule.source,
                    self._worker_id,
                ),
            )


def run_patch_registry_sync(
    store: PatchRegistryStore,
    source: PatchRegistrySource,
) -> PatchRegistryOutcome:
    schedule = store.claim_due()
    if schedule is None:
        return PatchRegistryOutcome(state="idle")
    try:
        result = store.complete(schedule, source.fetch_versions_registry())
    except Exception as error:
        error_code = _error_code(error)
        store.fail(schedule, error_code)
        return PatchRegistryOutcome(state="failed", error_code=error_code)
    return PatchRegistryOutcome(state="completed", result=result)


def _parse_registry_version(
    version: str,
) -> tuple[str, int | None, int | None, int | None]:
    match = SEMANTIC_VERSION_PATTERN.fullmatch(version)
    if match is None:
        return "legacy", None, None, None
    major, minor, build = (int(part) for part in match.groups())
    return "semantic", major, minor, build


def _error_code(error: Exception) -> str:
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"PATCH_REGISTRY_{name}"[:80]
