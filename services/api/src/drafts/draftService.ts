import { nextStandardDraftTurn } from "@lol/domain";

import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import { projectEsportsTeam } from "../organizations/esportsProjection";
import { isDraftStatusTransitionAllowed } from "./draftStatus";
import type {
  CreateDraftSessionInput,
  RecordDraftActionInput,
  RevertDraftActionInput,
  UpdateDraftStatusInput,
} from "./schemas";

interface DraftSessionRow {
  readonly id: string;
  readonly name: string;
  readonly mode: string;
  readonly patch: string;
  readonly series_format: string;
  readonly game_number: number;
  readonly series_id: string | null;
  readonly blue_team_id: string | null;
  readonly blue_esports_team_id: string | null;
  readonly blue_team_name: string;
  readonly red_team_id: string | null;
  readonly red_esports_team_id: string | null;
  readonly red_team_name: string;
  readonly active_side: string;
  readonly first_pick_side: "blue" | "red";
  readonly status: string;
  readonly revision: number;
  readonly pick_order_available: boolean;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface DraftActionRow {
  readonly id: string;
  readonly sequence: number;
  readonly side: string;
  readonly action_type: string;
  readonly champion_id: number;
  readonly role: string | null;
  readonly created_at: Date;
}

interface FearlessSeriesRow {
  readonly id: string;
  readonly patch: string;
  readonly series_format: string;
  readonly ruleset: string;
  readonly team_a_id: string | null;
  readonly team_a_name: string;
  readonly team_b_id: string | null;
  readonly team_b_name: string;
  readonly status: string;
}

export class DraftService {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string, subject: string, cursor: string | undefined, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:read", async (transaction) => {
      const beforeId = cursor ?? "9223372036854775807";
      const rows = await transaction<DraftSessionRow[]>`
        select id, name, mode, patch, series_format, game_number, series_id, blue_team_id, blue_esports_team_id, blue_team_name,
          red_team_id, red_esports_team_id, red_team_name, active_side, first_pick_side, status, revision, pick_order_available, created_at, updated_at
        from app.draft_sessions
        where organization_id = ${organizationId} and id < ${beforeId} and archived_at is null
        order by id desc
        limit ${limit + 1}
      `;
      const visible = rows.slice(0, limit);
      return {
        items: visible.map(mapSession),
        nextCursor: rows.length > limit ? visible.at(-1)?.id ?? null : null,
      };
    });
  }

  async create(organizationId: string, subject: string, input: CreateDraftSessionInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      await this.requireTeams(transaction, organizationId, [input.blueTeamId, input.redTeamId]);
      await this.requireEsportsTeams(transaction, [input.blueEsportsTeamId, input.redEsportsTeamId]);
      if (input.seriesId) await this.requireCompatibleSeries(transaction, organizationId, input);
      const rows = await transaction<DraftSessionRow[]>`
        insert into app.draft_sessions (
          organization_id, name, mode, patch, series_format, game_number,
          series_id, blue_team_id, blue_esports_team_id, blue_team_name,
          red_team_id, red_esports_team_id, red_team_name, active_side, first_pick_side,
          created_by_subject, updated_by_subject
        ) values (
          ${organizationId}, ${input.name}, ${input.mode}, ${input.patch}, ${input.seriesFormat}, ${input.gameNumber},
          ${input.seriesId ?? null}, ${input.blueTeamId ?? null}, ${input.blueEsportsTeamId ?? null}, ${input.blueTeamName},
          ${input.redTeamId ?? null}, ${input.redEsportsTeamId ?? null}, ${input.redTeamName},
          ${input.activeSide}, ${input.firstPickSide}, ${subject}, ${subject}
        ) returning id, name, mode, patch, series_format, game_number, series_id, blue_team_id, blue_esports_team_id, blue_team_name,
          red_team_id, red_esports_team_id, red_team_name, active_side, first_pick_side, status, revision, pick_order_available, created_at, updated_at
      `;
      const session = requireRow(rows[0]);
      const opponentEsportsTeamId = input.activeSide === "blue"
        ? input.redEsportsTeamId ?? null
        : input.blueEsportsTeamId ?? null;
      const projectedOpponentPlayers = await this.watchOpponent(
        transaction,
        organizationId,
        opponentEsportsTeamId,
      );
      await writeAudit(transaction, organizationId, subject, "draft_session.created", "draft_session", session.id, {
        mode: session.mode, patch: session.patch, seriesFormat: session.series_format, seriesId: session.series_id,
        opponentEsportsTeamId, projectedOpponentPlayers,
      });
      return { ...mapSession(session), actions: [] };
    });
  }

  async get(organizationId: string, subject: string, draftSessionId: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:read", async (transaction) =>
      this.loadSession(transaction, organizationId, draftSessionId));
  }

  async recordAction(organizationId: string, subject: string, draftSessionId: string, input: RecordDraftActionInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      const session = await this.lockSession(transaction, organizationId, draftSessionId);
      requireRevision(session, input.expectedRevision);
      requireMutable(session);
      const actions = await this.loadActions(transaction, organizationId, draftSessionId);
      const expectedTurn = nextStandardDraftTurn(actions.length, session.first_pick_side);
      if (!expectedTurn) throw new ApiError(409, "DRAFT_COMPLETE", "All draft turns have already been recorded");
      if (expectedTurn.side !== input.side || expectedTurn.type !== input.type) {
        throw new ApiError(409, "UNEXPECTED_DRAFT_TURN", "The action does not match the next draft turn", expectedTurn);
      }
      if (actions.some((action) => action.champion_id === input.championId)) {
        throw new ApiError(409, "CHAMPION_ALREADY_DRAFTED", "The champion is already active in this draft");
      }
      if (session.series_id) {
        await this.requireFearlessChampionAvailable(
          transaction, organizationId, session.series_id, session.game_number, input.championId,
        );
      }

      const champions = await transaction<{ id: number }[]>`
        select id from riot_static.champions where id = ${input.championId}
      `;
      if (!champions[0]) throw new ApiError(400, "CHAMPION_NOT_FOUND", "The champion does not exist in the registry");

      const rows = await transaction<DraftActionRow[]>`
        insert into app.draft_actions (
          organization_id, draft_session_id, sequence, side, action_type, champion_id, role, created_by_subject
        ) values (
          ${organizationId}, ${draftSessionId}, ${expectedTurn.sequence}, ${input.side}, ${input.type},
          ${input.championId}, ${input.type === "pick" ? input.role ?? null : null}, ${subject}
        ) returning id, sequence, side, action_type, champion_id, role, created_at
      `;
      const action = rows[0];
      if (!action) throw new ApiError(500, "DRAFT_ACTION_CREATE_FAILED", "The draft action could not be recorded");
      await this.incrementRevision(transaction, organizationId, draftSessionId, subject, session.status === "setup" ? "in_progress" : session.status);
      await writeAudit(transaction, organizationId, subject, "draft_action.recorded", "draft_session", draftSessionId, {
        sequence: action.sequence, side: action.side, type: action.action_type, championId: action.champion_id,
      });
      return this.loadSession(transaction, organizationId, draftSessionId);
    });
  }

  async revertLast(organizationId: string, subject: string, draftSessionId: string, input: RevertDraftActionInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      const session = await this.lockSession(transaction, organizationId, draftSessionId);
      requireRevision(session, input.expectedRevision);
      requireMutable(session);
      const rows = await transaction<DraftActionRow[]>`
        update app.draft_actions
        set reverted_at = now(), reverted_by_subject = ${subject}, revert_reason = ${input.reason}
        where id = (
          select id from app.draft_actions
          where organization_id = ${organizationId} and draft_session_id = ${draftSessionId} and reverted_at is null
          order by sequence desc limit 1
        )
        returning id, sequence, side, action_type, champion_id, role, created_at
      `;
      const action = rows[0];
      if (!action) throw new ApiError(409, "DRAFT_EMPTY", "There is no active draft action to revert");
      await this.incrementRevision(transaction, organizationId, draftSessionId, subject, session.status);
      await writeAudit(transaction, organizationId, subject, "draft_action.reverted", "draft_session", draftSessionId, {
        sequence: action.sequence, championId: action.champion_id, reason: input.reason,
      });
      return this.loadSession(transaction, organizationId, draftSessionId);
    });
  }

  async updateStatus(organizationId: string, subject: string, draftSessionId: string, input: UpdateDraftStatusInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "draft:manage", async (transaction) => {
      const session = await this.lockSession(transaction, organizationId, draftSessionId);
      requireRevision(session, input.expectedRevision);
      if (!isDraftStatusTransitionAllowed(session.status, input.status)) {
        throw new ApiError(409, "INVALID_DRAFT_STATUS_TRANSITION", "The draft status transition is not allowed", {
          from: session.status,
          to: input.status,
        });
      }
      const actions = await this.loadActions(transaction, organizationId, draftSessionId);
      if (input.status === "completed" && actions.length !== 20) {
        throw new ApiError(409, "DRAFT_INCOMPLETE", "A standard draft requires 20 active actions before completion");
      }
      await transaction`
        update app.draft_sessions set
          status = ${input.status}, revision = revision + 1, updated_by_subject = ${subject},
          completed_at = case when ${input.status} = 'completed' then now() else completed_at end,
          archived_at = case when ${input.status} = 'archived' then now() else archived_at end
        where organization_id = ${organizationId} and id = ${draftSessionId}
      `;
      await writeAudit(transaction, organizationId, subject, "draft_session.status_changed", "draft_session", draftSessionId, {
        from: session.status, to: input.status,
      });
      return this.loadSession(transaction, organizationId, draftSessionId);
    });
  }

  private async loadSession(transaction: TenantTransaction, organizationId: string, id: string) {
    const rows = await transaction<DraftSessionRow[]>`
      select id, name, mode, patch, series_format, game_number, series_id, blue_team_id, blue_esports_team_id, blue_team_name,
        red_team_id, red_esports_team_id, red_team_name, active_side, first_pick_side, status, revision, pick_order_available, created_at, updated_at
      from app.draft_sessions where organization_id = ${organizationId} and id = ${id}
    `;
    const session = rows[0];
    if (!session) throw new ApiError(404, "DRAFT_SESSION_NOT_FOUND", "The draft session does not exist");
    return { ...mapSession(session), actions: (await this.loadActions(transaction, organizationId, id)).map(mapAction) };
  }

  private async lockSession(transaction: TenantTransaction, organizationId: string, id: string) {
    const rows = await transaction<DraftSessionRow[]>`
      select id, name, mode, patch, series_format, game_number, series_id, blue_team_id, blue_esports_team_id, blue_team_name,
        red_team_id, red_esports_team_id, red_team_name, active_side, first_pick_side, status, revision, pick_order_available, created_at, updated_at
      from app.draft_sessions
      where organization_id = ${organizationId} and id = ${id} for update
    `;
    const session = rows[0];
    if (!session) throw new ApiError(404, "DRAFT_SESSION_NOT_FOUND", "The draft session does not exist");
    return session;
  }

  private loadActions(transaction: TenantTransaction, organizationId: string, id: string) {
    return transaction<DraftActionRow[]>`
      select id, sequence, side, action_type, champion_id, role, created_at
      from app.draft_actions
      where organization_id = ${organizationId} and draft_session_id = ${id} and reverted_at is null
      order by sequence
    `;
  }

  private async requireTeams(transaction: TenantTransaction, organizationId: string, teamIds: readonly (string | null | undefined)[]) {
    for (const teamId of new Set(teamIds.filter((id): id is string => Boolean(id)))) {
      const rows = await transaction<{ id: string }[]>`
        select id from app.teams where organization_id = ${organizationId} and id = ${teamId} and archived_at is null
      `;
      if (!rows[0]) throw new ApiError(400, "INVALID_TEAM", "A selected team does not exist in this organization");
    }
  }

  private async requireEsportsTeams(
    transaction: TenantTransaction,
    teamIds: readonly (string | null | undefined)[],
  ): Promise<void> {
    const selected = [...new Set(teamIds.filter((id): id is string => Boolean(id)))];
    if (selected.length === 0) return;
    const rows = await transaction<{ id: string }[]>`
      select id from esports_reference.teams
      where id = any(${selected}::bigint[]) and active = true
    `;
    if (rows.length !== selected.length) {
      throw new ApiError(400, "INVALID_ESPORTS_TEAM", "A selected esports team does not exist in the active catalog");
    }
  }

  private async watchOpponent(
    transaction: TenantTransaction,
    organizationId: string,
    esportsTeamId: string | null,
  ): Promise<number> {
    if (!esportsTeamId) return 0;
    await transaction`
      insert into app.organization_scouting_teams (
        organization_id, esports_team_id, reason, active, last_used_at
      ) values (${organizationId}, ${esportsTeamId}, 'draft_opponent', true, now())
      on conflict (organization_id, esports_team_id) do update
      set active = true, reason = 'draft_opponent', last_used_at = now()
    `;
    const projection = await projectEsportsTeam(transaction, organizationId, esportsTeamId);
    await transaction`
      update app.organization_scouting_teams set last_projected_at = now()
      where organization_id = ${organizationId} and esports_team_id = ${esportsTeamId}
    `;
    return projection.playerCount;
  }

  private async requireCompatibleSeries(
    transaction: TenantTransaction,
    organizationId: string,
    input: CreateDraftSessionInput,
  ) {
    const rows = await transaction<FearlessSeriesRow[]>`
      select id, patch, series_format, ruleset, team_a_id, team_a_name,
        team_b_id, team_b_name, status
      from app.draft_series
      where organization_id = ${organizationId} and id = ${input.seriesId ?? null} and archived_at is null
    `;
    const series = rows[0];
    if (!series) throw new ApiError(400, "INVALID_DRAFT_SERIES", "The selected Fearless series does not exist");
    if (series.status !== "active") throw new ApiError(409, "DRAFT_SERIES_LOCKED", "The selected Fearless series is not active");
    if (series.ruleset !== "full_fearless_global_v1") {
      throw new ApiError(409, "UNSUPPORTED_FEARLESS_RULESET", "The Fearless ruleset is not supported");
    }
    if (input.mode !== "fearless" || input.patch !== series.patch || input.seriesFormat !== series.series_format) {
      throw new ApiError(400, "DRAFT_SERIES_CONTEXT_MISMATCH", "Draft mode, patch and format must match the Fearless series");
    }
    const seriesTeams = [
      teamIdentity(series.team_a_id, series.team_a_name),
      teamIdentity(series.team_b_id, series.team_b_name),
    ].sort();
    const draftTeams = [
      teamIdentity(input.blueTeamId ?? null, input.blueTeamName),
      teamIdentity(input.redTeamId ?? null, input.redTeamName),
    ].sort();
    if (seriesTeams[0] !== draftTeams[0] || seriesTeams[1] !== draftTeams[1]) {
      throw new ApiError(400, "DRAFT_SERIES_TEAMS_MISMATCH", "Draft teams must match the Fearless series teams");
    }
    const existing = await transaction<{ game_number: number; status: string }[]>`
      select game_number, status from app.draft_sessions
      where organization_id = ${organizationId} and series_id = ${series.id} and archived_at is null
      order by game_number
    `;
    if (existing.some((game) => game.game_number === input.gameNumber)) {
      throw new ApiError(409, "DRAFT_SERIES_GAME_EXISTS", "A draft session already exists for this series game");
    }
    const completedPriorGames = existing
      .filter((game) => game.game_number < input.gameNumber && game.status === "completed")
      .map((game) => game.game_number);
    const requiredPriorGames = Array.from({ length: input.gameNumber - 1 }, (_, index) => index + 1);
    if (completedPriorGames.length !== requiredPriorGames.length
      || completedPriorGames.some((game, index) => game !== requiredPriorGames[index])) {
      throw new ApiError(409, "FEARLESS_PRIOR_GAMES_INCOMPLETE", "Every previous Fearless game must be completed in order");
    }
  }

  private async requireFearlessChampionAvailable(
    transaction: TenantTransaction,
    organizationId: string,
    seriesId: string,
    gameNumber: number,
    championId: number,
  ) {
    const rows = await transaction<{ first_game: number }[]>`
      select min(sessions.game_number)::integer as first_game
      from app.draft_sessions sessions
      join app.draft_actions actions
        on actions.organization_id = sessions.organization_id
       and actions.draft_session_id = sessions.id
       and actions.reverted_at is null
       and actions.action_type = 'pick'
      where sessions.organization_id = ${organizationId}
        and sessions.series_id = ${seriesId}
        and sessions.game_number < ${gameNumber}
        and sessions.status = 'completed'
        and sessions.archived_at is null
        and actions.champion_id = ${championId}
      having count(*) > 0
    `;
    if (rows[0]) {
      throw new ApiError(409, "FEARLESS_CHAMPION_UNAVAILABLE", "This champion was picked in a previous series game", {
        championId,
        firstGame: rows[0].first_game,
        ruleset: "full_fearless_global_v1",
      });
    }
  }

  private async incrementRevision(transaction: TenantTransaction, organizationId: string, id: string, subject: string, status: string) {
    await transaction`
      update app.draft_sessions set revision = revision + 1, updated_by_subject = ${subject}, status = ${status}
      where organization_id = ${organizationId} and id = ${id}
    `;
  }
}

function mapSession(row: DraftSessionRow) {
  return {
    id: row.id, name: row.name, mode: row.mode, patch: row.patch, seriesFormat: row.series_format,
    gameNumber: row.game_number, seriesId: row.series_id,
    blueTeam: { id: row.blue_team_id, esportsTeamId: row.blue_esports_team_id, name: row.blue_team_name },
    redTeam: { id: row.red_team_id, esportsTeamId: row.red_esports_team_id, name: row.red_team_name }, activeSide: row.active_side,
    firstPickSide: row.first_pick_side,
    status: row.status, revision: row.revision, source: "manual" as const,
    pickOrderAvailable: row.pick_order_available, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
  };
}

function teamIdentity(id: string | null, name: string): string {
  return id ? `id:${id}` : `name:${name.trim().toLocaleLowerCase("en")}`;
}

function mapAction(row: DraftActionRow) {
  return { id: row.id, sequence: row.sequence, side: row.side, type: row.action_type, championId: row.champion_id, role: row.role, createdAt: row.created_at.toISOString() };
}

function requireRow(row: DraftSessionRow | undefined): DraftSessionRow {
  if (!row) throw new ApiError(500, "DRAFT_SESSION_CREATE_FAILED", "The draft session could not be created");
  return row;
}

function requireRevision(session: DraftSessionRow, expected: number): void {
  if (session.revision !== expected) {
    throw new ApiError(409, "STALE_DRAFT_REVISION", "The draft changed since it was last loaded", { currentRevision: session.revision });
  }
}

function requireMutable(session: DraftSessionRow): void {
  if (session.status === "completed" || session.status === "archived") {
    throw new ApiError(409, "DRAFT_LOCKED", "A completed or archived draft cannot be changed");
  }
}

async function writeAudit(
  transaction: TenantTransaction, organizationId: string, subject: string, action: string,
  entityType: string, entityId: string,
  metadata: Readonly<Record<string, string | number | boolean | null | undefined>>,
): Promise<void> {
  await transaction`
    insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
    values (${organizationId}, ${subject}, ${action}, ${entityType}, ${entityId}, ${transaction.json(metadata)})
  `;
}
