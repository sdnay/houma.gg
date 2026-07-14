create table app.draft_series_game_results (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  draft_series_id bigint not null,
  draft_session_id bigint not null,
  game_number smallint not null check (game_number between 1 and 5),
  winner_team text not null check (winner_team in ('team_a', 'team_b')),
  source text not null default 'manual' check (source = 'manual'),
  recorded_by_subject text not null check (char_length(recorded_by_subject) between 3 and 255),
  recorded_at timestamptz not null default now(),
  unique (organization_id, draft_series_id, game_number),
  unique (organization_id, draft_session_id),
  foreign key (organization_id, draft_series_id)
    references app.draft_series (organization_id, id) on delete restrict,
  foreign key (organization_id, draft_session_id)
    references app.draft_sessions (organization_id, id) on delete restrict
);

create index draft_series_game_results_score_idx
  on app.draft_series_game_results (organization_id, draft_series_id, game_number);

alter table app.draft_series_game_results enable row level security;
alter table app.draft_series_game_results force row level security;

create policy draft_series_game_results_tenant_isolation on app.draft_series_game_results
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

grant select, insert on app.draft_series_game_results to lol_api;
grant usage, select on all sequences in schema app to lol_api;
