from __future__ import annotations

from lol_ingest.riot_account_resolution import (
    ClaimedAccountResolution,
    run_riot_account_resolution,
)
from lol_ingest.riot_api import RiotAccountIdentity, RiotApiError


class MemoryStore:
    def __init__(self, requests: list[ClaimedAccountResolution]) -> None:
        self.requests = requests
        self.completed: list[tuple[int, str]] = []
        self.failed: list[tuple[int, str, bool]] = []

    def claim_next(self) -> ClaimedAccountResolution | None:
        return self.requests.pop(0) if self.requests else None

    def complete(
        self,
        request: ClaimedAccountResolution,
        identity: RiotAccountIdentity,
    ) -> None:
        self.completed.append((request.id, identity.puuid))

    def fail(
        self,
        request: ClaimedAccountResolution,
        error_code: str,
        *,
        retry: bool,
    ) -> None:
        self.failed.append((request.id, error_code, retry))


class ResolvingSource:
    def resolve_account(self, **_: object) -> RiotAccountIdentity:
        return RiotAccountIdentity(puuid="p" * 78, game_name="Player", tag_line="EUW")


def request(identifier: int = 1) -> ClaimedAccountResolution:
    return ClaimedAccountResolution(
        id=identifier,
        organization_id=3,
        player_account_id=7,
        regional_route="europe",
        game_name="Player",
        tag_line="EUW",
        attempt_count=1,
    )


def test_resolution_completes_a_bounded_job() -> None:
    store = MemoryStore([request()])

    summary = run_riot_account_resolution(store, ResolvingSource(), max_jobs=5)

    assert summary.completed == 1
    assert store.completed == [(1, "p" * 78)]
    assert store.failed == []


def test_resolution_stops_after_global_authentication_failure() -> None:
    class FailingSource:
        def resolve_account(self, **_: object) -> RiotAccountIdentity:
            raise RiotApiError(403, "RIOT_API_AUTHENTICATION_FAILED", "authentication failed")

    store = MemoryStore([request(1), request(2)])

    summary = run_riot_account_resolution(store, FailingSource(), max_jobs=5)

    assert summary.processed == 1
    assert summary.stopped_on_global_error
    assert store.failed == [(1, "RIOT_API_AUTHENTICATION_FAILED", True)]
    assert len(store.requests) == 1


def test_missing_account_is_terminal_without_retry() -> None:
    class MissingSource:
        def resolve_account(self, **_: object) -> RiotAccountIdentity:
            raise RiotApiError(404, "RIOT_ACCOUNT_NOT_FOUND", "not found")

    store = MemoryStore([request()])

    summary = run_riot_account_resolution(store, MissingSource(), max_jobs=5)

    assert summary.failed == 1
    assert store.failed == [(1, "RIOT_ACCOUNT_NOT_FOUND", False)]
