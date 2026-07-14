import { randomInt, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STANDARD_DRAFT_SEQUENCE } from "@lol/domain";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("draft session API PostgreSQL integration", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationAId: string;
  let organizationBId: string;
  let championIds: number[];
  let persistedSessionId: string;
  let esportsTeamId: string;
  let esportsPlayerId: string;
  let esportsSyncRunId: string;
  let testChampionBaseId: number;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => token === "coach-token"
      ? Promise.resolve({ subject: "draft-coach", issuer: "integration-test" })
      : Promise.reject(new Error("invalid test token")),
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const suffix = randomUUID().slice(0, 8);
    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug) values
        ('Draft Alpha', ${`draft-alpha-${suffix}`}),
        ('Draft Beta', ${`draft-beta-${suffix}`})
      returning id
    `;
    organizationAId = organizations[0]!.id;
    organizationBId = organizations[1]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role) values
        (${organizationAId}, 'draft-coach', 'coach'),
        (${organizationBId}, 'draft-coach', 'coach')
    `;
    testChampionBaseId = randomInt(1_700_000_000, 1_750_000_000);
    championIds = (await adminDatabase<{ id: number }[]>`
      insert into riot_static.champions (id, first_seen_at, last_seen_at)
      select ${testChampionBaseId} + generated.sequence_value, now(), now()
      from generate_series(0, 24) as generated(sequence_value)
      returning id
    `).map((row) => row.id).sort((left, right) => left - right);
    const esportsTeams = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.teams (
        provider, external_team_id, slug, name, catalog_region, source_content_sha256
      ) values (
        'pandascore', ${`draft-opponent-${suffix}`}, ${`draft-opponent-${suffix}`},
        'Draft Opponent', 'EMEA', ${"f".repeat(64)}
      ) returning id
    `;
    esportsTeamId = esportsTeams[0]!.id;
    const syncRuns = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.sync_runs (
        provider, resource_type, external_resource_id, status, source_content_sha256, finished_at
      ) values ('pandascore', 'team_roster', ${`draft-roster-${suffix}`}, 'completed', ${"e".repeat(64)}, now())
      returning id
    `;
    esportsSyncRunId = syncRuns[0]!.id;
    const esportsPlayers = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.players (
        provider, external_player_id, slug, handle, role, source_content_sha256
      ) values (
        'pandascore', ${`draft-player-${suffix}`}, ${`draft-player-${suffix}`},
        'OpponentTop', 'TOP', ${"d".repeat(64)}
      ) returning id
    `;
    esportsPlayerId = esportsPlayers[0]!.id;
    await adminDatabase`
      insert into esports_reference.roster_memberships (team_id, player_id, role, source_sync_run_id)
      values (${esportsTeamId}, ${esportsPlayerId}, 'TOP', ${esportsSyncRunId})
    `;

    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await (app as typeof app | undefined)?.close();
    await adminDatabase`delete from app.organizations where id in (${organizationAId}, ${organizationBId})`;
    await adminDatabase`delete from esports_reference.roster_memberships where team_id = ${esportsTeamId}`;
    await adminDatabase`delete from esports_reference.players where id = ${esportsPlayerId}`;
    await adminDatabase`delete from esports_reference.teams where id = ${esportsTeamId}`;
    await adminDatabase`delete from esports_reference.sync_runs where id = ${esportsSyncRunId}`;
    await adminDatabase`
      delete from riot_static.champions
      where id between ${testChampionBaseId} and ${testChampionBaseId + 24}
    `;
    await Promise.all([runtimeDatabase.end({ timeout: 5 }), adminDatabase.end({ timeout: 5 })]);
  });

  it("persists ordered actions with optimistic concurrency and auditable reverts", async () => {
    const headers = { authorization: "Bearer coach-token" };
    const createResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions`,
      headers,
      payload: {
        name: "Semifinal game 1", mode: "live", patch: "16.13", seriesFormat: "BO3", gameNumber: 1,
        blueTeamName: "Alpha", redTeamName: "Opponent", redEsportsTeamId: esportsTeamId, activeSide: "blue",
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const created = createResponse.json<{ id: string; revision: number; redTeam: { esportsTeamId: string }; actions: unknown[] }>();
    persistedSessionId = created.id;
    expect(created).toMatchObject({ revision: 1, status: "setup", source: "manual", pickOrderAvailable: true });
    expect(created.redTeam.esportsTeamId).toBe(esportsTeamId);
    const watched = await adminDatabase<{ player_count: number; reason: string }[]>`
      select count(player_links.player_id)::integer as player_count, max(watch.reason) as reason
      from app.organization_scouting_teams watch
      join app.player_esports_links player_links on player_links.organization_id = watch.organization_id
      where watch.organization_id = ${organizationAId} and watch.esports_team_id = ${esportsTeamId}
      group by watch.organization_id, watch.esports_team_id
    `;
    expect(watched).toEqual([{ player_count: 1, reason: "draft_opponent" }]);
    const scoutingContext = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/esports-teams/${esportsTeamId}/scouting-context?patch=16.13`,
      headers,
    });
    expect(scoutingContext.statusCode).toBe(200);
    const scouting = scoutingContext.json<{
      roster: { handle: string; playerId: string | null; accountCount: number }[];
      scouting: { watched: boolean; reason: string | null; lastProjectedAt: string | null };
    }>();
    expect(scouting).toMatchObject({
      roster: [{ handle: "OpponentTop", accountCount: 0 }],
      scouting: { watched: true, reason: "draft_opponent" },
    });
    expect(scouting.roster[0]?.playerId).toMatch(/^[1-9][0-9]*$/);
    expect(scouting.scouting.lastProjectedAt).not.toBeNull();
    expect(created.actions).toEqual([]);

    const wrongTurn = await app.inject({
      method: "POST", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/actions`, headers,
      payload: { expectedRevision: 1, side: "red", type: "pick", championId: championIds[0] },
    });
    expect(wrongTurn.statusCode).toBe(409);
    expect(wrongTurn.json()).toMatchObject({ code: "UNEXPECTED_DRAFT_TURN" });

    const firstAction = await app.inject({
      method: "POST", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/actions`, headers,
      payload: { expectedRevision: 1, side: "blue", type: "ban", championId: championIds[0] },
    });
    expect(firstAction.statusCode).toBe(200);
    expect(firstAction.json()).toMatchObject({ revision: 2, status: "in_progress", actions: [{ sequence: 1, side: "blue", type: "ban" }] });

    const staleAction = await app.inject({
      method: "POST", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/actions`, headers,
      payload: { expectedRevision: 1, side: "red", type: "ban", championId: championIds[1] },
    });
    expect(staleAction.statusCode).toBe(409);
    expect(staleAction.json()).toMatchObject({ code: "STALE_DRAFT_REVISION", details: { currentRevision: 2 } });

    const duplicate = await app.inject({
      method: "POST", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/actions`, headers,
      payload: { expectedRevision: 2, side: "red", type: "ban", championId: championIds[0] },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: "CHAMPION_ALREADY_DRAFTED" });

    const reverted = await app.inject({
      method: "POST", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/actions/revert-last`, headers,
      payload: { expectedRevision: 2, reason: "Coach correction" },
    });
    expect(reverted.statusCode).toBe(200);
    expect(reverted.json()).toMatchObject({ revision: 3, actions: [] });

    const incomplete = await app.inject({
      method: "PATCH", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/status`, headers,
      payload: { expectedRevision: 3, status: "completed" },
    });
    expect(incomplete.statusCode).toBe(409);
    expect(incomplete.json()).toMatchObject({ code: "DRAFT_INCOMPLETE" });

    const archived = await app.inject({
      method: "PATCH", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/status`, headers,
      payload: { expectedRevision: 3, status: "archived" },
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ revision: 4, status: "archived" });

    const reopen = await app.inject({
      method: "PATCH", url: `/v1/organizations/${organizationAId}/draft-sessions/${created.id}/status`, headers,
      payload: { expectedRevision: 4, status: "in_progress" },
    });
    expect(reopen.statusCode).toBe(409);
    expect(reopen.json()).toMatchObject({ code: "INVALID_DRAFT_STATUS_TRANSITION" });

    const audit = await adminDatabase<{ action: string }[]>`
      select action from app.audit_events where organization_id = ${organizationAId} order by id desc limit 4
    `;
    expect(audit.map((event) => event.action))
      .toEqual(["draft_session.status_changed", "draft_action.reverted", "draft_action.recorded", "draft_session.created"]);
  });

  it("keeps sessions isolated between organizations", async () => {
    const headers = { authorization: "Bearer coach-token" };
    const crossTenant = await app.inject({
      method: "GET", url: `/v1/organizations/${organizationBId}/draft-sessions/${persistedSessionId}`, headers,
    });
    expect(crossTenant.statusCode).toBe(404);
    expect(crossTenant.json()).toMatchObject({ code: "DRAFT_SESSION_NOT_FOUND" });
  });

  it("supports red-side First Selection independently from the organization map side", async () => {
    const headers = { authorization: "Bearer coach-token" };
    const created = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions`,
      headers,
      payload: {
        name: "Red first selection",
        mode: "scenario",
        patch: "16.13",
        seriesFormat: "BO1",
        gameNumber: 1,
        blueTeamName: "Alpha",
        redTeamName: "Opponent",
        activeSide: "blue",
        firstPickSide: "red",
      },
    });
    expect(created.statusCode).toBe(201);
    const session = created.json<{ id: string }>();

    const wrongSide = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions/${session.id}/actions`,
      headers,
      payload: { expectedRevision: 1, side: "blue", type: "ban", championId: championIds[23] },
    });
    expect(wrongSide.statusCode).toBe(409);
    expect(wrongSide.json()).toMatchObject({
      code: "UNEXPECTED_DRAFT_TURN",
      details: { sequence: 1, side: "red", type: "ban" },
    });

    const redFirst = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions/${session.id}/actions`,
      headers,
      payload: { expectedRevision: 1, side: "red", type: "ban", championId: championIds[23] },
    });
    expect(redFirst.statusCode).toBe(200);
    expect(redFirst.json()).toMatchObject({ firstPickSide: "red", activeSide: "blue" });
  });

  it("enforces global Full Fearless champion capital across completed series games", async () => {
    const headers = { authorization: "Bearer coach-token" };
    const seriesResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-series`,
      headers,
      payload: {
        name: "Fearless semifinal",
        patch: "16.13",
        seriesFormat: "BO3",
        ruleset: "full_fearless_global_v1",
        teamAName: "Alpha",
        teamBName: "Opponent",
      },
    });
    expect(seriesResponse.statusCode).toBe(201);
    const series = seriesResponse.json<{ id: string }>();

    const gameOneResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions`,
      headers,
      payload: {
        name: "Fearless game 1",
        mode: "fearless",
        patch: "16.13",
        seriesFormat: "BO3",
        gameNumber: 1,
        seriesId: series.id,
        blueTeamName: "Alpha",
        redTeamName: "Opponent",
        activeSide: "blue",
      },
    });
    expect(gameOneResponse.statusCode).toBe(201);
    const gameOne = gameOneResponse.json<{ id: string; revision: number }>();

    let revision = gameOne.revision;
    for (const [index, turn] of STANDARD_DRAFT_SEQUENCE.entries()) {
      const action = await app.inject({
        method: "POST",
        url: `/v1/organizations/${organizationAId}/draft-sessions/${gameOne.id}/actions`,
        headers,
        payload: {
          expectedRevision: revision,
          side: turn.side,
          type: turn.type,
          championId: championIds[index],
        },
      });
      expect(action.statusCode).toBe(200);
      revision += 1;
    }

    const completed = await app.inject({
      method: "PATCH",
      url: `/v1/organizations/${organizationAId}/draft-sessions/${gameOne.id}/status`,
      headers,
      payload: { expectedRevision: revision, status: "completed" },
    });
    expect(completed.statusCode).toBe(200);

    const capital = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/draft-series/${series.id}/capital?beforeGame=2`,
      headers,
    });
    expect(capital.statusCode).toBe(200);
    expect(capital.json()).toMatchObject({
      beforeGame: 2,
      rules: {
        ruleset: "full_fearless_global_v1",
        globalForBothTeams: true,
        consumedFrom: "completed_previous_game_picks",
        standardBansPerGame: 10,
      },
      consumedChampionCount: 10,
      games: [{ gameNumber: 1, status: "completed", pickCount: 10 }],
    });

    const result = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-series/${series.id}/results`,
      headers,
      payload: { draftSessionId: gameOne.id, gameNumber: 1, winnerTeam: "team_a" },
    });
    expect(result.statusCode).toBe(201);
    expect(result.json()).toMatchObject({
      score: { teamA: 1, teamB: 0 },
      status: "active",
      winnerTeam: null,
      results: [{ gameNumber: 1, winnerTeam: "team_a" }],
    });

    const duplicateResult = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-series/${series.id}/results`,
      headers,
      payload: { draftSessionId: gameOne.id, gameNumber: 1, winnerTeam: "team_b" },
    });
    expect(duplicateResult.statusCode).toBe(409);
    expect(duplicateResult.json()).toMatchObject({ code: "SERIES_RESULT_ALREADY_RECORDED" });

    const gameTwoResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions`,
      headers,
      payload: {
        name: "Fearless game 2",
        mode: "fearless",
        patch: "16.13",
        seriesFormat: "BO3",
        gameNumber: 2,
        seriesId: series.id,
        blueTeamName: "Opponent",
        redTeamName: "Alpha",
        activeSide: "red",
      },
    });
    expect(gameTwoResponse.statusCode).toBe(201);
    const gameTwo = gameTwoResponse.json<{ id: string }>();
    const firstPickedChampionId = championIds[6];
    const forbidden = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/draft-sessions/${gameTwo.id}/actions`,
      headers,
      payload: {
        expectedRevision: 1,
        side: "blue",
        type: "ban",
        championId: firstPickedChampionId,
      },
    });
    expect(forbidden.statusCode).toBe(409);
    expect(forbidden.json()).toMatchObject({
      code: "FEARLESS_CHAMPION_UNAVAILABLE",
      details: { championId: firstPickedChampionId, firstGame: 1, ruleset: "full_fearless_global_v1" },
    });
  });
});
