from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from typing import Any, cast

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_dataset import DraftDatasetSpec, QualityStatus
from lol_ingest.player_baseline import PLAYER_ALGORITHM_VERSION, PlayerBaselineService


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build private player comfort and team style baselines"
    )
    parser.add_argument("--organization-id", required=True, action="append", type=int)
    parser.add_argument("--date-from", required=True)
    parser.add_argument("--date-to", required=True)
    parser.add_argument("--patch", required=True, action="append", dest="patches")
    parser.add_argument("--queue-id", required=True, action="append", type=int, dest="queue_ids")
    parser.add_argument("--platform", action="append", default=[])
    parser.add_argument("--quality", action="append", choices=("passed", "warning"))
    arguments = parser.parse_args(argv)

    try:
        if any(value <= 0 for value in arguments.organization_id):
            raise ValueError("Organization ids must be positive")
        organization_ids = tuple(sorted(set(arguments.organization_id)))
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
        results = PlayerBaselineService(settings.database_url).build(spec, organization_ids)
    except (ValidationError, ValueError) as error:
        _emit("player_baseline_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("player_baseline_failed", level="error", error_type=type(error).__name__)
        return 1

    _emit(
        "player_baseline_completed",
        level="info",
        algorithm_version=PLAYER_ALGORITHM_VERSION,
        runs=[
            {
                "organizationId": result.organization_id,
                "status": result.status,
                "runId": result.run_id,
                "sourceObservationCount": result.source_observation_count,
                "playerMetricCount": result.player_metric_count,
                "teamMetricCount": result.team_metric_count,
            }
            for result in results
        ],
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
