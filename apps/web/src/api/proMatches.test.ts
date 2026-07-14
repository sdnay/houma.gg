import { describe, expect, it, vi } from "vitest";

import { listProMatches } from "./proMatches";

describe("professional match catalog client", () => {
  it("loads a regional live schedule with bearer identity", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      items: [{
        id: "81", provider: "pandascore", name: "Blue vs Red", status: "running",
        scheduledAt: "2026-07-13T12:00:00.000Z", beginAt: "2026-07-13T12:03:00.000Z", endAt: null,
        matchType: "best_of", numberOfGames: 3,
        league: { name: "LEC", slug: "lec", imageUrl: null }, seriesName: "Summer", tournamentName: "Week 1",
        catalogRegion: "EMEA", liveSupported: true, draftFeedCapability: "champion_state",
        opponents: [
          { position: 1, teamId: "4", name: "Blue", acronym: "BLU", imageUrl: null, score: 1, winner: false },
          { position: 2, teamId: "5", name: "Red", acronym: "RED", imageUrl: null, score: 0, winner: false },
        ],
        lastSeenAt: "2026-07-13T12:05:00.000Z",
      }],
      linkedClub: null,
      providerStatus: "ready",
      lastSynchronizedAt: "2026-07-13T12:05:00.000Z",
      openData: {
        source: "Oracle's Elixir", access: "public_no_account", status: "ready",
        gameCount: 1200, orderedActionCount: 24000, teamCount: 180,
        latestGameAt: "2026-07-13T10:00:00.000Z",
        lastSynchronizedAt: "2026-07-13T12:04:00.000Z",
      },
      serverTime: "2026-07-13T12:05:01.000Z",
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const result = await listProMatches(
      { organizationId: "7", accessToken: "token" },
      { view: "live", region: "EMEA" },
      fetchImplementation,
    );

    expect(result.items[0]?.draftFeedCapability).toBe("champion_state");
    expect(result.openData.access).toBe("public_no_account");
    expect(fetchImplementation).toHaveBeenCalledWith(expect.stringContaining("view=live&limit=100&region=EMEA"), expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer token" }),
    }));
  });
});
