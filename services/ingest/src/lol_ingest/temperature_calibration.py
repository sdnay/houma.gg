from __future__ import annotations

import math
from dataclasses import dataclass

from scipy.optimize import minimize_scalar  # type: ignore[import-untyped]

TEMPERATURE_ALGORITHM_VERSION = "temperature-scaling-v1"


@dataclass(frozen=True, slots=True)
class TemperatureCalibration:
    temperature: float
    calibration_observations: int
    uncalibrated_log_loss: float
    calibrated_log_loss: float


class TemperatureScaler:
    def fit(self, logits: list[float], outcomes: list[int]) -> TemperatureCalibration:
        if len(logits) != len(outcomes) or len(logits) < 100:
            raise ValueError("Temperature scaling requires 100 aligned observations")
        if any(outcome not in (0, 1) for outcome in outcomes):
            raise ValueError("Temperature scaling outcomes must be binary")

        def objective(log_temperature: float) -> float:
            return _log_loss(
                [_sigmoid(logit / math.exp(log_temperature)) for logit in logits],
                outcomes,
            )

        result = minimize_scalar(objective, bounds=(-4, 4), method="bounded")
        if not result.success:
            raise RuntimeError("Temperature scaling optimization failed")
        temperature = math.exp(float(result.x))
        return TemperatureCalibration(
            temperature=temperature,
            calibration_observations=len(logits),
            uncalibrated_log_loss=_log_loss([_sigmoid(logit) for logit in logits], outcomes),
            calibrated_log_loss=_log_loss(
                [_sigmoid(logit / temperature) for logit in logits], outcomes
            ),
        )

    def transform(self, logits: list[float], calibration: TemperatureCalibration) -> list[float]:
        if calibration.temperature <= 0:
            raise ValueError("Calibration temperature must be positive")
        return [_sigmoid(logit / calibration.temperature) for logit in logits]


def _sigmoid(value: float) -> float:
    if value >= 0:
        return 1 / (1 + math.exp(-value))
    exponent = math.exp(value)
    return exponent / (1 + exponent)


def _log_loss(probabilities: list[float], outcomes: list[int]) -> float:
    return -sum(
        outcome * math.log(min(max(probability, 1e-15), 1 - 1e-15))
        + (1 - outcome) * math.log(min(max(1 - probability, 1e-15), 1 - 1e-15))
        for probability, outcome in zip(probabilities, outcomes, strict=True)
    ) / len(outcomes)
