import { standardDraftSequence, type Role } from "@lol/domain";
import { describe, expect, it } from "vitest";

import { DraftSearchError, searchDraftPlans, type SearchCandidate } from "./draftSearch";

const roles: readonly Role[] = ["TOP", "JGL", "MID", "BOT", "SUP"];

describe("draft plan search", () => {
  it("returns reproducible plans scored only on complete role assignments", () => {
    const sequence = standardDraftSequence("blue");
    const candidates = new Map<number, readonly SearchCandidate[]>();
    for (const turn of sequence.slice(17)) {
      const role = turn.sequence === 18 ? "BOT" : turn.sequence === 19 ? "SUP" : "SUP";
      candidates.set(turn.sequence, turn.sequence === 18
        ? [{ championId: 181, role, probability: 1, observations: 10 }]
        : [
            { championId: turn.sequence * 10 + 1, role, probability: 0.7, observations: 10 },
            { championId: turn.sequence * 10 + 2, role, probability: 0.3, observations: 4 },
          ]);
    }
    const actions = sequence.slice(0, 17).map((turn) => ({
      ...turn,
      championId: turn.sequence,
      role: turn.type === "pick" ? roleForExistingPick(turn.side, turn.sequence) : null,
    }));
    const result = searchDraftPlans({
      activeSide: "blue",
      firstPickSide: "blue",
      patch: "16.13",
      actions,
      unavailableChampionIds: [999],
      candidatesBySequence: candidates,
      beamWidth: 64,
      candidateLimit: 2,
      model: {
        intercept: 0,
        expectedCalibrationError: 0.08,
        coefficients: [
          { feature: "champion_role:192:SUP", coefficient: 2 },
          { feature: "champion_role:191:SUP", coefficient: -1 },
        ],
      },
    });

    expect(result.algorithmVersion).toBe("draft-beam-expectation-v1");
    expect(result.evaluatedLeaves).toBe(4);
    expect(result.plans).toHaveLength(2);
    expect(result.plans[0]).toMatchObject({ rank: 1, confidence: 0.92 });
    expect(result.plans[0]!.actions[1]!.championId).toBe(192);
    expect(result.plans[0]!.winProbability).toBeGreaterThan(result.plans[1]!.winProbability);
  });

  it("refuses to score a recorded flex pick without a role", () => {
    const actions = standardDraftSequence("blue").slice(0, 7).map((turn) => ({
      ...turn,
      championId: turn.sequence,
      role: null,
    }));
    expect(() => searchDraftPlans({
      activeSide: "blue",
      firstPickSide: "blue",
      patch: "16.13",
      actions,
      unavailableChampionIds: [],
      candidatesBySequence: new Map(),
      model: { intercept: 0, expectedCalibrationError: 0.1, coefficients: [] },
    })).toThrowError(DraftSearchError);
  });

  it("enforces Fearless champion unavailability during expansion", () => {
    const sequence = standardDraftSequence("blue");
    const actions = sequence.slice(0, 19).map((turn) => ({
      ...turn,
      championId: turn.sequence,
      role: turn.type === "pick" ? roleForExistingPick(turn.side, turn.sequence) : null,
    }));
    expect(() => searchDraftPlans({
      activeSide: "red",
      firstPickSide: "blue",
      patch: "16.13",
      actions,
      unavailableChampionIds: [200],
      candidatesBySequence: new Map([[20, [
        { championId: 200, role: "SUP", probability: 1, observations: 10 },
      ]]]),
      model: { intercept: 0, expectedCalibrationError: 0.1, coefficients: [] },
    })).toThrowError(/No legal branch remains/);
  });
});

function roleForExistingPick(side: "blue" | "red", sequence: number): Role {
  const pickSequences = standardDraftSequence("blue")
    .filter((turn) => turn.side === side && turn.type === "pick")
    .map((turn) => turn.sequence);
  return roles[pickSequences.indexOf(sequence)]!;
}
