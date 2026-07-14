import { z } from "zod";

import { API_BASE_URL } from "./client";

const roleSchema = z.enum(["owner", "admin", "coach", "analyst", "player", "viewer"]);
const mutableRoleSchema = z.enum(["admin", "coach", "analyst", "player", "viewer"]);
const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable().optional() });

export const playerSchema = z.object({
  id: z.string(),
  team: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
  handle: z.string(),
  primaryRole: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).nullable(),
  countryCode: z.string().nullable(),
  createdAt: z.string(),
});
export const accountSchema = z.object({
  id: z.string(), playerId: z.string(), platformRegion: z.string(), gameName: z.string(), tagLine: z.string(),
  accountType: z.enum(["official", "soloq", "bootcamp", "secondary"]),
  status: z.enum(["verified", "likely", "possible", "rejected"]),
  confidence: z.number(), sourceType: z.enum(["riot_api", "organization", "player_confirmed", "import", "public_documentation"]),
  sourceReference: z.string().nullable(), evidenceNote: z.string().nullable(),
  resolutionStatus: z.enum(["queued", "processing", "completed", "failed"]).nullable(),
  resolutionErrorCode: z.string().nullable(),
  discoveryStatus: z.enum(["queued", "processing", "failed"]).nullable(),
  discoveryErrorCode: z.string().nullable(), discoveryLastScannedAt: z.string().nullable(),
  discoveryLastDiscoveredCount: z.number().int().nonnegative().nullable(),
  discoveryLastQueuedCount: z.number().int().nonnegative().nullable(), createdAt: z.string(),
});
export const accountCoverageSchema = z.object({
  summary: z.object({
    rosterPlayers: z.number().int().nonnegative(), playersWithAccounts: z.number().int().nonnegative(),
    riotReadyPlayers: z.number().int().nonnegative(), scannedPlayers: z.number().int().nonnegative(),
    accountCoverage: z.number().min(0).max(1), soloqCoverage: z.number().min(0).max(1),
    discoveredMatches: z.number().int().nonnegative(), ingestedMatches: z.number().int().nonnegative(),
  }),
  publicRegistry: z.object({
    state: z.enum(["awaiting_source", "syncing", "ready", "degraded"]),
    lastCompletedAt: z.string().nullable(), accountCount: z.number().int().nonnegative(),
    projectedAccountCount: z.number().int().nonnegative(), conflictCount: z.number().int().nonnegative(),
    unresolvedPlayerCount: z.number().int().nonnegative(), errorCode: z.string().nullable(),
  }),
  players: z.array(z.object({
    playerId: z.string(), handle: z.string(), primaryRole: z.string().nullable(), teamName: z.string().nullable(),
    accountCount: z.number().int().nonnegative(), verifiedAccountCount: z.number().int().nonnegative(),
    riotReadyAccountCount: z.number().int().nonnegative(), scannedAccountCount: z.number().int().nonnegative(),
    discoveredMatchCount: z.number().int().nonnegative(), ingestedMatchCount: z.number().int().nonnegative(),
    lastScannedAt: z.string().nullable(),
  })),
});
export const membershipSchema = z.object({
  id: z.string(), userSubject: z.string(), role: roleSchema, createdAt: z.string(), updatedAt: z.string(),
});
export const invitationSchema = z.object({
  id: z.string(), email: z.string(), role: mutableRoleSchema,
  status: z.enum(["pending", "accepted", "revoked", "expired"]), expiresAt: z.string(), invitedBySubject: z.string(),
  acceptedBySubject: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(), acceptedAt: z.string().nullable(), revokedAt: z.string().nullable(),
});
export const auditEventSchema = z.object({
  id: z.string(), actorSubject: z.string().nullable(), action: z.string(), entityType: z.string(), entityId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()), occurredAt: z.string(),
});

export type AdminPlayer = z.infer<typeof playerSchema>;
export type PlayerAccount = z.infer<typeof accountSchema>;
export type AccountCoverage = z.infer<typeof accountCoverageSchema>;
export type OrganizationMembership = z.infer<typeof membershipSchema>;
export type OrganizationInvitation = z.infer<typeof invitationSchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type MutableRole = z.infer<typeof mutableRoleSchema>;

interface RequestOptions { readonly organizationId: string; readonly accessToken: string; readonly baseUrl?: string; readonly fetchImplementation?: typeof fetch }

async function request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions, init?: RequestInit): Promise<T> {
  const response = await (options.fetchImplementation ?? fetch)(`${options.baseUrl ?? API_BASE_URL}${path}`, {
    ...init,
    credentials: "omit",
    headers: { accept: "application/json", authorization: `Bearer ${options.accessToken}`, "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(payload?.message ?? `Administration request returned ${response.status}`);
  }
  return schema.parse(await response.json());
}

const root = (organizationId: string) => `/v1/organizations/${encodeURIComponent(organizationId)}`;

export const listPlayers = (options: RequestOptions) => request(`${root(options.organizationId)}/players?limit=100`, page(playerSchema), options);
export const createPlayer = (options: RequestOptions, input: { handle: string; teamId?: string | null; primaryRole?: string | null; countryCode?: string | null }) => request(`${root(options.organizationId)}/players`, playerSchema, options, { method: "POST", body: JSON.stringify(input) });
export const createTeam = (options: RequestOptions, input: { name: string; slug: string; region?: string | null }) => request(`${root(options.organizationId)}/teams`, z.object({ id: z.string(), name: z.string(), slug: z.string(), region: z.string().nullable(), createdAt: z.string() }), options, { method: "POST", body: JSON.stringify(input) });
export const listAccounts = (options: RequestOptions, playerId: string) => request(`${root(options.organizationId)}/players/${encodeURIComponent(playerId)}/accounts?limit=100`, page(accountSchema), options);
export const listAccountCoverage = (options: RequestOptions) => request(`${root(options.organizationId)}/account-coverage`, accountCoverageSchema, options);
export const createAccount = (options: RequestOptions, playerId: string, input: { platformRegion: string; gameName: string; tagLine: string; accountType: string; status: string; confidence: number; sourceType: string; sourceReference?: string | null; evidenceNote?: string | null }) => request(`${root(options.organizationId)}/players/${encodeURIComponent(playerId)}/accounts`, accountSchema, options, { method: "POST", body: JSON.stringify(input) });
export const listMemberships = (options: RequestOptions) => request(`${root(options.organizationId)}/memberships`, page(membershipSchema), options);
export const updateMembership = (options: RequestOptions, id: string, role: MutableRole) => request(`${root(options.organizationId)}/memberships/${encodeURIComponent(id)}`, membershipSchema, options, { method: "PATCH", body: JSON.stringify({ role }) });
export const removeMembership = (options: RequestOptions, id: string) => request(`${root(options.organizationId)}/memberships/${encodeURIComponent(id)}`, z.object({ removed: z.literal(true) }), options, { method: "DELETE" });
export const listInvitations = (options: RequestOptions) => request(`${root(options.organizationId)}/invitations`, page(invitationSchema), options);
export const createInvitation = (options: RequestOptions, input: { email: string; role: MutableRole; expiresInHours: number }) => request(`${root(options.organizationId)}/invitations`, z.object({ invitation: invitationSchema, token: z.string() }), options, { method: "POST", body: JSON.stringify(input) });
export const revokeInvitation = (options: RequestOptions, id: string) => request(`${root(options.organizationId)}/invitations/${encodeURIComponent(id)}`, invitationSchema, options, { method: "DELETE" });
export const listAuditEvents = (options: RequestOptions) => request(`${root(options.organizationId)}/audit-events?limit=100`, page(auditEventSchema), options);
