from __future__ import annotations

from typing import Any

from lol_ingest import riot_key_cli
from lol_ingest.riot_api import RiotApiError


def test_cli_verifies_key_without_printing_it(monkeypatch: Any, capsys: Any) -> None:
    api_key = "RGAPI-cli-private-key"

    class FakeSettings:
        riot_api_key_value = api_key
        riot_api_http_timeout_seconds = 20.0

    class FakeClient:
        def __init__(self, **arguments: Any) -> None:
            assert arguments["api_key"] == api_key
            assert arguments["max_attempts"] == 1

        def __enter__(self) -> FakeClient:
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def verify_api_key(self, *, platform_route: str) -> str:
            assert platform_route == "euw1"
            return "EUW1"

    monkeypatch.setattr(riot_key_cli, "IngestSettings", FakeSettings)
    monkeypatch.setattr(riot_key_cli, "RiotApiClient", FakeClient)

    assert riot_key_cli.run([]) == 0
    output = capsys.readouterr()
    assert '"event": "riot_api_key_verified"' in output.out
    assert '"platform_id": "EUW1"' in output.out
    assert api_key not in output.out
    assert api_key not in output.err


def test_cli_reports_rejected_key_without_upstream_body(
    monkeypatch: Any,
    capsys: Any,
) -> None:
    api_key = "RGAPI-expired-key"

    class FakeSettings:
        riot_api_key_value = api_key
        riot_api_http_timeout_seconds = 20.0

    class FailingClient:
        def __init__(self, **_: Any) -> None:
            pass

        def __enter__(self) -> FailingClient:
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def verify_api_key(self, **_: Any) -> str:
            raise RiotApiError(
                403,
                "RIOT_API_AUTHENTICATION_FAILED",
                "Riot API authentication failed",
            )

    monkeypatch.setattr(riot_key_cli, "IngestSettings", FakeSettings)
    monkeypatch.setattr(riot_key_cli, "RiotApiClient", FailingClient)

    assert riot_key_cli.run([]) == 2
    output = capsys.readouterr()
    assert "RIOT_API_AUTHENTICATION_FAILED" in output.err
    assert api_key not in output.err
    assert "upstream" not in output.err


def test_cli_reports_missing_key_without_traceback(monkeypatch: Any, capsys: Any) -> None:
    class MissingKeySettings:
        riot_api_http_timeout_seconds = 20.0

        @property
        def riot_api_key_value(self) -> str:
            raise ValueError("RIOT_API_KEY is required for Riot API ingestion")

    monkeypatch.setattr(riot_key_cli, "IngestSettings", MissingKeySettings)

    assert riot_key_cli.run([]) == 2
    output = capsys.readouterr()
    assert "RIOT_API_KEY is required" in output.err
    assert "Traceback" not in output.err
