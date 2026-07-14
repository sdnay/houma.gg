from __future__ import annotations

from lol_ingest.temperature_calibration import TemperatureScaler


def test_temperature_scaling_reduces_overconfident_log_loss() -> None:
    logits = [6.0 if index % 4 else -6.0 for index in range(200)]
    outcomes = [1 if index % 2 else 0 for index in range(200)]

    calibration = TemperatureScaler().fit(logits, outcomes)

    assert calibration.temperature > 1
    assert calibration.calibrated_log_loss < calibration.uncalibrated_log_loss


def test_temperature_scaling_requires_a_calibration_window() -> None:
    try:
        TemperatureScaler().fit([0.0] * 20, [0] * 20)
    except ValueError as error:
        assert "100 aligned" in str(error)
    else:
        raise AssertionError("Expected calibration sample gate")
