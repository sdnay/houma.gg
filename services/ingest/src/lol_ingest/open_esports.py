from __future__ import annotations

import csv
import json
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import httpx
import psycopg
from psycopg.rows import dict_row

DraftSide = Literal["blue", "red"]
DraftPhase = Literal["ban_1", "pick_1", "ban_2", "pick_2"]


@dataclass(frozen=True, slots=True)
class OpenDatasetMetadata:
    year: int
    file_id: str
    filename: str
    download_url: str
    last_modified: str | None
    content_length: int | None


@dataclass(frozen=True, slots=True)
class DownloadedOpenDataset:
    metadata: OpenDatasetMetadata
    path: Path
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class OpenProTeam:
    side: DraftSide
    external_team_id: str | None
    name: str
    result: bool
    first_pick: bool
    ban_slots: tuple[str | None, ...]
    bans: tuple[str, ...]
    picks: tuple[str, ...]
    statistics: dict[str, int | float]


@dataclass(frozen=True, slots=True)
class OpenProPlayer:
    participant_id: int
    side: DraftSide
    role: Literal["TOP", "JGL", "MID", "BOT", "SUP"]
    external_player_id: str | None
    handle: str | None
    external_team_id: str | None
    team_name: str
    champion_name: str
    result: bool
    statistics: dict[str, int | float]


@dataclass(frozen=True, slots=True)
class OpenDraftAction:
    sequence: int
    action_type: Literal["ban", "pick", "skip"]
    phase: DraftPhase
    side: DraftSide
    team_name: str
    champion_name: str | None


@dataclass(frozen=True, slots=True)
class OpenProGame:
    external_game_id: str
    league: str
    dataset_year: int
    split: str | None
    playoffs: bool
    played_at: datetime
    game_number: int
    patch: str
    data_completeness: Literal["complete", "partial"]
    first_pick_side: DraftSide
    game_length_seconds: int | None
    source_content_sha256: str
    teams: tuple[OpenProTeam, OpenProTeam]
    players: tuple[OpenProPlayer, ...]
    actions: tuple[OpenDraftAction, ...]


@dataclass(frozen=True, slots=True)
class ClaimedOpenDataset:
    provider: str
    dataset_year: int
    lease_owner: str
    source_file_id: str | None
    source_last_modified: str | None
    source_content_length: int | None


@dataclass(frozen=True, slots=True)
class OpenDatasetImportResult:
    state: Literal["completed", "unchanged"]
    game_count: int
    action_count: int
    source_content_sha256: str | None


class OpenEsportsSourceError(RuntimeError):
    pass


class OracleElixirClient:
    def __init__(
        self,
        *,
        folder_id: str,
        timeout_seconds: float = 60,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        if not re.fullmatch(r"[A-Za-z0-9_-]{20,100}", folder_id):
            raise ValueError("Oracle's Elixir public folder id is invalid")
        self._folder_id = folder_id
        self._client = httpx.Client(
            follow_redirects=True,
            timeout=httpx.Timeout(timeout_seconds, connect=min(timeout_seconds, 20)),
            headers={"User-Agent": "lol-intelligence-platform/0.1 (open-data-ingest)"},
            transport=transport,
        )

    def __enter__(self) -> OracleElixirClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    def discover(self, year: int) -> OpenDatasetMetadata:
        if year < 2014 or year > 2200:
            raise ValueError("Oracle's Elixir dataset year is invalid")
        filename = f"{year}_LoL_esports_match_data_from_OraclesElixir.csv"
        response = self._client.get(
            f"https://drive.google.com/drive/folders/{self._folder_id}"
        )
        response.raise_for_status()
        index = response.text.find(filename)
        if index < 0:
            raise OpenEsportsSourceError(f"Oracle's Elixir has no public {year} dataset")
        context = response.text[max(0, index - 2400) : index]
        identifiers = re.findall(r'data-id="([A-Za-z0-9_-]{20,200})"', context)
        if not identifiers:
            raise OpenEsportsSourceError("Oracle's Elixir public file id could not be resolved")
        file_id = identifiers[-1]
        download_url = (
            "https://drive.usercontent.google.com/download"
            f"?id={file_id}&export=download&confirm=t"
        )
        head = self._client.head(download_url)
        head.raise_for_status()
        content_length = _optional_int(head.headers.get("content-length"))
        return OpenDatasetMetadata(
            year=year,
            file_id=file_id,
            filename=filename,
            download_url=download_url,
            last_modified=head.headers.get("last-modified"),
            content_length=content_length,
        )

    def download(self, metadata: OpenDatasetMetadata, directory: Path) -> DownloadedOpenDataset:
        directory.mkdir(parents=True, exist_ok=True)
        temporary = directory / f".{metadata.year}-{uuid4().hex}.download"
        digest = sha256()
        size = 0
        try:
            with self._client.stream("GET", metadata.download_url) as response:
                response.raise_for_status()
                with temporary.open("wb") as output:
                    for chunk in response.iter_bytes(1024 * 1024):
                        output.write(chunk)
                        digest.update(chunk)
                        size += len(chunk)
            if metadata.content_length is not None and size != metadata.content_length:
                raise OpenEsportsSourceError("Oracle's Elixir download was truncated")
            content_sha256 = digest.hexdigest()
            destination = directory / f"{metadata.year}-{content_sha256[:16]}.csv"
            if destination.exists():
                temporary.unlink()
            else:
                temporary.replace(destination)
            return DownloadedOpenDataset(
                metadata=metadata,
                path=destination,
                source_content_sha256=content_sha256,
            )
        except Exception:
            temporary.unlink(missing_ok=True)
            raise


class OracleElixirParser:
    def iter_games(self, path: Path) -> Iterator[OpenProGame]:
        with path.open("r", encoding="utf-8-sig", newline="") as source:
            rows = csv.DictReader(source)
            current_game_id: str | None = None
            current_rows: list[dict[str, str]] = []
            for row in rows:
                game_id = row.get("gameid", "").strip()
                if not game_id:
                    continue
                if current_game_id is not None and game_id != current_game_id:
                    game = _map_game(current_rows)
                    if game is not None:
                        yield game
                    current_rows = []
                current_game_id = game_id
                current_rows.append(row)
            game = _map_game(current_rows)
            if game is not None:
                yield game


class OpenEsportsRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def ensure_current_year(self, year: int) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.open_dataset_schedules
                set dataset_year = %s,
                    status = 'idle',
                    next_run_at = now(),
                    lease_owner = null,
                    lease_expires_at = null,
                    source_file_id = null,
                    source_last_modified = null,
                    source_content_length = null,
                    source_content_sha256 = null,
                    updated_at = now()
                where provider = 'oracles_elixir' and dataset_year <> %s
                """,
                (year, year),
            )

    def claim_due(
        self,
        *,
        worker_id: str,
        lease_seconds: int = 900,
    ) -> ClaimedOpenDataset | None:
        if not worker_id.strip() or len(worker_id) > 160:
            raise ValueError("worker_id must contain between 1 and 160 characters")
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                update esports_reference.open_dataset_schedules schedules
                set status = 'processing',
                    lease_owner = %s,
                    lease_expires_at = now() + (%s * interval '1 second'),
                    attempt_count = schedules.attempt_count + 1,
                    last_started_at = now(),
                    updated_at = now()
                where provider = 'oracles_elixir'
                  and next_run_at <= now()
                  and (
                    status in ('idle', 'backoff')
                    or (status = 'processing' and lease_expires_at <= now())
                  )
                returning provider, dataset_year, source_file_id,
                  source_last_modified, source_content_length
                """,
                (worker_id, lease_seconds),
            ).fetchone()
        if row is None:
            return None
        return ClaimedOpenDataset(
            provider=str(row["provider"]),
            dataset_year=int(row["dataset_year"]),
            lease_owner=worker_id,
            source_file_id=_optional_str(row["source_file_id"]),
            source_last_modified=_optional_str(row["source_last_modified"]),
            source_content_length=(
                int(row["source_content_length"])
                if row["source_content_length"] is not None
                else None
            ),
        )

    def is_unchanged(
        self,
        claim: ClaimedOpenDataset,
        metadata: OpenDatasetMetadata,
    ) -> bool:
        return (
            claim.source_file_id == metadata.file_id
            and claim.source_last_modified is not None
            and claim.source_last_modified == metadata.last_modified
            and claim.source_content_length == metadata.content_length
        )

    def complete_unchanged(
        self,
        claim: ClaimedOpenDataset,
        metadata: OpenDatasetMetadata,
        *,
        refresh_seconds: int,
    ) -> OpenDatasetImportResult:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                update esports_reference.open_dataset_schedules
                set status = 'idle',
                    next_run_at = now() + (%s * interval '1 second'),
                    lease_owner = null,
                    lease_expires_at = null,
                    attempt_count = 0,
                    last_completed_at = now(),
                    last_error_code = null,
                    updated_at = now()
                where provider = %s and status = 'processing' and lease_owner = %s
                returning imported_game_count, imported_action_count, source_content_sha256
                """,
                (refresh_seconds, claim.provider, claim.lease_owner),
            ).fetchone()
        if row is None:
            raise RuntimeError("Open dataset lease was lost before completion")
        return OpenDatasetImportResult(
            state="unchanged",
            game_count=int(row["imported_game_count"]),
            action_count=int(row["imported_action_count"]),
            source_content_sha256=_optional_str(row["source_content_sha256"]),
        )

    def import_dataset(
        self,
        claim: ClaimedOpenDataset,
        dataset: DownloadedOpenDataset,
        parser: OracleElixirParser,
        *,
        refresh_seconds: int,
    ) -> OpenDatasetImportResult:
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            self._create_staging_tables(connection)
            game_count = self._copy_games(connection, parser.iter_games(dataset.path))
            team_count = self._copy_teams(connection, parser.iter_games(dataset.path))
            self._copy_players(connection, parser.iter_games(dataset.path))
            action_count = self._copy_actions(connection, parser.iter_games(dataset.path))
            if game_count == 0 or team_count != game_count * 2:
                raise OpenEsportsSourceError("Oracle's Elixir dataset failed integrity checks")
            self._merge_staging(connection, dataset.metadata.year)
            updated = connection.execute(
                """
                update esports_reference.open_dataset_schedules
                set status = 'idle',
                    dataset_year = %s,
                    next_run_at = now() + (%s * interval '1 second'),
                    lease_owner = null,
                    lease_expires_at = null,
                    attempt_count = 0,
                    source_file_id = %s,
                    source_last_modified = %s,
                    source_content_length = %s,
                    source_content_sha256 = %s,
                    imported_game_count = %s,
                    imported_action_count = %s,
                    last_completed_at = now(),
                    last_error_code = null,
                    updated_at = now()
                where provider = %s and status = 'processing' and lease_owner = %s
                """,
                (
                    dataset.metadata.year,
                    refresh_seconds,
                    dataset.metadata.file_id,
                    dataset.metadata.last_modified,
                    dataset.metadata.content_length,
                    dataset.source_content_sha256,
                    game_count,
                    action_count,
                    claim.provider,
                    claim.lease_owner,
                ),
            )
            if updated.rowcount != 1:
                raise RuntimeError("Open dataset lease was lost before import completion")
        return OpenDatasetImportResult(
            state="completed",
            game_count=game_count,
            action_count=action_count,
            source_content_sha256=dataset.source_content_sha256,
        )

    def fail(self, claim: ClaimedOpenDataset, error_code: str) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                update esports_reference.open_dataset_schedules
                set status = 'backoff',
                    next_run_at = %s,
                    lease_owner = null,
                    lease_expires_at = null,
                    last_error_code = %s,
                    updated_at = now()
                where provider = %s and status = 'processing' and lease_owner = %s
                """,
                (
                    datetime.now(UTC) + timedelta(minutes=30),
                    error_code[:80],
                    claim.provider,
                    claim.lease_owner,
                ),
            )

    @staticmethod
    def _create_staging_tables(connection: psycopg.Connection[dict[str, Any]]) -> None:
        connection.execute(
            """
            create temporary table open_games_stage (
              external_game_id text primary key, league text, dataset_year smallint,
              split text, playoffs boolean, played_at timestamptz, game_number smallint,
              patch text, data_completeness text, first_pick_side text,
              game_length_seconds integer, source_content_sha256 text
            ) on commit drop;
            create temporary table open_teams_stage (
              external_game_id text, side text, external_team_id text, team_name text,
              result boolean, first_pick boolean, bans text[], picks text[], statistics jsonb,
              primary key (external_game_id, side)
            ) on commit drop;
            create temporary table open_actions_stage (
              external_game_id text, sequence smallint, action_type text, phase text,
              side text, team_name text, champion_name text,
              primary key (external_game_id, sequence)
            ) on commit drop;
            create temporary table open_players_stage (
              external_game_id text, participant_id smallint, side text, role text,
              external_player_id text, player_handle text, external_team_id text,
              team_name text, champion_name text, result boolean, statistics jsonb,
              primary key (external_game_id, participant_id)
            ) on commit drop
            """
        )

    @staticmethod
    def _copy_games(
        connection: psycopg.Connection[dict[str, Any]],
        games: Iterator[OpenProGame],
    ) -> int:
        count = 0
        with connection.cursor().copy(
            "copy open_games_stage from stdin"
        ) as copy:
            for game in games:
                copy.write_row(
                    (
                        game.external_game_id,
                        game.league,
                        game.dataset_year,
                        game.split,
                        game.playoffs,
                        game.played_at,
                        game.game_number,
                        game.patch,
                        game.data_completeness,
                        game.first_pick_side,
                        game.game_length_seconds,
                        game.source_content_sha256,
                    )
                )
                count += 1
        return count

    @staticmethod
    def _copy_teams(
        connection: psycopg.Connection[dict[str, Any]],
        games: Iterator[OpenProGame],
    ) -> int:
        count = 0
        with connection.cursor().copy("copy open_teams_stage from stdin") as copy:
            for game in games:
                for team in game.teams:
                    copy.write_row(
                        (
                            game.external_game_id,
                            team.side,
                            team.external_team_id,
                            team.name,
                            team.result,
                            team.first_pick,
                            list(team.bans),
                            list(team.picks),
                            json.dumps(team.statistics, sort_keys=True, separators=(",", ":")),
                        )
                    )
                    count += 1
        return count

    @staticmethod
    def _copy_actions(
        connection: psycopg.Connection[dict[str, Any]],
        games: Iterator[OpenProGame],
    ) -> int:
        count = 0
        with connection.cursor().copy("copy open_actions_stage from stdin") as copy:
            for game in games:
                for action in game.actions:
                    copy.write_row(
                        (
                            game.external_game_id,
                            action.sequence,
                            action.action_type,
                            action.phase,
                            action.side,
                            action.team_name,
                            action.champion_name,
                        )
                    )
                    count += 1
        return count

    @staticmethod
    def _copy_players(
        connection: psycopg.Connection[dict[str, Any]],
        games: Iterator[OpenProGame],
    ) -> int:
        count = 0
        with connection.cursor().copy("copy open_players_stage from stdin") as copy:
            for game in games:
                for player in game.players:
                    copy.write_row(
                        (
                            game.external_game_id,
                            player.participant_id,
                            player.side,
                            player.role,
                            player.external_player_id,
                            player.handle,
                            player.external_team_id,
                            player.team_name,
                            player.champion_name,
                            player.result,
                            json.dumps(player.statistics, sort_keys=True, separators=(",", ":")),
                        )
                    )
                    count += 1
        return count

    @staticmethod
    def _merge_staging(connection: psycopg.Connection[dict[str, Any]], year: int) -> None:
        connection.execute(
            """
            insert into esports_reference.pro_games (
              provider, external_game_id, league, dataset_year, split, playoffs,
              played_at, game_number, patch, data_completeness, first_pick_side,
              game_length_seconds, source_content_sha256
            )
            select 'oracles_elixir', external_game_id, league, dataset_year, split,
              playoffs, played_at, game_number, patch, data_completeness,
              first_pick_side, game_length_seconds, source_content_sha256
            from open_games_stage
            on conflict (provider, external_game_id) do update
            set league = excluded.league,
                dataset_year = excluded.dataset_year,
                split = excluded.split,
                playoffs = excluded.playoffs,
                played_at = excluded.played_at,
                game_number = excluded.game_number,
                patch = excluded.patch,
                data_completeness = excluded.data_completeness,
                first_pick_side = excluded.first_pick_side,
                game_length_seconds = excluded.game_length_seconds,
                source_content_sha256 = excluded.source_content_sha256,
                last_seen_at = now()
            """
        )
        connection.execute(
            """
            delete from esports_reference.pro_games games
            where games.provider = 'oracles_elixir' and games.dataset_year = %s
              and not exists (
                select 1 from open_games_stage staged
                where staged.external_game_id = games.external_game_id
              )
            """,
            (year,),
        )
        connection.execute(
            """
            delete from esports_reference.pro_game_teams teams
            using esports_reference.pro_games games, open_games_stage staged
            where teams.pro_game_id = games.id
              and games.provider = 'oracles_elixir'
              and games.external_game_id = staged.external_game_id
            """
        )
        connection.execute(
            """
            insert into esports_reference.pro_game_teams (
              pro_game_id, side, external_team_id, team_name, result, first_pick,
              bans, picks, statistics
            )
            select games.id, staged.side, staged.external_team_id, staged.team_name,
              staged.result, staged.first_pick, staged.bans, staged.picks, staged.statistics
            from open_teams_stage staged
            join esports_reference.pro_games games
              on games.provider = 'oracles_elixir'
             and games.external_game_id = staged.external_game_id
            """
        )
        connection.execute(
            """
            delete from esports_reference.pro_game_players players
            using esports_reference.pro_games games, open_games_stage staged
            where players.pro_game_id = games.id
              and games.provider = 'oracles_elixir'
              and games.external_game_id = staged.external_game_id
            """
        )
        connection.execute(
            """
            insert into esports_reference.pro_game_players (
              pro_game_id, participant_id, side, role, external_player_id,
              player_handle, external_team_id, team_name, champion_name, result, statistics
            )
            select games.id, staged.participant_id, staged.side, staged.role,
              staged.external_player_id, staged.player_handle, staged.external_team_id,
              staged.team_name, staged.champion_name, staged.result, staged.statistics
            from open_players_stage staged
            join esports_reference.pro_games games
              on games.provider = 'oracles_elixir'
             and games.external_game_id = staged.external_game_id
            """
        )
        connection.execute(
            """
            delete from esports_reference.pro_game_draft_actions actions
            using esports_reference.pro_games games, open_games_stage staged
            where actions.pro_game_id = games.id
              and games.provider = 'oracles_elixir'
              and games.external_game_id = staged.external_game_id
            """
        )
        connection.execute(
            """
            insert into esports_reference.pro_game_draft_actions (
              pro_game_id, sequence, action_type, phase, side, team_name, champion_name
            )
            select games.id, staged.sequence, staged.action_type, staged.phase,
              staged.side, staged.team_name, staged.champion_name
            from open_actions_stage staged
            join esports_reference.pro_games games
              on games.provider = 'oracles_elixir'
             and games.external_game_id = staged.external_game_id
            """
        )


def _map_game(rows: list[dict[str, str]]) -> OpenProGame | None:
    team_rows = [row for row in rows if row.get("position", "").strip().lower() == "team"]
    if len(team_rows) != 2:
        return None
    mapped_teams = tuple(_map_team(row) for row in team_rows)
    if {team.side for team in mapped_teams} != {"blue", "red"}:
        return None
    first_pick = [team for team in mapped_teams if team.first_pick]
    if len(first_pick) != 1:
        return None
    first_row = team_rows[0]
    external_game_id = first_row.get("gameid", "").strip()
    league = first_row.get("league", "").strip()
    patch = _patch(first_row.get("patch"))
    played_at = _played_at(first_row.get("date"))
    dataset_year = _required_int(first_row.get("year"))
    game_number = _required_int(first_row.get("game"))
    if not external_game_id or not league or patch is None or played_at is None:
        return None
    teams = (mapped_teams[0], mapped_teams[1])
    players = tuple(
        player
        for row in rows
        if (player := _map_player(row)) is not None
    )
    completeness: Literal["complete", "partial"] = (
        "complete"
        if first_row.get("datacompleteness", "").strip().lower() == "complete"
        else "partial"
    )
    actions = _draft_actions(teams) if sum(len(team.picks) for team in teams) == 10 else ()
    canonical = {
        "externalGameId": external_game_id,
        "league": league,
        "patch": patch,
        "playedAt": played_at.isoformat(),
        "teams": [
            {
                "side": team.side,
                "id": team.external_team_id,
                "name": team.name,
                "result": team.result,
                "firstPick": team.first_pick,
                "bans": team.ban_slots,
                "picks": team.picks,
                "statistics": team.statistics,
            }
            for team in teams
        ],
    }
    content_sha256 = sha256(
        json.dumps(canonical, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    return OpenProGame(
        external_game_id=external_game_id,
        league=league[:80],
        dataset_year=dataset_year,
        split=_bounded_optional(first_row.get("split"), 80),
        playoffs=_truthy(first_row.get("playoffs")),
        played_at=played_at,
        game_number=max(1, min(game_number, 20)),
        patch=patch,
        data_completeness=completeness,
        first_pick_side=first_pick[0].side,
        game_length_seconds=_optional_int(first_row.get("gamelength")),
        source_content_sha256=content_sha256,
        teams=teams,
        players=players,
        actions=actions,
    )


def _map_team(row: dict[str, str]) -> OpenProTeam:
    side: DraftSide = "red" if row.get("side", "").strip().lower() == "red" else "blue"
    ban_slots = tuple(_champion(row.get(f"ban{index}")) or None for index in range(1, 6))
    picks = tuple(
        champion
        for index in range(1, 6)
        if (champion := _champion(row.get(f"pick{index}")))
    )
    return OpenProTeam(
        side=side,
        external_team_id=_bounded_optional(row.get("teamid"), 200),
        name=(row.get("teamname", "").strip() or "Unknown team")[:160],
        result=_truthy(row.get("result")),
        first_pick=_truthy(row.get("firstPick")),
        ban_slots=ban_slots,
        bans=tuple(champion for champion in ban_slots if champion),
        picks=picks,
        statistics=_team_statistics(row),
    )


def _map_player(row: dict[str, str]) -> OpenProPlayer | None:
    roles: dict[str, Literal["TOP", "JGL", "MID", "BOT", "SUP"]] = {
        "top": "TOP",
        "jng": "JGL",
        "jungle": "JGL",
        "mid": "MID",
        "bot": "BOT",
        "adc": "BOT",
        "sup": "SUP",
        "support": "SUP",
    }
    role = roles.get(row.get("position", "").strip().lower())
    champion_name = _champion(row.get("champion"))
    participant_id = _optional_int(row.get("participantid"))
    if role is None or not champion_name or participant_id is None:
        return None
    side: DraftSide = "red" if row.get("side", "").strip().lower() == "red" else "blue"
    return OpenProPlayer(
        participant_id=participant_id,
        side=side,
        role=role,
        external_player_id=_bounded_optional(row.get("playerid"), 200),
        handle=_bounded_optional(row.get("playername"), 120),
        external_team_id=_bounded_optional(row.get("teamid"), 200),
        team_name=(row.get("teamname", "").strip() or "Unknown team")[:160],
        champion_name=champion_name,
        result=_truthy(row.get("result")),
        statistics=_player_statistics(row),
    )


def _draft_actions(teams: tuple[OpenProTeam, OpenProTeam]) -> tuple[OpenDraftAction, ...]:
    by_side = {team.side: team for team in teams}
    first = next(team for team in teams if team.first_pick)
    second_side: DraftSide = "red" if first.side == "blue" else "blue"
    second = by_side[second_side]
    slots: tuple[tuple[OpenProTeam, Literal["ban", "pick"], int, DraftPhase], ...] = (
        (first, "ban", 0, "ban_1"), (second, "ban", 0, "ban_1"),
        (first, "ban", 1, "ban_1"), (second, "ban", 1, "ban_1"),
        (first, "ban", 2, "ban_1"), (second, "ban", 2, "ban_1"),
        (first, "pick", 0, "pick_1"), (second, "pick", 0, "pick_1"),
        (second, "pick", 1, "pick_1"), (first, "pick", 1, "pick_1"),
        (first, "pick", 2, "pick_1"), (second, "pick", 2, "pick_1"),
        (second, "ban", 3, "ban_2"), (first, "ban", 3, "ban_2"),
        (second, "ban", 4, "ban_2"), (first, "ban", 4, "ban_2"),
        (second, "pick", 3, "pick_2"), (first, "pick", 3, "pick_2"),
        (first, "pick", 4, "pick_2"), (second, "pick", 4, "pick_2"),
    )
    actions: list[OpenDraftAction] = []
    for sequence, (team, action_type, index, phase) in enumerate(slots, start=1):
        champions: tuple[str | None, ...] = (
            team.ban_slots if action_type == "ban" else team.picks
        )
        champion = champions[index] if index < len(champions) else None
        actions.append(
            OpenDraftAction(
                sequence=sequence,
                action_type=action_type if champion else "skip",
                phase=phase,
                side=team.side,
                team_name=team.name,
                champion_name=champion,
            )
        )
    return tuple(actions)


def _team_statistics(row: dict[str, str]) -> dict[str, int | float]:
    fields = {
        "kills": "kills",
        "deaths": "deaths",
        "assists": "assists",
        "dragons": "dragons",
        "barons": "barons",
        "towers": "towers",
        "inhibitors": "inhibitors",
        "total_gold": "totalgold",
        "earned_gold": "earnedgold",
        "damage_to_champions": "damagetochampions",
        "gold_at_15": "goldat15",
        "xp_at_15": "xpat15",
        "cs_at_15": "csat15",
        "gold_diff_at_15": "golddiffat15",
        "xp_diff_at_15": "xpdiffat15",
        "cs_diff_at_15": "csdiffat15",
    }
    result: dict[str, int | float] = {}
    for output, source in fields.items():
        value = _optional_number(row.get(source))
        if value is not None:
            result[output] = value
    return result


def _player_statistics(row: dict[str, str]) -> dict[str, int | float]:
    result = _team_statistics(row)
    fields = {
        "dpm": "dpm",
        "damage_share": "damageshare",
        "damage_taken_per_minute": "damagetakenperminute",
        "damage_mitigated_per_minute": "damagemitigatedperminute",
        "vision_score": "visionscore",
        "vision_score_per_minute": "vspm",
        "cs_per_minute": "cspm",
        "wards_placed": "wardsplaced",
        "wards_killed": "wardskilled",
    }
    for output, source in fields.items():
        value = _optional_number(row.get(source))
        if value is not None:
            result[output] = value
    return result


def _patch(value: str | None) -> str | None:
    if value is None:
        return None
    match = re.fullmatch(r"(\d{1,2})\.(\d{1,2})", value.strip())
    if match is None:
        return None
    return f"{int(match.group(1))}.{int(match.group(2))}"


def _played_at(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.strptime(value.strip(), "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    return parsed.replace(tzinfo=UTC)


def _champion(value: str | None) -> str:
    return (value or "").strip()[:80]


def _truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in {"1", "true", "yes"}


def _required_int(value: str | None) -> int:
    parsed = _optional_int(value)
    if parsed is None:
        raise ValueError("Required Oracle's Elixir integer is missing")
    return parsed


def _optional_int(value: object) -> int | None:
    if value is None:
        return None
    try:
        return int(float(str(value).strip()))
    except ValueError:
        return None


def _optional_number(value: str | None) -> int | float | None:
    if value is None or not value.strip():
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return int(number) if number.is_integer() else number


def _optional_str(value: object) -> str | None:
    return str(value) if value is not None else None


def _bounded_optional(value: str | None, maximum: int) -> str | None:
    normalized = (value or "").strip()
    return normalized[:maximum] if normalized else None
