alter table app.players
  add constraint players_organization_id_id_key unique (organization_id, id);

create or replace function app_private.analytics_player_account_links()
returns table (
  organization_id bigint,
  player_id bigint,
  team_id bigint,
  puuid text,
  account_status text,
  confidence numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    accounts.organization_id,
    accounts.player_id,
    players.team_id,
    accounts.puuid,
    accounts.status,
    accounts.confidence
  from app.player_accounts accounts
  join app.players players
    on players.organization_id = accounts.organization_id
   and players.id = accounts.player_id
  where accounts.puuid is not null
    and accounts.archived_at is null
    and players.archived_at is null
    and accounts.status in ('verified', 'likely')
$$;

revoke all on function app_private.analytics_player_account_links() from public;
grant execute on function app_private.analytics_player_account_links() to lol_ingest;

create table app.player_statistical_runs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_observation_count integer not null check (source_observation_count >= 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('completed', 'empty')),
  created_at timestamptz not null default now(),
  unique (organization_id, algorithm_version, spec_sha256, source_content_sha256),
  unique (organization_id, id)
);

create table app.player_champion_metrics (
  organization_id bigint not null,
  player_statistical_run_id bigint not null,
  player_id bigint not null,
  team_id bigint,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  role text not null check (role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  role_games integer not null check (role_games > 0),
  games integer not null check (games > 0),
  wins integer not null check (wins between 0 and games),
  selection_rate numeric(9, 8) not null check (selection_rate between 0 and 1),
  selection_rate_lower numeric(9, 8) not null check (selection_rate_lower between 0 and 1),
  selection_rate_upper numeric(9, 8) not null check (selection_rate_upper between 0 and 1),
  posterior_win_rate numeric(9, 8) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(9, 8) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(9, 8) not null check (win_rate_upper between 0 and 1),
  comfort_score numeric(7, 4) not null check (comfort_score between 0 and 100),
  primary key (player_statistical_run_id, player_id, patch, champion_id, role),
  foreign key (organization_id, player_statistical_run_id)
    references app.player_statistical_runs (organization_id, id) on delete cascade,
  foreign key (organization_id, player_id)
    references app.players (organization_id, id) on delete cascade,
  foreign key (organization_id, team_id)
    references app.teams (organization_id, id) on delete set null (team_id)
);

create table app.team_style_metrics (
  organization_id bigint not null,
  player_statistical_run_id bigint not null,
  team_id bigint not null,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  player_game_observations integer not null check (player_game_observations > 0),
  distinct_champions integer not null check (distinct_champions > 0),
  flex_champions integer not null check (flex_champions >= 0),
  pick_concentration numeric(9, 8) not null check (pick_concentration between 0 and 1),
  role_distribution jsonb not null check (jsonb_typeof(role_distribution) = 'object'),
  primary key (player_statistical_run_id, team_id, patch),
  foreign key (organization_id, player_statistical_run_id)
    references app.player_statistical_runs (organization_id, id) on delete cascade,
  foreign key (organization_id, team_id)
    references app.teams (organization_id, id) on delete cascade
);

create index player_statistical_runs_tenant_idx
  on app.player_statistical_runs (organization_id, created_at desc, id desc);
create index player_champion_metrics_lookup_idx
  on app.player_champion_metrics (
    organization_id, player_id, patch, role, comfort_score desc, champion_id
  );
create index team_style_metrics_lookup_idx
  on app.team_style_metrics (organization_id, team_id, patch, player_statistical_run_id desc);

alter table app.player_statistical_runs enable row level security;
alter table app.player_champion_metrics enable row level security;
alter table app.team_style_metrics enable row level security;
alter table app.player_statistical_runs force row level security;
alter table app.player_champion_metrics force row level security;
alter table app.team_style_metrics force row level security;

create policy player_statistical_runs_api_isolation on app.player_statistical_runs
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());
create policy player_champion_metrics_api_isolation on app.player_champion_metrics
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());
create policy team_style_metrics_api_isolation on app.team_style_metrics
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy player_statistical_runs_ingest_access on app.player_statistical_runs
  for all to lol_ingest using (true) with check (true);
create policy player_champion_metrics_ingest_access on app.player_champion_metrics
  for all to lol_ingest using (true) with check (true);
create policy team_style_metrics_ingest_access on app.team_style_metrics
  for all to lol_ingest using (true) with check (true);

grant select on app.player_statistical_runs, app.player_champion_metrics, app.team_style_metrics to lol_api;
grant select, insert on app.player_statistical_runs, app.player_champion_metrics, app.team_style_metrics to lol_ingest;
grant usage, select on all sequences in schema app to lol_ingest;
