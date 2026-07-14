import { describe, expect, it, vi } from "vitest";

import { getMatch, listMatches, listTimelineEvents, type MatchApiError } from "./matches";

const options = {
  session: { organizationId: "42", accessToken: "access-token" },
  baseUrl: "https://api.example.test",
};

const baseMatch = {
  matchId: "EUW1_7000000001", regionalRoute: "europe", dataVersion: "2", gameId: "7000000001",
  platformId: "EUW1", gameCreation: "2026-07-13T00:00:00.000Z", gameStart: null, gameEnd: null,
  gameDurationSeconds: 1200, gameMode: "ARAM", gameType: "MATCHED_GAME", gameVersion: "16.13.1.1",
  mapId: 12, queueId: 450, provenance: { matchSha256: "a".repeat(64), timelineSha256: "b".repeat(64), firstIngestedAt: "2026-07-13T00:00:00.000Z", lastIngestedAt: "2026-07-13T00:00:00.000Z" },
};

describe("tenant match client", () => {
  it("sends allowlisted filters and bearer identity", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      items: [{ ...baseMatch, teams: [{ teamId: 100, win: true }], participants: [{ participantId: 1, teamId: 100, championId: 266, championName: "Aatrox", teamPosition: "", player: { playerId: "137", handle: "Caps", role: "MID", teamName: "G2 Esports" } }] }],
      nextCursor: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const result = await listMatches(
      { ...options, fetchImplementation },
      { playerId: "137", queueId: 450, championId: 266, gameMode: "ARAM" },
    );

    expect(result.items[0]?.matchId).toBe("EUW1_7000000001");
    expect(result.items[0]?.participants[0]?.player?.handle).toBe("Caps");
    const requestUrl = String(fetchImplementation.mock.calls[0]?.[0]);
    expect(requestUrl).toContain("queueId=450");
    expect(requestUrl).toContain("championId=266");
    expect(requestUrl).toContain("playerId=137");
    expect(fetchImplementation.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ authorization: "Bearer access-token" }),
    });
  });

  it("validates match detail and curated timeline events", async () => {
    const detailFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      ...baseMatch,
      teams: [{ teamId: 100, win: true, bans: [] }],
      participants: [{ participantId: 1, teamId: 100, championId: 266, championName: "Aatrox", teamPosition: "", player: { playerId: "137", handle: "Caps", role: "MID", teamName: "G2 Esports" }, individualPosition: "", win: true, kills: 8, deaths: 3, assists: 12, items: [3071, 3047, 0, 0, 0, 0, 2052] }],
      timeline: { frameCount: 2, participantFrameCount: 2, eventCount: 1, firstTimestampMs: 0, lastTimestampMs: 60000 },
      normalizationQuality: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const timelineFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      items: [{ frameIndex: 0, eventIndex: 0, timestampMs: 100, eventType: "ITEM_PURCHASED", participantId: 1, killerId: null, victimId: null, creatorId: null, assistingParticipantIds: [], itemId: 1001, beforeItemId: null, afterItemId: null, skillSlot: null, levelUpType: null, killerTeamId: null, monsterType: null, monsterSubType: null, buildingType: null, towerType: null, laneType: null, wardType: null, position: null }],
      nextCursor: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));

    expect((await getMatch({ ...options, fetchImplementation: detailFetch }, baseMatch.matchId)).participants[0]?.items).toHaveLength(7);
    expect((await listTimelineEvents({ ...options, fetchImplementation: timelineFetch }, baseMatch.matchId, { itemOnly: true }, "event-cursor")).items[0]?.itemId).toBe(1001);
    expect(String(timelineFetch.mock.calls[0]?.[0])).toContain("itemOnly=true");
    expect(String(timelineFetch.mock.calls[0]?.[0])).toContain("cursor=event-cursor");
  });

  it("normalizes API failures", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "MATCH_NOT_FOUND", message: "Unavailable" }), { status: 404 }));
    await expect(getMatch({ ...options, fetchImplementation }, "EUW1_1")).rejects.toEqual(expect.objectContaining<Partial<MatchApiError>>({ code: "MATCH_NOT_FOUND", status: 404 }));
  });
});
