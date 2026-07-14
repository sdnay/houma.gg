import { z } from "zod";

import { databaseIdSchema, organizationParamsSchema, paginationQuerySchema } from "../organizations/schemas";

export { paginationQuerySchema };

export const draftSessionParamsSchema = organizationParamsSchema.extend({
  draftSessionId: databaseIdSchema,
}).strict();

export const createDraftSessionBodySchema = z.object({
  name: z.string().trim().min(2).max(160),
  mode: z.enum(["live", "scenario", "fearless"]),
  patch: z.string().trim().regex(/^[0-9]+\.[0-9]+$/),
  seriesFormat: z.enum(["BO1", "BO3", "BO5"]),
  gameNumber: z.number().int().min(1).max(5),
  seriesId: databaseIdSchema.nullable().optional(),
  blueTeamId: databaseIdSchema.nullable().optional(),
  blueEsportsTeamId: databaseIdSchema.nullable().optional(),
  blueTeamName: z.string().trim().min(2).max(120),
  redTeamId: databaseIdSchema.nullable().optional(),
  redEsportsTeamId: databaseIdSchema.nullable().optional(),
  redTeamName: z.string().trim().min(2).max(120),
  activeSide: z.enum(["blue", "red"]),
  firstPickSide: z.enum(["blue", "red"]).default("blue"),
}).strict().superRefine((value, context) => {
  const maxGame = value.seriesFormat === "BO1" ? 1 : value.seriesFormat === "BO3" ? 3 : 5;
  if (value.gameNumber > maxGame) {
    context.addIssue({ code: "custom", path: ["gameNumber"], message: "Game number exceeds the series format" });
  }
  if (value.blueTeamId && value.blueTeamId === value.redTeamId) {
    context.addIssue({ code: "custom", path: ["redTeamId"], message: "Teams must be different" });
  }
  if (value.blueEsportsTeamId && value.blueEsportsTeamId === value.redEsportsTeamId) {
    context.addIssue({ code: "custom", path: ["redEsportsTeamId"], message: "Esports teams must be different" });
  }
  if (value.mode === "fearless" && !value.seriesId) {
    context.addIssue({ code: "custom", path: ["seriesId"], message: "Fearless drafts require a series" });
  }
  if (value.mode !== "fearless" && value.seriesId) {
    context.addIssue({ code: "custom", path: ["seriesId"], message: "Only Fearless drafts can belong to a Fearless series" });
  }
});

export const recordDraftActionBodySchema = z.object({
  expectedRevision: z.number().int().positive(),
  side: z.enum(["blue", "red"]),
  type: z.enum(["pick", "ban"]),
  championId: z.number().int().positive(),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).nullable().optional(),
}).strict();

export const revertDraftActionBodySchema = z.object({
  expectedRevision: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500),
}).strict();

export const updateDraftStatusBodySchema = z.object({
  expectedRevision: z.number().int().positive(),
  status: z.enum(["in_progress", "completed", "archived"]),
}).strict();

export type CreateDraftSessionInput = z.infer<typeof createDraftSessionBodySchema>;
export type RecordDraftActionInput = z.infer<typeof recordDraftActionBodySchema>;
export type RevertDraftActionInput = z.infer<typeof revertDraftActionBodySchema>;
export type UpdateDraftStatusInput = z.infer<typeof updateDraftStatusBodySchema>;
