import { createHash, randomInt, randomUUID } from "node:crypto";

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

integrationDescribe("authenticated curated Match-V5 API", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;
  let otherOrganizationId: string;
  let dataSourceId: string;
  let ingestionRequestId: string;
  let ingestionJobId: string;
  let matchDocumentId: string;
  let timelineDocumentId: string;
  let attributedPlayerId: string;
  let unattributedPlayerId: string;
  const matchId = `EUW1_${randomInt(7_000_000_000, 7_999_999_999)}`;
  const matchSha = createHash("sha256").update(`match-${randomUUID()}`).digest("hex");
  const timelineSha = createHash("sha256").update(`timeline-${randomUUID()}`).digest("hex");
  const privatePuuid = `private-puuid-${randomUUID()}`;

  const identityVerifier: IdentityVerifier = {
    verify: (token) => {
      if (token === "match-member-token") {
        return Promise.resolve({ subject: "match-member", issuer: "integration-test" });
      }
      if (token === "match-outsider-token") {
        return Promise.resolve({ subject: "match-outsider", issuer: "integration-test" });
      }
      return Promise.reject(new Error("invalid test token"));
    },
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const suffix = randomUUID().slice(0, 8);

    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Match Integration', ${`match-integration-${suffix}`})
      returning id
    `;
    organizationId = organizations[0]!.id;
    const otherOrganizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Match Isolation', ${`match-isolation-${suffix}`})
      returning id
    `;
    otherOrganizationId = otherOrganizations[0]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values
        (${organizationId}, 'match-member', 'analyst'),
        (${otherOrganizationId}, 'match-member', 'analyst')
    `;

    const jobs = await adminDatabase<{ id: string }[]>`
      insert into riot_match.ingestion_jobs (
        regional_route,
        match_id,
        status,
        started_at,
        finished_at
      ) values ('europe', ${matchId}, 'completed', now(), now())
      returning id
    `;
    ingestionJobId = jobs[0]!.id;

    const matchDocuments = await adminDatabase<{ id: string }[]>`
      insert into riot_match_private.source_documents (
        document_type,
        sha256,
        byte_size,
        payload,
        first_source_url,
        first_fetched_at
      ) values (
        'match',
        ${matchSha},
        128,
        ${adminDatabase.json({
          metadata: { participants: [privatePuuid] },
          info: { tournamentCode: "PRIVATE-TOURNAMENT-CODE" },
        })},
        ${`https://europe.api.riotgames.com/lol/match/v5/matches/${matchId}`},
        now()
      )
      returning id
    `;
    matchDocumentId = matchDocuments[0]!.id;
    const timelineDocuments = await adminDatabase<{ id: string }[]>`
      insert into riot_match_private.source_documents (
        document_type,
        sha256,
        byte_size,
        payload,
        first_source_url,
        first_fetched_at
      ) values (
        'timeline',
        ${timelineSha},
        128,
        ${adminDatabase.json({ metadata: { participants: [privatePuuid] } })},
        ${`https://europe.api.riotgames.com/lol/match/v5/matches/${matchId}/timeline`},
        now()
      )
      returning id
    `;
    timelineDocumentId = timelineDocuments[0]!.id;

    await adminDatabase`
      insert into riot_match_private.job_documents (
        ingestion_job_id,
        document_type,
        source_document_id,
        source_url,
        fetched_at
      ) values
        (
          ${ingestionJobId},
          'match',
          ${matchDocumentId},
          ${`https://europe.api.riotgames.com/lol/match/v5/matches/${matchId}`},
          now()
        ),
        (
          ${ingestionJobId},
          'timeline',
          ${timelineDocumentId},
          ${`https://europe.api.riotgames.com/lol/match/v5/matches/${matchId}/timeline`},
          now()
        )
    `;

    await adminDatabase`
      insert into riot_match.matches (
        match_id,
        regional_route,
        data_version,
        game_id,
        platform_id,
        game_creation,
        game_start,
        game_end,
        game_duration_seconds,
        game_mode,
        game_type,
        game_version,
        map_id,
        queue_id,
        match_document_id,
        timeline_document_id,
        match_sha256,
        timeline_sha256,
        first_ingested_at,
        last_ingested_at,
        last_ingestion_job_id
      ) values (
        ${matchId},
        'europe',
        '2',
        7999999999,
        'EUW1',
        '2026-07-10T20:00:00.000Z',
        '2026-07-10T20:00:10.000Z',
        '2026-07-10T20:20:10.000Z',
        1200,
        'ARAM',
        'MATCHED_GAME',
        '16.13.1.1234567',
        12,
        450,
        ${matchDocumentId},
        ${timelineDocumentId},
        ${matchSha},
        ${timelineSha},
        now(),
        now(),
        ${ingestionJobId}
      )
    `;
    await adminDatabase`
      insert into riot_match.teams (match_id, team_id, win)
      values
        (${matchId}, 100, true),
        (${matchId}, 200, false)
    `;
    await adminDatabase`
      insert into riot_match.draft_bans (
        match_id,
        team_id,
        pick_turn,
        champion_id,
        is_skipped
      ) values
        (${matchId}, 100, 1, 1, false),
        (${matchId}, 200, 2, 2, false)
    `;
    await adminDatabase`
      insert into riot_match.participants (
        match_id,
        participant_id,
        team_id,
        champion_id,
        champion_name,
        team_position,
        individual_position,
        win,
        kills,
        deaths,
        assists,
        items
      ) values
        (
          ${matchId}, 1, 100, 266, 'Aatrox', '', '', true, 12, 6, 18,
          array[3071, 3047, 3053, 3065, 0, 0, 2052]::integer[]
        ),
        (
          ${matchId}, 2, 200, 103, 'Ahri', '', '', false, 8, 10, 12,
          array[6655, 3020, 3089, 3135, 0, 0, 2052]::integer[]
        )
    `;
    await adminDatabase`
      insert into riot_match.timeline_frames (match_id, frame_index, timestamp_ms)
      values (${matchId}, 0, 0), (${matchId}, 1, 60000)
    `;
    await adminDatabase`
      insert into riot_match.participant_frames (
        match_id,
        frame_index,
        participant_id,
        level,
        xp,
        total_gold,
        current_gold,
        minions_killed,
        jungle_minions_killed,
        position_x,
        position_y
      ) values
        (${matchId}, 0, 1, 1, 0, 500, 500, 0, 0, 500, 500),
        (${matchId}, 1, 1, 2, 280, 850, 0, 5, 0, 7000, 7000)
    `;
    await adminDatabase`
      insert into riot_match.timeline_events (
        match_id,
        frame_index,
        event_index,
        timestamp_ms,
        event_type,
        participant_id,
        killer_id,
        victim_id,
        assisting_participant_ids,
        item_id,
        skill_slot,
        level_up_type,
        position_x,
        position_y
      ) values
        (
          ${matchId}, 0, 0, 100, 'ITEM_PURCHASED', 1, null, null,
          '{}'::integer[], 1001, null, null, null, null
        ),
        (
          ${matchId}, 0, 1, 30000, 'CHAMPION_KILL', null, 1, 2,
          '{}'::integer[], null, null, null, 7500, 7500
        ),
        (
          ${matchId}, 1, 0, 55000, 'SKILL_LEVEL_UP', 1, null, null,
          '{}'::integer[], null, 1, 'NORMAL', null, null
        )
    `;
    await adminDatabase`
      insert into riot_match.normalization_reports (
        ingestion_job_id,
        match_id,
        status,
        counts
      ) values (
        ${ingestionJobId},
        ${matchId},
        'warning',
        ${adminDatabase.json({
          draftBans: 2,
          frames: 2,
          participantFrames: 2,
          events: 3,
        })}
      )
    `;
    await adminDatabase`
      insert into riot_match.normalization_checks (
        ingestion_job_id,
        check_name,
        status,
        observed,
        expectation,
        details
      ) values
        (
          ${ingestionJobId},
          'timeline_present',
          'passed',
          ${adminDatabase.json({ frameCount: 2 })},
          'at least one timeline frame is present',
          '[]'::jsonb
        ),
        (
          ${ingestionJobId},
          'participant_frame_coverage',
          'warning',
          ${adminDatabase.json({ ratio: 0.1 })},
          'participant frame coverage is at least 95%',
          ${adminDatabase.json(["Participant frame coverage is below 95%."])}
        )
    `;

    const dataSources = await adminDatabase<{ id: string }[]>`
      insert into app.data_sources (
        organization_id, name, authorization_basis, authorization_reference,
        purpose, retention_days, status, created_by_subject, reviewed_by_subject, reviewed_at
      ) values (
        ${organizationId}, 'Integration Riot source', 'organization_owned',
        'integration-fixture', 'Verify tenant-scoped match access', 365, 'active',
        'match-member', 'match-member', now()
      ) returning id
    `;
    dataSourceId = dataSources[0]!.id;
    const requests = await adminDatabase<{ id: string }[]>`
      insert into app.match_ingestion_requests (
        organization_id, data_source_id, regional_route, match_id, status,
        requested_by_subject, ingestion_job_id, started_at, finished_at
      ) values (
        ${organizationId}, ${dataSourceId}, 'europe', ${matchId}, 'completed',
        'match-member', ${ingestionJobId}, now(), now()
      ) returning id
    `;
    ingestionRequestId = requests[0]!.id;
    await adminDatabase`
      insert into app.organization_matches (
        organization_id, match_id, data_source_id, ingestion_request_id, access_expires_at
      ) values (
        ${organizationId}, ${matchId}, ${dataSourceId}, ${ingestionRequestId}, now() + interval '365 days'
      )
    `;
    const players = await adminDatabase<{ id: string }[]>`
      insert into app.players (organization_id, handle, primary_role)
      values
        (${organizationId}, ${`Attributed-${suffix}`}, 'MID'),
        (${organizationId}, ${`Unattributed-${suffix}`}, 'TOP')
      returning id
    `;
    attributedPlayerId = players[0]!.id;
    unattributedPlayerId = players[1]!.id;
    const accounts = await adminDatabase<{ id: string }[]>`
      insert into app.player_accounts (
        organization_id, player_id, platform_region, game_name, tag_line,
        puuid, account_type, status, confidence, source_type
      ) values (
        ${organizationId}, ${attributedPlayerId}, 'EUW1', 'Attributed', 'TEST',
        ${`puuid-${randomUUID()}`}, 'soloq', 'verified', 1, 'organization'
      ) returning id
    `;
    await adminDatabase`
      insert into app.player_account_match_discoveries (
        organization_id, player_account_id, ingestion_request_id, participant_id
      ) values (${organizationId}, ${accounts[0]!.id}, ${ingestionRequestId}, 1)
    `;

    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await (app as typeof app | undefined)?.close();
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await adminDatabase`delete from app.organizations where id = ${otherOrganizationId}`;
    await adminDatabase`delete from riot_match.matches where match_id = ${matchId}`;
    await adminDatabase`delete from riot_match.ingestion_jobs where id = ${ingestionJobId}`;
    await adminDatabase`
      delete from riot_match_private.source_documents
      where id in (${matchDocumentId}, ${timelineDocumentId})
    `;
    await Promise.all([
      runtimeDatabase.end({ timeout: 5 }),
      adminDatabase.end({ timeout: 5 }),
    ]);
  });

  it("requires authentication and organization membership", async () => {
    const path = `/v1/organizations/${organizationId}/matches`;
    const anonymous = await app.inject({ method: "GET", url: path });
    const outsider = await app.inject({
      method: "GET",
      url: path,
      headers: { authorization: "Bearer match-outsider-token" },
    });

    expect(anonymous.statusCode).toBe(401);
    expect(outsider.statusCode).toBe(403);
  });

  it("filters curated matches without exposing private identity", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?queueId=450&platformId=EUW1&gameMode=ARAM&championId=266&dateFrom=2026-07-01T00%3A00%3A00.000Z`,
      headers: { authorization: "Bearer match-member-token" },
    });
    const body = response.json<{
      items: { matchId: string; teams: unknown[]; participants: { player: { playerId: string; handle: string; role: string | null } | null }[] }[];
      nextCursor: string | null;
    }>();

    expect(response.statusCode).toBe(200);
    expect(body.items).toEqual([
      expect.objectContaining({
        matchId,
        queueId: 450,
        gameMode: "ARAM",
        teams: [
          { teamId: 100, win: true },
          { teamId: 200, win: false },
        ],
      }),
    ]);
    expect(JSON.stringify(body)).not.toContain(privatePuuid);
    expect(JSON.stringify(body)).not.toContain("PRIVATE-TOURNAMENT-CODE");
    expect(JSON.stringify(body).toLowerCase()).not.toContain("puuid");
    expect(body.items[0]?.participants[0]?.player).toMatchObject({
      playerId: attributedPlayerId,
      role: "MID",
    });
    expect(body.items[0]?.participants[0]?.player?.handle).toMatch(/^Attributed-/);

    const noMatch = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?championId=999999`,
      headers: { authorization: "Bearer match-member-token" },
    });
    expect(noMatch.json<{ items: unknown[] }>().items).toEqual([]);
  });

  it("filters authorized matches by private player attribution", async () => {
    const headers = { authorization: "Bearer match-member-token" };
    const attributed = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?playerId=${attributedPlayerId}`,
      headers,
    });
    const unattributed = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?playerId=${unattributedPlayerId}`,
      headers,
    });

    expect(attributed.statusCode).toBe(200);
    expect(attributed.json<{ items: { matchId: string }[] }>().items.map((item) => item.matchId)).toContain(matchId);
    expect(unattributed.json<{ items: unknown[] }>().items).toEqual([]);
  });

  it("does not expose a globally curated match to another member organization", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${otherOrganizationId}/matches`,
      headers: { authorization: "Bearer match-member-token" },
    });
    const detail = await app.inject({
      method: "GET",
      url: `/v1/organizations/${otherOrganizationId}/matches/${matchId}`,
      headers: { authorization: "Bearer match-member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: unknown[] }>().items).toEqual([]);
    expect(detail.statusCode).toBe(404);
    expect(detail.json()).toMatchObject({ code: "MATCH_NOT_FOUND" });
  });

  it("returns source-backed match detail without raw account fields", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches/${matchId}`,
      headers: { authorization: "Bearer match-member-token" },
    });
    const body = response.json<{
      matchId: string;
      teams: { bans: { championId: number }[] }[];
      participants: { championId: number; kills: number; items: number[]; player: unknown }[];
      provenance: { matchSha256: string; timelineSha256: string };
      timeline: { frameCount: number; eventCount: number };
      normalizationQuality: { status: string; counts: { events: number }; checks: unknown[] };
    }>();

    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({
      matchId,
      teams: [{ bans: [{ championId: 1 }] }, { bans: [{ championId: 2 }] }],
      participants: [
        { championId: 266, kills: 12 },
        { championId: 103, kills: 8 },
      ],
      provenance: { matchSha256: matchSha, timelineSha256: timelineSha },
      timeline: { frameCount: 2, participantFrameCount: 2, eventCount: 3 },
      normalizationQuality: {
        status: "warning",
        counts: { events: 3, frames: 2 },
        checks: [
          { name: "participant_frame_coverage", status: "warning" },
          { name: "timeline_present", status: "passed" },
        ],
      },
    });
    expect(body.participants[0]?.items).toHaveLength(7);
    expect(body.participants[0]?.player).toMatchObject({
      playerId: attributedPlayerId,
      role: "MID",
    });
    expect(JSON.stringify(body)).not.toContain(privatePuuid);
    expect(JSON.stringify(body).toLowerCase()).not.toContain("puuid");
  });

  it("cursor-paginates and filters allowlisted timeline events", async () => {
    const headers = { authorization: "Bearer match-member-token" };
    const base = `/v1/organizations/${organizationId}/matches/${matchId}/timeline/events`;
    const first = await app.inject({ method: "GET", url: `${base}?limit=1`, headers });
    const firstBody = first.json<{
      items: { eventType: string; itemId: number | null; payload?: unknown }[];
      nextCursor: string | null;
    }>();

    expect(first.statusCode).toBe(200);
    expect(firstBody.items).toEqual([
      expect.objectContaining({ eventType: "ITEM_PURCHASED", itemId: 1001 }),
    ]);
    expect(firstBody.items[0]).not.toHaveProperty("payload");
    expect(firstBody.nextCursor).not.toBeNull();

    const second = await app.inject({
      method: "GET",
      url: `${base}?limit=1&cursor=${firstBody.nextCursor}`,
      headers,
    });
    expect(second.json<{ items: { eventType: string }[] }>().items[0]).toMatchObject({
      eventType: "CHAMPION_KILL",
    });

    const filtered = await app.inject({
      method: "GET",
      url: `${base}?eventType=SKILL_LEVEL_UP&participantId=1&timestampFrom=50000`,
      headers,
    });
    expect(filtered.json<{ items: { eventType: string; skillSlot: number }[] }>().items).toEqual([
      expect.objectContaining({ eventType: "SKILL_LEVEL_UP", skillSlot: 1 }),
    ]);

    const items = await app.inject({
      method: "GET",
      url: `${base}?itemOnly=true`,
      headers,
    });
    expect(items.json<{ items: { itemId: number }[] }>().items).toEqual([
      expect.objectContaining({ itemId: 1001 }),
    ]);
    expect(JSON.stringify([firstBody, filtered.json(), items.json()]).toLowerCase())
      .not.toContain("puuid");
  });

  it("normalizes unavailable matches and invalid list input", async () => {
    const headers = { authorization: "Bearer match-member-token" };
    const missing = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches/EUW1_1`,
      headers,
    });
    const invalidCursor = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?cursor=invalid`,
      headers,
    });
    const reversedRange = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/matches?dateFrom=2026-08-01T00%3A00%3A00.000Z&dateTo=2026-07-01T00%3A00%3A00.000Z`,
      headers,
    });

    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: "MATCH_NOT_FOUND" });
    expect(invalidCursor.statusCode).toBe(400);
    expect(invalidCursor.json()).toMatchObject({ code: "INVALID_CURSOR" });
    expect(reversedRange.statusCode).toBe(400);
    expect(reversedRange.json()).toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
