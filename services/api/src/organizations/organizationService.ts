import { ApiError } from "../errors/apiError";
import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { withOrganizationPermission } from "./organizationAccess";
import { projectEsportsTeam } from "./esportsProjection";
import type {
  CreatePlayerAccountInput,
  CreatePlayerInput,
  CreateTeamInput,
  LinkClubInput,
} from "./schemas";

interface OrganizationRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly created_at: Date;
}

interface TeamRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly region: string | null;
  readonly created_at: Date;
}

interface PlayerRow {
  readonly id: string;
  readonly team_id: string | null;
  readonly team_name: string | null;
  readonly handle: string;
  readonly primary_role: string | null;
  readonly country_code: string | null;
  readonly created_at: Date;
}

interface PlayerAccountRow {
  readonly id: string;
  readonly player_id: string;
  readonly platform_region: string;
  readonly game_name: string;
  readonly tag_line: string;
  readonly account_type: string;
  readonly status: string;
  readonly confidence: string;
  readonly source_type: string;
  readonly source_reference: string | null;
  readonly evidence_note: string | null;
  readonly resolution_status: "queued" | "processing" | "completed" | "failed" | null;
  readonly resolution_error_code: string | null;
  readonly discovery_status: "queued" | "processing" | "failed" | null;
  readonly discovery_error_code: string | null;
  readonly discovery_last_scanned_at: Date | null;
  readonly discovery_last_discovered_count: number | null;
  readonly discovery_last_queued_count: number | null;
  readonly created_at: Date;
}

interface AccountCoverageRow {
  readonly player_id: string;
  readonly handle: string;
  readonly primary_role: string | null;
  readonly team_name: string | null;
  readonly account_count: number;
  readonly verified_account_count: number;
  readonly riot_ready_account_count: number;
  readonly scanned_account_count: number;
  readonly discovered_match_count: number;
  readonly ingested_match_count: number;
  readonly last_scanned_at: Date | null;
}

interface ProAccountRegistryStatusRow {
  readonly status: "idle" | "processing" | "backoff";
  readonly last_completed_at: Date | null;
  readonly last_account_count: number;
  readonly last_projected_account_count: number;
  readonly last_conflict_count: number;
  readonly last_unresolved_player_count: number;
  readonly last_error_code: string | null;
}

interface AuditEventRow {
  readonly id: string;
  readonly actor_subject: string | null;
  readonly action: string;
  readonly entity_type: string;
  readonly entity_id: string | null;
  readonly metadata: Record<string, unknown>;
  readonly occurred_at: Date;
}

interface EsportsTeamRow {
  readonly id: string;
  readonly provider: "grid" | "pandascore";
  readonly name: string;
  readonly slug: string;
  readonly acronym: string | null;
  readonly region: string | null;
  readonly catalog_region: "EMEA" | "KOREA" | "CHINA" | "AMERICAS" | "PACIFIC" | "INTERNATIONAL";
  readonly image_url: string | null;
  readonly last_seen_at: Date;
}

interface EsportsRosterRow {
  readonly id: string;
  readonly projected_player_id: string | null;
  readonly handle: string;
  readonly first_name: string | null;
  readonly last_name: string | null;
  readonly role: "TOP" | "JGL" | "MID" | "BOT" | "SUP" | "SUB" | "COACH" | null;
  readonly nationality: string | null;
  readonly image_url: string | null;
  readonly account_count: number;
  readonly verified_account_count: number;
  readonly riot_ready_account_count: number;
}

interface EsportsHistoryRow {
  readonly games: number;
  readonly wins: number;
  readonly blue_games: number;
  readonly red_games: number;
  readonly last_played_at: Date | null;
}

interface EsportsChampionUsageRow {
  readonly champion_name: string;
  readonly appearances: number;
}

interface ClubDiscoveryRow {
  readonly status: "queued" | "processing" | "completed" | "failed";
  readonly result_count: number | null;
}

interface ClubCoverageRow {
  readonly roster_players: number;
  readonly players_with_accounts: number;
  readonly known_accounts: number;
  readonly verified_accounts: number;
  readonly riot_ready_accounts: number;
  readonly upcoming_fixtures: number;
  readonly accessible_matches: number;
}

interface CatalogFacetRow {
  readonly region: EsportsTeamRow["catalog_region"];
  readonly count: number;
}

interface CatalogScheduleRow {
  readonly status: "idle" | "processing" | "backoff";
  readonly last_completed_at: Date | null;
  readonly last_error_code: string | null;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export class OrganizationService {
  constructor(private readonly database: DatabaseClient) {}

  async getContext(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "organization:read", async (transaction, role) => {
      const rows = await transaction<OrganizationRow[]>`
        select id, name, slug, created_at
        from app.organizations
        where id = ${organizationId} and archived_at is null
      `;
      const organization = rows[0];
      if (!organization) throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "The organization does not exist");

      return {
        organization: mapOrganization(organization),
        membership: { role },
      };
    });
  }

  async listTeams(organizationId: string, subject: string, cursor: string | undefined, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:read", async (transaction) => {
      const afterId = cursor ?? "0";
      const rows = await transaction<TeamRow[]>`
        select id, name, slug, region, created_at
        from app.teams
        where organization_id = ${organizationId}
          and archived_at is null
          and id > ${afterId}
        order by id
        limit ${limit + 1}
      `;

      return page(rows, limit, mapTeam);
    });
  }

  async createTeam(organizationId: string, subject: string, input: CreateTeamInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:manage", async (transaction) => {
      const rows = await transaction<TeamRow[]>`
        insert into app.teams (organization_id, name, slug, region)
        values (${organizationId}, ${input.name}, ${input.slug}, ${input.region ?? null})
        returning id, name, slug, region, created_at
      `;
      const team = rows[0];
      if (!team) throw new ApiError(500, "TEAM_CREATE_FAILED", "The team could not be created");

      await this.writeAudit(transaction, organizationId, subject, "team.created", "team", team.id, {
        slug: team.slug,
      });

      return mapTeam(team);
    });
  }

  async searchEsportsTeams(
    organizationId: string,
    subject: string,
    query: string | undefined,
    catalogRegion: EsportsTeamRow["catalog_region"] | undefined,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:read", async (transaction) => {
      const normalized = query?.toLowerCase() ?? null;
      const rows = await transaction<EsportsTeamRow[]>`
        select id, provider, name, slug, acronym, region, catalog_region, image_url, last_seen_at
        from esports_reference.teams
        where active
          and (${catalogRegion ?? null}::text is null or catalog_region = ${catalogRegion ?? null})
          and (${normalized}::text is null
            or lower(name) like ${normalized ? `%${normalized}%` : null}
            or lower(slug) like ${normalized ? `%${normalized}%` : null}
            or lower(coalesce(acronym, '')) = ${normalized})
        order by
          case when ${normalized}::text is not null
            and (lower(name) = ${normalized} or lower(slug) = ${normalized}) then 0 else 1 end,
          name, provider, id
        limit ${limit}
      `;
      const facets = await transaction<CatalogFacetRow[]>`
        select catalog_region as region, count(*)::integer as count
        from esports_reference.teams
        where active
        group by catalog_region
        order by catalog_region
      `;
      const filteredCounts = await transaction<{ readonly count: number }[]>`
        select count(*)::integer as count
        from esports_reference.teams
        where active
          and (${catalogRegion ?? null}::text is null or catalog_region = ${catalogRegion ?? null})
          and (${normalized}::text is null
            or lower(name) like ${normalized ? `%${normalized}%` : null}
            or lower(slug) like ${normalized ? `%${normalized}%` : null}
            or lower(coalesce(acronym, '')) = ${normalized})
      `;
      const schedules = await transaction<CatalogScheduleRow[]>`
        select status, last_completed_at, last_error_code
        from esports_reference.catalog_schedules
        where provider = 'pandascore'
      `;
      const catalogTotal = facets.reduce((sum, facet) => sum + facet.count, 0);
      const base = {
        items: rows.map(mapEsportsTeam),
        regions: facets.map((facet) => ({ id: facet.region, count: facet.count })),
        total: filteredCounts[0]?.count ?? 0,
        catalogStatus: mapCatalogStatus(schedules[0], catalogTotal),
      };
      if (rows.length > 0 || normalized === null) {
        return { ...base, discoveryStatus: "ready" as const };
      }

      const discoveries = await transaction<ClubDiscoveryRow[]>`
        select status, result_count
        from app.club_discovery_requests
        where organization_id = ${organizationId}
          and normalized_query = ${normalized}
        order by requested_at desc, id desc
        limit 1
      `;
      const latest = discoveries[0];
      if (!latest) {
        await transaction`
          insert into app.club_discovery_requests (
            organization_id, query, normalized_query, requested_by_subject
          ) values (${organizationId}, ${query ?? normalized}, ${normalized}, ${subject})
          on conflict (organization_id, normalized_query)
            where status in ('queued', 'processing')
          do nothing
        `;
        return { ...base, discoveryStatus: "queued" as const };
      }
      if (latest.status === "completed") {
        return { ...base, discoveryStatus: "ready" as const };
      }
      return {
        ...base,
        discoveryStatus: latest.status,
      };
    });
  }

  async getClubProfile(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:read", async (transaction) => {
      const links = await transaction<(EsportsTeamRow & { readonly auto_sync: boolean; readonly last_projected_at: Date | null })[]>`
        select teams.id, teams.provider, teams.name, teams.slug, teams.acronym,
          teams.region, teams.catalog_region, teams.image_url, teams.last_seen_at,
          links.auto_sync, links.last_projected_at
        from app.organization_club_links links
        join esports_reference.teams teams on teams.id = links.esports_team_id
        where links.organization_id = ${organizationId}
      `;
      const link = links[0];
      if (!link) return {
        status: "unlinked" as const,
        team: null,
        roster: [],
        coverage: emptyClubCoverage(),
        autoSync: true,
        lastProjectedAt: null,
      };
      const roster = await this.listEsportsRoster(transaction, link.id, organizationId);
      const coverage = await this.getClubCoverage(transaction, organizationId, link.id);
      return {
        status: "linked" as const,
        team: mapEsportsTeam(link),
        roster: roster.map(mapEsportsPlayer),
        coverage: mapClubCoverage(coverage),
        autoSync: link.auto_sync,
        lastProjectedAt: link.last_projected_at?.toISOString() ?? null,
      };
    });
  }

  async getEsportsTeamScoutingContext(
    organizationId: string,
    subject: string,
    esportsTeamId: string,
    patch: string | undefined,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:read", async (transaction) => {
      const teams = await transaction<EsportsTeamRow[]>`
        select id, provider, name, slug, acronym, region, catalog_region, image_url, last_seen_at
        from esports_reference.teams
        where id = ${esportsTeamId} and active
      `;
      const team = teams[0];
      if (!team) throw new ApiError(404, "ESPORTS_TEAM_NOT_FOUND", "The esports team does not exist in the active catalog");

      const roster = await this.listEsportsRoster(transaction, team.id, organizationId);
      const scoutingRows = await transaction<{
        readonly reason: "draft_opponent" | "manual_scouting";
        readonly first_watched_at: Date;
        readonly last_used_at: Date;
        readonly last_projected_at: Date | null;
      }[]>`
        select reason, first_watched_at, last_used_at, last_projected_at
        from app.organization_scouting_teams
        where organization_id = ${organizationId} and esports_team_id = ${team.id} and active
      `;
      const historyRows = await transaction<EsportsHistoryRow[]>`
        select
          count(*)::integer as games,
          (count(*) filter (where game_teams.result))::integer as wins,
          (count(*) filter (where game_teams.side = 'blue'))::integer as blue_games,
          (count(*) filter (where game_teams.side = 'red'))::integer as red_games,
          max(games.played_at) as last_played_at
        from esports_reference.pro_game_teams game_teams
        join esports_reference.pro_games games on games.id = game_teams.pro_game_id
        where lower(game_teams.team_name) = lower(${team.name})
          and (${patch ?? null}::text is null or games.patch = ${patch ?? null})
      `;
      const championUsage = async (actionType: "pick" | "ban") => transaction<EsportsChampionUsageRow[]>`
        select actions.champion_name, count(*)::integer as appearances
        from esports_reference.pro_game_draft_actions actions
        join esports_reference.pro_games games on games.id = actions.pro_game_id
        where lower(actions.team_name) = lower(${team.name})
          and actions.action_type = ${actionType}
          and actions.champion_name is not null
          and (${patch ?? null}::text is null or games.patch = ${patch ?? null})
        group by actions.champion_name
        order by appearances desc, actions.champion_name
        limit 5
      `;
      const [topPicks, topBans] = await Promise.all([championUsage("pick"), championUsage("ban")]);
      const history = historyRows[0] ?? { games: 0, wins: 0, blue_games: 0, red_games: 0, last_played_at: null };
      return {
        team: mapEsportsTeam(team),
        roster: roster.map(mapEsportsPlayer),
        patch: patch ?? null,
        history: {
          games: history.games,
          wins: history.wins,
          winRate: history.games > 0 ? history.wins / history.games : null,
          blueGames: history.blue_games,
          redGames: history.red_games,
          lastPlayedAt: history.last_played_at?.toISOString() ?? null,
          topPicks: topPicks.map((item) => ({ championName: item.champion_name, games: item.appearances })),
          topBans: topBans.map((item) => ({ championName: item.champion_name, games: item.appearances })),
        },
        coverage: {
          rosterAvailable: roster.length > 0,
          professionalGames: history.games,
          identityMatch: "normalized_team_name" as const,
        },
        scouting: scoutingRows[0] ? {
          watched: true as const,
          reason: scoutingRows[0].reason,
          firstWatchedAt: scoutingRows[0].first_watched_at.toISOString(),
          lastUsedAt: scoutingRows[0].last_used_at.toISOString(),
          lastProjectedAt: scoutingRows[0].last_projected_at?.toISOString() ?? null,
        } : {
          watched: false as const,
          reason: null,
          firstWatchedAt: null,
          lastUsedAt: null,
          lastProjectedAt: null,
        },
      };
    });
  }

  async linkClubProfile(
    organizationId: string,
    subject: string,
    input: LinkClubInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "team:manage", async (transaction) => {
      const teams = await transaction<EsportsTeamRow[]>`
        select id, provider, name, slug, acronym, region, catalog_region, image_url, last_seen_at
        from esports_reference.teams
        where id = ${input.esportsTeamId} and active
      `;
      const team = teams[0];
      if (!team) throw new ApiError(404, "ESPORTS_TEAM_NOT_FOUND", "The esports team does not exist in the synchronized catalog");
      await transaction`
        insert into app.organization_club_links (
          organization_id, esports_team_id, auto_sync, linked_by_subject
        ) values (${organizationId}, ${team.id}, ${input.autoSync}, ${subject})
        on conflict (organization_id) do update
        set esports_team_id = excluded.esports_team_id,
            auto_sync = excluded.auto_sync,
            linked_by_subject = excluded.linked_by_subject,
            linked_at = now(),
            last_projected_at = null
      `;
      await this.projectClub(transaction, organizationId, team);
      const projectedRoster = await this.listEsportsRoster(transaction, team.id, organizationId);
      const coverage = await this.getClubCoverage(transaction, organizationId, team.id);
      await this.writeAudit(transaction, organizationId, subject, "club.linked", "esports_team", team.id, {
        provider: team.provider,
        rosterSize: projectedRoster.length,
        autoSync: input.autoSync,
      });
      return {
        status: "linked" as const,
        team: mapEsportsTeam(team),
        roster: projectedRoster.map(mapEsportsPlayer),
        coverage: mapClubCoverage(coverage),
        autoSync: input.autoSync,
        lastProjectedAt: new Date().toISOString(),
      };
    });
  }

  async listPlayers(organizationId: string, subject: string, cursor: string | undefined, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "player:read", async (transaction) => {
      const afterId = cursor ?? "0";
      const rows = await transaction<PlayerRow[]>`
        select
          p.id,
          p.team_id,
          t.name as team_name,
          p.handle,
          p.primary_role,
          p.country_code,
          p.created_at
        from app.players p
        left join app.teams t on t.id = p.team_id and t.organization_id = p.organization_id
        where p.organization_id = ${organizationId}
          and p.archived_at is null
          and p.id > ${afterId}
        order by p.id
        limit ${limit + 1}
      `;

      return page(rows, limit, mapPlayer);
    });
  }

  async createPlayer(organizationId: string, subject: string, input: CreatePlayerInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "player:manage", async (transaction) => {
      let selectedTeamName: string | null = null;
      if (input.teamId) {
        const team = await transaction<{ id: string; name: string }[]>`
          select id, name from app.teams
          where id = ${input.teamId} and organization_id = ${organizationId} and archived_at is null
        `;
        if (!team[0]) throw new ApiError(400, "INVALID_TEAM", "The selected team does not exist");
        selectedTeamName = team[0].name;
      }

      const rows = await transaction<PlayerRow[]>`
        insert into app.players (
          organization_id,
          team_id,
          handle,
          legal_name,
          primary_role,
          country_code
        ) values (
          ${organizationId},
          ${input.teamId ?? null},
          ${input.handle},
          ${input.legalName ?? null},
          ${input.primaryRole ?? null},
          ${input.countryCode ?? null}
        )
        returning
          id,
          team_id,
          null::text as team_name,
          handle,
          primary_role,
          country_code,
          created_at
      `;
      const player = rows[0];
      if (!player) throw new ApiError(500, "PLAYER_CREATE_FAILED", "The player could not be created");

      await this.writeAudit(transaction, organizationId, subject, "player.created", "player", player.id, {
        handle: player.handle,
        teamId: player.team_id,
      });

      return mapPlayer({ ...player, team_name: selectedTeamName });
    });
  }

  async listPlayerAccounts(
    organizationId: string,
    subject: string,
    playerId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "account:read", async (transaction) => {
      await this.requirePlayer(transaction, organizationId, playerId);
      const afterId = cursor ?? "0";
      const rows = await transaction<PlayerAccountRow[]>`
        select
          accounts.id,
          accounts.player_id,
          accounts.platform_region,
          accounts.game_name,
          accounts.tag_line,
          accounts.account_type,
          accounts.status,
          accounts.confidence,
          accounts.source_type,
          evidence.source_reference,
          evidence.note as evidence_note,
          resolution.status as resolution_status,
          resolution.last_error_code as resolution_error_code,
          discovery.status as discovery_status,
          discovery.last_error_code as discovery_error_code,
          discovery.last_scanned_at as discovery_last_scanned_at,
          discovery.last_discovered_count as discovery_last_discovered_count,
          discovery.last_queued_count as discovery_last_queued_count,
          accounts.created_at
        from app.player_accounts accounts
        left join app.riot_account_resolution_jobs resolution
          on resolution.organization_id = accounts.organization_id
          and resolution.player_account_id = accounts.id
        left join app.riot_match_discovery_jobs discovery
          on discovery.organization_id = accounts.organization_id
          and discovery.player_account_id = accounts.id
        left join lateral (
          select source_reference, note
          from app.account_evidence
          where organization_id = accounts.organization_id
            and player_account_id = accounts.id
          order by created_at desc, id desc
          limit 1
        ) evidence on true
        where accounts.organization_id = ${organizationId}
          and accounts.player_id = ${playerId}
          and accounts.archived_at is null
          and accounts.id > ${afterId}
        order by accounts.id
        limit ${limit + 1}
      `;

      return page(rows, limit, mapPlayerAccount);
    });
  }

  async getAccountCoverage(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "account:read", async (transaction) => {
      const rows = await transaction<AccountCoverageRow[]>`
        select
          players.id as player_id,
          players.handle,
          players.primary_role,
          teams.name as team_name,
          count(distinct accounts.id)::integer as account_count,
          (count(distinct accounts.id) filter (where accounts.status = 'verified'))::integer
            as verified_account_count,
          (count(distinct accounts.id) filter (where accounts.puuid is not null))::integer
            as riot_ready_account_count,
          (count(distinct accounts.id) filter (where discovery.last_scanned_at is not null))::integer
            as scanned_account_count,
          count(distinct attributions.ingestion_request_id)::integer as discovered_match_count,
          count(distinct organization_matches.match_id)::integer as ingested_match_count,
          max(discovery.last_scanned_at) as last_scanned_at
        from app.players players
        left join app.teams teams
          on teams.organization_id = players.organization_id and teams.id = players.team_id
        left join app.player_accounts accounts
          on accounts.organization_id = players.organization_id
          and accounts.player_id = players.id
          and accounts.archived_at is null
          and accounts.status <> 'rejected'
        left join app.riot_match_discovery_jobs discovery
          on discovery.organization_id = accounts.organization_id
          and discovery.player_account_id = accounts.id
        left join app.player_account_match_discoveries attributions
          on attributions.organization_id = accounts.organization_id
          and attributions.player_account_id = accounts.id
        left join app.organization_matches organization_matches
          on organization_matches.organization_id = attributions.organization_id
          and organization_matches.ingestion_request_id = attributions.ingestion_request_id
          and (
            organization_matches.access_expires_at is null
            or organization_matches.access_expires_at > now()
          )
        where players.organization_id = ${organizationId}
          and players.archived_at is null
          and (
            not exists (
              select 1 from app.organization_club_links current_club
              where current_club.organization_id = ${organizationId}
            )
            or exists (
              select 1
              from app.organization_club_links current_club
              join app.team_esports_links current_team
                on current_team.organization_id = current_club.organization_id
                and current_team.esports_team_id = current_club.esports_team_id
              where current_club.organization_id = ${organizationId}
                and current_team.team_id = players.team_id
            )
            or exists (
              select 1
              from app.organization_scouting_teams scouting
              join app.team_esports_links scouting_team
                on scouting_team.organization_id = scouting.organization_id
                and scouting_team.esports_team_id = scouting.esports_team_id
              where scouting.organization_id = ${organizationId}
                and scouting.active
                and scouting_team.team_id = players.team_id
            )
          )
        group by players.id, players.handle, players.primary_role, teams.name
        order by
          case players.primary_role
            when 'TOP' then 1 when 'JGL' then 2 when 'MID' then 3
            when 'BOT' then 4 when 'SUP' then 5 else 6
          end,
          players.handle
      `;
      const matchTotals = await transaction<{
        readonly discovered_match_count: number;
        readonly ingested_match_count: number;
      }[]>`
        select
          count(distinct attributions.ingestion_request_id)::integer as discovered_match_count,
          count(distinct organization_matches.match_id)::integer as ingested_match_count
        from app.players players
        join app.player_accounts accounts
          on accounts.organization_id = players.organization_id
          and accounts.player_id = players.id
          and accounts.archived_at is null
          and accounts.status <> 'rejected'
        join app.player_account_match_discoveries attributions
          on attributions.organization_id = accounts.organization_id
          and attributions.player_account_id = accounts.id
        left join app.organization_matches organization_matches
          on organization_matches.organization_id = attributions.organization_id
          and organization_matches.ingestion_request_id = attributions.ingestion_request_id
          and (
            organization_matches.access_expires_at is null
            or organization_matches.access_expires_at > now()
          )
        where players.organization_id = ${organizationId}
          and players.archived_at is null
          and (
            not exists (
              select 1 from app.organization_club_links current_club
              where current_club.organization_id = ${organizationId}
            )
            or exists (
              select 1
              from app.organization_club_links current_club
              join app.team_esports_links current_team
                on current_team.organization_id = current_club.organization_id
                and current_team.esports_team_id = current_club.esports_team_id
              where current_club.organization_id = ${organizationId}
                and current_team.team_id = players.team_id
            )
            or exists (
              select 1
              from app.organization_scouting_teams scouting
              join app.team_esports_links scouting_team
                on scouting_team.organization_id = scouting.organization_id
                and scouting_team.esports_team_id = scouting.esports_team_id
              where scouting.organization_id = ${organizationId}
                and scouting.active
                and scouting_team.team_id = players.team_id
            )
          )
      `;
      const registryRows = await transaction<ProAccountRegistryStatusRow[]>`
        select status, last_completed_at, last_account_count,
          last_projected_account_count, last_conflict_count,
          last_unresolved_player_count, last_error_code
        from esports_reference.pro_account_registry_schedules
        where registry_key = 'public_pro_accounts_v1'
      `;
      const players = rows.map(mapAccountCoveragePlayer);
      const rosterPlayers = players.length;
      const playersWithAccounts = players.filter((player) => player.accountCount > 0).length;
      const riotReadyPlayers = players.filter((player) => player.riotReadyAccountCount > 0).length;
      const scannedPlayers = players.filter((player) => player.scannedAccountCount > 0).length;

      return {
        summary: {
          rosterPlayers,
          playersWithAccounts,
          riotReadyPlayers,
          scannedPlayers,
          accountCoverage: rosterPlayers === 0 ? 0 : playersWithAccounts / rosterPlayers,
          soloqCoverage: rosterPlayers === 0 ? 0 : scannedPlayers / rosterPlayers,
          discoveredMatches: matchTotals[0]?.discovered_match_count ?? 0,
          ingestedMatches: matchTotals[0]?.ingested_match_count ?? 0,
        },
        publicRegistry: mapProAccountRegistryStatus(registryRows[0]),
        players,
      };
    });
  }

  async createPlayerAccount(
    organizationId: string,
    subject: string,
    playerId: string,
    input: CreatePlayerAccountInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "account:manage", async (transaction) => {
      await this.requirePlayer(transaction, organizationId, playerId);
      const rows = await transaction<PlayerAccountRow[]>`
        insert into app.player_accounts (
          organization_id,
          player_id,
          platform_region,
          game_name,
          tag_line,
          puuid,
          account_type,
          status,
          confidence,
          source_type
        ) values (
          ${organizationId},
          ${playerId},
          ${input.platformRegion},
          ${input.gameName},
          ${input.tagLine},
          ${input.puuid ?? null},
          ${input.accountType},
          ${input.status},
          ${input.confidence},
          ${input.sourceType}
        )
        returning
          id,
          player_id,
          platform_region,
          game_name,
          tag_line,
          account_type,
          status,
          confidence,
          source_type,
          null::text as source_reference,
          null::text as evidence_note,
          null::text as resolution_status,
          null::text as resolution_error_code,
          null::text as discovery_status,
          null::text as discovery_error_code,
          null::timestamptz as discovery_last_scanned_at,
          null::integer as discovery_last_discovered_count,
          null::integer as discovery_last_queued_count,
          created_at
      `;
      const account = rows[0];
      if (!account) throw new ApiError(500, "ACCOUNT_CREATE_FAILED", "The account could not be created");

      await transaction`
        insert into app.account_evidence (
          organization_id, player_account_id, source_type, source_reference,
          confidence, note, created_by_subject
        ) values (
          ${organizationId}, ${account.id}, ${input.sourceType},
          ${input.sourceReference ?? null}, ${input.confidence},
          ${input.evidenceNote ?? (input.sourceType === "organization" ? "Organization staff account link" : null)},
          ${subject}
        )
      `;

      const regionalRoute = riotRegionalRoute(account.platform_region);
      const shouldResolve = input.puuid == null
        && account.status === "verified"
        && ["organization", "player_confirmed", "public_documentation"].includes(account.source_type)
        && regionalRoute !== null;
      if (shouldResolve) {
        await transaction`
          insert into app.riot_account_resolution_jobs (
            organization_id, player_account_id, regional_route
          ) values (${organizationId}, ${account.id}, ${regionalRoute})
        `;
      }

      await this.writeAudit(transaction, organizationId, subject, "player_account.created", "player_account", account.id, {
        playerId,
        platformRegion: account.platform_region,
        status: account.status,
      });

      return mapPlayerAccount({
        ...account,
        resolution_status: shouldResolve ? "queued" : input.puuid ? "completed" : null,
      });
    });
  }

  async listAuditEvents(organizationId: string, subject: string, cursor: string | undefined, limit: number) {
    return withOrganizationPermission(this.database, organizationId, subject, "audit:read", async (transaction) => {
      const beforeId = cursor ?? "9223372036854775807";
      const rows = await transaction<AuditEventRow[]>`
        select id, actor_subject, action, entity_type, entity_id, metadata, occurred_at
        from app.audit_events
        where organization_id = ${organizationId}
          and id < ${beforeId}
        order by id desc
        limit ${limit + 1}
      `;

      return page(rows, limit, mapAuditEvent);
    });
  }

  private async listEsportsRoster(transaction: TenantTransaction, esportsTeamId: string, organizationId: string) {
    return transaction<EsportsRosterRow[]>`
      select players.id, player_links.player_id as projected_player_id,
        players.handle, players.first_name, players.last_name,
        coalesce(memberships.role, players.role) as role,
        players.nationality, players.image_url,
        coalesce(accounts.account_count, 0)::integer as account_count,
        coalesce(accounts.verified_account_count, 0)::integer as verified_account_count,
        coalesce(accounts.riot_ready_account_count, 0)::integer as riot_ready_account_count
      from esports_reference.roster_memberships memberships
      join esports_reference.players players on players.id = memberships.player_id
      left join app.player_esports_links player_links
        on player_links.organization_id = ${organizationId}
        and player_links.esports_player_id = players.id
      left join lateral (
        select
          count(*)::integer as account_count,
          (count(*) filter (where status = 'verified'))::integer as verified_account_count,
          (count(*) filter (where puuid is not null))::integer as riot_ready_account_count
        from app.player_accounts
        where organization_id = ${organizationId}
          and player_id = player_links.player_id
          and archived_at is null
      ) accounts on true
      where memberships.team_id = ${esportsTeamId}
        and memberships.active_to is null
        and players.active
      order by
        case coalesce(memberships.role, players.role)
          when 'TOP' then 1 when 'JGL' then 2 when 'MID' then 3
          when 'BOT' then 4 when 'SUP' then 5 when 'SUB' then 6 else 7
        end,
        players.handle
    `;
  }

  private async getClubCoverage(
    transaction: TenantTransaction,
    organizationId: string,
    esportsTeamId: string,
  ): Promise<ClubCoverageRow> {
    const rows = await transaction<ClubCoverageRow[]>`
      select
        count(distinct players.id)::integer as roster_players,
        count(distinct accounts.player_id)::integer as players_with_accounts,
        count(accounts.id)::integer as known_accounts,
        (count(accounts.id) filter (where accounts.status = 'verified'))::integer as verified_accounts,
        (count(accounts.id) filter (where accounts.puuid is not null))::integer as riot_ready_accounts,
        (
          select count(distinct fixtures.id)::integer
          from esports_reference.matches fixtures
          join esports_reference.match_teams fixture_teams on fixture_teams.match_id = fixtures.id
          where fixture_teams.team_id = ${esportsTeamId}
            and fixtures.status = 'not_started'
            and fixtures.scheduled_at between now() and now() + interval '30 days'
        ) as upcoming_fixtures,
        (
          select count(*)::integer from app.organization_matches matches
          where matches.organization_id = ${organizationId}
            and (matches.access_expires_at is null or matches.access_expires_at > now())
        ) as accessible_matches
      from app.team_esports_links team_links
      join app.players players
        on players.organization_id = team_links.organization_id
        and players.team_id = team_links.team_id
        and players.archived_at is null
      left join app.player_accounts accounts
        on accounts.organization_id = players.organization_id
        and accounts.player_id = players.id
        and accounts.archived_at is null
      where team_links.organization_id = ${organizationId}
        and team_links.esports_team_id = ${esportsTeamId}
    `;
    return rows[0] ?? emptyClubCoverageRow();
  }

  private async projectClub(
    transaction: TenantTransaction,
    organizationId: string,
    team: EsportsTeamRow,
  ): Promise<void> {
    await projectEsportsTeam(transaction, organizationId, team.id);
  }

  private async requirePlayer(transaction: TenantTransaction, organizationId: string, playerId: string): Promise<void> {
    const players = await transaction<{ id: string }[]>`
      select id from app.players
      where id = ${playerId} and organization_id = ${organizationId} and archived_at is null
    `;
    if (!players[0]) throw new ApiError(404, "PLAYER_NOT_FOUND", "The player does not exist");
  }

  private async writeAudit(
    transaction: TenantTransaction,
    organizationId: string,
    subject: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Readonly<Record<string, string | number | boolean | null | undefined>>,
  ): Promise<void> {
    await transaction`
      insert into app.audit_events (
        organization_id,
        actor_subject,
        action,
        entity_type,
        entity_id,
        metadata
      ) values (
        ${organizationId},
        ${subject},
        ${action},
        ${entityType},
        ${entityId},
        ${transaction.json(metadata)}
      )
    `;
  }
}

function page<Row, Item>(rows: readonly Row[], limit: number, mapper: (row: Row) => Item): Page<Item> {
  const hasNextPage = rows.length > limit;
  const visibleRows = hasNextPage ? rows.slice(0, limit) : rows;
  const items = visibleRows.map(mapper);
  const lastRow = visibleRows.at(-1) as ({ readonly id: string } & Row) | undefined;

  return {
    items,
    nextCursor: hasNextPage ? lastRow?.id ?? null : null,
  };
}

function mapOrganization(row: OrganizationRow) {
  return { id: row.id, name: row.name, slug: row.slug, createdAt: row.created_at.toISOString() };
}

function mapTeam(row: TeamRow) {
  return { id: row.id, name: row.name, slug: row.slug, region: row.region, createdAt: row.created_at.toISOString() };
}

function mapEsportsTeam(row: EsportsTeamRow) {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    slug: row.slug,
    acronym: row.acronym,
    region: row.region,
    catalogRegion: row.catalog_region,
    imageUrl: row.image_url,
    lastSeenAt: row.last_seen_at.toISOString(),
  };
}

function mapEsportsPlayer(row: EsportsRosterRow) {
  return {
    id: row.id,
    playerId: row.projected_player_id,
    handle: row.handle,
    firstName: row.first_name,
    lastName: row.last_name,
    role: row.role,
    nationality: row.nationality,
    imageUrl: row.image_url,
    accountCount: row.account_count,
    verifiedAccountCount: row.verified_account_count,
    riotReadyAccountCount: row.riot_ready_account_count,
  };
}

function mapClubCoverage(row: ClubCoverageRow) {
  return {
    rosterPlayers: row.roster_players,
    playersWithAccounts: row.players_with_accounts,
    knownAccounts: row.known_accounts,
    verifiedAccounts: row.verified_accounts,
    riotReadyAccounts: row.riot_ready_accounts,
    upcomingFixtures: row.upcoming_fixtures,
    accessibleMatches: row.accessible_matches,
  };
}

function emptyClubCoverage() {
  return mapClubCoverage(emptyClubCoverageRow());
}

function emptyClubCoverageRow(): ClubCoverageRow {
  return {
    roster_players: 0,
    players_with_accounts: 0,
    known_accounts: 0,
    verified_accounts: 0,
    riot_ready_accounts: 0,
    upcoming_fixtures: 0,
    accessible_matches: 0,
  };
}

function mapCatalogStatus(schedule: CatalogScheduleRow | undefined, catalogTotal: number) {
  if (schedule?.status === "processing") return "syncing" as const;
  if (schedule?.status === "backoff" || schedule?.last_error_code) return "degraded" as const;
  if (catalogTotal > 0 || schedule?.last_completed_at) return "ready" as const;
  return "awaiting_provider" as const;
}

function mapPlayer(row: PlayerRow) {
  return {
    id: row.id,
    team: row.team_id ? { id: row.team_id, name: row.team_name } : null,
    handle: row.handle,
    primaryRole: row.primary_role,
    countryCode: row.country_code,
    createdAt: row.created_at.toISOString(),
  };
}

function mapPlayerAccount(row: PlayerAccountRow) {
  return {
    id: row.id,
    playerId: row.player_id,
    platformRegion: row.platform_region,
    gameName: row.game_name,
    tagLine: row.tag_line,
    accountType: row.account_type,
    status: row.status,
    confidence: Number(row.confidence),
    sourceType: row.source_type,
    sourceReference: row.source_reference,
    evidenceNote: row.evidence_note,
    resolutionStatus: row.resolution_status,
    resolutionErrorCode: row.resolution_error_code,
    discoveryStatus: row.discovery_status,
    discoveryErrorCode: row.discovery_error_code,
    discoveryLastScannedAt: row.discovery_last_scanned_at?.toISOString() ?? null,
    discoveryLastDiscoveredCount: row.discovery_last_discovered_count,
    discoveryLastQueuedCount: row.discovery_last_queued_count,
    createdAt: row.created_at.toISOString(),
  };
}

function mapAccountCoveragePlayer(row: AccountCoverageRow) {
  return {
    playerId: row.player_id,
    handle: row.handle,
    primaryRole: row.primary_role,
    teamName: row.team_name,
    accountCount: row.account_count,
    verifiedAccountCount: row.verified_account_count,
    riotReadyAccountCount: row.riot_ready_account_count,
    scannedAccountCount: row.scanned_account_count,
    discoveredMatchCount: row.discovered_match_count,
    ingestedMatchCount: row.ingested_match_count,
    lastScannedAt: row.last_scanned_at?.toISOString() ?? null,
  };
}

function mapProAccountRegistryStatus(row: ProAccountRegistryStatusRow | undefined) {
  const state = row?.status === "processing"
    ? "syncing"
    : row?.status === "backoff" || row?.last_error_code
      ? "degraded"
      : row?.last_completed_at
        ? "ready"
        : "awaiting_source";
  return {
    state,
    lastCompletedAt: row?.last_completed_at?.toISOString() ?? null,
    accountCount: row?.last_account_count ?? 0,
    projectedAccountCount: row?.last_projected_account_count ?? 0,
    conflictCount: row?.last_conflict_count ?? 0,
    unresolvedPlayerCount: row?.last_unresolved_player_count ?? 0,
    errorCode: row?.last_error_code ?? null,
  };
}

function riotRegionalRoute(platformRegion: string): "americas" | "asia" | "europe" | "sea" | null {
  const platform = platformRegion.toUpperCase();
  if (["BR1", "LA1", "LA2", "NA1"].includes(platform)) return "americas";
  if (["JP1", "KR"].includes(platform)) return "asia";
  if (["EUN1", "EUW1", "ME1", "RU", "TR1"].includes(platform)) return "europe";
  if (["OC1", "PH2", "SG2", "TH2", "TW2", "VN2"].includes(platform)) return "sea";
  return null;
}

function mapAuditEvent(row: AuditEventRow) {
  return {
    id: row.id,
    actorSubject: row.actor_subject,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    metadata: row.metadata,
    occurredAt: row.occurred_at.toISOString(),
  };
}
