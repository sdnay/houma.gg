import { standardDraftSequence, type DraftActionType, type Role, type Side } from "@lol/domain";

const ROLES: readonly Role[] = ["TOP", "JGL", "MID", "BOT", "SUP"];

export interface SearchAction {
  readonly sequence: number;
  readonly side: Side;
  readonly type: DraftActionType;
  readonly championId: number;
  readonly role: Role | null;
}

export interface SearchCandidate {
  readonly championId: number;
  readonly role: Role | null;
  readonly probability: number;
  readonly observations: number;
}

export interface OutcomeCoefficient {
  readonly feature: string;
  readonly coefficient: number;
}

export interface DraftSearchInput {
  readonly activeSide: Side;
  readonly firstPickSide: Side;
  readonly patch: string;
  readonly actions: readonly SearchAction[];
  readonly unavailableChampionIds: readonly number[];
  readonly candidatesBySequence: ReadonlyMap<number, readonly SearchCandidate[]>;
  readonly model: {
    readonly intercept: number;
    readonly coefficients: readonly OutcomeCoefficient[];
    readonly expectedCalibrationError: number;
  };
  readonly beamWidth?: number;
  readonly candidateLimit?: number;
  readonly topK?: number;
}

export interface DraftPlanAction extends SearchAction {
  readonly probability: number;
  readonly observations: number;
}

export interface DraftPlanResult {
  readonly rank: number;
  readonly actions: readonly DraftPlanAction[];
  readonly winProbability: number;
  readonly worstCaseWinProbability: number;
  readonly confidence: number;
  readonly scenarioMass: number;
  readonly evaluatedScenarios: number;
  readonly championCapital: readonly number[];
  readonly factors: readonly {
    readonly feature: string;
    readonly contribution: number;
  }[];
}

export interface DraftSearchResult {
  readonly algorithmVersion: "draft-beam-expectation-v1";
  readonly evaluatedLeaves: number;
  readonly retainedScenarioMass: number;
  readonly plans: readonly DraftPlanResult[];
}

interface BeamAction extends SearchAction {
  readonly probability: number;
  readonly observations: number;
}

interface BeamState {
  readonly actions: readonly BeamAction[];
  readonly logProbability: number;
}

interface EvaluatedLeaf extends BeamState {
  readonly activeWinProbability: number;
  readonly blueWinProbability: number;
}

interface PlanAccumulator {
  readonly actions: readonly DraftPlanAction[];
  readonly leaves: EvaluatedLeaf[];
  weight: number;
  weightedWin: number;
  worstCase: number;
}

export class DraftSearchError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "DraftSearchError";
  }
}

export function searchDraftPlans(input: DraftSearchInput): DraftSearchResult {
  const beamWidth = boundedInteger(input.beamWidth ?? 256, 8, 2_000, "beamWidth");
  const candidateLimit = boundedInteger(input.candidateLimit ?? 8, 2, 30, "candidateLimit");
  const topK = boundedInteger(input.topK ?? 3, 1, 10, "topK");
  validateInput(input);

  let beam: BeamState[] = [{
    actions: input.actions.map((action) => ({ ...action, probability: 1, observations: 0 })),
    logProbability: 0,
  }];
  const sequence = standardDraftSequence(input.firstPickSide);

  for (const turn of sequence.slice(input.actions.length)) {
    const sourceCandidates = input.candidatesBySequence.get(turn.sequence);
    if (!sourceCandidates?.length) {
      throw new DraftSearchError(
        "CANDIDATE_DISTRIBUTION_MISSING",
        `No candidate distribution exists for draft sequence ${turn.sequence}`,
      );
    }
    const expanded: BeamState[] = [];
    for (const state of beam) {
      const legal = legalCandidates(state.actions, sourceCandidates, turn.side, turn.type, input.unavailableChampionIds)
        .sort((left, right) => right.probability - left.probability
          || right.observations - left.observations
          || left.championId - right.championId)
        .slice(0, candidateLimit);
      const legalMass = legal.reduce((total, candidate) => total + candidate.probability, 0);
      for (const candidate of legal) {
        const probability = candidate.probability / legalMass;
        expanded.push({
          actions: [...state.actions, { ...turn, ...candidate, probability }],
          logProbability: state.logProbability + Math.log(probability),
        });
      }
    }
    if (!expanded.length) {
      throw new DraftSearchError("LEGAL_BRANCH_EMPTY", `No legal branch remains at sequence ${turn.sequence}`);
    }
    beam = expanded
      .sort((left, right) => right.logProbability - left.logProbability || compareActions(left.actions, right.actions))
      .slice(0, beamWidth);
  }

  const coefficientMap = new Map(input.model.coefficients.map((item) => [item.feature, item.coefficient]));
  const leaves = beam.map((state) => evaluateLeaf(state, input, coefficientMap));
  const maxLogProbability = Math.max(...leaves.map((leaf) => leaf.logProbability));
  const rawWeights = leaves.map((leaf) => Math.exp(leaf.logProbability - maxLogProbability));
  const totalWeight = rawWeights.reduce((total, weight) => total + weight, 0);
  const groups = new Map<string, PlanAccumulator>();

  leaves.forEach((leaf, index) => {
    const actions = leaf.actions
      .slice(input.actions.length)
      .filter((action) => action.side === input.activeSide)
      .map((action) => ({ ...action }));
    const key = actions.map((action) => `${action.sequence}:${action.championId}:${action.role ?? "BAN"}`).join("|");
    const weight = rawWeights[index]! / totalWeight;
    const group = groups.get(key) ?? {
      actions,
      leaves: [],
      weight: 0,
      weightedWin: 0,
      worstCase: 1,
    };
    group.leaves.push(leaf);
    group.weight += weight;
    group.weightedWin += weight * leaf.activeWinProbability;
    group.worstCase = Math.min(group.worstCase, leaf.activeWinProbability);
    groups.set(key, group);
  });

  const calibrationConfidence = clamp01(1 - input.model.expectedCalibrationError);
  const plans = [...groups.values()]
    .map((group) => {
      const winProbability = group.weightedWin / group.weight;
      const representative = group.leaves
        .slice()
        .sort((left, right) => Math.abs(left.activeWinProbability - winProbability)
          - Math.abs(right.activeWinProbability - winProbability))[0]!;
      return {
        actions: group.actions,
        winProbability,
        worstCaseWinProbability: group.worstCase,
        confidence: calibrationConfidence,
        scenarioMass: group.weight,
        evaluatedScenarios: group.leaves.length,
        championCapital: representative.actions
          .filter((action) => action.type === "pick")
          .map((action) => action.championId)
          .sort((left, right) => left - right),
        factors: modelFactors(representative.actions, input.activeSide, input.patch, coefficientMap),
      };
    })
    .sort((left, right) => right.winProbability - left.winProbability
      || right.worstCaseWinProbability - left.worstCaseWinProbability
      || right.scenarioMass - left.scenarioMass
      || compareActions(left.actions, right.actions))
    .slice(0, topK)
    .map((plan, index) => ({ rank: index + 1, ...plan }));

  return {
    algorithmVersion: "draft-beam-expectation-v1",
    evaluatedLeaves: leaves.length,
    retainedScenarioMass: totalWeight * Math.exp(maxLogProbability),
    plans,
  };
}

function validateInput(input: DraftSearchInput): void {
  const sequence = standardDraftSequence(input.firstPickSide);
  if (input.actions.length >= sequence.length) {
    throw new DraftSearchError("DRAFT_ALREADY_COMPLETE", "The draft has no remaining turn to search");
  }
  if (!Number.isFinite(input.model.intercept)
    || !Number.isFinite(input.model.expectedCalibrationError)
    || input.model.expectedCalibrationError < 0
    || input.model.expectedCalibrationError > 1) {
    throw new DraftSearchError("MODEL_INVALID", "Outcome model metadata is invalid");
  }
  const unavailable = new Set(input.unavailableChampionIds);
  const used = new Set<number>();
  const roles = new Set<string>();
  input.actions.forEach((action, index) => {
    const expected = sequence[index];
    if (!expected || action.sequence !== expected.sequence || action.side !== expected.side || action.type !== expected.type) {
      throw new DraftSearchError("DRAFT_SEQUENCE_INVALID", `Recorded action ${index + 1} does not match the draft sequence`);
    }
    if (used.has(action.championId) || unavailable.has(action.championId)) {
      throw new DraftSearchError("CHAMPION_UNAVAILABLE", `Champion ${action.championId} is not legal in this draft`);
    }
    used.add(action.championId);
    if (action.type === "pick") {
      if (!action.role) {
        throw new DraftSearchError("ROLE_ASSIGNMENT_REQUIRED", "Every recorded pick requires an explicit role before search");
      }
      const roleKey = `${action.side}:${action.role}`;
      if (roles.has(roleKey)) {
        throw new DraftSearchError("ROLE_ASSIGNMENT_DUPLICATE", `${action.side} already has a ${action.role} pick`);
      }
      roles.add(roleKey);
    } else if (action.role) {
      throw new DraftSearchError("BAN_ROLE_INVALID", "A ban cannot have a role");
    }
  });
}

function legalCandidates(
  actions: readonly BeamAction[],
  candidates: readonly SearchCandidate[],
  side: Side,
  type: DraftActionType,
  unavailableChampionIds: readonly number[],
): SearchCandidate[] {
  const unavailable = new Set([...unavailableChampionIds, ...actions.map((action) => action.championId)]);
  const occupiedRoles = new Set(actions
    .filter((action) => action.side === side && action.type === "pick")
    .map((action) => action.role));
  return candidates.filter((candidate) => Number.isFinite(candidate.probability)
    && candidate.probability > 0
    && candidate.championId > 0
    && !unavailable.has(candidate.championId)
    && (type === "ban"
      ? candidate.role === null
      : candidate.role !== null && ROLES.includes(candidate.role) && !occupiedRoles.has(candidate.role)));
}

function evaluateLeaf(
  state: BeamState,
  input: DraftSearchInput,
  coefficients: ReadonlyMap<string, number>,
): EvaluatedLeaf {
  const picks = state.actions.filter((action) => action.type === "pick");
  if (picks.length !== 10) throw new DraftSearchError("COMPOSITION_INCOMPLETE", "A scored leaf requires ten picks");
  let logit = input.model.intercept + (coefficients.get(`patch:${input.patch}`) ?? 0);
  for (const pick of picks) {
    if (!pick.role) throw new DraftSearchError("ROLE_ASSIGNMENT_REQUIRED", "A scored pick requires a role");
    const coefficient = coefficients.get(`champion_role:${pick.championId}:${pick.role}`) ?? 0;
    logit += pick.side === "blue" ? coefficient : -coefficient;
  }
  const blueWinProbability = sigmoid(logit);
  return {
    ...state,
    blueWinProbability,
    activeWinProbability: input.activeSide === "blue" ? blueWinProbability : 1 - blueWinProbability,
  };
}

function modelFactors(
  actions: readonly SearchAction[],
  activeSide: Side,
  patch: string,
  coefficients: ReadonlyMap<string, number>,
) {
  const factors = actions
    .filter((action) => action.type === "pick" && action.role)
    .map((action) => {
      const feature = `champion_role:${action.championId}:${action.role}`;
      const blueContribution = (coefficients.get(feature) ?? 0) * (action.side === "blue" ? 1 : -1);
      return { feature, contribution: activeSide === "blue" ? blueContribution : -blueContribution };
    });
  const patchContribution = coefficients.get(`patch:${patch}`) ?? 0;
  factors.push({ feature: `patch:${patch}`, contribution: activeSide === "blue" ? patchContribution : -patchContribution });
  return factors
    .sort((left, right) => Math.abs(right.contribution) - Math.abs(left.contribution)
      || left.feature.localeCompare(right.feature, "en"))
    .slice(0, 5);
}

function compareActions(left: readonly SearchAction[], right: readonly SearchAction[]): number {
  const leftKey = left.map((action) => `${action.sequence}:${action.championId}:${action.role ?? ""}`).join("|");
  const rightKey = right.map((action) => `${action.sequence}:${action.championId}:${action.role ?? ""}`).join("|");
  return leftKey.localeCompare(rightKey, "en");
}

function boundedInteger(value: number, minimum: number, maximum: number, field: string): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new DraftSearchError("SEARCH_PARAMETER_INVALID", `${field} must be between ${minimum} and ${maximum}`);
  }
  return value;
}

function sigmoid(value: number): number {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const exponent = Math.exp(value);
  return exponent / (1 + exponent);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
