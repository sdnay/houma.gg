import { randomInt, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("agent reports PostgreSQL integration", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;
  let baselineRunId: string;
  let championId: number;
  const subject = `agent-member-${randomUUID()}`;
  const identityVerifier: IdentityVerifier = {
    verify: (token) => Promise.resolve({ subject: token === "member" ? subject : "agent-outsider", issuer: "test" }),
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Agent Integration', ${`agent-integration-${randomUUID().slice(0, 8)}`}) returning id
    `;
    organizationId = organizations[0]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values (${organizationId}, ${subject}, 'analyst')
    `;
    championId = randomInt(1_800_000_000, 1_850_000_000);
    await adminDatabase`
      insert into riot_static.champions (id, first_seen_at, last_seen_at)
      values (${championId}, now(), now())
    `;
    const runHash = randomUUID().replaceAll("-", "").repeat(2);
    const runs = await adminDatabase<{ id: string }[]>`
      insert into lol_analytics.baseline_runs (
        schema_version, algorithm_version, dataset_kind, filters, parameters,
        spec_sha256, source_match_count, source_content_sha256, status
      ) values (
        1, 'agent-test-baseline-v1', 'match_champion_baseline',
        ${adminDatabase.json({ patches: ["99.1"] })}, ${adminDatabase.json({ prior: "jeffreys" })},
        ${runHash}, 120, ${"a".repeat(64)}, 'completed'
      ) returning id
    `;
    baselineRunId = runs[0]!.id;
    await adminDatabase`
      insert into lol_analytics.champion_patch_metrics (
        baseline_run_id, patch, champion_id, team_opportunities, picks, bans, wins,
        pick_rate, ban_rate, presence_rate, posterior_win_rate, win_rate_lower, win_rate_upper,
        pick_rate_lower, pick_rate_upper, ban_rate_lower, ban_rate_upper,
        presence_rate_lower, presence_rate_upper, pick_priority_score, ban_priority_score, meta_priority_score
      ) values (
        ${baselineRunId}, '99.1', ${championId}, 120, 40, 20, 24,
        0.33333333, 0.16666667, 0.5, 0.59756098, 0.44, 0.72,
        0.25, 0.42, 0.11, 0.24, 0.41, 0.59, 25, 11, 36
      )
    `;
    app = await buildApp({ readinessProbe: createDatabaseReadinessProbe(runtimeDatabase), database: runtimeDatabase, identityVerifier });
  });

  afterAll(async () => {
    await (app as typeof app | undefined)?.close();
    await adminDatabase`delete from app.agent_runs where organization_id = ${organizationId}`;
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await adminDatabase`delete from lol_analytics.baseline_runs where id = ${baselineRunId}`;
    await adminDatabase`delete from riot_static.champions where id = ${championId}`;
    await Promise.all([runtimeDatabase.end({ timeout: 5 }), adminDatabase.end({ timeout: 5 })]);
  });

  it("creates an evidence-bound report idempotently", async () => {
    const request = { method: "POST" as const, url: `/v1/organizations/${organizationId}/agents/reports`, headers: { authorization: "Bearer member" }, payload: { agent: "meta", patch: "99.1" } };
    const first = await app.inject(request);
    const second = await app.inject(request);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const body = first.json<{ id: string; report: { promptSha256: string; statements: Array<{ classification: string; evidenceIds: string[] }>; evidence: Array<{ payloadSha256: string }> } }>();
    expect(second.json<{ id: string }>().id).toBe(body.id);
    expect(body.report.promptSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(body.report.evidence[0]?.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(body.report.statements.some((statement) => statement.classification === "fact")).toBe(true);
    expect(body.report.statements.every((statement) => statement.evidenceIds.length > 0)).toBe(true);
    const counts = await adminDatabase<{ count: string }[]>`select count(*) from app.agent_runs where organization_id = ${organizationId}`;
    expect(Number(counts[0]!.count)).toBe(1);
  });

  it("keeps agent runs tenant-isolated", async () => {
    const response = await app.inject({ method: "GET", url: `/v1/organizations/${organizationId}/agents/runs`, headers: { authorization: "Bearer outsider" } });
    expect(response.statusCode).toBe(403);
  });
});
