from __future__ import annotations

import argparse
import json
import sys

from lol_ingest.config import IngestSettings
from lol_ingest.esports_catalog import EsportsCatalogRepository
from lol_ingest.esports_provider import EsportsProviderError, PandaScoreClient


def main() -> None:
    raise SystemExit(run())


def run(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Synchronize a professional League of Legends team and current roster"
    )
    parser.add_argument("--team", required=True, help="PandaScore team id or slug")
    args = parser.parse_args(arguments)
    try:
        settings = IngestSettings()
        with PandaScoreClient(
            api_token=settings.pandascore_api_token_value,
            base_url=str(settings.pandascore_api_base_url),
            timeout_seconds=settings.esports_api_http_timeout_seconds,
        ) as client:
            team = client.fetch_team(args.team)
        result = EsportsCatalogRepository(settings.database_url).sync_team(team)
    except EsportsProviderError as error:
        _emit("esports_catalog_sync_failed", "error", error_code=error.code)
        return 1
    except (ValueError, RuntimeError) as error:
        _emit(
            "esports_catalog_sync_failed",
            "error",
            error_code="ESPORTS_SYNC_CONFIGURATION_INVALID",
            error_type=type(error).__name__,
        )
        return 1
    _emit(
        "esports_catalog_sync_completed",
        "info",
        status=result.status,
        sync_run_id=result.sync_run_id,
        team_id=result.team_id,
        player_count=result.player_count,
        projected_organization_count=result.projected_organization_count,
        source_content_sha256=result.source_content_sha256,
    )
    return 0


def _emit(event: str, level: str, **fields: object) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(json.dumps({"event": event, "level": level, **fields}, sort_keys=True) + "\n")
