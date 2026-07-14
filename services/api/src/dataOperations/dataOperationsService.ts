import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import type {
  CreateDataSourceInput,
  CreateIngestionRequestsInput,
  IngestionRequestListQuery,
  UpdateDataSourceStatusInput,
} from "./schemas";

type DataSourceStatus = "pending_review" | "active" | "suspended" | "revoked";
type IngestionRequestStatus = "queued" | "processing" | "completed" | "unchanged" | "failed" | "cancelled";

interface DataSourceRow {
  readonly id: string;
  readonly name: string;
  readonly source_type: "riot_match_v5";
  readonly authorization_basis: "organization_owned" | "public_documented" | "contractual_permission";
  readonly authorization_reference: string;
  readonly purpose: string;
  readonly retention_days: number;
  readonly status: DataSourceStatus;
  readonly status_reason: string | null;
  readonly created_by_subject: string;
  readonly reviewed_by_subject: string | null;
  readonly reviewed_at: Date | null;
  readonly last_used_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface IngestionRequestRow {
  readonly id: string;
  readonly data_source_id: string;
  readonly source_name: string;
  readonly regional_route: "americas" | "asia" | "europe" | "sea";
  readonly match_id: string;
  readonly status: IngestionRequestStatus;
  readonly priority: number;
  readonly attempt_count: number;
  readonly requested_by_subject: string;
  readonly ingestion_job_id: string | null;
  readonly last_error_code: string | null;
  readonly requested_at: Date;
  readonly started_at: Date | null;
  readonly finished_at: Date | null;
  readonly updated_at: Date;
}

export class DataOperationsService {
  constructor(private readonly database: DatabaseClient) {}

  listDataSources(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:read", async (transaction) => {
      const rows = await transaction<DataSourceRow[]>`
        select id, name, source_type, authorization_basis, authorization_reference, purpose,
          retention_days, status, status_reason, created_by_subject, reviewed_by_subject,
          reviewed_at, last_used_at, created_at, updated_at
        from app.data_sources
        where organization_id = ${organizationId}
        order by updated_at desc, id desc
      `;
      return { items: rows.map(mapDataSource) };
    });
  }

  createDataSource(organizationId: string, subject: string, input: CreateDataSourceInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:manage", async (transaction) => {
      const rows = await transaction<DataSourceRow[]>`
        insert into app.data_sources (
          organization_id, name, authorization_basis, authorization_reference,
          purpose, retention_days, created_by_subject
        ) values (
          ${organizationId}, ${input.name}, ${input.authorizationBasis},
          ${input.authorizationReference}, ${input.purpose}, ${input.retentionDays}, ${subject}
        )
        returning id, name, source_type, authorization_basis, authorization_reference, purpose,
          retention_days, status, status_reason, created_by_subject, reviewed_by_subject,
          reviewed_at, last_used_at, created_at, updated_at
      `;
      const source = rows[0];
      if (!source) throw new ApiError(500, "DATA_SOURCE_CREATE_FAILED", "The data source could not be created");
      await writeAudit(transaction, organizationId, subject, "data_source.created", "data_source", source.id, {
        authorizationBasis: input.authorizationBasis,
        retentionDays: input.retentionDays,
      });
      return mapDataSource(source);
    });
  }

  updateDataSourceStatus(
    organizationId: string,
    subject: string,
    dataSourceId: string,
    input: UpdateDataSourceStatusInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:manage", async (transaction) => {
      const source = await lockDataSource(transaction, organizationId, dataSourceId);
      if (!isAllowedTransition(source.status, input.status)) {
        throw new ApiError(409, "DATA_SOURCE_STATUS_TRANSITION_INVALID", `A ${source.status} source cannot become ${input.status}`);
      }
      const rows = await transaction<DataSourceRow[]>`
        update app.data_sources
        set status = ${input.status},
            status_reason = ${input.reason ?? null},
            reviewed_by_subject = case when ${input.status} = 'active' then ${subject} else reviewed_by_subject end,
            reviewed_at = case when ${input.status} = 'active' then now() else reviewed_at end
        where organization_id = ${organizationId} and id = ${dataSourceId}
        returning id, name, source_type, authorization_basis, authorization_reference, purpose,
          retention_days, status, status_reason, created_by_subject, reviewed_by_subject,
          reviewed_at, last_used_at, created_at, updated_at
      `;
      const updated = rows[0];
      if (!updated) throw new ApiError(404, "DATA_SOURCE_NOT_FOUND", "The data source does not exist");
      await writeAudit(transaction, organizationId, subject, `data_source.${input.status}`, "data_source", dataSourceId, {
        previousStatus: source.status,
        reason: input.reason ?? null,
      });
      return mapDataSource(updated);
    });
  }

  listIngestionRequests(
    organizationId: string,
    subject: string,
    query: IngestionRequestListQuery,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:read", async (transaction) => {
      const rows = await transaction<IngestionRequestRow[]>`
        select requests.id, requests.data_source_id, sources.name as source_name,
          requests.regional_route, requests.match_id, requests.status, requests.priority,
          requests.attempt_count, requests.requested_by_subject, requests.ingestion_job_id,
          requests.last_error_code, requests.requested_at, requests.started_at,
          requests.finished_at, requests.updated_at
        from app.match_ingestion_requests requests
        join app.data_sources sources on sources.id = requests.data_source_id
        where requests.organization_id = ${organizationId}
          and (${query.status === undefined} or requests.status = ${query.status ?? "queued"})
        order by requests.requested_at desc, requests.id desc
        limit ${query.limit}
      `;
      return { items: rows.map(mapIngestionRequest) };
    });
  }

  createIngestionRequests(
    organizationId: string,
    subject: string,
    input: CreateIngestionRequestsInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:request", async (transaction) => {
      const source = await lockDataSource(transaction, organizationId, input.dataSourceId);
      if (source.status !== "active") {
        throw new ApiError(409, "DATA_SOURCE_NOT_ACTIVE", "Only a reviewed active source can authorize ingestion");
      }
      const existing = await transaction<{ readonly match_id: string }[]>`
        select match_id
        from app.match_ingestion_requests
        where organization_id = ${organizationId}
          and data_source_id = ${input.dataSourceId}
          and regional_route = ${input.regionalRoute}
          and match_id = any(${input.matchIds}::text[])
      `;
      const existingMatchIds = new Set(existing.map((request) => request.match_id));
      const newRequestCount = input.matchIds.filter((matchId) => !existingMatchIds.has(matchId)).length;
      const counts = await transaction<{ readonly count: string }[]>`
        select count(*) as count
        from app.match_ingestion_requests
        where organization_id = ${organizationId} and status in ('queued', 'processing')
      `;
      if (Number(counts[0]?.count ?? 0) + newRequestCount > 500) {
        throw new ApiError(429, "INGESTION_QUEUE_LIMIT", "The organization ingestion queue is limited to 500 active requests");
      }

      const inserted = await transaction<{ readonly id: string }[]>`
        insert into app.match_ingestion_requests (
          organization_id, data_source_id, regional_route, match_id, priority, requested_by_subject
        )
        select ${organizationId}, ${input.dataSourceId}, ${input.regionalRoute}, requested_match_id,
          ${input.priority}, ${subject}
        from unnest(${input.matchIds}::text[]) as requested_match_id
        on conflict (organization_id, data_source_id, regional_route, match_id) do nothing
        returning id
      `;
      const rows = await transaction<IngestionRequestRow[]>`
        select requests.id, requests.data_source_id, sources.name as source_name,
          requests.regional_route, requests.match_id, requests.status, requests.priority,
          requests.attempt_count, requests.requested_by_subject, requests.ingestion_job_id,
          requests.last_error_code, requests.requested_at, requests.started_at,
          requests.finished_at, requests.updated_at
        from app.match_ingestion_requests requests
        join app.data_sources sources on sources.id = requests.data_source_id
        where requests.organization_id = ${organizationId}
          and requests.data_source_id = ${input.dataSourceId}
          and requests.regional_route = ${input.regionalRoute}
          and requests.match_id = any(${input.matchIds}::text[])
        order by requests.requested_at, requests.id
      `;
      await writeAudit(transaction, organizationId, subject, "match_ingestion.requested", "data_source", input.dataSourceId, {
        requestedCount: input.matchIds.length,
        createdCount: inserted.length,
        regionalRoute: input.regionalRoute,
      });
      return { items: rows.map(mapIngestionRequest), createdCount: inserted.length };
    });
  }

  retryIngestionRequest(organizationId: string, subject: string, requestId: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:request", async (transaction) => {
      const request = await lockIngestionRequest(transaction, organizationId, requestId);
      if (request.status !== "failed" && request.status !== "cancelled") {
        throw new ApiError(409, "INGESTION_REQUEST_NOT_RETRYABLE", "Only failed or cancelled requests can be retried");
      }
      if (request.attempt_count >= 10) {
        throw new ApiError(409, "INGESTION_ATTEMPT_LIMIT", "The ingestion request reached its retry limit");
      }
      const sources = await transaction<{ readonly status: DataSourceStatus }[]>`
        select status from app.data_sources where id = ${request.data_source_id}
      `;
      if (sources[0]?.status !== "active") {
        throw new ApiError(409, "DATA_SOURCE_NOT_ACTIVE", "The source must be active before retrying ingestion");
      }
      const rows = await transaction<IngestionRequestRow[]>`
        update app.match_ingestion_requests requests
        set status = 'queued', lease_owner = null, lease_expires_at = null,
          last_error_code = null, started_at = null, finished_at = null
        from app.data_sources sources
        where requests.organization_id = ${organizationId} and requests.id = ${requestId}
          and sources.id = requests.data_source_id
        returning requests.id, requests.data_source_id, sources.name as source_name,
          requests.regional_route, requests.match_id, requests.status, requests.priority,
          requests.attempt_count, requests.requested_by_subject, requests.ingestion_job_id,
          requests.last_error_code, requests.requested_at, requests.started_at,
          requests.finished_at, requests.updated_at
      `;
      await writeAudit(transaction, organizationId, subject, "match_ingestion.retried", "match_ingestion_request", requestId, {});
      return mapIngestionRequest(rows[0]!);
    });
  }

  cancelIngestionRequest(organizationId: string, subject: string, requestId: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "data:request", async (transaction) => {
      const rows = await transaction<IngestionRequestRow[]>`
        update app.match_ingestion_requests requests
        set status = 'cancelled', finished_at = now(), lease_owner = null, lease_expires_at = null
        from app.data_sources sources
        where requests.organization_id = ${organizationId} and requests.id = ${requestId}
          and requests.status in ('queued', 'failed') and sources.id = requests.data_source_id
        returning requests.id, requests.data_source_id, sources.name as source_name,
          requests.regional_route, requests.match_id, requests.status, requests.priority,
          requests.attempt_count, requests.requested_by_subject, requests.ingestion_job_id,
          requests.last_error_code, requests.requested_at, requests.started_at,
          requests.finished_at, requests.updated_at
      `;
      const cancelled = rows[0];
      if (!cancelled) throw new ApiError(409, "INGESTION_REQUEST_NOT_CANCELLABLE", "Only queued or failed requests can be cancelled");
      await writeAudit(transaction, organizationId, subject, "match_ingestion.cancelled", "match_ingestion_request", requestId, {});
      return mapIngestionRequest(cancelled);
    });
  }
}

async function lockDataSource(transaction: TenantTransaction, organizationId: string, dataSourceId: string) {
  const rows = await transaction<DataSourceRow[]>`
    select id, name, source_type, authorization_basis, authorization_reference, purpose,
      retention_days, status, status_reason, created_by_subject, reviewed_by_subject,
      reviewed_at, last_used_at, created_at, updated_at
    from app.data_sources
    where organization_id = ${organizationId} and id = ${dataSourceId}
    for update
  `;
  if (!rows[0]) throw new ApiError(404, "DATA_SOURCE_NOT_FOUND", "The data source does not exist");
  return rows[0];
}

async function lockIngestionRequest(transaction: TenantTransaction, organizationId: string, requestId: string) {
  const rows = await transaction<IngestionRequestRow[]>`
    select requests.id, requests.data_source_id, sources.name as source_name,
      requests.regional_route, requests.match_id, requests.status, requests.priority,
      requests.attempt_count, requests.requested_by_subject, requests.ingestion_job_id,
      requests.last_error_code, requests.requested_at, requests.started_at,
      requests.finished_at, requests.updated_at
    from app.match_ingestion_requests requests
    join app.data_sources sources on sources.id = requests.data_source_id
    where requests.organization_id = ${organizationId} and requests.id = ${requestId}
    for update of requests
  `;
  if (!rows[0]) throw new ApiError(404, "INGESTION_REQUEST_NOT_FOUND", "The ingestion request does not exist");
  return rows[0];
}

function isAllowedTransition(current: DataSourceStatus, next: Exclude<DataSourceStatus, "pending_review">): boolean {
  if (current === next) return true;
  if (current === "revoked") return false;
  if (next === "revoked") return true;
  return (current === "pending_review" && next === "active")
    || (current === "active" && next === "suspended")
    || (current === "suspended" && next === "active");
}

async function writeAudit(
  transaction: TenantTransaction,
  organizationId: string,
  subject: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Readonly<Record<string, string | number | null>>,
): Promise<void> {
  await transaction`
    insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
    values (${organizationId}, ${subject}, ${action}, ${entityType}, ${entityId}, ${transaction.json(metadata)})
  `;
}

function mapDataSource(row: DataSourceRow) {
  return {
    id: row.id,
    name: row.name,
    sourceType: row.source_type,
    authorizationBasis: row.authorization_basis,
    authorizationReference: row.authorization_reference,
    purpose: row.purpose,
    retentionDays: row.retention_days,
    status: row.status,
    statusReason: row.status_reason,
    createdBySubject: row.created_by_subject,
    reviewedBySubject: row.reviewed_by_subject,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapIngestionRequest(row: IngestionRequestRow) {
  return {
    id: row.id,
    dataSourceId: row.data_source_id,
    sourceName: row.source_name,
    regionalRoute: row.regional_route,
    matchId: row.match_id,
    status: row.status,
    priority: row.priority,
    attemptCount: row.attempt_count,
    requestedBySubject: row.requested_by_subject,
    ingestionJobId: row.ingestion_job_id,
    lastErrorCode: row.last_error_code,
    requestedAt: row.requested_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    finishedAt: row.finished_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
  };
}
