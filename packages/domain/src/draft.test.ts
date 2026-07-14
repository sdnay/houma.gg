import { describe, expect, it } from "vitest";

import { confidenceLabel, formatProbability, nextStandardDraftTurn, STANDARD_DRAFT_SEQUENCE, standardDraftSequence } from "./draft";

describe("draft presentation helpers", () => {
  it("formats probabilities consistently", () => {
    expect(formatProbability(0.562)).toBe("56.2%");
  });

  it("maps confidence thresholds", () => {
    expect(confidenceLabel(0.72)).toBe("High");
    expect(confidenceLabel(0.58)).toBe("Medium");
    expect(confidenceLabel(0.49)).toBe("Low");
  });
});

describe("standard competitive draft sequence", () => {
  it("contains 10 picks and 10 bans across 20 ordered turns", () => {
    expect(STANDARD_DRAFT_SEQUENCE).toHaveLength(20);
    expect(STANDARD_DRAFT_SEQUENCE.filter((turn) => turn.type === "pick")).toHaveLength(10);
    expect(STANDARD_DRAFT_SEQUENCE.filter((turn) => turn.type === "ban")).toHaveLength(10);
    expect(STANDARD_DRAFT_SEQUENCE.map((turn) => turn.sequence)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
  });

  it("returns the next turn and stops after the completed draft", () => {
    expect(nextStandardDraftTurn(0)).toEqual({ sequence: 1, side: "blue", type: "ban" });
    expect(nextStandardDraftTurn(19)).toEqual({ sequence: 20, side: "red", type: "pick" });
    expect(nextStandardDraftTurn(20)).toBeNull();
  });

  it("mirrors every draft turn when red side owns First Selection", () => {
    const redFirst = standardDraftSequence("red");

    expect(redFirst[0]).toEqual({ sequence: 1, side: "red", type: "ban" });
    expect(redFirst[6]).toEqual({ sequence: 7, side: "red", type: "pick" });
    expect(nextStandardDraftTurn(19, "red")).toEqual({ sequence: 20, side: "blue", type: "pick" });
    expect(redFirst.map((turn) => turn.type)).toEqual(STANDARD_DRAFT_SEQUENCE.map((turn) => turn.type));
  });
});
