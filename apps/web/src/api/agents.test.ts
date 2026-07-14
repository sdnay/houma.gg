import { describe, expect, it, vi } from "vitest";

import { createAgentReport, listAgentRuns } from "./agents";

const report = {
  contractVersion: "lol-agent-report-v1", agent: "meta", promptVersion: "meta-agent-v1", promptSha256: "a".repeat(64),
  recommendation: "Review champion 1.", confidence: 0.7, generatedAt: "2026-07-13T00:00:00.000Z",
  statements: [{ id: "statement-1", classification: "fact", text: "120 matches.", confidence: 0.8, evidenceIds: ["evidence-1"] }],
  evidence: [{ id: "evidence-1", source: "baseline", locator: "/baseline", observedAt: "2026-07-13T00:00:00.000Z", modelVersion: "v1", freshness: "historical", payloadSha256: "b".repeat(64) }],
  assumptions: [], risks: ["Drift"], alternatives: [],
  evaluation: { evaluationVersion: "agent-contract-eval-v1", status: "passed", metrics: { citationCoverage: 1, provenanceCoverage: 1, sensitiveOutputDetected: false } },
};
const run = { id: "7", agent: "meta", contractVersion: "lol-agent-report-v1", promptVersion: "meta-agent-v1", promptSha256: "a".repeat(64), inputSha256: "c".repeat(64), request: { agent: "meta", patch: "16.13" }, report, createdAt: "2026-07-13T00:00:00.000Z" };
const options = { organizationId: "2", accessToken: "token", baseUrl: "https://api.example.test" };

describe("agent API client", () => {
  it("loads and validates immutable run history", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ items: [run] }), { status: 200, headers: { "content-type": "application/json" } }));
    const result = await listAgentRuns({ ...options, fetchImplementation });
    expect(result.items[0]?.report.statements[0]?.classification).toBe("fact");
  });

  it("posts only the structured agent input", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(run), { status: 201, headers: { "content-type": "application/json" } }));
    await createAgentReport({ ...options, fetchImplementation }, { agent: "meta", patch: "16.13" });
    expect(fetchImplementation).toHaveBeenCalledWith(expect.stringContaining("/agents/reports"), expect.objectContaining({ method: "POST", body: JSON.stringify({ agent: "meta", patch: "16.13" }) }));
  });
});
