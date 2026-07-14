from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from typing import Any, Literal, Protocol, cast

import psycopg
from psycopg.rows import dict_row

PATCH_PATTERN = re.compile(r"^[0-9]+\.[0-9]+$")
PLATFORM_PATTERN = re.compile(r"^[A-Z0-9]{2,8}$")
QualityStatus = Literal["passed", "warning"]
ExportStatus = Literal["created", "unchanged"]
FORBIDDEN_KEY_PARTS = (
    "puuid",
    "summonername",
    "riotid",
    "tournamentcode",
    "payload",
)


@dataclass(frozen=True, slots=True)
class DraftDatasetSpec:
    date_from: datetime
    date_to: datetime
    patches: tuple[str, ...]
    queue_ids: tuple[int, ...] = ()
    platforms: tuple[str, ...] = ()
    quality_statuses: tuple[QualityStatus, ...] = ("passed",)

    def __post_init__(self) -> None:
        if self.date_from.tzinfo is None or self.date_to.tzinfo is None:
            raise ValueError("Dataset dates must include a timezone")
        if self.date_from >= self.date_to:
            raise ValueError("Dataset date_from must be earlier than date_to")
        if not self.patches or any(
            PATCH_PATTERN.fullmatch(value) is None for value in self.patches
        ):
            raise ValueError("Dataset patches must use the major.minor format")
        if len(set(self.patches)) != len(self.patches):
            raise ValueError("Dataset patches must be unique")
        if any(queue_id < 0 for queue_id in self.queue_ids) or len(set(self.queue_ids)) != len(
            self.queue_ids
        ):
            raise ValueError("Dataset queue ids must be non-negative and unique")
        if any(PLATFORM_PATTERN.fullmatch(value) is None for value in self.platforms):
            raise ValueError("Dataset platforms are invalid")
        if len(set(self.platforms)) != len(self.platforms):
            raise ValueError("Dataset platforms must be unique")
        if not self.quality_statuses or len(set(self.quality_statuses)) != len(
            self.quality_statuses
        ):
            raise ValueError("Dataset quality statuses must be non-empty and unique")
        object.__setattr__(self, "date_from", self.date_from.astimezone(UTC))
        object.__setattr__(self, "date_to", self.date_to.astimezone(UTC))
        object.__setattr__(self, "patches", tuple(sorted(self.patches)))
        object.__setattr__(self, "queue_ids", tuple(sorted(self.queue_ids)))
        object.__setattr__(self, "platforms", tuple(sorted(self.platforms)))
        object.__setattr__(self, "quality_statuses", tuple(sorted(self.quality_statuses)))

    @property
    def canonical_filters(self) -> dict[str, object]:
        return {
            "dateFrom": self.date_from.isoformat(),
            "dateTo": self.date_to.isoformat(),
            "patches": list(self.patches),
            "platforms": list(self.platforms),
            "qualityStatuses": list(self.quality_statuses),
            "queueIds": list(self.queue_ids),
        }


@dataclass(frozen=True, slots=True)
class DraftDatasetExportResult:
    status: ExportStatus
    manifest_sha256: str
    data_sha256: str
    record_count: int
    output_directory: Path


class DraftDatasetRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def iter_records(self, spec: DraftDatasetSpec) -> Iterator[dict[str, object]]:
        query = """
            select
              matches.match_id,
              matches.regional_route,
              matches.platform_id,
              matches.game_creation,
              matches.game_duration_seconds,
              matches.game_mode,
              matches.game_type,
              matches.game_version,
              matches.game_patch,
              matches.map_id,
              matches.queue_id,
              matches.match_sha256,
              matches.timeline_sha256,
              quality.status as quality_status,
              quality.counts as quality_counts,
              coalesce(
                (
                  select jsonb_agg(
                    jsonb_build_object(
                      'teamId', teams.team_id,
                      'win', teams.win,
                      'bans', coalesce(
                        (
                          select jsonb_agg(
                            jsonb_build_object(
                              'pickTurn', draft_bans.pick_turn,
                              'championId', draft_bans.champion_id,
                              'isSkipped', draft_bans.is_skipped
                            ) order by draft_bans.pick_turn
                          )
                          from riot_match.draft_bans
                          where draft_bans.match_id = teams.match_id
                            and draft_bans.team_id = teams.team_id
                        ),
                        '[]'::jsonb
                      ),
                      'picks', coalesce(
                        (
                          select jsonb_agg(
                            jsonb_build_object(
                              'participantId', participants.participant_id,
                              'championId', participants.champion_id,
                              'championName', participants.champion_name,
                              'teamPosition', participants.team_position,
                              'individualPosition', participants.individual_position
                            ) order by participants.participant_id
                          )
                          from riot_match.participants
                          where participants.match_id = teams.match_id
                            and participants.team_id = teams.team_id
                        ),
                        '[]'::jsonb
                      )
                    ) order by teams.team_id
                  )
                  from riot_match.teams
                  where teams.match_id = matches.match_id
                ),
                '[]'::jsonb
              ) as teams
            from riot_match.matches
            join lateral (
              select status, counts
              from riot_match.normalization_reports
              where normalization_reports.match_id = matches.match_id
              order by created_at desc, ingestion_job_id desc
              limit 1
            ) quality on true
            where matches.game_creation >= %s
              and matches.game_creation < %s
              and matches.game_patch = any(%s::text[])
              and (%s or matches.queue_id = any(%s::integer[]))
              and (%s or matches.platform_id = any(%s::text[]))
              and quality.status = any(%s::text[])
            order by matches.game_creation, matches.match_id
        """
        parameters = (
            spec.date_from,
            spec.date_to,
            list(spec.patches),
            not spec.queue_ids,
            list(spec.queue_ids),
            not spec.platforms,
            list(spec.platforms),
            list(spec.quality_statuses),
        )
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.cursor(name="draft_dataset_export") as cursor,
        ):
            cursor.itersize = 500
            cursor.execute(query, parameters)
            for row in cursor:
                yield _map_record(row)


class DraftDatasetSource(Protocol):
    def iter_records(self, spec: DraftDatasetSpec) -> Iterator[dict[str, object]]: ...


class DraftDatasetExporter:
    def __init__(self, repository: DraftDatasetSource, output_root: Path) -> None:
        self._repository = repository
        self._output_root = output_root

    def export(self, spec: DraftDatasetSpec) -> DraftDatasetExportResult:
        draft_root = self._output_root / "draft"
        draft_root.mkdir(parents=True, exist_ok=True)
        temporary = Path(tempfile.mkdtemp(prefix=".draft-dataset-", dir=draft_root))
        data_path = temporary / "dataset.jsonl"
        data_hash = sha256()
        record_count = 0
        quality_counts: dict[str, int] = {}
        byte_size = 0
        try:
            with data_path.open("xb") as stream:
                for record in self._repository.iter_records(spec):
                    _require_safe_record(record)
                    content = (_canonical_json(record) + "\n").encode()
                    stream.write(content)
                    data_hash.update(content)
                    byte_size += len(content)
                    record_count += 1
                    quality = str(record["normalizationQuality"])
                    quality_counts[quality] = quality_counts.get(quality, 0) + 1

            manifest_payload: dict[str, object] = {
                "schemaVersion": 1,
                "datasetKind": "draft_match_composition",
                "filters": spec.canonical_filters,
                "recordCount": record_count,
                "qualityCounts": dict(sorted(quality_counts.items())),
                "pickOrderAvailable": False,
                "data": {
                    "file": "dataset.jsonl",
                    "sha256": data_hash.hexdigest(),
                    "byteSize": byte_size,
                },
            }
            manifest_sha256 = sha256(_canonical_json(manifest_payload).encode()).hexdigest()
            manifest = {**manifest_payload, "manifestSha256": manifest_sha256}
            (temporary / "manifest.json").write_text(
                json.dumps(manifest, ensure_ascii=True, indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            destination = draft_root / manifest_sha256
            if destination.exists():
                _verify_existing_export(destination, manifest, data_hash.hexdigest())
                shutil.rmtree(temporary)
                status: ExportStatus = "unchanged"
            else:
                os.replace(temporary, destination)
                status = "created"
            return DraftDatasetExportResult(
                status=status,
                manifest_sha256=manifest_sha256,
                data_sha256=data_hash.hexdigest(),
                record_count=record_count,
                output_directory=destination,
            )
        except Exception:
            if temporary.exists():
                shutil.rmtree(temporary)
            raise


def _map_record(row: dict[str, Any]) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "matchId": str(row["match_id"]),
        "regionalRoute": str(row["regional_route"]),
        "platformId": str(row["platform_id"]),
        "gameCreation": cast(datetime, row["game_creation"]).isoformat(),
        "gameDurationSeconds": int(row["game_duration_seconds"]),
        "gameMode": str(row["game_mode"]),
        "gameType": str(row["game_type"]),
        "gameVersion": str(row["game_version"]),
        "gamePatch": str(row["game_patch"]),
        "mapId": int(row["map_id"]),
        "queueId": int(row["queue_id"]),
        "pickOrderAvailable": False,
        "teams": cast(list[dict[str, object]], row["teams"]),
        "normalizationQuality": str(row["quality_status"]),
        "normalizationCounts": cast(dict[str, int], row["quality_counts"]),
        "provenance": {
            "matchSha256": str(row["match_sha256"]),
            "timelineSha256": row["timeline_sha256"],
        },
    }


def _require_safe_record(value: object, path: str = "record") -> None:
    if isinstance(value, dict):
        for key, nested in value.items():
            normalized = re.sub(r"[^a-z0-9]", "", str(key).lower())
            if any(part in normalized for part in FORBIDDEN_KEY_PARTS):
                raise ValueError(f"Dataset contains forbidden field at {path}.{key}")
            _require_safe_record(nested, f"{path}.{key}")
    elif isinstance(value, list):
        for index, nested in enumerate(value):
            _require_safe_record(nested, f"{path}[{index}]")


def _verify_existing_export(
    destination: Path,
    expected_manifest: dict[str, object],
    expected_data_sha256: str,
) -> None:
    try:
        existing_manifest = json.loads((destination / "manifest.json").read_text(encoding="utf-8"))
        existing_data_sha256 = _file_sha256(destination / "dataset.jsonl")
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise RuntimeError("Existing dataset export is unreadable") from error
    if existing_manifest != expected_manifest or existing_data_sha256 != expected_data_sha256:
        raise RuntimeError("Existing dataset export does not match its content address")


def _file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
