from __future__ import annotations

from datetime import UTC, datetime

from lol_ingest.freshness import FreshnessReport, PersistedFreshness
from lol_ingest.scheduler import ClaimedFreshnessSchedule, run_once


def _freshness(status: str = "current") -> PersistedFreshness:
    return PersistedFreshness(
        id=12,
        report=FreshnessReport.model_validate(
            {
                "locale": "en_US",
                "official_version": "16.13.1",
                "ingested_version": "16.13.1" if status == "current" else "16.12.1",
                "status": status,
                "lag_versions": 0 if status == "current" else 1,
                "registry_sha256": "a" * 64,
                "checked_at": datetime.now(UTC),
            }
        ),
    )


def test_scheduler_is_idle_without_due_work() -> None:
    class EmptyStore:
        def claim_due(self) -> None:
            return None

        def complete(self, *_: object) -> None:
            raise AssertionError

        def fail(self, *_: object) -> None:
            raise AssertionError

    class UnusedChecker:
        def check(self, _: str) -> PersistedFreshness:
            raise AssertionError

    assert run_once(EmptyStore(), UnusedChecker()).state == "idle"


def test_scheduler_completes_claimed_freshness_and_reports_failures() -> None:
    schedule = ClaimedFreshnessSchedule(3, "en_US", 21600, "stale")

    class Store:
        completed: PersistedFreshness | None = None
        failed: str | None = None

        def claim_due(self) -> ClaimedFreshnessSchedule:
            return schedule

        def complete(
            self,
            _: ClaimedFreshnessSchedule,
            freshness: PersistedFreshness,
        ) -> None:
            self.completed = freshness

        def fail(self, _: ClaimedFreshnessSchedule, error_code: str) -> None:
            self.failed = error_code

    class Checker:
        def check(self, locale: str) -> PersistedFreshness:
            assert locale == "en_US"
            return _freshness()

    store = Store()
    outcome = run_once(store, Checker())
    assert outcome.state == "completed"
    assert store.completed is not None

    class FailedChecker:
        def check(self, _: str) -> PersistedFreshness:
            raise TimeoutError("source timeout")

    failed_store = Store()
    failed = run_once(failed_store, FailedChecker())
    assert failed.state == "failed"
    assert failed_store.failed == "FRESHNESS_TIMEOUT_ERROR"
