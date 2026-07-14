create table app.riot_account_resolution_jobs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_account_id bigint not null references app.player_accounts(id) on delete cascade,
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  next_attempt_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organization_id, player_account_id),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

create index riot_account_resolution_claim_idx
  on app.riot_account_resolution_jobs (next_attempt_at, requested_at, id)
  where status = 'queued' or status = 'processing';
create index riot_account_resolution_tenant_idx
  on app.riot_account_resolution_jobs (organization_id, status, updated_at desc);

create trigger riot_account_resolution_jobs_set_updated_at
before update on app.riot_account_resolution_jobs
for each row execute function app_private.set_updated_at();

alter table app.riot_account_resolution_jobs enable row level security;
alter table app.riot_account_resolution_jobs force row level security;

create policy riot_account_resolution_api_tenant_isolation
  on app.riot_account_resolution_jobs
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy riot_account_resolution_ingest_access
  on app.riot_account_resolution_jobs
  for all to lol_ingest using (true) with check (true);

create policy player_accounts_ingest_resolution_access
  on app.player_accounts
  for all to lol_ingest using (true) with check (true);

grant select, insert on app.riot_account_resolution_jobs to lol_api;
grant select, insert, update on app.riot_account_resolution_jobs to lol_ingest;
grant select (
  id, organization_id, platform_region, game_name, tag_line, puuid,
  status, source_type, archived_at
) on app.player_accounts to lol_ingest;
grant update (puuid, verified_at, last_seen_at) on app.player_accounts to lol_ingest;
grant usage, select on all sequences in schema app to lol_api, lol_ingest;
