create table app.draft_series (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 160),
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  series_format text not null check (series_format in ('BO3', 'BO5')),
  ruleset text not null default 'full_fearless_global_v1'
    check (ruleset = 'full_fearless_global_v1'),
  team_a_id bigint,
  team_a_name text not null check (char_length(team_a_name) between 2 and 120),
  team_b_id bigint,
  team_b_name text not null check (char_length(team_b_name) between 2 and 120),
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  revision integer not null default 1 check (revision > 0),
  created_by_subject text not null check (char_length(created_by_subject) between 3 and 255),
  updated_by_subject text not null check (char_length(updated_by_subject) between 3 and 255),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, team_a_id) references app.teams (organization_id, id) on delete restrict,
  foreign key (organization_id, team_b_id) references app.teams (organization_id, id) on delete restrict,
  check (team_a_id is null or team_a_id <> team_b_id),
  check (lower(team_a_name) <> lower(team_b_name))
);

alter table app.draft_sessions add column series_id bigint;
alter table app.draft_sessions add constraint draft_sessions_series_fkey
  foreign key (organization_id, series_id)
  references app.draft_series (organization_id, id) on delete restrict;
alter table app.draft_sessions add constraint draft_sessions_fearless_series_check
  check ((mode = 'fearless' and series_id is not null)
    or (mode <> 'fearless' and series_id is null)) not valid;

create index draft_series_tenant_updated_idx
  on app.draft_series (organization_id, updated_at desc, id desc);
create index draft_sessions_series_game_idx
  on app.draft_sessions (organization_id, series_id, game_number)
  where series_id is not null;
create unique index draft_sessions_active_series_game_key
  on app.draft_sessions (organization_id, series_id, game_number)
  where series_id is not null and archived_at is null;

create trigger draft_series_set_updated_at
before update on app.draft_series
for each row execute function app_private.set_updated_at();

alter table app.draft_series enable row level security;
alter table app.draft_series force row level security;

create policy draft_series_tenant_isolation on app.draft_series
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

grant select, insert, update on app.draft_series to lol_api;
grant usage, select on all sequences in schema app to lol_api;
