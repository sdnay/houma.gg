import { describe, expect, it } from "vitest";

import { aggregateContextualItemSets } from "./analyticsService";

describe("contextual item gameplans", () => {
  it("aggregates only equally nearest contexts and ranks with conservative win evidence", () => {
    const result = aggregateContextualItemSets([
      { ally_champion_ids: [2, 3, 40, 50], opponent_champion_ids: [6, 7, 60, 70, 80], item_ids: [3002, 3001], games: 2, wins: 2 },
      { ally_champion_ids: [2, 3, 41, 51], opponent_champion_ids: [6, 7, 61, 71, 81], item_ids: [3001, 3002], games: 2, wins: 1 },
      { ally_champion_ids: [2, 30, 40, 50], opponent_champion_ids: [6, 60, 70, 80, 90], item_ids: [3001, 3002], games: 20, wins: 20 },
      { ally_champion_ids: [2, 3, 4, 50], opponent_champion_ids: [6, 7, 8, 70, 80], item_ids: [4001, 4002], games: 4, wins: 3 },
    ], [2, 3, 4, 5], [6, 7, 8, 9, 10], 3);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ itemIds: [4001, 4002], contextMatches: 6 });
    expect(result[1]).toMatchObject({
      itemIds: [3001, 3002],
      contextMatches: 4,
      sample: { games: 4, wins: 3, matchedContexts: 2 },
    });
    expect(result[1]!.sample.games).not.toBe(24);
  });

  it("does not recommend an item set below the minimum aggregated sample", () => {
    const result = aggregateContextualItemSets([
      { ally_champion_ids: [2, 3, 4, 5], opponent_champion_ids: [6, 7, 8, 9, 10], item_ids: [3001, 3002], games: 2, wins: 2 },
    ], [2, 3, 4, 5], [6, 7, 8, 9, 10], 3);

    expect(result).toEqual([]);
  });
});
