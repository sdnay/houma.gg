from __future__ import annotations

import csv
from pathlib import Path

import httpx

from lol_ingest.open_esports import OracleElixirClient, OracleElixirParser


def test_oracle_elixir_discovers_current_public_file_without_an_account() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "drive.google.com":
            return httpx.Response(
                200,
                text=(
                    '<div data-id="public-file-identifier-1234567890">'
                    '2026_LoL_esports_match_data_from_OraclesElixir.csv</div>'
                ),
            )
        assert request.method == "HEAD"
        assert request.url.params["id"] == "public-file-identifier-1234567890"
        return httpx.Response(
            200,
            headers={"Last-Modified": "Mon, 13 Jul 2026 07:04:24 GMT", "Content-Length": "42"},
        )

    with OracleElixirClient(
        folder_id="public-folder-identifier-123456789",
        transport=httpx.MockTransport(handler),
    ) as client:
        metadata = client.discover(2026)

    assert metadata.file_id == "public-file-identifier-1234567890"
    assert metadata.content_length == 42
    assert metadata.last_modified == "Mon, 13 Jul 2026 07:04:24 GMT"


def test_oracle_elixir_parser_reconstructs_standard_order_and_explicit_skips(
    tmp_path: Path,
) -> None:
    path = tmp_path / "2026.csv"
    fields = [
        "gameid", "datacompleteness", "league", "year", "split", "playoffs",
        "date", "game", "patch", "participantid", "side", "position", "playername",
        "playerid", "champion", "teamname", "teamid", "firstPick", "ban1", "ban2",
        "ban3", "ban4", "ban5",
        "pick1", "pick2", "pick3", "pick4", "pick5", "gamelength", "result",
        "kills", "deaths", "assists", "dragons", "barons", "towers", "inhibitors",
        "totalgold", "earnedgold", "damagetochampions", "goldat15", "xpat15",
        "csat15", "golddiffat15", "xpdiffat15", "csdiffat15",
    ]
    common = {
        "gameid": "ESPORTSTMNT01_1",
        "datacompleteness": "complete",
        "league": "LEC",
        "year": "2026",
        "split": "Summer",
        "playoffs": "0",
        "date": "2026-07-13 12:00:00",
        "game": "1",
        "patch": "16.13",
        "position": "team",
        "gamelength": "1800",
    }
    rows = [
        {
            **common,
            "participantid": "1", "side": "Blue", "position": "top",
            "playername": "BlueTop", "playerid": "oe:player:blue-top",
            "champion": "Darius", "teamname": "Blue Team", "teamid": "oe:team:blue",
            "result": "1", "kills": "4",
        },
        {
            **common,
            "participantid": "100", "side": "Blue", "teamname": "Blue Team",
            "teamid": "oe:team:blue", "firstPick": "1", "result": "1",
            "ban1": "Aatrox", "ban2": "Ahri", "ban3": "Akali", "ban4": "",
            "ban5": "Ashe", "pick1": "Azir", "pick2": "Braum", "pick3": "Corki",
            "pick4": "Darius", "pick5": "Ezreal", "kills": "15",
        },
        {
            **common,
            "participantid": "200", "side": "Red", "teamname": "Red Team",
            "teamid": "oe:team:red", "firstPick": "0", "result": "0",
            "ban1": "Fiora", "ban2": "Galio", "ban3": "Gnar", "ban4": "Hwei",
            "ban5": "Ivern", "pick1": "Jax", "pick2": "Kai'Sa", "pick3": "Leona",
            "pick4": "Milio", "pick5": "Nautilus", "kills": "9",
        },
    ]
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    games = tuple(OracleElixirParser().iter_games(path))

    assert len(games) == 1
    game = games[0]
    assert game.first_pick_side == "blue"
    assert game.patch == "16.13"
    assert len(game.actions) == 20
    assert (game.actions[6].side, game.actions[6].action_type, game.actions[6].champion_name) == (
        "blue", "pick", "Azir",
    )
    assert (game.actions[7].side, game.actions[7].champion_name) == ("red", "Jax")
    assert (game.actions[13].side, game.actions[13].action_type) == ("blue", "skip")
    assert game.teams[0].statistics["kills"] == 15
    assert (game.players[0].handle, game.players[0].role, game.players[0].champion_name) == (
        "BlueTop", "TOP", "Darius",
    )
