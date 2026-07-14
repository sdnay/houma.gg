from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import UTC, datetime
from hashlib import sha256

import psycopg
import pytest
from psycopg.rows import dict_row

from lol_ingest.esports_matches import EsportsMatchRepository
from lol_ingest.esports_provider import (
    EsportsMatch,
    EsportsMatchPage,
    EsportsMatchTeam,
)

ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")
INGEST_URL = os.getenv("INGEST_DATABASE_URL")
RUNTIME_URL = os.getenv("TEST_DATABASE_RUNTIME_URL")
INTEGRATION_ENABLED = bool(ADMIN_URL and INGEST_URL and RUNTIME_URL)
MATCH_EXTERNAL_ID = "qa-professional-match-99001"
TEAM_EXTERNAL_IDS = ("qa-professional-team-99001", "qa-professional-team-99002")
PAGE_SHA256 = sha256(("e" * 64).encode()).hexdigest()

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not INTEGRATION_ENABLED, reason="PostgreSQL test URLs are not configured"),
]


@pytest.fixture(autouse=True)
def clean_esports_match_fixture() -> Iterator[None]:
    _clean_esports_match()
    yield
    _clean_esports_match()


def test_match_repository_persists_fixture_teams_and_feed_capability() -> None:
    assert INGEST_URL is not None
    assert ADMIN_URL is not None
    repository = EsportsMatchRepository(INGEST_URL)
    result = repository.sync_page(_match_page())

    assert result.match_count == 1
    assert result.team_count == 2

    with psycopg.connect(ADMIN_URL, row_factory=dict_row) as connection:
        match = connection.execute(
            """
            select id, status, catalog_region, draft_feed_capability
            from esports_reference.matches
            where provider = 'pandascore' and external_match_id = %s
            """,
            (MATCH_EXTERNAL_ID,),
        ).fetchone()
        teams = connection.execute(
            """
            select match_teams.position, match_teams.name, match_teams.score
            from esports_reference.match_teams match_teams
            join esports_reference.matches matches on matches.id = match_teams.match_id
            where matches.external_match_id = %s
            order by match_teams.position
            """,
            (MATCH_EXTERNAL_ID,),
        ).fetchall()

    assert match is not None
    assert match["status"] == "running"
    assert match["catalog_region"] == "EMEA"
    assert match["draft_feed_capability"] == "champion_state"
    assert [(team["name"], team["score"]) for team in teams] == [
        ("Blue QA", 1),
        ("Red QA", 0),
    ]


def test_runtime_api_role_cannot_write_professional_match_catalog() -> None:
    assert RUNTIME_URL is not None
    with (
        psycopg.connect(RUNTIME_URL) as connection,
        pytest.raises(psycopg.errors.InsufficientPrivilege),
    ):
        connection.execute(
            """
            insert into esports_reference.matches (
              provider, external_match_id, slug, name, status,
              catalog_region, source_content_sha256
            ) values (
              'pandascore', 'forbidden', 'forbidden', 'Forbidden', 'not_started',
              'INTERNATIONAL', %s
            )
            """,
            ("f" * 64,),
        )


def _match_page() -> EsportsMatchPage:
    teams = (
        EsportsMatchTeam(
            external_id=TEAM_EXTERNAL_IDS[0],
            slug="blue-qa-99001",
            name="Blue QA",
            acronym="BQA",
            region="FR",
            catalog_region="EMEA",
            image_url=None,
            score=1,
            winner=False,
        ),
        EsportsMatchTeam(
            external_id=TEAM_EXTERNAL_IDS[1],
            slug="red-qa-99002",
            name="Red QA",
            acronym="RQA",
            region="DE",
            catalog_region="EMEA",
            image_url=None,
            score=0,
            winner=False,
        ),
    )
    match = EsportsMatch(
        provider="pandascore",
        external_id=MATCH_EXTERNAL_ID,
        slug="blue-qa-vs-red-qa-99001",
        name="Blue QA vs Red QA",
        status="running",
        scheduled_at=datetime(2026, 7, 13, 12, tzinfo=UTC),
        begin_at=datetime(2026, 7, 13, 12, 3, tzinfo=UTC),
        end_at=None,
        match_type="best_of",
        number_of_games=3,
        league_name="LEC QA",
        league_slug="lec-qa",
        league_image_url=None,
        series_name="QA Summer",
        tournament_name="QA Week 1",
        catalog_region="EMEA",
        live_supported=True,
        draft_feed_capability="champion_state",
        teams=teams,
        provider_updated_at=datetime(2026, 7, 13, 12, 5, tzinfo=UTC),
        source_content_sha256="e" * 64,
    )
    return EsportsMatchPage(
        scope="running",
        matches=(match,),
        page=1,
        total=1,
        next_page=None,
    )


def _clean_esports_match() -> None:
    if ADMIN_URL is None:
        return
    with psycopg.connect(ADMIN_URL) as connection, connection.transaction():
        connection.execute(
            "delete from esports_reference.matches where external_match_id = %s",
            (MATCH_EXTERNAL_ID,),
        )
        connection.execute(
            "delete from esports_reference.teams where external_team_id = any(%s)",
            (list(TEAM_EXTERNAL_IDS),),
        )
        connection.execute(
            """
            delete from esports_reference.sync_runs
            where resource_type = 'competition_schedule'
              and external_resource_id = 'running:1'
              and source_content_sha256 = %s
            """,
            (PAGE_SHA256,),
        )
