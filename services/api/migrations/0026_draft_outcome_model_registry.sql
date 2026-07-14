create table lol_analytics.draft_outcome_model_runs (
  id bigint generated always as identity primary key,
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  train_match_count integer not null check (train_match_count >= 0),
  test_match_count integer not null check (test_match_count >= 0),
  evaluation_status text not null check (evaluation_status in ('passed', 'failed', 'insufficient_data')),
  model_metrics jsonb,
  baseline_metrics jsonb,
  failure_reason text,
  intercept double precision,
  coefficients jsonb,
  created_at timestamptz not null default now(),
  unique (artifact_sha256),
  check ((evaluation_status = 'passed' and intercept is not null and coefficients is not null)
    or evaluation_status <> 'passed')
);

create index draft_outcome_model_runs_patch_idx
  on lol_analytics.draft_outcome_model_runs using gin (filters jsonb_path_ops);
create index draft_outcome_model_runs_created_idx
  on lol_analytics.draft_outcome_model_runs (created_at desc, id desc);

grant select on lol_analytics.draft_outcome_model_runs to lol_api;
grant select, insert on lol_analytics.draft_outcome_model_runs to lol_ingest;
grant usage, select on all sequences in schema lol_analytics to lol_ingest;
