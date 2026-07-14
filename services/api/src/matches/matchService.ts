import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import {
  decodeMatchCursor,
  decodeTimelineEventCursor,
  encodeMatchCursor,
  encodeTimelineEventCursor,
} from "./cursor";
import type { MatchListQuery, TimelineEventListQuery } from "./schemas";

const MAX_MATCH_DATE = new Date("9999-12-31T23:59:59.999Z");

interface MatchSummaryParticipant {
  readonly participantId: number;
  readonly teamId: number;
  readonly championId: number;
  readonly championName: string;
  readonly teamPosition: string;
  readonly player: ProPlayerAttribution | null;
}

interface ProPlayerAttribution {
  readonly playerId: string;
  readonly handle: string;
  readonly role: string | null;
  readonly teamName: string | null;
}

interface MatchSummaryTeam {
  readonly teamId: number;
  readonly win: boolean;
}

interface MatchRow {
  readonly match_id: string;
  readonly regional_route: string;
  readonly data_version: string;
  readonly game_id: string;
  readonly platform_id: string;
  readonly game_creation: Date;
  readonly game_start: Date | null;
  readonly game_end: Date | null;
  readonly game_duration_seconds: number;
  readonly game_mode: string;
  readonly game_type: string;
  readonly game_version: string;
  readonly map_id: number;
  readonly queue_id: number;
  readonly match_sha256: string;
  readonly timeline_sha256: string | null;
  readonly first_ingested_at: Date;
  readonly last_ingested_at: Date;
}

interface MatchListRow extends MatchRow {
  readonly teams: readonly MatchSummaryTeam[];
  readonly participants: readonly MatchSummaryParticipant[];
}

interface TeamRow {
  readonly team_id: number;
  readonly win: boolean;
  readonly bans: readonly {
    readonly championId: number | null;
    readonly pickTurn: number;
    readonly isSkipped: boolean;
  }[];
}

interface TimelineSummaryRow {
  readonly frame_count: string;
  readonly participant_frame_count: string;
  readonly event_count: string;
  readonly first_timestamp_ms: string | null;
  readonly last_timestamp_ms: string | null;
}

interface NormalizationReportRow {
  readonly ingestion_job_id: string;
  readonly status: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly created_at: Date;
}

interface NormalizationCheckRow {
  readonly check_name: string;
  readonly status: string;
  readonly observed: Readonly<Record<string, number | boolean>>;
  readonly expectation: string;
  readonly details: readonly string[];
}

interface ParticipantRow {
  readonly participant_id: number;
  readonly team_id: number;
  readonly champion_id: number;
  readonly champion_name: string;
  readonly team_position: string;
  readonly individual_position: string;
  readonly win: boolean;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly items: readonly number[];
  readonly player_id: string | null;
  readonly player_handle: string | null;
  readonly player_role: string | null;
  readonly player_team_name: string | null;
}

interface TimelineEventRow {
  readonly frame_index: number;
  readonly event_index: number;
  readonly timestamp_ms: string;
  readonly event_type: string;
  readonly participant_id: number | null;
  readonly killer_id: number | null;
  readonly victim_id: number | null;
  readonly creator_id: number | null;
  readonly assisting_participant_ids: readonly number[];
  readonly item_id: number | null;
  readonly before_item_id: number | null;
  readonly after_item_id: number | null;
  readonly skill_slot: number | null;
  readonly level_up_type: string | null;
  readonly killer_team_id: number | null;
  readonly monster_type: string | null;
  readonly monster_sub_type: string | null;
  readonly building_type: string | null;
  readonly tower_type: string | null;
  readonly lane_type: string | null;
  readonly ward_type: string | null;
  readonly position_x: number | null;
  readonly position_y: number | null;
}

export class MatchService {
  constructor(private readonly database: DatabaseClient) {}

  listMatches(
    organizationId: string,
    subject: string,
    query: MatchListQuery,
  ) {
    const cursor = decodeMatchCursor(query.cursor);
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "report:read",
      async (transaction) => {
        const rows = await transaction<MatchListRow[]>`
          select
            m.match_id,
            m.regional_route,
            m.data_version,
            m.game_id,
            m.platform_id,
            m.game_creation,
            m.game_start,
            m.game_end,
            m.game_duration_seconds,
            m.game_mode,
            m.game_type,
            m.game_version,
            m.map_id,
            m.queue_id,
            m.match_sha256,
            m.timeline_sha256,
            m.first_ingested_at,
            m.last_ingested_at,
            coalesce(
              (
                select jsonb_agg(
                  jsonb_build_object(
                    'teamId', t.team_id,
                    'win', t.win
                  ) order by t.team_id
                )
                from riot_match.teams t
                where t.match_id = m.match_id
              ),
              '[]'::jsonb
            ) as teams,
            coalesce(
              (
                select jsonb_agg(
                  jsonb_build_object(
                    'participantId', p.participant_id,
                    'teamId', p.team_id,
                    'championId', p.champion_id,
                    'championName', p.champion_name,
                    'teamPosition', p.team_position,
                    'player', (
                      select jsonb_build_object(
                        'playerId', attributed_players.id::text,
                        'handle', attributed_players.handle,
                        'role', attributed_players.primary_role,
                        'teamName', attributed_teams.name
                      )
                      from app.player_account_match_discoveries discoveries
                      join app.match_ingestion_requests requests
                        on requests.id = discoveries.ingestion_request_id
                        and requests.organization_id = discoveries.organization_id
                      join app.player_accounts accounts
                        on accounts.id = discoveries.player_account_id
                        and accounts.organization_id = discoveries.organization_id
                      join app.players attributed_players
                        on attributed_players.id = accounts.player_id
                        and attributed_players.organization_id = discoveries.organization_id
                      left join app.teams attributed_teams
                        on attributed_teams.id = attributed_players.team_id
                      where discoveries.organization_id = ${organizationId}
                        and requests.match_id = m.match_id
                        and discoveries.participant_id = p.participant_id
                        and accounts.archived_at is null
                        and attributed_players.archived_at is null
                      order by accounts.confidence desc, attributed_players.id
                      limit 1
                    )
                  ) order by p.team_id, p.participant_id
                )
                from riot_match.participants p
                where p.match_id = m.match_id
              ),
              '[]'::jsonb
            ) as participants
          from riot_match.matches m
          where exists (
            select 1
            from app.organization_matches organization_matches
            join app.data_sources sources on sources.id = organization_matches.data_source_id
            where organization_matches.organization_id = ${organizationId}
              and organization_matches.match_id = m.match_id
              and organization_matches.access_expires_at > now()
              and sources.status = 'active'
          )
            and (
            ${cursor === null}
            or (m.game_creation, m.match_id) < (
              ${cursor?.gameCreation ?? MAX_MATCH_DATE},
              ${cursor?.matchId ?? "ZZZZZZZZ_999999999999999999"}
            )
          )
            and (${query.queueId === undefined} or m.queue_id = ${query.queueId ?? -1})
            and (${query.platformId === undefined} or m.platform_id = ${query.platformId ?? ""})
            and (${query.gameMode === undefined} or m.game_mode = ${query.gameMode ?? ""})
            and (${query.dateFrom === undefined} or m.game_creation >= ${query.dateFrom ?? new Date(0)})
            and (
              ${query.dateTo === undefined}
              or m.game_creation <= ${query.dateTo ?? MAX_MATCH_DATE}
            )
            and (
              ${query.championId === undefined}
              or exists (
                select 1
                from riot_match.participants filtered_participant
                where filtered_participant.match_id = m.match_id
                  and filtered_participant.champion_id = ${query.championId ?? 0}
              )
            )
            and (
              ${query.playerId === undefined}
              or exists (
                select 1
                from app.player_accounts attributed_accounts
                join app.player_account_match_discoveries attributions
                  on attributions.organization_id = attributed_accounts.organization_id
                  and attributions.player_account_id = attributed_accounts.id
                join app.organization_matches attributed_matches
                  on attributed_matches.organization_id = attributions.organization_id
                  and attributed_matches.ingestion_request_id = attributions.ingestion_request_id
                  and attributed_matches.match_id = m.match_id
                  and attributed_matches.access_expires_at > now()
                where attributed_accounts.organization_id = ${organizationId}
                  and attributed_accounts.player_id = ${query.playerId ?? "0"}
                  and attributed_accounts.archived_at is null
              )
            )
          order by m.game_creation desc, m.match_id desc
          limit ${query.limit + 1}
        `;

        const hasNextPage = rows.length > query.limit;
        const visibleRows = hasNextPage ? rows.slice(0, query.limit) : rows;
        const lastRow = visibleRows.at(-1);
        return {
          items: visibleRows.map(mapMatchSummary),
          nextCursor: hasNextPage && lastRow
            ? encodeMatchCursor({
                gameCreation: lastRow.game_creation,
                matchId: lastRow.match_id,
              })
            : null,
        };
      },
    );
  }

  getMatch(organizationId: string, subject: string, matchId: string) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "report:read",
      async (transaction) => {
        const matches = await transaction<MatchRow[]>`
          select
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
            match_sha256,
            timeline_sha256,
            first_ingested_at,
            last_ingested_at
          from riot_match.matches
          where match_id = ${matchId}
            and exists (
              select 1
              from app.organization_matches organization_matches
              join app.data_sources sources on sources.id = organization_matches.data_source_id
              where organization_matches.organization_id = ${organizationId}
                and organization_matches.match_id = riot_match.matches.match_id
                and organization_matches.access_expires_at > now()
                and sources.status = 'active'
            )
        `;
        const match = matches[0];
        if (!match) {
          throw new ApiError(404, "MATCH_NOT_FOUND", "The requested match is not available");
        }

        return {
          ...mapMatch(match),
          teams: await listTeams(transaction, matchId),
          participants: await listParticipants(transaction, organizationId, matchId),
          timeline: await getTimelineSummary(transaction, matchId),
          normalizationQuality: await getNormalizationQuality(transaction, matchId),
        };
      },
    );
  }

  listTimelineEvents(
    organizationId: string,
    subject: string,
    matchId: string,
    query: TimelineEventListQuery,
  ) {
    const cursor = decodeTimelineEventCursor(query.cursor);
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "report:read",
      async (transaction) => {
        await requireAuthorizedMatch(transaction, organizationId, matchId);
        const rows = await transaction<TimelineEventRow[]>`
          select
            frame_index,
            event_index,
            timestamp_ms,
            event_type,
            participant_id,
            killer_id,
            victim_id,
            creator_id,
            assisting_participant_ids,
            item_id,
            before_item_id,
            after_item_id,
            skill_slot,
            level_up_type,
            killer_team_id,
            monster_type,
            monster_sub_type,
            building_type,
            tower_type,
            lane_type,
            ward_type,
            position_x,
            position_y
          from riot_match.timeline_events
          where match_id = ${matchId}
            and (
              ${cursor === null}
              or (frame_index, event_index) > (
                ${cursor?.frameIndex ?? -1},
                ${cursor?.eventIndex ?? -1}
              )
            )
            and (${query.eventType === undefined} or event_type = ${query.eventType ?? ""})
            and (
              ${query.participantId === undefined}
              or participant_id = ${query.participantId ?? 0}
            )
            and (${!query.itemOnly} or item_id is not null)
            and (
              ${query.timestampFrom === undefined}
              or timestamp_ms >= ${query.timestampFrom ?? 0}
            )
            and (
              ${query.timestampTo === undefined}
              or timestamp_ms <= ${query.timestampTo ?? Number.MAX_SAFE_INTEGER}
            )
          order by frame_index, event_index
          limit ${query.limit + 1}
        `;
        const hasNextPage = rows.length > query.limit;
        const visibleRows = hasNextPage ? rows.slice(0, query.limit) : rows;
        const lastRow = visibleRows.at(-1);
        return {
          items: visibleRows.map(mapTimelineEvent),
          nextCursor: hasNextPage && lastRow
            ? encodeTimelineEventCursor({
                frameIndex: lastRow.frame_index,
                eventIndex: lastRow.event_index,
              })
            : null,
        };
      },
    );
  }
}

async function requireAuthorizedMatch(
  transaction: TenantTransaction,
  organizationId: string,
  matchId: string,
): Promise<void> {
  const rows = await transaction<{ readonly exists: boolean }[]>`
    select exists(
      select 1
      from riot_match.matches matches
      join app.organization_matches organization_matches on organization_matches.match_id = matches.match_id
      join app.data_sources sources on sources.id = organization_matches.data_source_id
      where matches.match_id = ${matchId}
        and organization_matches.organization_id = ${organizationId}
        and organization_matches.access_expires_at > now()
        and sources.status = 'active'
    ) as exists
  `;
  if (!rows[0]?.exists) {
    throw new ApiError(404, "MATCH_NOT_FOUND", "The requested match is not available");
  }
}

async function listTeams(transaction: TenantTransaction, matchId: string) {
  const rows = await transaction<TeamRow[]>`
    select
      teams.team_id,
      teams.win,
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'championId', draft_bans.champion_id,
              'pickTurn', draft_bans.pick_turn,
              'isSkipped', draft_bans.is_skipped
            ) order by draft_bans.pick_turn
          )
          from riot_match.draft_bans
          where draft_bans.match_id = teams.match_id
            and draft_bans.team_id = teams.team_id
        ),
        '[]'::jsonb
      ) as bans
    from riot_match.teams
    where teams.match_id = ${matchId}
    order by teams.team_id
  `;
  return rows.map((row) => ({
    teamId: row.team_id,
    win: row.win,
    bans: row.bans,
  }));
}

async function getTimelineSummary(transaction: TenantTransaction, matchId: string) {
  const rows = await transaction<TimelineSummaryRow[]>`
    select
      count(*) as frame_count,
      min(timestamp_ms) as first_timestamp_ms,
      max(timestamp_ms) as last_timestamp_ms,
      (
        select count(*)
        from riot_match.participant_frames
        where participant_frames.match_id = ${matchId}
      ) as participant_frame_count,
      (
        select count(*)
        from riot_match.timeline_events
        where timeline_events.match_id = ${matchId}
      ) as event_count
    from riot_match.timeline_frames
    where timeline_frames.match_id = ${matchId}
  `;
  const row = rows[0];
  const firstTimestamp = row?.first_timestamp_ms;
  const lastTimestamp = row?.last_timestamp_ms;
  return {
    frameCount: Number(row?.frame_count ?? 0),
    participantFrameCount: Number(row?.participant_frame_count ?? 0),
    eventCount: Number(row?.event_count ?? 0),
    firstTimestampMs: firstTimestamp === null || firstTimestamp === undefined
      ? null
      : Number(firstTimestamp),
    lastTimestampMs: lastTimestamp === null || lastTimestamp === undefined
      ? null
      : Number(lastTimestamp),
  };
}

async function getNormalizationQuality(transaction: TenantTransaction, matchId: string) {
  const reports = await transaction<NormalizationReportRow[]>`
    select ingestion_job_id, status, counts, created_at
    from riot_match.normalization_reports
    where match_id = ${matchId}
    order by created_at desc, ingestion_job_id desc
    limit 1
  `;
  const report = reports[0];
  if (!report) return null;
  const checks = await transaction<NormalizationCheckRow[]>`
    select check_name, status, observed, expectation, details
    from riot_match.normalization_checks
    where ingestion_job_id = ${report.ingestion_job_id}
    order by check_name
  `;
  return {
    status: report.status,
    counts: report.counts,
    checks: checks.map((check) => ({
      name: check.check_name,
      status: check.status,
      observed: check.observed,
      expectation: check.expectation,
      details: check.details,
    })),
    evaluatedAt: report.created_at.toISOString(),
  };
}

function mapTimelineEvent(row: TimelineEventRow) {
  return {
    frameIndex: row.frame_index,
    eventIndex: row.event_index,
    timestampMs: Number(row.timestamp_ms),
    eventType: row.event_type,
    participantId: row.participant_id,
    killerId: row.killer_id,
    victimId: row.victim_id,
    creatorId: row.creator_id,
    assistingParticipantIds: row.assisting_participant_ids,
    itemId: row.item_id,
    beforeItemId: row.before_item_id,
    afterItemId: row.after_item_id,
    skillSlot: row.skill_slot,
    levelUpType: row.level_up_type,
    killerTeamId: row.killer_team_id,
    monsterType: row.monster_type,
    monsterSubType: row.monster_sub_type,
    buildingType: row.building_type,
    towerType: row.tower_type,
    laneType: row.lane_type,
    wardType: row.ward_type,
    position: row.position_x === null || row.position_y === null
      ? null
      : { x: row.position_x, y: row.position_y },
  };
}

async function listParticipants(
  transaction: TenantTransaction,
  organizationId: string,
  matchId: string,
) {
  const rows = await transaction<ParticipantRow[]>`
    select
      participants.participant_id,
      participants.team_id,
      participants.champion_id,
      participants.champion_name,
      participants.team_position,
      participants.individual_position,
      participants.win,
      participants.kills,
      participants.deaths,
      participants.assists,
      participants.items,
      attributed.player_id,
      attributed.player_handle,
      attributed.player_role,
      attributed.player_team_name
    from riot_match.participants participants
    left join lateral (
      select
        players.id::text as player_id,
        players.handle as player_handle,
        players.primary_role as player_role,
        teams.name as player_team_name
      from app.player_account_match_discoveries discoveries
      join app.match_ingestion_requests requests
        on requests.id = discoveries.ingestion_request_id
        and requests.organization_id = discoveries.organization_id
      join app.player_accounts accounts
        on accounts.id = discoveries.player_account_id
        and accounts.organization_id = discoveries.organization_id
      join app.players players
        on players.id = accounts.player_id
        and players.organization_id = discoveries.organization_id
      left join app.teams teams on teams.id = players.team_id
      where discoveries.organization_id = ${organizationId}
        and requests.match_id = participants.match_id
        and discoveries.participant_id = participants.participant_id
        and accounts.archived_at is null
        and players.archived_at is null
      order by accounts.confidence desc, players.id
      limit 1
    ) attributed on true
    where participants.match_id = ${matchId}
    order by participants.team_id, participants.participant_id
  `;
  return rows.map((row) => ({
    participantId: row.participant_id,
    teamId: row.team_id,
    championId: row.champion_id,
    championName: row.champion_name,
    teamPosition: row.team_position,
    individualPosition: row.individual_position,
    win: row.win,
    kills: row.kills,
    deaths: row.deaths,
    assists: row.assists,
    items: row.items,
    player: row.player_id && row.player_handle
      ? {
          playerId: row.player_id,
          handle: row.player_handle,
          role: row.player_role,
          teamName: row.player_team_name,
        }
      : null,
  }));
}

function mapMatchSummary(row: MatchListRow) {
  return {
    ...mapMatch(row),
    teams: row.teams,
    participants: row.participants,
  };
}

function mapMatch(row: MatchRow) {
  return {
    matchId: row.match_id,
    regionalRoute: row.regional_route,
    dataVersion: row.data_version,
    gameId: row.game_id,
    platformId: row.platform_id,
    gameCreation: row.game_creation.toISOString(),
    gameStart: row.game_start?.toISOString() ?? null,
    gameEnd: row.game_end?.toISOString() ?? null,
    gameDurationSeconds: row.game_duration_seconds,
    gameMode: row.game_mode,
    gameType: row.game_type,
    gameVersion: row.game_version,
    mapId: row.map_id,
    queueId: row.queue_id,
    provenance: {
      matchSha256: row.match_sha256,
      timelineSha256: row.timeline_sha256,
      firstIngestedAt: row.first_ingested_at.toISOString(),
      lastIngestedAt: row.last_ingested_at.toISOString(),
    },
  };
}
