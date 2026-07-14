from __future__ import annotations

import os
from collections.abc import Iterator

import psycopg
import pytest

from lol_ingest.riot_match_discovery import RiotMatchDiscoveryRepository

ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")
INGEST_URL = os.getenv("INGEST_DATABASE_URL")
INTEGRATION_ENABLED = bool(ADMIN_URL and INGEST_URL)
TEST_SLUG = "riot-discovery-integration"

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not INTEGRATION_ENABLED, reason="PostgreSQL test URLs are not configured"),
]


@pytest.fixture(autouse=True)
def clean_test_organization() -> Iterator[None]:
    _clean()
    yield
    _clean()


def test_repository_creates_one_governed_source_and_idempotent_requests() -> None:
    assert ADMIN_URL is not None
    assert INGEST_URL is not None
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        organization_row = connection.execute(
            "insert into app.organizations (name, slug) values (%s, %s) returning id",
            ("Riot Discovery Integration", TEST_SLUG),
        ).fetchone()
        assert organization_row is not None
        organization_id = organization_row[0]
        player_row = connection.execute(
            """
            insert into app.players (organization_id, handle)
            values (%s, 'Test Player') returning id
            """,
            (organization_id,),
        ).fetchone()
        assert player_row is not None
        player_id = player_row[0]
        account_row = connection.execute(
            """
            insert into app.player_accounts (
              organization_id, player_id, platform_region, game_name, tag_line,
              puuid, account_type, status, confidence, source_type
            ) values (%s, %s, 'EUW1', 'Test Player', 'QA', %s, 'official',
              'verified', 1, 'organization') returning id
            """,
            (organization_id, player_id, "p" * 78),
        ).fetchone()
        assert account_row is not None
        account_id = account_row[0]
        connection.execute(
            """
            insert into app.riot_match_discovery_jobs (
              organization_id, player_account_id, regional_route, next_scan_at
            ) values (%s, %s, 'europe', '-infinity'::timestamptz)
            """,
            (organization_id, account_id),
        )

    repository = RiotMatchDiscoveryRepository(INGEST_URL, worker_id="integration-worker")
    claim = repository.claim_next()
    assert claim is not None
    assert claim.player_account_id == account_id
    assert repository.complete(
        claim,
        ("EUW1_9000000001", "EUW1_9000000002"),
        refresh_seconds=21600,
    ) == 2

    with psycopg.connect(ADMIN_URL) as connection:
        source = connection.execute(
            """
            select system_key, status, authorization_basis
            from app.data_sources where organization_id = %s
            """,
            (organization_id,),
        ).fetchone()
        request_count_row = connection.execute(
            """
            select count(*) from app.match_ingestion_requests
            where organization_id = %s and status = 'queued'
            """,
            (organization_id,),
        ).fetchone()
        assert request_count_row is not None
        request_count = request_count_row[0]
        job = connection.execute(
            """
            select status, attempt_count, last_discovered_count, last_queued_count
            from app.riot_match_discovery_jobs where organization_id = %s
            """,
            (organization_id,),
        ).fetchone()
        attribution_count_row = connection.execute(
            """
            select count(*) from app.player_account_match_discoveries
            where organization_id = %s and player_account_id = %s
            """,
            (organization_id, account_id),
        ).fetchone()

    assert source == ("verified_roster_accounts_v1", "active", "organization_owned")
    assert request_count == 2
    assert job == ("queued", 0, 2, 2)
    assert attribution_count_row == (2,)


def _clean() -> None:
    if ADMIN_URL is None:
        return
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        connection.execute("delete from app.organizations where slug = %s", (TEST_SLUG,))
