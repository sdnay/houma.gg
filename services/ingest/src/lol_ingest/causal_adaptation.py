from __future__ import annotations

import random
from dataclasses import dataclass

import numpy as np
from sklearn.feature_extraction import DictVectorizer  # type: ignore[import-untyped]
from sklearn.linear_model import LogisticRegression  # type: ignore[import-untyped]

CAUSAL_ALGORITHM_VERSION = "draft-adaptation-aipw-v1"


@dataclass(frozen=True, slots=True)
class DraftAdaptationObservation:
    features: dict[str, float]
    adapted: int
    won: int

    def __post_init__(self) -> None:
        if self.adapted not in (0, 1) or self.won not in (0, 1):
            raise ValueError("Adaptation treatment and outcome must be binary")


@dataclass(frozen=True, slots=True)
class CausalEffectEstimate:
    average_treatment_effect: float
    lower: float
    upper: float
    confidence_level: float
    train_observations: int
    evaluation_observations: int
    clipped_propensity_fraction: float
    method: str = "augmented_inverse_probability_weighting"


class DoublyRobustAdaptationEstimator:
    def estimate(
        self,
        train: list[DraftAdaptationObservation],
        evaluation: list[DraftAdaptationObservation],
        *,
        bootstrap_repetitions: int = 500,
        propensity_floor: float = 0.05,
        confidence_level: float = 0.95,
        seed: int = 0,
    ) -> CausalEffectEstimate:
        if len(train) < 100 or len(evaluation) < 100:
            raise ValueError("Causal adaptation estimation requires 100 train and test rows")
        if bootstrap_repetitions < 100 or not 0 < propensity_floor < 0.5:
            raise ValueError("Causal adaptation bootstrap or positivity parameters are invalid")
        if {row.adapted for row in train} != {0, 1}:
            raise ValueError("Causal adaptation training requires both treatment groups")
        if {row.won for row in train} != {0, 1}:
            raise ValueError("Causal adaptation training requires both outcomes")

        vectorizer = DictVectorizer(sparse=True, sort=True)
        train_matrix = vectorizer.fit_transform(row.features for row in train)
        evaluation_matrix = vectorizer.transform(row.features for row in evaluation)
        for matrix in (train_matrix, evaluation_matrix):
            matrix.indices = matrix.indices.astype("int32")
            matrix.indptr = matrix.indptr.astype("int32")
        treatments = np.asarray([row.adapted for row in train])
        outcomes = np.asarray([row.won for row in train])

        propensity_model = _logistic().fit(train_matrix, treatments)
        treated_model = _logistic().fit(train_matrix[treatments == 1], outcomes[treatments == 1])
        control_model = _logistic().fit(train_matrix[treatments == 0], outcomes[treatments == 0])
        raw_propensity = propensity_model.predict_proba(evaluation_matrix)[:, 1]
        propensity = np.clip(raw_propensity, propensity_floor, 1 - propensity_floor)
        treated_outcome = treated_model.predict_proba(evaluation_matrix)[:, 1]
        control_outcome = control_model.predict_proba(evaluation_matrix)[:, 1]
        observed_treatment = np.asarray([row.adapted for row in evaluation])
        observed_outcome = np.asarray([row.won for row in evaluation])
        scores = (
            treated_outcome
            - control_outcome
            + observed_treatment * (observed_outcome - treated_outcome) / propensity
            - (1 - observed_treatment)
            * (observed_outcome - control_outcome)
            / (1 - propensity)
        )
        estimates = _bootstrap_means(scores, bootstrap_repetitions, seed)
        alpha = (1 - confidence_level) / 2
        return CausalEffectEstimate(
            average_treatment_effect=float(np.mean(scores)),
            lower=float(np.quantile(estimates, alpha)),
            upper=float(np.quantile(estimates, 1 - alpha)),
            confidence_level=confidence_level,
            train_observations=len(train),
            evaluation_observations=len(evaluation),
            clipped_propensity_fraction=float(np.mean(raw_propensity != propensity)),
        )


def _logistic() -> LogisticRegression:
    return LogisticRegression(C=1, solver="liblinear", max_iter=1_000, random_state=0)


def _bootstrap_means(values: np.ndarray, repetitions: int, seed: int) -> list[float]:
    randomizer = random.Random(seed)
    return [
        float(np.mean([values[randomizer.randrange(len(values))] for _ in values]))
        for _ in range(repetitions)
    ]
