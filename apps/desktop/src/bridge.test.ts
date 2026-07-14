import { describe, expect, it } from "vitest";

import { emptyAramProfile, unavailableBuild } from "./bridge";

describe("desktop degraded mode", () => {
  it("does not fabricate a build when personal observations are insufficient", () => {
    const result = unavailableBuild("Ahri");
    expect(result.state).toBe("insufficient_data");
    expect(result.itemIds).toEqual([]);
    expect(result.confidence).toBe(0);
    expect(result.caveats).toContain("No purchase order is inferred.");
  });

  it("keeps the browser preview empty and labels the impact score correctly", () => {
    const profile = emptyAramProfile();
    expect(profile.recentMatches).toEqual([]);
    expect(profile.sampleGames).toBe(0);
    expect(profile.algorithmVersion).toBe("houma-aram-impact-v5");
    expect(profile.caveats[0]).toContain("not Riot's post-game mastery grade");
  });
});
