from __future__ import annotations

import json
import os
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pytest
from psycopg.rows import dict_row

from lol_ingest.draft_dataset import (
    DraftDatasetExporter,
    DraftDatasetRepository,
    DraftDatasetSpec,
)
from lol_ingest.riot_api import RiotApiError
from lol_ingest.riot_match_batch_models import RiotMatchBatchManifest
from lol_ingest.riot_match_batch_pipeline import RiotMatchBatchPipeline
from lol_ingest.riot_match_batch_repository import (
    RiotMatchBatchCounts,
    RiotMatchBatchRepository,
)
from lol_ingest.riot_match_models import RegionalRoute, RiotMatchSnapshot
from lol_ingest.riot_match_pipeline import RiotMatchPipeline
from lol_ingest.riot_match_repository import RiotMatchRepository
from tests.factories import TEST_MATCH_ID, make_match_snapshot

ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")
INGEST_URL = os.getenv("INGEST_DATABASE_URL")
RUNTIME_URL = os.getenv("TEST_DATABASE_RUNTIME_URL")
INTEGRATION_ENABLED = bool(ADMIN_URL and INGEST_URL and RUNTIME_URL)
BATCH_MISSING_MATCH_ID = "EUW1_9999999998"
BATCH_SOURCE_NAME = "qa-match-batch.json"

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not INTEGRATION_ENABLED, reason="PostgreSQL test URLs are not configured"),
]


@pytest.fixture(autouse=True)
def clean_match_fixture() -> Iterator[None]:
    _clean_match()
    yield
    _clean_match()


def test_repository_is_idempotent_and_keeps_raw_identity_private() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    repository = RiotMatchRepository(INGEST_URL)
    snapshot = make_match_snapshot()

    first = repository.ingest(snapshot)
    second = repository.ingest(snapshot)

    assert first.status == "completed"
    assert second.status == "unchanged"
    assert first.quality_status == "warning"
    assert second.quality_status == "warning"
    assert first.participant_count == 10
    assert first.team_count == 2

    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        counts = connection.execute(
            """
            select
              (select count(*) from riot_match.ingestion_jobs where match_id = %s) as jobs,
              (
                select count(*)
                from riot_match_private.job_documents
                join riot_match.ingestion_jobs
                  on ingestion_jobs.id = job_documents.ingestion_job_id
                where ingestion_jobs.match_id = %s
              ) as job_documents,
              (
                select count(distinct source_document_id)
                from riot_match_private.job_documents
                join riot_match.ingestion_jobs
                  on ingestion_jobs.id = job_documents.ingestion_job_id
                where ingestion_jobs.match_id = %s
              ) as source_documents,
              (select count(*) from riot_match.matches where match_id = %s) as matches,
              (select count(*) from riot_match.teams where match_id = %s) as teams,
              (select count(*) from riot_match.participants where match_id = %s) as participants,
              (select count(*) from riot_match.draft_bans where match_id = %s) as draft_bans,
              (select count(*) from riot_match.timeline_frames where match_id = %s) as frames,
              (
                select count(*) from riot_match.participant_frames where match_id = %s
              ) as participant_frames,
              (select count(*) from riot_match.timeline_events where match_id = %s) as events,
              (
                select count(*) from riot_match.normalization_reports where match_id = %s
              ) as normalization_reports,
              (
                select count(*)
                from riot_match.normalization_checks
                join riot_match.normalization_reports
                  using (ingestion_job_id)
                where normalization_reports.match_id = %s
              ) as normalization_checks
            """,
            (TEST_MATCH_ID,) * 12,
        ).fetchone()
        private_payload = connection.execute(
            """
            select source_documents.payload
            from riot_match_private.source_documents
            join riot_match_private.job_documents
              on job_documents.source_document_id = source_documents.id
            join riot_match.ingestion_jobs
              on ingestion_jobs.id = job_documents.ingestion_job_id
            where ingestion_jobs.match_id = %s
              and source_documents.document_type = 'match'
            limit 1
            """,
            (TEST_MATCH_ID,),
        ).fetchone()
        curated_columns = connection.execute(
            """
            select column_name
            from information_schema.columns
            where table_schema = 'riot_match'
              and table_name in (
                'matches',
                'teams',
                'participants',
                'draft_bans',
                'timeline_frames',
                'participant_frames',
                'timeline_events'
              )
            """
        ).fetchall()

    assert counts == {
        "jobs": 2,
        "job_documents": 4,
        "source_documents": 2,
        "matches": 1,
        "teams": 2,
        "participants": 10,
        "draft_bans": 2,
        "frames": 2,
        "participant_frames": 2,
        "events": 3,
        "normalization_reports": 2,
        "normalization_checks": 8,
    }
    assert private_payload is not None
    assert "test-private-puuid-1" in str(private_payload["payload"])
    sensitive_names = {
        "puuid",
        "summoner_name",
        "riot_id",
        "riot_id_game_name",
        "tournament_code",
    }
    assert sensitive_names.isdisjoint({row["column_name"] for row in curated_columns})


def test_repository_atomically_replaces_corrected_curated_rows() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    repository = RiotMatchRepository(INGEST_URL)

    repository.ingest(make_match_snapshot(first_participant_kills=7))
    corrected = repository.ingest(make_match_snapshot(first_participant_kills=11))

    assert corrected.status == "completed"
    with psycopg.connect(ADMIN_URL) as connection:
        kills = connection.execute(
            """
            select kills
            from riot_match.participants
            where match_id = %s and participant_id = 1
            """,
            (TEST_MATCH_ID,),
        ).fetchone()
        jobs = connection.execute(
            """
            select array_agg(status order by id)
            from riot_match.ingestion_jobs
            where match_id = %s
            """,
            (TEST_MATCH_ID,),
        ).fetchone()

    assert kills == (11,)
    assert jobs == (["completed", "completed"],)


def test_runtime_role_can_read_curated_rows_but_not_private_documents() -> None:
    assert INGEST_URL is not None
    assert RUNTIME_URL is not None
    RiotMatchRepository(INGEST_URL).ingest(make_match_snapshot())

    with psycopg.connect(RUNTIME_URL) as connection:
        row = connection.execute(
            "select match_id, queue_id from riot_match.matches where match_id = %s",
            (TEST_MATCH_ID,),
        ).fetchone()
        timeline_counts = connection.execute(
            """
            select
              (select count(*) from riot_match.timeline_frames where match_id = %s),
              (select count(*) from riot_match.timeline_events where match_id = %s)
            """,
            (TEST_MATCH_ID, TEST_MATCH_ID),
        ).fetchone()
        quality = connection.execute(
            """
            select status, counts
            from riot_match.normalization_reports
            where match_id = %s
            order by created_at desc, ingestion_job_id desc
            limit 1
            """,
            (TEST_MATCH_ID,),
        ).fetchone()
    assert row == (TEST_MATCH_ID, 420)
    assert timeline_counts == (2, 3)
    assert quality == (
        "warning",
        {"draftBans": 2, "events": 3, "frames": 2, "participantFrames": 2},
    )

    with (
        psycopg.connect(RUNTIME_URL) as connection,
        pytest.raises(psycopg.errors.InsufficientPrivilege),
    ):
        connection.execute("select id from riot_match_private.source_documents limit 1")


def test_pipeline_persists_safe_fetch_failures_before_source_documents() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    upstream_secret = "upstream-body-must-not-be-stored"

    class FailingSource:
        def fetch_match_snapshot(
            self,
            *,
            regional_route: RegionalRoute,
            match_id: str,
        ) -> RiotMatchSnapshot:
            assert regional_route == "europe"
            assert match_id == TEST_MATCH_ID
            raise RiotApiError(
                429,
                "RIOT_API_RATE_LIMITED",
                f"Riot API rate limit was exceeded: {upstream_secret}",
            )

    pipeline = RiotMatchPipeline(
        source=FailingSource(),
        store=RiotMatchRepository(INGEST_URL),
    )
    with pytest.raises(RiotApiError):
        pipeline.run(regional_route="europe", match_id=TEST_MATCH_ID)

    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        job = connection.execute(
            """
            select status, error_code, error_summary
            from riot_match.ingestion_jobs
            where match_id = %s
            """,
            (TEST_MATCH_ID,),
        ).fetchone()
        document_count = connection.execute(
            """
            select count(*) as documents
            from riot_match_private.job_documents
            join riot_match.ingestion_jobs
              on ingestion_jobs.id = job_documents.ingestion_job_id
            where ingestion_jobs.match_id = %s
            """,
            (TEST_MATCH_ID,),
        ).fetchone()

    assert job == {
        "status": "failed",
        "error_code": "RIOT_API_RATE_LIMITED",
        "error_summary": "Match pipeline failed with RiotApiError",
    }
    assert upstream_secret not in job["error_summary"]
    assert document_count == {"documents": 0}


def test_bounded_batch_persists_manifest_and_continues_after_match_not_found() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    manifest = RiotMatchBatchManifest.model_validate(
        {
            "schemaVersion": 1,
            "requests": [
                {"regionalRoute": "europe", "matchId": TEST_MATCH_ID},
                {"regionalRoute": "europe", "matchId": BATCH_MISSING_MATCH_ID},
            ],
        }
    )

    class PartialSource:
        def fetch_match_snapshot(
            self,
            *,
            regional_route: RegionalRoute,
            match_id: str,
        ) -> RiotMatchSnapshot:
            assert regional_route == "europe"
            if match_id == TEST_MATCH_ID:
                return make_match_snapshot(match_id)
            raise RiotApiError(404, "RIOT_MATCH_NOT_FOUND", "Riot match was not found")

    result = RiotMatchBatchPipeline(
        source=PartialSource(),
        match_repository=RiotMatchRepository(INGEST_URL),
        batch_repository=RiotMatchBatchRepository(INGEST_URL),
    ).run(manifest, source_name=BATCH_SOURCE_NAME)

    assert result.status == "partial"
    assert result.counts == RiotMatchBatchCounts(
        completed=1,
        unchanged=0,
        failed=1,
        not_attempted=0,
    )
    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        run = connection.execute(
            """
            select
              status,
              manifest_sha256,
              requested_count,
              completed_count,
              unchanged_count,
              failed_count,
              not_attempted_count
            from riot_match.batch_runs
            where id = %s
            """,
            (result.run_id,),
        ).fetchone()
        entries = connection.execute(
            """
            select ordinal, match_id, outcome, error_code, ingestion_job_id is not null as has_job
            from riot_match.batch_entries
            where batch_run_id = %s
            order by ordinal
            """,
            (result.run_id,),
        ).fetchall()

    assert run == {
        "status": "partial",
        "manifest_sha256": manifest.checksum,
        "requested_count": 2,
        "completed_count": 1,
        "unchanged_count": 0,
        "failed_count": 1,
        "not_attempted_count": 0,
    }
    assert entries == [
        {
            "ordinal": 1,
            "match_id": TEST_MATCH_ID,
            "outcome": "completed",
            "error_code": None,
            "has_job": True,
        },
        {
            "ordinal": 2,
            "match_id": BATCH_MISSING_MATCH_ID,
            "outcome": "failed",
            "error_code": "RIOT_MATCH_NOT_FOUND",
            "has_job": True,
        },
    ]


def test_draft_dataset_export_is_reproducible_and_identity_free(tmp_path: Path) -> None:
    assert INGEST_URL is not None
    RiotMatchRepository(INGEST_URL).ingest(make_match_snapshot())
    spec = DraftDatasetSpec(
        date_from=datetime(2025, 1, 1, tzinfo=UTC),
        date_to=datetime(2026, 1, 1, tzinfo=UTC),
        patches=("16.13",),
        queue_ids=(420,),
        platforms=("EUW1",),
        quality_statuses=("warning",),
    )
    exporter = DraftDatasetExporter(
        DraftDatasetRepository(INGEST_URL),
        tmp_path,
    )

    first = exporter.export(spec)
    second = exporter.export(spec)

    assert first.status == "created"
    assert second.status == "unchanged"
    assert first.manifest_sha256 == second.manifest_sha256
    assert first.record_count == 1
    lines = (first.output_directory / "dataset.jsonl").read_text(encoding="utf-8").splitlines()
    record = json.loads(lines[0])
    serialized = json.dumps(record).lower()
    assert record["matchId"] == TEST_MATCH_ID
    assert record["gamePatch"] == "16.13"
    assert record["pickOrderAvailable"] is False
    assert record["normalizationQuality"] == "warning"
    assert len(record["teams"]) == 2
    assert len(record["teams"][0]["picks"]) == 5
    assert "puuid" not in serialized
    assert "summoner" not in serialized
    assert "tournamentcode" not in serialized


def _clean_match() -> None:
    if ADMIN_URL is None:
        return
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        connection.execute(
            "delete from riot_match.batch_runs where source_name = %s",
            (BATCH_SOURCE_NAME,),
        )
        connection.execute(
            "delete from riot_match.matches where match_id in (%s, %s)",
            (TEST_MATCH_ID, BATCH_MISSING_MATCH_ID),
        )
        connection.execute(
            "delete from riot_match.ingestion_jobs where match_id in (%s, %s)",
            (TEST_MATCH_ID, BATCH_MISSING_MATCH_ID),
        )
        connection.execute(
            """
            delete from riot_match_private.source_documents
            where first_source_url like %s
              and not exists (
                select 1
                from riot_match_private.job_documents
                where source_document_id = source_documents.id
              )
            """,
            (f"%/{TEST_MATCH_ID}%",),
        )
