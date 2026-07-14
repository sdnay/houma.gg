create table lol_analytics.aram_queue_registry (
  queue_id integer primary key check (queue_id > 0),
  mode_key text not null unique check (mode_key ~ '^[a-z0-9_]{3,40}$'),
  display_name text not null check (char_length(display_name) between 3 and 80),
  official_source_url text not null check (official_source_url like 'https://%'),
  metrics_policy text not null
    check (metrics_policy = 'champion_and_standard_item_outcomes'),
  augment_outcome_metrics_enabled boolean not null default false
    check (augment_outcome_metrics_enabled = false),
  active boolean not null default true,
  verified_at timestamptz not null
);

insert into lol_analytics.aram_queue_registry (
  queue_id, mode_key, display_name, official_source_url, metrics_policy, verified_at
) values
  (
    450,
    'aram',
    'ARAM',
    'https://static.developer.riotgames.com/docs/lol/queues.json',
    'champion_and_standard_item_outcomes',
    '2026-07-14T00:00:00Z'
  ),
  (
    2400,
    'aram_mayhem',
    'ARAM: Mayhem',
    'https://static.developer.riotgames.com/docs/lol/queues.json',
    'champion_and_standard_item_outcomes',
    '2026-07-14T00:00:00Z'
  );

create table lol_analytics.aram_corpus_matches (
  match_id text primary key references riot_match.matches(match_id) on delete cascade,
  queue_id integer not null references lol_analytics.aram_queue_registry(queue_id),
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  game_creation timestamptz not null,
  source_last_ingested_at timestamptz not null,
  quality_status text not null check (quality_status = 'passed'),
  included_at timestamptz not null default now()
);

create index aram_corpus_matches_window_idx
  on lol_analytics.aram_corpus_matches (
    patch, queue_id, source_last_ingested_at desc, match_id
  );
create index aram_corpus_matches_coverage_idx
  on lol_analytics.aram_corpus_matches (
    queue_id, patch, regional_route, game_creation desc
  );

create table lol_analytics.aram_corpus_runs (
  id bigint generated always as identity primary key,
  schema_version integer not null default 1 check (schema_version = 1),
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  queue_id integer not null references lol_analytics.aram_queue_registry(queue_id),
  source_match_count integer not null check (source_match_count > 0),
  source_participant_count integer not null check (source_participant_count > 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  status text not null check (status = 'completed'),
  created_at timestamptz not null default now(),
  unique (algorithm_version, patch, queue_id, source_content_sha256)
);

create index aram_corpus_runs_latest_idx
  on lol_analytics.aram_corpus_runs (patch, queue_id, created_at desc, id desc)
  where status = 'completed';

create table lol_analytics.aram_corpus_coverage (
  corpus_run_id bigint not null references lol_analytics.aram_corpus_runs(id) on delete cascade,
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  matches integer not null check (matches > 0),
  participants integer not null check (participants > 0),
  first_game_at timestamptz not null,
  last_game_at timestamptz not null,
  primary key (corpus_run_id, regional_route),
  check (last_game_at >= first_game_at)
);

create table lol_analytics.aram_champion_metrics (
  corpus_run_id bigint not null references lol_analytics.aram_corpus_runs(id) on delete cascade,
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  observations integer not null check (observations > 0),
  wins integer not null check (wins between 0 and observations),
  posterior_win_rate numeric(8, 7) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(8, 7) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(8, 7) not null check (win_rate_upper between 0 and 1),
  primary key (corpus_run_id, champion_id),
  check (win_rate_lower <= posterior_win_rate and posterior_win_rate <= win_rate_upper)
);

create index aram_champion_metrics_lookup_idx
  on lol_analytics.aram_champion_metrics (
    corpus_run_id, win_rate_lower desc, observations desc, champion_id
  );

create table lol_analytics.aram_champion_item_metrics (
  corpus_run_id bigint not null references lol_analytics.aram_corpus_runs(id) on delete cascade,
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  item_id integer not null references riot_static.items(id) on delete restrict,
  champion_observations integer not null check (champion_observations > 0),
  item_observations integer not null
    check (item_observations > 0 and item_observations <= champion_observations),
  wins integer not null check (wins between 0 and item_observations),
  selection_rate numeric(8, 7) not null check (selection_rate between 0 and 1),
  posterior_win_rate numeric(8, 7) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(8, 7) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(8, 7) not null check (win_rate_upper between 0 and 1),
  inventory_semantics text not null
    check (inventory_semantics = 'unordered_final_inventory'),
  primary key (corpus_run_id, champion_id, item_id),
  check (win_rate_lower <= posterior_win_rate and posterior_win_rate <= win_rate_upper)
);

create index aram_champion_item_metrics_lookup_idx
  on lol_analytics.aram_champion_item_metrics (
    corpus_run_id, champion_id, win_rate_lower desc, item_observations desc, item_id
  );

grant select on
  lol_analytics.aram_queue_registry,
  lol_analytics.aram_corpus_runs,
  lol_analytics.aram_corpus_coverage,
  lol_analytics.aram_champion_metrics,
  lol_analytics.aram_champion_item_metrics
to lol_api;

grant select, insert, update, delete on
  lol_analytics.aram_corpus_matches,
  lol_analytics.aram_corpus_runs,
  lol_analytics.aram_corpus_coverage,
  lol_analytics.aram_champion_metrics,
  lol_analytics.aram_champion_item_metrics
to lol_ingest;

grant select on lol_analytics.aram_queue_registry to lol_ingest;
grant usage, select on all sequences in schema lol_analytics to lol_ingest;
