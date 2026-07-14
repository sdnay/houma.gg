from __future__ import annotations

from lol_ingest.platform_automation import AutomationStepResult, run_platform_cycle


def test_platform_cycle_isolates_component_failures() -> None:
    def failed() -> AutomationStepResult:
        raise RuntimeError("offline")

    cycle = run_platform_cycle(
        (
            ("club_rosters", failed),
            ("meta_analytics", lambda: AutomationStepResult("completed", 2)),
        )
    )

    assert cycle.failed
    assert cycle.components[0].error_code == "AUTOMATION_CLUB_ROSTERS_RUNTIME_ERROR"
    assert cycle.components[1].state == "completed"
    assert cycle.components[1].processed == 2


def test_unconfigured_optional_provider_does_not_fail_cycle() -> None:
    cycle = run_platform_cycle(
        (("club_discovery", lambda: AutomationStepResult("unconfigured")),)
    )

    assert not cycle.failed
    assert cycle.components[0].state == "unconfigured"
