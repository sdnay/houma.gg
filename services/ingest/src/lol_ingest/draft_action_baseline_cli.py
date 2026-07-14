from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from typing import Any

from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.draft_action_baseline import (
    DRAFT_ACTION_ALGORITHM_VERSION,
    DraftActionBaselineService,
    DraftActionBaselineSpec,
)


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build next-action baselines from completed manual draft sessions"
    )
    parser.add_argument("--organization-id", required=True, action="append", type=int)
    parser.add_argument("--date-from", required=True)
    parser.add_argument("--date-to", required=True)
    parser.add_argument("--patch", required=True, action="append", dest="patches")
    arguments = parser.parse_args(argv)
    try:
        settings = IngestSettings()
        spec = DraftActionBaselineSpec(
            organization_ids=tuple(arguments.organization_id),
            date_from=_parse_datetime(arguments.date_from),
            date_to=_parse_datetime(arguments.date_to),
            patches=tuple(arguments.patches),
        )
        results = DraftActionBaselineService(settings.database_url).build(spec)
    except (ValidationError, ValueError) as error:
        _emit("draft_action_baseline_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("draft_action_baseline_failed", level="error", error_type=type(error).__name__)
        return 1

    _emit(
        "draft_action_baseline_completed",
        level="info",
        algorithm_version=DRAFT_ACTION_ALGORITHM_VERSION,
        runs=[
            {
                "organizationId": result.organization_id,
                "status": result.status,
                "runId": result.run_id,
                "sourceSessionCount": result.source_session_count,
                "sourceActionCount": result.source_action_count,
                "contextCount": result.context_count,
                "candidateCount": result.candidate_count,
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
