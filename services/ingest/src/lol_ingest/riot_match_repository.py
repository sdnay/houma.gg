from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal

import psycopg
from psycopg import Connection, Cursor
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from lol_ingest.riot_match_models import (
    MatchInfo,
    RegionalRoute,
    RiotMatchSnapshot,
    RiotSourceDocument,
    validate_match_identity,
)
from lol_ingest.timeline_normalizer import NormalizedTimeline, normalize_timeline
from lol_ingest.timeline_quality import (
    TimelineQualityReport,
    evaluate_timeline_quality,
)

ERROR_CODE_PATTERN = re.compile(r"^[A-Z0-9_]{3,80}$")
ERROR_TYPE_PATTERN = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,79}$")
RiotMatchIngestionStatus = Literal["completed", "unchanged"]


@dataclass(frozen=True, slots=True)
class RiotMatchIngestionResult:
    job_id: int
    match_id: str
    status: RiotMatchIngestionStatus
    participant_count: int
    team_count: int
    quality_status: str


class RiotMatchRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def start_job(self, regional_route: RegionalRoute, match_id: str) -> int:
        validate_match_identity(regional_route, match_id)
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            return self._create_job_identity(
                connection,
                regional_route=regional_route,
                match_id=match_id,
            )

    def fail_job(self, job_id: int, *, error_code: str, error_type: str) -> None:
        if ERROR_CODE_PATTERN.fullmatch(error_code) is None:
            raise ValueError("Match ingestion error code is invalid")
        if ERROR_TYPE_PATTERN.fullmatch(error_type) is None:
            raise ValueError("Match ingestion error type is invalid")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            self._update_failed_job(
                connection,
                job_id=job_id,
                error_code=error_code,
                error_type=error_type,
            )

    def ingest(
        self,
        snapshot: RiotMatchSnapshot,
        *,
        job_id: int | None = None,
    ) -> RiotMatchIngestionResult:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            active_job_id = job_id if job_id is not None else self._create_job(connection, snapshot)
            try:
                return self._apply_snapshot(
                    connection,
                    job_id=active_job_id,
                    snapshot=snapshot,
                )
            except Exception as error:
                self._mark_failed(connection, job_id=active_job_id, error=error)
                raise

    @staticmethod
    def _create_job(
        connection: Connection[dict[str, Any]],
        snapshot: RiotMatchSnapshot,
    ) -> int:
        return RiotMatchRepository._create_job_identity(
            connection,
            regional_route=snapshot.regional_route,
            match_id=snapshot.match_id,
        )

    @staticmethod
    def _create_job_identity(
        connection: Connection[dict[str, Any]],
        *,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> int:
        with connection.transaction():
            row = connection.execute(
                """
                insert into riot_match.ingestion_jobs (
                  regional_route,
                  match_id,
                  status,
                  started_at
                ) values (%s, %s, 'running', %s)
                returning id
                """,
                (regional_route, match_id, datetime.now(UTC)),
            ).fetchone()
            if row is None:
                raise RuntimeError("Match ingestion job did not return an id")
        return int(row["id"])

    def _apply_snapshot(
        self,
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        snapshot: RiotMatchSnapshot,
    ) -> RiotMatchIngestionResult:
        normalized_timeline = normalize_timeline(snapshot)
        quality_report = evaluate_timeline_quality(snapshot, normalized_timeline)
        finished_at = datetime.now(UTC)
        with connection.transaction():
            connection.execute(
                "select pg_advisory_xact_lock(hashtextextended(%s, 0))",
                (f"match_v5:{snapshot.regional_route}:{snapshot.match_id}",),
            )
            self._require_running_job(connection, job_id=job_id, snapshot=snapshot)
            document_ids = self._store_documents(
                connection,
                job_id=job_id,
                documents=snapshot.documents,
            )
            self._store_normalization_report(
                connection,
                job_id=job_id,
                match_id=snapshot.match_id,
                report=quality_report,
            )
            self._attribute_discovered_participants(connection, snapshot)
            documents = {document.document_type: document for document in snapshot.documents}
            existing = connection.execute(
                """
                select match_sha256, timeline_sha256
                from riot_match.matches
                where match_id = %s
                """,
                (snapshot.match_id,),
            ).fetchone()
            if (
                existing is not None
                and existing["match_sha256"] == documents["match"].checksum
                and existing["timeline_sha256"] == documents["timeline"].checksum
            ):
                connection.execute(
                    """
                    update riot_match.ingestion_jobs
                    set status = 'unchanged', finished_at = %s
                    where id = %s and status = 'running'
                    """,
                    (finished_at, job_id),
                )
                return _result(
                    snapshot,
                    job_id=job_id,
                    status="unchanged",
                    quality_status=quality_report.status,
                )

            info = snapshot.match.info
            connection.execute(
                """
                insert into riot_match.matches (
                  match_id,
                  regional_route,
                  data_version,
                  game_id,
                  platform_id,
                  game_creation,
                  game_start,
                  game_end,
                  game_duration_seconds,
                  game_mode,
                  game_type,
                  game_version,
                  map_id,
                  queue_id,
                  match_document_id,
                  timeline_document_id,
                  match_sha256,
                  timeline_sha256,
                  first_ingested_at,
                  last_ingested_at,
                  last_ingestion_job_id
                ) values (
                  %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                  %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                )
                on conflict (match_id) do update
                set regional_route = excluded.regional_route,
                    data_version = excluded.data_version,
                    game_id = excluded.game_id,
                    platform_id = excluded.platform_id,
                    game_creation = excluded.game_creation,
                    game_start = excluded.game_start,
                    game_end = excluded.game_end,
                    game_duration_seconds = excluded.game_duration_seconds,
                    game_mode = excluded.game_mode,
                    game_type = excluded.game_type,
                    game_version = excluded.game_version,
                    map_id = excluded.map_id,
                    queue_id = excluded.queue_id,
                    match_document_id = excluded.match_document_id,
                    timeline_document_id = excluded.timeline_document_id,
                    match_sha256 = excluded.match_sha256,
                    timeline_sha256 = excluded.timeline_sha256,
                    last_ingested_at = excluded.last_ingested_at,
                    last_ingestion_job_id = excluded.last_ingestion_job_id
                """,
                (
                    snapshot.match_id,
                    snapshot.regional_route,
                    snapshot.match.metadata.data_version,
                    info.game_id,
                    info.platform_id,
                    _from_milliseconds(info.game_creation),
                    _optional_from_milliseconds(info.game_start_timestamp),
                    _optional_from_milliseconds(info.game_end_timestamp),
                    _normalized_duration_seconds(info),
                    info.game_mode,
                    info.game_type,
                    info.game_version,
                    info.map_id,
                    info.queue_id,
                    document_ids["match"],
                    document_ids["timeline"],
                    documents["match"].checksum,
                    documents["timeline"].checksum,
                    finished_at,
                    finished_at,
                    job_id,
                ),
            )
            connection.execute(
                "delete from riot_match.timeline_frames where match_id = %s",
                (snapshot.match_id,),
            )
            connection.execute(
                "delete from riot_match.participants where match_id = %s",
                (snapshot.match_id,),
            )
            connection.execute(
                "delete from riot_match.teams where match_id = %s",
                (snapshot.match_id,),
            )
            self._store_teams(connection, snapshot)
            self._store_participants(connection, snapshot)
            self._store_draft_bans(connection, snapshot.match_id, normalized_timeline)
            self._store_timeline(connection, snapshot.match_id, normalized_timeline)
            connection.execute(
                """
                update riot_match.ingestion_jobs
                set status = 'completed', finished_at = %s
                where id = %s and status = 'running'
                """,
                (finished_at, job_id),
            )

        return _result(
            snapshot,
            job_id=job_id,
            status="completed",
            quality_status=quality_report.status,
        )

    @staticmethod
    def _require_running_job(
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        snapshot: RiotMatchSnapshot,
    ) -> None:
        row = connection.execute(
            """
            select regional_route, match_id, status
            from riot_match.ingestion_jobs
            where id = %s
            for update
            """,
            (job_id,),
        ).fetchone()
        if row is None:
            raise ValueError("Match ingestion job does not exist")
        if row["status"] != "running":
            raise ValueError("Match ingestion job is not running")
        if (
            row["regional_route"] != snapshot.regional_route
            or row["match_id"] != snapshot.match_id
        ):
            raise ValueError("Match ingestion job identity does not match the snapshot")

    @staticmethod
    def _attribute_discovered_participants(
        connection: Connection[dict[str, Any]],
        snapshot: RiotMatchSnapshot,
    ) -> None:
        participant_by_puuid = {
            participant.puuid: participant.participant_id
            for participant in snapshot.match.info.participants
        }
        if not participant_by_puuid:
            return
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                update app.player_account_match_discoveries discoveries
                set participant_id = %s,
                    last_seen_at = greatest(discoveries.last_seen_at, %s)
                from app.player_accounts accounts,
                     app.match_ingestion_requests requests
                where accounts.id = discoveries.player_account_id
                  and requests.id = discoveries.ingestion_request_id
                  and requests.match_id = %s
                  and accounts.puuid = %s
                  and accounts.organization_id = discoveries.organization_id
                  and requests.organization_id = discoveries.organization_id
                """,
                [
                    (
                        participant_id,
                        datetime.now(UTC),
                        snapshot.match_id,
                        puuid,
                    )
                    for puuid, participant_id in participant_by_puuid.items()
                ],
            )

    @staticmethod
    def _store_documents(
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        documents: tuple[RiotSourceDocument, RiotSourceDocument],
    ) -> dict[str, int]:
        ids: dict[str, int] = {}
        for document in documents:
            row = connection.execute(
                """
                insert into riot_match_private.source_documents (
                  document_type,
                  sha256,
                  byte_size,
                  payload,
                  first_source_url,
                  first_fetched_at
                ) values (%s, %s, %s, %s, %s, %s)
                on conflict (document_type, sha256) do nothing
                returning id, byte_size
                """,
                (
                    document.document_type,
                    document.checksum,
                    document.byte_size,
                    Jsonb(document.payload),
                    document.source_url,
                    document.fetched_at,
                ),
            ).fetchone()
            if row is None:
                row = connection.execute(
                    """
                    select id, byte_size
                    from riot_match_private.source_documents
                    where document_type = %s and sha256 = %s
                    """,
                    (document.document_type, document.checksum),
                ).fetchone()
            if row is None or int(row["byte_size"]) != document.byte_size:
                raise RuntimeError("Match source checksum collision or missing document")

            document_id = int(row["id"])
            ids[document.document_type] = document_id
            connection.execute(
                """
                insert into riot_match_private.job_documents (
                  ingestion_job_id,
                  document_type,
                  source_document_id,
                  source_url,
                  fetched_at
                ) values (%s, %s, %s, %s, %s)
                """,
                (
                    job_id,
                    document.document_type,
                    document_id,
                    document.source_url,
                    document.fetched_at,
                ),
            )
        if set(ids) != {"match", "timeline"}:
            raise RuntimeError("Match snapshot source documents are incomplete")
        return ids

    @staticmethod
    def _store_normalization_report(
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        match_id: str,
        report: TimelineQualityReport,
    ) -> None:
        connection.execute(
            """
            insert into riot_match.normalization_reports (
              ingestion_job_id,
              match_id,
              status,
              counts
            ) values (%s, %s, %s, %s)
            """,
            (job_id, match_id, report.status, Jsonb(report.counts)),
        )
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                insert into riot_match.normalization_checks (
                  ingestion_job_id,
                  check_name,
                  status,
                  observed,
                  expectation,
                  details
                ) values (%s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        job_id,
                        check.name,
                        check.status,
                        Jsonb(check.observed),
                        check.expectation,
                        Jsonb(list(check.details)),
                    )
                    for check in report.checks
                ],
            )

    @staticmethod
    def _store_teams(
        connection: Connection[dict[str, Any]],
        snapshot: RiotMatchSnapshot,
    ) -> None:
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                insert into riot_match.teams (match_id, team_id, win)
                values (%s, %s, %s)
                """,
                [
                    (
                        snapshot.match_id,
                        team.team_id,
                        team.win,
                    )
                    for team in snapshot.match.info.teams
                ],
            )

    @staticmethod
    def _store_draft_bans(
        connection: Connection[dict[str, Any]],
        match_id: str,
        timeline: NormalizedTimeline,
    ) -> None:
        if not timeline.draft_bans:
            return
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                insert into riot_match.draft_bans (
                  match_id,
                  team_id,
                  pick_turn,
                  champion_id,
                  is_skipped
                ) values (%s, %s, %s, %s, %s)
                """,
                [
                    (
                        match_id,
                        ban.team_id,
                        ban.pick_turn,
                        ban.champion_id,
                        ban.is_skipped,
                    )
                    for ban in timeline.draft_bans
                ],
            )

    @staticmethod
    def _store_participants(
        connection: Connection[dict[str, Any]],
        snapshot: RiotMatchSnapshot,
    ) -> None:
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                insert into riot_match.participants (
                  match_id,
                  participant_id,
                  team_id,
                  champion_id,
                  champion_name,
                  team_position,
                  individual_position,
                  win,
                  kills,
                  deaths,
                  assists,
                  items
                ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        snapshot.match_id,
                        participant.participant_id,
                        participant.team_id,
                        participant.champion_id,
                        participant.champion_name,
                        participant.team_position,
                        participant.individual_position,
                        participant.win,
                        participant.kills,
                        participant.deaths,
                        participant.assists,
                        list(participant.items),
                    )
                    for participant in snapshot.match.info.participants
                ],
            )

    @staticmethod
    def _store_timeline(
        connection: Connection[dict[str, Any]],
        match_id: str,
        timeline: NormalizedTimeline,
    ) -> None:
        if not timeline.frames:
            return
        with connection.cursor() as cursor:
            typed_cursor: Cursor[dict[str, Any]] = cursor
            typed_cursor.executemany(
                """
                insert into riot_match.timeline_frames (
                  match_id,
                  frame_index,
                  timestamp_ms
                ) values (%s, %s, %s)
                """,
                [
                    (match_id, frame.frame_index, frame.timestamp_ms)
                    for frame in timeline.frames
                ],
            )
            participant_rows = [
                (
                    match_id,
                    frame.frame_index,
                    participant.participant_id,
                    participant.level,
                    participant.xp,
                    participant.total_gold,
                    participant.current_gold,
                    participant.minions_killed,
                    participant.jungle_minions_killed,
                    participant.position_x,
                    participant.position_y,
                )
                for frame in timeline.frames
                for participant in frame.participants
            ]
            if participant_rows:
                typed_cursor.executemany(
                    """
                    insert into riot_match.participant_frames (
                      match_id,
                      frame_index,
                      participant_id,
                      level,
                      xp,
                      total_gold,
                      current_gold,
                      minions_killed,
                      jungle_minions_killed,
                      position_x,
                      position_y
                    ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    participant_rows,
                )
            event_rows = [
                (
                    match_id,
                    frame.frame_index,
                    event.event_index,
                    event.timestamp_ms,
                    event.event_type,
                    event.participant_id,
                    event.killer_id,
                    event.victim_id,
                    event.creator_id,
                    list(event.assisting_participant_ids),
                    event.item_id,
                    event.before_item_id,
                    event.after_item_id,
                    event.skill_slot,
                    event.level_up_type,
                    event.killer_team_id,
                    event.monster_type,
                    event.monster_sub_type,
                    event.building_type,
                    event.tower_type,
                    event.lane_type,
                    event.ward_type,
                    event.position_x,
                    event.position_y,
                )
                for frame in timeline.frames
                for event in frame.events
            ]
            if event_rows:
                typed_cursor.executemany(
                    """
                    insert into riot_match.timeline_events (
                      match_id,
                      frame_index,
                      event_index,
                      timestamp_ms,
                      event_type,
                      participant_id,
                      killer_id,
                      victim_id,
                      creator_id,
                      assisting_participant_ids,
                      item_id,
                      before_item_id,
                      after_item_id,
                      skill_slot,
                      level_up_type,
                      killer_team_id,
                      monster_type,
                      monster_sub_type,
                      building_type,
                      tower_type,
                      lane_type,
                      ward_type,
                      position_x,
                      position_y
                    ) values (
                      %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                      %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                    )
                    """,
                    event_rows,
                )

    @staticmethod
    def _mark_failed(
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        error: Exception,
    ) -> None:
        RiotMatchRepository._update_failed_job(
            connection,
            job_id=job_id,
            error_code="MATCH_INGESTION_FAILED",
            error_type=type(error).__name__,
        )

    @staticmethod
    def _update_failed_job(
        connection: Connection[dict[str, Any]],
        *,
        job_id: int,
        error_code: str,
        error_type: str,
    ) -> None:
        with connection.transaction():
            connection.execute(
                """
                update riot_match.ingestion_jobs
                set status = 'failed',
                    error_code = %s,
                    error_summary = %s,
                    finished_at = %s
                where id = %s and status = 'running'
                """,
                (
                    error_code,
                    f"Match pipeline failed with {error_type}",
                    datetime.now(UTC),
                    job_id,
                ),
            )


def _from_milliseconds(value: int) -> datetime:
    return datetime.fromtimestamp(value / 1000, UTC)


def _optional_from_milliseconds(value: int | None) -> datetime | None:
    return _from_milliseconds(value) if value is not None else None


def _normalized_duration_seconds(info: MatchInfo) -> int:
    if info.game_start_timestamp is not None and info.game_end_timestamp is not None:
        return max(0, (info.game_end_timestamp - info.game_start_timestamp) // 1000)
    if info.game_duration > 86_400:
        return info.game_duration // 1000
    return info.game_duration


def _result(
    snapshot: RiotMatchSnapshot,
    *,
    job_id: int,
    status: RiotMatchIngestionStatus,
    quality_status: str,
) -> RiotMatchIngestionResult:
    return RiotMatchIngestionResult(
        job_id=job_id,
        match_id=snapshot.match_id,
        status=status,
        participant_count=len(snapshot.match.info.participants),
        team_count=len(snapshot.match.info.teams),
        quality_status=quality_status,
    )
