from __future__ import annotations

from datetime import UTC, datetime

import pytest

from lol_ingest.aram_corpus import (
    AramChampionMetric,
    AramCorpusRefreshResult,
    AramCorpusRefreshService,
    AramCorpusSnapshot,
    AramCorpusWindow,
    AramCoverageMetric,
    champion_metric,
    item_metric,
)


def test_metrics_use_smoothed_outcomes_and_explicit_uncertainty() -> None:
    champion = champion_metric(champion_id=147, observations=100, wins=55)
    item = item_metric(
        champion_id=147,
        item_id=6653,
        champion_observations=100,
        item_observations=40,
        wins=24,
    )

    assert champion.posterior_win_rate == pytest.approx(55.5 / 101)
    assert champion.win_rate_lower < champion.posterior_win_rate < champion.win_rate_upper
    assert item.selection_rate == 0.4
    assert item.win_rate_lower < item.posterior_win_rate < item.win_rate_upper


def test_item_observations_cannot_exceed_champion_observations() -> None:
    with pytest.raises(ValueError, match="cannot exceed"):
        item_metric(
            champion_id=147,
            item_id=6653,
            champion_observations=4,
            item_observations=5,
            wins=2,
        )


def test_refresh_synchronizes_global_matches_before_building_windows() -> None:
    window = AramCorpusWindow(patch="16.13", queue_id=2400)
    champion = AramChampionMetric(
        champion_id=147,
        observations=10,
        wins=6,
        posterior_win_rate=0.590909,
        win_rate_lower=0.31267,
        win_rate_upper=0.83182,
    )
    snapshot = AramCorpusSnapshot(
        window=window,
        source_match_count=1,
        source_participant_count=10,
        source_content_sha256="a" * 64,
        coverage=(
            AramCoverageMetric(
                regional_route="europe",
                matches=1,
                participants=10,
                first_game_at=datetime(2026, 7, 14, tzinfo=UTC),
                last_game_at=datetime(2026, 7, 14, tzinfo=UTC),
            ),
        ),
        champions=(champion,),
        items=(),
    )

    class Store:
        def __init__(self) -> None:
            self.calls: list[str] = []

        def synchronize_matches(self) -> int:
            self.calls.append("sync")
            return 12

        def list_candidate_windows(self, *, limit: int) -> tuple[AramCorpusWindow, ...]:
            self.calls.append(f"list:{limit}")
            return (window,)

        def build_snapshot(self, selected: AramCorpusWindow) -> AramCorpusSnapshot:
            self.calls.append("build")
            assert selected == window
            return snapshot

        def persist(self, selected: AramCorpusSnapshot) -> AramCorpusRefreshResult:
            self.calls.append("persist")
            assert selected == snapshot
            return AramCorpusRefreshResult(
                status="created",
                run_id=9,
                patch=window.patch,
                queue_id=window.queue_id,
                source_match_count=1,
                source_participant_count=10,
                champion_metric_count=1,
                item_metric_count=0,
                source_content_sha256="a" * 64,
            )

    store = Store()
    summary = AramCorpusRefreshService(store).refresh(limit=3)

    assert store.calls == ["sync", "list:3", "build", "persist"]
    assert summary.synchronized_matches == 12
    assert summary.results[0].queue_id == 2400
