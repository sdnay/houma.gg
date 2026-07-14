create schema if not exists app;
create schema if not exists app_private;

revoke all on schema app from public;
revoke all on schema app_private from public;

create or replace function app_private.current_organization_id()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select nullif(current_setting('app.current_organization_id', true), '')::bigint
$$;

create or replace function app_private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table app.organizations (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table app.organization_memberships (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  user_subject text not null check (char_length(user_subject) between 3 and 255),
  role text not null check (role in ('owner', 'admin', 'coach', 'analyst', 'player', 'viewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_subject)
);

create table app.teams (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  region text check (region is null or region ~ '^[A-Z0-9]{2,8}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, slug)
);

create table app.players (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  team_id bigint references app.teams(id) on delete set null,
  handle text not null check (char_length(handle) between 1 and 80),
  legal_name text check (legal_name is null or char_length(legal_name) between 2 and 160),
  primary_role text check (primary_role is null or primary_role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, handle)
);

create table app.player_accounts (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_id bigint not null references app.players(id) on delete cascade,
  platform_region text not null check (platform_region ~ '^[A-Z0-9]{2,8}$'),
  game_name text not null check (char_length(game_name) between 1 and 80),
  tag_line text not null check (char_length(tag_line) between 1 and 16),
  puuid text check (puuid is null or char_length(puuid) between 32 and 128),
  account_type text not null check (account_type in ('official', 'soloq', 'bootcamp', 'secondary')),
  status text not null check (status in ('verified', 'likely', 'possible', 'rejected')),
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  source_type text not null check (source_type in ('riot_api', 'organization', 'player_confirmed', 'import')),
  verified_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, platform_region, game_name, tag_line)
);

create table app.account_evidence (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_account_id bigint not null references app.player_accounts(id) on delete cascade,
  source_type text not null check (source_type in ('riot_api', 'organization', 'player_confirmed', 'import')),
  source_reference text,
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  note text check (note is null or char_length(note) <= 2000),
  created_by_subject text not null check (char_length(created_by_subject) between 3 and 255),
  created_at timestamptz not null default now()
);

create table app.audit_events (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  actor_subject text,
  action text not null check (char_length(action) between 3 and 120),
  entity_type text not null check (char_length(entity_type) between 2 and 80),
  entity_id bigint,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  occurred_at timestamptz not null default now()
);

create index organization_memberships_organization_id_idx on app.organization_memberships (organization_id);
create index organization_memberships_user_subject_idx on app.organization_memberships (user_subject);
create index teams_organization_id_idx on app.teams (organization_id);
create index teams_active_idx on app.teams (organization_id, name) where archived_at is null;
create index players_organization_id_idx on app.players (organization_id);
create index players_team_id_idx on app.players (team_id);
create index players_active_idx on app.players (organization_id, handle) where archived_at is null;
create index player_accounts_organization_id_idx on app.player_accounts (organization_id);
create index player_accounts_player_id_idx on app.player_accounts (player_id);
create index player_accounts_active_idx on app.player_accounts (organization_id, player_id) where archived_at is null;
create index account_evidence_organization_id_idx on app.account_evidence (organization_id);
create index account_evidence_player_account_id_idx on app.account_evidence (player_account_id);
create index audit_events_organization_time_idx on app.audit_events (organization_id, occurred_at desc);
create index audit_events_entity_idx on app.audit_events (organization_id, entity_type, entity_id);

create trigger organizations_set_updated_at
before update on app.organizations
for each row execute function app_private.set_updated_at();

create trigger organization_memberships_set_updated_at
before update on app.organization_memberships
for each row execute function app_private.set_updated_at();

create trigger teams_set_updated_at
before update on app.teams
for each row execute function app_private.set_updated_at();

create trigger players_set_updated_at
before update on app.players
for each row execute function app_private.set_updated_at();

create trigger player_accounts_set_updated_at
before update on app.player_accounts
for each row execute function app_private.set_updated_at();

alter table app.organizations enable row level security;
alter table app.organization_memberships enable row level security;
alter table app.teams enable row level security;
alter table app.players enable row level security;
alter table app.player_accounts enable row level security;
alter table app.account_evidence enable row level security;
alter table app.audit_events enable row level security;

alter table app.organizations force row level security;
alter table app.organization_memberships force row level security;
alter table app.teams force row level security;
alter table app.players force row level security;
alter table app.player_accounts force row level security;
alter table app.account_evidence force row level security;
alter table app.audit_events force row level security;

create policy organizations_tenant_isolation on app.organizations
  for all to lol_api
  using (id = app_private.current_organization_id())
  with check (id = app_private.current_organization_id());

create policy organization_memberships_tenant_isolation on app.organization_memberships
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy teams_tenant_isolation on app.teams
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy players_tenant_isolation on app.players
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy player_accounts_tenant_isolation on app.player_accounts
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy account_evidence_tenant_isolation on app.account_evidence
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy audit_events_tenant_isolation on app.audit_events
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

grant usage on schema app, app_private to lol_api;
grant execute on function app_private.current_organization_id() to lol_api;
grant select, update on app.organizations to lol_api;
grant select, insert, update, delete on app.organization_memberships to lol_api;
grant select, insert, update on app.teams, app.players, app.player_accounts, app.account_evidence to lol_api;
grant select, insert on app.audit_events to lol_api;
grant usage, select on all sequences in schema app to lol_api;
