create table esports_reference.open_dataset_schedules (
  provider text primary key check (provider in ('oracles_elixir')),
  dataset_year smallint not null check (dataset_year between 2014 and 2200),
  status text not null default 'idle' check (status in ('idle', 'processing', 'backoff')),
  next_run_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  source_file_id text check (source_file_id is null or char_length(source_file_id) between 20 and 200),
  source_last_modified text check (
    source_last_modified is null or char_length(source_last_modified) between 1 and 160
  ),
  source_content_length bigint check (source_content_length is null or source_content_length > 0),
  source_content_sha256 text check (
    source_content_sha256 is null or source_content_sha256 ~ '^[a-f0-9]{64}$'
  ),
  imported_game_count integer not null default 0 check (imported_game_count >= 0),
  imported_action_count integer not null default 0 check (imported_action_count >= 0),
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  updated_at timestamptz not null default now(),
  check (
    (status = 'processing' and lease_owner is not null and lease_expires_at is not null)
    or (status <> 'processing' and lease_owner is null and lease_expires_at is null)
  )
);

insert into esports_reference.open_dataset_schedules (provider, dataset_year)
values ('oracles_elixir', extract(year from current_date)::smallint);

create table esports_reference.pro_games (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('oracles_elixir', 'leaguepedia', 'team_capture')),
  external_game_id text not null check (char_length(external_game_id) between 1 and 200),
  league text not null check (char_length(league) between 1 and 80),
  dataset_year smallint not null check (dataset_year between 2014 and 2200),
  split text check (split is null or char_length(split) between 1 and 80),
  playoffs boolean not null default false,
  played_at timestamptz not null,
  game_number smallint not null check (game_number between 1 and 20),
  patch text not null check (patch ~ '^[0-9]{1,2}\.[0-9]{1,2}$'),
  data_completeness text not null check (data_completeness in ('complete', 'partial')),
  first_pick_side text not null check (first_pick_side in ('blue', 'red')),
  game_length_seconds integer check (game_length_seconds is null or game_length_seconds > 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (provider, external_game_id)
);

create table esports_reference.pro_game_teams (
  pro_game_id bigint not null references esports_reference.pro_games(id) on delete cascade,
  side text not null check (side in ('blue', 'red')),
  external_team_id text check (external_team_id is null or char_length(external_team_id) between 1 and 200),
  team_name text not null check (char_length(team_name) between 1 and 160),
  result boolean not null,
  first_pick boolean not null,
  bans text[] not null,
  picks text[] not null,
  statistics jsonb not null default '{}'::jsonb check (jsonb_typeof(statistics) = 'object'),
  primary key (pro_game_id, side),
  check (cardinality(bans) <= 5),
  check (cardinality(picks) <= 5)
);

create table esports_reference.pro_game_players (
  pro_game_id bigint not null references esports_reference.pro_games(id) on delete cascade,
  participant_id smallint not null check (participant_id between 1 and 10),
  side text not null check (side in ('blue', 'red')),
  role text not null check (role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  external_player_id text check (external_player_id is null or char_length(external_player_id) between 1 and 200),
  player_handle text check (player_handle is null or char_length(player_handle) between 1 and 120),
  external_team_id text check (external_team_id is null or char_length(external_team_id) between 1 and 200),
  team_name text not null check (char_length(team_name) between 1 and 160),
  champion_name text not null check (char_length(champion_name) between 1 and 80),
  result boolean not null,
  statistics jsonb not null default '{}'::jsonb check (jsonb_typeof(statistics) = 'object'),
  primary key (pro_game_id, participant_id),
  unique (pro_game_id, side, role)
);

create table esports_reference.pro_game_draft_actions (
  pro_game_id bigint not null references esports_reference.pro_games(id) on delete cascade,
  sequence smallint not null check (sequence between 1 and 20),
  action_type text not null check (action_type in ('ban', 'pick', 'skip')),
  phase text not null check (phase in ('ban_1', 'pick_1', 'ban_2', 'pick_2')),
  side text not null check (side in ('blue', 'red')),
  team_name text not null check (char_length(team_name) between 1 and 160),
  champion_name text check (champion_name is null or char_length(champion_name) between 1 and 80),
  primary key (pro_game_id, sequence),
  check (
    (action_type = 'skip' and champion_name is null)
    or (action_type <> 'skip' and champion_name is not null)
  )
);

create index esports_pro_games_played_idx
  on esports_reference.pro_games (played_at desc, id desc);
create index esports_pro_games_patch_idx
  on esports_reference.pro_games (patch, played_at desc, id desc);
create index esports_pro_game_teams_identity_idx
  on esports_reference.pro_game_teams (external_team_id, pro_game_id)
  where external_team_id is not null;
create index esports_pro_game_teams_name_idx
  on esports_reference.pro_game_teams (lower(team_name), pro_game_id);
create index esports_pro_game_players_champion_role_idx
  on esports_reference.pro_game_players (champion_name, role, pro_game_id);
create index esports_pro_game_players_identity_idx
  on esports_reference.pro_game_players (external_player_id, pro_game_id)
  where external_player_id is not null;
create index esports_pro_game_draft_champion_idx
  on esports_reference.pro_game_draft_actions (champion_name, action_type, pro_game_id)
  where champion_name is not null;
create index esports_open_dataset_schedule_claim_idx
  on esports_reference.open_dataset_schedules (next_run_at, provider)
  where status in ('idle', 'backoff', 'processing');

grant select on esports_reference.open_dataset_schedules, esports_reference.pro_games,
  esports_reference.pro_game_teams, esports_reference.pro_game_players,
  esports_reference.pro_game_draft_actions to lol_api;
grant select, insert, update, delete on esports_reference.open_dataset_schedules,
  esports_reference.pro_games, esports_reference.pro_game_teams, esports_reference.pro_game_players,
  esports_reference.pro_game_draft_actions to lol_ingest;
grant usage, select on all sequences in schema esports_reference to lol_ingest;
