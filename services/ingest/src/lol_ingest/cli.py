from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.data_dragon import DataDragonClient, DataDragonValidationError
from lol_ingest.pipeline import DataDragonPipeline
from lol_ingest.repository import RiotStaticRepository


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Synchronize an explicit Riot Data Dragon version")
    parser.add_argument("--version", required=True, help="Exact Data Dragon version, e.g. 16.13.1")
    parser.add_argument("--locale", default="en_US", help="Data Dragon locale, e.g. en_US")
    parser.add_argument(
        "--manifest-only",
        action="store_true",
        help="Fetch and validate sources without writing PostgreSQL",
    )
    parser.add_argument(
        "--manifest-directory",
        type=Path,
        help="Override the configured manifest output directory",
    )
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        repository = (
            None
            if arguments.manifest_only
            else RiotStaticRepository(settings.database_url)
        )
        manifest_directory = arguments.manifest_directory or settings.data_manifest_directory
        with DataDragonClient(
            base_url=str(settings.data_dragon_base_url),
            timeout_seconds=settings.data_dragon_http_timeout_seconds,
        ) as client:
            result = DataDragonPipeline(
                client=client,
                manifest_directory=manifest_directory,
                repository=repository,
            ).run(version=arguments.version, locale=arguments.locale)
    except (DataDragonValidationError, ValidationError, ValueError) as error:
        _emit("data_dragon_sync_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit(
            "data_dragon_sync_failed",
            level="error",
            error_type=type(error).__name__,
            error=str(error),
        )
        return 1

    ingestion = result.ingestion
    _emit(
        "data_dragon_sync_completed",
        level="info",
        version=result.manifest.source_version,
        locale=result.manifest.locale,
        manifest_sha256=result.manifest.manifest_sha256,
        manifest_path=str(result.manifest_path.resolve()),
        status=ingestion.status if ingestion is not None else "manifest_only",
        quality_status=result.manifest.quality.status,
        quality_warnings=[
            check.name for check in result.manifest.quality.checks if check.status == "warning"
        ],
        run_id=ingestion.run_id if ingestion is not None else None,
        champion_count=result.manifest.counts["champions"],
        item_count=result.manifest.counts["items"],
    )
    return 0


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
