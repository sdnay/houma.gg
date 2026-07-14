import { z } from "zod";

import { databaseIdSchema, organizationParamsSchema } from "../organizations/schemas";

const patchSchema = z.string().regex(/^[0-9]+\.[0-9]+$/);
const roleSchema = z.enum(["TOP", "JGL", "MID", "BOT", "SUP"]);

export const agentReportBodySchema = z.discriminatedUnion("agent", [
  z.object({ agent: z.literal("meta"), patch: patchSchema, role: roleSchema.optional() }).strict(),
  z.object({ agent: z.literal("scout"), patch: patchSchema, teamId: databaseIdSchema }).strict(),
  z.object({ agent: z.literal("draft"), draftSessionId: databaseIdSchema }).strict(),
  z.object({ agent: z.literal("build"), draftSessionId: databaseIdSchema }).strict(),
]);

export const agentRunParamsSchema = organizationParamsSchema.extend({
  agentRunId: databaseIdSchema,
}).strict();

export const agentRunListQuerySchema = z.object({
  agent: z.enum(["meta", "scout", "draft", "build"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export type AgentReportInput = z.infer<typeof agentReportBodySchema>;
export type AgentType = AgentReportInput["agent"];
