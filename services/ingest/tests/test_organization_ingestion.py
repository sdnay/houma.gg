from __future__ import annotations

from lol_ingest.organization_ingestion import (
    ClaimedIngestionRequest,
    run_organization_ingestion,
)
from lol_ingest.riot_match_repository import RiotMatchIngestionResult


def _request(identifier: int) -> ClaimedIngestionRequest:
    return ClaimedIngestionRequest(
        id=identifier,
        organization_id=7,
        data_source_id=4,
        regional_route="europe",
        match_id=f"EUW1_{identifier}",
        attempt_count=1,
    )


class Store:
    def __init__(self, requests: list[ClaimedIngestionRequest]) -> None:
        self.requests = requests
        self.completed: list[int] = []
        self.failed: list[tuple[int, str]] = []

    def claim_next(self) -> ClaimedIngestionRequest | None:
        return self.requests.pop(0) if self.requests else None

    def complete(
        self,
        request: ClaimedIngestionRequest,
        _: RiotMatchIngestionResult,
    ) -> None:
        self.completed.append(request.id)

    def fail(self, request: ClaimedIngestionRequest, error_code: str) -> None:
        self.failed.append((request.id, error_code))


def test_worker_processes_bounded_completed_and_unchanged_requests() -> None:
    store = Store([_request(1), _request(2), _request(3)])

    class Pipeline:
        def run(self, *, regional_route: str, match_id: str) -> RiotMatchIngestionResult:
            assert regional_route == "europe"
            identifier = int(match_id.split("_")[1])
            return RiotMatchIngestionResult(
                job_id=identifier,
                match_id=match_id,
                status="unchanged" if identifier == 2 else "completed",
                participant_count=10,
                team_count=2,
                quality_status="passed",
            )

    summary = run_organization_ingestion(store, Pipeline(), max_jobs=2)

    assert summary.processed == 2
    assert summary.completed == 1
    assert summary.unchanged == 1
    assert summary.failed == 0
    assert store.completed == [1, 2]
    assert len(store.requests) == 1


def test_worker_records_failure_and_continues_with_next_request() -> None:
    store = Store([_request(1), _request(2)])

    class Pipeline:
        def run(self, *, regional_route: str, match_id: str) -> RiotMatchIngestionResult:
            del regional_route
            if match_id == "EUW1_1":
                raise TimeoutError("test failure")
            return RiotMatchIngestionResult(
                job_id=2,
                match_id=match_id,
                status="completed",
                participant_count=10,
                team_count=2,
                quality_status="passed",
            )

    summary = run_organization_ingestion(store, Pipeline(), max_jobs=5)

    assert summary.processed == 2
    assert summary.completed == 1
    assert summary.failed == 1
    assert store.completed == [2]
    assert store.failed == [(1, "ORGANIZATION_MATCH_INGESTION_FAILED")]
