from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

import psycopg
from psycopg.rows import dict_row
from pydantic import BaseModel, ConfigDict, Field

from lol_ingest.models import DataDragonVersionsRegistry

FreshnessStatus = Literal["current", "stale", "missing", "ahead"]
MODERN_VERSION_PATTERN = re.compile(r"^([0-9]+)\.([0-9]+)\.([0-9]+)$")


class FreshnessReport(BaseModel):
    model_config = ConfigDict(frozen=True)

    source: str = "data_dragon"
    locale: str = Field(pattern=r"^[a-z]{2}_[A-Z]{2}$")
    official_version: str
    ingested_version: str | None
    status: FreshnessStatus
    lag_versions: int | None = Field(ge=0)
    registry_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    checked_at: datetime


@dataclass(frozen=True, slots=True)
class PersistedFreshness:
    id: int
    report: FreshnessReport


class FreshnessRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def check_and_record(
        self,
        *,
        registry: DataDragonVersionsRegistry,
        locale: str,
    ) -> PersistedFreshness:
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.transaction(),
        ):
            row = connection.execute(
                """
                select p.data_dragon_version
                from riot_static.patch_locales pl
                join riot_static.patches p on p.id = pl.patch_id
                where pl.locale = %s
                order by
                  p.version_major desc,
                  p.version_minor desc,
                  p.version_build desc,
                  p.id desc
                limit 1
                """,
                (locale,),
            ).fetchone()
            ingested_version = str(row["data_dragon_version"]) if row is not None else None
            report = evaluate_freshness(
                registry=registry,
                locale=locale,
                ingested_version=ingested_version,
            )
            inserted = connection.execute(
                """
                insert into riot_static.source_freshness_checks (
                  source,
                  locale,
                  official_version,
                  ingested_version,
                  status,
                  lag_versions,
                  registry_sha256,
                  checked_at
                ) values (%s, %s, %s, %s, %s, %s, %s, %s)
                returning id
                """,
                (
                    report.source,
                    report.locale,
                    report.official_version,
                    report.ingested_version,
                    report.status,
                    report.lag_versions,
                    report.registry_sha256,
                    report.checked_at,
                ),
            ).fetchone()
            if inserted is None:
                raise RuntimeError("Freshness check insert did not return an id")
        return PersistedFreshness(id=int(inserted["id"]), report=report)


def evaluate_freshness(
    *,
    registry: DataDragonVersionsRegistry,
    locale: str,
    ingested_version: str | None,
) -> FreshnessReport:
    modern_versions = sorted(
        {
            (_parse_modern_version(version), version)
            for version in registry.versions
            if MODERN_VERSION_PATTERN.fullmatch(version)
        },
        reverse=True,
    )
    if not modern_versions:
        raise ValueError("Data Dragon registry contains no modern versions")

    official_tuple, official_version = modern_versions[0]
    status: FreshnessStatus
    lag_versions: int | None
    if ingested_version is None:
        status = "missing"
        lag_versions = None
    else:
        ingested_tuple = _parse_modern_version(ingested_version)
        if ingested_tuple == official_tuple:
            status = "current"
            lag_versions = 0
        elif ingested_tuple > official_tuple:
            status = "ahead"
            lag_versions = 0
        else:
            status = "stale"
            lag_versions = sum(
                version_tuple > ingested_tuple for version_tuple, _ in modern_versions
            )

    return FreshnessReport(
        locale=locale,
        official_version=official_version,
        ingested_version=ingested_version,
        status=status,
        lag_versions=lag_versions,
        registry_sha256=registry.document.checksum,
        checked_at=registry.document.fetched_at,
    )


def _parse_modern_version(value: str) -> tuple[int, int, int]:
    match = MODERN_VERSION_PATTERN.fullmatch(value)
    if match is None:
        raise ValueError(f"Unsupported modern Data Dragon version: {value}")
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))
