create table lol_analytics.champion_synergy_metrics (
  baseline_run_id bigint not null references lol_analytics.baseline_runs(id) on delete cascade,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_a_id integer not null references riot_static.champions(id) on delete restrict,
  champion_a_role text not null check (champion_a_role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  champion_b_id integer not null references riot_static.champions(id) on delete restrict,
  champion_b_role text not null check (champion_b_role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  games integer not null check (games > 0),
  wins integer not null check (wins between 0 and games),
  posterior_win_rate numeric(9, 8) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(9, 8) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(9, 8) not null check (win_rate_upper between 0 and 1),
  expected_win_rate numeric(9, 8) not null check (expected_win_rate between 0 and 1),
  synergy_lift numeric(10, 8) not null check (synergy_lift between -1 and 1),
  primary key (
    baseline_run_id, patch,
    champion_a_id, champion_a_role,
    champion_b_id, champion_b_role
  ),
  check (row(champion_a_id, champion_a_role) < row(champion_b_id, champion_b_role))
);

create table lol_analytics.champion_counter_metrics (
  baseline_run_id bigint not null references lol_analytics.baseline_runs(id) on delete cascade,
  patch text not null check (patch ~ '^[0-9]+\.[0-9]+$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  role text not null check (role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  opponent_champion_id integer not null references riot_static.champions(id) on delete restrict,
  opponent_role text not null check (opponent_role in ('TOP', 'JGL', 'MID', 'BOT', 'SUP')),
  games integer not null check (games > 0),
  wins integer not null check (wins between 0 and games),
  posterior_win_rate numeric(9, 8) not null check (posterior_win_rate between 0 and 1),
  win_rate_lower numeric(9, 8) not null check (win_rate_lower between 0 and 1),
  win_rate_upper numeric(9, 8) not null check (win_rate_upper between 0 and 1),
  expected_win_rate numeric(9, 8) not null check (expected_win_rate between 0 and 1),
  counter_lift numeric(10, 8) not null check (counter_lift between -1 and 1),
  primary key (
    baseline_run_id, patch,
    champion_id, role,
    opponent_champion_id, opponent_role
  ),
  check (champion_id <> opponent_champion_id)
);

create index champion_synergy_lookup_idx
  on lol_analytics.champion_synergy_metrics (
    patch, champion_a_id, champion_a_role, synergy_lift desc, games desc
  );
create index champion_synergy_reverse_lookup_idx
  on lol_analytics.champion_synergy_metrics (
    patch, champion_b_id, champion_b_role, synergy_lift desc, games desc
  );
create index champion_counter_lookup_idx
  on lol_analytics.champion_counter_metrics (
    patch, champion_id, role, counter_lift desc, games desc
  );

grant select on
  lol_analytics.champion_synergy_metrics,
  lol_analytics.champion_counter_metrics
to lol_api;
grant select, insert on
  lol_analytics.champion_synergy_metrics,
  lol_analytics.champion_counter_metrics
to lol_ingest;
