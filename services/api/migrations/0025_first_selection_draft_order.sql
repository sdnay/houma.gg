alter table app.draft_sessions
  add column first_pick_side text not null default 'blue'
  check (first_pick_side in ('blue', 'red'));

create index draft_sessions_first_pick_side_idx
  on app.draft_sessions (organization_id, first_pick_side, updated_at desc);
