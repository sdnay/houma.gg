import { describe, expect, it } from "vitest";

import { draftPlans, predictions, redSlots } from "./draft";

describe("draft room fixtures", () => {
  it("contains exactly one active red-side slot", () => {
    expect(redSlots.filter((slot) => slot.status === "active")).toHaveLength(1);
  });

  it("keeps predictions ordered and below total probability", () => {
    const values = predictions.map((prediction) => prediction.probability);

    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(values.reduce((total, value) => total + value, 0)).toBeLessThanOrEqual(1);
  });

  it("ranks plans by win probability", () => {
    const values = draftPlans.map((plan) => plan.winProbability);

    expect(values).toEqual([...values].sort((a, b) => b - a));
  });
});
