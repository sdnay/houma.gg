alter table app.teams
  add constraint teams_organization_id_id_key unique (organization_id, id);

create table app.draft_sessions (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 160),
  mode text not null check (mode in ('live', 'scenario', 'fearless')),
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  series_format text not null check (series_format in ('BO1', 'BO3', 'BO5')),
  game_number smallint not null check (game_number between 1 and 5),
  blue_team_id bigint,
  blue_team_name text not null check (char_length(blue_team_name) between 2 and 120),
  red_team_id bigint,
  red_team_name text not null check (char_length(red_team_name) between 2 and 120),
  active_side text not null check (active_side in ('blue', 'red')),
  status text not null default 'setup' check (status in ('setup', 'in_progress', 'completed', 'archived')),
  revision integer not null default 1 check (revision > 0),
  pick_order_available boolean not null default true,
  created_by_subject text not null check (char_length(created_by_subject) between 3 and 255),
  updated_by_subject text not null check (char_length(updated_by_subject) between 3 and 255),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  archived_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, blue_team_id) references app.teams (organization_id, id) on delete restrict,
  foreign key (organization_id, red_team_id) references app.teams (organization_id, id) on delete restrict,
  check (blue_team_id is null or blue_team_id <> red_team_id),
  check (game_number <= case series_format when 'BO1' then 1 when 'BO3' then 3 else 5 end)
);

create table app.draft_actions (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  draft_session_id bigint not null,
  sequence smallint not null check (sequence between 1 and 20),
  side text not null check (side in ('blue', 'red')),
  action_type text not null check (action_type in ('pick', 'ban')),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  role text check (role is null or role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  created_by_subject text not null check (char_length(created_by_subject) between 3 and 255),
  created_at timestamptz not null default now(),
  reverted_at timestamptz,
  reverted_by_subject text,
  revert_reason text check (revert_reason is null or char_length(revert_reason) between 3 and 500),
  check (action_type = 'pick' or role is null),
  check ((reverted_at is null and reverted_by_subject is null and revert_reason is null)
    or (reverted_at is not null and reverted_by_subject is not null and revert_reason is not null)),
  foreign key (organization_id, draft_session_id)
    references app.draft_sessions (organization_id, id) on delete cascade
);

create index draft_sessions_tenant_updated_idx
  on app.draft_sessions (organization_id, updated_at desc, id desc);
create index draft_actions_session_idx
  on app.draft_actions (organization_id, draft_session_id, sequence);
create unique index draft_actions_active_sequence_key
  on app.draft_actions (draft_session_id, sequence) where reverted_at is null;
create unique index draft_actions_active_champion_key
  on app.draft_actions (draft_session_id, champion_id) where reverted_at is null;

create trigger draft_sessions_set_updated_at
before update on app.draft_sessions
for each row execute function app_private.set_updated_at();

alter table app.draft_sessions enable row level security;
alter table app.draft_actions enable row level security;
alter table app.draft_sessions force row level security;
alter table app.draft_actions force row level security;

create policy draft_sessions_tenant_isolation on app.draft_sessions
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy draft_actions_tenant_isolation on app.draft_actions
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

grant select, insert, update on app.draft_sessions, app.draft_actions to lol_api;
