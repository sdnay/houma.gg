create policy draft_sessions_ingest_read on app.draft_sessions
  for select to lol_ingest using (true);
create policy draft_actions_ingest_read on app.draft_actions
  for select to lol_ingest using (true);
grant select on app.draft_sessions, app.draft_actions to lol_ingest;

create table app.draft_action_baseline_runs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_session_count integer not null check (source_session_count >= 0),
  source_action_count integer not null check (source_action_count >= 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('completed', 'empty')),
  created_at timestamptz not null default now(),
  unique (organization_id, algorithm_version, spec_sha256, source_content_sha256),
  unique (organization_id, id)
);

create table app.draft_action_context_metrics (
  organization_id bigint not null,
  draft_action_baseline_run_id bigint not null,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  sequence smallint not null check (sequence between 1 and 20),
  side text not null check (side in ('blue', 'red')),
  action_type text not null check (action_type in ('pick', 'ban')),
  observations integer not null check (observations > 0),
  observed_champions integer not null check (observed_champions > 0),
  candidate_universe_size integer not null check (candidate_universe_size > 0),
  dirichlet_alpha numeric(8, 4) not null check (dirichlet_alpha > 0),
  unseen_champion_probability numeric(12, 10) not null check (
    unseen_champion_probability > 0 and unseen_champion_probability < 1
  ),
  primary key (draft_action_baseline_run_id, patch, sequence),
  foreign key (organization_id, draft_action_baseline_run_id)
    references app.draft_action_baseline_runs (organization_id, id) on delete cascade
);

create table app.draft_action_candidate_metrics (
  organization_id bigint not null,
  draft_action_baseline_run_id bigint not null,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  sequence smallint not null check (sequence between 1 and 20),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  observations integer not null check (observations > 0),
  posterior_probability numeric(12, 10) not null check (
    posterior_probability > 0 and posterior_probability < 1
  ),
  primary key (draft_action_baseline_run_id, patch, sequence, champion_id),
  foreign key (organization_id, draft_action_baseline_run_id)
    references app.draft_action_baseline_runs (organization_id, id) on delete cascade
);

create index draft_action_baseline_runs_tenant_idx
  on app.draft_action_baseline_runs (organization_id, created_at desc, id desc);
create index draft_action_candidates_rank_idx
  on app.draft_action_candidate_metrics (
    organization_id, patch, sequence, posterior_probability desc, champion_id
  );

alter table app.draft_action_baseline_runs enable row level security;
alter table app.draft_action_context_metrics enable row level security;
alter table app.draft_action_candidate_metrics enable row level security;
alter table app.draft_action_baseline_runs force row level security;
alter table app.draft_action_context_metrics force row level security;
alter table app.draft_action_candidate_metrics force row level security;

create policy draft_action_baseline_runs_api_isolation on app.draft_action_baseline_runs
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());
create policy draft_action_context_metrics_api_isolation on app.draft_action_context_metrics
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());
create policy draft_action_candidate_metrics_api_isolation on app.draft_action_candidate_metrics
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

create policy draft_action_baseline_runs_ingest_access on app.draft_action_baseline_runs
  for all to lol_ingest using (true) with check (true);
create policy draft_action_context_metrics_ingest_access on app.draft_action_context_metrics
  for all to lol_ingest using (true) with check (true);
create policy draft_action_candidate_metrics_ingest_access on app.draft_action_candidate_metrics
  for all to lol_ingest using (true) with check (true);

grant select on
  app.draft_action_baseline_runs,
  app.draft_action_context_metrics,
  app.draft_action_candidate_metrics
to lol_api;
grant select, insert on
  app.draft_action_baseline_runs,
  app.draft_action_context_metrics,
  app.draft_action_candidate_metrics
to lol_ingest;
grant usage, select on all sequences in schema app to lol_ingest;
