from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from typing import Any

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_action_backtest import (
    DraftActionBacktestService,
    DraftActionBacktestSpec,
)
from lol_ingest.draft_action_baseline import DraftActionBaselineSpec


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Backtest the manual draft next-action baseline")
    parser.add_argument("--organization-id", required=True, action="append", type=int)
    parser.add_argument("--date-from", required=True)
    parser.add_argument("--train-end", required=True)
    parser.add_argument("--date-to", required=True)
    parser.add_argument("--patch", required=True, action="append", dest="patches")
    parser.add_argument("--minimum-train-actions", type=int, default=100)
    parser.add_argument("--minimum-test-actions", type=int, default=100)
    parser.add_argument("--calibration-bins", type=int, default=10)
    arguments = parser.parse_args(argv)
    try:
        settings = IngestSettings()
        source = DraftActionBaselineSpec(
            organization_ids=tuple(arguments.organization_id),
            date_from=_parse_datetime(arguments.date_from),
            date_to=_parse_datetime(arguments.date_to),
            patches=tuple(arguments.patches),
        )
        spec = DraftActionBacktestSpec(
            source=source,
            train_end=_parse_datetime(arguments.train_end),
            minimum_train_actions=arguments.minimum_train_actions,
            minimum_test_actions=arguments.minimum_test_actions,
            calibration_bins=arguments.calibration_bins,
        )
        result = DraftActionBacktestService(
            settings.database_url, settings.dataset_output_directory
        ).run(spec)
    except (ValidationError, ValueError) as error:
        _emit("draft_action_backtest_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("draft_action_backtest_failed", level="error", error_type=type(error).__name__)
        return 1

    _emit(
        "draft_action_backtest_completed",
        level="info",
        export_status=result.status,
        evaluation_status=result.backtest.status,
        artifact_sha256=result.artifact_sha256,
        output_directory=str(result.output_directory.resolve()),
        reason=result.backtest.reason,
    )
    return 0


def _parse_datetime(value: str) -> datetime:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Backtest dates must be valid ISO-8601 datetimes") from error


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
