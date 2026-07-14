alter table lol_analytics.champion_patch_metrics
  add column pick_rate_lower numeric(9, 8) check (pick_rate_lower is null or pick_rate_lower between 0 and 1),
  add column pick_rate_upper numeric(9, 8) check (pick_rate_upper is null or pick_rate_upper between 0 and 1),
  add column ban_rate_lower numeric(9, 8) check (ban_rate_lower is null or ban_rate_lower between 0 and 1),
  add column ban_rate_upper numeric(9, 8) check (ban_rate_upper is null or ban_rate_upper between 0 and 1),
  add column presence_rate_lower numeric(9, 8) check (presence_rate_lower is null or presence_rate_lower between 0 and 1),
  add column presence_rate_upper numeric(9, 8) check (presence_rate_upper is null or presence_rate_upper between 0 and 1),
  add column pick_priority_score numeric(7, 4) check (pick_priority_score is null or pick_priority_score between 0 and 100),
  add column ban_priority_score numeric(7, 4) check (ban_priority_score is null or ban_priority_score between 0 and 100),
  add column meta_priority_score numeric(7, 4) check (meta_priority_score is null or meta_priority_score between 0 and 100);

alter table lol_analytics.champion_role_metrics
  add column pick_rate_lower numeric(9, 8) check (pick_rate_lower is null or pick_rate_lower between 0 and 1),
  add column pick_rate_upper numeric(9, 8) check (pick_rate_upper is null or pick_rate_upper between 0 and 1),
  add column role_priority_score numeric(7, 4) check (role_priority_score is null or role_priority_score between 0 and 100);

create index champion_patch_priority_idx
  on lol_analytics.champion_patch_metrics (patch, meta_priority_score desc, champion_id)
  where meta_priority_score is not null;
create index champion_role_priority_idx
  on lol_analytics.champion_role_metrics (patch, role, role_priority_score desc, champion_id)
  where role_priority_score is not null;
