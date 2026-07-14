from dataclasses import replace

import pytest

from lol_ingest.quality import (
    DataQualityError,
    QualityPolicy,
    analyze_snapshot,
    require_passing_quality,
)
from tests.factories import make_snapshot


def test_quality_report_passes_a_complete_fixture_with_test_thresholds() -> None:
    report = analyze_snapshot(
        make_snapshot(),
        QualityPolicy(minimum_champion_count=1, minimum_item_count=1),
    )

    assert report.status == "passed"
    assert {check.name for check in report.checks} == {
        "champion_count",
        "item_count",
        "unnamed_items",
        "untagged_champions",
        "dangling_recipe_items",
        "asset_file_names",
    }


def test_quality_report_blocks_truncated_catalogs() -> None:
    report = analyze_snapshot(make_snapshot(champion_ids=(990001,), item_ids=(990101,)))

    assert report.status == "failed"
    with pytest.raises(DataQualityError, match="champion_count, item_count"):
        require_passing_quality(report)


def test_quality_report_warns_for_a_small_number_of_unnamed_items() -> None:
    snapshot = make_snapshot()
    first_id, first_item = snapshot.items[0]
    changed = replace(
        snapshot,
        items=((first_id, first_item.model_copy(update={"name": ""})), *snapshot.items[1:]),
    )
    report = analyze_snapshot(
        changed,
        QualityPolicy(
            minimum_champion_count=1,
            minimum_item_count=1,
            maximum_unnamed_item_ratio=0.75,
        ),
    )

    assert report.status == "warning"
    assert next(check for check in report.checks if check.name == "unnamed_items").details == (
        str(first_id),
    )


def test_quality_report_rejects_unsafe_asset_file_names() -> None:
    snapshot = make_snapshot()
    champion = snapshot.champions[0]
    unsafe_image = champion.image.model_copy(update={"full": "../unsafe.png"})
    changed = replace(
        snapshot,
        champions=(champion.model_copy(update={"image": unsafe_image}), *snapshot.champions[1:]),
    )
    report = analyze_snapshot(
        changed,
        QualityPolicy(minimum_champion_count=1, minimum_item_count=1),
    )

    assert report.status == "failed"
    assert next(check for check in report.checks if check.name == "asset_file_names").details
