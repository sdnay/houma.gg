create schema esports_reference;

revoke all on schema esports_reference from public;

create table esports_reference.sync_runs (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('grid', 'pandascore')),
  resource_type text not null check (resource_type in ('team_roster', 'competition_schedule')),
  external_resource_id text not null check (char_length(external_resource_id) between 1 and 160),
  status text not null check (status in ('running', 'completed', 'unchanged', 'failed')),
  source_content_sha256 text check (source_content_sha256 is null or source_content_sha256 ~ '^[a-f0-9]{64}$'),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{3,80}$'),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check (
    (status = 'running' and finished_at is null)
    or (status <> 'running' and finished_at is not null)
  )
);

create table esports_reference.teams (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('grid', 'pandascore')),
  external_team_id text not null check (char_length(external_team_id) between 1 and 160),
  slug text not null check (char_length(slug) between 1 and 160),
  name text not null check (char_length(name) between 2 and 160),
  acronym text check (acronym is null or char_length(acronym) between 1 and 24),
  region text check (region is null or char_length(region) between 2 and 80),
  image_url text check (image_url is null or image_url like 'https://%'),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  provider_updated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active boolean not null default true,
  unique (provider, external_team_id),
  unique (provider, slug)
);

create table esports_reference.players (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('grid', 'pandascore')),
  external_player_id text not null check (char_length(external_player_id) between 1 and 160),
  slug text not null check (char_length(slug) between 1 and 160),
  handle text not null check (char_length(handle) between 1 and 100),
  first_name text check (first_name is null or char_length(first_name) between 1 and 100),
  last_name text check (last_name is null or char_length(last_name) between 1 and 100),
  role text check (role is null or role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP', 'SUB', 'COACH')),
  nationality text check (nationality is null or nationality ~ '^[A-Z]{2}$'),
  image_url text check (image_url is null or image_url like 'https://%'),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  provider_updated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active boolean not null default true,
  unique (provider, external_player_id),
  unique (provider, slug)
);

create table esports_reference.roster_memberships (
  id bigint generated always as identity primary key,
  team_id bigint not null references esports_reference.teams(id) on delete restrict,
  player_id bigint not null references esports_reference.players(id) on delete restrict,
  role text check (role is null or role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP', 'SUB', 'COACH')),
  active_from timestamptz not null default now(),
  active_to timestamptz,
  source_sync_run_id bigint not null references esports_reference.sync_runs(id) on delete restrict,
  check (active_to is null or active_to >= active_from)
);

create unique index esports_roster_active_member_key
  on esports_reference.roster_memberships (team_id, player_id)
  where active_to is null;
create index esports_teams_name_search_idx
  on esports_reference.teams (lower(name), provider, id) where active;
create index esports_players_handle_search_idx
  on esports_reference.players (lower(handle), provider, id) where active;
create index esports_roster_team_history_idx
  on esports_reference.roster_memberships (team_id, active_from desc, id desc);

create table app.organization_club_links (
  organization_id bigint primary key references app.organizations(id) on delete cascade,
  esports_team_id bigint not null references esports_reference.teams(id) on delete restrict,
  auto_sync boolean not null default true,
  linked_by_subject text not null check (char_length(linked_by_subject) between 3 and 255),
  linked_at timestamptz not null default now(),
  last_projected_at timestamptz,
  updated_at timestamptz not null default now()
);

create table app.team_esports_links (
  organization_id bigint not null references app.organizations(id) on delete cascade,
  team_id bigint not null references app.teams(id) on delete cascade,
  esports_team_id bigint not null references esports_reference.teams(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (organization_id, team_id),
  unique (organization_id, esports_team_id)
);

create table app.player_esports_links (
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_id bigint not null references app.players(id) on delete cascade,
  esports_player_id bigint not null references esports_reference.players(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (organization_id, player_id),
  unique (organization_id, esports_player_id)
);

create index organization_club_links_esports_team_idx
  on app.organization_club_links (esports_team_id, organization_id);

create trigger organization_club_links_set_updated_at
before update on app.organization_club_links
for each row execute function app_private.set_updated_at();

alter table app.organization_club_links enable row level security;
alter table app.organization_club_links force row level security;
alter table app.team_esports_links enable row level security;
alter table app.team_esports_links force row level security;
alter table app.player_esports_links enable row level security;
alter table app.player_esports_links force row level security;

create policy organization_club_links_api_tenant_isolation on app.organization_club_links
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy organization_club_links_ingest_access on app.organization_club_links
  for all to lol_ingest using (true) with check (true);

create policy team_esports_links_api_tenant_isolation on app.team_esports_links
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));
create policy player_esports_links_api_tenant_isolation on app.player_esports_links
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));
create policy team_esports_links_ingest_access on app.team_esports_links
  for all to lol_ingest using (true) with check (true);
create policy player_esports_links_ingest_access on app.player_esports_links
  for all to lol_ingest using (true) with check (true);
create policy teams_esports_ingest_access on app.teams
  for all to lol_ingest using (true) with check (true);
create policy players_esports_ingest_access on app.players
  for all to lol_ingest using (true) with check (true);

grant usage on schema esports_reference to lol_api, lol_ingest;
grant select on all tables in schema esports_reference to lol_api;
grant select, insert, update on all tables in schema esports_reference to lol_ingest;
grant usage, select on all sequences in schema esports_reference to lol_ingest;
grant select, insert, update on
  app.organization_club_links,
  app.team_esports_links,
  app.player_esports_links
to lol_api, lol_ingest;
grant select, insert, update on app.teams, app.players to lol_ingest;
