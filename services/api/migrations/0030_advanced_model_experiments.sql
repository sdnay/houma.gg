create table lol_analytics.advanced_model_experiments (
  id bigint generated always as identity primary key,
  candidate_family text not null check (candidate_family in (
    'sequence_transformer', 'hierarchical_bayesian', 'champion_gnn',
    'mcts_value_policy', 'fearless_series', 'causal_adaptation'
  )),
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,100}$'),
  baseline_algorithm_version text not null check (baseline_algorithm_version ~ '^[a-z0-9._-]{3,100}$'),
  dataset_spec jsonb not null check (jsonb_typeof(dataset_spec) = 'object'),
  temporal_split jsonb not null check (jsonb_typeof(temporal_split) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  observation_count integer not null check (observation_count >= 0),
  candidate_metrics jsonb,
  baseline_metrics jsonb,
  paired_intervals jsonb,
  drift_metrics jsonb,
  cost_metrics jsonb,
  evaluation_status text not null check (evaluation_status in (
    'passed', 'failed', 'insufficient_data'
  )),
  promotion_decision text not null check (promotion_decision in (
    'promote', 'reject', 'hold'
  )),
  reason text,
  rollback_artifact_sha256 text check (
    rollback_artifact_sha256 is null or rollback_artifact_sha256 ~ '^[a-f0-9]{64}$'
  ),
  created_at timestamptz not null default now(),
  unique (artifact_sha256),
  check (
    (promotion_decision = 'promote' and evaluation_status = 'passed'
      and rollback_artifact_sha256 is not null)
    or promotion_decision <> 'promote'
  )
);

create index advanced_model_experiments_family_idx
  on lol_analytics.advanced_model_experiments (
    candidate_family, created_at desc, id desc
  );
create index advanced_model_experiments_dataset_idx
  on lol_analytics.advanced_model_experiments using gin (dataset_spec jsonb_path_ops);

grant select on lol_analytics.advanced_model_experiments to lol_api;
grant select, insert on lol_analytics.advanced_model_experiments to lol_ingest;
grant usage, select on all sequences in schema lol_analytics to lol_ingest;
