import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import {
  createDatabaseClient,
  createDatabaseReadinessProbe,
  type DatabaseClient,
} from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("tenant data operations API", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => Promise.resolve({
      subject: token === "owner-token"
        ? "data-owner"
        : token === "analyst-token"
          ? "data-analyst"
          : "data-outsider",
      issuer: "integration-test",
    }),
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Data Operations Integration', ${`data-operations-${randomUUID().slice(0, 8)}`})
      returning id
    `;
    organizationId = organizations[0]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values
        (${organizationId}, 'data-owner', 'owner'),
        (${organizationId}, 'data-analyst', 'analyst')
    `;
    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await app.close();
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await Promise.all([
      runtimeDatabase.end({ timeout: 5 }),
      adminDatabase.end({ timeout: 5 }),
    ]);
  });

  it("reviews a source before accepting bounded idempotent requests", async () => {
    const ownerHeaders = { authorization: "Bearer owner-token" };
    const analystHeaders = { authorization: "Bearer analyst-token" };
    const created = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/data-sources`,
      headers: ownerHeaders,
      payload: {
        name: "Official team Match-V5",
        authorizationBasis: "organization_owned",
        authorizationReference: "team-account-register-2026",
        purpose: "Draft preparation and retrospective analysis",
        retentionDays: 365,
      },
    });
    expect(created.statusCode).toBe(201);
    const source = created.json<{ id: string; status: string }>();
    expect(source.status).toBe("pending_review");

    const premature = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/ingestion-requests`,
      headers: analystHeaders,
      payload: {
        dataSourceId: source.id,
        regionalRoute: "europe",
        matchIds: ["EUW1_7000000001"],
      },
    });
    expect(premature.statusCode).toBe(409);
    expect(premature.json()).toMatchObject({ code: "DATA_SOURCE_NOT_ACTIVE" });

    const analystApproval = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${organizationId}/data-sources/${source.id}/status`,
      headers: analystHeaders,
      payload: { status: "active" },
    });
    expect(analystApproval.statusCode).toBe(403);

    const approved = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${organizationId}/data-sources/${source.id}/status`,
      headers: ownerHeaders,
      payload: { status: "active" },
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ status: "active", reviewedBySubject: "data-owner" });

    const queued = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/ingestion-requests`,
      headers: analystHeaders,
      payload: {
        dataSourceId: source.id,
        regionalRoute: "europe",
        matchIds: ["EUW1_7000000001", "EUW1_7000000001", "EUW1_7000000002"],
        priority: 75,
      },
    });
    expect(queued.statusCode).toBe(202);
    const queue = queued.json<{ createdCount: number; items: { id: string; status: string }[] }>();
    expect(queue.createdCount).toBe(2);
    expect(queue.items).toHaveLength(2);
    expect(queue.items.every((item) => item.status === "queued")).toBe(true);

    const repeated = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/ingestion-requests`,
      headers: analystHeaders,
      payload: {
        dataSourceId: source.id,
        regionalRoute: "europe",
        matchIds: ["EUW1_7000000001"],
      },
    });
    expect(repeated.json()).toMatchObject({ createdCount: 0 });

    const cancelled = await app.inject({
      method: "DELETE",
      url: `/v1/organizations/${organizationId}/ingestion-requests/${queue.items[0]!.id}`,
      headers: analystHeaders,
    });
    expect(cancelled.json()).toMatchObject({ status: "cancelled" });
    const retried = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/ingestion-requests/${queue.items[0]!.id}/retry`,
      headers: analystHeaders,
    });
    expect(retried.json()).toMatchObject({ status: "queued" });

    const audit = await adminDatabase<{ action: string }[]>`
      select action from app.audit_events
      where organization_id = ${organizationId} and action like any(array['data_source.%', 'match_ingestion.%'])
      order by id
    `;
    expect(audit.map((event) => event.action)).toEqual([
      "data_source.created",
      "data_source.active",
      "match_ingestion.requested",
      "match_ingestion.requested",
      "match_ingestion.cancelled",
      "match_ingestion.retried",
    ]);
  });

  it("does not expose data operations to an organization outsider", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/data-sources`,
      headers: { authorization: "Bearer outsider-token" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "PERMISSION_DENIED" });
  });
});
