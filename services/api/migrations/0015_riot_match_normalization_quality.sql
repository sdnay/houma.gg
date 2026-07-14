create table riot_match.normalization_reports (
  ingestion_job_id bigint primary key
    references riot_match.ingestion_jobs(id) on delete cascade,
  match_id text not null check (match_id ~ '^[A-Z0-9]+_[0-9]+$'),
  status text not null check (status in ('passed', 'warning')),
  counts jsonb not null check (jsonb_typeof(counts) = 'object'),
  created_at timestamptz not null default now()
);

create table riot_match.normalization_checks (
  ingestion_job_id bigint not null
    references riot_match.normalization_reports(ingestion_job_id) on delete cascade,
  check_name text not null check (check_name ~ '^[a-z][a-z0-9_]{2,80}$'),
  status text not null check (status in ('passed', 'warning')),
  observed jsonb not null check (jsonb_typeof(observed) = 'object'),
  expectation text not null check (char_length(expectation) between 1 and 500),
  details jsonb not null default '[]'::jsonb check (jsonb_typeof(details) = 'array'),
  primary key (ingestion_job_id, check_name)
);

create index match_normalization_reports_latest_idx
  on riot_match.normalization_reports (match_id, created_at desc, ingestion_job_id desc);

grant select on
  riot_match.normalization_reports,
  riot_match.normalization_checks
to lol_api;

grant select, insert on
  riot_match.normalization_reports,
  riot_match.normalization_checks
to lol_ingest;
