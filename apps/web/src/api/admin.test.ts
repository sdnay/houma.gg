import { describe, expect, it, vi } from "vitest";

import { createInvitation, listAccountCoverage, listAccounts, updateMembership } from "./admin";

const options = { organizationId: "8", accessToken: "secret", baseUrl: "https://api.example.test" };

describe("administration client", () => {
  it("validates private player accounts and sends bearer identity", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ items: [{
      id: "4", playerId: "2", platformRegion: "EUW1", gameName: "Hidden", tagLine: "PRO",
      accountType: "secondary", status: "likely", confidence: 0.82, sourceType: "organization",
      sourceReference: null, evidenceNote: "Organization staff account link",
      resolutionStatus: null, resolutionErrorCode: null,
      discoveryStatus: null, discoveryErrorCode: null, discoveryLastScannedAt: null,
      discoveryLastDiscoveredCount: null, discoveryLastQueuedCount: null,
      createdAt: "2026-07-13T00:00:00.000Z",
    }], nextCursor: null }), { status: 200, headers: { "content-type": "application/json" } }));

    const result = await listAccounts({ ...options, fetchImplementation }, "2");

    expect(result.items[0]?.gameName).toBe("Hidden");
    expect(fetchImplementation).toHaveBeenCalledWith(expect.stringContaining("/players/2/accounts"), expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer secret" }),
    }));
  });

  it("validates roster-wide SoloQ coverage", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      summary: {
        rosterPlayers: 5, playersWithAccounts: 4, riotReadyPlayers: 3, scannedPlayers: 3,
        accountCoverage: 0.8, soloqCoverage: 0.6, discoveredMatches: 120, ingestedMatches: 118,
      },
      publicRegistry: {
        state: "ready", lastCompletedAt: "2026-07-13T00:00:00.000Z",
        accountCount: 25, projectedAccountCount: 10, conflictCount: 0,
        unresolvedPlayerCount: 2, errorCode: null,
      },
      players: [{
        playerId: "2", handle: "Mid", primaryRole: "MID", teamName: "Main",
        accountCount: 2, verifiedAccountCount: 2, riotReadyAccountCount: 2,
        scannedAccountCount: 2, discoveredMatchCount: 40, ingestedMatchCount: 39,
        lastScannedAt: "2026-07-13T00:00:00.000Z",
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const result = await listAccountCoverage({ ...options, fetchImplementation });

    expect(result.summary.soloqCoverage).toBe(0.6);
    expect(result.publicRegistry.projectedAccountCount).toBe(10);
    expect(result.players[0]?.ingestedMatchCount).toBe(39);
  });

  it("returns the one-time invitation token and never places it in the URL", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      invitation: { id: "9", email: "coach@example.test", role: "coach", status: "pending", expiresAt: "2026-07-16T00:00:00.000Z", invitedBySubject: "owner", acceptedBySubject: null, createdAt: "2026-07-13T00:00:00.000Z", updatedAt: "2026-07-13T00:00:00.000Z", acceptedAt: null, revokedAt: null },
      token: "one-time-token-value-that-is-long-enough",
    }), { status: 201, headers: { "content-type": "application/json" } }));

    const result = await createInvitation({ ...options, fetchImplementation }, { email: "coach@example.test", role: "coach", expiresInHours: 72 });

    expect(result.token).toContain("one-time");
    expect(fetchImplementation.mock.calls[0]?.[0]).not.toContain(result.token);
    expect(fetchImplementation.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
  });

  it("surfaces normalized API errors for failed mutations", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ message: "Owner is immutable" }), { status: 409, headers: { "content-type": "application/json" } }));
    await expect(updateMembership({ ...options, fetchImplementation }, "1", "admin")).rejects.toThrow("Owner is immutable");
  });
});
