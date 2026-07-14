from __future__ import annotations

import argparse
import json
import sys

from lol_ingest.config import IngestSettings
from lol_ingest.data_dragon import DataDragonClient
from lol_ingest.freshness import FreshnessRepository


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check Data Dragon registry freshness")
    parser.add_argument("--locale", default="en_US", help="Ingested locale to evaluate")
    arguments = parser.parse_args(argv)

    try:
        settings = IngestSettings()
        with DataDragonClient(
            base_url=str(settings.data_dragon_base_url),
            timeout_seconds=settings.data_dragon_http_timeout_seconds,
        ) as client:
            registry = client.fetch_versions_registry()
        result = FreshnessRepository(settings.database_url).check_and_record(
            registry=registry,
            locale=arguments.locale,
        )
    except Exception as error:
        sys.stderr.write(
            json.dumps(
                {
                    "event": "data_dragon_freshness_failed",
                    "level": "error",
                    "error_type": type(error).__name__,
                    "error": str(error),
                },
                ensure_ascii=True,
                sort_keys=True,
            )
            + "\n"
        )
        return 1

    report = result.report
    sys.stdout.write(
        json.dumps(
            {
                "event": "data_dragon_freshness_checked",
                "level": "info" if report.status == "current" else "warning",
                "check_id": result.id,
                "locale": report.locale,
                "official_version": report.official_version,
                "ingested_version": report.ingested_version,
                "status": report.status,
                "lag_versions": report.lag_versions,
                "registry_sha256": report.registry_sha256,
                "checked_at": report.checked_at.isoformat(),
            },
            ensure_ascii=True,
            sort_keys=True,
        )
        + "\n"
    )
    return 0 if report.status == "current" else 3
