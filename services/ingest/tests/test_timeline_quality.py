from dataclasses import replace

from lol_ingest.riot_match_models import TimelineDocument
from lol_ingest.timeline_normalizer import normalize_timeline
from lol_ingest.timeline_quality import evaluate_timeline_quality
from tests.factories import make_match_snapshot, timeline_payload


def test_timeline_quality_reports_source_coverage_without_blocking() -> None:
    snapshot = make_match_snapshot()

    report = evaluate_timeline_quality(snapshot, normalize_timeline(snapshot))

    assert report.status == "warning"
    assert report.counts == {
        "draftBans": 2,
        "frames": 2,
        "participantFrames": 2,
        "events": 3,
    }
    checks = {check.name: check for check in report.checks}
    assert checks["timeline_present"].status == "passed"
    assert checks["participant_frame_coverage"].status == "warning"
    assert checks["timeline_duration_coverage"].status == "warning"
    assert checks["event_timestamp_bounds"].status == "passed"


def test_timeline_quality_can_pass_a_complete_source_contract() -> None:
    snapshot = make_match_snapshot()
    source = timeline_payload()
    participant_template = source["info"]["frames"][0]["participantFrames"]["1"]
    for frame in source["info"]["frames"]:
        frame["participantFrames"] = {
            str(participant_id): {
                **participant_template,
                "participantId": participant_id,
            }
            for participant_id in range(1, 11)
        }
    source["info"]["frames"][-1]["timestamp"] = 1_800_000
    complete = replace(
        snapshot,
        timeline=TimelineDocument.model_validate(source),
    )

    report = evaluate_timeline_quality(complete, normalize_timeline(complete))

    assert report.status == "passed"
    assert all(check.status == "passed" for check in report.checks)
