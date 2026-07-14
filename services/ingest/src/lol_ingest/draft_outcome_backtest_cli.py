from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from typing import Any, cast

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_dataset import DraftDatasetSpec, QualityStatus
from lol_ingest.draft_outcome_backtest import DraftOutcomeBacktestService, DraftOutcomeBacktestSpec


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Backtest the complete-draft outcome model")
    parser.add_argument("--date-from", required=True)
    parser.add_argument("--train-end", required=True)
    parser.add_argument("--date-to", required=True)
    parser.add_argument("--patch", required=True, action="append", dest="patches")
    parser.add_argument("--queue-id", required=True, action="append", type=int, dest="queue_ids")
    parser.add_argument("--platform", action="append", default=[])
    parser.add_argument("--quality", action="append", choices=("passed", "warning"))
    parser.add_argument("--minimum-train-matches", type=int, default=200)
    parser.add_argument("--minimum-test-matches", type=int, default=100)
    parser.add_argument("--calibration-bins", type=int, default=10)
    parser.add_argument("--regularization-c", type=float, default=1.0)
    arguments = parser.parse_args(argv)
    try:
        settings = IngestSettings()
        dataset = DraftDatasetSpec(
            date_from=_parse(arguments.date_from),
            date_to=_parse(arguments.date_to),
            patches=tuple(arguments.patches),
            queue_ids=tuple(arguments.queue_ids),
            platforms=tuple(arguments.platform),
            quality_statuses=cast(
                "tuple[QualityStatus, ...]", tuple(arguments.quality or ["passed"])
            ),
        )
        spec = DraftOutcomeBacktestSpec(
            dataset=dataset,
            train_end=_parse(arguments.train_end),
            minimum_train_matches=arguments.minimum_train_matches,
            minimum_test_matches=arguments.minimum_test_matches,
            calibration_bins=arguments.calibration_bins,
            regularization_c=arguments.regularization_c,
        )
        result = DraftOutcomeBacktestService(
            settings.database_url, settings.dataset_output_directory
        ).run(spec)
    except (ValidationError, ValueError) as error:
        _emit("draft_outcome_backtest_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("draft_outcome_backtest_failed", level="error", error_type=type(error).__name__)
        return 1
    _emit(
        "draft_outcome_backtest_completed",
        level="info",
        export_status=result.status,
        evaluation_status=result.backtest.status,
        artifact_sha256=result.artifact_sha256,
        output_directory=str(result.output_directory.resolve()),
        reason=result.backtest.reason,
    )
    return 0


def _parse(value: str) -> datetime:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Outcome backtest dates must be valid ISO-8601 datetimes") from error


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
