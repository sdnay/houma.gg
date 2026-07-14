from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from typing import Any, cast

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_dataset import DraftDatasetSpec, QualityStatus
from lol_ingest.statistical_baseline import ALGORITHM_VERSION, StatisticalBaselineService


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build a reproducible champion statistical baseline"
    )
    parser.add_argument("--date-from", required=True, help="Inclusive ISO-8601 datetime")
    parser.add_argument("--date-to", required=True, help="Exclusive ISO-8601 datetime")
    parser.add_argument("--patch", required=True, action="append", dest="patches")
    parser.add_argument("--queue-id", required=True, action="append", type=int, dest="queue_ids")
    parser.add_argument("--platform", action="append", default=[])
    parser.add_argument(
        "--quality",
        action="append",
        choices=("passed", "warning"),
        help="Accepted normalization quality; defaults to passed only",
    )
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        spec = DraftDatasetSpec(
            date_from=_parse_datetime(arguments.date_from),
            date_to=_parse_datetime(arguments.date_to),
            patches=tuple(arguments.patches),
            queue_ids=tuple(arguments.queue_ids),
            platforms=tuple(arguments.platform),
            quality_statuses=cast(
                "tuple[QualityStatus, ...]", tuple(arguments.quality or ["passed"])
            ),
        )
        result = StatisticalBaselineService(settings.database_url).build(spec)
    except (ValidationError, ValueError) as error:
        _emit("statistical_baseline_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("statistical_baseline_failed", level="error", error_type=type(error).__name__)
        return 1

    _emit(
        "statistical_baseline_completed",
        level="info",
        algorithm_version=ALGORITHM_VERSION,
        status=result.status,
        run_id=result.run_id,
        source_match_count=result.source_match_count,
        patch_metric_count=result.patch_metric_count,
        role_metric_count=result.role_metric_count,
        synergy_metric_count=result.synergy_metric_count,
        counter_metric_count=result.counter_metric_count,
        source_content_sha256=result.source_content_sha256,
    )
    return 0


def _parse_datetime(value: str) -> datetime:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Baseline dates must be valid ISO-8601 datetimes") from error


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
