from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest

from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.statistical_backtest import (
    BacktestSpec,
    StatisticalBacktester,
    StatisticalBacktestService,
    prediction_metrics,
)


def test_temporal_backtest_beats_global_rate_for_stable_champion_signal() -> None:
    spec = _spec()
    records = [
        _record("2026-01-10T00:00:00+00:00"),
        _record("2026-02-10T00:00:00+00:00"),
    ]

    result = StatisticalBacktester().evaluate(records, spec)

    assert result.status == "passed"
    assert result.train_observations == 2
    assert result.test_observations == 2
    assert result.model_metrics is not None
    assert result.baseline_metrics is not None
    assert result.model_metrics.brier_score < result.baseline_metrics.brier_score


def test_temporal_backtest_refuses_to_pass_without_samples() -> None:
    result = StatisticalBacktester().evaluate([], _spec())

    assert result.status == "insufficient_data"
    assert result.reason == "minimum_train_observations_not_met"
    assert result.model_metrics is None


def test_prediction_metrics_include_calibration_and_validate_alignment() -> None:
    metrics = prediction_metrics([1, 0], [0.8, 0.2], 5)

    assert metrics.brier_score == pytest.approx(0.04)
    assert metrics.log_loss > 0
    assert metrics.expected_calibration_error == pytest.approx(0.2)
    with pytest.raises(ValueError, match="aligned"):
        prediction_metrics([], [], 5)


def test_backtest_service_writes_content_addressed_model_card(tmp_path: Path) -> None:
    class Repository:
        def iter_records(self, _: DraftDatasetSpec) -> Iterator[dict[str, object]]:
            yield _record("2026-01-10T00:00:00+00:00")
            yield _record("2026-02-10T00:00:00+00:00")

    service = StatisticalBacktestService("postgres://unused", tmp_path)
    service._repository = Repository()  # type: ignore[assignment]
    result = service.run(_spec())
    repeated = service.run(_spec())

    report = json.loads((result.output_directory / "report.json").read_text(encoding="utf-8"))
    assert result.status == "created"
    assert repeated.status == "unchanged"
    assert report["artifactSha256"] == result.artifact_sha256
    assert report["modelCard"]["dataBoundaries"]["containsPlayerIdentity"] is False


def _spec() -> BacktestSpec:
    return BacktestSpec(
        dataset=DraftDatasetSpec(
            date_from=datetime(2026, 1, 1, tzinfo=UTC),
            date_to=datetime(2026, 3, 1, tzinfo=UTC),
            patches=("16.13",),
            queue_ids=(420,),
        ),
        train_end=datetime(2026, 2, 1, tzinfo=UTC),
        minimum_train_observations=1,
        minimum_test_observations=1,
        calibration_bins=5,
    )


def _record(creation: str) -> dict[str, object]:
    return {
        "matchId": creation,
        "gameCreation": creation,
        "gamePatch": "16.13",
        "teams": [
            {
                "win": True,
                "picks": [{"championId": 266, "teamPosition": "TOP"}],
            },
            {
                "win": False,
                "picks": [{"championId": 86, "teamPosition": "TOP"}],
            },
        ],
    }
