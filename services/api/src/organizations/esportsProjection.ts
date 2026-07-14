import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";

interface ProjectionTeamRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly region: string | null;
}

interface ProjectionPlayerRow {
  readonly id: string;
  readonly handle: string;
  readonly first_name: string | null;
  readonly last_name: string | null;
  readonly role: string | null;
  readonly nationality: string | null;
}

export interface EsportsProjectionResult {
  readonly teamId: string;
  readonly playerCount: number;
}

export async function projectEsportsTeam(
  transaction: TenantTransaction,
  organizationId: string,
  esportsTeamId: string,
): Promise<EsportsProjectionResult> {
  const teams = await transaction<ProjectionTeamRow[]>`
    select id, name, slug, region from esports_reference.teams
    where id = ${esportsTeamId} and active
  `;
  const team = teams[0];
  if (!team) throw new ApiError(404, "ESPORTS_TEAM_NOT_FOUND", "The esports team does not exist in the active catalog");
  const roster = await transaction<ProjectionPlayerRow[]>`
    select players.id, players.handle, players.first_name, players.last_name,
      coalesce(memberships.role, players.role) as role, players.nationality
    from esports_reference.roster_memberships memberships
    join esports_reference.players players on players.id = memberships.player_id
    where memberships.team_id = ${esportsTeamId}
      and memberships.active_to is null
      and players.active
    order by players.id
  `;

  const links = await transaction<{ readonly team_id: string }[]>`
    select team_id from app.team_esports_links
    where organization_id = ${organizationId} and esports_team_id = ${team.id}
  `;
  let teamId = links[0]?.team_id;
  if (teamId) {
    await transaction`
      update app.teams set name = ${team.name}, region = ${appRegion(team.region)}, archived_at = null
      where organization_id = ${organizationId} and id = ${teamId}
    `;
  } else {
    const projected = await transaction<{ readonly id: string }[]>`
      insert into app.teams (organization_id, name, slug, region)
      values (${organizationId}, ${team.name}, ${appSlug(team.slug)}, ${appRegion(team.region)})
      on conflict (organization_id, slug) do update
      set name = excluded.name, region = excluded.region, archived_at = null
      returning id
    `;
    teamId = projected[0]?.id;
    if (!teamId) throw new ApiError(500, "ESPORTS_PROJECTION_FAILED", "The esports team could not be projected");
    await transaction`
      insert into app.team_esports_links (organization_id, team_id, esports_team_id)
      values (${organizationId}, ${teamId}, ${team.id})
      on conflict (organization_id, team_id) do update set esports_team_id = excluded.esports_team_id
    `;
  }

  for (const player of roster) {
    const links = await transaction<{ readonly player_id: string }[]>`
      select player_id from app.player_esports_links
      where organization_id = ${organizationId} and esports_player_id = ${player.id}
    `;
    const role = player.role && ["TOP", "JGL", "MID", "BOT", "SUP"].includes(player.role) ? player.role : null;
    let playerId = links[0]?.player_id;
    if (playerId) {
      await transaction`
        update app.players set team_id = ${teamId}, handle = ${player.handle}, primary_role = ${role},
          country_code = ${player.nationality}, archived_at = null
        where organization_id = ${organizationId} and id = ${playerId}
      `;
    } else {
      const projected = await transaction<{ readonly id: string }[]>`
        insert into app.players (organization_id, team_id, handle, legal_name, primary_role, country_code)
        values (${organizationId}, ${teamId}, ${player.handle}, ${legalName(player)}, ${role}, ${player.nationality})
        on conflict (organization_id, handle) do update
        set team_id = excluded.team_id, primary_role = excluded.primary_role,
          country_code = excluded.country_code, archived_at = null
        returning id
      `;
      playerId = projected[0]?.id;
      if (!playerId) throw new ApiError(500, "ESPORTS_PROJECTION_FAILED", "An esports player could not be projected");
      await transaction`
        insert into app.player_esports_links (organization_id, player_id, esports_player_id)
        values (${organizationId}, ${playerId}, ${player.id})
        on conflict (organization_id, player_id) do update set esports_player_id = excluded.esports_player_id
      `;
    }
  }

  const currentPlayerIds = roster.map((player) => player.id);
  await transaction`
    update app.players players set team_id = null
    from app.player_esports_links links
    where links.organization_id = ${organizationId}
      and players.organization_id = links.organization_id
      and players.id = links.player_id
      and players.team_id = ${teamId}
      and not (links.esports_player_id = any(${currentPlayerIds}::bigint[]))
  `;
  await transaction`
    update app.organization_club_links set last_projected_at = now()
    where organization_id = ${organizationId} and esports_team_id = ${team.id}
  `;
  return { teamId, playerCount: roster.length };
}

function appSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || "esports-team";
}

function appRegion(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return normalized.length >= 2 && normalized.length <= 8 ? normalized : null;
}

function legalName(player: ProjectionPlayerRow): string | null {
  const value = [player.first_name, player.last_name].filter(Boolean).join(" ");
  return value.length >= 2 ? value : null;
}
