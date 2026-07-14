from __future__ import annotations

from datetime import UTC, datetime, timedelta

from lol_ingest.draft_dataset import DraftDatasetSpec
from lol_ingest.draft_outcome_backtest import (
    DraftOutcomeBacktester,
    DraftOutcomeBacktestSpec,
    composition_features,
)


def test_outcome_model_beats_global_rate_on_stable_composition_signal() -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    split = start + timedelta(days=40)
    records = [
        _record(index, start + timedelta(days=index), blue_signal=index % 2 == 0)
        for index in range(60)
    ]
    spec = DraftOutcomeBacktestSpec(
        dataset=DraftDatasetSpec(start, start + timedelta(days=70), ("16.13",), (420,)),
        train_end=split,
        minimum_train_matches=20,
        minimum_test_matches=10,
    )

    result = DraftOutcomeBacktester().evaluate(records, spec)

    assert result.status == "passed"
    assert result.model_metrics is not None
    assert result.baseline_metrics is not None
    assert result.model_metrics.brier_score < result.baseline_metrics.brier_score
    assert result.model is not None
    assert any(feature == "champion_role:1:MID" for feature, _ in result.model.coefficients)


def test_outcome_model_refuses_an_empty_training_window() -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    spec = DraftOutcomeBacktestSpec(
        dataset=DraftDatasetSpec(start, start + timedelta(days=10), ("16.13",), (420,)),
        train_end=start + timedelta(days=5),
        minimum_train_matches=2,
        minimum_test_matches=2,
    )

    result = DraftOutcomeBacktester().evaluate([], spec)

    assert result.status == "insufficient_data"
    assert result.reason == "minimum_train_matches_not_met"
    assert result.model is None


def test_composition_features_exclude_post_draft_fields() -> None:
    record = _record(1, datetime(2026, 1, 2, tzinfo=UTC), blue_signal=True)
    record["gameDurationSeconds"] = 9_999
    record["kills"] = 500

    mapped = composition_features(record)

    assert mapped is not None
    features, outcome = mapped
    assert outcome == 1
    assert set(features) == {"patch:16.13", "champion_role:1:MID", "champion_role:2:MID"}


def _record(index: int, created_at: datetime, *, blue_signal: bool) -> dict[str, object]:
    blue_champion = 1 if blue_signal else 2
    red_champion = 2 if blue_signal else 1
    return {
        "matchId": f"TEST_{index}",
        "gameCreation": created_at.isoformat(),
        "gamePatch": "16.13",
        "teams": [
            {
                "teamId": 100,
                "win": blue_signal,
                "picks": [{"championId": blue_champion, "teamPosition": "MIDDLE"}],
            },
            {
                "teamId": 200,
                "win": not blue_signal,
                "picks": [{"championId": red_champion, "teamPosition": "MIDDLE"}],
            },
        ],
    }
