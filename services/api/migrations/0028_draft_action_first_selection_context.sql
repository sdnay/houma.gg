alter table app.draft_action_context_metrics
  add column first_pick_side text not null default 'blue'
  check (first_pick_side in ('blue', 'red'));
alter table app.draft_action_candidate_metrics
  add column first_pick_side text not null default 'blue'
  check (first_pick_side in ('blue', 'red'));

alter table app.draft_action_context_metrics
  drop constraint draft_action_context_metrics_pkey;
alter table app.draft_action_context_metrics
  add primary key (draft_action_baseline_run_id, patch, first_pick_side, sequence);

alter table app.draft_action_candidate_metrics
  drop constraint draft_action_candidate_metrics_pkey;
alter table app.draft_action_candidate_metrics
  add primary key (
    draft_action_baseline_run_id, patch, first_pick_side, sequence, champion_id
  );

drop index app.draft_action_candidates_rank_idx;
create index draft_action_candidates_rank_idx
  on app.draft_action_candidate_metrics (
    organization_id, patch, first_pick_side, sequence,
    posterior_probability desc, champion_id
  );
