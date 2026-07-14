from dataclasses import dataclass
from pathlib import Path

from lol_ingest.data_dragon import DataDragonClient
from lol_ingest.manifest import IngestionManifest, create_manifest, write_manifest
from lol_ingest.quality import require_passing_quality
from lol_ingest.repository import IngestionResult, RiotStaticRepository


@dataclass(frozen=True, slots=True)
class PipelineResult:
    manifest: IngestionManifest
    manifest_path: Path
    ingestion: IngestionResult | None


class DataDragonPipeline:
    def __init__(
        self,
        *,
        client: DataDragonClient,
        manifest_directory: Path,
        repository: RiotStaticRepository | None,
    ) -> None:
        self._client = client
        self._manifest_directory = manifest_directory
        self._repository = repository

    def run(self, *, version: str, locale: str) -> PipelineResult:
        snapshot = self._client.fetch_snapshot(version=version, locale=locale)
        manifest = create_manifest(snapshot)
        manifest_path = write_manifest(manifest, self._manifest_directory)
        require_passing_quality(manifest.quality)
        ingestion = (
            self._repository.ingest(snapshot=snapshot, manifest=manifest)
            if self._repository is not None
            else None
        )
        return PipelineResult(
            manifest=manifest,
            manifest_path=manifest_path,
            ingestion=ingestion,
        )
