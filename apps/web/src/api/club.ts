import { z } from "zod";

import { API_BASE_URL } from "./client";
import type { ReferenceSession } from "./reference";

const catalogRegionSchema = z.enum(["EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"]);

const esportsTeamSchema = z.object({
  id: z.string(),
  provider: z.enum(["grid", "pandascore"]),
  name: z.string(),
  slug: z.string(),
  acronym: z.string().nullable(),
  region: z.string().nullable(),
  catalogRegion: catalogRegionSchema,
  imageUrl: z.string().url().nullable(),
  lastSeenAt: z.string().datetime(),
});
export const rosterPlayerSchema = z.object({
  id: z.string(),
  playerId: z.string().nullable(),
  handle: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP", "SUB", "COACH"]).nullable(),
  nationality: z.string().nullable(),
  imageUrl: z.string().url().nullable(),
  accountCount: z.number().int().nonnegative(),
  verifiedAccountCount: z.number().int().nonnegative(),
  riotReadyAccountCount: z.number().int().nonnegative(),
});
const clubCoverageSchema = z.object({
  rosterPlayers: z.number().int().nonnegative(),
  playersWithAccounts: z.number().int().nonnegative(),
  knownAccounts: z.number().int().nonnegative(),
  verifiedAccounts: z.number().int().nonnegative(),
  riotReadyAccounts: z.number().int().nonnegative(),
  upcomingFixtures: z.number().int().nonnegative(),
  accessibleMatches: z.number().int().nonnegative(),
});
const clubProfileSchema = z.object({
  status: z.enum(["unlinked", "linked"]),
  team: esportsTeamSchema.nullable(),
  roster: z.array(rosterPlayerSchema),
  coverage: clubCoverageSchema,
  autoSync: z.boolean(),
  lastProjectedAt: z.string().datetime().nullable(),
});
const esportsTeamSearchSchema = z.object({
  items: z.array(esportsTeamSchema),
  regions: z.array(z.object({ id: catalogRegionSchema, count: z.number().int().nonnegative() })),
  total: z.number().int().nonnegative(),
  catalogStatus: z.enum(["ready", "syncing", "awaiting_provider", "degraded"]),
  discoveryStatus: z.enum(["ready", "queued", "processing", "failed"]),
});
const scoutingHistorySchema = z.object({
  games: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  winRate: z.number().min(0).max(1).nullable(),
  blueGames: z.number().int().nonnegative(),
  redGames: z.number().int().nonnegative(),
  lastPlayedAt: z.string().datetime().nullable(),
  topPicks: z.array(z.object({ championName: z.string(), games: z.number().int().positive() })),
  topBans: z.array(z.object({ championName: z.string(), games: z.number().int().positive() })),
});
const esportsScoutingContextSchema = z.object({
  team: esportsTeamSchema,
  roster: z.array(rosterPlayerSchema),
  patch: z.string().nullable(),
  history: scoutingHistorySchema,
  coverage: z.object({
    rosterAvailable: z.boolean(),
    professionalGames: z.number().int().nonnegative(),
    identityMatch: z.literal("normalized_team_name"),
  }),
  scouting: z.object({
    watched: z.boolean(),
    reason: z.enum(["draft_opponent", "manual_scouting"]).nullable(),
    firstWatchedAt: z.string().datetime().nullable(),
    lastUsedAt: z.string().datetime().nullable(),
    lastProjectedAt: z.string().datetime().nullable(),
  }),
});

export type CatalogRegion = z.infer<typeof catalogRegionSchema>;
export type EsportsTeam = z.infer<typeof esportsTeamSchema>;
export type ClubProfile = z.infer<typeof clubProfileSchema>;
export type ClubCatalog = z.infer<typeof esportsTeamSearchSchema>;
export type ClubDiscoveryStatus = z.infer<typeof esportsTeamSearchSchema>["discoveryStatus"];
export type EsportsScoutingContext = z.infer<typeof esportsScoutingContextSchema>;

export function fetchClubProfile(session: ReferenceSession) {
  return clubRequest<ClubProfile>(session, "/club-profile", undefined, clubProfileSchema);
}

export function listEsportsTeams(
  session: ReferenceSession,
  filters: { readonly query?: string; readonly region?: CatalogRegion } = {},
) {
  const search = new URLSearchParams({ limit: "100" });
  if (filters.query) search.set("query", filters.query);
  if (filters.region) search.set("region", filters.region);
  return clubRequest(session, `/esports-teams?${search.toString()}`, undefined, esportsTeamSearchSchema);
}

export function searchEsportsTeams(session: ReferenceSession, query: string) {
  return listEsportsTeams(session, { query });
}

export function fetchEsportsTeamScoutingContext(
  session: ReferenceSession,
  esportsTeamId: string,
  patch?: string,
) {
  const search = new URLSearchParams();
  if (patch) search.set("patch", patch);
  const suffix = search.size > 0 ? `?${search.toString()}` : "";
  return clubRequest<EsportsScoutingContext>(
    session,
    `/esports-teams/${encodeURIComponent(esportsTeamId)}/scouting-context${suffix}`,
    undefined,
    esportsScoutingContextSchema,
  );
}

export function linkClubProfile(session: ReferenceSession, esportsTeamId: string) {
  return clubRequest<ClubProfile>(session, "/club-profile", {
    method: "PUT",
    body: JSON.stringify({ esportsTeamId, autoSync: true }),
  }, clubProfileSchema);
}

async function clubRequest<T>(
  session: ReferenceSession,
  path: string,
  init: RequestInit | undefined,
  schema: z.ZodType<T>,
): Promise<T> {
  const response = await fetch(
    `${API_BASE_URL}/v1/organizations/${encodeURIComponent(session.organizationId)}${path}`,
    {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json",
        ...init?.headers,
      },
      credentials: "omit",
    },
  );
  if (!response.ok) throw new Error(`Club profile returned ${response.status}`);
  return schema.parse(await response.json());
}
