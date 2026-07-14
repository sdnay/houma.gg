from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from lol_ingest import riot_match_cli
from lol_ingest.riot_api import RiotApiError


def test_cli_never_prints_api_key_or_upstream_error_body(
    monkeypatch: Any,
    capsys: Any,
) -> None:
    api_key = "RGAPI-cli-private-key"

    class FakeSettings:
        riot_api_key_value = api_key
        riot_api_http_timeout_seconds = 20.0
        database_url = "postgres://unused"

    class FailingClient:
        def __init__(self, **arguments: Any) -> None:
            assert arguments["api_key"] == api_key

        def __enter__(self) -> FailingClient:
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def fetch_match_snapshot(self, **_: Any) -> None:
            raise RiotApiError(
                403,
                "RIOT_API_AUTHENTICATION_FAILED",
                "Riot API authentication failed",
            )

    class TrackingRepository:
        failed: tuple[int, str, str] | None = None

        def __init__(self, _: str) -> None:
            pass

        def start_job(self, *_: object) -> int:
            return 42

        def fail_job(self, job_id: int, *, error_code: str, error_type: str) -> None:
            TrackingRepository.failed = (job_id, error_code, error_type)

        def ingest(self, *_: object, **__: object) -> None:
            raise AssertionError("A failed fetch must not be ingested")

    monkeypatch.setattr(riot_match_cli, "IngestSettings", FakeSettings)
    monkeypatch.setattr(riot_match_cli, "RiotApiClient", FailingClient)
    monkeypatch.setattr(riot_match_cli, "RiotMatchRepository", TrackingRepository)

    exit_code = riot_match_cli.run(
        ["--region", "europe", "--match-id", "EUW1_9999999999"]
    )
    output = capsys.readouterr()

    assert exit_code == 2
    assert api_key not in output.err
    assert "RIOT_API_AUTHENTICATION_FAILED" in output.err
    assert "upstream" not in output.err
    assert TrackingRepository.failed == (
        42,
        "RIOT_API_AUTHENTICATION_FAILED",
        "RiotApiError",
    )


def test_cli_emits_machine_readable_success(monkeypatch: Any, capsys: Any) -> None:
    class FakeSettings:
        riot_api_key_value = "test-key"
        riot_api_http_timeout_seconds = 20.0
        database_url = "postgres://unused"

    class FakeClient:
        def __init__(self, **_: Any) -> None:
            pass

        def __enter__(self) -> FakeClient:
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def fetch_match_snapshot(self, **_: Any) -> object:
            return object()

    class FakeRepository:
        def __init__(self, _: str) -> None:
            pass

        def start_job(self, *_: object) -> int:
            return 42

        def fail_job(self, *_: object, **__: object) -> None:
            raise AssertionError("A successful fetch must not fail its job")

        def ingest(self, _: object, *, job_id: int | None = None) -> SimpleNamespace:
            assert job_id == 42
            return SimpleNamespace(
                job_id=42,
                match_id="EUW1_9999999999",
                status="completed",
                participant_count=10,
                team_count=2,
                quality_status="passed",
            )

    monkeypatch.setattr(riot_match_cli, "IngestSettings", FakeSettings)
    monkeypatch.setattr(riot_match_cli, "RiotApiClient", FakeClient)
    monkeypatch.setattr(riot_match_cli, "RiotMatchRepository", FakeRepository)

    exit_code = riot_match_cli.run(
        ["--region", "europe", "--match-id", "EUW1_9999999999"]
    )
    output = capsys.readouterr()

    assert exit_code == 0
    assert '"event": "riot_match_sync_completed"' in output.out
    assert '"job_id": 42' in output.out
