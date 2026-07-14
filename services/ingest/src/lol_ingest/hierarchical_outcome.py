from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

HIERARCHICAL_ALGORITHM_VERSION = "hierarchical-beta-binomial-v1"


@dataclass(frozen=True, slots=True)
class ChampionRoleOutcome:
    patch: str
    champion_id: int
    role: str
    won: bool


@dataclass(frozen=True, slots=True)
class HierarchicalOutcomeSnapshot:
    global_probability: float
    patch_probabilities: dict[str, float]
    role_probabilities: dict[tuple[str, str], float]
    champion_role_probabilities: dict[tuple[str, int, str], float]
    observations: int


class HierarchicalOutcomeModel:
    def __init__(
        self,
        *,
        patch_prior_strength: float = 50,
        role_prior_strength: float = 30,
        champion_prior_strength: float = 20,
    ) -> None:
        if min(patch_prior_strength, role_prior_strength, champion_prior_strength) <= 0:
            raise ValueError("Hierarchical prior strengths must be positive")
        self._patch_prior_strength = patch_prior_strength
        self._role_prior_strength = role_prior_strength
        self._champion_prior_strength = champion_prior_strength

    def fit(self, observations: Iterable[ChampionRoleOutcome]) -> HierarchicalOutcomeSnapshot:
        rows = list(observations)
        global_wins = sum(row.won for row in rows)
        global_probability = (global_wins + 0.5) / (len(rows) + 1)
        patch_counts: dict[str, list[int]] = defaultdict(lambda: [0, 0])
        role_counts: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0])
        champion_counts: dict[tuple[str, int, str], list[int]] = defaultdict(lambda: [0, 0])
        for row in rows:
            for counts in (
                patch_counts[row.patch],
                role_counts[(row.patch, row.role)],
                champion_counts[(row.patch, row.champion_id, row.role)],
            ):
                counts[0] += 1
                counts[1] += int(row.won)

        patch_probabilities = {
            patch: _posterior(counts, global_probability, self._patch_prior_strength)
            for patch, counts in patch_counts.items()
        }
        role_probabilities = {
            key: _posterior(
                counts,
                patch_probabilities.get(key[0], global_probability),
                self._role_prior_strength,
            )
            for key, counts in role_counts.items()
        }
        champion_probabilities = {
            key: _posterior(
                counts,
                role_probabilities.get(
                    (key[0], key[2]), patch_probabilities.get(key[0], global_probability)
                ),
                self._champion_prior_strength,
            )
            for key, counts in champion_counts.items()
        }
        return HierarchicalOutcomeSnapshot(
            global_probability,
            patch_probabilities,
            role_probabilities,
            champion_probabilities,
            len(rows),
        )

    def predict_complete_draft(
        self,
        snapshot: HierarchicalOutcomeSnapshot,
        patch: str,
        blue_picks: Iterable[tuple[int, str]],
        red_picks: Iterable[tuple[int, str]],
    ) -> float:
        blue = list(blue_picks)
        red = list(red_picks)
        if len(blue) != 5 or len(red) != 5:
            raise ValueError("Hierarchical outcome requires two complete five-pick teams")
        patch_probability = snapshot.patch_probabilities.get(
            patch, snapshot.global_probability
        )
        base_logit = _logit(patch_probability)
        blue_strength = sum(
            self._pick_delta(snapshot, patch, champion_id, role, patch_probability)
            for champion_id, role in blue
        ) / len(blue)
        red_strength = sum(
            self._pick_delta(snapshot, patch, champion_id, role, patch_probability)
            for champion_id, role in red
        ) / len(red)
        return _sigmoid(base_logit + blue_strength - red_strength)

    def _pick_delta(
        self,
        snapshot: HierarchicalOutcomeSnapshot,
        patch: str,
        champion_id: int,
        role: str,
        patch_probability: float,
    ) -> float:
        probability = snapshot.champion_role_probabilities.get(
            (patch, champion_id, role),
            snapshot.role_probabilities.get((patch, role), patch_probability),
        )
        return _logit(probability) - _logit(patch_probability)


def _posterior(counts: list[int], prior_probability: float, strength: float) -> float:
    games, wins = counts
    return (wins + strength * prior_probability) / (games + strength)


def _logit(probability: float) -> float:
    bounded = min(max(probability, 1e-9), 1 - 1e-9)
    return math.log(bounded / (1 - bounded))


def _sigmoid(value: float) -> float:
    if value >= 0:
        return 1 / (1 + math.exp(-value))
    exponent = math.exp(value)
    return exponent / (1 + exponent)
