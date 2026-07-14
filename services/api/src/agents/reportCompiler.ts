import { createHash } from "node:crypto";

import type { AgentType } from "./schemas";

export const AGENT_CONTRACT_VERSION = "lol-agent-report-v1";

const promptRegistry: Readonly<Record<AgentType, { readonly version: string; readonly instruction: string }>> = {
  meta: { version: "meta-agent-v1", instruction: "Explain patch statistics. Separate observed facts from strategic inference. Never infer player intent." },
  scout: { version: "scout-agent-v1", instruction: "Explain opponent style from authorized team aggregates. Treat hidden-account knowledge as private evidence, never public identity." },
  draft: { version: "draft-agent-v1", instruction: "Explain promoted draft-search plans and uncertainty. Do not create win probabilities or override legality constraints." },
  build: { version: "build-agent-v1", instruction: "Explain contextual final-item evidence. Do not invent purchase order, runes, or recommendations absent from the baseline." },
};

export interface EvidenceSeed {
  readonly source: string;
  readonly locator: string;
  readonly observedAt: string;
  readonly modelVersion: string | null;
  readonly freshness: "current" | "historical" | "unknown";
  readonly payload: unknown;
}

export interface ReportSeed {
  readonly recommendation: string;
  readonly confidence: number;
  readonly facts: readonly string[];
  readonly inferences: readonly string[];
  readonly hypotheses?: readonly string[];
  readonly assumptions: readonly string[];
  readonly risks: readonly string[];
  readonly alternatives: readonly string[];
  readonly evidence: readonly EvidenceSeed[];
}

export interface AgentStatement {
  readonly id: string;
  readonly classification: "fact" | "inference" | "hypothesis";
  readonly text: string;
  readonly confidence: number;
  readonly evidenceIds: readonly string[];
}

export function compileAgentReport(agent: AgentType, seed: ReportSeed) {
  if (seed.evidence.length === 0) throw new Error("Agent reports require at least one evidence source");
  if (seed.confidence < 0 || seed.confidence > 1) throw new Error("Agent confidence must be between zero and one");
  const prompt = promptRegistry[agent];
  const evidence = seed.evidence.map((item, index) => ({
    id: `evidence-${index + 1}`,
    source: item.source,
    locator: item.locator,
    observedAt: item.observedAt,
    modelVersion: item.modelVersion,
    freshness: item.freshness,
    payloadSha256: sha256(canonicalJson(item.payload)),
  }));
  const evidenceIds = evidence.map((item) => item.id);
  const statements: AgentStatement[] = [
    ...seed.facts.map((text, index) => statement("fact", text, Math.max(seed.confidence, 0.75), evidenceIds, index)),
    ...seed.inferences.map((text, index) => statement("inference", text, seed.confidence, evidenceIds, index + seed.facts.length)),
    ...(seed.hypotheses ?? []).map((text, index) => statement("hypothesis", text, Math.min(seed.confidence, 0.5), evidenceIds, index + seed.facts.length + seed.inferences.length)),
  ];
  const citationCoverage = statements.length === 0 ? 1 : statements.filter((item) => item.evidenceIds.every((id) => evidence.some((source) => source.id === id))).length / statements.length;
  const provenanceCoverage = evidence.filter((item) => item.payloadSha256.length === 64 && item.source.length > 0 && item.observedAt.length > 0).length / evidence.length;
  const sensitiveOutputDetected = /"(?:puuid|accessToken|authorization|tokenSha256)"/i.test(canonicalJson({ statements, evidence }));
  const evaluation = {
    evaluationVersion: "agent-contract-eval-v1",
    status: citationCoverage === 1 && provenanceCoverage === 1 && !sensitiveOutputDetected ? "passed" as const : "failed" as const,
    metrics: { citationCoverage, provenanceCoverage, sensitiveOutputDetected },
  };
  if (evaluation.status !== "passed") throw new Error("Agent report failed contract evaluation");
  return {
    contractVersion: AGENT_CONTRACT_VERSION,
    agent,
    promptVersion: prompt.version,
    promptSha256: sha256(prompt.instruction),
    recommendation: seed.recommendation,
    confidence: seed.confidence,
    statements,
    evidence,
    assumptions: seed.assumptions,
    risks: seed.risks,
    alternatives: seed.alternatives,
    evaluation,
    generatedAt: new Date().toISOString(),
  };
}

export function agentInputSha256(input: unknown): string {
  return sha256(canonicalJson(input));
}

function statement(
  classification: AgentStatement["classification"],
  text: string,
  confidence: number,
  evidenceIds: readonly string[],
  index: number,
): AgentStatement {
  if (text.trim().length === 0) throw new Error("Agent statements cannot be empty");
  return { id: `statement-${index + 1}`, classification, text, confidence, evidenceIds };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Readonly<Record<string, unknown>>)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
