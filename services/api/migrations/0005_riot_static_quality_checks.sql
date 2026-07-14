alter table riot_static.ingestion_runs
  add column quality_status text not null default 'not_evaluated'
  check (quality_status in ('not_evaluated', 'passed', 'warning', 'failed'));

create table riot_static.quality_checks (
  id bigint generated always as identity primary key,
  ingestion_run_id bigint not null references riot_static.ingestion_runs(id) on delete cascade,
  check_name text not null check (check_name ~ '^[a-z0-9_]+$'),
  status text not null check (status in ('passed', 'warning', 'failed')),
  observed jsonb not null check (jsonb_typeof(observed) = 'object'),
  expectation text not null check (char_length(expectation) between 1 and 500),
  details jsonb not null default '[]'::jsonb check (jsonb_typeof(details) = 'array'),
  created_at timestamptz not null default now(),
  unique (ingestion_run_id, check_name)
);

create index quality_checks_run_status_idx
  on riot_static.quality_checks (ingestion_run_id, status);

grant select on riot_static.quality_checks to lol_api;
grant select, insert on riot_static.quality_checks to lol_ingest;
grant usage, select on sequence riot_static.quality_checks_id_seq to lol_ingest;
