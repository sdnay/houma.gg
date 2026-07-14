from __future__ import annotations

import httpx
import pytest

from lol_ingest.esports_provider import EsportsProviderError, PandaScoreClient


def test_pandascore_team_payload_maps_current_roster_and_roles() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/lol/teams/karmine-corp"
        assert request.headers["Authorization"] == "Bearer secret"
        return httpx.Response(
            200,
            json={
                "id": 12822,
                "slug": "karmine-corp",
                "name": "Karmine Corp",
                "acronym": "KC",
                "location": "FR",
                "image_url": "https://cdn.example.test/kc.png",
                "players": [
                    {
                        "id": 42,
                        "slug": "player-one",
                        "name": "PlayerOne",
                        "first_name": "Player",
                        "last_name": "One",
                        "role": "jun",
                        "nationality": "fr",
                        "image_url": "https://cdn.example.test/player.png",
                    }
                ],
            },
        )

    with PandaScoreClient(
        api_token="secret",
        transport=httpx.MockTransport(handler),
    ) as client:
        team = client.fetch_team("karmine-corp")

    assert team.name == "Karmine Corp"
    assert team.provider == "pandascore"
    assert team.catalog_region == "EMEA"
    assert team.players[0].role == "JGL"
    assert team.players[0].nationality == "FR"
    assert len(team.source_content_sha256) == 64


def test_pandascore_team_search_uses_server_side_catalog_endpoint() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/lol/teams"
        assert request.url.params["search[name]"] == "Karmine Corp"
        assert request.url.params["per_page"] == "5"
        return httpx.Response(
            200,
            json=[
                {
                    "id": 12822,
                    "slug": "karmine-corp",
                    "name": "Karmine Corp",
                    "acronym": "KC",
                    "location": "FR",
                    "players": [],
                }
            ],
        )

    with PandaScoreClient(
        api_token="secret",
        transport=httpx.MockTransport(handler),
    ) as client:
        teams = client.search_teams("Karmine Corp", limit=5)

    assert [(team.external_id, team.name) for team in teams] == [("12822", "Karmine Corp")]


def test_pandascore_service_failure_has_an_operational_error_code() -> None:
    with (
        PandaScoreClient(
            api_token="secret",
            transport=httpx.MockTransport(lambda request: httpx.Response(503)),
        ) as client,
        pytest.raises(EsportsProviderError) as raised,
    ):
        client.search_teams("Karmine Corp")

    assert raised.value.code == "PANDASCORE_UNAVAILABLE"


def test_pandascore_catalog_page_exposes_pagination_and_macro_region() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/lol/teams"
        assert request.url.params["page"] == "2"
        assert request.url.params["per_page"] == "2"
        assert request.url.params["sort"] == "name"
        return httpx.Response(
            200,
            headers={"X-Total": "5"},
            json=[
                {"id": 3, "slug": "seoul", "name": "Seoul", "location": "KR"},
                {"id": 4, "slug": "shanghai", "name": "Shanghai", "location": "CN"},
            ],
        )

    with PandaScoreClient(
        api_token="secret",
        transport=httpx.MockTransport(handler),
    ) as client:
        page = client.list_teams(page=2, per_page=2)

    assert page.total == 5
    assert page.next_page == 3
    assert [team.catalog_region for team in page.teams] == ["KOREA", "CHINA"]


def test_pandascore_running_match_maps_fixture_without_claiming_ordered_draft() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/lol/matches/running"
        assert request.url.params["sort"] == "scheduled_at"
        return httpx.Response(
            200,
            headers={"X-Total": "1"},
            json=[{
                "id": 9001,
                "slug": "blue-vs-red",
                "name": "Blue vs Red",
                "status": "running",
                "scheduled_at": "2026-07-13T12:00:00Z",
                "begin_at": "2026-07-13T12:03:00Z",
                "match_type": "best_of",
                "number_of_games": 3,
                "league": {"name": "LEC", "slug": "lec", "image_url": None},
                "serie": {"full_name": "2026 Summer"},
                "tournament": {"name": "Week 1"},
                "live": {"supported": True},
                "opponents": [
                    {"opponent": {"id": 4, "slug": "blue", "name": "Blue", "location": "FR"}},
                    {"opponent": {"id": 5, "slug": "red", "name": "Red", "location": "DE"}},
                ],
                "results": [{"team_id": 4, "score": 1}, {"team_id": 5, "score": 0}],
            }],
        )

    with PandaScoreClient(
        api_token="secret",
        transport=httpx.MockTransport(handler),
    ) as client:
        page = client.list_matches("running")

    match = page.matches[0]
    assert match.status == "running"
    assert match.catalog_region == "EMEA"
    assert match.live_supported
    assert match.draft_feed_capability == "champion_state"
    assert [team.score for team in match.teams] == [1, 0]
