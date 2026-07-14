import { describe, expect, it, vi } from "vitest";

import { createDraftSeries, fetchFearlessCapital } from "./draftSeries";

const series = {
  id: "12",
  name: "Semifinal",
  patch: "16.13",
  seriesFormat: "BO3",
  ruleset: "full_fearless_global_v1",
  teamA: { id: "4", name: "Alpha" },
  teamB: { id: null, name: "Opponent" },
  status: "active",
  revision: 1,
  createdAt: "2026-07-13T08:00:00.000Z",
  updatedAt: "2026-07-13T08:00:00.000Z",
};

describe("draft series API client", () => {
  it("creates a versioned Full Fearless series", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(series), { status: 201 }),
    );
    const created = await createDraftSeries("3", {
      name: "Semifinal",
      patch: "16.13",
      seriesFormat: "BO3",
      ruleset: "full_fearless_global_v1",
      teamAId: "4",
      teamAName: "Alpha",
      teamBName: "Opponent",
    }, { accessToken: "token", fetchImplementation });

    expect(created.ruleset).toBe("full_fearless_global_v1");
    expect(fetchImplementation.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it("validates champion capital before a game", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      series,
      beforeGame: 2,
      rules: {
        ruleset: "full_fearless_global_v1",
        globalForBothTeams: true,
        consumedFrom: "completed_previous_game_picks",
        standardBansPerGame: 10,
      },
      championUniverseSize: 173,
      consumedChampionCount: 1,
      remainingChampionCount: 172,
      score: { teamA: 1, teamB: 0 },
      results: [{ draftSessionId: "20", gameNumber: 1, winnerTeam: "team_a", recordedAt: "2026-07-13T10:00:00.000Z" }],
      consumedChampions: [{ championId: 266, firstGame: 1, pickedBySide: "blue" }],
      games: [{ sessionId: "20", gameNumber: 1, status: "completed", pickCount: 10 }],
    }), { status: 200 }));

    const capital = await fetchFearlessCapital("3", "12", 2, { accessToken: "token", fetchImplementation });
    expect(capital.consumedChampions).toEqual([{ championId: 266, firstGame: 1, pickedBySide: "blue" }]);
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toContain("beforeGame=2");
  });
});
