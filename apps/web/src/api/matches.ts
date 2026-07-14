import { z } from "zod";

import { API_BASE_URL } from "./client";

const matchTeamSummarySchema = z.object({
  teamId: z.number().int(),
  win: z.boolean(),
});

const proPlayerAttributionSchema = z.object({
  playerId: z.string(),
  handle: z.string(),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).nullable(),
  teamName: z.string().nullable(),
});

const matchParticipantSummarySchema = z.object({
  participantId: z.number().int(),
  teamId: z.number().int(),
  championId: z.number().int().positive(),
  championName: z.string(),
  teamPosition: z.string(),
  player: proPlayerAttributionSchema.nullable(),
});

const matchBaseSchema = z.object({
  matchId: z.string(),
  regionalRoute: z.enum(["americas", "asia", "europe", "sea"]),
  dataVersion: z.string(),
  gameId: z.string(),
  platformId: z.string(),
  gameCreation: z.string().datetime(),
  gameStart: z.string().datetime().nullable(),
  gameEnd: z.string().datetime().nullable(),
  gameDurationSeconds: z.number().int().nonnegative(),
  gameMode: z.string(),
  gameType: z.string(),
  gameVersion: z.string(),
  mapId: z.number().int(),
  queueId: z.number().int(),
  provenance: z.object({
    matchSha256: z.string().regex(/^[a-f0-9]{64}$/),
    timelineSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
    firstIngestedAt: z.string().datetime(),
    lastIngestedAt: z.string().datetime(),
  }),
});

export const matchSummarySchema = matchBaseSchema.extend({
  teams: z.array(matchTeamSummarySchema),
  participants: z.array(matchParticipantSummarySchema),
});

export const matchDetailSchema = matchBaseSchema.extend({
  teams: z.array(z.object({
    teamId: z.number().int(),
    win: z.boolean(),
    bans: z.array(z.object({
      championId: z.number().int().positive().nullable(),
      pickTurn: z.number().int().nonnegative(),
      isSkipped: z.boolean(),
    })),
  })),
  participants: z.array(matchParticipantSummarySchema.extend({
    individualPosition: z.string(),
    win: z.boolean(),
    kills: z.number().int().nonnegative(),
    deaths: z.number().int().nonnegative(),
    assists: z.number().int().nonnegative(),
    items: z.array(z.number().int().nonnegative()).length(7),
  })),
  timeline: z.object({
    frameCount: z.number().int().nonnegative(),
    participantFrameCount: z.number().int().nonnegative(),
    eventCount: z.number().int().nonnegative(),
    firstTimestampMs: z.number().int().nonnegative().nullable(),
    lastTimestampMs: z.number().int().nonnegative().nullable(),
  }),
  normalizationQuality: z.object({
    status: z.enum(["passed", "warning", "failed"]),
    counts: z.record(z.string(), z.number()),
    checks: z.array(z.object({
      name: z.string(),
      status: z.enum(["passed", "warning", "failed"]),
      observed: z.record(z.string(), z.union([z.number(), z.boolean()])),
      expectation: z.string(),
      details: z.array(z.string()),
    })),
    evaluatedAt: z.string().datetime(),
  }).nullable(),
});

export const timelineEventSchema = z.object({
  frameIndex: z.number().int().nonnegative(),
  eventIndex: z.number().int().nonnegative(),
  timestampMs: z.number().int().nonnegative(),
  eventType: z.string(),
  participantId: z.number().int().nullable(),
  killerId: z.number().int().nullable(),
  victimId: z.number().int().nullable(),
  creatorId: z.number().int().nullable(),
  assistingParticipantIds: z.array(z.number().int()),
  itemId: z.number().int().nullable(),
  beforeItemId: z.number().int().nullable(),
  afterItemId: z.number().int().nullable(),
  skillSlot: z.number().int().nullable(),
  levelUpType: z.string().nullable(),
  killerTeamId: z.number().int().nullable(),
  monsterType: z.string().nullable(),
  monsterSubType: z.string().nullable(),
  buildingType: z.string().nullable(),
  towerType: z.string().nullable(),
  laneType: z.string().nullable(),
  wardType: z.string().nullable(),
  position: z.object({ x: z.number(), y: z.number() }).nullable(),
});

const matchPageSchema = z.object({ items: z.array(matchSummarySchema), nextCursor: z.string().nullable() });
const timelinePageSchema = z.object({ items: z.array(timelineEventSchema), nextCursor: z.string().nullable() });

export type MatchSummary = z.infer<typeof matchSummarySchema>;
export type MatchDetail = z.infer<typeof matchDetailSchema>;
export type TimelineEvent = z.infer<typeof timelineEventSchema>;

export interface MatchSession {
  readonly organizationId: string;
  readonly accessToken: string;
}

export interface MatchFilters {
  readonly playerId?: string;
  readonly queueId?: number;
  readonly platformId?: string;
  readonly gameMode?: string;
  readonly championId?: number;
  readonly dateFrom?: string;
  readonly dateTo?: string;
}

interface RequestOptions {
  readonly session: MatchSession;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export class MatchApiError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
    this.name = "MatchApiError";
  }
}

export async function listMatches(
  options: RequestOptions,
  filters: MatchFilters = {},
  cursor?: string,
) {
  const url = organizationUrl(options, "/matches");
  url.searchParams.set("limit", "50");
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  if (cursor) url.searchParams.set("cursor", cursor);
  return request(url, matchPageSchema, options);
}

export function getMatch(options: RequestOptions, matchId: string) {
  return request(
    organizationUrl(options, `/matches/${encodeURIComponent(matchId)}`),
    matchDetailSchema,
    options,
  );
}

export function listTimelineEvents(
  options: RequestOptions,
  matchId: string,
  filters: { readonly eventType?: string; readonly itemOnly?: boolean } = {},
  cursor?: string,
) {
  const url = organizationUrl(options, `/matches/${encodeURIComponent(matchId)}/timeline/events`);
  url.searchParams.set("limit", "100");
  if (filters.eventType) url.searchParams.set("eventType", filters.eventType);
  if (filters.itemOnly) url.searchParams.set("itemOnly", "true");
  if (cursor) url.searchParams.set("cursor", cursor);
  return request(url, timelinePageSchema, options);
}

async function request<T>(url: URL, schema: z.ZodType<T>, options: RequestOptions): Promise<T> {
  const response = await (options.fetchImplementation ?? fetch)(url, {
    headers: { accept: "application/json", authorization: `Bearer ${options.session.accessToken}` },
    credentials: "omit",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string; message?: string } | null;
    throw new MatchApiError(
      body?.code ?? "MATCH_API_REQUEST_FAILED",
      body?.message ?? `Match API returned ${response.status}`,
      response.status,
    );
  }
  return schema.parse(await response.json());
}

function organizationUrl(options: RequestOptions, suffix: string): URL {
  return new URL(
    `/v1/organizations/${encodeURIComponent(options.session.organizationId)}${suffix}`,
    `${options.baseUrl ?? API_BASE_URL}/`,
  );
}
