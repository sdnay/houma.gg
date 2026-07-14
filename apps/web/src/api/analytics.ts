import { z } from "zod";

import { API_BASE_URL } from "./client";
import type { ReferenceSession } from "./reference";

const roleSchema = z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]);
const rateSchema = z.number().min(0).max(1);
const priorityScoreSchema = z.number().min(0).max(100);
const intervalSchema = z.object({
  lower: rateSchema,
  upper: rateSchema,
  method: z.literal("wilson_score"),
});
const runSchema = z.object({
  id: z.string(),
  algorithmVersion: z.string().min(1),
  sourceMatchCount: z.number().int().nonnegative(),
  sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.string().min(1),
  createdAt: z.string().datetime(),
});
const patchMetricSchema = z.object({
  championId: z.number().int().positive(),
  sample: z.object({
    teamOpportunities: z.number().int().nonnegative(),
    picks: z.number().int().nonnegative(),
    bans: z.number().int().nonnegative(),
    wins: z.number().int().nonnegative(),
  }),
  pickRate: rateSchema,
  banRate: rateSchema,
  presenceRate: rateSchema,
  posteriorWinRate: rateSchema,
  winRateInterval: intervalSchema,
  pickRateInterval: intervalSchema,
  banRateInterval: intervalSchema,
  presenceRateInterval: intervalSchema,
  priority: z.object({
    pick: priorityScoreSchema,
    ban: priorityScoreSchema,
    meta: priorityScoreSchema,
    definition: z.literal("wilson_lower_bound_x100"),
  }),
});
const roleMetricSchema = z.object({
  championId: z.number().int().positive(),
  sample: z.object({
    roleOpportunities: z.number().int().nonnegative(),
    picks: z.number().int().nonnegative(),
    wins: z.number().int().nonnegative(),
  }),
  pickRate: rateSchema,
  posteriorWinRate: rateSchema,
  winRateInterval: intervalSchema,
  pickRateInterval: intervalSchema,
  priority: z.object({
    role: priorityScoreSchema,
    definition: z.literal("wilson_lower_bound_x100"),
  }),
});
const championBaselineSchema = z.object({
  run: runSchema,
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  role: roleSchema.nullable(),
  items: z.array(z.union([patchMetricSchema, roleMetricSchema])),
});
const draftActionBaselineSchema = z.object({
  run: z.object({
    id: z.string(),
    algorithmVersion: z.string().min(1),
    sourceSessionCount: z.number().int().nonnegative(),
    sourceActionCount: z.number().int().nonnegative(),
    sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    status: z.enum(["completed", "empty"]),
    createdAt: z.string().datetime(),
  }),
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  firstPickSide: z.enum(["blue", "red"]),
  sequence: z.number().int().min(1).max(20),
  pickOrderAvailable: z.literal(true),
  source: z.enum(["manual_completed_sessions", "open_professional_drafts"]),
  context: z.object({
    side: z.enum(["blue", "red"]),
    type: z.enum(["pick", "ban"]),
    observations: z.number().int().positive(),
    observedChampions: z.number().int().positive(),
    candidateUniverseSize: z.number().int().positive(),
    dirichletAlpha: z.number().positive(),
    unseenChampionProbability: rateSchema,
  }).nullable(),
  candidates: z.array(z.object({
    championId: z.number().int().positive(),
    observations: z.number().int().positive(),
    probability: rateSchema,
  })),
});
const draftPlanActionSchema = z.object({
  sequence: z.number().int().min(1).max(20),
  side: z.enum(["blue", "red"]),
  type: z.enum(["pick", "ban"]),
  championId: z.number().int().positive(),
  role: roleSchema.nullable(),
  probability: rateSchema,
  observations: z.number().int().nonnegative(),
});
const draftPlanSearchSchema = z.object({
  draftSessionId: z.string(),
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  activeSide: z.enum(["blue", "red"]),
  search: z.object({
    algorithmVersion: z.literal("draft-beam-expectation-v1"),
    evaluatedLeaves: z.number().int().positive(),
    retainedScenarioMass: rateSchema,
    plans: z.array(z.object({
      rank: z.number().int().positive(),
      actions: z.array(draftPlanActionSchema),
      winProbability: rateSchema,
      worstCaseWinProbability: rateSchema,
      confidence: rateSchema,
      scenarioMass: rateSchema,
      evaluatedScenarios: z.number().int().positive(),
      championCapital: z.array(z.number().int().positive()).length(10),
      factors: z.array(z.object({ feature: z.string(), contribution: z.number() })),
    })),
  }),
  provenance: z.object({
    outcomeModel: z.object({
      algorithmVersion: z.string(),
      artifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
      sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
      trainMatchCount: z.number().int().nonnegative(),
      testMatchCount: z.number().int().nonnegative(),
      expectedCalibrationError: rateSchema,
    }),
    actionBaseline: z.object({
      algorithmVersion: z.string(),
      sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
      sourceSessionCount: z.number().int().nonnegative(),
      sourceActionCount: z.number().int().nonnegative(),
    }),
    championRoleBaseline: z.object({
      algorithmVersion: z.string(),
      sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
      sourceMatchCount: z.number().int().nonnegative(),
    }),
  }),
});
const contextualGameplanSchema = z.object({
  draftSessionId: z.string(),
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  activeSide: z.enum(["blue", "red"]),
  inventorySemantics: z.literal("unordered_final_inventory"),
  purchaseOrderAvailable: z.literal(false),
  minimumAggregatedGames: z.number().int().positive(),
  champions: z.array(z.object({
    championId: z.number().int().positive(),
    role: roleSchema,
    recommendations: z.array(z.object({
      rank: z.number().int().positive(),
      itemIds: z.array(z.number().int().positive()).min(2).max(7),
      sample: z.object({
        games: z.number().int().positive(),
        wins: z.number().int().nonnegative(),
        matchedContexts: z.number().int().positive(),
      }),
      contextSimilarity: rateSchema,
      contextMatches: z.number().int().min(0).max(9),
      posteriorWinRate: rateSchema,
      winRateInterval: intervalSchema,
    })),
  })),
  provenance: z.object({
    runId: z.string(),
    algorithmVersion: z.string(),
    sourceMatchCount: z.number().int().nonnegative(),
    sourceObservationCount: z.number().int().nonnegative(),
    sourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    createdAt: z.string().datetime(),
  }),
});

export type ChampionRole = z.infer<typeof roleSchema>;
export type ChampionBaseline = z.infer<typeof championBaselineSchema>;
export type ChampionBaselineMetric = ChampionBaseline["items"][number];
export type DraftActionBaseline = z.infer<typeof draftActionBaselineSchema>;
export type DraftPlanSearch = z.infer<typeof draftPlanSearchSchema>;
export type ContextualGameplan = z.infer<typeof contextualGameplanSchema>;

interface ChampionBaselineRequest {
  readonly session: ReferenceSession;
  readonly patch: string;
  readonly role?: ChampionRole;
  readonly limit?: number;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function fetchChampionBaseline({
  session,
  patch,
  role,
  limit = 100,
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: ChampionBaselineRequest): Promise<ChampionBaseline> {
  const url = new URL(
    `/v1/organizations/${encodeURIComponent(session.organizationId)}/analytics/champions`,
    `${baseUrl}/`,
  );
  url.searchParams.set("patch", patch);
  url.searchParams.set("limit", String(limit));
  if (role) url.searchParams.set("role", role);

  const response = await fetchImplementation(url, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${session.accessToken}`,
    },
    credentials: "omit",
  });
  if (!response.ok) throw new AnalyticsApiError(response.status, "Champion baseline");

  return championBaselineSchema.parse(await response.json());
}

interface DraftActionBaselineRequest {
  readonly session: ReferenceSession;
  readonly patch: string;
  readonly firstPickSide: "blue" | "red";
  readonly sequence: number;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function fetchNextDraftActionBaseline({
  session,
  patch,
  firstPickSide,
  sequence,
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: DraftActionBaselineRequest): Promise<DraftActionBaseline> {
  const url = new URL(
    `/v1/organizations/${encodeURIComponent(session.organizationId)}/analytics/draft-actions/next`,
    `${baseUrl}/`,
  );
  url.searchParams.set("patch", patch);
  url.searchParams.set("firstPickSide", firstPickSide);
  url.searchParams.set("sequence", String(sequence));
  url.searchParams.set("limit", "200");

  const response = await fetchImplementation(url, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${session.accessToken}`,
    },
    credentials: "omit",
  });
  if (!response.ok) throw new AnalyticsApiError(response.status, "Draft action baseline");

  const baseline = draftActionBaselineSchema.parse(await response.json());
  if (baseline.patch !== patch || baseline.firstPickSide !== firstPickSide || baseline.sequence !== sequence) {
    throw new Error("Draft action baseline identity does not match the request");
  }
  return baseline;
}

interface DraftPlanSearchRequest {
  readonly session: ReferenceSession;
  readonly draftSessionId: string;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function fetchDraftPlans({
  session,
  draftSessionId,
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: DraftPlanSearchRequest): Promise<DraftPlanSearch> {
  const url = new URL(
    `/v1/organizations/${encodeURIComponent(session.organizationId)}/draft-sessions/${encodeURIComponent(draftSessionId)}/plans`,
    `${baseUrl}/`,
  );
  const response = await fetchImplementation(url, {
    headers: { accept: "application/json", authorization: `Bearer ${session.accessToken}` },
    credentials: "omit",
  });
  if (!response.ok) {
    const payload = await response.json() as { readonly code?: string; readonly message?: string; readonly details?: unknown };
    throw new DraftPlanApiError(response.status, payload.code ?? "DRAFT_PLAN_REQUEST_FAILED", payload.message, payload.details);
  }
  const result = draftPlanSearchSchema.parse(await response.json());
  if (result.draftSessionId !== draftSessionId) throw new Error("Draft plan identity does not match the request");
  return result;
}

export class DraftPlanApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = "Draft plan search failed",
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "DraftPlanApiError";
  }
}

export async function fetchContextualGameplan({
  session,
  draftSessionId,
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: DraftPlanSearchRequest): Promise<ContextualGameplan> {
  const url = new URL(
    `/v1/organizations/${encodeURIComponent(session.organizationId)}/draft-sessions/${encodeURIComponent(draftSessionId)}/gameplan`,
    `${baseUrl}/`,
  );
  const response = await fetchImplementation(url, {
    headers: { accept: "application/json", authorization: `Bearer ${session.accessToken}` },
    credentials: "omit",
  });
  if (!response.ok) {
    const payload = await response.json() as { readonly code?: string; readonly message?: string; readonly details?: unknown };
    throw new GameplanApiError(response.status, payload.code ?? "GAMEPLAN_REQUEST_FAILED", payload.message, payload.details);
  }
  const result = contextualGameplanSchema.parse(await response.json());
  if (result.draftSessionId !== draftSessionId) throw new Error("Gameplan identity does not match the request");
  return result;
}

export class GameplanApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = "Contextual gameplan request failed",
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "GameplanApiError";
  }
}

export class AnalyticsApiError extends Error {
  constructor(readonly status: number, resource: string) {
    super(`${resource} returned ${status}`);
    this.name = "AnalyticsApiError";
  }
}
