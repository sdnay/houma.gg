create schema riot_match;
create schema riot_match_private;

revoke all on schema riot_match from public;
revoke all on schema riot_match_private from public;

create table riot_match.ingestion_jobs (
  id bigint generated always as identity primary key,
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  match_id text not null check (match_id ~ '^[A-Z0-9]+_[0-9]+$'),
  status text not null check (status in ('running', 'completed', 'unchanged', 'failed')),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{3,80}$'),
  error_summary text check (error_summary is null or char_length(error_summary) <= 1000),
  started_at timestamptz not null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (status = 'running' and finished_at is null)
    or (status <> 'running' and finished_at is not null)
  )
);

create table riot_match_private.source_documents (
  id bigint generated always as identity primary key,
  document_type text not null check (document_type in ('match', 'timeline')),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint not null check (byte_size > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  first_source_url text not null check (first_source_url like 'https://%'),
  first_fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (document_type, sha256)
);

create table riot_match_private.job_documents (
  ingestion_job_id bigint not null references riot_match.ingestion_jobs(id) on delete cascade,
  document_type text not null check (document_type in ('match', 'timeline')),
  source_document_id bigint not null references riot_match_private.source_documents(id) on delete restrict,
  source_url text not null check (source_url like 'https://%'),
  fetched_at timestamptz not null,
  primary key (ingestion_job_id, document_type)
);

create table riot_match.matches (
  match_id text primary key check (match_id ~ '^[A-Z0-9]+_[0-9]+$'),
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  data_version text not null check (char_length(data_version) between 1 and 20),
  game_id bigint not null,
  platform_id text not null check (platform_id ~ '^[A-Z0-9]{2,8}$'),
  game_creation timestamptz not null,
  game_start timestamptz,
  game_end timestamptz,
  game_duration_seconds integer not null check (game_duration_seconds >= 0),
  game_mode text not null check (char_length(game_mode) between 1 and 40),
  game_type text not null check (char_length(game_type) between 1 and 40),
  game_version text not null check (char_length(game_version) between 1 and 80),
  map_id integer not null check (map_id >= 0),
  queue_id integer not null check (queue_id >= 0),
  tournament_code text check (tournament_code is null or char_length(tournament_code) <= 120),
  match_document_id bigint not null references riot_match_private.source_documents(id) on delete restrict,
  timeline_document_id bigint references riot_match_private.source_documents(id) on delete restrict,
  match_sha256 text not null check (match_sha256 ~ '^[a-f0-9]{64}$'),
  timeline_sha256 text check (timeline_sha256 is null or timeline_sha256 ~ '^[a-f0-9]{64}$'),
  first_ingested_at timestamptz not null,
  last_ingested_at timestamptz not null,
  last_ingestion_job_id bigint not null references riot_match.ingestion_jobs(id) on delete restrict,
  check (last_ingested_at >= first_ingested_at),
  check (game_end is null or game_start is null or game_end >= game_start)
);

create table riot_match.teams (
  match_id text not null references riot_match.matches(match_id) on delete cascade,
  team_id integer not null check (team_id in (100, 200)),
  win boolean not null,
  bans jsonb not null default '[]'::jsonb check (jsonb_typeof(bans) = 'array'),
  primary key (match_id, team_id)
);

create table riot_match.participants (
  match_id text not null references riot_match.matches(match_id) on delete cascade,
  participant_id integer not null check (participant_id between 1 and 20),
  team_id integer not null check (team_id in (100, 200)),
  champion_id integer not null check (champion_id > 0),
  champion_name text not null check (char_length(champion_name) between 1 and 120),
  team_position text not null check (char_length(team_position) <= 20),
  individual_position text not null check (char_length(individual_position) <= 20),
  win boolean not null,
  kills integer not null check (kills >= 0),
  deaths integer not null check (deaths >= 0),
  assists integer not null check (assists >= 0),
  items integer[] not null check (cardinality(items) = 7),
  primary key (match_id, participant_id)
);

create index match_ingestion_jobs_match_time_idx
  on riot_match.ingestion_jobs (regional_route, match_id, created_at desc);
create index match_source_documents_sha_idx
  on riot_match_private.source_documents (sha256);
create index match_job_documents_source_idx
  on riot_match_private.job_documents (source_document_id);
create index matches_queue_creation_idx
  on riot_match.matches (queue_id, game_creation desc);
create index match_participants_champion_idx
  on riot_match.participants (champion_id, match_id);
create index match_participants_team_idx
  on riot_match.participants (match_id, team_id);

grant usage on schema riot_match to lol_api, lol_ingest;
grant usage on schema riot_match_private to lol_ingest;

grant select on riot_match.matches, riot_match.teams, riot_match.participants to lol_api;

grant select, insert, update on riot_match.ingestion_jobs, riot_match.matches to lol_ingest;
grant select, insert, update, delete on riot_match.teams, riot_match.participants to lol_ingest;
grant select, insert on
  riot_match_private.source_documents,
  riot_match_private.job_documents
to lol_ingest;

grant usage, select on all sequences in schema riot_match to lol_ingest;
grant usage, select on all sequences in schema riot_match_private to lol_ingest;
