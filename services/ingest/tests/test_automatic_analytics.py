from __future__ import annotations

from datetime import UTC, datetime

from lol_ingest.automatic_analytics import (
    AnalyticsRefreshWindow,
    AutomaticAnalyticsRefreshService,
)
from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.statistical_baseline import BaselinePersistResult


def test_refresh_pending_builds_versioned_patch_windows_without_manual_filters() -> None:
    window = AnalyticsRefreshWindow(
        patch="16.13",
        date_from=datetime(2026, 7, 1, tzinfo=UTC),
        date_to=datetime(2026, 7, 14, tzinfo=UTC),
        queue_ids=(420,),
        platforms=("EUW1",),
    )

    class Source:
        def list_pending_windows(self, *, limit: int) -> tuple[AnalyticsRefreshWindow, ...]:
            assert limit == 3
            return (window,)

    class Builder:
        def __init__(self) -> None:
            self.specs: list[DraftDatasetSpec] = []

        def build(self, spec: DraftDatasetSpec) -> BaselinePersistResult:
            self.specs.append(spec)
            return BaselinePersistResult(
                status="created",
                run_id=18,
                source_match_count=12,
                patch_metric_count=20,
                role_metric_count=10,
                synergy_metric_count=20,
                counter_metric_count=50,
                source_content_sha256="a" * 64,
            )

    builder = Builder()
    results = AutomaticAnalyticsRefreshService(Source(), builder).refresh_pending(limit=3)

    assert len(results) == 1
    assert results[0].source_match_count == 12
    assert builder.specs[0].patches == ("16.13",)
    assert builder.specs[0].queue_ids == (420,)
    assert builder.specs[0].platforms == ("EUW1",)
    assert builder.specs[0].quality_statuses == ("passed",)


def test_refresh_pending_is_idle_when_every_patch_is_current() -> None:
    class Source:
        def list_pending_windows(self, *, limit: int) -> tuple[AnalyticsRefreshWindow, ...]:
            assert limit == 4
            return ()

    class Builder:
        def build(self, spec: DraftDatasetSpec) -> BaselinePersistResult:
            raise AssertionError(f"unexpected build for {spec}")

    assert AutomaticAnalyticsRefreshService(Source(), Builder()).refresh_pending() == ()
