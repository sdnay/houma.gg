import { z } from "zod";

import { databaseIdSchema, organizationParamsSchema } from "../organizations/schemas";

const matchIdSchema = z.string().regex(/^[A-Z0-9]+_[0-9]+$/);
const dateTimeQuerySchema = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const booleanQuerySchema = z.enum(["true", "false"]).transform((value) => value === "true");

export const matchParamsSchema = organizationParamsSchema.extend({
  matchId: matchIdSchema,
}).strict();

export const matchListQuerySchema = z.object({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  queueId: z.coerce.number().int().min(0).max(100_000).optional(),
  platformId: z.string().trim().regex(/^[A-Z0-9]{2,8}$/).optional(),
  gameMode: z.string().trim().regex(/^[A-Z][A-Z0-9_]{0,39}$/).optional(),
  championId: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  playerId: databaseIdSchema.optional(),
  dateFrom: dateTimeQuerySchema.optional(),
  dateTo: dateTimeQuerySchema.optional(),
}).strict().superRefine((query, context) => {
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
    context.addIssue({
      code: "custom",
      path: ["dateFrom"],
      message: "dateFrom must be earlier than or equal to dateTo",
    });
  }
});

export const timelineEventListQuerySchema = z.object({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  eventType: z.string().trim().regex(/^[A-Z0-9_]{2,80}$/).optional(),
  participantId: z.coerce.number().int().min(1).max(20).optional(),
  itemOnly: booleanQuerySchema.default(false),
  timestampFrom: z.coerce.number().int().min(0).optional(),
  timestampTo: z.coerce.number().int().min(0).optional(),
}).strict().superRefine((query, context) => {
  if (
    query.timestampFrom !== undefined
    && query.timestampTo !== undefined
    && query.timestampFrom > query.timestampTo
  ) {
    context.addIssue({
      code: "custom",
      path: ["timestampFrom"],
      message: "timestampFrom must be earlier than or equal to timestampTo",
    });
  }
});

export type MatchListQuery = z.infer<typeof matchListQuerySchema>;
export type TimelineEventListQuery = z.infer<typeof timelineEventListQuerySchema>;
