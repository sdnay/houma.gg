from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from lol_ingest import riot_match_batch_cli
from lol_ingest.riot_api import RiotApiError
from lol_ingest.riot_match_batch_models import (
    RiotMatchBatchManifest,
    load_batch_manifest,
)
from lol_ingest.riot_match_batch_pipeline import RiotMatchBatchPipeline
from lol_ingest.riot_match_batch_repository import (
    BatchEntryOutcome,
    BatchRunStatus,
    RiotMatchBatchCounts,
    RiotMatchBatchResumeState,
)
from lol_ingest.riot_match_models import RegionalRoute, RiotMatchSnapshot
from lol_ingest.riot_match_repository import RiotMatchIngestionResult


def test_batch_manifest_is_canonical_and_rejects_duplicate_requests(tmp_path: Path) -> None:
    first_request = {"regionalRoute": "europe", "matchId": "EUW1_9999999999"}
    payload: dict[str, object] = {
        "schemaVersion": 1,
        "requests": [
            first_request,
            {"regionalRoute": "americas", "matchId": "NA1_8888888888"},
        ],
    }
    manifest = RiotMatchBatchManifest.model_validate(payload)
    path = tmp_path / "match-batch.json"
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    loaded = load_batch_manifest(path)

    assert loaded == manifest
    assert loaded.checksum == manifest.checksum
    assert len(loaded.checksum) == 64

    duplicate_payload = {
        "schemaVersion": 1,
        "requests": [first_request, first_request],
    }
    with pytest.raises(ValidationError, match="unique"):
        RiotMatchBatchManifest.model_validate(duplicate_payload)


def test_batch_pipeline_stops_after_authentication_failure() -> None:
    manifest = RiotMatchBatchManifest.model_validate(
        {
            "schemaVersion": 1,
            "requests": [
                {"regionalRoute": "europe", "matchId": "EUW1_9999999999"},
                {"regionalRoute": "europe", "matchId": "EUW1_9999999998"},
                {"regionalRoute": "europe", "matchId": "EUW1_9999999997"},
            ],
        }
    )

    class AuthenticationFailureSource:
        def __init__(self) -> None:
            self.calls = 0

        def fetch_match_snapshot(
            self,
            *,
            regional_route: RegionalRoute,
            match_id: str,
        ) -> RiotMatchSnapshot:
            self.calls += 1
            raise RiotApiError(
                403,
                "RIOT_API_AUTHENTICATION_FAILED",
                "Riot API authentication failed",
            )

    class MatchStore:
        def __init__(self) -> None:
            self.started_jobs: list[tuple[RegionalRoute, str]] = []
            self.failed_jobs: list[tuple[int, str, str]] = []

        def start_job(self, regional_route: RegionalRoute, match_id: str) -> int:
            self.started_jobs.append((regional_route, match_id))
            return len(self.started_jobs)

        def fail_job(self, job_id: int, *, error_code: str, error_type: str) -> None:
            self.failed_jobs.append((job_id, error_code, error_type))

        def ingest(
            self,
            snapshot: RiotMatchSnapshot,
            *,
            job_id: int | None = None,
        ) -> RiotMatchIngestionResult:
            raise AssertionError("Authentication failures must not be ingested")

    class BatchStore:
        def __init__(self) -> None:
            self.outcomes: list[
                tuple[int, BatchEntryOutcome, int | None, str | None]
            ] = []
            self.finished: tuple[BatchRunStatus, RiotMatchBatchCounts] | None = None

        def start_run(self, manifest: RiotMatchBatchManifest, *, source_name: str) -> int:
            assert len(manifest.requests) == 3
            assert source_name == "auth-failure.json"
            return 7

        def record_outcome(
            self,
            run_id: int,
            ordinal: int,
            *,
            outcome: BatchEntryOutcome,
            ingestion_job_id: int | None,
            error_code: str | None,
        ) -> None:
            assert run_id == 7
            self.outcomes.append(
                (ordinal, outcome, ingestion_job_id, error_code)
            )

        def finish_run(
            self,
            run_id: int,
            *,
            status: BatchRunStatus,
            counts: RiotMatchBatchCounts,
        ) -> None:
            assert run_id == 7
            self.finished = (status, counts)

    source = AuthenticationFailureSource()
    match_store = MatchStore()
    batch_store = BatchStore()
    result = RiotMatchBatchPipeline(
        source=source,
        match_repository=match_store,
        batch_repository=batch_store,
    ).run(manifest, source_name="auth-failure.json")

    assert result.status == "failed"
    assert result.counts == RiotMatchBatchCounts(
        completed=0,
        unchanged=0,
        failed=1,
        not_attempted=2,
    )
    assert source.calls == 1
    assert len(match_store.started_jobs) == 1
    assert match_store.failed_jobs == [
        (1, "RIOT_API_AUTHENTICATION_FAILED", "RiotApiError")
    ]
    assert [outcome[1] for outcome in batch_store.outcomes] == [
        "failed",
        "not_attempted",
        "not_attempted",
    ]


def test_batch_cli_rejects_manifest_over_explicit_budget(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    path = tmp_path / "too-large-for-budget.json"
    path.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "requests": [
                    {"regionalRoute": "europe", "matchId": "EUW1_9999999999"},
                    {"regionalRoute": "europe", "matchId": "EUW1_9999999998"},
                ],
            }
        ),
        encoding="utf-8",
    )

    def unexpected_settings() -> None:
        pytest.fail("Configuration must not load after a rejected batch budget")

    monkeypatch.setattr(riot_match_batch_cli, "IngestSettings", unexpected_settings)

    exit_code = riot_match_batch_cli.run(
        ["--input", str(path), "--max-matches", "1"]
    )
    output = capsys.readouterr()

    assert exit_code == 2
    assert "exceeds" in output.err


def test_batch_cli_resolves_relative_input_from_package_invocation_directory(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    relative_path = Path("manifests") / "relative-batch.json"
    absolute_path = tmp_path / relative_path
    absolute_path.parent.mkdir()
    absolute_path.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "requests": [
                    {"regionalRoute": "europe", "matchId": "EUW1_9999999999"}
                ],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("INIT_CWD", str(tmp_path))

    class MissingKeySettings:
        database_url = "postgres://unused"

        @property
        def riot_api_key_value(self) -> str:
            raise ValueError("RIOT_API_KEY is required for Riot API ingestion")

    monkeypatch.setattr(riot_match_batch_cli, "IngestSettings", MissingKeySettings)

    exit_code = riot_match_batch_cli.run(["--input", str(relative_path)])
    output = capsys.readouterr()

    assert exit_code == 2
    assert "RIOT_API_KEY" in output.err
    assert "does not exist" not in output.err


def test_batch_pipeline_finalizes_a_fully_checkpointed_interrupted_run() -> None:
    manifest = RiotMatchBatchManifest.model_validate(
        {
            "schemaVersion": 1,
            "requests": [
                {"regionalRoute": "europe", "matchId": "EUW1_9999999999"},
                {"regionalRoute": "europe", "matchId": "EUW1_9999999998"},
            ],
        }
    )

    class UnusedSource:
        def fetch_match_snapshot(self, **_: object) -> RiotMatchSnapshot:
            raise AssertionError("Checkpointed entries must not be fetched again")

    class UnusedMatchStore:
        def start_job(self, *_: object) -> int:
            raise AssertionError("Checkpointed entries must not create jobs")

        def fail_job(self, *_: object, **__: object) -> None:
            raise AssertionError("Checkpointed entries must not fail jobs")

        def ingest(self, *_: object, **__: object) -> RiotMatchIngestionResult:
            raise AssertionError("Checkpointed entries must not be ingested")

    class ResumeStore:
        finished: tuple[BatchRunStatus, RiotMatchBatchCounts] | None = None

        def start_run(self, *_: object, **__: object) -> int:
            raise AssertionError("Resume must not start another run")

        def resume_run(
            self, run_id: int, received: RiotMatchBatchManifest
        ) -> RiotMatchBatchResumeState:
            assert run_id == 44
            assert received.checksum == manifest.checksum
            return RiotMatchBatchResumeState(
                run_id=run_id,
                pending_ordinals=(),
                counts=RiotMatchBatchCounts(2, 0, 0, 0),
                attempt_count=2,
            )

        def record_outcome(self, *_: object, **__: object) -> None:
            raise AssertionError("No pending outcome should be recorded")

        def finish_run(
            self,
            run_id: int,
            *,
            status: BatchRunStatus,
            counts: RiotMatchBatchCounts,
        ) -> None:
            assert run_id == 44
            self.finished = (status, counts)

    store = ResumeStore()
    result = RiotMatchBatchPipeline(
        source=UnusedSource(),
        match_repository=UnusedMatchStore(),
        batch_repository=store,
    ).resume(manifest, run_id=44)

    assert result.status == "completed"
    assert result.entries == ()
    assert store.finished == ("completed", RiotMatchBatchCounts(2, 0, 0, 0))
