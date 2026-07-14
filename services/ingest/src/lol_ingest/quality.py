from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from lol_ingest.models import DataDragonSnapshot

QualityStatus = Literal["passed", "warning", "failed"]
SAFE_IMAGE_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+\.png$")


class QualityPolicy(BaseModel):
    model_config = ConfigDict(frozen=True)

    minimum_champion_count: int = Field(default=150, ge=1)
    minimum_item_count: int = Field(default=500, ge=1)
    maximum_unnamed_item_ratio: float = Field(default=0.02, ge=0, le=1)
    maximum_untagged_champion_ratio: float = Field(default=0.01, ge=0, le=1)
    maximum_dangling_recipe_ratio: float = Field(default=0.01, ge=0, le=1)


class QualityCheck(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: str = Field(pattern=r"^[a-z0-9_]+$", max_length=80)
    status: QualityStatus
    observed: dict[str, int | float | str | bool]
    expectation: str = Field(max_length=500)
    details: tuple[str, ...] = ()


class QualityReport(BaseModel):
    model_config = ConfigDict(frozen=True)

    status: QualityStatus
    checks: tuple[QualityCheck, ...]


class DataQualityError(ValueError):
    """Raised when a snapshot fails a blocking quality check."""


def analyze_snapshot(
    snapshot: DataDragonSnapshot,
    policy: QualityPolicy | None = None,
) -> QualityReport:
    active_policy = policy or QualityPolicy()
    item_ids = {item_id for item_id, _ in snapshot.items}
    unnamed_item_ids = sorted(item_id for item_id, item in snapshot.items if not item.name.strip())
    untagged_champion_ids = sorted(
        champion.champion_id for champion in snapshot.champions if not champion.tags
    )
    recipe_ids = {
        recipe_id
        for _, item in snapshot.items
        for recipe_id in (*item.parsed_from_item_ids, *item.parsed_into_item_ids)
    }
    dangling_recipe_ids = sorted(recipe_ids - item_ids)
    unsafe_assets = sorted(
        [
            f"champion:{champion.champion_id}:{champion.image.full}"
            for champion in snapshot.champions
            if SAFE_IMAGE_PATTERN.fullmatch(champion.image.full) is None
        ]
        + [
            f"item:{item_id}:{item.image.full}"
            for item_id, item in snapshot.items
            if SAFE_IMAGE_PATTERN.fullmatch(item.image.full) is None
        ]
    )

    checks = (
        _minimum_count_check(
            name="champion_count",
            count=len(snapshot.champions),
            minimum=active_policy.minimum_champion_count,
        ),
        _minimum_count_check(
            name="item_count",
            count=len(snapshot.items),
            minimum=active_policy.minimum_item_count,
        ),
        _ratio_check(
            name="unnamed_items",
            affected=len(unnamed_item_ids),
            total=len(snapshot.items),
            maximum=active_policy.maximum_unnamed_item_ratio,
            details=tuple(str(item_id) for item_id in unnamed_item_ids[:20]),
        ),
        _ratio_check(
            name="untagged_champions",
            affected=len(untagged_champion_ids),
            total=len(snapshot.champions),
            maximum=active_policy.maximum_untagged_champion_ratio,
            details=tuple(str(champion_id) for champion_id in untagged_champion_ids[:20]),
        ),
        _ratio_check(
            name="dangling_recipe_items",
            affected=len(dangling_recipe_ids),
            total=max(len(recipe_ids), 1),
            maximum=active_policy.maximum_dangling_recipe_ratio,
            details=tuple(str(item_id) for item_id in dangling_recipe_ids[:20]),
        ),
        QualityCheck(
            name="asset_file_names",
            status="failed" if unsafe_assets else "passed",
            observed={"unsafe": len(unsafe_assets)},
            expectation="all image files match a safe PNG basename",
            details=tuple(unsafe_assets[:20]),
        ),
    )
    status: QualityStatus = (
        "failed"
        if any(check.status == "failed" for check in checks)
        else "warning"
        if any(check.status == "warning" for check in checks)
        else "passed"
    )
    return QualityReport(status=status, checks=checks)


def require_passing_quality(report: QualityReport) -> None:
    if report.status != "failed":
        return
    failed = ", ".join(check.name for check in report.checks if check.status == "failed")
    raise DataQualityError(f"Data quality checks failed: {failed}")


def _minimum_count_check(*, name: str, count: int, minimum: int) -> QualityCheck:
    return QualityCheck(
        name=name,
        status="passed" if count >= minimum else "failed",
        observed={"count": count},
        expectation=f"count is at least {minimum}",
    )


def _ratio_check(
    *,
    name: str,
    affected: int,
    total: int,
    maximum: float,
    details: tuple[str, ...],
) -> QualityCheck:
    ratio = affected / total if total else 0.0
    status: QualityStatus = "failed" if ratio > maximum else "warning" if affected else "passed"
    return QualityCheck(
        name=name,
        status=status,
        observed={"affected": affected, "total": total, "ratio": round(ratio, 8)},
        expectation=f"ratio is at most {maximum}",
        details=details,
    )
