from __future__ import annotations

from datetime import UTC, datetime

from lol_ingest.riot_api import RiotApiError
from lol_ingest.riot_match_discovery import (
    ClaimedMatchDiscovery,
    run_riot_match_discovery,
)


class MemoryStore:
    def __init__(self, requests: list[ClaimedMatchDiscovery]) -> None:
        self.requests = requests
        self.completed: list[tuple[int, tuple[str, ...], int]] = []
        self.failed: list[tuple[int, str, bool]] = []

    def claim_next(self) -> ClaimedMatchDiscovery | None:
        return self.requests.pop(0) if self.requests else None

    def complete(
        self,
        request: ClaimedMatchDiscovery,
        match_ids: tuple[str, ...],
        *,
        refresh_seconds: int,
    ) -> int:
        self.completed.append((request.id, match_ids, refresh_seconds))
        return len(match_ids)

    def fail(
        self,
        request: ClaimedMatchDiscovery,
        error_code: str,
        *,
        retry: bool,
    ) -> None:
        self.failed.append((request.id, error_code, retry))


def request(identifier: int = 1) -> ClaimedMatchDiscovery:
    return ClaimedMatchDiscovery(
        id=identifier,
        organization_id=3,
        player_account_id=7,
        regional_route="europe",
        puuid="p" * 78,
        attempt_count=1,
    )


def test_discovery_queues_a_bounded_recent_history() -> None:
    class Source:
        def list_match_ids(self, **values: object) -> tuple[str, ...]:
            assert values["count"] == 20
            assert values["start_time"] == 1_700_006_400
            return ("EUW1_1", "EUW1_2")

    store = MemoryStore([request()])
    summary = run_riot_match_discovery(
        store,
        Source(),
        max_accounts=5,
        count_per_account=20,
        lookback_days=30,
        refresh_seconds=21600,
        now=datetime(2023, 12, 15, 0, 0, tzinfo=UTC),
    )

    assert summary.processed_accounts == 1
    assert summary.discovered_matches == 2
    assert summary.queued_matches == 2
    assert store.completed == [(1, ("EUW1_1", "EUW1_2"), 21600)]


def test_discovery_stops_after_global_rate_limit() -> None:
    class Source:
        def list_match_ids(self, **_: object) -> tuple[str, ...]:
            raise RiotApiError(429, "RIOT_API_RATE_LIMITED", "rate limited")

    store = MemoryStore([request(1), request(2)])
    summary = run_riot_match_discovery(
        store,
        Source(),
        max_accounts=5,
        count_per_account=20,
        lookback_days=30,
        refresh_seconds=21600,
    )

    assert summary.processed_accounts == 1
    assert summary.stopped_on_global_error
    assert store.failed == [(1, "RIOT_API_RATE_LIMITED", True)]
    assert len(store.requests) == 1


def test_discovery_rejects_unbounded_configuration_before_claim() -> None:
    store = MemoryStore([request()])

    try:
        run_riot_match_discovery(
            store,
            object(),  # type: ignore[arg-type]
            max_accounts=26,
            count_per_account=20,
            lookback_days=30,
            refresh_seconds=21600,
        )
    except ValueError as error:
        assert "max_accounts" in str(error)
    else:
        raise AssertionError("Unbounded account scans must be rejected")
    assert len(store.requests) == 1
