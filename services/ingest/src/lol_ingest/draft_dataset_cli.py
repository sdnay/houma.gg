from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, cast

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_dataset import (
    DraftDatasetExporter,
    DraftDatasetRepository,
    DraftDatasetSpec,
    QualityStatus,
)


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Export a reproducible, identity-free draft composition dataset"
    )
    parser.add_argument("--date-from", required=True, help="Inclusive ISO-8601 datetime")
    parser.add_argument("--date-to", required=True, help="Exclusive ISO-8601 datetime")
    parser.add_argument(
        "--patch",
        required=True,
        action="append",
        dest="patches",
        help="Explicit major.minor patch; repeat for multiple patches",
    )
    parser.add_argument("--queue-id", action="append", type=int, default=[])
    parser.add_argument("--platform", action="append", default=[])
    parser.add_argument(
        "--quality",
        action="append",
        choices=("passed", "warning"),
        help="Accepted normalization quality; defaults to passed only",
    )
    parser.add_argument("--output-directory", type=Path)
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        spec = DraftDatasetSpec(
            date_from=_parse_datetime(arguments.date_from),
            date_to=_parse_datetime(arguments.date_to),
            patches=tuple(arguments.patches),
            queue_ids=tuple(arguments.queue_id),
            platforms=tuple(arguments.platform),
            quality_statuses=cast(
                "tuple[QualityStatus, ...]",
                tuple(arguments.quality or ["passed"]),
            ),
        )
        output_directory = (
            _resolve_path(arguments.output_directory)
            if arguments.output_directory is not None
            else settings.dataset_output_directory
        )
        result = DraftDatasetExporter(
            DraftDatasetRepository(settings.database_url),
            output_directory,
        ).export(spec)
    except (ValidationError, ValueError) as error:
        _emit("draft_dataset_export_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit(
            "draft_dataset_export_failed",
            level="error",
            error_type=type(error).__name__,
        )
        return 1

    _emit(
        "draft_dataset_export_completed",
        level="info",
        status=result.status,
        manifest_sha256=result.manifest_sha256,
        data_sha256=result.data_sha256,
        record_count=result.record_count,
        output_directory=str(result.output_directory.resolve()),
        pick_order_available=False,
    )
    return 0


def _parse_datetime(value: str) -> datetime:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Dataset dates must be valid ISO-8601 datetimes") from error


def _resolve_path(path: Path) -> Path:
    if path.is_absolute():
        return path
    initial_directory = os.getenv("INIT_CWD")
    return Path(initial_directory) / path if initial_directory else path


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
