from __future__ import annotations

from datetime import UTC, datetime

from lol_ingest.models import DataDragonVersionsRegistry, SourceDocument
from lol_ingest.patch_registry import (
    ClaimedPatchRegistrySchedule,
    PatchRegistrySyncResult,
    run_patch_registry_sync,
)


def registry() -> DataDragonVersionsRegistry:
    payload = ["16.13.1", "10.10.3216176", "lolpatch_7.20"]
    return DataDragonVersionsRegistry(
        versions=tuple(payload),
        document=SourceDocument(
            document_type="versions",
            source_url="https://ddragon.example/api/versions.json",
            content=b'["16.13.1","10.10.3216176","lolpatch_7.20"]',
            payload=payload,
            fetched_at=datetime(2026, 7, 13, tzinfo=UTC),
        ),
    )


class MemoryStore:
    def __init__(self, due: bool = True) -> None:
        self.due = due
        self.failed: list[str] = []

    def claim_due(self) -> ClaimedPatchRegistrySchedule | None:
        if not self.due:
            return None
        self.due = False
        return ClaimedPatchRegistrySchedule(source="data_dragon", interval_seconds=21600)

    def complete(
        self,
        schedule: ClaimedPatchRegistrySchedule,
        value: DataDragonVersionsRegistry,
    ) -> PatchRegistrySyncResult:
        assert schedule.source == "data_dragon"
        assert value.versions == registry().versions
        return PatchRegistrySyncResult(
            sync_id=1,
            version_count=3,
            semantic_version_count=2,
            legacy_version_count=1,
            registry_sha256=value.document.checksum,
        )

    def fail(self, _: ClaimedPatchRegistrySchedule, error_code: str) -> None:
        self.failed.append(error_code)


class Source:
    def fetch_versions_registry(self) -> DataDragonVersionsRegistry:
        return registry()


def test_patch_registry_sync_preserves_semantic_and_legacy_versions() -> None:
    outcome = run_patch_registry_sync(MemoryStore(), Source())

    assert outcome.state == "completed"
    assert outcome.result is not None
    assert outcome.result.version_count == 3
    assert outcome.result.semantic_version_count == 2
    assert outcome.result.legacy_version_count == 1


def test_patch_registry_sync_is_idle_when_schedule_is_not_due() -> None:
    outcome = run_patch_registry_sync(MemoryStore(due=False), Source())

    assert outcome.state == "idle"
    assert outcome.result is None


def test_patch_registry_sync_releases_failed_schedule() -> None:
    class FailingSource:
        def fetch_versions_registry(self) -> DataDragonVersionsRegistry:
            raise RuntimeError("unavailable")

    store = MemoryStore()
    outcome = run_patch_registry_sync(store, FailingSource())

    assert outcome.state == "failed"
    assert store.failed == ["PATCH_REGISTRY_RUNTIME_ERROR"]
