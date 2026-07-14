create schema lol_analytics;

revoke all on schema lol_analytics from public;

create table lol_analytics.baseline_runs (
  id bigint generated always as identity primary key,
  schema_version integer not null check (schema_version = 1),
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  dataset_kind text not null check (dataset_kind = 'match_champion_baseline'),
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_match_count integer not null check (source_match_count >= 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('completed', 'empty')),
  created_at timestamptz not null default now(),
  unique (algorithm_version, spec_sha256, source_content_sha256)
);

create table lol_analytics.champion_patch_metrics (
  baseline_run_id bigint not null references lol_analytics.baseline_runs(id) on delete cascade,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  team_opportunities integer not null check (team_opportunities > 0),
  picks integer not null check (picks >= 0),
  bans integer not null check (bans >= 0),
  wins integer not null check (wins between 0 and picks),
  pick_rate numeric(9, 8) not null check (pick_rate between 0 and 1),
  ban_rate numeric(9, 8) not null check (ban_rate between 0 and 1),
  presence_rate numeric(9, 8) not null check (presence_rate between 0 and 1),
  posterior_win_rate numeric(9, 8) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(9, 8) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(9, 8) not null check (win_rate_upper between 0 and 1),
  primary key (baseline_run_id, patch, champion_id)
);

create table lol_analytics.champion_role_metrics (
  baseline_run_id bigint not null references lol_analytics.baseline_runs(id) on delete cascade,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  role text not null check (role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  role_opportunities integer not null check (role_opportunities > 0),
  picks integer not null check (picks > 0),
  wins integer not null check (wins between 0 and picks),
  pick_rate numeric(9, 8) not null check (pick_rate between 0 and 1),
  posterior_win_rate numeric(9, 8) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(9, 8) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(9, 8) not null check (win_rate_upper between 0 and 1),
  primary key (baseline_run_id, patch, champion_id, role)
);

create index baseline_runs_created_idx on lol_analytics.baseline_runs (created_at desc, id desc);
create index champion_patch_metrics_lookup_idx
  on lol_analytics.champion_patch_metrics (patch, presence_rate desc, champion_id);
create index champion_role_metrics_lookup_idx
  on lol_analytics.champion_role_metrics (patch, role, pick_rate desc, champion_id);

grant usage on schema lol_analytics to lol_api, lol_ingest;
grant select on all tables in schema lol_analytics to lol_api;
grant select, insert on all tables in schema lol_analytics to lol_ingest;
grant usage, select on all sequences in schema lol_analytics to lol_ingest;
