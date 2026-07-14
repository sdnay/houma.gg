from __future__ import annotations

import argparse
import json
import os
import socket
import sys

from lol_ingest.automatic_analytics import AutomaticAnalyticsRefreshService
from lol_ingest.config import IngestSettings
from lol_ingest.organization_ingestion import (
    OrganizationIngestionRepository,
    run_organization_ingestion,
)
from lol_ingest.riot_api import RiotApiClient
from lol_ingest.riot_match_pipeline import RiotMatchPipeline
from lol_ingest.riot_match_repository import RiotMatchRepository


def main() -> None:
    raise SystemExit(run())


def run(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Process tenant-authorized Match-V5 requests")
    parser.add_argument("--max-jobs", type=int, default=25)
    parser.add_argument("--lease-seconds", type=int, default=300)
    parser.add_argument("--worker-id", default=f"match-{socket.gethostname()}-{os.getpid()}")
    args = parser.parse_args(arguments)
    try:
        settings = IngestSettings()
        repository = OrganizationIngestionRepository(
            settings.database_url,
            worker_id=args.worker_id,
            lease_seconds=args.lease_seconds,
        )
        with RiotApiClient(
            api_key=settings.riot_api_key_value,
            timeout_seconds=settings.riot_api_http_timeout_seconds,
        ) as source:
            summary = run_organization_ingestion(
                repository,
                RiotMatchPipeline(
                    source=source,
                    store=RiotMatchRepository(settings.database_url),
                ),
                max_jobs=args.max_jobs,
            )
        refreshes = AutomaticAnalyticsRefreshService.from_database(
            settings.database_url
        ).refresh_pending()
    except Exception as error:
        _emit("organization_ingestion_crashed", "error", error_type=type(error).__name__)
        return 1
    _emit(
        "organization_ingestion_completed",
        "warning" if summary.failed else "info",
        processed=summary.processed,
        completed=summary.completed,
        unchanged=summary.unchanged,
        failed=summary.failed,
        analytics_refreshes=len(refreshes),
        analytics_source_matches=sum(item.source_match_count for item in refreshes),
    )
    return 1 if summary.failed else 0


def _emit(event: str, level: str, **fields: object) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(json.dumps({"event": event, "level": level, **fields}, sort_keys=True) + "\n")
