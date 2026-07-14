from __future__ import annotations

from typing import cast

import httpx
import pytest

from lol_ingest.riot_api import RiotApiClient, RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute
from tests.factories import FIXED_TIME, TEST_MATCH_ID, match_payload, timeline_payload


def test_fetch_match_snapshot_honors_retry_after_and_keeps_key_in_header() -> None:
    attempts: dict[str, int] = {}
    sleeps: list[float] = []
    requests: list[httpx.Request] = []
    api_key = "RGAPI-private-test-key"

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        path = request.url.path
        attempts[path] = attempts.get(path, 0) + 1
        if path.endswith(f"/matches/{TEST_MATCH_ID}") and attempts[path] == 1:
            return httpx.Response(
                429,
                headers={"Retry-After": "2"},
                request=request,
            )
        if path.endswith(f"/matches/{TEST_MATCH_ID}"):
            return httpx.Response(200, json=match_payload(), request=request)
        if path.endswith(f"/matches/{TEST_MATCH_ID}/timeline"):
            return httpx.Response(200, json=timeline_payload(), request=request)
        return httpx.Response(404, request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_client:
        client = RiotApiClient(
            api_key=api_key,
            client=http_client,
            sleep=sleeps.append,
            clock=lambda: FIXED_TIME,
        )
        snapshot = client.fetch_match_snapshot(
            regional_route="europe",
            match_id=TEST_MATCH_ID,
        )

    assert snapshot.match_id == TEST_MATCH_ID
    assert len(snapshot.match.info.participants) == 10
    assert sleeps == [2.0]
    assert len(requests) == 3
    assert all(request.headers["X-Riot-Token"] == api_key for request in requests)
    assert all(api_key not in str(request.url) for request in requests)


def test_fetch_match_snapshot_maps_authentication_error_without_body_leak() -> None:
    api_key = "RGAPI-do-not-log-this"
    upstream_body = "upstream-private-debug-body"
    transport = httpx.MockTransport(
        lambda request: httpx.Response(403, text=upstream_body, request=request)
    )

    with httpx.Client(transport=transport) as http_client:
        client = RiotApiClient(api_key=api_key, client=http_client)
        with pytest.raises(RiotApiError) as captured:
            client.fetch_match_snapshot(
                regional_route="europe",
                match_id=TEST_MATCH_ID,
            )

    error = captured.value
    assert error.status_code == 403
    assert error.code == "RIOT_API_AUTHENTICATION_FAILED"
    assert api_key not in str(error)
    assert upstream_body not in str(error)


def test_fetch_match_snapshot_rejects_response_id_mismatch() -> None:
    other_match_id = "EUW1_9999999998"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/timeline"):
            payload = timeline_payload(other_match_id)
        else:
            payload = match_payload(other_match_id)
        return httpx.Response(200, json=payload, request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_client:
        client = RiotApiClient(api_key="test-key", client=http_client)
        with pytest.raises(RiotApiValidationError, match="does not match"):
            client.fetch_match_snapshot(
                regional_route="europe",
                match_id=TEST_MATCH_ID,
            )


@pytest.mark.parametrize(
    ("regional_route", "match_id"),
    [("moon", TEST_MATCH_ID), ("europe", "latest")],
)
def test_fetch_match_snapshot_rejects_invalid_identity_before_network(
    regional_route: str,
    match_id: str,
) -> None:
    transport = httpx.MockTransport(
        lambda _: pytest.fail("Network must not be called for invalid input")
    )
    with httpx.Client(transport=transport) as http_client:
        client = RiotApiClient(api_key="test-key", client=http_client)
        with pytest.raises(RiotApiValidationError):
            client.fetch_match_snapshot(
                regional_route=cast(RegionalRoute, regional_route),
                match_id=match_id,
            )


def test_client_verifies_api_key_without_putting_it_in_the_url() -> None:
    api_key = "RGAPI-private-key"
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"id": "EUW1"}, request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_client:
        client = RiotApiClient(api_key=api_key, client=http_client)
        platform_id = client.verify_api_key(platform_route="euw1")

    assert platform_id == "EUW1"
    assert len(requests) == 1
    assert requests[0].url == (
        "https://euw1.api.riotgames.com/lol/status/v4/platform-data"
    )
    assert requests[0].headers["X-Riot-Token"] == api_key
    assert api_key not in str(requests[0].url)


def test_client_rejects_unsupported_platform_before_request() -> None:
    transport = httpx.MockTransport(
        lambda _: pytest.fail("Network must not be called for an invalid platform")
    )
    with httpx.Client(transport=transport) as http_client:
        client = RiotApiClient(api_key="test-key", client=http_client)
        with pytest.raises(ValueError, match="Unsupported Riot platform route"):
            client.verify_api_key(platform_route="europe")


def test_client_resolves_riot_id_to_puuid_with_encoded_path() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            200,
            json={"puuid": "p" * 78, "gameName": "Public Name", "tagLine": "EUW"},
            request=request,
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_client:
        identity = RiotApiClient(api_key="test-key", client=http_client).resolve_account(
            regional_route="europe",
            game_name="Public Name",
            tag_line="EUW",
        )

    assert identity.puuid == "p" * 78
    assert requests[0].url.raw_path.endswith(b"/Public%20Name/EUW")
    assert requests[0].headers["X-Riot-Token"] == "test-key"


def test_client_maps_missing_riot_account_without_response_body() -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(404, text="private upstream body", request=request)
    )

    with httpx.Client(transport=transport) as http_client:
        client = RiotApiClient(api_key="test-key", client=http_client)
        with pytest.raises(RiotApiError) as captured:
            client.resolve_account(
                regional_route="europe",
                game_name="Missing",
                tag_line="EUW",
            )

    assert captured.value.code == "RIOT_ACCOUNT_NOT_FOUND"
    assert "private upstream body" not in str(captured.value)


def test_client_lists_a_bounded_set_of_match_ids_for_a_puuid() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            200,
            json=[TEST_MATCH_ID, "EUW1_9999999998"],
            request=request,
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_client:
        match_ids = RiotApiClient(api_key="test-key", client=http_client).list_match_ids(
            regional_route="europe",
            puuid="p" * 78,
            start_time=1_700_000_000,
            count=20,
        )

    assert match_ids == (TEST_MATCH_ID, "EUW1_9999999998")
    assert requests[0].url.params["startTime"] == "1700000000"
    assert requests[0].url.params["start"] == "0"
    assert requests[0].url.params["count"] == "20"
    assert requests[0].headers["X-Riot-Token"] == "test-key"


def test_client_rejects_duplicate_match_ids_from_discovery() -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json=[TEST_MATCH_ID, TEST_MATCH_ID], request=request)
    )

    with httpx.Client(transport=transport) as http_client:
        client = RiotApiClient(api_key="test-key", client=http_client)
        with pytest.raises(RiotApiValidationError, match="bounded contract"):
            client.list_match_ids(
                regional_route="europe",
                puuid="p" * 78,
                start_time=1_700_000_000,
                count=20,
            )
