from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.riot_api import RiotApiClient
from lol_ingest.riot_match_batch_models import (
    MAX_BATCH_REQUESTS,
    load_batch_manifest,
)
from lol_ingest.riot_match_batch_pipeline import RiotMatchBatchPipeline
from lol_ingest.riot_match_batch_repository import RiotMatchBatchRepository
from lol_ingest.riot_match_repository import RiotMatchRepository


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Ingest a bounded, explicit Riot Match-V5 batch manifest"
    )
    parser.add_argument("--input", required=True, type=Path, help="Versioned batch JSON file")
    parser.add_argument(
        "--resume-run",
        type=int,
        help="Resume pending entries from an interrupted run after its worker lease expires",
    )
    parser.add_argument(
        "--max-matches",
        type=int,
        default=100,
        help="Explicit safety budget for this execution (default: 100, maximum: 1000)",
    )
    arguments = parser.parse_args(argv)

    try:
        if not 1 <= arguments.max_matches <= MAX_BATCH_REQUESTS:
            raise ValueError("--max-matches must be between 1 and 1000")
        input_path = _resolve_input_path(arguments.input)
        manifest = load_batch_manifest(input_path)
        if len(manifest.requests) > arguments.max_matches:
            raise ValueError("Batch request count exceeds the explicit --max-matches budget")
        settings = IngestSettings()
        database_url = settings.database_url
        with RiotApiClient(
            api_key=settings.riot_api_key_value,
            timeout_seconds=settings.riot_api_http_timeout_seconds,
        ) as client:
            pipeline = RiotMatchBatchPipeline(
                source=client,
                match_repository=RiotMatchRepository(database_url),
                batch_repository=RiotMatchBatchRepository(database_url),
            )
            result = (
                pipeline.resume(manifest, run_id=arguments.resume_run)
                if arguments.resume_run is not None
                else pipeline.run(manifest, source_name=input_path.name)
            )
    except (ValidationError, ValueError) as error:
        _emit("riot_match_batch_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit(
            "riot_match_batch_failed",
            level="error",
            error_type=type(error).__name__,
        )
        return 1

    for entry in result.entries:
        if entry.outcome in ("failed", "not_attempted"):
            _emit(
                "riot_match_batch_entry_failed",
                level="error",
                ordinal=entry.ordinal,
                regional_route=entry.regional_route,
                match_id=entry.match_id,
                outcome=entry.outcome,
                job_id=entry.ingestion_job_id,
                error_code=entry.error_code,
            )
    _emit(
        "riot_match_batch_completed",
        level="info",
        run_id=result.run_id,
        manifest_sha256=result.manifest_sha256,
        status=result.status,
        requested_count=result.counts.total,
        completed_count=result.counts.completed,
        unchanged_count=result.counts.unchanged,
        failed_count=result.counts.failed,
        not_attempted_count=result.counts.not_attempted,
    )
    return 0 if result.status == "completed" else 1


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )


def _resolve_input_path(path: Path) -> Path:
    if path.is_absolute() or path.exists():
        return path
    initial_directory = os.getenv("INIT_CWD")
    if initial_directory:
        return Path(initial_directory) / path
    return path
