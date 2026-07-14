create table app.club_discovery_requests (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  query text not null check (char_length(query) between 2 and 120),
  normalized_query text not null check (
    char_length(normalized_query) between 2 and 120
    and normalized_query = lower(btrim(normalized_query))
  ),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  requested_by_subject text not null check (char_length(requested_by_subject) between 3 and 255),
  attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  result_count integer check (result_count is null or result_count between 0 and 100),
  last_error_code text check (
    last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'
  ),
  next_attempt_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  check (
    (status = 'processing' and lease_owner is not null and lease_expires_at is not null)
    or (status <> 'processing' and lease_owner is null and lease_expires_at is null)
  )
);

create unique index club_discovery_active_query_key
  on app.club_discovery_requests (organization_id, normalized_query)
  where status in ('queued', 'processing');
create index club_discovery_claim_idx
  on app.club_discovery_requests (next_attempt_at, requested_at, id)
  where status in ('queued', 'processing') and attempt_count < 10;
create index club_discovery_tenant_latest_idx
  on app.club_discovery_requests (organization_id, normalized_query, requested_at desc, id desc);

create trigger club_discovery_requests_set_updated_at
before update on app.club_discovery_requests
for each row execute function app_private.set_updated_at();

alter table app.club_discovery_requests enable row level security;
alter table app.club_discovery_requests force row level security;

create policy club_discovery_requests_api_tenant_isolation on app.club_discovery_requests
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy club_discovery_requests_ingest_access on app.club_discovery_requests
  for all to lol_ingest using (true) with check (true);

grant select, insert, update on app.club_discovery_requests to lol_api, lol_ingest;
grant usage, select on all sequences in schema app to lol_api, lol_ingest;
