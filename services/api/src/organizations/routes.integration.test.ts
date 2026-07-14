import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("organization API PostgreSQL integration", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationAId: string;
  let organizationBId: string;
  let esportsSyncRunId: string;
  let esportsTeamId: string;
  let esportsPlayerId: string;
  let esportsMatchId: string;
  let proGameId: string;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => {
      if (token === "owner-token") return Promise.resolve({ subject: "owner-subject", issuer: "integration-test" });
      if (token === "analyst-token") return Promise.resolve({ subject: "analyst-subject", issuer: "integration-test" });
      return Promise.reject(new Error("invalid test token"));
    },
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const suffix = randomUUID().slice(0, 8);

    const organizations = await adminDatabase<{ id: string; slug: string }[]>`
      insert into app.organizations (name, slug)
      values
        ('Integration Alpha', ${`integration-alpha-${suffix}`}),
        ('Integration Beta', ${`integration-beta-${suffix}`})
      returning id, slug
    `;
    organizationAId = organizations[0]!.id;
    organizationBId = organizations[1]!.id;

    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values
        (${organizationAId}, 'owner-subject', 'owner'),
        (${organizationAId}, 'analyst-subject', 'analyst'),
        (${organizationBId}, 'owner-subject', 'owner')
    `;

    const syncRuns = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.sync_runs (
        provider, resource_type, external_resource_id, status,
        source_content_sha256, finished_at
      ) values ('pandascore', 'team_roster', ${`integration-${suffix}`}, 'completed', ${"a".repeat(64)}, now())
      returning id
    `;
    esportsSyncRunId = syncRuns[0]!.id;
    const esportsTeams = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.teams (
        provider, external_team_id, slug, name, acronym, region, catalog_region, image_url,
        source_content_sha256
      ) values (
        'pandascore', ${`integration-${suffix}`}, ${`integration-pro-${suffix}`},
        'Integration Pro', 'IP', 'EUW', 'EMEA', 'https://example.test/team.png', ${"b".repeat(64)}
      ) returning id
    `;
    esportsTeamId = esportsTeams[0]!.id;
    const esportsPlayers = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.players (
        provider, external_player_id, slug, handle, first_name, last_name,
        role, nationality, image_url, source_content_sha256
      ) values (
        'pandascore', ${`integration-player-${suffix}`}, ${`top-one-${suffix}`},
        'TopOne', 'Top', 'One', 'TOP', 'FR', 'https://example.test/player.png', ${"c".repeat(64)}
      ) returning id
    `;
    esportsPlayerId = esportsPlayers[0]!.id;
    await adminDatabase`
      insert into esports_reference.roster_memberships (
        team_id, player_id, role, source_sync_run_id
      ) values (${esportsTeamId}, ${esportsPlayerId}, 'TOP', ${esportsSyncRunId})
    `;
    const esportsMatches = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.matches (
        provider, external_match_id, slug, name, status, scheduled_at,
        match_type, number_of_games, league_name, league_slug, catalog_region,
        live_supported, draft_feed_capability, source_content_sha256
      ) values (
        'pandascore', ${`match-${suffix}`}, ${`integration-match-${suffix}`},
        'Integration Pro vs Challenger', 'running', now(), 'best_of', 3,
        'LEC', 'lec', 'EMEA', true, 'champion_state', ${"d".repeat(64)}
      ) returning id
    `;
    esportsMatchId = esportsMatches[0]!.id;
    await adminDatabase`
      insert into esports_reference.match_teams (
        match_id, position, team_id, external_team_id, name, acronym, score
      ) values
        (${esportsMatchId}, 1, ${esportsTeamId}, ${`integration-${suffix}`}, 'Integration Pro', 'IP', 1),
        (${esportsMatchId}, 2, null, ${`challenger-${suffix}`}, 'Challenger', 'CH', 0)
    `;
    const proGames = await adminDatabase<{ id: string }[]>`
      insert into esports_reference.pro_games (
        provider, external_game_id, league, dataset_year, split, played_at,
        game_number, patch, data_completeness, first_pick_side, source_content_sha256
      ) values (
        'oracles_elixir', ${`integration-game-${suffix}`}, 'LEC', 2026, 'Summer', now(),
        1, '16.13', 'complete', 'blue', ${"e".repeat(64)}
      ) returning id
    `;
    proGameId = proGames[0]!.id;
    await adminDatabase`
      insert into esports_reference.pro_game_teams (
        pro_game_id, side, team_name, result, first_pick, bans, picks
      ) values
        (${proGameId}, 'blue', 'Integration Pro', true, true, array['Ashe'], array['Orianna']),
        (${proGameId}, 'red', 'Challenger', false, false, array['Renekton'], array['Vi'])
    `;
    await adminDatabase`
      insert into esports_reference.pro_game_draft_actions (
        pro_game_id, sequence, action_type, phase, side, team_name, champion_name
      ) values
        (${proGameId}, 1, 'ban', 'ban_1', 'blue', 'Integration Pro', 'Ashe'),
        (${proGameId}, 7, 'pick', 'pick_1', 'blue', 'Integration Pro', 'Orianna')
    `;

    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await app.close();
    await adminDatabase`delete from app.organizations where id in (${organizationAId}, ${organizationBId})`;
    await adminDatabase`delete from esports_reference.matches where id = ${esportsMatchId}`;
    await adminDatabase`delete from esports_reference.pro_games where id = ${proGameId}`;
    await adminDatabase`delete from esports_reference.roster_memberships where team_id = ${esportsTeamId}`;
    await adminDatabase`delete from esports_reference.players where id = ${esportsPlayerId}`;
    await adminDatabase`delete from esports_reference.teams where id = ${esportsTeamId}`;
    await adminDatabase`delete from esports_reference.sync_runs where id = ${esportsSyncRunId}`;
    await Promise.all([
      runtimeDatabase.end({ timeout: 5 }),
      adminDatabase.end({ timeout: 5 }),
    ]);
  });

  it("requires bearer authentication", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/teams`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
  });

  it("creates a team, player and linked account with atomic audit events", async () => {
    const authorization = { authorization: "Bearer owner-token" };
    const teamResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/teams`,
      headers: authorization,
      payload: { name: "Main Roster", slug: "main-roster", region: "EUW" },
    });
    expect(teamResponse.statusCode).toBe(201);
    const team = teamResponse.json<{ id: string }>();

    const playerResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/players`,
      headers: authorization,
      payload: {
        teamId: team.id,
        handle: "DraftKing",
        legalName: "Integration Player",
        primaryRole: "MID",
        countryCode: "FR",
      },
    });
    expect(playerResponse.statusCode).toBe(201);
    const player = playerResponse.json<{ id: string }>();

    const accountResponse = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/players/${player.id}/accounts`,
      headers: authorization,
      payload: {
        platformRegion: "EUW1",
        gameName: "DraftKing",
        tagLine: "PRO",
        accountType: "official",
        status: "verified",
        confidence: 1,
        sourceType: "player_confirmed",
      },
    });
    expect(accountResponse.statusCode, accountResponse.body).toBe(201);
    expect(accountResponse.json()).toMatchObject({ resolutionStatus: "queued" });
    const resolutionJobs = await adminDatabase<{ status: string; regional_route: string }[]>`
      select status, regional_route from app.riot_account_resolution_jobs
      where organization_id = ${organizationAId}
    `;
    expect(resolutionJobs).toEqual([{ status: "queued", regional_route: "europe" }]);
    const evidence = await adminDatabase<{ source_type: string; confidence: string; created_by_subject: string }[]>`
      select source_type, confidence, created_by_subject
      from app.account_evidence where organization_id = ${organizationAId}
    `;
    expect(evidence).toEqual([{
      source_type: "player_confirmed",
      confidence: "1.000",
      created_by_subject: "owner-subject",
    }]);

    const coverageResponse = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/account-coverage`,
      headers: authorization,
    });
    expect(coverageResponse.statusCode).toBe(200);
    expect(coverageResponse.json()).toMatchObject({
      summary: {
        rosterPlayers: 1,
        playersWithAccounts: 1,
        riotReadyPlayers: 0,
        scannedPlayers: 0,
        accountCoverage: 1,
        soloqCoverage: 0,
      },
      players: [{ handle: "DraftKing", accountCount: 1, discoveredMatchCount: 0 }],
    });

    const auditResponse = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/audit-events`,
      headers: authorization,
    });
    expect(auditResponse.statusCode).toBe(200);
    expect(auditResponse.json<{ items: { action: string }[] }>().items.map((event) => event.action))
      .toEqual(["player_account.created", "player.created", "team.created"]);
  });

  it("prevents analysts from managing sensitive linked accounts", async () => {
    const playersResponse = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/players`,
      headers: { authorization: "Bearer analyst-token" },
    });
    const player = playersResponse.json<{ items: { id: string }[] }>().items[0]!;

    const response = await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/players/${player.id}/accounts`,
      headers: { authorization: "Bearer analyst-token" },
      payload: {
        platformRegion: "EUW1",
        gameName: "HiddenAccount",
        tagLine: "EUW",
        accountType: "secondary",
        status: "possible",
        confidence: 0.4,
        sourceType: "organization",
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "PERMISSION_DENIED" });
  });

  it("keeps tenant lists isolated", async () => {
    const headers = { authorization: "Bearer owner-token" };
    const alpha = await app.inject({ method: "GET", url: `/v1/organizations/${organizationAId}/teams`, headers });
    const beta = await app.inject({ method: "GET", url: `/v1/organizations/${organizationBId}/teams`, headers });

    expect(alpha.json<{ items: unknown[] }>().items).toHaveLength(1);
    expect(beta.json<{ items: unknown[] }>().items).toHaveLength(0);
  });

  it("uses cursor pagination for tenant lists", async () => {
    const headers = { authorization: "Bearer owner-token" };
    await app.inject({
      method: "POST",
      url: `/v1/organizations/${organizationAId}/teams`,
      headers,
      payload: { name: "Academy", slug: "academy", region: "EUW" },
    });

    const firstPage = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/teams?limit=1`,
      headers,
    });
    const firstPageBody = firstPage.json<{ items: { id: string }[]; nextCursor: string | null }>();
    expect(firstPageBody.items).toHaveLength(1);
    expect(firstPageBody.nextCursor).not.toBeNull();

    const secondPage = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/teams?limit=1&cursor=${firstPageBody.nextCursor}`,
      headers,
    });
    const secondPageBody = secondPage.json<{ items: { id: string }[] }>();
    expect(secondPageBody.items).toHaveLength(1);
    expect(secondPageBody.items[0]?.id).not.toBe(firstPageBody.items[0]?.id);
  });

  it("links a synchronized club and projects its current roster without manual creation", async () => {
    const headers = { authorization: "Bearer owner-token" };
    const search = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/esports-teams?query=Integration%20Pro`,
      headers,
    });
    expect(search.statusCode).toBe(200);
    const searchBody = search.json<{ items: { id: string; name: string }[]; discoveryStatus: string }>();
    expect(searchBody.discoveryStatus).toBe("ready");
    expect(searchBody.items)
      .toContainEqual(expect.objectContaining({ id: esportsTeamId, name: "Integration Pro" }));

    const link = await app.inject({
      method: "PUT",
      url: `/v1/organizations/${organizationAId}/club-profile`,
      headers,
      payload: { esportsTeamId, autoSync: true },
    });
    expect(link.statusCode).toBe(200);
    expect(link.json()).toMatchObject({
      status: "linked",
      team: { id: esportsTeamId, name: "Integration Pro" },
      roster: [{ handle: "TopOne", role: "TOP" }],
      coverage: { upcomingFixtures: 0, accessibleMatches: 0 },
      autoSync: true,
    });

    const profile = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/club-profile`,
      headers,
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json()).toMatchObject({ status: "linked", roster: [{ handle: "TopOne" }] });

    const players = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/players`,
      headers,
    });
    expect(players.json<{ items: { handle: string }[] }>().items.map((player) => player.handle))
      .toContain("TopOne");
  });

  it("lists the synchronized club catalog by region without requiring a search", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/esports-teams?region=EMEA&limit=100`,
      headers: { authorization: "Bearer owner-token" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      items: { id: string; catalogRegion: string }[];
      regions: { id: string; count: number }[];
      discoveryStatus: string;
    }>();
    expect(body.discoveryStatus).toBe("ready");
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.every((item) => item.catalogRegion === "EMEA")).toBe(true);
    expect(body.regions.map((item) => item.id)).toContain("EMEA");
  });

  it("returns a patch-scoped scouting context for a catalog opponent", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/esports-teams/${esportsTeamId}/scouting-context?patch=16.13`,
      headers: { authorization: "Bearer owner-token" },
    });

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      team: { id: esportsTeamId, name: "Integration Pro" },
      roster: [{ handle: "TopOne", role: "TOP" }],
      patch: "16.13",
      history: {
        games: 1,
        wins: 1,
        winRate: 1,
        blueGames: 1,
        redGames: 0,
        topPicks: [{ championName: "Orianna", games: 1 }],
        topBans: [{ championName: "Ashe", games: 1 }],
      },
      coverage: { rosterAvailable: true, professionalGames: 1, identityMatch: "normalized_team_name" },
    });
  });

  it("lists live professional fixtures with explicit draft feed capability", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationAId}/pro-matches?view=live&region=EMEA`,
      headers: { authorization: "Bearer owner-token" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      items: { id: string; status: string; draftFeedCapability: string; opponents: { teamId: string | null }[] }[];
      providerStatus: string;
    }>();
    expect(body.items).toContainEqual(expect.objectContaining({
      id: esportsMatchId,
      status: "running",
      draftFeedCapability: "champion_state",
    }));
    expect(body.items.find((item) => item.id === esportsMatchId)?.opponents[0]?.teamId).toBe(esportsTeamId);
  });

  it("queues a provider discovery when the shared club catalog has no match", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationBId}/esports-teams?query=Uncached%20Club`,
      headers: { authorization: "Bearer owner-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      items: [],
      total: 0,
      discoveryStatus: "queued",
    });
    const requests = await adminDatabase<{ query: string; status: string }[]>`
      select query, status from app.club_discovery_requests
      where organization_id = ${organizationBId}
    `;
    expect(requests).toEqual([{ query: "Uncached Club", status: "queued" }]);
  });
});
