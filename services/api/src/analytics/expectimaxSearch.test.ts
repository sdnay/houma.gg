import { standardDraftSequence, type Role } from "@lol/domain";
import { describe, expect, it } from "vitest";

import { searchDraftExpectimax } from "./expectimaxSearch";
import type { SearchAction } from "./draftSearch";

describe("draft expectimax research search", () => {
  it("maximizes our decision while integrating the opponent policy", () => {
    const turns = standardDraftSequence("blue");
    const actions = completePrefix(turns.slice(0, 18));
    const result = searchDraftExpectimax({
      activeSide: "blue",
      firstPickSide: "blue",
      actions,
      candidates: (_state, turn) => turn.sequence === 19
        ? [candidate(turn, 1901, 0.7), candidate(turn, 1902, 0.3)]
        : [candidate(turn, 2001, 0.8), candidate(turn, 2002, 0.2)],
      value: (state) => {
        const own = state.find((action) => action.sequence === 19)?.championId;
        const opponent = state.find((action) => action.sequence === 20)?.championId;
        if (own === 1901) return opponent === 2001 ? 0.45 : 0.9;
        return opponent === 2001 ? 0.6 : 0.62;
      },
      maximumDepth: 2,
    });

    expect(result.recommendations[0]).toMatchObject({ action: { championId: 1902 } });
    expect(result.recommendations[0]!.expectedValue).toBeCloseTo(0.604);
    expect(result.truncated).toBe(false);
  });

  it("reports budget truncation instead of hiding partial search", () => {
    const result = searchDraftExpectimax({
      activeSide: "blue",
      firstPickSide: "blue",
      actions: [],
      candidates: (_state, turn) => [candidate(turn, turn.sequence * 100 + 1, 0.5), candidate(turn, turn.sequence * 100 + 2, 0.5)],
      value: () => 0.5,
      maximumDepth: 20,
      nodeBudget: 10,
    });

    expect(result.truncated).toBe(true);
    expect(result.visitedNodes).toBe(10);
  });
});

function candidate(
  turn: ReturnType<typeof standardDraftSequence>[number],
  championId: number,
  probability: number,
) {
  return { action: { ...turn, championId, role: turn.type === "pick" ? "SUP" as Role : null }, probability };
}

function completePrefix(turns: readonly ReturnType<typeof standardDraftSequence>[number][]): SearchAction[] {
  const pickCounts = { blue: 0, red: 0 };
  const roles: readonly Role[] = ["TOP", "JGL", "MID", "BOT", "SUP"];
  return turns.map((turn) => ({
    ...turn,
    championId: turn.sequence,
    role: turn.type === "pick" ? roles[pickCounts[turn.side]++]! : null,
  }));
}
