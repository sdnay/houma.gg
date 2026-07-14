alter table riot_match.participants
  add constraint participants_match_team_fkey
  foreign key (match_id, team_id)
  references riot_match.teams (match_id, team_id)
  on delete cascade;
