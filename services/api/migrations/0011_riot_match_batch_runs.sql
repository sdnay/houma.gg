create table riot_match.batch_runs (
  id bigint generated always as identity primary key,
  schema_version smallint not null check (schema_version = 1),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  source_name text not null check (
    char_length(source_name) between 1 and 255
    and source_name !~ '[\\/]'
  ),
  manifest jsonb not null check (jsonb_typeof(manifest) = 'object'),
  status text not null check (status in ('running', 'completed', 'partial', 'failed')),
  requested_count integer not null check (requested_count between 1 and 1000),
  completed_count integer not null default 0 check (completed_count >= 0),
  unchanged_count integer not null default 0 check (unchanged_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  not_attempted_count integer not null default 0 check (not_attempted_count >= 0),
  started_at timestamptz not null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (status = 'running' and finished_at is null)
    or (
      status <> 'running'
      and finished_at is not null
      and completed_count + unchanged_count + failed_count + not_attempted_count = requested_count
    )
  ),
  check (status <> 'completed' or (failed_count = 0 and not_attempted_count = 0)),
  check (status <> 'failed' or (completed_count = 0 and unchanged_count = 0))
);

create table riot_match.batch_entries (
  batch_run_id bigint not null references riot_match.batch_runs(id) on delete cascade,
  ordinal integer not null check (ordinal between 1 and 1000),
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  match_id text not null check (match_id ~ '^[A-Z0-9]+_[0-9]+$'),
  ingestion_job_id bigint references riot_match.ingestion_jobs(id) on delete set null,
  outcome text not null check (
    outcome in ('pending', 'completed', 'unchanged', 'failed', 'not_attempted')
  ),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{3,80}$'),
  updated_at timestamptz not null default now(),
  primary key (batch_run_id, ordinal),
  unique (batch_run_id, regional_route, match_id),
  check (
    (outcome = 'pending' and ingestion_job_id is null and error_code is null)
    or (outcome in ('completed', 'unchanged') and ingestion_job_id is not null and error_code is null)
    or (outcome = 'failed' and ingestion_job_id is not null and error_code is not null)
    or (outcome = 'not_attempted' and ingestion_job_id is null and error_code is not null)
  )
);

create index match_batch_runs_manifest_idx
  on riot_match.batch_runs (manifest_sha256, created_at desc);
create index match_batch_entries_job_idx
  on riot_match.batch_entries (ingestion_job_id)
  where ingestion_job_id is not null;

grant select, insert, update on riot_match.batch_runs, riot_match.batch_entries to lol_ingest;
grant usage, select on all sequences in schema riot_match to lol_ingest;
