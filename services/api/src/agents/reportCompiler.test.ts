import { describe, expect, it } from "vitest";

import { agentInputSha256, compileAgentReport } from "./reportCompiler";

const seed = {
  recommendation: "Review the measured branch.",
  confidence: 0.72,
  facts: ["The baseline contains 120 observations."],
  inferences: ["The measured branch deserves priority review."],
  hypotheses: ["The opponent may have prepared an unseen response."],
  assumptions: ["The patch is correct."],
  risks: ["Preparation can change."],
  alternatives: ["Review the second branch."],
  evidence: [{ source: "test_baseline", locator: "/tests/1", observedAt: "2026-07-13T00:00:00.000Z", modelVersion: "baseline-v1", freshness: "historical" as const, payload: { observations: 120 } }],
};

describe("agent report compiler", () => {
  it("classifies claims and binds every statement to content-addressed evidence", () => {
    const report = compileAgentReport("draft", seed);
    expect(report.contractVersion).toBe("lol-agent-report-v1");
    expect(report.statements.map((item) => item.classification)).toEqual(["fact", "inference", "hypothesis"]);
    expect(report.statements.every((item) => item.evidenceIds[0] === "evidence-1")).toBe(true);
    expect(report.evidence[0]?.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.promptSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.evaluation).toEqual({
      evaluationVersion: "agent-contract-eval-v1",
      status: "passed",
      metrics: { citationCoverage: 1, provenanceCoverage: 1, sensitiveOutputDetected: false },
    });
  });

  it("hashes semantically identical object inputs independently of key order", () => {
    expect(agentInputSha256({ patch: "16.13", agent: "meta" })).toBe(agentInputSha256({ agent: "meta", patch: "16.13" }));
  });

  it("refuses reports without evidence or with invalid confidence", () => {
    expect(() => compileAgentReport("meta", { ...seed, evidence: [] })).toThrow(/evidence/);
    expect(() => compileAgentReport("meta", { ...seed, confidence: 1.2 })).toThrow(/confidence/);
  });
});
