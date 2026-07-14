import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("organization membership API PostgreSQL integration", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;
  let ownerMembershipId: string;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => Promise.resolve({
      subject: token === "owner-token" ? "membership-owner" : token === "invitee-token" ? "new-member" : "outsider",
      issuer: "integration-test",
    }),
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Membership Integration', ${`membership-${randomUUID().slice(0, 8)}`})
      returning id
    `;
    organizationId = organizations[0]!.id;
    const memberships = await adminDatabase<{ id: string }[]>`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values (${organizationId}, 'membership-owner', 'owner') returning id
    `;
    ownerMembershipId = memberships[0]!.id;
    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await app.close();
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await Promise.all([runtimeDatabase.end({ timeout: 5 }), adminDatabase.end({ timeout: 5 })]);
  });

  it("creates, accepts and manages a hashed invitation with audit", async () => {
    const ownerHeaders = { authorization: "Bearer owner-token" };
    const created = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/invitations`,
      headers: ownerHeaders,
      payload: { email: "Analyst@Example.com", role: "analyst", expiresInHours: 24 },
    });
    expect(created.statusCode).toBe(201);
    const invitation = created.json<{ invitation: { id: string; email: string }; token: string }>();
    expect(invitation.invitation.email).toBe("analyst@example.com");
    expect(invitation.token.length).toBeGreaterThan(32);
    const stored = await adminDatabase<{ token_sha256: string }[]>`
      select token_sha256 from app.organization_invitations
      where organization_id = ${organizationId} and id = ${invitation.invitation.id}
    `;
    expect(stored[0]!.token_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(stored[0]!.token_sha256).not.toBe(invitation.token);

    const accepted = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/invitations/accept`,
      headers: { authorization: "Bearer invitee-token" },
      payload: { token: invitation.token },
    });
    expect(accepted.statusCode).toBe(200);
    const member = accepted.json<{ id: string }>();
    expect(accepted.json()).toMatchObject({ userSubject: "new-member", role: "analyst" });

    const changed = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${organizationId}/memberships/${member.id}`,
      headers: ownerHeaders,
      payload: { role: "coach" },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ role: "coach" });

    const ownerChange = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${organizationId}/memberships/${ownerMembershipId}`,
      headers: ownerHeaders,
      payload: { role: "admin" },
    });
    expect(ownerChange.statusCode).toBe(409);
    expect(ownerChange.json()).toMatchObject({ code: "OWNER_MEMBERSHIP_IMMUTABLE" });

    const audit = await adminDatabase<{ action: string }[]>`
      select action from app.audit_events
      where organization_id = ${organizationId} and action like any(array['invitation.%', 'membership.%'])
      order by id
    `;
    expect(audit.map((event) => event.action)).toEqual([
      "invitation.created",
      "invitation.accepted",
      "membership.updated",
    ]);
  });

  it("requires membership management permission to inspect invitations", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/invitations`,
      headers: { authorization: "Bearer outsider-token" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "PERMISSION_DENIED" });
  });
});
