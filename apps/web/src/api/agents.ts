import { z } from "zod";

import { API_BASE_URL } from "./client";

const agentTypeSchema = z.enum(["meta", "scout", "draft", "build"]);
const reportSchema = z.object({
  contractVersion: z.string(), agent: agentTypeSchema, promptVersion: z.string(), promptSha256: z.string(),
  recommendation: z.string(), confidence: z.number(), generatedAt: z.string(),
  statements: z.array(z.object({ id: z.string(), classification: z.enum(["fact", "inference", "hypothesis"]), text: z.string(), confidence: z.number(), evidenceIds: z.array(z.string()) })),
  evidence: z.array(z.object({ id: z.string(), source: z.string(), locator: z.string(), observedAt: z.string(), modelVersion: z.string().nullable(), freshness: z.enum(["current", "historical", "unknown"]), payloadSha256: z.string() })),
  assumptions: z.array(z.string()), risks: z.array(z.string()), alternatives: z.array(z.string()),
  evaluation: z.object({ evaluationVersion: z.string(), status: z.literal("passed"), metrics: z.object({ citationCoverage: z.number(), provenanceCoverage: z.number(), sensitiveOutputDetected: z.boolean() }) }),
});
const runSchema = z.object({
  id: z.string(), agent: agentTypeSchema, contractVersion: z.string(), promptVersion: z.string(), promptSha256: z.string(), inputSha256: z.string(),
  request: z.record(z.string(), z.unknown()), report: reportSchema, createdAt: z.string(),
});

export type AgentType = z.infer<typeof agentTypeSchema>;
export type AgentRun = z.infer<typeof runSchema>;
export type AgentReportInput =
  | { readonly agent: "meta"; readonly patch: string; readonly role?: "TOP" | "JGL" | "MID" | "BOT" | "SUP" }
  | { readonly agent: "scout"; readonly patch: string; readonly teamId: string }
  | { readonly agent: "draft" | "build"; readonly draftSessionId: string };

interface Options { readonly organizationId: string; readonly accessToken: string; readonly baseUrl?: string; readonly fetchImplementation?: typeof fetch }

async function request<T>(path: string, schema: z.ZodType<T>, options: Options, init?: RequestInit): Promise<T> {
  const response = await (options.fetchImplementation ?? fetch)(`${options.baseUrl ?? API_BASE_URL}${path}`, {
    ...init, credentials: "omit", headers: { accept: "application/json", authorization: `Bearer ${options.accessToken}`, "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(payload?.message ?? `Agent request returned ${response.status}`);
  }
  return schema.parse(await response.json());
}

const root = (id: string) => `/v1/organizations/${encodeURIComponent(id)}/agents`;
export const listAgentRuns = (options: Options) => request(`${root(options.organizationId)}/runs?limit=50`, z.object({ items: z.array(runSchema) }), options);
export const createAgentReport = (options: Options, input: AgentReportInput) => request(`${root(options.organizationId)}/reports`, runSchema, options, { method: "POST", body: JSON.stringify(input) });
