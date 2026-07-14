from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import psycopg
from psycopg import Connection, Cursor
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.manifest import IngestionManifest
from lol_ingest.models import DataDragonSnapshot, SourceDocument
from lol_ingest.quality import require_passing_quality


@dataclass(frozen=True, slots=True)
class IngestionResult:
    run_id: int
    patch_id: int
    status: str
    quality_status: str
    champion_count: int
    item_count: int


class RiotStaticRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def ingest(
        self,
        *,
        snapshot: DataDragonSnapshot,
        manifest: IngestionManifest,
    ) -> IngestionResult:
        if snapshot.version != manifest.source_version or snapshot.locale != manifest.locale:
            raise ValueError("Snapshot and manifest identity do not match")
        require_passing_quality(manifest.quality)

        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            patch_id, run_id = self._create_run(connection, snapshot, manifest)
            try:
                return self._apply_snapshot(
                    connection,
                    patch_id=patch_id,
                    run_id=run_id,
                    snapshot=snapshot,
                    manifest=manifest,
                )
            except Exception as error:
                self._mark_failed(connection, run_id=run_id, error=error)
                raise

    @staticmethod
    def _create_run(
        connection: Connection[dict[str, Any]],
        snapshot: DataDragonSnapshot,
        manifest: IngestionManifest,
    ) -> tuple[int, int]:
        version_major, version_minor, version_build = (
            int(part) for part in snapshot.version.split(".")
        )
        versions_source = next(
            document for document in snapshot.documents if document.document_type == "versions"
        )
        started_at = datetime.now(UTC)

        with connection.transaction():
            patch_row = connection.execute(
                """
                insert into riot_static.patches (
                  data_dragon_version,
                  version_major,
                  version_minor,
                  version_build,
                  source_url,
                  first_discovered_at
                ) values (%s, %s, %s, %s, %s, %s)
                on conflict (data_dragon_version) do update
                set first_discovered_at = least(
                  riot_static.patches.first_discovered_at,
                  excluded.first_discovered_at
                )
                returning id
                """,
                (
                    snapshot.version,
                    version_major,
                    version_minor,
                    version_build,
                    versions_source.source_url,
                    snapshot.discovered_at,
                ),
            ).fetchone()
            if patch_row is None:
                raise RuntimeError("Patch upsert did not return an id")
            patch_id = int(patch_row["id"])

            run_row = connection.execute(
                """
                insert into riot_static.ingestion_runs (
                  patch_id,
                  source,
                  locale,
                  schema_version,
                  manifest_sha256,
                  status,
                  quality_status,
                  counts,
                  started_at
                ) values (%s, 'data_dragon', %s, %s, %s, 'running', %s, %s, %s)
                returning id
                """,
                (
                    patch_id,
                    snapshot.locale,
                    manifest.schema_version,
                    manifest.manifest_sha256,
                    manifest.quality.status,
                    Jsonb(manifest.counts),
                    started_at,
                ),
            ).fetchone()
            if run_row is None:
                raise RuntimeError("Ingestion run insert did not return an id")

        return patch_id, int(run_row["id"])

    def _apply_snapshot(
        self,
        connection: Connection[dict[str, Any]],
        *,
        patch_id: int,
        run_id: int,
        snapshot: DataDragonSnapshot,
        manifest: IngestionManifest,
    ) -> IngestionResult:
        finished_at = datetime.now(UTC)
        with connection.transaction():
            connection.execute(
                "select pg_advisory_xact_lock(hashtextextended(%s, 0))",
                (f"data_dragon:{snapshot.version}:{snapshot.locale}",),
            )

            document_ids = self._store_documents(
                connection,
                run_id=run_id,
                documents=snapshot.documents,
            )
            self._store_quality_checks(connection, run_id=run_id, manifest=manifest)
            active_row = connection.execute(
                """
                select manifest_sha256
                from riot_static.patch_locales
                where patch_id = %s and locale = %s
                """,
                (patch_id, snapshot.locale),
            ).fetchone()

            if active_row is not None and active_row["manifest_sha256"] == manifest.manifest_sha256:
                connection.execute(
                    """
                    update riot_static.ingestion_runs
                    set status = 'unchanged', finished_at = %s
                    where id = %s and status = 'running'
                    """,
                    (finished_at, run_id),
                )
                return IngestionResult(
                    run_id=run_id,
                    patch_id=patch_id,
                    status="unchanged",
                    quality_status=manifest.quality.status,
                    champion_count=len(snapshot.champions),
                    item_count=len(snapshot.items),
                )

            connection.execute(
                "delete from riot_static.champion_versions where patch_id = %s and locale = %s",
                (patch_id, snapshot.locale),
            )
            connection.execute(
                "delete from riot_static.item_versions where patch_id = %s and locale = %s",
                (patch_id, snapshot.locale),
            )

            self._store_champions(
                connection,
                patch_id=patch_id,
                run_id=run_id,
                source_document_id=document_ids["champions"],
                snapshot=snapshot,
                seen_at=finished_at,
            )
            self._store_items(
                connection,
                patch_id=patch_id,
                run_id=run_id,
                source_document_id=document_ids["items"],
                snapshot=snapshot,
                seen_at=finished_at,
            )

            connection.execute(
                """
                insert into riot_static.patch_locales (
                  patch_id,
                  locale,
                  active_ingestion_run_id,
                  manifest_sha256,
                  champion_count,
                  item_count,
                  refreshed_at
                ) values (%s, %s, %s, %s, %s, %s, %s)
                on conflict (patch_id, locale) do update
                set active_ingestion_run_id = excluded.active_ingestion_run_id,
                    manifest_sha256 = excluded.manifest_sha256,
                    champion_count = excluded.champion_count,
                    item_count = excluded.item_count,
                    refreshed_at = excluded.refreshed_at
                """,
                (
                    patch_id,
                    snapshot.locale,
                    run_id,
                    manifest.manifest_sha256,
                    len(snapshot.champions),
                    len(snapshot.items),
                    finished_at,
                ),
            )
            connection.execute(
                "update riot_static.patches set last_ingested_at = %s where id = %s",
                (finished_at, patch_id),
            )
            connection.execute(
                """
                update riot_static.ingestion_runs
                set status = 'completed', finished_at = %s
                where id = %s and status = 'running'
                """,
                (finished_at, run_id),
            )

        return IngestionResult(
            run_id=run_id,
            patch_id=patch_id,
            status="completed",
            quality_status=manifest.quality.status,
            champion_count=len(snapshot.champions),
            item_count=len(snapshot.items),
        )

    @staticmethod
    def _store_documents(
        connection: Connection[dict[str, Any]],
        *,
        run_id: int,
        documents: tuple[SourceDocument, ...],
    ) -> dict[str, int]:
        document_ids: dict[str, int] = {}
        for document in documents:
            row = connection.execute(
                """
                insert into riot_static.source_documents (
                  sha256,
                  byte_size,
                  payload,
                  first_source_url,
                  first_fetched_at
                ) values (%s, %s, %s, %s, %s)
                on conflict (sha256) do nothing
                returning id, byte_size
                """,
                (
                    document.checksum,
                    document.byte_size,
                    Jsonb(document.payload),
                    document.source_url,
                    document.fetched_at,
                ),
            ).fetchone()
            if row is None:
                row = connection.execute(
                    "select id, byte_size from riot_static.source_documents where sha256 = %s",
                    (document.checksum,),
                ).fetchone()
            if row is None or int(row["byte_size"]) != document.byte_size:
                raise RuntimeError("Source document checksum collision or missing blob")

            document_id = int(row["id"])
            document_ids[document.document_type] = document_id
            connection.execute(
                """
                insert into riot_static.ingestion_run_documents (
                  ingestion_run_id,
                  document_type,
                  source_document_id,
                  source_url,
                  fetched_at
                ) values (%s, %s, %s, %s, %s)
                """,
                (
                    run_id,
                    document.document_type,
                    document_id,
                    document.source_url,
                    document.fetched_at,
                ),
            )
        return document_ids

    @staticmethod
    def _store_quality_checks(
        connection: Connection[dict[str, Any]],
        *,
        run_id: int,
        manifest: IngestionManifest,
    ) -> None:
        cursor: Cursor[dict[str, Any]] = connection.cursor()
        cursor.executemany(
            """
            insert into riot_static.quality_checks (
              ingestion_run_id,
              check_name,
              status,
              observed,
              expectation,
              details
            ) values (%s, %s, %s, %s, %s, %s)
            """,
            [
                (
                    run_id,
                    check.name,
                    check.status,
                    Jsonb(check.observed),
                    check.expectation,
                    Jsonb(list(check.details)),
                )
                for check in manifest.quality.checks
            ],
        )

    @staticmethod
    def _store_champions(
        connection: Connection[dict[str, Any]],
        *,
        patch_id: int,
        run_id: int,
        source_document_id: int,
        snapshot: DataDragonSnapshot,
        seen_at: datetime,
    ) -> None:
        cursor: Cursor[dict[str, Any]] = connection.cursor()
        cursor.executemany(
            """
            insert into riot_static.champions (id, first_seen_at, last_seen_at)
            values (%s, %s, %s)
            on conflict (id) do update
            set first_seen_at = least(riot_static.champions.first_seen_at, excluded.first_seen_at),
                last_seen_at = greatest(riot_static.champions.last_seen_at, excluded.last_seen_at),
                updated_at = now()
            """,
            [(champion.champion_id, seen_at, seen_at) for champion in snapshot.champions],
        )
        cursor.executemany(
            """
            insert into riot_static.champion_versions (
              patch_id,
              locale,
              champion_id,
              ingestion_run_id,
              source_document_id,
              data_dragon_id,
              name,
              title,
              blurb,
              tags,
              resource_type,
              info,
              stats,
              image_file
            ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [
                (
                    patch_id,
                    snapshot.locale,
                    champion.champion_id,
                    run_id,
                    source_document_id,
                    champion.id,
                    champion.name,
                    champion.title,
                    champion.blurb,
                    champion.tags,
                    champion.partype,
                    Jsonb(champion.info),
                    Jsonb(champion.stats),
                    champion.image.full,
                )
                for champion in snapshot.champions
            ],
        )

    @staticmethod
    def _store_items(
        connection: Connection[dict[str, Any]],
        *,
        patch_id: int,
        run_id: int,
        source_document_id: int,
        snapshot: DataDragonSnapshot,
        seen_at: datetime,
    ) -> None:
        cursor: Cursor[dict[str, Any]] = connection.cursor()
        cursor.executemany(
            """
            insert into riot_static.items (id, first_seen_at, last_seen_at)
            values (%s, %s, %s)
            on conflict (id) do update
            set first_seen_at = least(riot_static.items.first_seen_at, excluded.first_seen_at),
                last_seen_at = greatest(riot_static.items.last_seen_at, excluded.last_seen_at),
                updated_at = now()
            """,
            [(item_id, seen_at, seen_at) for item_id, _ in snapshot.items],
        )
        cursor.executemany(
            """
            insert into riot_static.item_versions (
              patch_id,
              locale,
              item_id,
              ingestion_run_id,
              source_document_id,
              name,
              description_markup,
              plain_text,
              tags,
              from_item_ids,
              into_item_ids,
              maps,
              stats,
              purchasable,
              base_gold,
              total_gold,
              sell_gold,
              is_displayable,
              image_file
            ) values (
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            """,
            [
                (
                    patch_id,
                    snapshot.locale,
                    item_id,
                    run_id,
                    source_document_id,
                    item.name,
                    item.description,
                    item.plaintext,
                    item.tags,
                    item.parsed_from_item_ids,
                    item.parsed_into_item_ids,
                    Jsonb(item.maps),
                    Jsonb(item.stats),
                    item.gold.purchasable,
                    item.gold.base,
                    item.gold.total,
                    item.gold.sell,
                    bool(item.name.strip()),
                    item.image.full,
                )
                for item_id, item in snapshot.items
            ],
        )

    @staticmethod
    def _mark_failed(
        connection: Connection[dict[str, Any]],
        *,
        run_id: int,
        error: Exception,
    ) -> None:
        with connection.transaction():
            connection.execute(
                """
                update riot_static.ingestion_runs
                set status = 'failed', error_summary = %s, finished_at = %s
                where id = %s and status = 'running'
                """,
                (str(error)[:2000], datetime.now(UTC), run_id),
            )
