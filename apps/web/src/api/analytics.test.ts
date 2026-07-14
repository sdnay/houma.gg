import { describe, expect, it, vi } from "vitest";

import { fetchChampionBaseline, fetchDraftPlans, fetchNextDraftActionBaseline } from "./analytics";

const run = {
  id: "4",
  algorithmVersion: "champion-baseline-v3",
  sourceMatchCount: 120,
  sourceContentSha256: "a".repeat(64),
  status: "completed",
  createdAt: "2026-07-12T12:00:00.000Z",
};

describe("analytics API client", () => {
  it("requests and validates a role baseline", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      run,
      patch: "16.13",
      role: "TOP",
      items: [{
        championId: 266,
        sample: { roleOpportunities: 120, picks: 30, wins: 18 },
        pickRate: 0.25,
        posteriorWinRate: 0.5968,
        winRateInterval: { lower: 0.423, upper: 0.754, method: "wilson_score" },
        pickRateInterval: { lower: 0.18, upper: 0.334, method: "wilson_score" },
        priority: { role: 18, definition: "wilson_lower_bound_x100" },
      }],
    }), { status: 200 }));

    const result = await fetchChampionBaseline({
      session: { organizationId: "3", accessToken: "verified-token" },
      patch: "16.13",
      role: "TOP",
      baseUrl: "http://127.0.0.1:4100",
      fetchImplementation,
    });

    expect(result.items[0]?.championId).toBe(266);
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toContain("role=TOP");
    expect(fetchImplementation.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: "Bearer verified-token",
    });
  });

  it("rejects a malformed statistical response", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      run: { ...run, sourceContentSha256: "not-a-hash" },
      patch: "16.13",
      role: null,
      items: [],
    }), { status: 200 }));

    await expect(fetchChampionBaseline({
      session: { organizationId: "3", accessToken: "verified-token" },
      patch: "16.13",
      fetchImplementation,
    })).rejects.toThrow();
  });

  it("loads every observed next-action candidate for legal conditioning", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      run: {
        id: "9",
        algorithmVersion: "manual-draft-action-v1",
        sourceSessionCount: 40,
        sourceActionCount: 800,
        sourceContentSha256: "b".repeat(64),
        status: "completed",
        createdAt: "2026-07-13T08:00:00.000Z",
      },
      patch: "16.13",
      firstPickSide: "red",
      sequence: 9,
      pickOrderAvailable: true,
      source: "manual_completed_sessions",
      context: {
        side: "red",
        type: "pick",
        observations: 40,
        observedChampions: 2,
        candidateUniverseSize: 173,
        dirichletAlpha: 0.5,
        unseenChampionProbability: 0.00395,
      },
      candidates: [{ championId: 61, observations: 12, probability: 0.09881 }],
    }), { status: 200 }));

    const result = await fetchNextDraftActionBaseline({
      session: { organizationId: "3", accessToken: "verified-token" },
      patch: "16.13",
      firstPickSide: "red",
      sequence: 9,
      baseUrl: "http://127.0.0.1:4100",
      fetchImplementation,
    });

    expect(result.context?.candidateUniverseSize).toBe(173);
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toContain("limit=200");
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toContain("firstPickSide=red");
  });

  it("accepts the automatic open professional draft source", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      run: {
        id: "open-draft-16.13-blue-deadbeef1234",
        algorithmVersion: "open-professional-draft-action-v1",
        sourceSessionCount: 120,
        sourceActionCount: 2_400,
        sourceContentSha256: "d".repeat(64),
        status: "completed",
        createdAt: "2026-07-13T08:00:00.000Z",
      },
      patch: "16.13",
      firstPickSide: "blue",
      sequence: 1,
      pickOrderAvailable: true,
      source: "open_professional_drafts",
      context: {
        side: "blue",
        type: "ban",
        observations: 120,
        observedChampions: 45,
        candidateUniverseSize: 173,
        dirichletAlpha: 0.5,
        unseenChampionProbability: 0.00242,
      },
      candidates: [{ championId: 266, observations: 12, probability: 0.0605 }],
    }), { status: 200 }));

    const result = await fetchNextDraftActionBaseline({
      session: { organizationId: "3", accessToken: "verified-token" },
      patch: "16.13",
      firstPickSide: "blue",
      sequence: 1,
      fetchImplementation,
    });

    expect(result.source).toBe("open_professional_drafts");
    expect(result.run.sourceSessionCount).toBe(120);
  });

  it("validates connected complete-draft plans and their provenance", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      draftSessionId: "42",
      patch: "16.13",
      activeSide: "blue",
      search: {
        algorithmVersion: "draft-beam-expectation-v1",
        evaluatedLeaves: 64,
        retainedScenarioMass: 0.82,
        plans: [{
          rank: 1,
          actions: [{ sequence: 19, side: "blue", type: "pick", championId: 61, role: "SUP", probability: 0.2, observations: 12 }],
          winProbability: 0.58,
          worstCaseWinProbability: 0.51,
          confidence: 0.93,
          scenarioMass: 0.24,
          evaluatedScenarios: 8,
          championCapital: Array.from({ length: 10 }, (_, index) => index + 1),
          factors: [{ feature: "champion_role:61:SUP", contribution: 0.4 }],
        }],
      },
      provenance: {
        outcomeModel: {
          algorithmVersion: "draft-outcome-logistic-v1", artifactSha256: "c".repeat(64),
          sourceContentSha256: "d".repeat(64), trainMatchCount: 800, testMatchCount: 200,
          expectedCalibrationError: 0.07,
        },
        actionBaseline: {
          algorithmVersion: "manual-draft-action-v1", sourceContentSha256: "e".repeat(64),
          sourceSessionCount: 60, sourceActionCount: 1_200,
        },
        championRoleBaseline: {
          algorithmVersion: "champion-baseline-v3", sourceContentSha256: "f".repeat(64), sourceMatchCount: 1_000,
        },
      },
    }), { status: 200 }));

    const result = await fetchDraftPlans({
      session: { organizationId: "3", accessToken: "verified-token" },
      draftSessionId: "42",
      fetchImplementation,
    });

    expect(result.search.plans[0]?.winProbability).toBe(0.58);
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toContain("draft-sessions/42/plans");
  });
});
