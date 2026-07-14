import { describe, expect, it, vi } from "vitest";

import { createIngestionRequests, updateDataSourceStatus } from "./dataOperations";

const options = { organizationId: "8", accessToken: "secret", baseUrl: "https://api.example.test" };
const requestPayload = {
  id: "19", dataSourceId: "4", sourceName: "Team source", regionalRoute: "europe", matchId: "EUW1_7",
  status: "queued", priority: 50, attemptCount: 0, requestedBySubject: "analyst", ingestionJobId: null,
  lastErrorCode: null, requestedAt: "2026-07-13T00:00:00.000Z", startedAt: null, finishedAt: null,
  updatedAt: "2026-07-13T00:00:00.000Z",
};

describe("data operations client", () => {
  it("submits bounded match ids in the request body", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      items: [requestPayload], createdCount: 1,
    }), { status: 202, headers: { "content-type": "application/json" } }));

    const result = await createIngestionRequests(
      { ...options, fetchImplementation },
      { dataSourceId: "4", regionalRoute: "europe", matchIds: ["EUW1_7"], priority: 50 },
    );

    expect(result.createdCount).toBe(1);
    expect(fetchImplementation).toHaveBeenCalledWith(
      expect.stringContaining("/ingestion-requests"),
      expect.objectContaining({ method: "POST", body: expect.stringContaining("EUW1_7") }),
    );
  });

  it("records suspension reasons without putting them in the URL", async () => {
    const source = {
      id: "4", name: "Team source", sourceType: "riot_match_v5", authorizationBasis: "organization_owned",
      authorizationReference: "register", purpose: "analysis", retentionDays: 365, status: "suspended",
      statusReason: "Authorization review", createdBySubject: "owner", reviewedBySubject: "owner",
      reviewedAt: "2026-07-13T00:00:00.000Z", lastUsedAt: null, createdAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z",
    };
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(source), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));

    await updateDataSourceStatus({ ...options, fetchImplementation }, "4", "suspended", "Authorization review");

    expect(fetchImplementation.mock.calls[0]?.[0]).not.toContain("Authorization");
    expect(fetchImplementation.mock.calls[0]?.[1]?.body).toContain("Authorization review");
  });
});
