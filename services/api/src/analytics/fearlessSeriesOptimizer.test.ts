import { describe, expect, it } from "vitest";

import { FearlessSeriesOptimizationError, optimizeFearlessSeries } from "./fearlessSeriesOptimizer";

describe("Full Fearless series optimizer", () => {
  it("reserves champion capital when a weaker current game plan improves the BO3", () => {
    const result = optimizeFearlessSeries({
      format: "BO3",
      teamAWins: 0,
      teamBWins: 0,
      consumedChampionIds: [],
      candidates: [
        candidate("g1-greedy", 1, 0.7, 1),
        candidate("g1-reserve", 1, 0.6, 11),
        candidate("g2-strong", 2, 0.9, 1),
        candidate("g2-weak", 2, 0.2, 21),
        candidate("g3-strong", 3, 0.9, 31),
      ],
    });

    expect(result.algorithmVersion).toBe("full-fearless-series-dp-v1");
    expect(result.plans[0]).toMatchObject({ planId: "g1-reserve", continuationAfterWin: "g2-strong" });
    expect(result.plans[0]!.seriesWinProbability).toBeGreaterThan(result.plans[1]!.seriesWinProbability);
  });

  it("uses the current series score to stop won and lost branches", () => {
    const result = optimizeFearlessSeries({
      format: "BO5",
      teamAWins: 2,
      teamBWins: 1,
      consumedChampionIds: ids(1),
      candidates: [candidate("g4", 4, 0.6, 11), candidate("g5", 5, 0.5, 21)],
    });

    expect(result.nextGameNumber).toBe(4);
    expect(result.plans[0]).toMatchObject({ continuationAfterWin: null, continuationAfterLoss: "g5" });
    expect(result.plans[0]!.seriesWinProbability).toBeCloseTo(0.8);
  });

  it("refuses a future plan that reuses consumed capital", () => {
    expect(() => optimizeFearlessSeries({
      format: "BO3",
      teamAWins: 1,
      teamBWins: 0,
      consumedChampionIds: ids(1),
      candidates: [candidate("g2-reuse", 2, 0.8, 1)],
    })).toThrowError(FearlessSeriesOptimizationError);
  });
});

function candidate(id: string, gameNumber: number, probability: number, start: number) {
  return { id, gameNumber, teamAWinProbability: probability, championCapital: ids(start) };
}

function ids(start: number): number[] {
  return Array.from({ length: 10 }, (_, index) => start + index);
}
