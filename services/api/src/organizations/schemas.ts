import { z } from "zod";

export const databaseIdSchema = z.string().regex(/^[1-9][0-9]*$/, "Expected a positive database id");

export const organizationParamsSchema = z.object({
  organizationId: databaseIdSchema,
}).strict();

export const playerParamsSchema = organizationParamsSchema.extend({
  playerId: databaseIdSchema,
}).strict();

export const esportsTeamParamsSchema = organizationParamsSchema.extend({
  esportsTeamId: databaseIdSchema,
}).strict();

export const esportsScoutingQuerySchema = z.object({
  patch: z.string().trim().regex(/^[0-9]{1,2}\.[0-9]{1,2}$/).optional(),
}).strict();

export const membershipParamsSchema = organizationParamsSchema.extend({
  membershipId: databaseIdSchema,
}).strict();

export const invitationParamsSchema = organizationParamsSchema.extend({
  invitationId: databaseIdSchema,
}).strict();

export const paginationQuerySchema = z.object({
  cursor: databaseIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const descendingPaginationQuerySchema = z.object({
  cursor: databaseIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const esportsTeamSearchQuerySchema = z.object({
  query: z.string().trim().min(2).max(120).optional(),
  region: z.enum(["EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(60),
}).strict();

export const linkClubBodySchema = z.object({
  esportsTeamId: databaseIdSchema,
  autoSync: z.boolean().default(true),
}).strict();

export const createTeamBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  region: z.string().trim().regex(/^[A-Z0-9]{2,8}$/).nullable().optional(),
}).strict();

export const createPlayerBodySchema = z.object({
  teamId: databaseIdSchema.nullable().optional(),
  handle: z.string().trim().min(1).max(80),
  legalName: z.string().trim().min(2).max(160).nullable().optional(),
  primaryRole: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).nullable().optional(),
  countryCode: z.string().trim().regex(/^[A-Z]{2}$/).nullable().optional(),
}).strict();

export const createPlayerAccountBodySchema = z.object({
  platformRegion: z.string().trim().regex(/^[A-Z0-9]{2,8}$/),
  gameName: z.string().trim().min(1).max(80),
  tagLine: z.string().trim().min(1).max(16),
  puuid: z.string().trim().min(32).max(128).nullable().optional(),
  accountType: z.enum(["official", "soloq", "bootcamp", "secondary"]),
  status: z.enum(["verified", "likely", "possible", "rejected"]),
  confidence: z.number().min(0).max(1),
  sourceType: z.enum(["riot_api", "organization", "player_confirmed", "import", "public_documentation"]),
  sourceReference: z.string().trim().max(500).nullable().optional(),
  evidenceNote: z.string().trim().max(2000).nullable().optional(),
}).strict().superRefine((value, context) => {
  if (["import", "public_documentation"].includes(value.sourceType) && !value.sourceReference) {
    context.addIssue({
      code: "custom",
      path: ["sourceReference"],
      message: "A documented source reference is required for imported or public accounts",
    });
  }
});

export const createInvitationBodySchema = z.object({
  email: z.email().trim().max(320),
  role: z.enum(["admin", "coach", "analyst", "player", "viewer"]),
  expiresInHours: z.number().int().min(1).max(168).default(72),
}).strict();

export const acceptInvitationBodySchema = z.object({
  token: z.string().min(32).max(128),
}).strict();

export const updateMembershipBodySchema = z.object({
  role: z.enum(["admin", "coach", "analyst", "player", "viewer"]),
}).strict();

export type CreateTeamInput = z.infer<typeof createTeamBodySchema>;
export type CreatePlayerInput = z.infer<typeof createPlayerBodySchema>;
export type CreatePlayerAccountInput = z.infer<typeof createPlayerAccountBodySchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationBodySchema>;
export type UpdateMembershipInput = z.infer<typeof updateMembershipBodySchema>;
export type LinkClubInput = z.infer<typeof linkClubBodySchema>;
