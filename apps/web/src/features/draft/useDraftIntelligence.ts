import { useMemo } from "react";

import {
  nextStandardDraftTurn,
  type CandidatePrediction,
  type DraftTurn,
  type ModelFactor,
} from "@lol/domain";
import useSWR from "swr";

import {
  AnalyticsApiError,
  fetchNextDraftActionBaseline,
  type DraftActionBaseline,
} from "../../api/analytics";
import type { DraftSession } from "../../api/draftSessions";
import type { ChampionReference, ReferenceSession } from "../../api/reference";

export type DraftIntelligenceStatus = "loading" | "available" | "insufficient_data" | "complete" | "error";

export interface DraftIntelligence {
  readonly status: DraftIntelligenceStatus;
  readonly nextTurn: DraftTurn | null;
  readonly predictions: readonly CandidatePrediction[];
  readonly factors: readonly ModelFactor[];
  readonly evidence: readonly (readonly [string, string])[];
  readonly candidateCount: number;
  readonly message: string;
}

interface UseDraftIntelligenceInput {
  readonly draft: DraftSession | null;
  readonly session: ReferenceSession | null;
  readonly champions: readonly ChampionReference[] | undefined;
  readonly championsLoading: boolean;
  readonly championsError: unknown;
  readonly unavailableChampionIds: readonly number[];
}

export function useDraftIntelligence({
  draft,
  session,
  champions,
  championsLoading,
  championsError,
  unavailableChampionIds,
}: UseDraftIntelligenceInput): DraftIntelligence {
  const nextTurn = draft ? nextStandardDraftTurn(draft.actions.length, draft.firstPickSide) : null;
  const baseline = useSWR(
    draft && session && nextTurn
      ? ["draft-action-intelligence", session.organizationId, draft.patch, nextTurn.sequence, draft.revision]
      : null,
    () => {
      if (!draft || !session || !nextTurn) throw new Error("Draft intelligence context is incomplete");
      return fetchNextDraftActionBaseline({
        session,
        patch: draft.patch,
        firstPickSide: draft.firstPickSide,
        sequence: nextTurn.sequence,
      });
    },
    { dedupingInterval: 30_000, revalidateOnFocus: false, shouldRetryOnError: false },
  );

  return useMemo(() => {
    if (!draft || !session) return emptyIntelligence("insufficient_data", null, "No connected draft session.");
    if (!nextTurn) return completeIntelligence();
    if (baseline.isLoading || championsLoading || !champions) return loadingIntelligence(nextTurn);
    if (baseline.error instanceof AnalyticsApiError && baseline.error.status === 404) {
      return insufficientIntelligence(nextTurn, "No versioned draft baseline exists for this patch and turn yet.");
    }
    if (baseline.error || championsError) return errorIntelligence(nextTurn);
    return deriveDraftIntelligence(draft, nextTurn, champions, baseline.data, unavailableChampionIds);
  }, [baseline.data, baseline.error, baseline.isLoading, champions, championsError, championsLoading, draft, nextTurn, session, unavailableChampionIds]);
}

export function deriveDraftIntelligence(
  draft: DraftSession,
  nextTurn: DraftTurn,
  champions: readonly ChampionReference[],
  baseline: DraftActionBaseline | undefined,
  unavailableChampionIds: readonly number[] = [],
): DraftIntelligence {
  if (!baseline?.context || baseline.run.status === "empty") {
    return insufficientIntelligence(nextTurn, "No completed draft examples cover this turn and patch yet.");
  }
  if (baseline.context.side !== nextTurn.side || baseline.context.type !== nextTurn.type) {
    return errorIntelligence(nextTurn, "The baseline turn does not match the active draft turn.");
  }
  if (baseline.context.candidateUniverseSize !== champions.length) {
    return errorIntelligence(nextTurn, "The model and champion registry use different candidate universes.");
  }

  const draftedChampionIds = new Set([
    ...draft.actions.map((action) => action.championId),
    ...unavailableChampionIds,
  ]);
  const observationsByChampion = new Map(
    baseline.candidates.map((candidate) => [candidate.championId, candidate]),
  );
  const available = champions.filter((champion) => !draftedChampionIds.has(champion.championId));
  const weighted = available.map((champion) => {
    const observed = observationsByChampion.get(champion.championId);
    return {
      champion,
      observations: observed?.observations ?? 0,
      rawProbability: observed?.probability ?? baseline.context!.unseenChampionProbability,
    };
  });
  const legalProbabilityMass = weighted.reduce((total, candidate) => total + candidate.rawProbability, 0);
  if (legalProbabilityMass <= 0) {
    return errorIntelligence(nextTurn, "The legal candidate probability mass is empty.");
  }

  const ranked = weighted
    .map((candidate) => ({
      champion: candidate.champion.name,
      actionType: nextTurn.type,
      probability: candidate.rawProbability / legalProbabilityMass,
      evidenceCount: candidate.observations,
    }))
    .sort((left, right) => right.probability - left.probability || left.champion.localeCompare(right.champion, "en"));

  return {
    status: "available",
    nextTurn,
    predictions: ranked.slice(0, 3),
    candidateCount: ranked.length,
    message: "Posterior distribution conditioned on champions still legal in this draft.",
    factors: [
      { label: "Model status", value: "Research baseline", tone: "warning" },
      { label: "Turn coverage", value: `${baseline.context.observations} actions`, tone: "neutral" },
      { label: "Legal probability mass", value: formatPercent(legalProbabilityMass), tone: "neutral" },
      { label: "Available candidates", value: `${ranked.length} / ${champions.length}`, tone: "neutral" },
    ],
    evidence: [
      ["Source", formatDraftBaselineSource(baseline.source)],
      ["Source drafts", String(baseline.run.sourceSessionCount)],
      ["Source actions", String(baseline.run.sourceActionCount)],
      ["Algorithm", baseline.run.algorithmVersion],
      ["Content hash", baseline.run.sourceContentSha256.slice(0, 12)],
    ],
  };
}

function loadingIntelligence(nextTurn: DraftTurn): DraftIntelligence {
  return emptyIntelligence("loading", nextTurn, "Loading the statistical baseline for this turn.");
}

function insufficientIntelligence(nextTurn: DraftTurn, message: string): DraftIntelligence {
  return emptyIntelligence("insufficient_data", nextTurn, message);
}

function errorIntelligence(nextTurn: DraftTurn, message = "Draft intelligence could not be loaded."): DraftIntelligence {
  return emptyIntelligence("error", nextTurn, message);
}

function completeIntelligence(): DraftIntelligence {
  return emptyIntelligence("complete", null, "The standard draft is complete; there is no next action.");
}

function emptyIntelligence(
  status: DraftIntelligenceStatus,
  nextTurn: DraftTurn | null,
  message: string,
): DraftIntelligence {
  return { status, nextTurn, predictions: [], factors: [], evidence: [], candidateCount: 0, message };
}

function formatPercent(value: number): string {
  return new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

function formatDraftBaselineSource(source: DraftActionBaseline["source"]): string {
  return source === "open_professional_drafts" ? "Public professional drafts" : "Completed manual sessions";
}
