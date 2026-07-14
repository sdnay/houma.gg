import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest

from lol_ingest.draft_dataset import (
    DraftDatasetExporter,
    DraftDatasetSpec,
)


def test_dataset_export_is_canonical_content_addressed_and_idempotent(tmp_path: Path) -> None:
    spec = DraftDatasetSpec(
        date_from=datetime(2026, 7, 1, 2, tzinfo=timezone(timedelta(hours=2))),
        date_to=datetime(2026, 8, 1, 2, tzinfo=timezone(timedelta(hours=2))),
        patches=("16.14", "16.13"),
        queue_ids=(450, 420),
        platforms=("NA1", "EUW1"),
        quality_statuses=("warning", "passed"),
    )

    class Source:
        def iter_records(self, received: DraftDatasetSpec) -> Iterator[dict[str, object]]:
            assert received.patches == ("16.13", "16.14")
            assert received.date_from == datetime(2026, 7, 1, tzinfo=UTC)
            yield _safe_record()

    exporter = DraftDatasetExporter(Source(), tmp_path)
    first = exporter.export(spec)
    second = exporter.export(spec)

    assert first.status == "created"
    assert second.status == "unchanged"
    assert second.manifest_sha256 == first.manifest_sha256
    assert first.record_count == 1
    manifest = json.loads((first.output_directory / "manifest.json").read_text(encoding="utf-8"))
    dataset = (first.output_directory / "dataset.jsonl").read_text(encoding="utf-8")
    assert manifest["manifestSha256"] == first.manifest_sha256
    assert manifest["data"]["sha256"] == first.data_sha256
    assert manifest["pickOrderAvailable"] is False
    assert '"pickOrderAvailable":false' in dataset
    assert "puuid" not in dataset.lower()
    assert not any(path.name.startswith(".draft-dataset-") for path in tmp_path.rglob("*"))


def test_dataset_export_rejects_sensitive_fields_and_cleans_temporary_files(
    tmp_path: Path,
) -> None:
    spec = DraftDatasetSpec(
        date_from=datetime(2026, 7, 1, tzinfo=UTC),
        date_to=datetime(2026, 8, 1, tzinfo=UTC),
        patches=("16.13",),
    )

    class UnsafeSource:
        def iter_records(self, _: DraftDatasetSpec) -> Iterator[dict[str, object]]:
            yield {**_safe_record(), "puuid": "private"}

    with pytest.raises(ValueError, match="forbidden field"):
        DraftDatasetExporter(UnsafeSource(), tmp_path).export(spec)

    assert not any(path.name.startswith(".draft-dataset-") for path in tmp_path.rglob("*"))


def test_dataset_spec_rejects_ambiguous_filters() -> None:
    with pytest.raises(ValueError, match="timezone"):
        DraftDatasetSpec(
            date_from=datetime(2026, 7, 1),
            date_to=datetime(2026, 8, 1),
            patches=("16.13",),
        )
    with pytest.raises(ValueError, match="unique"):
        DraftDatasetSpec(
            date_from=datetime(2026, 7, 1, tzinfo=UTC),
            date_to=datetime(2026, 8, 1, tzinfo=UTC),
            patches=("16.13", "16.13"),
        )


def _safe_record() -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "matchId": "EUW1_9999999999",
        "gamePatch": "16.13",
        "pickOrderAvailable": False,
        "normalizationQuality": "passed",
        "teams": [
            {
                "teamId": 100,
                "win": True,
                "bans": [{"pickTurn": 1, "championId": 1, "isSkipped": False}],
                "picks": [{"participantId": 1, "championId": 266}],
            }
        ],
        "provenance": {"matchSha256": "a" * 64, "timelineSha256": "b" * 64},
    }
