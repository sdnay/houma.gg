from __future__ import annotations

import json
import sys

from lol_ingest.config import IngestSettings
from lol_ingest.data_dragon import DataDragonClient
from lol_ingest.freshness import FreshnessRepository, PersistedFreshness
from lol_ingest.pipeline import DataDragonPipeline
from lol_ingest.repository import RiotStaticRepository
from lol_ingest.scheduler import IngestionSchedulerRepository, run_once


class DataDragonFreshnessChecker:
    def __init__(self, settings: IngestSettings) -> None:
        self._settings = settings

    def check(self, locale: str) -> PersistedFreshness:
        with DataDragonClient(
            base_url=str(self._settings.data_dragon_base_url),
            timeout_seconds=self._settings.data_dragon_http_timeout_seconds,
        ) as client:
            registry = client.fetch_versions_registry()
            repository = FreshnessRepository(self._settings.database_url)
            freshness = repository.check_and_record(registry=registry, locale=locale)
            if freshness.report.status in {"missing", "stale"}:
                DataDragonPipeline(
                    client=client,
                    manifest_directory=self._settings.data_manifest_directory,
                    repository=RiotStaticRepository(self._settings.database_url),
                ).run(version=freshness.report.official_version, locale=locale)
                return repository.check_and_record(registry=registry, locale=locale)
        return freshness


def main() -> None:
    raise SystemExit(run())


def run() -> int:
    try:
        settings = IngestSettings()
        outcome = run_once(
            IngestionSchedulerRepository(settings.database_url),
            DataDragonFreshnessChecker(settings),
        )
    except Exception as error:
        _emit("ingestion_scheduler_crashed", "error", error_type=type(error).__name__)
        return 1
    if outcome.state == "idle":
        _emit("ingestion_scheduler_idle", "info")
        return 0
    if outcome.state == "failed":
        _emit(
            "ingestion_schedule_failed",
            "error",
            schedule_id=outcome.schedule_id,
            error_code=outcome.error_code,
        )
        return 1
    report = outcome.freshness.report if outcome.freshness is not None else None
    _emit(
        "ingestion_schedule_completed",
        "info" if report is not None and report.status == "current" else "warning",
        schedule_id=outcome.schedule_id,
        freshness_check_id=outcome.freshness.id if outcome.freshness else None,
        status=report.status if report else None,
    )
    return 0


def _emit(event: str, level: str, **fields: object) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(json.dumps({"event": event, "level": level, **fields}, sort_keys=True) + "\n")
