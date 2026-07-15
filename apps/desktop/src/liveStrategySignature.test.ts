import { describe, expect, it } from "vitest";

import { liveStrategySignature } from "./liveStrategySignature";
import type { LiveAramSnapshot } from "./types";

const snapshot: LiveAramSnapshot = {
  sessionKey: "test",
  observedAt: "2026-07-15T10:00:00Z",
  gameTimeSeconds: 601,
  championName: "Seraphine",
  level: 11,
  currentGold: 740,
  healthPercent: 0.82,
  kills: 3,
  deaths: 2,
  assists: 14,
  items: [{ id: 6653, name: "Liandry", count: 1 }],
  allies: ["Caitlyn"],
  enemies: ["Sion"],
  abilities: [{ slot: "Q", name: "High Note", rank: 5 }],
  participants: [{ championName: "Sion", isLocal: false, isAlly: false, level: 11, kills: 2, deaths: 4, assists: 7, itemIds: [3065] }],
};

describe("live strategy signature", () => {
  it("changes for meaningful live context and ignores observation timestamps", () => {
    const baseline = liveStrategySignature(snapshot);
    expect(liveStrategySignature({ ...snapshot, observedAt: "2026-07-15T10:00:02Z" })).toBe(baseline);
    expect(liveStrategySignature({ ...snapshot, gameTimeSeconds: 661 })).not.toBe(baseline);
    expect(liveStrategySignature({ ...snapshot, currentGold: 1_040 })).not.toBe(baseline);
    expect(liveStrategySignature({ ...snapshot, healthPercent: 0.32 })).not.toBe(baseline);
    expect(liveStrategySignature({ ...snapshot, assists: 15 })).not.toBe(baseline);
  });
});
