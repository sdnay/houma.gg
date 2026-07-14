from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import UTC, datetime

import psycopg
import pytest

from lol_ingest.pro_account_registry import (
    DownloadedProAccountRegistry,
    ProAccountRegistryDocument,
    ProAccountRegistryRepository,
)

ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")
INGEST_URL = os.getenv("INGEST_DATABASE_URL")
INTEGRATION_ENABLED = bool(ADMIN_URL and INGEST_URL)
TEST_SLUG = "pro-account-registry-integration"
EXTERNAL_PLAYER_ID = "registry-integration-player"
TEST_REGISTRY_KEY = "test_public_pro_accounts_v1"

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not INTEGRATION_ENABLED, reason="PostgreSQL test URLs are not configured"),
]


@pytest.fixture(autouse=True)
def clean_registry_fixture() -> Iterator[None]:
    _clean()
    yield
    _clean()


def test_registry_projects_documented_account_and_queues_account_v1() -> None:
    assert ADMIN_URL is not None
    assert INGEST_URL is not None
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        organization = connection.execute(
            "insert into app.organizations (name, slug) values (%s, %s) returning id",
            ("Registry Integration", TEST_SLUG),
        ).fetchone()
        assert organization is not None
        organization_id = organization[0]
        player = connection.execute(
            """
            insert into app.players (organization_id, handle)
            values (%s, 'Registry Pro') returning id
            """,
            (organization_id,),
        ).fetchone()
        esports_player = connection.execute(
            """
            insert into esports_reference.players (
              provider, external_player_id, slug, handle, source_content_sha256
            ) values ('pandascore', %s, %s, 'Registry Pro', %s) returning id
            """,
            (EXTERNAL_PLAYER_ID, EXTERNAL_PLAYER_ID, "a" * 64),
        ).fetchone()
        assert player is not None and esports_player is not None
        connection.execute(
            """
            insert into app.player_esports_links (
              organization_id, player_id, esports_player_id
            ) values (%s, %s, %s)
            """,
            (organization_id, player[0], esports_player[0]),
        )
        connection.execute(
            """
            insert into esports_reference.pro_account_registry_schedules (registry_key)
            values (%s) on conflict (registry_key) do nothing
            """,
            (TEST_REGISTRY_KEY,),
        )
        connection.execute(
            """
            update esports_reference.pro_account_registry_schedules
            set status = 'idle', next_run_at = now(), attempt_count = 0,
                lease_owner = null, lease_expires_at = null
            where registry_key = %s
            """,
            (TEST_REGISTRY_KEY,),
        )

    repository = ProAccountRegistryRepository(INGEST_URL, registry_key=TEST_REGISTRY_KEY)
    claim = repository.claim_due(worker_id="registry-integration-worker")
    assert claim is not None
    generated_at = datetime.now(UTC)
    document = ProAccountRegistryDocument.model_validate(
        {
            "schemaVersion": 1,
            "generatedAt": generated_at.isoformat(),
            "accounts": [
                {
                    "provider": "pandascore",
                    "externalPlayerId": EXTERNAL_PLAYER_ID,
                    "platformRegion": "EUW1",
                    "gameName": "Registry Pro",
                    "tagLine": "PRO",
                    "accountType": "soloq",
                    "attestation": "team_published",
                    "sourceUrl": "https://team.example/registry-pro",
                    "observedAt": generated_at.isoformat(),
                }
            ],
        }
    )
    result = repository.sync(
        claim,
        DownloadedProAccountRegistry(document, "b" * 64),
        source_url="https://registry.example/public-pro-accounts-v1.json",
        refresh_seconds=21600,
    )

    assert result.account_count == 1
    assert result.projected_account_count == 1
    assert result.conflict_count == 0
    with psycopg.connect(ADMIN_URL) as connection:
        account = connection.execute(
            """
            select status, confidence, source_type, puuid
            from app.player_accounts where organization_id = %s
            """,
            (organization_id,),
        ).fetchone()
        evidence = connection.execute(
            """
            select source_type, source_reference, created_by_subject
            from app.account_evidence where organization_id = %s
            """,
            (organization_id,),
        ).fetchone()
        resolution = connection.execute(
            """
            select status, regional_route from app.riot_account_resolution_jobs
            where organization_id = %s
            """,
            (organization_id,),
        ).fetchone()
    assert account == ("verified", pytest.approx(1), "public_documentation", None)
    assert evidence == (
        "public_documentation",
        "https://team.example/registry-pro",
        "platform:pro-account-registry",
    )
    assert resolution == ("queued", "europe")


def _clean() -> None:
    if ADMIN_URL is None:
        return
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        connection.execute("delete from app.organizations where slug = %s", (TEST_SLUG,))
        connection.execute(
            """
            delete from esports_reference.pro_player_accounts accounts
            using esports_reference.players players
            where accounts.esports_player_id = players.id
              and players.external_player_id = %s
            """,
            (EXTERNAL_PLAYER_ID,),
        )
        connection.execute(
            "delete from esports_reference.players where external_player_id = %s",
            (EXTERNAL_PLAYER_ID,),
        )
        connection.execute(
            "delete from esports_reference.pro_account_registry_runs where source_url = %s",
            ("https://registry.example/public-pro-accounts-v1.json",),
        )
        connection.execute(
            "delete from esports_reference.pro_account_registry_schedules where registry_key = %s",
            (TEST_REGISTRY_KEY,),
        )
