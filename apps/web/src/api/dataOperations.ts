import { z } from "zod";

import { API_BASE_URL } from "./client";

const dataSourceStatusSchema = z.enum(["pending_review", "active", "suspended", "revoked"]);
const ingestionStatusSchema = z.enum(["queued", "processing", "completed", "unchanged", "failed", "cancelled"]);

export const dataSourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceType: z.literal("riot_match_v5"),
  authorizationBasis: z.enum(["organization_owned", "public_documented", "contractual_permission"]),
  authorizationReference: z.string(),
  purpose: z.string(),
  retentionDays: z.number(),
  status: dataSourceStatusSchema,
  statusReason: z.string().nullable(),
  createdBySubject: z.string(),
  reviewedBySubject: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ingestionRequestSchema = z.object({
  id: z.string(),
  dataSourceId: z.string(),
  sourceName: z.string(),
  regionalRoute: z.enum(["americas", "asia", "europe", "sea"]),
  matchId: z.string(),
  status: ingestionStatusSchema,
  priority: z.number(),
  attemptCount: z.number(),
  requestedBySubject: z.string(),
  ingestionJobId: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  requestedAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  updatedAt: z.string(),
});

export type DataSource = z.infer<typeof dataSourceSchema>;
export type DataSourceStatus = z.infer<typeof dataSourceStatusSchema>;
export type IngestionRequest = z.infer<typeof ingestionRequestSchema>;

interface RequestOptions {
  readonly organizationId: string;
  readonly accessToken: string;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

async function request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions, init?: RequestInit): Promise<T> {
  const response = await (options.fetchImplementation ?? fetch)(`${options.baseUrl ?? API_BASE_URL}${path}`, {
    ...init,
    credentials: "omit",
    headers: {
      accept: "application/json",
      authorization: `Bearer ${options.accessToken}`,
      "content-type": "application/json",
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(payload?.message ?? `Data operations request returned ${response.status}`);
  }
  return schema.parse(await response.json());
}

const root = (organizationId: string) => `/v1/organizations/${encodeURIComponent(organizationId)}`;
const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

export const listDataSources = (options: RequestOptions) => request(
  `${root(options.organizationId)}/data-sources`,
  page(dataSourceSchema),
  options,
);

export const createDataSource = (
  options: RequestOptions,
  input: {
    readonly name: string;
    readonly authorizationBasis: DataSource["authorizationBasis"];
    readonly authorizationReference: string;
    readonly purpose: string;
    readonly retentionDays: number;
  },
) => request(`${root(options.organizationId)}/data-sources`, dataSourceSchema, options, {
  method: "POST",
  body: JSON.stringify(input),
});

export const updateDataSourceStatus = (
  options: RequestOptions,
  dataSourceId: string,
  status: Exclude<DataSourceStatus, "pending_review">,
  reason?: string,
) => request(
  `${root(options.organizationId)}/data-sources/${encodeURIComponent(dataSourceId)}/status`,
  dataSourceSchema,
  options,
  { method: "PATCH", body: JSON.stringify({ status, ...(reason ? { reason } : {}) }) },
);

export const listIngestionRequests = (options: RequestOptions) => request(
  `${root(options.organizationId)}/ingestion-requests?limit=100`,
  page(ingestionRequestSchema),
  options,
);

export const createIngestionRequests = (
  options: RequestOptions,
  input: {
    readonly dataSourceId: string;
    readonly regionalRoute: IngestionRequest["regionalRoute"];
    readonly matchIds: readonly string[];
    readonly priority: number;
  },
) => request(
  `${root(options.organizationId)}/ingestion-requests`,
  z.object({ items: z.array(ingestionRequestSchema), createdCount: z.number() }),
  options,
  { method: "POST", body: JSON.stringify(input) },
);

export const retryIngestionRequest = (options: RequestOptions, requestId: string) => request(
  `${root(options.organizationId)}/ingestion-requests/${encodeURIComponent(requestId)}/retry`,
  ingestionRequestSchema,
  options,
  { method: "POST" },
);

export const cancelIngestionRequest = (options: RequestOptions, requestId: string) => request(
  `${root(options.organizationId)}/ingestion-requests/${encodeURIComponent(requestId)}`,
  ingestionRequestSchema,
  options,
  { method: "DELETE" },
);
