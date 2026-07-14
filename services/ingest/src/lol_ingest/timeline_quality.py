from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from lol_ingest.riot_match_models import RiotMatchSnapshot
from lol_ingest.timeline_normalizer import NormalizedTimeline

TimelineQualityStatus = Literal["passed", "warning"]
ObservedValue = int | float | bool


@dataclass(frozen=True, slots=True)
class TimelineQualityCheck:
    name: str
    status: TimelineQualityStatus
    observed: dict[str, ObservedValue]
    expectation: str
    details: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class TimelineQualityReport:
    status: TimelineQualityStatus
    counts: dict[str, int]
    checks: tuple[TimelineQualityCheck, ...]


def evaluate_timeline_quality(
    snapshot: RiotMatchSnapshot,
    timeline: NormalizedTimeline,
) -> TimelineQualityReport:
    frame_count = len(timeline.frames)
    participant_frame_count = sum(len(frame.participants) for frame in timeline.frames)
    event_count = sum(len(frame.events) for frame in timeline.frames)
    expected_participant_frames = frame_count * len(snapshot.match.info.participants)
    participant_coverage = (
        participant_frame_count / expected_participant_frames
        if expected_participant_frames > 0
        else 0.0
    )
    duration_ms = snapshot.match.info.game_duration * 1000
    last_timestamp_ms = timeline.frames[-1].timestamp_ms if timeline.frames else 0
    duration_coverage = last_timestamp_ms / duration_ms if duration_ms > 0 else 0.0
    maximum_event_timestamp = max(
        (
            event.timestamp_ms
            for frame in timeline.frames
            for event in frame.events
        ),
        default=0,
    )
    event_upper_bound = duration_ms + snapshot.timeline.info.frame_interval

    checks = (
        _check(
            name="timeline_present",
            passed=frame_count > 0,
            observed={"frameCount": frame_count},
            expectation="at least one timeline frame is present",
            warning="The source timeline has no frames.",
        ),
        _check(
            name="participant_frame_coverage",
            passed=participant_coverage >= 0.95,
            observed={
                "participantFrameCount": participant_frame_count,
                "expectedParticipantFrameCount": expected_participant_frames,
                "ratio": round(participant_coverage, 6),
            },
            expectation="participant frame coverage is at least 95%",
            warning="Participant frame coverage is below 95%.",
        ),
        _check(
            name="timeline_duration_coverage",
            passed=duration_ms == 0 or duration_coverage >= 0.9,
            observed={
                "lastTimestampMs": last_timestamp_ms,
                "gameDurationMs": duration_ms,
                "ratio": round(duration_coverage, 6),
            },
            expectation="the final frame covers at least 90% of game duration",
            warning="The timeline ends well before the reported game duration.",
        ),
        _check(
            name="event_timestamp_bounds",
            passed=maximum_event_timestamp <= event_upper_bound,
            observed={
                "maximumEventTimestampMs": maximum_event_timestamp,
                "upperBoundMs": event_upper_bound,
            },
            expectation="event timestamps do not exceed duration plus one frame interval",
            warning="At least one event occurs after the expected timeline boundary.",
        ),
    )
    status: TimelineQualityStatus = (
        "warning" if any(check.status == "warning" for check in checks) else "passed"
    )
    return TimelineQualityReport(
        status=status,
        counts={
            "draftBans": len(timeline.draft_bans),
            "frames": frame_count,
            "participantFrames": participant_frame_count,
            "events": event_count,
        },
        checks=checks,
    )


def _check(
    *,
    name: str,
    passed: bool,
    observed: dict[str, ObservedValue],
    expectation: str,
    warning: str,
) -> TimelineQualityCheck:
    return TimelineQualityCheck(
        name=name,
        status="passed" if passed else "warning",
        observed=observed,
        expectation=expectation,
        details=() if passed else (warning,),
    )
