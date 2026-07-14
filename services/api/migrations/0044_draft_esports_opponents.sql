alter table app.draft_sessions
  add column blue_esports_team_id bigint references esports_reference.teams(id) on delete restrict,
  add column red_esports_team_id bigint references esports_reference.teams(id) on delete restrict;

alter table app.draft_sessions
  add constraint draft_sessions_distinct_esports_teams_check
  check (
    blue_esports_team_id is null
    or red_esports_team_id is null
    or blue_esports_team_id <> red_esports_team_id
  );

create index draft_sessions_blue_esports_team_idx
  on app.draft_sessions (organization_id, blue_esports_team_id, updated_at desc)
  where blue_esports_team_id is not null;
create index draft_sessions_red_esports_team_idx
  on app.draft_sessions (organization_id, red_esports_team_id, updated_at desc)
  where red_esports_team_id is not null;
