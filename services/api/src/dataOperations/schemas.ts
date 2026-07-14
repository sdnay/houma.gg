import { z } from "zod";

import { organizationParamsSchema } from "../organizations/schemas";

export const dataSourceParamsSchema = organizationParamsSchema.extend({
  dataSourceId: z.string().regex(/^[1-9][0-9]*$/),
}).strict();

export const ingestionRequestParamsSchema = organizationParamsSchema.extend({
  requestId: z.string().regex(/^[1-9][0-9]*$/),
}).strict();

export const createDataSourceBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  authorizationBasis: z.enum([
    "organization_owned",
    "public_documented",
    "contractual_permission",
  ]),
  authorizationReference: z.string().trim().min(3).max(500),
  purpose: z.string().trim().min(3).max(1000),
  retentionDays: z.number().int().min(30).max(3650).default(365),
}).strict();

export const updateDataSourceStatusBodySchema = z.object({
  status: z.enum(["active", "suspended", "revoked"]),
  reason: z.string().trim().min(3).max(1000).optional(),
}).strict().superRefine((input, context) => {
  if (input.status !== "active" && !input.reason) {
    context.addIssue({
      code: "custom",
      path: ["reason"],
      message: "A reason is required when suspending or revoking a source",
    });
  }
});

export const createIngestionRequestsBodySchema = z.object({
  dataSourceId: z.string().regex(/^[1-9][0-9]*$/),
  regionalRoute: z.enum(["americas", "asia", "europe", "sea"]),
  matchIds: z.array(z.string().trim().regex(/^[A-Z0-9]+_[0-9]+$/)).min(1).max(25),
  priority: z.number().int().min(0).max(100).default(50),
}).strict().transform((input) => ({
  ...input,
  matchIds: [...new Set(input.matchIds)],
}));

export const ingestionRequestListQuerySchema = z.object({
  status: z.enum(["queued", "processing", "completed", "unchanged", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export type CreateDataSourceInput = z.infer<typeof createDataSourceBodySchema>;
export type UpdateDataSourceStatusInput = z.infer<typeof updateDataSourceStatusBodySchema>;
export type CreateIngestionRequestsInput = z.infer<typeof createIngestionRequestsBodySchema>;
export type IngestionRequestListQuery = z.infer<typeof ingestionRequestListQuerySchema>;
