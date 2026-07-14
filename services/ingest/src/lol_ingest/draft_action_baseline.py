from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import Literal

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

DRAFT_ACTION_ALGORITHM_VERSION = "manual-draft-action-v2"
DIRICHLET_ALPHA = 0.5
DraftActionRunStatus = Literal["created", "unchanged"]


@dataclass(frozen=True, slots=True)
class DraftActionBaselineSpec:
    organization_ids: tuple[int, ...]
    date_from: datetime
    date_to: datetime
    patches: tuple[str, ...]

    def __post_init__(self) -> None:
        if not self.organization_ids or any(value <= 0 for value in self.organization_ids):
            raise ValueError("Organization ids must be positive and non-empty")
        if self.date_from.tzinfo is None or self.date_to.tzinfo is None:
            raise ValueError("Draft action baseline dates must include a timezone")
        if self.date_from >= self.date_to:
            raise ValueError("Draft action baseline date_from must be earlier than date_to")
        if not self.patches:
            raise ValueError("Draft action baseline patches must be non-empty")
        object.__setattr__(self, "organization_ids", tuple(sorted(set(self.organization_ids))))
        object.__setattr__(self, "patches", tuple(sorted(set(self.patches))))

    @property
    def canonical_filters(self) -> dict[str, object]:
        return {
            "dateFrom": self.date_from.isoformat(),
            "dateTo": self.date_to.isoformat(),
            "patches": list(self.patches),
            "source": "manual_completed_sessions",
        }


@dataclass(frozen=True, slots=True)
class DraftActionObservation:
    organization_id: int
    session_id: int
    patch: str
    first_pick_side: str
    sequence: int
    side: str
    action_type: str
    champion_id: int
    observed_at: datetime


@dataclass(frozen=True, slots=True)
class DraftActionContextMetric:
    patch: str
    first_pick_side: str
    sequence: int
    side: str
    action_type: str
    observations: int
    observed_champions: int
    candidate_universe_size: int
    unseen_champion_probability: float


@dataclass(frozen=True, slots=True)
class DraftActionCandidateMetric:
    patch: str
    first_pick_side: str
    sequence: int
    champion_id: int
    observations: int
    posterior_probability: float


@dataclass(frozen=True, slots=True)
class OrganizationDraftActionBaseline:
    organization_id: int
    source_session_count: int
    source_action_count: int
    source_content_sha256: str
    contexts: tuple[DraftActionContextMetric, ...]
    candidates: tuple[DraftActionCandidateMetric, ...]


@dataclass(frozen=True, slots=True)
class DraftActionPersistResult:
    organization_id: int
    status: DraftActionRunStatus
    run_id: int
    source_session_count: int
    source_action_count: int
    context_count: int
    candidate_count: int


class DraftActionBaselineRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def candidate_universe_size(self) -> int:
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute("select count(*) from riot_static.champions")
            row = cursor.fetchone()
            if row is None or int(row[0]) <= 0:
                raise RuntimeError("Champion registry is empty")
            return int(row[0])

    def iter_observations(self, spec: DraftActionBaselineSpec) -> Iterator[DraftActionObservation]:
        query = """
            select
              sessions.organization_id,
              sessions.id as session_id,
              sessions.patch,
              sessions.first_pick_side,
              actions.sequence,
              actions.side,
              actions.action_type,
              actions.champion_id
              ,sessions.created_at as observed_at
            from app.draft_sessions sessions
            join app.draft_actions actions
              on actions.organization_id = sessions.organization_id
             and actions.draft_session_id = sessions.id
             and actions.reverted_at is null
            where sessions.organization_id = any(%s::bigint[])
              and sessions.status = 'completed'
              and sessions.pick_order_available
              and sessions.created_at >= %s
              and sessions.created_at < %s
              and sessions.patch = any(%s::text[])
            order by sessions.organization_id, sessions.id, actions.sequence
        """
        with (
            psycopg.connect(self._database_url, row_factory=dict_row) as connection,
            connection.cursor(name="draft_action_baseline_observations") as cursor,
        ):
            cursor.itersize = 500
            cursor.execute(
                query,
                (list(spec.organization_ids), spec.date_from, spec.date_to, list(spec.patches)),
            )
            for row in cursor:
                yield DraftActionObservation(
                    organization_id=int(row["organization_id"]),
                    session_id=int(row["session_id"]),
                    patch=str(row["patch"]),
                    first_pick_side=str(row["first_pick_side"]),
                    sequence=int(row["sequence"]),
                    side=str(row["side"]),
                    action_type=str(row["action_type"]),
                    champion_id=int(row["champion_id"]),
                    observed_at=cast_datetime(row["observed_at"]),
                )


class DraftActionBaselineCalculator:
    def calculate(
        self,
        observations: Iterable[DraftActionObservation],
        organization_ids: tuple[int, ...],
        candidate_universe_size: int,
    ) -> tuple[OrganizationDraftActionBaseline, ...]:
        grouped: dict[int, list[DraftActionObservation]] = {
            organization_id: [] for organization_id in organization_ids
        }
        for observation in observations:
            if observation.organization_id in grouped:
                grouped[observation.organization_id].append(observation)
        return tuple(
            self._calculate_organization(
                organization_id, grouped[organization_id], candidate_universe_size
            )
            for organization_id in sorted(grouped)
        )

    def _calculate_organization(
        self,
        organization_id: int,
        observations: list[DraftActionObservation],
        universe_size: int,
    ) -> OrganizationDraftActionBaseline:
        context_counts: dict[tuple[str, str, int, str, str], dict[int, int]] = defaultdict(
            lambda: defaultdict(int)
        )
        content_hash = sha256()
        sessions: set[int] = set()
        for observation in observations:
            content_hash.update((_canonical_json(observation) + "\n").encode())
            sessions.add(observation.session_id)
            key = (
                observation.patch,
                observation.first_pick_side,
                observation.sequence,
                observation.side,
                observation.action_type,
            )
            context_counts[key][observation.champion_id] += 1

        contexts: list[DraftActionContextMetric] = []
        candidates: list[DraftActionCandidateMetric] = []
        for key, champion_counts in sorted(context_counts.items()):
            patch, first_pick_side, sequence, side, action_type = key
            total = sum(champion_counts.values())
            denominator = total + DIRICHLET_ALPHA * universe_size
            contexts.append(
                DraftActionContextMetric(
                    patch, first_pick_side, sequence, side, action_type,
                    total, len(champion_counts),
                    universe_size, DIRICHLET_ALPHA / denominator,
                )
            )
            candidates.extend(
                DraftActionCandidateMetric(
                    patch, first_pick_side, sequence, champion_id, count,
                    (count + DIRICHLET_ALPHA) / denominator,
                )
                for champion_id, count in sorted(champion_counts.items())
            )
        return OrganizationDraftActionBaseline(
            organization_id=organization_id,
            source_session_count=len(sessions),
            source_action_count=len(observations),
            source_content_sha256=content_hash.hexdigest(),
            contexts=tuple(contexts),
            candidates=tuple(candidates),
        )


class DraftActionBaselineService:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._repository = DraftActionBaselineRepository(database_url)

    def build(self, spec: DraftActionBaselineSpec) -> tuple[DraftActionPersistResult, ...]:
        baselines = DraftActionBaselineCalculator().calculate(
            self._repository.iter_observations(spec),
            spec.organization_ids,
            self._repository.candidate_universe_size(),
        )
        return tuple(self._persist(spec, baseline) for baseline in baselines)

    def _persist(
        self, spec: DraftActionBaselineSpec, baseline: OrganizationDraftActionBaseline
    ) -> DraftActionPersistResult:
        spec_sha256 = sha256(_canonical_json(spec.canonical_filters).encode()).hexdigest()
        with psycopg.connect(self._database_url) as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                insert into app.draft_action_baseline_runs (
                  organization_id, algorithm_version, filters, parameters, spec_sha256,
                  source_session_count, source_action_count, source_content_sha256, status
                ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (
                  organization_id, algorithm_version, spec_sha256, source_content_sha256
                ) do nothing returning id
                """,
                (
                    baseline.organization_id,
                    DRAFT_ACTION_ALGORITHM_VERSION,
                    Jsonb(spec.canonical_filters),
                    Jsonb({
                        "smoothing": "symmetric_dirichlet",
                        "alpha": DIRICHLET_ALPHA,
                    }),
                    spec_sha256,
                    baseline.source_session_count,
                    baseline.source_action_count,
                    baseline.source_content_sha256,
                    "completed" if baseline.source_action_count else "empty",
                ),
            )
            created = cursor.fetchone()
            if created is None:
                cursor.execute(
                    """select id from app.draft_action_baseline_runs
                    where organization_id = %s and algorithm_version = %s
                      and spec_sha256 = %s and source_content_sha256 = %s""",
                    (baseline.organization_id, DRAFT_ACTION_ALGORITHM_VERSION,
                     spec_sha256, baseline.source_content_sha256),
                )
                existing = cursor.fetchone()
                if existing is None:
                    raise RuntimeError("Existing draft action baseline could not be loaded")
                run_id = int(existing[0])
                status: DraftActionRunStatus = "unchanged"
            else:
                run_id = int(created[0])
                status = "created"
                cursor.executemany(
                    """
                    insert into app.draft_action_context_metrics (
                      organization_id, draft_action_baseline_run_id, patch, sequence,
                      side, action_type, observations, observed_champions,
                      candidate_universe_size, dirichlet_alpha,
                      unseen_champion_probability, first_pick_side
                    ) values (
                      %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                    )
                    """,
                    [
                        (baseline.organization_id, run_id, metric.patch, metric.sequence,
                         metric.side, metric.action_type, metric.observations,
                         metric.observed_champions, metric.candidate_universe_size,
                         DIRICHLET_ALPHA, metric.unseen_champion_probability,
                         metric.first_pick_side)
                        for metric in baseline.contexts
                    ],
                )
                cursor.executemany(
                    """
                    insert into app.draft_action_candidate_metrics (
                      organization_id, draft_action_baseline_run_id, patch, sequence,
                      champion_id, observations, posterior_probability, first_pick_side
                    ) values (
                      %s, %s, %s, %s, %s, %s, %s, %s
                    )
                    """,
                    [
                        (baseline.organization_id, run_id, metric.patch, metric.sequence,
                         metric.champion_id, metric.observations,
                         metric.posterior_probability, metric.first_pick_side)
                        for metric in baseline.candidates
                    ],
                )
            connection.commit()
        return DraftActionPersistResult(
            baseline.organization_id, status, run_id, baseline.source_session_count,
            baseline.source_action_count, len(baseline.contexts), len(baseline.candidates),
        )


def _canonical_json(value: object) -> str:
    if isinstance(value, DraftActionObservation):
        value = {
            "organizationId": value.organization_id,
            "sessionId": value.session_id,
            "patch": value.patch,
            "firstPickSide": value.first_pick_side,
            "sequence": value.sequence,
            "side": value.side,
            "actionType": value.action_type,
            "championId": value.champion_id,
            "observedAt": value.observed_at.isoformat(),
        }
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)


def cast_datetime(value: object) -> datetime:
    if not isinstance(value, datetime):
        raise ValueError("Draft action observation timestamp is invalid")
    return value
