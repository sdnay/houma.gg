import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("statistical baseline API PostgreSQL integration", () => {
  const emptyPatch = "0.0";
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;
  let playerId: string;
  let teamId: string;
  let draftSessionId: string;
  let strategySeriesId: string;
  let outcomeArtifactSha256: string;
  let advancedArtifactSha256: string;
  let emptyBaselineSpecSha256: string;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => Promise.resolve({
      subject: token === "member-token" ? "baseline-member" : "baseline-outsider",
      issuer: "integration-test",
    }),
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Baseline Integration', ${`baseline-integration-${randomUUID().slice(0, 8)}`})
      returning id
    `;
    organizationId = organizations[0]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values (${organizationId}, 'baseline-member', 'analyst')
    `;
    emptyBaselineSpecSha256 = randomUUID().replaceAll("-", "").repeat(2);
    await adminDatabase`
      insert into lol_analytics.baseline_runs (
        schema_version, algorithm_version, dataset_kind, filters, parameters,
        spec_sha256, source_match_count, source_content_sha256, status
      ) values (
        1, 'champion-baseline-v3', 'match_champion_baseline',
        ${adminDatabase.json({ patches: [emptyPatch] })}, ${adminDatabase.json({})},
        ${emptyBaselineSpecSha256}, 0,
        ${randomUUID().replaceAll("-", "").repeat(2)}, 'empty'
      )
    `;
    await adminDatabase`
      insert into app.draft_action_baseline_runs (
        organization_id, algorithm_version, filters, parameters, spec_sha256,
        source_session_count, source_action_count, source_content_sha256, status
      ) values (
        ${organizationId}, 'manual-draft-action-v1',
        ${adminDatabase.json({ patches: ["16.13"], source: "manual_completed_sessions" })},
        ${adminDatabase.json({ smoothing: "symmetric_dirichlet", alpha: 0.5 })},
        ${"e".repeat(64)}, 0, 0, ${"f".repeat(64)}, 'empty'
      )
    `;
    const teams = await adminDatabase<{ id: string }[]>`
      insert into app.teams (organization_id, name, slug, region)
      values (${organizationId}, 'Baseline Roster', 'baseline-roster', 'EUW')
      returning id
    `;
    teamId = teams[0]!.id;
    const players = await adminDatabase<{ id: string }[]>`
      insert into app.players (organization_id, team_id, handle, primary_role)
      values (${organizationId}, ${teamId}, 'BaselinePlayer', 'TOP')
      returning id
    `;
    playerId = players[0]!.id;
    const draftSessions = await adminDatabase<{ id: string }[]>`
      insert into app.draft_sessions (
        organization_id, name, mode, patch, series_format, game_number,
        blue_team_name, red_team_name, active_side, first_pick_side,
        created_by_subject, updated_by_subject
      ) values (
        ${organizationId}, 'Outcome gate draft', 'scenario', '16.13', 'BO1', 1,
        'Blue Gate', 'Red Gate', 'blue', 'blue', 'baseline-member', 'baseline-member'
      ) returning id
    `;
    draftSessionId = draftSessions[0]!.id;
    const strategySeries = await adminDatabase<{ id: string }[]>`
      insert into app.draft_series (
        organization_id, name, patch, series_format, team_a_name, team_b_name,
        created_by_subject, updated_by_subject
      ) values (
        ${organizationId}, 'Strategy gate series', '16.13', 'BO3',
        'Blue Strategy', 'Red Strategy', 'baseline-member', 'baseline-member'
      ) returning id
    `;
    strategySeriesId = strategySeries[0]!.id;
    outcomeArtifactSha256 = randomUUID().replaceAll("-", "").repeat(2);
    await adminDatabase`
      insert into lol_analytics.draft_outcome_model_runs (
        algorithm_version, filters, parameters, spec_sha256, source_content_sha256,
        artifact_sha256, train_match_count, test_match_count, evaluation_status,
        failure_reason
      ) values (
        'draft-outcome-logistic-v1', ${adminDatabase.json({ patches: ["16.13"] })},
        ${adminDatabase.json({ trainEnd: "2026-07-01T00:00:00+00:00" })},
        ${"1".repeat(64)}, ${"2".repeat(64)}, ${outcomeArtifactSha256},
        0, 0, 'insufficient_data', 'minimum_train_matches_not_met'
      )
    `;
    advancedArtifactSha256 = randomUUID().replaceAll("-", "").repeat(2);
    await adminDatabase`
      insert into lol_analytics.advanced_model_experiments (
        candidate_family, algorithm_version, baseline_algorithm_version,
        dataset_spec, temporal_split, spec_sha256, source_content_sha256,
        artifact_sha256, observation_count, evaluation_status,
        promotion_decision, reason
      ) values (
        'hierarchical_bayesian', 'hierarchical-beta-binomial-v1',
        'draft-outcome-logistic-v1', ${adminDatabase.json({ patches: ["16.13"] })},
        ${adminDatabase.json({ trainEnd: "2026-07-01T00:00:00Z" })},
        ${"3".repeat(64)}, ${"4".repeat(64)}, ${advancedArtifactSha256},
        0, 'insufficient_data', 'hold', 'minimum_observations_not_met'
      )
    `;
    await adminDatabase`
      insert into app.player_statistical_runs (
        organization_id, algorithm_version, filters, parameters, spec_sha256,
        source_observation_count, source_content_sha256, status
      ) values (
        ${organizationId}, 'player-comfort-v1', ${adminDatabase.json({ patches: ["16.13"] })},
        ${adminDatabase.json({ comfortDefinition: "selection_rate_wilson_lower_bound_x100" })},
        ${"c".repeat(64)}, 0, ${"d".repeat(64)}, 'empty'
      )
    `;
    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await app.close();
    await adminDatabase`delete from lol_analytics.baseline_runs where spec_sha256 = ${emptyBaselineSpecSha256}`;
    await adminDatabase`delete from lol_analytics.advanced_model_experiments where artifact_sha256 = ${advancedArtifactSha256}`;
    await adminDatabase`delete from lol_analytics.draft_outcome_model_runs where artifact_sha256 = ${outcomeArtifactSha256}`;
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await Promise.all([runtimeDatabase.end({ timeout: 5 }), adminDatabase.end({ timeout: 5 })]);
  });

  it("exposes the outcome promotion gate without model coefficients", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/draft-outcome/status?patch=16.13`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      patch: "16.13",
      run: {
        algorithmVersion: "draft-outcome-logistic-v1",
        evaluationStatus: "insufficient_data",
        modelAvailable: false,
        reason: "minimum_train_matches_not_met",
      },
    });
  });

  it("exposes advanced experiment decisions without model weights", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/advanced-experiments?family=hierarchical_bayesian`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    const payload = response.json<{ items: Array<Record<string, unknown>> }>();
    expect(payload.items.find((item) => item.artifactSha256 === advancedArtifactSha256)).toMatchObject({
      candidateFamily: "hierarchical_bayesian",
      evaluationStatus: "insufficient_data",
      promotionDecision: "hold",
      reason: "minimum_observations_not_met",
    });
    expect(JSON.stringify(payload)).not.toContain("coefficients");
  });

  it("refuses plan search while the latest outcome model is not promoted", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}/plans`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: "DRAFT_SEARCH_MODEL_NOT_PROMOTED",
      details: {
        evaluationStatus: "insufficient_data",
        reason: "minimum_train_matches_not_met",
      },
    });
  });

  it("refuses contextual item recommendations before the composition is complete", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}/gameplan`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "GAMEPLAN_COMPOSITION_INCOMPLETE" });
  });

  it("refuses a Fearless series strategy while the outcome model is not promoted", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationId}/draft-series/${strategySeriesId}/strategy`,
      headers: { authorization: "Bearer member-token" },
      payload: {
        futureGames: [
          { gameNumber: 1, teamASide: "blue", firstPickSide: "blue" },
          { gameNumber: 2, teamASide: "red", firstPickSide: "red" },
          { gameNumber: 3, teamASide: "blue", firstPickSide: "red" },
        ],
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "DRAFT_SEARCH_MODEL_NOT_PROMOTED" });
  });

  it("returns the latest versioned run and explicit empty metrics", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/champions?patch=${emptyPatch}&limit=20`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      patch: emptyPatch,
      role: null,
      run: { algorithmVersion: "champion-baseline-v3", sourceMatchCount: 0, status: "empty" },
      items: [],
    });
  });

  it("returns explicit empty role-aware interaction metrics", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/champion-interactions?patch=${emptyPatch}&kind=counter&championId=266&role=TOP`,
      headers: { authorization: "Bearer member-token" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      kind: "counter",
      subject: { championId: 266, role: "TOP" },
      run: { algorithmVersion: "champion-baseline-v3", status: "empty" },
      items: [],
    });
  });

  it("requires an organization membership", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/champions?patch=16.13`,
      headers: { authorization: "Bearer outsider-token" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "PERMISSION_DENIED" });
  });

  it("returns private player and team aggregates without account identity", async () => {
    const headers = { authorization: "Bearer member-token" };
    const player = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/players/${playerId}/champions?patch=16.13`,
      headers,
    });
    const team = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/teams/${teamId}/style?patch=16.13`,
      headers,
    });

    expect(player.statusCode).toBe(200);
    expect(player.json()).toMatchObject({
      playerId,
      run: { algorithmVersion: "player-comfort-v1", status: "empty" },
      items: [],
    });
    expect(JSON.stringify(player.json()).toLowerCase()).not.toContain("puuid");
    expect(team.statusCode).toBe(200);
    expect(team.json()).toMatchObject({ teamId, metric: null });
  });

  it("returns the next-action baseline from open professional drafts when available, otherwise manual sessions", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/analytics/draft-actions/next?patch=16.13&sequence=1&limit=200`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      sequence: number;
      pickOrderAvailable: boolean;
      source: "open_professional_drafts" | "manual_completed_sessions";
      run: { algorithmVersion: string; status: string };
      context: { side: string; type: string } | null;
      candidates: unknown[];
    }>();
    expect(body).toMatchObject({
      sequence: 1,
      pickOrderAvailable: true,
    });
    if (body.source === "open_professional_drafts") {
      expect(body.run).toMatchObject({ algorithmVersion: "open-professional-draft-action-v1", status: "completed" });
      expect(body.context).toMatchObject({ side: "blue", type: "ban" });
      expect(body.candidates.length).toBeGreaterThan(0);
    } else {
      expect(body).toMatchObject({
        source: "manual_completed_sessions",
        run: { algorithmVersion: "manual-draft-action-v1", status: "empty" },
        context: null,
        candidates: [],
      });
    }
  });
});
