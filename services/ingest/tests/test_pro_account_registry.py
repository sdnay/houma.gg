from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from lol_ingest.pro_account_registry import (
    ProAccountRegistryClient,
    ProAccountRegistryDocument,
    parse_leaguepedia_soloqueue_ids,
)


def _document() -> dict[str, object]:
    generated_at = datetime.now(UTC)
    return {
        "schemaVersion": 1,
        "generatedAt": generated_at.isoformat(),
        "accounts": [
            {
                "provider": "pandascore",
                "externalPlayerId": "player-137",
                "platformRegion": "EUW1",
                "gameName": "Documented Pro",
                "tagLine": "EUW",
                "accountType": "soloq",
                "attestation": "player_published",
                "sourceUrl": "https://team.example/players/documented-pro",
                "observedAt": (generated_at - timedelta(hours=1)).isoformat(),
            }
        ],
    }


def test_registry_requires_exact_documented_accounts() -> None:
    registry = ProAccountRegistryDocument.model_validate(_document())

    assert registry.schema_version == 1
    assert registry.accounts[0].external_player_id == "player-137"
    assert str(registry.accounts[0].source_url).startswith("https://")


def test_registry_rejects_case_insensitive_duplicate_identities() -> None:
    document = _document()
    accounts = document["accounts"]
    assert isinstance(accounts, list)
    accounts.append({**accounts[0], "gameName": "documented pro", "tagLine": "euw"})

    with pytest.raises(ValidationError, match="duplicate account identity"):
        ProAccountRegistryDocument.model_validate(document)


def test_registry_rejects_future_evidence_and_non_https_sources() -> None:
    document = _document()
    accounts = document["accounts"]
    assert isinstance(accounts, list)
    accounts[0]["observedAt"] = (datetime.now(UTC) + timedelta(days=1)).isoformat()

    with pytest.raises(ValidationError, match="observedAt"):
        ProAccountRegistryDocument.model_validate(document)
    with pytest.raises(ValueError, match="HTTPS"):
        ProAccountRegistryClient(source_url="http://registry.example/accounts.json")


def test_leaguepedia_parser_keeps_only_complete_supported_riot_ids() -> None:
    value = (
        "'''EUW:''' G2 Caps#1323 <br>'''CN:''' legacyWithoutTag <br>"
        "'''NA:''' G2 Caps#LOL1<br>'''KR:''' old account, second old account<br>"
        "'''BR:''' G2G2G2#G2G2"
    )

    assert parse_leaguepedia_soloqueue_ids(value) == (
        ("EUW1", "G2 Caps", "1323"),
        ("NA1", "G2 Caps", "LOL1"),
        ("BR1", "G2G2G2", "G2G2"),
    )
