import { z } from "zod";

import { API_BASE_URL } from "./client";
import type { ReferenceSession } from "./reference";

const catalogRegionSchema = z.enum(["EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"]);
const opponentSchema = z.object({
  position: z.number().int().min(1).max(2),
  teamId: z.string().nullable(),
  name: z.string(),
  acronym: z.string().nullable(),
  imageUrl: z.string().url().nullable(),
  score: z.number().int().nonnegative().nullable(),
  winner: z.boolean(),
});
const proMatchSchema = z.object({
  id: z.string(),
  provider: z.enum(["grid", "pandascore"]),
  name: z.string(),
  status: z.enum(["not_started", "running", "finished", "canceled", "postponed"]),
  scheduledAt: z.string().datetime().nullable(),
  beginAt: z.string().datetime().nullable(),
  endAt: z.string().datetime().nullable(),
  matchType: z.string().nullable(),
  numberOfGames: z.number().int().min(1).max(9),
  league: z.object({ name: z.string(), slug: z.string().nullable(), imageUrl: z.string().url().nullable() }).nullable(),
  seriesName: z.string().nullable(),
  tournamentName: z.string().nullable(),
  catalogRegion: catalogRegionSchema,
  liveSupported: z.boolean(),
  draftFeedCapability: z.enum(["none", "champion_state", "ordered_actions"]),
  opponents: z.array(opponentSchema),
  lastSeenAt: z.string().datetime(),
});
const proMatchPageSchema = z.object({
  items: z.array(proMatchSchema),
  linkedClub: z.object({
    id: z.string(),
    name: z.string(),
    acronym: z.string().nullable(),
    imageUrl: z.string().url().nullable(),
    catalogRegion: catalogRegionSchema,
  }).nullable(),
  providerStatus: z.enum(["ready", "syncing", "awaiting_provider", "degraded"]),
  lastSynchronizedAt: z.string().datetime().nullable(),
  openData: z.object({
    source: z.literal("Oracle's Elixir"),
    access: z.literal("public_no_account"),
    status: z.enum(["ready", "syncing", "awaiting_import", "degraded"]),
    gameCount: z.number().int().nonnegative(),
    orderedActionCount: z.number().int().nonnegative(),
    teamCount: z.number().int().nonnegative(),
    latestGameAt: z.string().datetime().nullable(),
    lastSynchronizedAt: z.string().datetime().nullable(),
  }),
  serverTime: z.string().datetime(),
});

export type ProMatch = z.infer<typeof proMatchSchema>;
export type ProMatchPage = z.infer<typeof proMatchPageSchema>;
export type ProMatchView = "club" | "live" | "global";
export type ProMatchRegion = z.infer<typeof catalogRegionSchema>;

export async function listProMatches(
  session: ReferenceSession,
  filters: { readonly view: ProMatchView; readonly region?: ProMatchRegion },
  fetchImplementation: typeof fetch = fetch,
): Promise<ProMatchPage> {
  const search = new URLSearchParams({ view: filters.view, limit: "100" });
  if (filters.region) search.set("region", filters.region);
  const response = await fetchImplementation(
    `${API_BASE_URL}/v1/organizations/${encodeURIComponent(session.organizationId)}/pro-matches?${search.toString()}`,
    {
      headers: { accept: "application/json", authorization: `Bearer ${session.accessToken}` },
      credentials: "omit",
    },
  );
  if (!response.ok) throw new Error(`Professional match catalog returned ${response.status}`);
  return proMatchPageSchema.parse(await response.json());
}
