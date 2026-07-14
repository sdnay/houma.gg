from datetime import UTC, datetime

import pytest

from lol_ingest.freshness import evaluate_freshness
from lol_ingest.models import DataDragonVersionsRegistry
from tests.factories import make_document


@pytest.mark.parametrize(
    ("ingested", "expected_status", "expected_lag"),
    [
        ("16.13.1", "current", 0),
        ("16.11.1", "stale", 2),
        (None, "missing", None),
        ("16.14.1", "ahead", 0),
    ],
)
def test_freshness_statuses(
    ingested: str | None,
    expected_status: str,
    expected_lag: int | None,
) -> None:
    payload = ["16.12.1", "16.11.1", "16.13.1", "legacy"]
    document = make_document("versions", "https://example.test/api/versions.json", payload)
    registry = DataDragonVersionsRegistry(versions=tuple(payload), document=document)

    report = evaluate_freshness(
        registry=registry,
        locale="en_US",
        ingested_version=ingested,
    )

    assert report.official_version == "16.13.1"
    assert report.status == expected_status
    assert report.lag_versions == expected_lag
    assert report.checked_at == datetime(2026, 7, 12, 12, 0, tzinfo=UTC)
