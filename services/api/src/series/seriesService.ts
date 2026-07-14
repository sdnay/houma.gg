import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import type { CreateSeriesInput, RecordSeriesResultInput } from "./schemas";

interface SeriesRow {
  readonly id: string;
  readonly name: string;
  readonly patch: string;
  readonly series_format: "BO3" | "BO5";
  readonly ruleset: "full_fearless_global_v1";
  readonly team_a_id: string | null;
  readonly team_a_name: string;
  readonly team_b_id: string | null;
  readonly team_b_name: string;
  readonly status: "active" | "completed" | "archived";
  readonly revision: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface ConsumedChampionRow {
  readonly champion_id: number;
  readonly first_game: number;
  readonly picked_by_side: "blue" | "red";
}

interface SeriesGameRow {
  readonly session_id: string;
  readonly game_number: number;
  readonly status: string;
  readonly pick_count: number;
}

interface SeriesResultRow {
  readonly draft_session_id: string;
  readonly game_number: number;
  readonly winner_team: "team_a" | "team_b";
  readonly recorded_at: Date;
}

export class SeriesService {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string, subject: string, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:read", async (transaction) => {
      const rows = await transaction<SeriesRow[]>`
        select id, name, patch, series_format, ruleset, team_a_id, team_a_name,
          team_b_id, team_b_name, status, revision, created_at, updated_at
        from app.draft_series
        where organization_id = ${organizationId} and archived_at is null
        order by updated_at desc, id desc
        limit ${limit}
      `;
      return { items: rows.map(mapSeries) };
    });
  }

  async create(organizationId: string, subject: string, input: CreateSeriesInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      await requireTeams(transaction, organizationId, [input.teamAId, input.teamBId]);
      const rows = await transaction<SeriesRow[]>`
        insert into app.draft_series (
          organization_id, name, patch, series_format, ruleset,
          team_a_id, team_a_name, team_b_id, team_b_name,
          created_by_subject, updated_by_subject
        ) values (
          ${organizationId}, ${input.name}, ${input.patch}, ${input.seriesFormat}, ${input.ruleset},
          ${input.teamAId ?? null}, ${input.teamAName}, ${input.teamBId ?? null}, ${input.teamBName},
          ${subject}, ${subject}
        ) returning id, name, patch, series_format, ruleset, team_a_id, team_a_name,
          team_b_id, team_b_name, status, revision, created_at, updated_at
      `;
      const series = rows[0];
      if (!series) throw new ApiError(500, "DRAFT_SERIES_CREATE_FAILED", "The draft series could not be created");
      await transaction`
        insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
        values (${organizationId}, ${subject}, 'draft_series.created', 'draft_series', ${series.id}, ${transaction.json({
          patch: series.patch,
          seriesFormat: series.series_format,
          ruleset: series.ruleset,
        })})
      `;
      return mapSeries(series);
    });
  }

  async capital(organizationId: string, subject: string, seriesId: string, beforeGame: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:read", async (transaction) => {
      const series = await loadSeries(transaction, organizationId, seriesId);
      const maxGames = series.series_format === "BO3" ? 3 : 5;
      if (beforeGame > maxGames) {
        throw new ApiError(400, "GAME_OUTSIDE_SERIES", "The requested game exceeds the series format");
      }
      const consumed = await transaction<ConsumedChampionRow[]>`
        select distinct on (actions.champion_id)
          actions.champion_id,
          sessions.game_number as first_game,
          actions.side as picked_by_side
        from app.draft_sessions sessions
        join app.draft_actions actions
          on actions.organization_id = sessions.organization_id
         and actions.draft_session_id = sessions.id
         and actions.reverted_at is null
         and actions.action_type = 'pick'
        where sessions.organization_id = ${organizationId}
          and sessions.series_id = ${seriesId}
          and sessions.game_number < ${beforeGame}
          and sessions.status = 'completed'
          and sessions.archived_at is null
        order by actions.champion_id, sessions.game_number, actions.sequence
      `;
      const games = await transaction<SeriesGameRow[]>`
        select sessions.id as session_id, sessions.game_number, sessions.status,
          count(actions.id) filter (where actions.action_type = 'pick')::integer as pick_count
        from app.draft_sessions sessions
        left join app.draft_actions actions
          on actions.organization_id = sessions.organization_id
         and actions.draft_session_id = sessions.id
         and actions.reverted_at is null
        where sessions.organization_id = ${organizationId}
          and sessions.series_id = ${seriesId}
          and sessions.archived_at is null
        group by sessions.id, sessions.game_number, sessions.status
        order by sessions.game_number
      `;
      const universe = await transaction<{ count: number }[]>`
        select count(*)::integer as count from riot_static.champions
      `;
      const championUniverseSize = universe[0]?.count ?? 0;
      const results = await transaction<SeriesResultRow[]>`
        select draft_session_id, game_number, winner_team, recorded_at
        from app.draft_series_game_results
        where organization_id = ${organizationId} and draft_series_id = ${seriesId}
        order by game_number
      `;
      return {
        series: mapSeries(series),
        beforeGame,
        rules: {
          ruleset: series.ruleset,
          globalForBothTeams: true,
          consumedFrom: "completed_previous_game_picks" as const,
          standardBansPerGame: 10,
        },
        championUniverseSize,
        consumedChampionCount: consumed.length,
        remainingChampionCount: Math.max(0, championUniverseSize - consumed.length),
        score: {
          teamA: results.filter((result) => result.winner_team === "team_a").length,
          teamB: results.filter((result) => result.winner_team === "team_b").length,
        },
        results: results.map((result) => ({
          draftSessionId: result.draft_session_id,
          gameNumber: result.game_number,
          winnerTeam: result.winner_team,
          recordedAt: result.recorded_at.toISOString(),
        })),
        consumedChampions: consumed.map((row) => ({
          championId: row.champion_id,
          firstGame: row.first_game,
          pickedBySide: row.picked_by_side,
        })),
        games: games.map((game) => ({
          sessionId: game.session_id,
          gameNumber: game.game_number,
          status: game.status,
          pickCount: game.pick_count,
        })),
      };
    });
  }

  async recordResult(
    organizationId: string,
    subject: string,
    seriesId: string,
    input: RecordSeriesResultInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      const series = await loadSeries(transaction, organizationId, seriesId);
      if (series.status !== "active") throw new ApiError(409, "DRAFT_SERIES_LOCKED", "Only an active series accepts game results");
      const maxGames = series.series_format === "BO3" ? 3 : 5;
      if (input.gameNumber > maxGames) throw new ApiError(400, "GAME_OUTSIDE_SERIES", "The result exceeds the series format");
      const sessions = await transaction<{ id: string; game_number: number; status: string }[]>`
        select id, game_number, status
        from app.draft_sessions
        where organization_id = ${organizationId} and id = ${input.draftSessionId}
          and series_id = ${seriesId} and archived_at is null
      `;
      const session = sessions[0];
      if (!session || session.game_number !== input.gameNumber) {
        throw new ApiError(400, "SERIES_RESULT_SESSION_MISMATCH", "The draft session does not match this series game");
      }
      if (session.status !== "completed") {
        throw new ApiError(409, "SERIES_RESULT_DRAFT_INCOMPLETE", "The game draft must be completed before recording its result");
      }
      const existing = await transaction<SeriesResultRow[]>`
        select draft_session_id, game_number, winner_team, recorded_at
        from app.draft_series_game_results
        where organization_id = ${organizationId} and draft_series_id = ${seriesId}
        order by game_number
      `;
      if (existing.some((result) => result.game_number === input.gameNumber)) {
        throw new ApiError(409, "SERIES_RESULT_ALREADY_RECORDED", "This game already has an immutable result");
      }
      if (input.gameNumber !== existing.length + 1) {
        throw new ApiError(409, "SERIES_RESULT_ORDER_INVALID", "Series results must be recorded in game order");
      }
      const inserted = await transaction<SeriesResultRow[]>`
        insert into app.draft_series_game_results (
          organization_id, draft_series_id, draft_session_id, game_number,
          winner_team, recorded_by_subject
        ) values (
          ${organizationId}, ${seriesId}, ${input.draftSessionId}, ${input.gameNumber},
          ${input.winnerTeam}, ${subject}
        ) returning draft_session_id, game_number, winner_team, recorded_at
      `;
      const results = [...existing, inserted[0]!];
      const teamAWins = results.filter((result) => result.winner_team === "team_a").length;
      const teamBWins = results.filter((result) => result.winner_team === "team_b").length;
      const targetWins = series.series_format === "BO3" ? 2 : 3;
      const completed = teamAWins === targetWins || teamBWins === targetWins;
      if (completed) {
        await transaction`
          update app.draft_series
          set status = 'completed', revision = revision + 1, updated_by_subject = ${subject}
          where organization_id = ${organizationId} and id = ${seriesId}
        `;
      }
      await transaction`
        insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
        values (${organizationId}, ${subject}, 'draft_series.result_recorded', 'draft_series', ${seriesId}, ${transaction.json({
          draftSessionId: input.draftSessionId,
          gameNumber: input.gameNumber,
          winnerTeam: input.winnerTeam,
          seriesCompleted: completed,
        })})
      `;
      return {
        seriesId,
        format: series.series_format,
        targetWins,
        score: { teamA: teamAWins, teamB: teamBWins },
        status: completed ? "completed" as const : "active" as const,
        winnerTeam: teamAWins === targetWins ? "team_a" as const : teamBWins === targetWins ? "team_b" as const : null,
        results: results.map((result) => ({
          draftSessionId: result.draft_session_id,
          gameNumber: result.game_number,
          winnerTeam: result.winner_team,
          recordedAt: result.recorded_at.toISOString(),
        })),
      };
    });
  }
}

export async function loadSeries(transaction: TenantTransaction, organizationId: string, seriesId: string): Promise<SeriesRow> {
  const rows = await transaction<SeriesRow[]>`
    select id, name, patch, series_format, ruleset, team_a_id, team_a_name,
      team_b_id, team_b_name, status, revision, created_at, updated_at
    from app.draft_series
    where organization_id = ${organizationId} and id = ${seriesId} and archived_at is null
  `;
  const series = rows[0];
  if (!series) throw new ApiError(404, "DRAFT_SERIES_NOT_FOUND", "The draft series does not exist");
  return series;
}

function mapSeries(row: SeriesRow) {
  return {
    id: row.id,
    name: row.name,
    patch: row.patch,
    seriesFormat: row.series_format,
    ruleset: row.ruleset,
    teamA: { id: row.team_a_id, name: row.team_a_name },
    teamB: { id: row.team_b_id, name: row.team_b_name },
    status: row.status,
    revision: row.revision,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function requireTeams(transaction: TenantTransaction, organizationId: string, teamIds: readonly (string | null | undefined)[]) {
  for (const teamId of new Set(teamIds.filter((id): id is string => Boolean(id)))) {
    const rows = await transaction<{ id: string }[]>`
      select id from app.teams where organization_id = ${organizationId} and id = ${teamId} and archived_at is null
    `;
    if (!rows[0]) throw new ApiError(400, "INVALID_TEAM", "A selected team does not exist in this organization");
  }
}
