from __future__ import annotations

import json
import math
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from hashlib import sha256
from itertools import combinations
from typing import Literal, cast

import psycopg
from psycopg.types.json import Jsonb

from lol_ingest.draft_dataset import DraftDatasetRepository, DraftDatasetSpec

ALGORITHM_VERSION = "champion-baseline-v3"
PRIOR_ALPHA = 0.5
PRIOR_BETA = 0.5
WILSON_Z = 1.959963984540054
ROLE_MAP = {
    "TOP": "TOP",
    "JUNGLE": "JGL",
    "MIDDLE": "MID",
    "BOTTOM": "BOT",
    "UTILITY": "SUP",
}
BaselineStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class ChampionPatchMetric:
    patch: str
    champion_id: int
    team_opportunities: int
    picks: int
    bans: int
    wins: int
    pick_rate: float
    ban_rate: float
    presence_rate: float
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float
    pick_rate_lower: float
    pick_rate_upper: float
    ban_rate_lower: float
    ban_rate_upper: float
    presence_rate_lower: float
    presence_rate_upper: float
    pick_priority_score: float
    ban_priority_score: float
    meta_priority_score: float


@dataclass(frozen=True, slots=True)
class ChampionRoleMetric:
    patch: str
    champion_id: int
    role: str
    role_opportunities: int
    picks: int
    wins: int
    pick_rate: float
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float
    pick_rate_lower: float
    pick_rate_upper: float
    role_priority_score: float


@dataclass(frozen=True, slots=True)
class ChampionSynergyMetric:
    patch: str
    champion_a_id: int
    champion_a_role: str
    champion_b_id: int
    champion_b_role: str
    games: int
    wins: int
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float
    expected_win_rate: float
    synergy_lift: float


@dataclass(frozen=True, slots=True)
class ChampionCounterMetric:
    patch: str
    champion_id: int
    role: str
    opponent_champion_id: int
    opponent_role: str
    games: int
    wins: int
    posterior_win_rate: float
    win_rate_lower: float
    win_rate_upper: float
    expected_win_rate: float
    counter_lift: float


@dataclass(frozen=True, slots=True)
class StatisticalBaseline:
    source_match_count: int
    source_content_sha256: str
    patch_metrics: tuple[ChampionPatchMetric, ...]
    role_metrics: tuple[ChampionRoleMetric, ...]
    synergy_metrics: tuple[ChampionSynergyMetric, ...]
    counter_metrics: tuple[ChampionCounterMetric, ...]


@dataclass(frozen=True, slots=True)
class BaselinePersistResult:
    status: BaselineStatus
    run_id: int
    source_match_count: int
    patch_metric_count: int
    role_metric_count: int
    synergy_metric_count: int
    counter_metric_count: int
    source_content_sha256: str


class StatisticalBaselineCalculator:
    def calculate(self, records: Iterable[dict[str, object]]) -> StatisticalBaseline:
        content_hash = sha256()
        match_count = 0
        team_opportunities: dict[str, int] = defaultdict(int)
        role_opportunities: dict[tuple[str, str], int] = defaultdict(int)
        patch_counts: dict[tuple[str, int], list[int]] = defaultdict(lambda: [0, 0, 0])
        role_counts: dict[tuple[str, int, str], list[int]] = defaultdict(lambda: [0, 0])
        synergy_counts: dict[tuple[str, int, str, int, str], list[int]] = defaultdict(
            lambda: [0, 0]
        )
        counter_counts: dict[tuple[str, int, str, int, str], list[int]] = defaultdict(
            lambda: [0, 0]
        )

        for record in records:
            content_hash.update((_canonical_json(record) + "\n").encode())
            match_count += 1
            patch = str(record["gamePatch"])
            teams = cast(list[dict[str, object]], record["teams"])
            compositions: list[tuple[bool, list[tuple[int, str]]]] = []
            for team in teams:
                team_opportunities[patch] += 1
                won = bool(team["win"])
                composition: list[tuple[int, str]] = []
                for ban in cast(list[dict[str, object]], team["bans"]):
                    champion_id = ban.get("championId")
                    if not bool(ban.get("isSkipped")) and isinstance(champion_id, int):
                        patch_counts[(patch, champion_id)][1] += 1
                for pick in cast(list[dict[str, object]], team["picks"]):
                    champion_id = int(cast(int, pick["championId"]))
                    patch_counter = patch_counts[(patch, champion_id)]
                    patch_counter[0] += 1
                    patch_counter[2] += int(won)
                    role = ROLE_MAP.get(str(pick.get("teamPosition", "")))
                    if role:
                        composition.append((champion_id, role))
                        role_opportunities[(patch, role)] += 1
                        role_counter = role_counts[(patch, champion_id, role)]
                        role_counter[0] += 1
                        role_counter[1] += int(won)
                compositions.append((won, composition))
                for left, right in combinations(sorted(composition), 2):
                    key = (patch, left[0], left[1], right[0], right[1])
                    synergy_counts[key][0] += 1
                    synergy_counts[key][1] += int(won)

            if len(compositions) == 2:
                for team_index, (won, composition) in enumerate(compositions):
                    opponents = compositions[1 - team_index][1]
                    for champion_id, role in composition:
                        for opponent_id, opponent_role in opponents:
                            if champion_id == opponent_id:
                                continue
                            key = (patch, champion_id, role, opponent_id, opponent_role)
                            counter_counts[key][0] += 1
                            counter_counts[key][1] += int(won)

        patch_metrics = tuple(
            self._patch_metric(patch, champion_id, counts, team_opportunities[patch])
            for (patch, champion_id), counts in sorted(patch_counts.items())
        )
        role_metrics = tuple(
            self._role_metric(
                patch,
                champion_id,
                role,
                counts,
                role_opportunities[(patch, role)],
            )
            for (patch, champion_id, role), counts in sorted(role_counts.items())
        )
        individual_rates = {
            (metric.patch, metric.champion_id, metric.role): metric.posterior_win_rate
            for metric in role_metrics
        }
        synergy_metrics = tuple(
            self._synergy_metric(key, counts, individual_rates)
            for key, counts in sorted(synergy_counts.items())
        )
        counter_metrics = tuple(
            self._counter_metric(key, counts, individual_rates)
            for key, counts in sorted(counter_counts.items())
        )
        return StatisticalBaseline(
            source_match_count=match_count,
            source_content_sha256=content_hash.hexdigest(),
            patch_metrics=patch_metrics,
            role_metrics=role_metrics,
            synergy_metrics=synergy_metrics,
            counter_metrics=counter_metrics,
        )

    def _patch_metric(
        self, patch: str, champion_id: int, counts: list[int], opportunities: int
    ) -> ChampionPatchMetric:
        picks, bans, wins = counts
        lower, upper = wilson_interval(wins, picks)
        pick_lower, pick_upper = wilson_interval(picks, opportunities)
        ban_lower, ban_upper = wilson_interval(bans, opportunities)
        presence_lower, presence_upper = wilson_interval(
            min(picks + bans, opportunities), opportunities
        )
        return ChampionPatchMetric(
            patch=patch,
            champion_id=champion_id,
            team_opportunities=opportunities,
            picks=picks,
            bans=bans,
            wins=wins,
            pick_rate=picks / opportunities,
            ban_rate=bans / opportunities,
            presence_rate=min((picks + bans) / opportunities, 1.0),
            posterior_win_rate=posterior_mean(wins, picks),
            win_rate_lower=lower,
            win_rate_upper=upper,
            pick_rate_lower=pick_lower,
            pick_rate_upper=pick_upper,
            ban_rate_lower=ban_lower,
            ban_rate_upper=ban_upper,
            presence_rate_lower=presence_lower,
            presence_rate_upper=presence_upper,
            pick_priority_score=pick_lower * 100,
            ban_priority_score=ban_lower * 100,
            meta_priority_score=presence_lower * 100,
        )

    def _role_metric(
        self,
        patch: str,
        champion_id: int,
        role: str,
        counts: list[int],
        opportunities: int,
    ) -> ChampionRoleMetric:
        picks, wins = counts
        lower, upper = wilson_interval(wins, picks)
        pick_lower, pick_upper = wilson_interval(picks, opportunities)
        return ChampionRoleMetric(
            patch=patch,
            champion_id=champion_id,
            role=role,
            role_opportunities=opportunities,
            picks=picks,
            wins=wins,
            pick_rate=picks / opportunities,
            posterior_win_rate=posterior_mean(wins, picks),
            win_rate_lower=lower,
            win_rate_upper=upper,
            pick_rate_lower=pick_lower,
            pick_rate_upper=pick_upper,
            role_priority_score=pick_lower * 100,
        )

    def _synergy_metric(
        self,
        key: tuple[str, int, str, int, str],
        counts: list[int],
        individual_rates: dict[tuple[str, int, str], float],
    ) -> ChampionSynergyMetric:
        patch, champion_a_id, champion_a_role, champion_b_id, champion_b_role = key
        games, wins = counts
        posterior = posterior_mean(wins, games)
        lower, upper = wilson_interval(wins, games)
        expected = (
            individual_rates[(patch, champion_a_id, champion_a_role)]
            + individual_rates[(patch, champion_b_id, champion_b_role)]
        ) / 2
        return ChampionSynergyMetric(
            patch, champion_a_id, champion_a_role, champion_b_id, champion_b_role,
            games, wins, posterior, lower, upper, expected, posterior - expected
        )

    def _counter_metric(
        self,
        key: tuple[str, int, str, int, str],
        counts: list[int],
        individual_rates: dict[tuple[str, int, str], float],
    ) -> ChampionCounterMetric:
        patch, champion_id, role, opponent_champion_id, opponent_role = key
        games, wins = counts
        posterior = posterior_mean(wins, games)
        lower, upper = wilson_interval(wins, games)
        expected = individual_rates[(patch, champion_id, role)]
        return ChampionCounterMetric(
            patch, champion_id, role, opponent_champion_id, opponent_role,
            games, wins, posterior, lower, upper, expected, posterior - expected
        )


class StatisticalBaselineService:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._source = DraftDatasetRepository(database_url)

    def build(self, spec: DraftDatasetSpec) -> BaselinePersistResult:
        baseline = StatisticalBaselineCalculator().calculate(self._source.iter_records(spec))
        spec_sha256 = sha256(_canonical_json(spec.canonical_filters).encode()).hexdigest()
        with psycopg.connect(self._database_url) as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    insert into lol_analytics.baseline_runs (
                      schema_version, algorithm_version, dataset_kind, filters, parameters,
                      spec_sha256, source_match_count, source_content_sha256, status
                    ) values (1, %s, 'match_champion_baseline', %s, %s, %s, %s, %s, %s)
                    on conflict (algorithm_version, spec_sha256, source_content_sha256) do nothing
                    returning id
                    """,
                    (
                        ALGORITHM_VERSION,
                        Jsonb(spec.canonical_filters),
                        Jsonb({
                            "winRatePrior": {"alpha": PRIOR_ALPHA, "beta": PRIOR_BETA},
                            "uncertainty": {"method": "wilson_score", "z": WILSON_Z},
                        }),
                        spec_sha256,
                        baseline.source_match_count,
                        baseline.source_content_sha256,
                        "completed" if baseline.source_match_count else "empty",
                    ),
                )
                created = cursor.fetchone()
                if created is None:
                    cursor.execute(
                        """select id from lol_analytics.baseline_runs
                        where algorithm_version = %s and spec_sha256 = %s
                          and source_content_sha256 = %s""",
                        (ALGORITHM_VERSION, spec_sha256, baseline.source_content_sha256),
                    )
                    existing = cursor.fetchone()
                    if existing is None:
                        raise RuntimeError("Existing statistical baseline run could not be loaded")
                    run_id = int(existing[0])
                    status: BaselineStatus = "unchanged"
                else:
                    run_id = int(created[0])
                    status = "created"
                    cursor.executemany(
                        """
                        insert into lol_analytics.champion_patch_metrics (
                          baseline_run_id, patch, champion_id, team_opportunities,
                          picks, bans, wins, pick_rate, ban_rate, presence_rate,
                          posterior_win_rate, win_rate_lower, win_rate_upper,
                          pick_rate_lower, pick_rate_upper, ban_rate_lower, ban_rate_upper,
                          presence_rate_lower, presence_rate_upper,
                          pick_priority_score, ban_priority_score, meta_priority_score
                        ) values (
                          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                        )
                        """,
                        [
                            (run_id, metric.patch, metric.champion_id, metric.team_opportunities,
                             metric.picks, metric.bans, metric.wins, metric.pick_rate,
                             metric.ban_rate, metric.presence_rate, metric.posterior_win_rate,
                             metric.win_rate_lower, metric.win_rate_upper,
                             metric.pick_rate_lower, metric.pick_rate_upper,
                             metric.ban_rate_lower, metric.ban_rate_upper,
                             metric.presence_rate_lower, metric.presence_rate_upper,
                             metric.pick_priority_score, metric.ban_priority_score,
                             metric.meta_priority_score)
                            for metric in baseline.patch_metrics
                        ],
                    )
                    cursor.executemany(
                        """
                        insert into lol_analytics.champion_synergy_metrics values (
                          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                        )
                        """,
                        [
                            (run_id, metric.patch, metric.champion_a_id,
                             metric.champion_a_role, metric.champion_b_id,
                             metric.champion_b_role, metric.games, metric.wins,
                             metric.posterior_win_rate, metric.win_rate_lower,
                             metric.win_rate_upper, metric.expected_win_rate,
                             metric.synergy_lift)
                            for metric in baseline.synergy_metrics
                        ],
                    )
                    cursor.executemany(
                        """
                        insert into lol_analytics.champion_counter_metrics values (
                          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                        )
                        """,
                        [
                            (run_id, metric.patch, metric.champion_id, metric.role,
                             metric.opponent_champion_id, metric.opponent_role,
                             metric.games, metric.wins, metric.posterior_win_rate,
                             metric.win_rate_lower, metric.win_rate_upper,
                             metric.expected_win_rate, metric.counter_lift)
                            for metric in baseline.counter_metrics
                        ],
                    )
                    cursor.executemany(
                        """
                        insert into lol_analytics.champion_role_metrics (
                          baseline_run_id, patch, champion_id, role, role_opportunities,
                          picks, wins, pick_rate, posterior_win_rate, win_rate_lower,
                          win_rate_upper, pick_rate_lower, pick_rate_upper, role_priority_score
                        ) values (
                          %s, %s, %s, %s, %s, %s, %s,
                          %s, %s, %s, %s, %s, %s, %s
                        )
                        """,
                        [
                            (run_id, metric.patch, metric.champion_id, metric.role,
                             metric.role_opportunities, metric.picks, metric.wins,
                             metric.pick_rate, metric.posterior_win_rate,
                             metric.win_rate_lower, metric.win_rate_upper,
                             metric.pick_rate_lower, metric.pick_rate_upper,
                             metric.role_priority_score)
                            for metric in baseline.role_metrics
                        ],
                    )
            connection.commit()
        return BaselinePersistResult(
            status=status,
            run_id=run_id,
            source_match_count=baseline.source_match_count,
            patch_metric_count=len(baseline.patch_metrics),
            role_metric_count=len(baseline.role_metrics),
            synergy_metric_count=len(baseline.synergy_metrics),
            counter_metric_count=len(baseline.counter_metrics),
            source_content_sha256=baseline.source_content_sha256,
        )


def posterior_mean(wins: int, games: int) -> float:
    return (wins + PRIOR_ALPHA) / (games + PRIOR_ALPHA + PRIOR_BETA)


def wilson_interval(wins: int, games: int, z: float = WILSON_Z) -> tuple[float, float]:
    if games == 0:
        return 0.0, 1.0
    observed = wins / games
    z_squared = z * z
    denominator = 1 + z_squared / games
    centre = observed + z_squared / (2 * games)
    margin = z * math.sqrt((observed * (1 - observed) + z_squared / (4 * games)) / games)
    return max(0.0, (centre - margin) / denominator), min(1.0, (centre + margin) / denominator)


def _canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
