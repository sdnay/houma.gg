from __future__ import annotations

from lol_ingest.club_discovery import ClaimedClubDiscovery, run_club_discovery
from lol_ingest.esports_catalog import EsportsCatalogSyncResult
from lol_ingest.esports_provider import EsportsPlayer, EsportsTeam


def _team(*, with_roster: bool) -> EsportsTeam:
    players = (
        (
            EsportsPlayer(
                external_id="42",
                slug="top-one",
                handle="TopOne",
                first_name=None,
                last_name=None,
                role="TOP",
                nationality="FR",
                image_url=None,
            ),
        )
        if with_roster
        else ()
    )
    return EsportsTeam(
        provider="pandascore",
        external_id="12822",
        slug="karmine-corp",
        name="Karmine Corp",
        acronym="KC",
        region="FR",
        catalog_region="EMEA",
        image_url=None,
        players=players,
        source_content_sha256="a" * 64,
    )


def test_discovery_fetches_roster_detail_and_completes_request() -> None:
    request = ClaimedClubDiscovery(1, 7, "Karmine Corp", 1)

    class Store:
        claimed = False
        completed_with: int | None = None

        def claim_next(self) -> ClaimedClubDiscovery | None:
            if self.claimed:
                return None
            self.claimed = True
            return request

        def complete(self, claimed: ClaimedClubDiscovery, result_count: int) -> None:
            assert claimed == request
            self.completed_with = result_count

        def fail(self, claimed: ClaimedClubDiscovery, error_code: str) -> None:
            raise AssertionError((claimed, error_code))

    class Provider:
        def search_teams(self, query: str, *, limit: int = 10) -> tuple[EsportsTeam, ...]:
            assert query == "Karmine Corp"
            assert limit == 10
            return (_team(with_roster=False),)

        def fetch_team(self, identifier: str) -> EsportsTeam:
            assert identifier == "12822"
            return _team(with_roster=True)

    class Catalog:
        def __init__(self) -> None:
            self.synced: list[EsportsTeam] = []

        def sync_team(self, team: EsportsTeam) -> EsportsCatalogSyncResult:
            self.synced.append(team)
            return EsportsCatalogSyncResult(1, 1, len(team.players), 0, "completed", "a" * 64)

    store = Store()
    catalog = Catalog()
    summary = run_club_discovery(store, Provider(), catalog)

    assert summary.completed == 1
    assert summary.discovered_teams == 1
    assert store.completed_with == 1
    assert catalog.synced[0].players[0].handle == "TopOne"


def test_discovery_isolates_provider_failure_and_continues() -> None:
    requests = [
        ClaimedClubDiscovery(1, 7, "Broken", 1),
        ClaimedClubDiscovery(2, 7, "Working", 1),
    ]

    class Store:
        def __init__(self) -> None:
            self.failures: list[str] = []

        def claim_next(self) -> ClaimedClubDiscovery | None:
            return requests.pop(0) if requests else None

        def complete(self, request: ClaimedClubDiscovery, result_count: int) -> None:
            assert request.query == "Working"
            assert result_count == 1

        def fail(self, request: ClaimedClubDiscovery, error_code: str) -> None:
            self.failures.append(error_code)

    class Provider:
        def search_teams(self, query: str, *, limit: int = 10) -> tuple[EsportsTeam, ...]:
            if query == "Broken":
                raise RuntimeError("provider down")
            return (_team(with_roster=True),)

        def fetch_team(self, identifier: str) -> EsportsTeam:
            raise AssertionError(identifier)

    class Catalog:
        def sync_team(self, team: EsportsTeam) -> EsportsCatalogSyncResult:
            return EsportsCatalogSyncResult(1, 1, len(team.players), 0, "completed", "a" * 64)

    store = Store()
    summary = run_club_discovery(store, Provider(), Catalog())

    assert (summary.processed, summary.completed, summary.failed) == (2, 1, 1)
    assert store.failures == ["CLUB_DISCOVERY_RUNTIME_ERROR"]
