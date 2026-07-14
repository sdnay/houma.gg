from __future__ import annotations

import argparse
import json
import sys
import time

from lol_ingest.config import IngestSettings
from lol_ingest.platform_automation import PlatformAutomationCycle, PlatformAutomationService


def main() -> None:
    raise SystemExit(run())


def run(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the server-side data automation worker")
    parser.add_argument("--watch", action="store_true", help="Keep processing platform work")
    parser.add_argument("--interval-seconds", type=int)
    args = parser.parse_args(arguments)
    try:
        settings = IngestSettings()
        interval_seconds = args.interval_seconds or settings.platform_automation_interval_seconds
        if interval_seconds < 5 or interval_seconds > 3600:
            raise ValueError("interval-seconds must be between 5 and 3600")
        service = PlatformAutomationService(settings)
        while True:
            cycle = service.run_cycle()
            _emit_cycle(cycle)
            if not args.watch:
                return 1 if cycle.failed else 0
            time.sleep(interval_seconds)
    except KeyboardInterrupt:
        _emit("platform_automation_stopped", "info")
        return 0
    except Exception as error:
        _emit("platform_automation_crashed", "error", error_type=type(error).__name__)
        return 1


def _emit_cycle(cycle: PlatformAutomationCycle) -> None:
    _emit(
        "platform_automation_cycle",
        "error" if cycle.failed else "info",
        started_at=cycle.started_at.isoformat(),
        finished_at=cycle.finished_at.isoformat(),
        components=[
            {
                "name": component.name,
                "state": component.state,
                "processed": component.processed,
                "error_code": component.error_code,
                **component.details,
            }
            for component in cycle.components
        ],
    )


def _emit(event: str, level: str, **fields: object) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(json.dumps({"event": event, "level": level, **fields}, sort_keys=True) + "\n")
