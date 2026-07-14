create table esports_reference.matches (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('grid', 'pandascore')),
  external_match_id text not null check (char_length(external_match_id) between 1 and 160),
  slug text not null check (char_length(slug) between 1 and 200),
  name text not null check (char_length(name) between 1 and 240),
  status text not null check (status in ('not_started', 'running', 'finished', 'canceled', 'postponed')),
  scheduled_at timestamptz,
  begin_at timestamptz,
  end_at timestamptz,
  match_type text check (match_type is null or char_length(match_type) between 1 and 40),
  number_of_games smallint not null default 1 check (number_of_games between 1 and 9),
  league_name text check (league_name is null or char_length(league_name) between 1 and 160),
  league_slug text check (league_slug is null or char_length(league_slug) between 1 and 160),
  league_image_url text check (league_image_url is null or league_image_url like 'https://%'),
  series_name text check (series_name is null or char_length(series_name) between 1 and 200),
  tournament_name text check (tournament_name is null or char_length(tournament_name) between 1 and 200),
  catalog_region text not null default 'INTERNATIONAL'
    check (catalog_region in ('EMEA', 'KOREA', 'CHINA', 'AMERICAS', 'PACIFIC', 'INTERNATIONAL')),
  live_supported boolean not null default false,
  draft_feed_capability text not null default 'none'
    check (draft_feed_capability in ('none', 'champion_state', 'ordered_actions')),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  provider_updated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (provider, external_match_id)
);

create table esports_reference.match_teams (
  match_id bigint not null references esports_reference.matches(id) on delete cascade,
  position smallint not null check (position between 1 and 2),
  team_id bigint references esports_reference.teams(id) on delete restrict,
  external_team_id text check (external_team_id is null or char_length(external_team_id) between 1 and 160),
  name text not null check (char_length(name) between 1 and 160),
  acronym text check (acronym is null or char_length(acronym) between 1 and 24),
  image_url text check (image_url is null or image_url like 'https://%'),
  score smallint check (score is null or score between 0 and 9),
  winner boolean not null default false,
  primary key (match_id, position)
);

create table esports_reference.match_catalog_schedules (
  provider text not null check (provider in ('grid', 'pandascore')),
  scope text not null check (scope in ('upcoming', 'running')),
  status text not null default 'idle' check (status in ('idle', 'processing', 'backoff')),
  next_page integer not null default 1 check (next_page >= 1),
  page_size integer not null default 100 check (page_size between 1 and 100),
  refresh_seconds integer not null check (refresh_seconds between 15 and 86400),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_run_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  updated_at timestamptz not null default now(),
  primary key (provider, scope),
  check (
    (status = 'processing' and lease_owner is not null and lease_expires_at is not null)
    or (status <> 'processing' and lease_owner is null and lease_expires_at is null)
  )
);

insert into esports_reference.match_catalog_schedules (provider, scope, refresh_seconds)
values ('pandascore', 'running', 30), ('pandascore', 'upcoming', 600);

create index esports_matches_schedule_idx
  on esports_reference.matches (status, scheduled_at, id);
create index esports_matches_region_schedule_idx
  on esports_reference.matches (catalog_region, scheduled_at, id);
create index esports_match_teams_team_idx
  on esports_reference.match_teams (team_id, match_id);
create index esports_match_catalog_schedule_claim_idx
  on esports_reference.match_catalog_schedules (next_run_at, provider, scope)
  where status in ('idle', 'backoff', 'processing');

grant select on esports_reference.matches, esports_reference.match_teams,
  esports_reference.match_catalog_schedules to lol_api;
grant select, insert, update, delete on esports_reference.matches,
  esports_reference.match_teams, esports_reference.match_catalog_schedules to lol_ingest;
grant usage, select on all sequences in schema esports_reference to lol_ingest;
