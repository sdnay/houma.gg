create table app.organization_scouting_teams (
  organization_id bigint not null references app.organizations(id) on delete cascade,
  esports_team_id bigint not null references esports_reference.teams(id) on delete restrict,
  reason text not null check (reason in ('draft_opponent', 'manual_scouting')),
  active boolean not null default true,
  first_watched_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  last_projected_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (organization_id, esports_team_id)
);

create index organization_scouting_teams_active_idx
  on app.organization_scouting_teams (organization_id, last_used_at desc, esports_team_id)
  where active;

create trigger organization_scouting_teams_set_updated_at
before update on app.organization_scouting_teams
for each row execute function app_private.set_updated_at();

alter table app.organization_scouting_teams enable row level security;
alter table app.organization_scouting_teams force row level security;

create policy organization_scouting_teams_api_tenant_isolation
  on app.organization_scouting_teams
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy organization_scouting_teams_ingest_access
  on app.organization_scouting_teams
  for all to lol_ingest using (true) with check (true);

insert into app.organization_scouting_teams (
  organization_id, esports_team_id, reason, last_used_at
)
select
  sessions.organization_id,
  case
    when sessions.active_side = 'blue' then sessions.red_esports_team_id
    else sessions.blue_esports_team_id
  end,
  'draft_opponent',
  max(sessions.updated_at)
from app.draft_sessions sessions
where sessions.archived_at is null
  and case
    when sessions.active_side = 'blue' then sessions.red_esports_team_id
    else sessions.blue_esports_team_id
  end is not null
group by sessions.organization_id, case
  when sessions.active_side = 'blue' then sessions.red_esports_team_id
  else sessions.blue_esports_team_id
end
on conflict (organization_id, esports_team_id) do update
set active = true, last_used_at = excluded.last_used_at;

grant select, insert, update on app.organization_scouting_teams to lol_api, lol_ingest;
