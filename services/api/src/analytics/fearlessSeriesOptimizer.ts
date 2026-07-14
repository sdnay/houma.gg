export type SeriesFormat = "BO3" | "BO5";

export interface FearlessGamePlanCandidate {
  readonly id: string;
  readonly gameNumber: number;
  readonly teamAWinProbability: number;
  readonly championCapital: readonly number[];
}

export interface FearlessSeriesOptimizationInput {
  readonly format: SeriesFormat;
  readonly teamAWins: number;
  readonly teamBWins: number;
  readonly consumedChampionIds: readonly number[];
  readonly candidates: readonly FearlessGamePlanCandidate[];
  readonly topK?: number;
}

export interface FearlessSeriesPlan {
  readonly rank: number;
  readonly gameNumber: number;
  readonly planId: string;
  readonly gameWinProbability: number;
  readonly seriesWinProbability: number;
  readonly championCapital: readonly number[];
  readonly continuationAfterWin: string | null;
  readonly continuationAfterLoss: string | null;
}

export interface FearlessSeriesOptimizationResult {
  readonly algorithmVersion: "full-fearless-series-dp-v1";
  readonly targetWins: number;
  readonly nextGameNumber: number;
  readonly evaluatedStates: number;
  readonly plans: readonly FearlessSeriesPlan[];
}

interface PolicyResult {
  readonly probability: number;
  readonly planId: string | null;
}

export class FearlessSeriesOptimizationError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "FearlessSeriesOptimizationError";
  }
}

export function optimizeFearlessSeries(input: FearlessSeriesOptimizationInput): FearlessSeriesOptimizationResult {
  const targetWins = input.format === "BO3" ? 2 : 3;
  const maxGames = input.format === "BO3" ? 3 : 5;
  const nextGameNumber = input.teamAWins + input.teamBWins + 1;
  const topK = input.topK ?? 3;
  validateInput(input, targetWins, maxGames, topK);
  const candidatesByGame = new Map<number, FearlessGamePlanCandidate[]>();
  for (const candidate of input.candidates) {
    const current = candidatesByGame.get(candidate.gameNumber) ?? [];
    current.push(candidate);
    candidatesByGame.set(candidate.gameNumber, current);
  }
  for (const candidates of candidatesByGame.values()) {
    candidates.sort((left, right) => right.teamAWinProbability - left.teamAWinProbability || left.id.localeCompare(right.id, "en"));
  }

  const memo = new Map<string, PolicyResult>();
  const solve = (gameNumber: number, teamAWins: number, teamBWins: number, consumed: ReadonlySet<number>): PolicyResult => {
    if (teamAWins >= targetWins) return { probability: 1, planId: null };
    if (teamBWins >= targetWins) return { probability: 0, planId: null };
    if (gameNumber > maxGames) throw new FearlessSeriesOptimizationError("SERIES_STATE_INVALID", "The series exceeded its game limit");
    const key = `${gameNumber}:${teamAWins}:${teamBWins}:${[...consumed].sort((a, b) => a - b).join(",")}`;
    const cached = memo.get(key);
    if (cached) return cached;
    const legal = (candidatesByGame.get(gameNumber) ?? []).filter((candidate) =>
      candidate.championCapital.every((championId) => !consumed.has(championId)));
    if (!legal.length) {
      throw new FearlessSeriesOptimizationError(
        "FEARLESS_SERIES_CAPITAL_EXHAUSTED",
        `No legal complete-draft plan remains for Game ${gameNumber}`,
      );
    }
    let best: PolicyResult | null = null;
    for (const candidate of legal) {
      const nextConsumed = new Set([...consumed, ...candidate.championCapital]);
      const afterWin = solve(gameNumber + 1, teamAWins + 1, teamBWins, nextConsumed);
      const afterLoss = solve(gameNumber + 1, teamAWins, teamBWins + 1, nextConsumed);
      const probability = candidate.teamAWinProbability * afterWin.probability
        + (1 - candidate.teamAWinProbability) * afterLoss.probability;
      if (!best || probability > best.probability || (probability === best.probability && candidate.id < best.planId!)) {
        best = { probability, planId: candidate.id };
      }
    }
    memo.set(key, best!);
    return best!;
  };

  const initialConsumed = new Set(input.consumedChampionIds);
  const legalFirstPlans = (candidatesByGame.get(nextGameNumber) ?? [])
    .filter((candidate) => candidate.championCapital.every((championId) => !initialConsumed.has(championId)))
    .map((candidate) => {
      const consumed = new Set([...initialConsumed, ...candidate.championCapital]);
      const afterWin = solve(nextGameNumber + 1, input.teamAWins + 1, input.teamBWins, consumed);
      const afterLoss = solve(nextGameNumber + 1, input.teamAWins, input.teamBWins + 1, consumed);
      return {
        gameNumber: nextGameNumber,
        planId: candidate.id,
        gameWinProbability: candidate.teamAWinProbability,
        seriesWinProbability: candidate.teamAWinProbability * afterWin.probability
          + (1 - candidate.teamAWinProbability) * afterLoss.probability,
        championCapital: [...candidate.championCapital].sort((left, right) => left - right),
        continuationAfterWin: afterWin.planId,
        continuationAfterLoss: afterLoss.planId,
      };
    })
    .sort((left, right) => right.seriesWinProbability - left.seriesWinProbability
      || right.gameWinProbability - left.gameWinProbability
      || left.planId.localeCompare(right.planId, "en"))
    .slice(0, topK)
    .map((plan, index) => ({ rank: index + 1, ...plan }));

  if (!legalFirstPlans.length) {
    throw new FearlessSeriesOptimizationError("FEARLESS_SERIES_CAPITAL_EXHAUSTED", `No legal plan remains for Game ${nextGameNumber}`);
  }
  return {
    algorithmVersion: "full-fearless-series-dp-v1",
    targetWins,
    nextGameNumber,
    evaluatedStates: memo.size,
    plans: legalFirstPlans,
  };
}

function validateInput(
  input: FearlessSeriesOptimizationInput,
  targetWins: number,
  maxGames: number,
  topK: number,
): void {
  if (!Number.isInteger(input.teamAWins) || !Number.isInteger(input.teamBWins)
    || input.teamAWins < 0 || input.teamBWins < 0
    || input.teamAWins >= targetWins || input.teamBWins >= targetWins
    || input.teamAWins + input.teamBWins >= maxGames) {
    throw new FearlessSeriesOptimizationError("SERIES_SCORE_INVALID", "The current series score is invalid or terminal");
  }
  if (!Number.isInteger(topK) || topK < 1 || topK > 10) {
    throw new FearlessSeriesOptimizationError("SERIES_PARAMETER_INVALID", "topK must be between 1 and 10");
  }
  const consumed = new Set(input.consumedChampionIds);
  if (consumed.size !== input.consumedChampionIds.length || input.consumedChampionIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new FearlessSeriesOptimizationError("SERIES_CAPITAL_INVALID", "Consumed champion capital must contain unique positive IDs");
  }
  const ids = new Set<string>();
  for (const candidate of input.candidates) {
    if (!candidate.id || ids.has(candidate.id)) {
      throw new FearlessSeriesOptimizationError("SERIES_CANDIDATE_INVALID", "Series plan IDs must be unique and non-empty");
    }
    ids.add(candidate.id);
    if (candidate.gameNumber < 1 || candidate.gameNumber > maxGames
      || candidate.teamAWinProbability < 0 || candidate.teamAWinProbability > 1
      || !Number.isFinite(candidate.teamAWinProbability)
      || candidate.championCapital.length !== 10
      || new Set(candidate.championCapital).size !== 10
      || candidate.championCapital.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new FearlessSeriesOptimizationError("SERIES_CANDIDATE_INVALID", `Series plan ${candidate.id} is invalid`);
    }
  }
}
