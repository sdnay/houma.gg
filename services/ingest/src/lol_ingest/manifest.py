from __future__ import annotations

import json
import os
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile

from pydantic import BaseModel, ConfigDict, Field

from lol_ingest.models import DataDragonSnapshot, DocumentType
from lol_ingest.quality import QualityPolicy, QualityReport, analyze_snapshot

MANIFEST_SCHEMA_VERSION = 2


class ManifestDocument(BaseModel):
    model_config = ConfigDict(frozen=True)

    document_type: DocumentType
    source_url: str
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    byte_size: int = Field(gt=0)


class IngestionManifest(BaseModel):
    model_config = ConfigDict(frozen=True)

    schema_version: int = MANIFEST_SCHEMA_VERSION
    source: str = "data_dragon"
    source_version: str
    locale: str
    documents: tuple[ManifestDocument, ...]
    counts: dict[str, int]
    quality: QualityReport
    manifest_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


def create_manifest(
    snapshot: DataDragonSnapshot,
    quality_policy: QualityPolicy | None = None,
) -> IngestionManifest:
    quality = analyze_snapshot(snapshot, quality_policy)
    documents = tuple(
        ManifestDocument(
            document_type=document.document_type,
            source_url=document.source_url,
            sha256=document.checksum,
            byte_size=document.byte_size,
        )
        for document in sorted(snapshot.documents, key=lambda item: item.document_type)
    )
    counts = {
        "champions": len(snapshot.champions),
        "items": len(snapshot.items),
        "versions": len(snapshot.versions),
    }
    content = {
        "schema_version": MANIFEST_SCHEMA_VERSION,
        "source": "data_dragon",
        "source_version": snapshot.version,
        "locale": snapshot.locale,
        "documents": [document.model_dump(mode="json") for document in documents],
        "counts": counts,
        "quality": quality.model_dump(mode="json"),
    }
    checksum = sha256(_canonical_json(content).encode("utf-8")).hexdigest()
    return IngestionManifest(
        source_version=snapshot.version,
        locale=snapshot.locale,
        documents=documents,
        counts=counts,
        quality=quality,
        manifest_sha256=checksum,
    )


def write_manifest(manifest: IngestionManifest, root_directory: Path) -> Path:
    target_directory = root_directory / "data-dragon" / manifest.source_version / manifest.locale
    target_directory.mkdir(parents=True, exist_ok=True)
    target = target_directory / f"{manifest.manifest_sha256}.json"
    encoded = (
        json.dumps(manifest.model_dump(mode="json"), ensure_ascii=True, indent=2, sort_keys=True)
        + "\n"
    ).encode("utf-8")

    if target.exists():
        if target.read_bytes() != encoded:
            raise RuntimeError(f"Manifest checksum collision at {target}")
        return target

    temporary_name: str | None = None
    try:
        with NamedTemporaryFile(dir=target_directory, delete=False) as temporary:
            temporary.write(encoded)
            temporary.flush()
            os.fsync(temporary.fileno())
            temporary_name = temporary.name
        os.replace(temporary_name, target)
    finally:
        if temporary_name is not None:
            Path(temporary_name).unlink(missing_ok=True)

    return target


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
