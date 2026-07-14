import { z } from "zod";

import { databaseIdSchema, organizationParamsSchema } from "../organizations/schemas";

export const seriesParamsSchema = organizationParamsSchema.extend({
  seriesId: databaseIdSchema,
}).strict();

export const listSeriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const createSeriesBodySchema = z.object({
  name: z.string().trim().min(2).max(160),
  patch: z.string().trim().regex(/^[0-9]+\.[0-9]+$/),
  seriesFormat: z.enum(["BO3", "BO5"]),
  ruleset: z.literal("full_fearless_global_v1").default("full_fearless_global_v1"),
  teamAId: databaseIdSchema.nullable().optional(),
  teamAName: z.string().trim().min(2).max(120),
  teamBId: databaseIdSchema.nullable().optional(),
  teamBName: z.string().trim().min(2).max(120),
}).strict().superRefine((value, context) => {
  if (value.teamAId && value.teamAId === value.teamBId) {
    context.addIssue({ code: "custom", path: ["teamBId"], message: "Teams must be different" });
  }
  if (value.teamAName.localeCompare(value.teamBName, "en", { sensitivity: "base" }) === 0) {
    context.addIssue({ code: "custom", path: ["teamBName"], message: "Team names must be different" });
  }
});

export const capitalQuerySchema = z.object({
  beforeGame: z.coerce.number().int().min(1).max(5),
}).strict();

export const recordSeriesResultBodySchema = z.object({
  draftSessionId: databaseIdSchema,
  gameNumber: z.number().int().min(1).max(5),
  winnerTeam: z.enum(["team_a", "team_b"]),
}).strict();

export type CreateSeriesInput = z.infer<typeof createSeriesBodySchema>;
export type RecordSeriesResultInput = z.infer<typeof recordSeriesResultBodySchema>;
