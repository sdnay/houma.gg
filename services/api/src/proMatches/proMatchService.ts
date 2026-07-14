import type { DatabaseClient } from "../database/client";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import type { ProMatchQuery } from "./schemas";

interface ProMatchRow {
  readonly id: string;
  readonly provider: "grid" | "pandascore";
  readonly name: string;
  readonly status: "not_started" | "running" | "finished" | "canceled" | "postponed";
  readonly scheduled_at: Date | null;
  readonly begin_at: Date | null;
  readonly end_at: Date | null;
  readonly match_type: string | null;
  readonly number_of_games: number;
  readonly league_name: string | null;
  readonly league_slug: string | null;
  readonly league_image_url: string | null;
  readonly series_name: string | null;
  readonly tournament_name: string | null;
  readonly catalog_region: "EMEA" | "KOREA" | "CHINA" | "AMERICAS" | "PACIFIC" | "INTERNATIONAL";
  readonly live_supported: boolean;
  readonly draft_feed_capability: "none" | "champion_state" | "ordered_actions";
  readonly last_seen_at: Date;
  readonly opponents: unknown;
}

interface LinkedClubRow {
  readonly id: string;
  readonly name: string;
  readonly acronym: string | null;
  readonly image_url: string | null;
  readonly catalog_region: ProMatchRow["catalog_region"];
}

interface ScheduleStatusRow {
  readonly processing: boolean;
  readonly degraded: boolean;
  readonly last_completed_at: Date | null;
}

interface OpenDataCoverageRow {
  readonly status: "idle" | "processing" | "backoff";
  readonly game_count: number;
  readonly action_count: number;
  readonly team_count: number;
  readonly latest_game_at: Date | null;
  readonly last_completed_at: Date | null;
}

interface MatchOpponent {
  readonly position: number;
  readonly teamId: string | null;
  readonly name: string;
  readonly acronym: string | null;
  readonly imageUrl: string | null;
  readonly score: number | null;
  readonly winner: boolean;
}

export class ProMatchService {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string, subject: string, query: ProMatchQuery) {
    return withOrganizationPermission(this.database, organizationId, subject, "organization:read", async (transaction) => {
      const linkedClubs = await transaction<LinkedClubRow[]>`
        select teams.id, teams.name, teams.acronym, teams.image_url, teams.catalog_region
        from app.organization_club_links links
        join esports_reference.teams teams on teams.id = links.esports_team_id
        where links.organization_id = ${organizationId}
      `;
      const linkedClub = linkedClubs[0] ?? null;
      const rows = query.view === "club" && linkedClub === null
        ? []
        : await transaction<ProMatchRow[]>`
          select matches.id, matches.provider, matches.name, matches.status,
            matches.scheduled_at, matches.begin_at, matches.end_at,
            matches.match_type, matches.number_of_games, matches.league_name,
            matches.league_slug, matches.league_image_url, matches.series_name,
            matches.tournament_name, matches.catalog_region, matches.live_supported,
            matches.draft_feed_capability, matches.last_seen_at,
            coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'position', match_teams.position,
                  'teamId', match_teams.team_id::text,
                  'name', match_teams.name,
                  'acronym', match_teams.acronym,
                  'imageUrl', match_teams.image_url,
                  'score', match_teams.score,
                  'winner', match_teams.winner
                ) order by match_teams.position
              ) filter (where match_teams.position is not null),
              '[]'::jsonb
            ) as opponents
          from esports_reference.matches matches
          left join esports_reference.match_teams match_teams on match_teams.match_id = matches.id
          where (${query.region ?? null}::text is null or matches.catalog_region = ${query.region ?? null})
            and (${query.view}::text <> 'live' or matches.status = 'running')
            and (${query.view}::text <> 'club' or exists (
              select 1 from esports_reference.match_teams selected_club
              where selected_club.match_id = matches.id
                and selected_club.team_id = ${linkedClub?.id ?? null}
            ))
            and (
              matches.status = 'running'
              or matches.scheduled_at between now() - interval '12 hours' and now() + interval '30 days'
            )
          group by matches.id
          order by
            case matches.status when 'running' then 0 when 'not_started' then 1 else 2 end,
            matches.scheduled_at nulls last,
            matches.id
          limit ${query.limit}
        `;
      const scheduleRows = await transaction<ScheduleStatusRow[]>`
        select
          bool_or(status = 'processing') as processing,
          bool_or(status = 'backoff' or last_error_code is not null) as degraded,
          max(last_completed_at) as last_completed_at
        from esports_reference.match_catalog_schedules
      `;
      const schedule = scheduleRows[0];
      const openDataRows = await transaction<OpenDataCoverageRow[]>`
        select schedules.status,
          (select count(*)::integer from esports_reference.pro_games
            where provider = 'oracles_elixir') as game_count,
          (select count(*)::integer from esports_reference.pro_game_draft_actions) as action_count,
          (select count(distinct lower(team_name))::integer
            from esports_reference.pro_game_teams) as team_count,
          (select max(played_at) from esports_reference.pro_games
            where provider = 'oracles_elixir') as latest_game_at,
          schedules.last_completed_at
        from esports_reference.open_dataset_schedules schedules
        where schedules.provider = 'oracles_elixir'
      `;
      const openData = openDataRows[0];
      return {
        items: rows.map(mapProMatch),
        linkedClub: linkedClub ? {
          id: linkedClub.id,
          name: linkedClub.name,
          acronym: linkedClub.acronym,
          imageUrl: linkedClub.image_url,
          catalogRegion: linkedClub.catalog_region,
        } : null,
        providerStatus: mapProviderStatus(schedule, rows.length),
        lastSynchronizedAt: schedule?.last_completed_at?.toISOString() ?? null,
        openData: {
          source: "Oracle's Elixir" as const,
          access: "public_no_account" as const,
          status: mapOpenDataStatus(openData),
          gameCount: openData?.game_count ?? 0,
          orderedActionCount: openData?.action_count ?? 0,
          teamCount: openData?.team_count ?? 0,
          latestGameAt: openData?.latest_game_at?.toISOString() ?? null,
          lastSynchronizedAt: openData?.last_completed_at?.toISOString() ?? null,
        },
        serverTime: new Date().toISOString(),
      };
    });
  }
}

function mapProMatch(row: ProMatchRow) {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    status: row.status,
    scheduledAt: row.scheduled_at?.toISOString() ?? null,
    beginAt: row.begin_at?.toISOString() ?? null,
    endAt: row.end_at?.toISOString() ?? null,
    matchType: row.match_type,
    numberOfGames: row.number_of_games,
    league: row.league_name ? {
      name: row.league_name,
      slug: row.league_slug,
      imageUrl: row.league_image_url,
    } : null,
    seriesName: row.series_name,
    tournamentName: row.tournament_name,
    catalogRegion: row.catalog_region,
    liveSupported: row.live_supported,
    draftFeedCapability: row.draft_feed_capability,
    opponents: mapOpponents(row.opponents),
    lastSeenAt: row.last_seen_at.toISOString(),
  };
}

function mapOpponents(value: unknown): readonly MatchOpponent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.name !== "string" || typeof row.position !== "number") return [];
    return [{
      position: row.position,
      teamId: typeof row.teamId === "string" ? row.teamId : null,
      name: row.name,
      acronym: typeof row.acronym === "string" ? row.acronym : null,
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl : null,
      score: typeof row.score === "number" ? row.score : null,
      winner: row.winner === true,
    }];
  });
}

function mapProviderStatus(schedule: ScheduleStatusRow | undefined, matchCount: number) {
  if (schedule?.processing) return "syncing" as const;
  if (schedule?.degraded) return "degraded" as const;
  if (schedule?.last_completed_at || matchCount > 0) return "ready" as const;
  return "awaiting_provider" as const;
}

function mapOpenDataStatus(row: OpenDataCoverageRow | undefined) {
  if (row?.status === "processing") return "syncing" as const;
  if (row?.status === "backoff") return "degraded" as const;
  if (row?.last_completed_at || (row?.game_count ?? 0) > 0) return "ready" as const;
  return "awaiting_import" as const;
}
