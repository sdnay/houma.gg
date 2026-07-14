from __future__ import annotations

import random

from lol_ingest.causal_adaptation import (
    DoublyRobustAdaptationEstimator,
    DraftAdaptationObservation,
)


def test_doubly_robust_estimator_recovers_positive_adaptation_effect() -> None:
    randomizer = random.Random(4)
    observations = []
    for _ in range(1_200):
        opponent_pressure = randomizer.random()
        propensity = 0.2 + 0.6 * opponent_pressure
        adapted = int(randomizer.random() < propensity)
        win_probability = 0.2 + 0.25 * opponent_pressure + 0.2 * adapted
        won = int(randomizer.random() < win_probability)
        observations.append(
            DraftAdaptationObservation(
                {"opponent_pressure": opponent_pressure}, adapted, won
            )
        )

    result = DoublyRobustAdaptationEstimator().estimate(
        observations[:800], observations[800:], bootstrap_repetitions=200
    )

    assert 0.08 < result.average_treatment_effect < 0.35
    assert result.upper > 0
    assert result.clipped_propensity_fraction < 0.1


def test_doubly_robust_estimator_enforces_temporal_sample_gate() -> None:
    rows = [
        DraftAdaptationObservation({"x": float(index)}, index % 2, index % 2)
        for index in range(50)
    ]

    try:
        DoublyRobustAdaptationEstimator().estimate(rows, rows)
    except ValueError as error:
        assert "100 train and test" in str(error)
    else:
        raise AssertionError("Expected causal sample gate")
