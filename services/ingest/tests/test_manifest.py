from dataclasses import replace

from lol_ingest.manifest import create_manifest, write_manifest
from lol_ingest.quality import QualityPolicy
from tests.factories import make_snapshot


def test_manifest_checksum_is_independent_from_document_order(tmp_path: object) -> None:
    snapshot = make_snapshot()
    reordered = replace(snapshot, documents=tuple(reversed(snapshot.documents)))

    policy = QualityPolicy(minimum_champion_count=1, minimum_item_count=1)
    manifest = create_manifest(snapshot, policy)
    reordered_manifest = create_manifest(reordered, policy)

    assert manifest.manifest_sha256 == reordered_manifest.manifest_sha256
    assert manifest.counts == {"champions": 2, "items": 2, "versions": 2}


def test_manifest_write_is_idempotent(tmp_path: object) -> None:
    from pathlib import Path

    output = Path(str(tmp_path))
    manifest = create_manifest(
        make_snapshot(),
        QualityPolicy(minimum_champion_count=1, minimum_item_count=1),
    )

    first = write_manifest(manifest, output)
    second = write_manifest(manifest, output)

    assert first == second
    assert first.read_text(encoding="utf-8").endswith("\n")
