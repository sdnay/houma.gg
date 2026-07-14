import { z } from "zod";

import { databaseIdSchema, organizationParamsSchema } from "../organizations/schemas";

export const championBaselineQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const aramMetaQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  queueId: z.coerce.number().pipe(z.union([z.literal(450), z.literal(2400)])),
  championId: z.coerce.number().int().positive(),
  minGames: z.coerce.number().int().min(3).max(100_000).default(30),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export const playerAnalyticsParamsSchema = organizationParamsSchema.extend({
  playerId: databaseIdSchema,
}).strict();

export const teamAnalyticsParamsSchema = organizationParamsSchema.extend({
  teamId: databaseIdSchema,
}).strict();

export const privateBaselineQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export const teamStyleQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
}).strict();

export const nextDraftActionQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  firstPickSide: z.enum(["blue", "red"]).default("blue"),
  sequence: z.coerce.number().int().min(1).max(20),
  limit: z.coerce.number().int().min(1).max(200).default(10),
}).strict();

export const championInteractionQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
  kind: z.enum(["synergy", "counter"]),
  championId: z.coerce.number().int().positive(),
  role: z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export const draftOutcomeStatusQuerySchema = z.object({
  patch: z.string().regex(/^[0-9]+\.[0-9]+$/),
}).strict();

export const draftPlanSearchQuerySchema = z.object({
  beamWidth: z.coerce.number().int().min(8).max(2_000).default(256),
  candidateLimit: z.coerce.number().int().min(2).max(30).default(8),
  topK: z.coerce.number().int().min(1).max(10).default(3),
}).strict();

export const gameplanQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(5).default(3),
}).strict();

export const advancedExperimentQuerySchema = z.object({
  family: z.enum([
    "sequence_transformer",
    "hierarchical_bayesian",
    "champion_gnn",
    "mcts_value_policy",
    "fearless_series",
    "causal_adaptation",
  ]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export const fearlessSeriesStrategyBodySchema = z.object({
  futureGames: z.array(z.object({
    gameNumber: z.number().int().min(1).max(5),
    teamASide: z.enum(["blue", "red"]),
    firstPickSide: z.enum(["blue", "red"]),
  }).strict()).min(1).max(5),
  beamWidth: z.number().int().min(32).max(2_000).default(256),
  candidateLimit: z.number().int().min(2).max(20).default(8),
  plansPerGame: z.number().int().min(3).max(20).default(12),
  topK: z.number().int().min(1).max(10).default(3),
}).strict();

export type FearlessSeriesStrategyInput = z.infer<typeof fearlessSeriesStrategyBodySchema>;
export type AramMetaQuery = z.infer<typeof aramMetaQuerySchema>;
