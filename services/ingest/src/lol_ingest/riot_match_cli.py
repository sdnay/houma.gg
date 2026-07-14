from __future__ import annotations

import argparse
import json
import sys
from typing import Any

import httpx
from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.riot_api import RiotApiClient, RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute
from lol_ingest.riot_match_pipeline import RiotMatchPipeline
from lol_ingest.riot_match_repository import RiotMatchRepository


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Ingest one explicit Riot Match-V5 match and timeline"
    )
    parser.add_argument(
        "--region",
        required=True,
        choices=("americas", "asia", "europe", "sea"),
        help="Riot regional route used by Match-V5",
    )
    parser.add_argument(
        "--match-id",
        required=True,
        help="Exact Riot Match-V5 id, e.g. EUW1_7123456789",
    )
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        regional_route: RegionalRoute = arguments.region
        with RiotApiClient(
            api_key=settings.riot_api_key_value,
            timeout_seconds=settings.riot_api_http_timeout_seconds,
        ) as client:
            result = RiotMatchPipeline(
                source=client,
                store=RiotMatchRepository(settings.database_url),
            ).run(
                regional_route=regional_route,
                match_id=arguments.match_id,
            )
    except RiotApiError as error:
        _emit(
            "riot_match_sync_rejected",
            level="error",
            code=error.code,
            status_code=error.status_code,
        )
        return 2 if error.status_code in (401, 403, 404) else 1
    except (RiotApiValidationError, ValidationError, ValueError) as error:
        _emit("riot_match_sync_rejected", level="error", error=str(error))
        return 2
    except httpx.TransportError as error:
        _emit(
            "riot_match_sync_failed",
            level="error",
            error_type=type(error).__name__,
        )
        return 1
    except Exception as error:
        _emit(
            "riot_match_sync_failed",
            level="error",
            error_type=type(error).__name__,
        )
        return 1

    _emit(
        "riot_match_sync_completed",
        level="info",
        job_id=result.job_id,
        match_id=result.match_id,
        regional_route=regional_route,
        status=result.status,
        participant_count=result.participant_count,
        team_count=result.team_count,
        quality_status=result.quality_status,
    )
    return 0


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
