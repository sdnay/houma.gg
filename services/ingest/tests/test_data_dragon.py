import json
from datetime import UTC, datetime

import httpx
import pytest

from lol_ingest.data_dragon import DataDragonClient, DataDragonValidationError
from tests.factories import champion_payload, item_payload


def test_fetch_snapshot_retries_and_validates_catalogs() -> None:
    attempts: dict[str, int] = {}
    sleeps: list[float] = []
    version = "16.13.1"

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        attempts[path] = attempts.get(path, 0) + 1
        if path == "/api/versions.json" and attempts[path] == 1:
            return httpx.Response(503, request=request)
        if path == "/api/versions.json":
            payload: object = [version]
        elif path.endswith("/champion.json"):
            payload = champion_payload(version, (266,))
        elif path.endswith("/item.json"):
            payload = item_payload(version, (1001,))
        else:
            return httpx.Response(404, request=request)
        return httpx.Response(
            200,
            content=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"},
            request=request,
        )

    transport = httpx.MockTransport(handler)
    http_client = httpx.Client(transport=transport)
    fixed_time = datetime(2026, 7, 12, tzinfo=UTC)
    client = DataDragonClient(
        base_url="https://ddragon.leagueoflegends.com",
        client=http_client,
        sleep=sleeps.append,
        clock=lambda: fixed_time,
    )

    snapshot = client.fetch_snapshot(version=version, locale="en_US")

    assert len(snapshot.champions) == 1
    assert len(snapshot.items) == 1
    assert attempts["/api/versions.json"] == 2
    assert sleeps == [1.0]


def test_fetch_snapshot_rejects_version_absent_from_official_registry() -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json=["16.12.1"], request=request)
    )
    client = DataDragonClient(
        base_url="https://ddragon.leagueoflegends.com",
        client=httpx.Client(transport=transport),
    )

    with pytest.raises(DataDragonValidationError, match="absent"):
        client.fetch_snapshot(version="16.13.1", locale="en_US")


@pytest.mark.parametrize(
    ("version", "locale"),
    [("latest", "en_US"), ("16.13.1", "english")],
)
def test_fetch_snapshot_rejects_implicit_version_or_invalid_locale(
    version: str,
    locale: str,
) -> None:
    client = DataDragonClient(
        base_url="https://ddragon.leagueoflegends.com",
        client=httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(500))),
    )

    with pytest.raises(DataDragonValidationError):
        client.fetch_snapshot(version=version, locale=locale)
