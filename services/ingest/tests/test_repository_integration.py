from __future__ import annotations

import os
from collections.abc import Iterator

import psycopg
import pytest
from psycopg.rows import dict_row

from lol_ingest.freshness import FreshnessRepository
from lol_ingest.manifest import create_manifest
from lol_ingest.models import DataDragonVersionsRegistry
from lol_ingest.quality import QualityPolicy
from lol_ingest.repository import RiotStaticRepository
from tests.factories import make_document, make_snapshot

ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")
INGEST_URL = os.getenv("INGEST_DATABASE_URL")
RUNTIME_URL = os.getenv("TEST_DATABASE_RUNTIME_URL")
INTEGRATION_ENABLED = bool(ADMIN_URL and INGEST_URL and RUNTIME_URL)
TEST_VERSION = "99.99.901"
TEST_QUALITY_POLICY = QualityPolicy(minimum_champion_count=1, minimum_item_count=1)

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not INTEGRATION_ENABLED, reason="PostgreSQL test URLs are not configured"),
]


@pytest.fixture(autouse=True)
def clean_registry_fixture() -> Iterator[None]:
    _clean_registry()
    yield
    _clean_registry()


def test_repository_is_idempotent_and_deduplicates_source_documents() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    repository = RiotStaticRepository(INGEST_URL)
    snapshot = make_snapshot(version=TEST_VERSION)
    manifest = create_manifest(snapshot, TEST_QUALITY_POLICY)

    first = repository.ingest(snapshot=snapshot, manifest=manifest)
    second = repository.ingest(snapshot=snapshot, manifest=manifest)

    assert first.status == "completed"
    assert second.status == "unchanged"
    assert first.quality_status == "passed"

    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        counts = connection.execute(
            """
            select
              (select count(*) from riot_static.ingestion_runs where patch_id = patches.id) as runs,
              (
                select count(distinct ingestion_run_documents.source_document_id)
                from riot_static.ingestion_run_documents
                join riot_static.ingestion_runs
                  on ingestion_runs.id = ingestion_run_documents.ingestion_run_id
                where ingestion_runs.patch_id = patches.id
              ) as documents,
              (
                select count(*)
                from riot_static.quality_checks
                join riot_static.ingestion_runs
                  on ingestion_runs.id = quality_checks.ingestion_run_id
                where ingestion_runs.patch_id = patches.id
              ) as quality_checks,
              (
                select count(*) from riot_static.champion_versions where patch_id = patches.id
              ) as champions,
              (select count(*) from riot_static.item_versions where patch_id = patches.id) as items
            from riot_static.patches
            where data_dragon_version = %s
            """,
            (TEST_VERSION,),
        ).fetchone()

    assert counts == {
        "runs": 2,
        "documents": 3,
        "quality_checks": 12,
        "champions": 2,
        "items": 2,
    }


def test_repository_atomically_replaces_a_corrected_snapshot() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    repository = RiotStaticRepository(INGEST_URL)
    initial = make_snapshot(version=TEST_VERSION)
    corrected = make_snapshot(
        version=TEST_VERSION,
        champion_ids=(990001,),
        item_ids=(990101,),
    )

    repository.ingest(
        snapshot=initial,
        manifest=create_manifest(initial, TEST_QUALITY_POLICY),
    )
    result = repository.ingest(
        snapshot=corrected,
        manifest=create_manifest(corrected, TEST_QUALITY_POLICY),
    )

    assert result.status == "completed"
    assert result.champion_count == 1
    assert result.item_count == 1

    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        counts = connection.execute(
            """
            select champion_count, item_count
            from riot_static.patch_locales
            join riot_static.patches on patches.id = patch_locales.patch_id
            where patches.data_dragon_version = %s and locale = 'en_US'
            """,
            (TEST_VERSION,),
        ).fetchone()

    assert counts == {"champion_count": 1, "item_count": 1}


def test_runtime_api_role_is_read_only_for_static_registry() -> None:
    assert RUNTIME_URL is not None
    with (
        psycopg.connect(RUNTIME_URL) as connection,
        pytest.raises(psycopg.errors.InsufficientPrivilege),
    ):
        connection.execute(
            """
            insert into riot_static.items (id, first_seen_at, last_seen_at)
            values (999999, now(), now())
            """
        )


def test_freshness_repository_records_current_and_stale_history() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    locale = "qa_QA"
    snapshot = make_snapshot(version=TEST_VERSION, locale=locale)
    RiotStaticRepository(INGEST_URL).ingest(
        snapshot=snapshot,
        manifest=create_manifest(snapshot, TEST_QUALITY_POLICY),
    )
    versions_document = next(
        document for document in snapshot.documents if document.document_type == "versions"
    )
    current_registry = DataDragonVersionsRegistry(
        versions=snapshot.versions,
        document=versions_document,
    )
    repository = FreshnessRepository(INGEST_URL)

    current = repository.check_and_record(registry=current_registry, locale=locale)
    newer_versions = ("99.99.902", *snapshot.versions)
    stale_registry = DataDragonVersionsRegistry(
        versions=newer_versions,
        document=make_document(
            "versions",
            "https://example.test/api/versions-newer.json",
            list(newer_versions),
        ),
    )
    stale = repository.check_and_record(registry=stale_registry, locale=locale)

    assert current.report.status == "current"
    assert stale.report.status == "stale"
    assert stale.report.lag_versions == 1

    with psycopg.connect(ADMIN_URL) as connection:
        count = connection.execute(
            "select count(*) from riot_static.source_freshness_checks where locale = %s",
            (locale,),
        ).fetchone()
    assert count == (2,)


def _clean_registry() -> None:
    if ADMIN_URL is None:
        return
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        connection.execute(
            "delete from riot_static.source_freshness_checks where locale = 'qa_QA'"
        )
        connection.execute(
            """
            delete from riot_static.patch_locales
            where patch_id in (
              select id from riot_static.patches where data_dragon_version = %s
            )
            """,
            (TEST_VERSION,),
        )
        connection.execute(
            """
            delete from riot_static.champion_versions
            where patch_id in (
              select id from riot_static.patches where data_dragon_version = %s
            )
            """,
            (TEST_VERSION,),
        )
        connection.execute(
            """
            delete from riot_static.item_versions
            where patch_id in (
              select id from riot_static.patches where data_dragon_version = %s
            )
            """,
            (TEST_VERSION,),
        )
        connection.execute(
            """
            delete from riot_static.ingestion_run_documents
            where ingestion_run_id in (
              select ingestion_runs.id
              from riot_static.ingestion_runs
              join riot_static.patches on patches.id = ingestion_runs.patch_id
              where patches.data_dragon_version = %s
            )
            """,
            (TEST_VERSION,),
        )
        connection.execute(
            """
            delete from riot_static.ingestion_runs
            where patch_id in (
              select id from riot_static.patches where data_dragon_version = %s
            )
            """,
            (TEST_VERSION,),
        )
        connection.execute(
            "delete from riot_static.patches where data_dragon_version = %s",
            (TEST_VERSION,),
        )
        connection.execute(
            "delete from riot_static.champions where id between 990000 and 990099"
        )
        connection.execute("delete from riot_static.items where id between 990100 and 990199")
        connection.execute(
            """
            delete from riot_static.source_documents
            where not exists (
              select 1
              from riot_static.ingestion_run_documents
              where source_document_id = source_documents.id
            )
            and (
              first_source_url like %s
              or first_source_url like %s
              or first_source_url = 'https://example.test/api/versions-newer.json'
            )
            """,
            (
                f"https://example.test/api/{TEST_VERSION}%",
                f"https://example.test/cdn/{TEST_VERSION}/%",
            ),
        )
