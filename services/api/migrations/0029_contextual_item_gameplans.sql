create table lol_analytics.gameplan_runs (
  id bigint generated always as identity primary key,
  algorithm_version text not null check (algorithm_version ~ '^[a-z0-9._-]{3,80}$'),
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  spec_sha256 text not null check (spec_sha256 ~ '^[a-f0-9]{64}$'),
  source_match_count integer not null check (source_match_count >= 0),
  source_observation_count integer not null check (source_observation_count >= 0),
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('completed', 'empty')),
  created_at timestamptz not null default now(),
  unique (algorithm_version, spec_sha256, source_content_sha256)
);

create table lol_analytics.contextual_item_set_metrics (
  gameplan_run_id bigint not null references lol_analytics.gameplan_runs(id) on delete cascade,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  role text not null check (role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  ally_champion_ids integer[] not null check (cardinality(ally_champion_ids) = 4),
  opponent_champion_ids integer[] not null check (cardinality(opponent_champion_ids) = 5),
  item_ids integer[] not null check (cardinality(item_ids) between 2 and 7),
  games integer not null check (games > 0),
  wins integer not null check (wins between 0 and games),
  posterior_win_rate numeric(8, 7) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(8, 7) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(8, 7) not null check (win_rate_upper between 0 and 1),
  primary key (
    gameplan_run_id, patch, champion_id, role,
    ally_champion_ids, opponent_champion_ids, item_ids
  )
);

create index contextual_item_sets_lookup_idx
  on lol_analytics.contextual_item_set_metrics (
    patch, champion_id, role, win_rate_lower desc, games desc
  );
create index contextual_item_sets_allies_idx
  on lol_analytics.contextual_item_set_metrics using gin (ally_champion_ids);
create index contextual_item_sets_opponents_idx
  on lol_analytics.contextual_item_set_metrics using gin (opponent_champion_ids);

grant select on lol_analytics.gameplan_runs, lol_analytics.contextual_item_set_metrics to lol_api;
grant select, insert on lol_analytics.gameplan_runs, lol_analytics.contextual_item_set_metrics to lol_ingest;
grant usage, select on all sequences in schema lol_analytics to lol_ingest;
