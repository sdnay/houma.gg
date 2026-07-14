import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import { standardDraftSequence, type DraftActionType, type Role, type Side } from "@lol/domain";
import { DraftSearchError, searchDraftPlans as runDraftPlanSearch, type OutcomeCoefficient, type SearchCandidate } from "./draftSearch";
import { FearlessSeriesOptimizationError, optimizeFearlessSeries } from "./fearlessSeriesOptimizer";
import type { AramMetaQuery, FearlessSeriesStrategyInput } from "./schemas";

interface RunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly source_match_count: number;
  readonly source_content_sha256: string;
  readonly status: string;
  readonly created_at: Date;
}

interface PatchMetricRow {
  readonly champion_id: number;
  readonly team_opportunities: number;
  readonly picks: number;
  readonly bans: number;
  readonly wins: number;
  readonly pick_rate: string;
  readonly ban_rate: string;
  readonly presence_rate: string;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
  readonly pick_rate_lower: string;
  readonly pick_rate_upper: string;
  readonly ban_rate_lower: string;
  readonly ban_rate_upper: string;
  readonly presence_rate_lower: string;
  readonly presence_rate_upper: string;
  readonly pick_priority_score: string;
  readonly ban_priority_score: string;
  readonly meta_priority_score: string;
}

interface RoleMetricRow {
  readonly champion_id: number;
  readonly role_opportunities: number;
  readonly picks: number;
  readonly wins: number;
  readonly pick_rate: string;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
  readonly pick_rate_lower: string;
  readonly pick_rate_upper: string;
  readonly role_priority_score: string;
}

interface OpenChampionCountRow {
  readonly champion_id: number;
  readonly opportunities: number;
  readonly picks: number;
  readonly bans: number;
  readonly wins: number;
}

interface OpenBaselineRunRow {
  readonly source_content_sha256: string | null;
  readonly last_completed_at: Date | null;
  readonly source_match_count: number;
}

interface InteractionMetricRow {
  readonly partner_champion_id: number;
  readonly partner_role: string;
  readonly games: number;
  readonly wins: number;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
  readonly expected_win_rate: string;
  readonly lift: string;
}

interface PlayerRunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly source_observation_count: number;
  readonly source_content_sha256: string;
  readonly status: string;
  readonly created_at: Date;
}

interface PlayerMetricRow {
  readonly champion_id: number;
  readonly role: string;
  readonly role_games: number;
  readonly games: number;
  readonly wins: number;
  readonly selection_rate: string;
  readonly selection_rate_lower: string;
  readonly selection_rate_upper: string;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
  readonly comfort_score: string;
}

interface TeamStyleRow {
  readonly player_game_observations: number;
  readonly distinct_champions: number;
  readonly flex_champions: number;
  readonly pick_concentration: string;
  readonly role_distribution: Record<string, number>;
}

interface DraftActionRunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly source_session_count: number;
  readonly source_action_count: number;
  readonly source_content_sha256: string;
  readonly status: string;
  readonly created_at: Date;
}

interface DraftActionContextRow {
  readonly side: string;
  readonly action_type: string;
  readonly observations: number;
  readonly observed_champions: number;
  readonly candidate_universe_size: number;
  readonly dirichlet_alpha: string;
  readonly unseen_champion_probability: string;
}

interface DraftActionCandidateRow {
  readonly champion_id: number;
  readonly observations: number;
  readonly posterior_probability: string;
}

interface OpenDraftActionRunRow {
  readonly source_content_sha256: string | null;
  readonly last_completed_at: Date | null;
  readonly source_session_count: number;
  readonly source_action_count: number;
}

interface OpenDraftActionContextRow {
  readonly side: Side;
  readonly action_type: DraftActionType;
  readonly observations: number;
  readonly observed_champions: number;
  readonly candidate_universe_size: number;
  readonly unseen_champion_probability: string;
}

interface DraftOutcomeRunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly artifact_sha256: string;
  readonly source_content_sha256: string;
  readonly train_match_count: number;
  readonly test_match_count: number;
  readonly evaluation_status: string;
  readonly model_metrics: Record<string, number> | null;
  readonly baseline_metrics: Record<string, number> | null;
  readonly failure_reason: string | null;
  readonly created_at: Date;
}

interface DraftOutcomeModelRow extends DraftOutcomeRunRow {
  readonly intercept: number | null;
  readonly coefficients: OutcomeCoefficient[] | null;
}

interface SearchSessionRow {
  readonly patch: string;
  readonly active_side: Side;
  readonly first_pick_side: Side;
  readonly series_id: string | null;
  readonly game_number: number;
}

interface SearchActionRow {
  readonly sequence: number;
  readonly side: Side;
  readonly action_type: DraftActionType;
  readonly champion_id: number;
  readonly role: Role | null;
}

interface SearchRoleMetricRow {
  readonly champion_id: number;
  readonly role: Role;
  readonly role_priority_score: string;
}

interface SearchActionContextRow extends DraftActionContextRow {
  readonly sequence: number;
  readonly first_pick_side: Side;
}

interface SearchActionCandidateRow extends DraftActionCandidateRow {
  readonly sequence: number;
  readonly first_pick_side: Side;
}

interface StrategySeriesRow {
  readonly patch: string;
  readonly series_format: "BO3" | "BO5";
  readonly ruleset: "full_fearless_global_v1";
  readonly status: string;
}

interface StrategyResultRow {
  readonly winner_team: "team_a" | "team_b";
  readonly game_number: number;
}

interface GameplanRunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly source_match_count: number;
  readonly source_observation_count: number;
  readonly source_content_sha256: string;
  readonly status: string;
  readonly created_at: Date;
}

interface ContextualItemMetricRow {
  readonly ally_champion_ids: number[];
  readonly opponent_champion_ids: number[];
  readonly item_ids: number[];
  readonly games: number;
  readonly wins: number;
}

interface AdvancedExperimentRow {
  readonly id: string;
  readonly candidate_family: string;
  readonly algorithm_version: string;
  readonly baseline_algorithm_version: string;
  readonly dataset_spec: Record<string, unknown>;
  readonly temporal_split: Record<string, unknown>;
  readonly source_content_sha256: string;
  readonly artifact_sha256: string;
  readonly observation_count: number;
  readonly candidate_metrics: Record<string, number> | null;
  readonly baseline_metrics: Record<string, number> | null;
  readonly paired_intervals: Record<string, unknown> | null;
  readonly drift_metrics: Record<string, unknown> | null;
  readonly cost_metrics: Record<string, number> | null;
  readonly evaluation_status: string;
  readonly promotion_decision: string;
  readonly reason: string | null;
  readonly rollback_artifact_sha256: string | null;
  readonly created_at: Date;
}

interface DraftPlanSearchOptions {
  readonly beamWidth: number;
  readonly candidateLimit: number;
  readonly topK: number;
}

interface AramCorpusRunRow {
  readonly id: string;
  readonly algorithm_version: string;
  readonly patch: string;
  readonly queue_id: number;
  readonly mode_key: string;
  readonly mode_name: string;
  readonly source_match_count: number;
  readonly source_participant_count: number;
  readonly source_content_sha256: string;
  readonly created_at: Date;
}

interface AramCoverageRow {
  readonly regional_route: "americas" | "asia" | "europe" | "sea";
  readonly matches: number;
  readonly participants: number;
  readonly first_game_at: Date;
  readonly last_game_at: Date;
}

interface AramChampionRow {
  readonly champion_id: number;
  readonly observations: number;
  readonly wins: number;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
}

interface AramItemRow {
  readonly item_id: number;
  readonly champion_observations: number;
  readonly item_observations: number;
  readonly wins: number;
  readonly selection_rate: string;
  readonly posterior_win_rate: string;
  readonly win_rate_lower: string;
  readonly win_rate_upper: string;
  readonly inventory_semantics: "unordered_final_inventory";
}

export class AnalyticsService {
  constructor(private readonly database: DatabaseClient) {}

  async getAramMeta(
    organizationId: string,
    subject: string,
    query: AramMetaQuery,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const runs = await transaction<AramCorpusRunRow[]>`
        select runs.id, runs.algorithm_version, runs.patch, runs.queue_id,
          queues.mode_key, queues.display_name as mode_name,
          runs.source_match_count, runs.source_participant_count,
          runs.source_content_sha256, runs.created_at
        from lol_analytics.aram_corpus_runs runs
        join lol_analytics.aram_queue_registry queues on queues.queue_id = runs.queue_id
        where runs.patch = ${query.patch} and runs.queue_id = ${query.queueId}
          and runs.status = 'completed' and queues.active
        order by runs.created_at desc, runs.id desc
        limit 1
      `;
      const run = runs[0];
      if (!run) {
        throw new ApiError(404, "ARAM_CORPUS_NOT_FOUND", "No observed ARAM corpus exists for this patch and queue");
      }

      const coverage = await transaction<AramCoverageRow[]>`
        select regional_route, matches, participants, first_game_at, last_game_at
        from lol_analytics.aram_corpus_coverage
        where corpus_run_id = ${run.id}
        order by regional_route
      `;
      const champions = await transaction<AramChampionRow[]>`
        select champion_id, observations, wins, posterior_win_rate,
          win_rate_lower, win_rate_upper
        from lol_analytics.aram_champion_metrics
        where corpus_run_id = ${run.id} and champion_id = ${query.championId}
      `;
      const champion = champions[0];
      if (!champion) {
        throw new ApiError(404, "ARAM_CHAMPION_NOT_OBSERVED", "This champion has no observation in the selected corpus");
      }
      const items = await transaction<AramItemRow[]>`
        select item_id, champion_observations, item_observations, wins,
          selection_rate, posterior_win_rate, win_rate_lower, win_rate_upper,
          inventory_semantics
        from lol_analytics.aram_champion_item_metrics
        where corpus_run_id = ${run.id}
          and champion_id = ${query.championId}
          and item_observations >= ${query.minGames}
        order by win_rate_lower desc, item_observations desc, item_id
        limit ${query.limit}
      `;

      return {
        patch: run.patch,
        queueId: run.queue_id,
        mode: { key: run.mode_key, name: run.mode_name },
        generatedAt: run.created_at.toISOString(),
        source: {
          kind: "observed_match_v5_corpus",
          exhaustive: false,
          matchCount: run.source_match_count,
          participantCount: run.source_participant_count,
          contentSha256: run.source_content_sha256,
          algorithmVersion: run.algorithm_version,
          regions: coverage.map((row) => ({
            regionalRoute: row.regional_route,
            matches: row.matches,
            participants: row.participants,
            firstGameAt: row.first_game_at.toISOString(),
            lastGameAt: row.last_game_at.toISOString(),
          })),
        },
        champion: mapAramChampionMetric(champion),
        items: items.map(mapAramItemMetric),
        augmentOutcomeMetrics: {
          available: false,
          reason: "riot_policy_no_augment_win_rates",
        },
        caveats: [
          "Coverage measures observed Match-V5 matches and is not an exhaustive list of every ARAM played.",
          "Items are unordered final inventories; this endpoint does not infer a purchase order.",
        ],
      };
    });
  }

  async listChampionBaseline(
    organizationId: string,
    subject: string,
    patch: string,
    role: "TOP" | "JGL" | "MID" | "BOT" | "SUP" | undefined,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      try {
        return await this.listOpenChampionBaseline(transaction, patch, role, limit);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "BASELINE_NOT_FOUND") throw error;
      }

      const runs = await transaction<RunRow[]>`
        select id, algorithm_version, source_match_count, source_content_sha256, status, created_at
        from lol_analytics.baseline_runs
        where filters -> 'patches' @> ${transaction.json([patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const run = runs[0];
      if (!run) throw new ApiError(404, "BASELINE_NOT_FOUND", "No statistical baseline exists for this patch");

      const items = role
        ? await transaction<RoleMetricRow[]>`
            select champion_id, role_opportunities, picks, wins, pick_rate,
              posterior_win_rate, win_rate_lower, win_rate_upper,
              pick_rate_lower, pick_rate_upper, role_priority_score
            from lol_analytics.champion_role_metrics
            where baseline_run_id = ${run.id} and patch = ${patch} and role = ${role}
            order by role_priority_score desc nulls last, champion_id
            limit ${limit}
          `
        : await transaction<PatchMetricRow[]>`
            select champion_id, team_opportunities, picks, bans, wins, pick_rate, ban_rate,
              presence_rate, posterior_win_rate, win_rate_lower, win_rate_upper,
              pick_rate_lower, pick_rate_upper, ban_rate_lower, ban_rate_upper,
              presence_rate_lower, presence_rate_upper,
              pick_priority_score, ban_priority_score, meta_priority_score
            from lol_analytics.champion_patch_metrics
            where baseline_run_id = ${run.id} and patch = ${patch}
            order by meta_priority_score desc nulls last, champion_id
            limit ${limit}
          `;

      return {
        run: {
          id: run.id,
          algorithmVersion: run.algorithm_version,
          sourceMatchCount: run.source_match_count,
          sourceContentSha256: run.source_content_sha256,
          status: run.status,
          createdAt: run.created_at.toISOString(),
        },
        patch,
        role: role ?? null,
        items: role ? (items as RoleMetricRow[]).map(mapRoleMetric) : (items as PatchMetricRow[]).map(mapPatchMetric),
      };
    });
  }

  private async listOpenChampionBaseline(
    transaction: TenantTransaction,
    patch: string,
    role: "TOP" | "JGL" | "MID" | "BOT" | "SUP" | undefined,
    limit: number,
  ) {
    const runRows = await transaction<OpenBaselineRunRow[]>`
      select schedules.source_content_sha256, schedules.last_completed_at,
        (select count(*)::integer from esports_reference.pro_games games
          where games.provider = 'oracles_elixir' and games.patch = ${patch}) as source_match_count
      from esports_reference.open_dataset_schedules schedules
      where schedules.provider = 'oracles_elixir'
    `;
    const run = runRows[0];
    if (!run?.source_content_sha256 || !run.last_completed_at || run.source_match_count === 0) {
      throw new ApiError(404, "BASELINE_NOT_FOUND", "No statistical baseline exists for this patch");
    }

    const counts = role
      ? await transaction<OpenChampionCountRow[]>`
          with latest_champions as (
            select distinct on (lower(versions.name))
              lower(versions.name) as champion_name, versions.champion_id
            from riot_static.champion_versions versions
            join riot_static.patches patches on patches.id = versions.patch_id
            where versions.locale = 'en_US'
            order by lower(versions.name), patches.version_major desc,
              patches.version_minor desc, patches.version_build desc
          ), role_scope as (
            select players.champion_name, players.result
            from esports_reference.pro_game_players players
            join esports_reference.pro_games games on games.id = players.pro_game_id
            where games.provider = 'oracles_elixir' and games.patch = ${patch}
              and players.role = ${role}
          ), opportunities as (
            select count(*)::integer as value from role_scope
          )
          select champions.champion_id,
            opportunities.value as opportunities,
            count(*)::integer as picks,
            0::integer as bans,
            count(*) filter (where role_scope.result)::integer as wins
          from role_scope
          join latest_champions champions
            on champions.champion_name = lower(role_scope.champion_name)
          cross join opportunities
          group by champions.champion_id, opportunities.value
        `
      : await transaction<OpenChampionCountRow[]>`
          with latest_champions as (
            select distinct on (lower(versions.name))
              lower(versions.name) as champion_name, versions.champion_id
            from riot_static.champion_versions versions
            join riot_static.patches patches on patches.id = versions.patch_id
            where versions.locale = 'en_US'
            order by lower(versions.name), patches.version_major desc,
              patches.version_minor desc, patches.version_build desc
          ), game_scope as (
            select id from esports_reference.pro_games
            where provider = 'oracles_elixir' and patch = ${patch}
          ), opportunities as (
            select (count(*) * 2)::integer as value from game_scope
          ), picks as (
            select lower(players.champion_name) as champion_name,
              count(*)::integer as picks,
              count(*) filter (where players.result)::integer as wins
            from esports_reference.pro_game_players players
            join game_scope games on games.id = players.pro_game_id
            group by lower(players.champion_name)
          ), bans as (
            select lower(actions.champion_name) as champion_name,
              count(*)::integer as bans
            from esports_reference.pro_game_draft_actions actions
            join game_scope games on games.id = actions.pro_game_id
            where actions.action_type = 'ban' and actions.champion_name is not null
            group by lower(actions.champion_name)
          ), champion_names as (
            select champion_name from picks union select champion_name from bans
          )
          select champions.champion_id,
            opportunities.value as opportunities,
            coalesce(picks.picks, 0)::integer as picks,
            coalesce(bans.bans, 0)::integer as bans,
            coalesce(picks.wins, 0)::integer as wins
          from champion_names names
          join latest_champions champions on champions.champion_name = names.champion_name
          cross join opportunities
          left join picks on picks.champion_name = names.champion_name
          left join bans on bans.champion_name = names.champion_name
        `;

    const items = counts
      .map((row) => role ? mapOpenRoleMetric(row) : mapOpenPatchMetric(row))
      .sort((left, right) => openMetricPriority(right) - openMetricPriority(left)
        || left.championId - right.championId)
      .slice(0, limit);
    return {
      run: {
        id: `open-${patch}-${run.source_content_sha256.slice(0, 12)}`,
        algorithmVersion: "open-esports-champion-baseline-v1",
        sourceMatchCount: run.source_match_count,
        sourceContentSha256: run.source_content_sha256,
        status: "completed",
        createdAt: run.last_completed_at.toISOString(),
      },
      patch,
      role: role ?? null,
      items,
    };
  }

  async listChampionInteractions(
    organizationId: string,
    subject: string,
    patch: string,
    kind: "synergy" | "counter",
    championId: number,
    role: "TOP" | "JGL" | "MID" | "BOT" | "SUP",
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const runs = await transaction<RunRow[]>`
        select id, algorithm_version, source_match_count, source_content_sha256, status, created_at
        from lol_analytics.baseline_runs
        where filters -> 'patches' @> ${transaction.json([patch])}
          and algorithm_version in ('champion-baseline-v2', 'champion-baseline-v3')
        order by created_at desc, id desc
        limit 1
      `;
      const run = runs[0];
      if (!run) throw new ApiError(404, "BASELINE_NOT_FOUND", "No interaction baseline exists for this patch");

      const rows = kind === "counter"
        ? await transaction<InteractionMetricRow[]>`
            select opponent_champion_id as partner_champion_id, opponent_role as partner_role,
              games, wins, posterior_win_rate, win_rate_lower, win_rate_upper,
              expected_win_rate, counter_lift as lift
            from lol_analytics.champion_counter_metrics
            where baseline_run_id = ${run.id} and patch = ${patch}
              and champion_id = ${championId} and role = ${role}
            order by counter_lift desc, games desc, opponent_champion_id
            limit ${limit}
          `
        : await transaction<InteractionMetricRow[]>`
            select
              case when champion_a_id = ${championId} and champion_a_role = ${role}
                then champion_b_id else champion_a_id end as partner_champion_id,
              case when champion_a_id = ${championId} and champion_a_role = ${role}
                then champion_b_role else champion_a_role end as partner_role,
              games, wins, posterior_win_rate, win_rate_lower, win_rate_upper,
              expected_win_rate, synergy_lift as lift
            from lol_analytics.champion_synergy_metrics
            where baseline_run_id = ${run.id} and patch = ${patch}
              and ((champion_a_id = ${championId} and champion_a_role = ${role})
                or (champion_b_id = ${championId} and champion_b_role = ${role}))
            order by synergy_lift desc, games desc, partner_champion_id
            limit ${limit}
          `;

      return {
        run: mapRun(run),
        patch,
        kind,
        subject: { championId, role },
        items: rows.map((row) => ({
          championId: row.partner_champion_id,
          role: row.partner_role,
          sample: { games: row.games, wins: row.wins },
          posteriorWinRate: Number(row.posterior_win_rate),
          expectedWinRate: Number(row.expected_win_rate),
          lift: Number(row.lift),
          winRateInterval: { lower: Number(row.win_rate_lower), upper: Number(row.win_rate_upper), method: "wilson_score" as const },
        })),
      };
    });
  }

  async listPlayerChampionMetrics(
    organizationId: string,
    subject: string,
    playerId: string,
    patch: string,
    role: "TOP" | "JGL" | "MID" | "BOT" | "SUP" | undefined,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const run = await latestPlayerRun(transaction, organizationId, patch);
      const rows = await transaction<PlayerMetricRow[]>`
        select champion_id, role, role_games, games, wins, selection_rate,
          selection_rate_lower, selection_rate_upper, posterior_win_rate,
          win_rate_lower, win_rate_upper, comfort_score
        from app.player_champion_metrics
        where organization_id = ${organizationId}
          and player_statistical_run_id = ${run.id}
          and player_id = ${playerId}
          and patch = ${patch}
          and (${role ?? null}::text is null or role = ${role ?? null})
        order by comfort_score desc, games desc, champion_id
        limit ${limit}
      `;
      return {
        run: mapPlayerRun(run),
        patch,
        playerId,
        role: role ?? null,
        items: rows.map((row) => ({
          championId: row.champion_id,
          role: row.role,
          sample: { roleGames: row.role_games, games: row.games, wins: row.wins },
          selectionRate: Number(row.selection_rate),
          selectionRateInterval: { lower: Number(row.selection_rate_lower), upper: Number(row.selection_rate_upper), method: "wilson_score" as const },
          posteriorWinRate: Number(row.posterior_win_rate),
          winRateInterval: { lower: Number(row.win_rate_lower), upper: Number(row.win_rate_upper), method: "wilson_score" as const },
          comfortScore: Number(row.comfort_score),
          comfortDefinition: "selection_rate_wilson_lower_bound_x100" as const,
        })),
      };
    });
  }

  async getTeamStyle(organizationId: string, subject: string, teamId: string, patch: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const run = await latestPlayerRun(transaction, organizationId, patch);
      const rows = await transaction<TeamStyleRow[]>`
        select player_game_observations, distinct_champions, flex_champions,
          pick_concentration, role_distribution
        from app.team_style_metrics
        where organization_id = ${organizationId}
          and player_statistical_run_id = ${run.id}
          and team_id = ${teamId}
          and patch = ${patch}
      `;
      const metric = rows[0];
      return {
        run: mapPlayerRun(run),
        patch,
        teamId,
        metric: metric ? {
          sample: { playerGameObservations: metric.player_game_observations },
          distinctChampions: metric.distinct_champions,
          flexChampions: metric.flex_champions,
          pickConcentration: Number(metric.pick_concentration),
          roleDistribution: metric.role_distribution,
        } : null,
      };
    });
  }

  async getNextDraftActionBaseline(
    organizationId: string,
    subject: string,
    patch: string,
    firstPickSide: Side,
    sequence: number,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      try {
        return await this.getOpenNextDraftActionBaseline(transaction, patch, firstPickSide, sequence, limit);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "OPEN_DRAFT_ACTION_BASELINE_NOT_FOUND") throw error;
      }

      const runs = await transaction<DraftActionRunRow[]>`
        select id, algorithm_version, source_session_count, source_action_count,
          source_content_sha256, status, created_at
        from app.draft_action_baseline_runs
        where organization_id = ${organizationId}
          and filters -> 'patches' @> ${transaction.json([patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const run = runs[0];
      if (!run) throw new ApiError(404, "DRAFT_ACTION_BASELINE_NOT_FOUND", "No manual draft action baseline exists for this patch");
      const contexts = await transaction<DraftActionContextRow[]>`
        select side, action_type, observations, observed_champions,
          candidate_universe_size, dirichlet_alpha, unseen_champion_probability
        from app.draft_action_context_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${run.id}
          and patch = ${patch} and first_pick_side = ${firstPickSide}
          and sequence = ${sequence}
      `;
      const candidates = await transaction<DraftActionCandidateRow[]>`
        select champion_id, observations, posterior_probability
        from app.draft_action_candidate_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${run.id}
          and patch = ${patch} and first_pick_side = ${firstPickSide}
          and sequence = ${sequence}
        order by posterior_probability desc, champion_id
        limit ${limit}
      `;
      const context = contexts[0];
      return {
        run: {
          id: run.id,
          algorithmVersion: run.algorithm_version,
          sourceSessionCount: run.source_session_count,
          sourceActionCount: run.source_action_count,
          sourceContentSha256: run.source_content_sha256,
          status: run.status,
          createdAt: run.created_at.toISOString(),
        },
        patch,
        firstPickSide,
        sequence,
        pickOrderAvailable: true,
        source: "manual_completed_sessions" as const,
        context: context ? {
          side: context.side,
          type: context.action_type,
          observations: context.observations,
          observedChampions: context.observed_champions,
          candidateUniverseSize: context.candidate_universe_size,
          dirichletAlpha: Number(context.dirichlet_alpha),
          unseenChampionProbability: Number(context.unseen_champion_probability),
        } : null,
        candidates: candidates.map((row) => ({
          championId: row.champion_id,
          observations: row.observations,
          probability: Number(row.posterior_probability),
        })),
      };
    });
  }

  private async getOpenNextDraftActionBaseline(
    transaction: TenantTransaction,
    patch: string,
    firstPickSide: Side,
    sequence: number,
    limit: number,
  ) {
    const alpha = 0.5;
    const runRows = await transaction<OpenDraftActionRunRow[]>`
      select schedules.source_content_sha256, schedules.last_completed_at,
        (select count(*)::integer
          from esports_reference.pro_games games
          where games.provider = 'oracles_elixir' and games.patch = ${patch}
            and games.first_pick_side = ${firstPickSide}) as source_session_count,
        (select count(*)::integer
          from esports_reference.pro_game_draft_actions actions
          join esports_reference.pro_games games on games.id = actions.pro_game_id
          where games.provider = 'oracles_elixir' and games.patch = ${patch}
            and games.first_pick_side = ${firstPickSide}
            and actions.action_type <> 'skip') as source_action_count
      from esports_reference.open_dataset_schedules schedules
      where schedules.provider = 'oracles_elixir'
    `;
    const run = runRows[0];
    if (!run?.source_content_sha256 || !run.last_completed_at || run.source_session_count === 0) {
      throw new ApiError(404, "OPEN_DRAFT_ACTION_BASELINE_NOT_FOUND", "No open professional draft baseline exists for this patch");
    }

    const contexts = await transaction<OpenDraftActionContextRow[]>`
      with latest_champions as (
        select distinct on (lower(versions.name))
          lower(versions.name) as champion_name, versions.champion_id
        from riot_static.champion_versions versions
        join riot_static.patches patches on patches.id = versions.patch_id
        where versions.locale = 'en_US'
        order by lower(versions.name), patches.version_major desc,
          patches.version_minor desc, patches.version_build desc
      ), action_scope as (
        select actions.side, actions.action_type, lower(actions.champion_name) as champion_name
        from esports_reference.pro_game_draft_actions actions
        join esports_reference.pro_games games on games.id = actions.pro_game_id
        where games.provider = 'oracles_elixir' and games.patch = ${patch}
          and games.first_pick_side = ${firstPickSide}
          and actions.sequence = ${sequence} and actions.action_type <> 'skip'
          and actions.champion_name is not null
      ), universe as (
        select count(*)::integer as value from latest_champions
      )
      select min(action_scope.side)::text as side,
        min(action_scope.action_type)::text as action_type,
        count(*)::integer as observations,
        count(distinct action_scope.champion_name)::integer as observed_champions,
        universe.value as candidate_universe_size,
        (${alpha}::numeric / (count(*) + ${alpha}::numeric * universe.value))::text
          as unseen_champion_probability
      from action_scope cross join universe
      group by universe.value
    `;
    const context = contexts[0];
    if (!context || context.observations === 0) {
      return {
        run: mapOpenDraftActionRun(run, patch, firstPickSide),
        patch,
        firstPickSide,
        sequence,
        pickOrderAvailable: true as const,
        source: "open_professional_drafts" as const,
        context: null,
        candidates: [],
      };
    }

    const candidates = await transaction<DraftActionCandidateRow[]>`
      with latest_champions as (
        select distinct on (lower(versions.name))
          lower(versions.name) as champion_name, versions.champion_id
        from riot_static.champion_versions versions
        join riot_static.patches patches on patches.id = versions.patch_id
        where versions.locale = 'en_US'
        order by lower(versions.name), patches.version_major desc,
          patches.version_minor desc, patches.version_build desc
      ), candidate_counts as (
        select lower(actions.champion_name) as champion_name, count(*)::integer as observations
        from esports_reference.pro_game_draft_actions actions
        join esports_reference.pro_games games on games.id = actions.pro_game_id
        where games.provider = 'oracles_elixir' and games.patch = ${patch}
          and games.first_pick_side = ${firstPickSide}
          and actions.sequence = ${sequence} and actions.action_type <> 'skip'
          and actions.champion_name is not null
        group by lower(actions.champion_name)
      )
      select champions.champion_id, counts.observations,
        ((counts.observations + ${alpha}::numeric)
          / (${context.observations}::numeric + ${alpha}::numeric * ${context.candidate_universe_size}))::text
          as posterior_probability
      from candidate_counts counts
      join latest_champions champions on champions.champion_name = counts.champion_name
      order by ((counts.observations + ${alpha}::numeric)
          / (${context.observations}::numeric + ${alpha}::numeric * ${context.candidate_universe_size})) desc,
        champions.champion_id
      limit ${limit}
    `;
    return {
      run: mapOpenDraftActionRun(run, patch, firstPickSide),
      patch,
      firstPickSide,
      sequence,
      pickOrderAvailable: true as const,
      source: "open_professional_drafts" as const,
      context: {
        side: context.side,
        type: context.action_type,
        observations: context.observations,
        observedChampions: context.observed_champions,
        candidateUniverseSize: context.candidate_universe_size,
        dirichletAlpha: alpha,
        unseenChampionProbability: Number(context.unseen_champion_probability),
      },
      candidates: candidates.map((row) => ({
        championId: row.champion_id,
        observations: row.observations,
        probability: Number(row.posterior_probability),
      })),
    };
  }

  async getDraftOutcomeStatus(organizationId: string, subject: string, patch: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const rows = await transaction<DraftOutcomeRunRow[]>`
        select id, algorithm_version, artifact_sha256, source_content_sha256,
          train_match_count, test_match_count, evaluation_status, model_metrics,
          baseline_metrics, failure_reason, created_at
        from lol_analytics.draft_outcome_model_runs
        where filters -> 'patches' @> ${transaction.json([patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const run = rows[0];
      if (!run) throw new ApiError(404, "DRAFT_OUTCOME_MODEL_NOT_FOUND", "No draft outcome evaluation exists for this patch");
      return {
        patch,
        run: {
          id: run.id,
          algorithmVersion: run.algorithm_version,
          artifactSha256: run.artifact_sha256,
          sourceContentSha256: run.source_content_sha256,
          trainMatchCount: run.train_match_count,
          testMatchCount: run.test_match_count,
          evaluationStatus: run.evaluation_status,
          modelMetrics: run.model_metrics,
          baselineMetrics: run.baseline_metrics,
          reason: run.failure_reason,
          modelAvailable: run.evaluation_status === "passed",
          createdAt: run.created_at.toISOString(),
        },
      };
    });
  }

  async listAdvancedExperiments(
    organizationId: string,
    subject: string,
    family: string | undefined,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const rows = await transaction<AdvancedExperimentRow[]>`
        select id, candidate_family, algorithm_version, baseline_algorithm_version,
          dataset_spec, temporal_split, source_content_sha256, artifact_sha256,
          observation_count, candidate_metrics, baseline_metrics, paired_intervals,
          drift_metrics, cost_metrics, evaluation_status, promotion_decision,
          reason, rollback_artifact_sha256, created_at
        from lol_analytics.advanced_model_experiments
        where (${family ?? null}::text is null or candidate_family = ${family ?? null})
        order by created_at desc, id desc
        limit ${limit}
      `;
      return {
        items: rows.map((row) => ({
          id: row.id,
          candidateFamily: row.candidate_family,
          algorithmVersion: row.algorithm_version,
          baselineAlgorithmVersion: row.baseline_algorithm_version,
          datasetSpec: row.dataset_spec,
          temporalSplit: row.temporal_split,
          sourceContentSha256: row.source_content_sha256,
          artifactSha256: row.artifact_sha256,
          observationCount: row.observation_count,
          candidateMetrics: row.candidate_metrics,
          baselineMetrics: row.baseline_metrics,
          pairedIntervals: row.paired_intervals,
          driftMetrics: row.drift_metrics,
          costMetrics: row.cost_metrics,
          evaluationStatus: row.evaluation_status,
          promotionDecision: row.promotion_decision,
          reason: row.reason,
          rollbackArtifactSha256: row.rollback_artifact_sha256,
          createdAt: row.created_at.toISOString(),
        })),
      };
    });
  }

  async getContextualGameplan(
    organizationId: string,
    subject: string,
    draftSessionId: string,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const sessions = await transaction<{ patch: string; active_side: Side }[]>`
        select patch, active_side
        from app.draft_sessions
        where organization_id = ${organizationId} and id = ${draftSessionId} and archived_at is null
      `;
      const session = sessions[0];
      if (!session) throw new ApiError(404, "DRAFT_SESSION_NOT_FOUND", "The draft session does not exist");
      const actions = await transaction<SearchActionRow[]>`
        select sequence, side, action_type, champion_id, role
        from app.draft_actions
        where organization_id = ${organizationId} and draft_session_id = ${draftSessionId}
          and reverted_at is null
        order by sequence
      `;
      const picks = actions.filter((action) => action.action_type === "pick");
      if (picks.length !== 10) {
        throw new ApiError(409, "GAMEPLAN_COMPOSITION_INCOMPLETE", "Contextual item gameplans require ten recorded picks");
      }
      if (picks.some((pick) => pick.role === null)) {
        throw new ApiError(409, "ROLE_ASSIGNMENT_REQUIRED", "Every pick requires an explicit role for contextual item gameplans");
      }
      const runs = await transaction<GameplanRunRow[]>`
        select id, algorithm_version, source_match_count, source_observation_count,
          source_content_sha256, status, created_at
        from lol_analytics.gameplan_runs
        where filters -> 'patches' @> ${transaction.json([session.patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const run = runs[0];
      if (!run || run.status !== "completed") {
        throw new ApiError(409, "GAMEPLAN_BASELINE_UNAVAILABLE", "No completed contextual item baseline exists for this patch");
      }
      const activePicks = picks.filter((pick) => pick.side === session.active_side);
      const opponentPicks = picks.filter((pick) => pick.side !== session.active_side);
      const champions = [];
      for (const pick of activePicks) {
        const allies = activePicks.filter((ally) => ally.champion_id !== pick.champion_id).map((ally) => ally.champion_id);
        const opponents = opponentPicks.map((opponent) => opponent.champion_id);
        const rows = await transaction<ContextualItemMetricRow[]>`
          select ally_champion_ids, opponent_champion_ids, item_ids, games, wins
          from lol_analytics.contextual_item_set_metrics
          where gameplan_run_id = ${run.id} and patch = ${session.patch}
            and champion_id = ${pick.champion_id} and role = ${pick.role}
          order by games desc, item_ids
          limit 5000
        `;
        champions.push({
          championId: pick.champion_id,
          role: pick.role!,
          recommendations: aggregateContextualItemSets(rows, allies, opponents, limit),
        });
      }
      return {
        draftSessionId,
        patch: session.patch,
        activeSide: session.active_side,
        inventorySemantics: "unordered_final_inventory" as const,
        purchaseOrderAvailable: false,
        minimumAggregatedGames: 3,
        champions,
        provenance: {
          runId: run.id,
          algorithmVersion: run.algorithm_version,
          sourceMatchCount: run.source_match_count,
          sourceObservationCount: run.source_observation_count,
          sourceContentSha256: run.source_content_sha256,
          createdAt: run.created_at.toISOString(),
        },
      };
    });
  }

  async searchDraftPlans(
    organizationId: string,
    subject: string,
    draftSessionId: string,
    options: DraftPlanSearchOptions,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const sessions = await transaction<SearchSessionRow[]>`
        select patch, active_side, first_pick_side, series_id, game_number
        from app.draft_sessions
        where organization_id = ${organizationId} and id = ${draftSessionId} and archived_at is null
      `;
      const session = sessions[0];
      if (!session) throw new ApiError(404, "DRAFT_SESSION_NOT_FOUND", "The draft session does not exist");

      const models = await transaction<DraftOutcomeModelRow[]>`
        select id, algorithm_version, artifact_sha256, source_content_sha256,
          train_match_count, test_match_count, evaluation_status, model_metrics,
          baseline_metrics, failure_reason, intercept, coefficients, created_at
        from lol_analytics.draft_outcome_model_runs
        where filters -> 'patches' @> ${transaction.json([session.patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const model = models[0];
      if (!model) throw new ApiError(409, "DRAFT_SEARCH_MODEL_MISSING", "No outcome model evaluation exists for this draft patch");
      if (model.evaluation_status !== "passed" || model.intercept === null || !model.coefficients || !model.model_metrics) {
        throw new ApiError(409, "DRAFT_SEARCH_MODEL_NOT_PROMOTED", "Draft search requires a passed outcome model", {
          evaluationStatus: model.evaluation_status,
          reason: model.failure_reason,
          artifactSha256: model.artifact_sha256,
        });
      }

      const actions = await transaction<SearchActionRow[]>`
        select sequence, side, action_type, champion_id, role
        from app.draft_actions
        where organization_id = ${organizationId} and draft_session_id = ${draftSessionId} and reverted_at is null
        order by sequence
      `;
      const actionRuns = await transaction<DraftActionRunRow[]>`
        select id, algorithm_version, source_session_count, source_action_count,
          source_content_sha256, status, created_at
        from app.draft_action_baseline_runs
        where organization_id = ${organizationId}
          and filters -> 'patches' @> ${transaction.json([session.patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const actionRun = actionRuns[0];
      if (!actionRun || actionRun.status !== "completed") {
        throw new ApiError(409, "DRAFT_SEARCH_ACTION_BASELINE_UNAVAILABLE", "Draft search requires a completed manual action baseline");
      }
      const championRuns = await transaction<RunRow[]>`
        select id, algorithm_version, source_match_count, source_content_sha256, status, created_at
        from lol_analytics.baseline_runs
        where filters -> 'patches' @> ${transaction.json([session.patch])}
          and algorithm_version in ('champion-baseline-v2', 'champion-baseline-v3')
        order by created_at desc, id desc
        limit 1
      `;
      const championRun = championRuns[0];
      if (!championRun || championRun.status !== "completed") {
        throw new ApiError(409, "DRAFT_SEARCH_ROLE_BASELINE_UNAVAILABLE", "Draft search requires a completed champion-role baseline");
      }

      const remainingSequence = standardDraftSequence(session.first_pick_side).slice(actions.length);
      const remainingNumbers = remainingSequence.map((turn) => turn.sequence);
      const contexts = await transaction<SearchActionContextRow[]>`
        select sequence, first_pick_side, side, action_type, observations, observed_champions,
          candidate_universe_size, dirichlet_alpha, unseen_champion_probability
        from app.draft_action_context_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${actionRun.id}
          and patch = ${session.patch}
          and first_pick_side = ${session.first_pick_side}
          and sequence = any(${remainingNumbers}::integer[])
      `;
      const actionCandidates = await transaction<SearchActionCandidateRow[]>`
        select sequence, first_pick_side, champion_id, observations, posterior_probability
        from app.draft_action_candidate_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${actionRun.id}
          and patch = ${session.patch}
          and first_pick_side = ${session.first_pick_side}
          and sequence = any(${remainingNumbers}::integer[])
      `;
      const roleMetrics = await transaction<SearchRoleMetricRow[]>`
        select champion_id, role, role_priority_score
        from lol_analytics.champion_role_metrics
        where baseline_run_id = ${championRun.id} and patch = ${session.patch}
          and role_priority_score is not null
      `;
      const champions = await transaction<{ id: number }[]>`
        select id from riot_static.champions order by id
      `;
      const unavailable = session.series_id
        ? await transaction<{ champion_id: number }[]>`
            select distinct draft_actions.champion_id
            from app.draft_sessions prior_sessions
            join app.draft_actions draft_actions
              on draft_actions.organization_id = prior_sessions.organization_id
             and draft_actions.draft_session_id = prior_sessions.id
             and draft_actions.reverted_at is null
             and draft_actions.action_type = 'pick'
            where prior_sessions.organization_id = ${organizationId}
              and prior_sessions.series_id = ${session.series_id}
              and prior_sessions.game_number < ${session.game_number}
              and prior_sessions.status = 'completed'
              and prior_sessions.archived_at is null
          `
        : [];

      const candidatesBySequence = buildSearchCandidates(
        session.first_pick_side,
        remainingSequence,
        contexts,
        actionCandidates,
        roleMetrics,
        champions.map((champion) => champion.id),
      );
      const expectedCalibrationError = Number(model.model_metrics.expected_calibration_error);
      try {
        const search = runDraftPlanSearch({
          activeSide: session.active_side,
          firstPickSide: session.first_pick_side,
          patch: session.patch,
          actions: actions.map((action) => ({
            sequence: action.sequence,
            side: action.side,
            type: action.action_type,
            championId: action.champion_id,
            role: action.role,
          })),
          unavailableChampionIds: unavailable.map((row) => row.champion_id),
          candidatesBySequence,
          model: {
            intercept: model.intercept,
            coefficients: model.coefficients,
            expectedCalibrationError,
          },
          ...options,
        });
        return {
          draftSessionId,
          patch: session.patch,
          activeSide: session.active_side,
          search,
          provenance: {
            outcomeModel: {
              algorithmVersion: model.algorithm_version,
              artifactSha256: model.artifact_sha256,
              sourceContentSha256: model.source_content_sha256,
              trainMatchCount: model.train_match_count,
              testMatchCount: model.test_match_count,
              expectedCalibrationError,
            },
            actionBaseline: {
              algorithmVersion: actionRun.algorithm_version,
              sourceContentSha256: actionRun.source_content_sha256,
              sourceSessionCount: actionRun.source_session_count,
              sourceActionCount: actionRun.source_action_count,
            },
            championRoleBaseline: {
              algorithmVersion: championRun.algorithm_version,
              sourceContentSha256: championRun.source_content_sha256,
              sourceMatchCount: championRun.source_match_count,
            },
          },
        };
      } catch (error) {
        if (error instanceof DraftSearchError) {
          throw new ApiError(409, error.code, error.message);
        }
        throw error;
      }
    });
  }

  async searchFearlessSeriesStrategy(
    organizationId: string,
    subject: string,
    seriesId: string,
    input: FearlessSeriesStrategyInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "report:read", async (transaction) => {
      const seriesRows = await transaction<StrategySeriesRow[]>`
        select patch, series_format, ruleset, status
        from app.draft_series
        where organization_id = ${organizationId} and id = ${seriesId} and archived_at is null
      `;
      const series = seriesRows[0];
      if (!series) throw new ApiError(404, "DRAFT_SERIES_NOT_FOUND", "The draft series does not exist");
      if (series.status !== "active") throw new ApiError(409, "DRAFT_SERIES_LOCKED", "Only an active series can be optimized");
      const results = await transaction<StrategyResultRow[]>`
        select game_number, winner_team
        from app.draft_series_game_results
        where organization_id = ${organizationId} and draft_series_id = ${seriesId}
        order by game_number
      `;
      const maxGames = series.series_format === "BO3" ? 3 : 5;
      const nextGameNumber = results.length + 1;
      const expectedGameNumbers = Array.from(
        { length: maxGames - nextGameNumber + 1 },
        (_, index) => nextGameNumber + index,
      );
      const configuredGames = [...input.futureGames].sort((left, right) => left.gameNumber - right.gameNumber);
      if (configuredGames.length !== expectedGameNumbers.length
        || configuredGames.some((game, index) => game.gameNumber !== expectedGameNumbers[index])) {
        throw new ApiError(400, "SERIES_STRATEGY_GAMES_INCOMPLETE", "Every potentially remaining game must be configured exactly once", {
          expectedGameNumbers,
        });
      }
      const activeActions = await transaction<{ count: number }[]>`
        select count(actions.id)::integer as count
        from app.draft_sessions sessions
        join app.draft_actions actions
          on actions.organization_id = sessions.organization_id
         and actions.draft_session_id = sessions.id
         and actions.reverted_at is null
        where sessions.organization_id = ${organizationId}
          and sessions.series_id = ${seriesId}
          and sessions.game_number = ${nextGameNumber}
          and sessions.archived_at is null
      `;
      if ((activeActions[0]?.count ?? 0) > 0) {
        throw new ApiError(409, "SERIES_STRATEGY_GAME_ALREADY_STARTED", "Use the current draft session search after a game draft has started");
      }

      const models = await transaction<DraftOutcomeModelRow[]>`
        select id, algorithm_version, artifact_sha256, source_content_sha256,
          train_match_count, test_match_count, evaluation_status, model_metrics,
          baseline_metrics, failure_reason, intercept, coefficients, created_at
        from lol_analytics.draft_outcome_model_runs
        where filters -> 'patches' @> ${transaction.json([series.patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const model = models[0];
      if (!model || model.evaluation_status !== "passed" || model.intercept === null
        || !model.coefficients || !model.model_metrics) {
        throw new ApiError(409, "DRAFT_SEARCH_MODEL_NOT_PROMOTED", "Series strategy requires a passed outcome model", {
          evaluationStatus: model?.evaluation_status ?? "missing",
          reason: model?.failure_reason ?? "model_missing",
          artifactSha256: model?.artifact_sha256 ?? null,
        });
      }
      const actionRuns = await transaction<DraftActionRunRow[]>`
        select id, algorithm_version, source_session_count, source_action_count,
          source_content_sha256, status, created_at
        from app.draft_action_baseline_runs
        where organization_id = ${organizationId}
          and filters -> 'patches' @> ${transaction.json([series.patch])}
        order by created_at desc, id desc
        limit 1
      `;
      const actionRun = actionRuns[0];
      if (!actionRun || actionRun.status !== "completed" || actionRun.algorithm_version !== "manual-draft-action-v2") {
        throw new ApiError(409, "DRAFT_SEARCH_ACTION_BASELINE_UNAVAILABLE", "Series strategy requires a completed First Selection-aware action baseline");
      }
      const championRuns = await transaction<RunRow[]>`
        select id, algorithm_version, source_match_count, source_content_sha256, status, created_at
        from lol_analytics.baseline_runs
        where filters -> 'patches' @> ${transaction.json([series.patch])}
          and algorithm_version in ('champion-baseline-v2', 'champion-baseline-v3')
        order by created_at desc, id desc
        limit 1
      `;
      const championRun = championRuns[0];
      if (!championRun || championRun.status !== "completed") {
        throw new ApiError(409, "DRAFT_SEARCH_ROLE_BASELINE_UNAVAILABLE", "Series strategy requires a completed champion-role baseline");
      }

      const firstPickSides = [...new Set(configuredGames.map((game) => game.firstPickSide))];
      const contexts = await transaction<SearchActionContextRow[]>`
        select sequence, first_pick_side, side, action_type, observations, observed_champions,
          candidate_universe_size, dirichlet_alpha, unseen_champion_probability
        from app.draft_action_context_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${actionRun.id}
          and patch = ${series.patch}
          and first_pick_side = any(${firstPickSides}::text[])
      `;
      const actionCandidates = await transaction<SearchActionCandidateRow[]>`
        select sequence, first_pick_side, champion_id, observations, posterior_probability
        from app.draft_action_candidate_metrics
        where organization_id = ${organizationId}
          and draft_action_baseline_run_id = ${actionRun.id}
          and patch = ${series.patch}
          and first_pick_side = any(${firstPickSides}::text[])
      `;
      const roleMetrics = await transaction<SearchRoleMetricRow[]>`
        select champion_id, role, role_priority_score
        from lol_analytics.champion_role_metrics
        where baseline_run_id = ${championRun.id} and patch = ${series.patch}
          and role_priority_score is not null
      `;
      const champions = await transaction<{ id: number }[]>`select id from riot_static.champions order by id`;
      const consumed = await transaction<{ champion_id: number }[]>`
        select distinct actions.champion_id
        from app.draft_sessions sessions
        join app.draft_actions actions
          on actions.organization_id = sessions.organization_id
         and actions.draft_session_id = sessions.id
         and actions.reverted_at is null
         and actions.action_type = 'pick'
        where sessions.organization_id = ${organizationId}
          and sessions.series_id = ${seriesId}
          and sessions.game_number < ${nextGameNumber}
          and sessions.status = 'completed'
          and sessions.archived_at is null
      `;
      const consumedChampionIds = consumed.map((row) => row.champion_id);
      const expectedCalibrationError = Number(model.model_metrics.expected_calibration_error);
      const generatedPlans = new Map<string, ReturnType<typeof runDraftPlanSearch>["plans"][number]>();
      const optimizerCandidates = [];

      try {
        for (const game of configuredGames) {
          const sequence = standardDraftSequence(game.firstPickSide);
          const candidatesBySequence = buildSearchCandidates(
            game.firstPickSide,
            sequence,
            contexts,
            actionCandidates,
            roleMetrics,
            champions.map((champion) => champion.id),
          );
          const search = runDraftPlanSearch({
            activeSide: game.teamASide,
            firstPickSide: game.firstPickSide,
            patch: series.patch,
            actions: [],
            unavailableChampionIds: consumedChampionIds,
            candidatesBySequence,
            model: { intercept: model.intercept, coefficients: model.coefficients, expectedCalibrationError },
            beamWidth: input.beamWidth,
            candidateLimit: input.candidateLimit,
            topK: input.plansPerGame,
          });
          for (const plan of search.plans) {
            const id = `g${game.gameNumber}-${game.teamASide}-${game.firstPickSide}-p${plan.rank}`;
            generatedPlans.set(id, plan);
            optimizerCandidates.push({
              id,
              gameNumber: game.gameNumber,
              teamAWinProbability: plan.winProbability,
              championCapital: plan.championCapital,
            });
          }
        }
        const optimization = optimizeFearlessSeries({
          format: series.series_format,
          teamAWins: results.filter((result) => result.winner_team === "team_a").length,
          teamBWins: results.filter((result) => result.winner_team === "team_b").length,
          consumedChampionIds,
          candidates: optimizerCandidates,
          topK: input.topK,
        });
        return {
          seriesId,
          patch: series.patch,
          format: series.series_format,
          ruleset: series.ruleset,
          score: {
            teamA: results.filter((result) => result.winner_team === "team_a").length,
            teamB: results.filter((result) => result.winner_team === "team_b").length,
          },
          futureGames: configuredGames,
          optimization: {
            ...optimization,
            plans: optimization.plans.map((plan) => ({ ...plan, gamePlan: generatedPlans.get(plan.planId)! })),
          },
          provenance: {
            outcomeArtifactSha256: model.artifact_sha256,
            outcomeAlgorithmVersion: model.algorithm_version,
            actionSourceContentSha256: actionRun.source_content_sha256,
            actionAlgorithmVersion: actionRun.algorithm_version,
            championRoleSourceContentSha256: championRun.source_content_sha256,
            championRoleAlgorithmVersion: championRun.algorithm_version,
          },
        };
      } catch (error) {
        if (error instanceof DraftSearchError || error instanceof FearlessSeriesOptimizationError) {
          throw new ApiError(409, error.code, error.message);
        }
        throw error;
      }
    });
  }
}

export function aggregateContextualItemSets(
  rows: readonly ContextualItemMetricRow[],
  allies: readonly number[],
  opponents: readonly number[],
  limit: number,
) {
  const allySet = new Set(allies);
  const opponentSet = new Set(opponents);
  const groups = new Map<string, {
    itemIds: number[];
    contextMatches: number;
    matchedContexts: number;
    games: number;
    wins: number;
  }>();
  for (const row of rows) {
    const contextMatches = row.ally_champion_ids.filter((id) => allySet.has(id)).length
      + row.opponent_champion_ids.filter((id) => opponentSet.has(id)).length;
    const key = [...row.item_ids].sort((left, right) => left - right).join(",");
    const current = groups.get(key);
    if (!current || contextMatches > current.contextMatches) {
      groups.set(key, {
        itemIds: [...row.item_ids].sort((left, right) => left - right),
        contextMatches,
        matchedContexts: 1,
        games: row.games,
        wins: row.wins,
      });
    } else if (contextMatches === current.contextMatches) {
      current.matchedContexts += 1;
      current.games += row.games;
      current.wins += row.wins;
    }
  }
  return [...groups.values()]
    .filter((group) => group.games >= 3)
    .map((group) => {
      const [lower, upper] = wilsonInterval(group.wins, group.games);
      return {
        itemIds: group.itemIds,
        sample: { games: group.games, wins: group.wins, matchedContexts: group.matchedContexts },
        contextSimilarity: group.contextMatches / 9,
        contextMatches: group.contextMatches,
        posteriorWinRate: (group.wins + 0.5) / (group.games + 1),
        winRateInterval: { lower, upper, method: "wilson_score" as const },
      };
    })
    .sort((left, right) => right.contextMatches - left.contextMatches
      || right.winRateInterval.lower - left.winRateInterval.lower
      || right.sample.games - left.sample.games
      || left.itemIds.join(",").localeCompare(right.itemIds.join(","), "en"))
    .slice(0, limit)
    .map((recommendation, index) => ({ rank: index + 1, ...recommendation }));
}

function wilsonInterval(wins: number, games: number): readonly [number, number] {
  if (games <= 0) return [0, 1];
  const z = 1.959963984540054;
  const rate = wins / games;
  const denominator = 1 + (z * z) / games;
  const center = rate + (z * z) / (2 * games);
  const margin = z * Math.sqrt((rate * (1 - rate) + (z * z) / (4 * games)) / games);
  return [Math.max(0, (center - margin) / denominator), Math.min(1, (center + margin) / denominator)];
}

function buildSearchCandidates(
  firstPickSide: Side,
  turns: readonly { readonly sequence: number; readonly side: Side; readonly type: DraftActionType }[],
  contexts: readonly SearchActionContextRow[],
  actionCandidates: readonly SearchActionCandidateRow[],
  roleMetrics: readonly SearchRoleMetricRow[],
  championIds: readonly number[],
): ReadonlyMap<number, readonly SearchCandidate[]> {
  const roleWeights = new Map(roleMetrics.map((metric) => [
    `${metric.champion_id}:${metric.role}`,
    Number(metric.role_priority_score) / 100,
  ]));
  const result = new Map<number, readonly SearchCandidate[]>();
  for (const turn of turns) {
    const context = contexts.find((item) =>
      item.first_pick_side === firstPickSide && item.sequence === turn.sequence);
    if (!context || context.side !== turn.side || context.action_type !== turn.type) {
      throw new ApiError(409, "DRAFT_SEARCH_CONTEXT_MISSING", `The action baseline does not cover sequence ${turn.sequence}`);
    }
    if (context.candidate_universe_size !== championIds.length) {
      throw new ApiError(409, "DRAFT_SEARCH_UNIVERSE_MISMATCH", "Action baseline and champion registry use different universes");
    }
    const observed = new Map(actionCandidates
      .filter((candidate) => candidate.first_pick_side === firstPickSide && candidate.sequence === turn.sequence)
      .map((candidate) => [candidate.champion_id, candidate]));
    const candidates: SearchCandidate[] = [];
    for (const championId of championIds) {
      const actionMetric = observed.get(championId);
      const actionProbability = Number(actionMetric?.posterior_probability ?? context.unseen_champion_probability);
      if (turn.type === "ban") {
        candidates.push({ championId, role: null, probability: actionProbability, observations: actionMetric?.observations ?? 0 });
        continue;
      }
      for (const role of ["TOP", "JGL", "MID", "BOT", "SUP"] as const) {
        const roleWeight = roleWeights.get(`${championId}:${role}`);
        if (roleWeight && roleWeight > 0) {
          candidates.push({
            championId,
            role,
            probability: actionProbability * roleWeight,
            observations: actionMetric?.observations ?? 0,
          });
        }
      }
    }
    if (!candidates.length) {
      throw new ApiError(409, "DRAFT_SEARCH_CANDIDATES_EMPTY", `No role-aware candidate exists for sequence ${turn.sequence}`);
    }
    result.set(turn.sequence, candidates);
  }
  return result;
}

async function latestPlayerRun(
  transaction: TenantTransaction,
  organizationId: string,
  patch: string,
): Promise<PlayerRunRow> {
  const rows = await transaction<PlayerRunRow[]>`
    select id, algorithm_version, source_observation_count,
      source_content_sha256, status, created_at
    from app.player_statistical_runs
    where organization_id = ${organizationId}
      and filters -> 'patches' @> ${transaction.json([patch])}
    order by created_at desc, id desc
    limit 1
  `;
  const run = rows[0];
  if (!run) throw new ApiError(404, "PLAYER_BASELINE_NOT_FOUND", "No player baseline exists for this patch");
  return run;
}

function mapPlayerRun(run: PlayerRunRow) {
  return {
    id: run.id,
    algorithmVersion: run.algorithm_version,
    sourceObservationCount: run.source_observation_count,
    sourceContentSha256: run.source_content_sha256,
    status: run.status,
    createdAt: run.created_at.toISOString(),
  };
}

function mapAramChampionMetric(row: AramChampionRow) {
  return {
    championId: row.champion_id,
    sample: { observations: row.observations, wins: row.wins },
    posteriorWinRate: Number(row.posterior_win_rate),
    winRateInterval: {
      lower: Number(row.win_rate_lower),
      upper: Number(row.win_rate_upper),
      method: "wilson_score" as const,
    },
  };
}

function mapAramItemMetric(row: AramItemRow) {
  return {
    itemId: row.item_id,
    sample: {
      championObservations: row.champion_observations,
      itemObservations: row.item_observations,
      wins: row.wins,
    },
    selectionRate: Number(row.selection_rate),
    posteriorWinRate: Number(row.posterior_win_rate),
    winRateInterval: {
      lower: Number(row.win_rate_lower),
      upper: Number(row.win_rate_upper),
      method: "wilson_score" as const,
    },
    inventorySemantics: row.inventory_semantics,
  };
}

function mapRun(run: RunRow) {
  return {
    id: run.id,
    algorithmVersion: run.algorithm_version,
    sourceMatchCount: run.source_match_count,
    sourceContentSha256: run.source_content_sha256,
    status: run.status,
    createdAt: run.created_at.toISOString(),
  };
}

function mapOpenDraftActionRun(run: OpenDraftActionRunRow, patch: string, firstPickSide: Side) {
  return {
    id: `open-draft-${patch}-${firstPickSide}-${run.source_content_sha256!.slice(0, 12)}`,
    algorithmVersion: "open-professional-draft-action-v1",
    sourceSessionCount: run.source_session_count,
    sourceActionCount: run.source_action_count,
    sourceContentSha256: run.source_content_sha256!,
    status: "completed" as const,
    createdAt: run.last_completed_at!.toISOString(),
  };
}

function mapPatchMetric(row: PatchMetricRow) {
  return {
    championId: row.champion_id,
    sample: { teamOpportunities: row.team_opportunities, picks: row.picks, bans: row.bans, wins: row.wins },
    pickRate: Number(row.pick_rate),
    banRate: Number(row.ban_rate),
    presenceRate: Number(row.presence_rate),
    posteriorWinRate: Number(row.posterior_win_rate),
    winRateInterval: { lower: Number(row.win_rate_lower), upper: Number(row.win_rate_upper), method: "wilson_score" as const },
    pickRateInterval: { lower: Number(row.pick_rate_lower), upper: Number(row.pick_rate_upper), method: "wilson_score" as const },
    banRateInterval: { lower: Number(row.ban_rate_lower), upper: Number(row.ban_rate_upper), method: "wilson_score" as const },
    presenceRateInterval: { lower: Number(row.presence_rate_lower), upper: Number(row.presence_rate_upper), method: "wilson_score" as const },
    priority: {
      pick: Number(row.pick_priority_score),
      ban: Number(row.ban_priority_score),
      meta: Number(row.meta_priority_score),
      definition: "wilson_lower_bound_x100" as const,
    },
  };
}

function mapRoleMetric(row: RoleMetricRow) {
  return {
    championId: row.champion_id,
    sample: { roleOpportunities: row.role_opportunities, picks: row.picks, wins: row.wins },
    pickRate: Number(row.pick_rate),
    posteriorWinRate: Number(row.posterior_win_rate),
    winRateInterval: { lower: Number(row.win_rate_lower), upper: Number(row.win_rate_upper), method: "wilson_score" as const },
    pickRateInterval: { lower: Number(row.pick_rate_lower), upper: Number(row.pick_rate_upper), method: "wilson_score" as const },
    priority: { role: Number(row.role_priority_score), definition: "wilson_lower_bound_x100" as const },
  };
}

function mapOpenPatchMetric(row: OpenChampionCountRow) {
  const win = openWilsonInterval(row.wins, row.picks);
  const pick = openWilsonInterval(row.picks, row.opportunities);
  const ban = openWilsonInterval(row.bans, row.opportunities);
  const presence = openWilsonInterval(
    Math.min(row.picks + row.bans, row.opportunities),
    row.opportunities,
  );
  return {
    championId: row.champion_id,
    sample: {
      teamOpportunities: row.opportunities,
      picks: row.picks,
      bans: row.bans,
      wins: row.wins,
    },
    pickRate: safeRate(row.picks, row.opportunities),
    banRate: safeRate(row.bans, row.opportunities),
    presenceRate: Math.min(safeRate(row.picks + row.bans, row.opportunities), 1),
    posteriorWinRate: (row.wins + 1) / (row.picks + 2),
    winRateInterval: { ...win, method: "wilson_score" as const },
    pickRateInterval: { ...pick, method: "wilson_score" as const },
    banRateInterval: { ...ban, method: "wilson_score" as const },
    presenceRateInterval: { ...presence, method: "wilson_score" as const },
    priority: {
      pick: pick.lower * 100,
      ban: ban.lower * 100,
      meta: presence.lower * 100,
      definition: "wilson_lower_bound_x100" as const,
    },
  };
}

function mapOpenRoleMetric(row: OpenChampionCountRow) {
  const win = openWilsonInterval(row.wins, row.picks);
  const pick = openWilsonInterval(row.picks, row.opportunities);
  return {
    championId: row.champion_id,
    sample: {
      roleOpportunities: row.opportunities,
      picks: row.picks,
      wins: row.wins,
    },
    pickRate: safeRate(row.picks, row.opportunities),
    posteriorWinRate: (row.wins + 1) / (row.picks + 2),
    winRateInterval: { ...win, method: "wilson_score" as const },
    pickRateInterval: { ...pick, method: "wilson_score" as const },
    priority: {
      role: pick.lower * 100,
      definition: "wilson_lower_bound_x100" as const,
    },
  };
}

function openMetricPriority(metric: ReturnType<typeof mapOpenPatchMetric> | ReturnType<typeof mapOpenRoleMetric>) {
  return "meta" in metric.priority ? metric.priority.meta : metric.priority.role;
}

function safeRate(numerator: number, denominator: number) {
  return denominator > 0 ? numerator / denominator : 0;
}

function openWilsonInterval(successes: number, total: number) {
  if (total <= 0) return { lower: 0, upper: 0 };
  const z = 1.96;
  const probability = successes / total;
  const denominator = 1 + (z * z) / total;
  const center = probability + (z * z) / (2 * total);
  const margin = z * Math.sqrt(
    (probability * (1 - probability) + (z * z) / (4 * total)) / total,
  );
  return {
    lower: Math.max(0, (center - margin) / denominator),
    upper: Math.min(1, (center + margin) / denominator),
  };
}
