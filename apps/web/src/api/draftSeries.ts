import { z } from "zod";

import { API_BASE_URL } from "./client";

const teamSchema = z.object({ id: z.string().nullable(), name: z.string().min(2) });
const seriesSchema = z.object({
  id: z.string(),
  name: z.string().min(2),
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  seriesFormat: z.enum(["BO3", "BO5"]),
  ruleset: z.literal("full_fearless_global_v1"),
  teamA: teamSchema,
  teamB: teamSchema,
  status: z.enum(["active", "completed", "archived"]),
  revision: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
const seriesPageSchema = z.object({ items: z.array(seriesSchema) });
const capitalSchema = z.object({
  series: seriesSchema,
  beforeGame: z.number().int().min(1).max(5),
  rules: z.object({
    ruleset: z.literal("full_fearless_global_v1"),
    globalForBothTeams: z.literal(true),
    consumedFrom: z.literal("completed_previous_game_picks"),
    standardBansPerGame: z.literal(10),
  }),
  championUniverseSize: z.number().int().positive(),
  consumedChampionCount: z.number().int().nonnegative(),
  remainingChampionCount: z.number().int().nonnegative(),
  score: z.object({ teamA: z.number().int().nonnegative(), teamB: z.number().int().nonnegative() }),
  results: z.array(z.object({
    draftSessionId: z.string(),
    gameNumber: z.number().int().min(1).max(5),
    winnerTeam: z.enum(["team_a", "team_b"]),
    recordedAt: z.string().datetime(),
  })),
  consumedChampions: z.array(z.object({
    championId: z.number().int().positive(),
    firstGame: z.number().int().min(1).max(5),
    pickedBySide: z.enum(["blue", "red"]),
  })),
  games: z.array(z.object({
    sessionId: z.string(),
    gameNumber: z.number().int().min(1).max(5),
    status: z.enum(["setup", "in_progress", "completed", "archived"]),
    pickCount: z.number().int().nonnegative(),
  })),
});
const strategyGamePlanSchema = z.object({
  rank: z.number().int().positive(),
  actions: z.array(z.object({
    sequence: z.number().int().min(1).max(20),
    side: z.enum(["blue", "red"]),
    type: z.enum(["pick", "ban"]),
    championId: z.number().int().positive(),
    role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).nullable(),
    probability: z.number().min(0).max(1),
    observations: z.number().int().nonnegative(),
  })),
  winProbability: z.number().min(0).max(1),
  worstCaseWinProbability: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  scenarioMass: z.number().min(0).max(1),
  evaluatedScenarios: z.number().int().positive(),
  championCapital: z.array(z.number().int().positive()).length(10),
  factors: z.array(z.object({ feature: z.string(), contribution: z.number() })),
});
const strategySchema = z.object({
  seriesId: z.string(),
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  format: z.enum(["BO3", "BO5"]),
  ruleset: z.literal("full_fearless_global_v1"),
  score: z.object({ teamA: z.number().int().nonnegative(), teamB: z.number().int().nonnegative() }),
  futureGames: z.array(z.object({
    gameNumber: z.number().int().min(1).max(5),
    teamASide: z.enum(["blue", "red"]),
    firstPickSide: z.enum(["blue", "red"]),
  })),
  optimization: z.object({
    algorithmVersion: z.literal("full-fearless-series-dp-v1"),
    targetWins: z.number().int().min(2).max(3),
    nextGameNumber: z.number().int().min(1).max(5),
    evaluatedStates: z.number().int().nonnegative(),
    plans: z.array(z.object({
      rank: z.number().int().positive(),
      gameNumber: z.number().int().min(1).max(5),
      planId: z.string(),
      gameWinProbability: z.number().min(0).max(1),
      seriesWinProbability: z.number().min(0).max(1),
      championCapital: z.array(z.number().int().positive()).length(10),
      continuationAfterWin: z.string().nullable(),
      continuationAfterLoss: z.string().nullable(),
      gamePlan: strategyGamePlanSchema,
    })),
  }),
  provenance: z.object({
    outcomeArtifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
    outcomeAlgorithmVersion: z.string(),
    actionSourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    actionAlgorithmVersion: z.string(),
    championRoleSourceContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    championRoleAlgorithmVersion: z.string(),
  }),
});

export type DraftSeries = z.infer<typeof seriesSchema>;
export type FearlessCapital = z.infer<typeof capitalSchema>;
export type FearlessSeriesStrategy = z.infer<typeof strategySchema>;
export type FearlessFutureGame = FearlessSeriesStrategy["futureGames"][number];

export interface CreateDraftSeriesInput {
  readonly name: string;
  readonly patch: string;
  readonly seriesFormat: "BO3" | "BO5";
  readonly ruleset: "full_fearless_global_v1";
  readonly teamAId?: string | null;
  readonly teamAName: string;
  readonly teamBId?: string | null;
  readonly teamBName: string;
}

interface SeriesRequestOptions {
  readonly accessToken: string;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function listDraftSeries(organizationId: string, options: SeriesRequestOptions): Promise<readonly DraftSeries[]> {
  const payload = await seriesRequest(`/v1/organizations/${organizationId}/draft-series?limit=100`, options);
  return seriesPageSchema.parse(payload).items;
}

export async function createDraftSeries(
  organizationId: string,
  input: CreateDraftSeriesInput,
  options: SeriesRequestOptions,
): Promise<DraftSeries> {
  const payload = await seriesRequest(`/v1/organizations/${organizationId}/draft-series`, options, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return seriesSchema.parse(payload);
}

export async function fetchFearlessCapital(
  organizationId: string,
  seriesId: string,
  beforeGame: number,
  options: SeriesRequestOptions,
): Promise<FearlessCapital> {
  const url = `/v1/organizations/${organizationId}/draft-series/${seriesId}/capital?beforeGame=${beforeGame}`;
  return capitalSchema.parse(await seriesRequest(url, options));
}

export async function recordFearlessGameResult(
  organizationId: string,
  seriesId: string,
  input: { readonly draftSessionId: string; readonly gameNumber: number; readonly winnerTeam: "team_a" | "team_b" },
  options: SeriesRequestOptions,
): Promise<void> {
  await seriesRequest(`/v1/organizations/${organizationId}/draft-series/${seriesId}/results`, options, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function fetchFearlessSeriesStrategy(
  organizationId: string,
  seriesId: string,
  futureGames: readonly FearlessFutureGame[],
  options: SeriesRequestOptions,
): Promise<FearlessSeriesStrategy> {
  const payload = await seriesRequest(
    `/v1/organizations/${organizationId}/draft-series/${seriesId}/strategy`,
    options,
    { method: "POST", body: JSON.stringify({ futureGames }) },
  );
  return strategySchema.parse(payload);
}

async function seriesRequest(path: string, options: SeriesRequestOptions, init: RequestInit = {}): Promise<unknown> {
  const response = await (options.fetchImplementation ?? fetch)(`${options.baseUrl ?? API_BASE_URL}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${options.accessToken}`,
      "content-type": "application/json",
      ...init.headers,
    },
    credentials: "omit",
  });
  if (!response.ok) {
    const payload = await response.json() as { readonly code?: string; readonly message?: string; readonly details?: unknown };
    throw new DraftSeriesApiError(response.status, payload.code ?? "DRAFT_SERIES_REQUEST_FAILED", payload.message, payload.details);
  }
  return response.json() as Promise<unknown>;
}


export class DraftSeriesApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = "Draft series request failed",
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "DraftSeriesApiError";
  }
}
