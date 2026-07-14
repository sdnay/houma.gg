import { standardDraftSequence, type Side } from "@lol/domain";

import type { SearchAction } from "./draftSearch";

export interface ExpectimaxCandidate {
  readonly action: SearchAction;
  readonly probability: number;
}

export interface ExpectimaxSearchInput {
  readonly activeSide: Side;
  readonly firstPickSide: Side;
  readonly actions: readonly SearchAction[];
  readonly candidates: (
    actions: readonly SearchAction[],
    turn: ReturnType<typeof standardDraftSequence>[number],
  ) => readonly ExpectimaxCandidate[];
  readonly value: (actions: readonly SearchAction[]) => number;
  readonly candidateLimit?: number;
  readonly maximumDepth?: number;
  readonly nodeBudget?: number;
  readonly topK?: number;
}

export interface ExpectimaxRecommendation {
  readonly rank: number;
  readonly action: SearchAction;
  readonly policyProbability: number;
  readonly expectedValue: number;
}

export interface ExpectimaxSearchResult {
  readonly algorithmVersion: "draft-expectimax-v1";
  readonly expectedValue: number;
  readonly visitedNodes: number;
  readonly cacheHits: number;
  readonly truncated: boolean;
  readonly recommendations: readonly ExpectimaxRecommendation[];
}

export function searchDraftExpectimax(input: ExpectimaxSearchInput): ExpectimaxSearchResult {
  const candidateLimit = bounded(input.candidateLimit ?? 5, 1, 20, "candidateLimit");
  const maximumDepth = bounded(input.maximumDepth ?? 8, 1, 20, "maximumDepth");
  const nodeBudget = bounded(input.nodeBudget ?? 50_000, 10, 1_000_000, "nodeBudget");
  const topK = bounded(input.topK ?? 3, 1, 10, "topK");
  const turns = standardDraftSequence(input.firstPickSide);
  const memo = new Map<string, number>();
  let visitedNodes = 0;
  let cacheHits = 0;
  let truncated = false;

  const evaluate = (actions: readonly SearchAction[], depth: number): number => {
    if (actions.length >= turns.length || depth >= maximumDepth || visitedNodes >= nodeBudget) {
      if (visitedNodes >= nodeBudget) truncated = true;
      return clamp01(input.value(actions));
    }
    const key = `${depth}:${actions.map((action) => `${action.championId}:${action.role ?? ""}`).join(",")}`;
    const cached = memo.get(key);
    if (cached !== undefined) {
      cacheHits += 1;
      return cached;
    }
    visitedNodes += 1;
    const turn = turns[actions.length]!;
    const candidates = legalCandidates(input.candidates(actions, turn), actions, turn)
      .slice(0, candidateLimit);
    if (!candidates.length) return clamp01(input.value(actions));
    const childValues = candidates.map((candidate) => ({
      candidate,
      value: evaluate([...actions, candidate.action], depth + 1),
    }));
    const result = turn.side === input.activeSide
      ? Math.max(...childValues.map((child) => child.value))
      : weightedExpectation(childValues);
    memo.set(key, result);
    return result;
  };

  const nextTurn = turns[input.actions.length];
  if (!nextTurn) {
    return {
      algorithmVersion: "draft-expectimax-v1",
      expectedValue: clamp01(input.value(input.actions)),
      visitedNodes,
      cacheHits,
      truncated,
      recommendations: [],
    };
  }
  const rootCandidates = legalCandidates(input.candidates(input.actions, nextTurn), input.actions, nextTurn)
    .slice(0, candidateLimit);
  const rootValues = rootCandidates.map((candidate) => ({
    candidate,
    value: evaluate([...input.actions, candidate.action], 1),
  }));
  const expectedValue = nextTurn.side === input.activeSide
    ? Math.max(...rootValues.map((child) => child.value))
    : weightedExpectation(rootValues);
  const recommendations = nextTurn.side === input.activeSide
    ? rootValues
        .sort((left, right) => right.value - left.value
          || right.candidate.probability - left.candidate.probability
          || left.candidate.action.championId - right.candidate.action.championId)
        .slice(0, topK)
        .map((child, index) => ({
          rank: index + 1,
          action: child.candidate.action,
          policyProbability: child.candidate.probability,
          expectedValue: child.value,
        }))
    : [];
  return {
    algorithmVersion: "draft-expectimax-v1",
    expectedValue,
    visitedNodes,
    cacheHits,
    truncated,
    recommendations,
  };
}

function legalCandidates(
  candidates: readonly ExpectimaxCandidate[],
  actions: readonly SearchAction[],
  turn: ReturnType<typeof standardDraftSequence>[number],
): ExpectimaxCandidate[] {
  const used = new Set(actions.map((action) => action.championId));
  return candidates
    .filter((candidate) => candidate.probability > 0
      && Number.isFinite(candidate.probability)
      && candidate.action.sequence === turn.sequence
      && candidate.action.side === turn.side
      && candidate.action.type === turn.type
      && !used.has(candidate.action.championId))
    .sort((left, right) => right.probability - left.probability
      || left.action.championId - right.action.championId);
}

function weightedExpectation(
  children: readonly { readonly candidate: ExpectimaxCandidate; readonly value: number }[],
): number {
  const mass = children.reduce((total, child) => total + child.candidate.probability, 0);
  return children.reduce(
    (total, child) => total + child.value * child.candidate.probability / mass,
    0,
  );
}

function bounded(value: number, minimum: number, maximum: number, field: string): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${field} must be between ${minimum} and ${maximum}`);
  }
  return value;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
