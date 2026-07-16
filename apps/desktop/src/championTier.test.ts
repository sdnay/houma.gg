import { describe, expect, it } from "vitest";

import { championTier, CHAMPION_TIER_MIN_SAMPLE } from "./championTier";
import type { GlobalBuild } from "./types";

function build(overrides: Partial<GlobalBuild>): GlobalBuild {
  return { source: "corpus", patch: "16.13", championWinRate: 0.5, sampleGames: 5_000, confidence: 0.8, coreItems: [], ...overrides };
}

describe("championTier", () => {
  it("classe un champion domine la meta en OP", () => {
    const verdict = championTier(build({ championWinRate: 0.56 }));
    expect(verdict.tier).toBe("OP");
    expect(verdict.ranked).toBe(true);
  });

  it("distingue les paliers intermediaires", () => {
    expect(championTier(build({ championWinRate: 0.525 })).tier).toBe("S");
    expect(championTier(build({ championWinRate: 0.507 })).tier).toBe("A");
    expect(championTier(build({ championWinRate: 0.495 })).tier).toBe("B");
    expect(championTier(build({ championWinRate: 0.475 })).tier).toBe("C");
    expect(championTier(build({ championWinRate: 0.44 })).tier).toBe("D");
  });

  it("refuse de classer sous l'echantillon minimum", () => {
    const verdict = championTier(build({ championWinRate: 0.6, sampleGames: CHAMPION_TIER_MIN_SAMPLE - 1 }));
    expect(verdict.tier).toBe("unranked");
    expect(verdict.ranked).toBe(false);
  });

  it("reste non classe quand le taux de victoire est absent", () => {
    expect(championTier(build({ championWinRate: null })).tier).toBe("unranked");
    expect(championTier(null).tier).toBe("unranked");
  });

  it("reste descriptif et ne promet jamais une victoire", () => {
    const verdict = championTier(build({ championWinRate: 0.58 }));
    const caveat = verdict.caveat.toLowerCase();
    expect(caveat).not.toContain("victoire garantie");
    expect(caveat).not.toContain("gagne assure");
    expect(caveat).toContain("descriptive");
  });
});
