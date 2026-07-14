import { z } from "zod";

import { organizationParamsSchema } from "../organizations/schemas";

const versionSchema = z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/);
const localeSchema = z.string().regex(/^[a-z]{2}_[A-Z]{2}$/).default("en_US");
const integerCursorSchema = z.coerce.number().int().min(0).max(2_147_483_647).optional();
const booleanQuerySchema = z.enum(["true", "false"]).transform((value) => value === "true");

export const referencePatchParamsSchema = organizationParamsSchema.extend({
  version: versionSchema,
}).strict();

export const patchListQuerySchema = z.object({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export const patchRegistryQuerySchema = z.object({
  cursor: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  family: z.enum(["semantic", "legacy", "all"]).default("semantic"),
}).strict();

export const championListQuerySchema = z.object({
  locale: localeSchema,
  cursor: integerCursorSchema,
  limit: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().min(1).max(80).optional(),
  tag: z.string().trim().min(1).max(40).optional(),
}).strict();

export const qualityReportQuerySchema = z.object({
  locale: localeSchema,
}).strict();

export const freshnessQuerySchema = qualityReportQuerySchema;

export const itemListQuerySchema = championListQuerySchema.extend({
  purchasable: booleanQuerySchema.optional(),
  includeInternal: booleanQuerySchema.default(false),
}).strict();

export type ChampionListQuery = z.infer<typeof championListQuerySchema>;
export type ItemListQuery = z.infer<typeof itemListQuerySchema>;
export type PatchRegistryQuery = z.infer<typeof patchRegistryQuerySchema>;
