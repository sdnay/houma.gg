from __future__ import annotations

import argparse
import json
import sys
from typing import Any

import httpx
from pydantic import ValidationError

from lol_ingest.config import IngestSettings
from lol_ingest.riot_api import (
    PLATFORM_ROUTES,
    RiotApiClient,
    RiotApiError,
    RiotApiValidationError,
)


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify a server-side Riot API key without printing it"
    )
    parser.add_argument(
        "--platform",
        default="euw1",
        choices=sorted(PLATFORM_ROUTES),
        help="Riot platform route used for the verification request",
    )
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        with RiotApiClient(
            api_key=settings.riot_api_key_value,
            timeout_seconds=settings.riot_api_http_timeout_seconds,
            max_attempts=1,
        ) as client:
            platform_id = client.verify_api_key(platform_route=arguments.platform)
    except RiotApiError as error:
        _emit(
            "riot_api_key_rejected",
            level="error",
            code=error.code,
            status_code=error.status_code,
        )
        return 2 if error.status_code in (401, 403) else 1
    except (RiotApiValidationError, ValidationError, ValueError) as error:
        _emit("riot_api_key_rejected", level="error", error=str(error))
        return 2
    except httpx.TransportError as error:
        _emit("riot_api_key_check_failed", level="error", error_type=type(error).__name__)
        return 1
    except Exception as error:
        _emit("riot_api_key_check_failed", level="error", error_type=type(error).__name__)
        return 1

    _emit(
        "riot_api_key_verified",
        level="info",
        platform_route=arguments.platform,
        platform_id=platform_id,
    )
    return 0


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(
        json.dumps({"event": event, "level": level, **fields}, ensure_ascii=True, sort_keys=True)
        + "\n"
    )
