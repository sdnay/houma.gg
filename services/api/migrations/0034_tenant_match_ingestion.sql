create table app.data_sources (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  source_type text not null default 'riot_match_v5'
    check (source_type in ('riot_match_v5')),
  authorization_basis text not null
    check (authorization_basis in ('organization_owned', 'public_documented', 'contractual_permission')),
  authorization_reference text not null
    check (char_length(authorization_reference) between 3 and 500),
  purpose text not null check (char_length(purpose) between 3 and 1000),
  retention_days integer not null default 365 check (retention_days between 30 and 3650),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'active', 'suspended', 'revoked')),
  status_reason text check (status_reason is null or char_length(status_reason) between 3 and 1000),
  created_by_subject text not null check (char_length(created_by_subject) between 3 and 255),
  reviewed_by_subject text check (reviewed_by_subject is null or char_length(reviewed_by_subject) between 3 and 255),
  reviewed_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name),
  check (
    status <> 'active'
    or (reviewed_by_subject is not null and reviewed_at is not null)
  )
);

create table app.match_ingestion_requests (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  data_source_id bigint not null references app.data_sources(id) on delete restrict,
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  match_id text not null check (match_id ~ '^[A-Z0-9]+_[0-9]+$'),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'unchanged', 'failed', 'cancelled')),
  priority smallint not null default 50 check (priority between 0 and 100),
  attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  requested_by_subject text not null check (char_length(requested_by_subject) between 3 and 255),
  ingestion_job_id bigint references riot_match.ingestion_jobs(id) on delete restrict,
  lease_owner text,
  lease_expires_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organization_id, data_source_id, regional_route, match_id),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

create table app.organization_matches (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  match_id text not null references riot_match.matches(match_id) on delete restrict,
  data_source_id bigint not null references app.data_sources(id) on delete restrict,
  ingestion_request_id bigint not null references app.match_ingestion_requests(id) on delete restrict,
  access_granted_at timestamptz not null default now(),
  access_expires_at timestamptz not null,
  unique (organization_id, match_id, data_source_id),
  check (access_expires_at > access_granted_at)
);

create index data_sources_tenant_status_idx
  on app.data_sources (organization_id, status, updated_at desc, id desc);
create index match_ingestion_requests_tenant_status_idx
  on app.match_ingestion_requests (organization_id, status, requested_at desc, id desc);
create index match_ingestion_requests_claim_idx
  on app.match_ingestion_requests (priority desc, requested_at, id)
  where status = 'queued' or status = 'processing';
create index organization_matches_tenant_match_idx
  on app.organization_matches (organization_id, match_id, access_expires_at desc);
create index organization_matches_source_idx
  on app.organization_matches (data_source_id, access_expires_at desc);

create trigger data_sources_set_updated_at
before update on app.data_sources
for each row execute function app_private.set_updated_at();

create trigger match_ingestion_requests_set_updated_at
before update on app.match_ingestion_requests
for each row execute function app_private.set_updated_at();

alter table app.data_sources enable row level security;
alter table app.match_ingestion_requests enable row level security;
alter table app.organization_matches enable row level security;
alter table app.data_sources force row level security;
alter table app.match_ingestion_requests force row level security;
alter table app.organization_matches force row level security;

create policy data_sources_api_tenant_isolation on app.data_sources
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));
create policy match_ingestion_requests_api_tenant_isolation on app.match_ingestion_requests
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));
create policy organization_matches_api_tenant_isolation on app.organization_matches
  for select to lol_api
  using (organization_id = (select app_private.current_organization_id()));

create policy data_sources_ingest_access on app.data_sources
  for all to lol_ingest using (true) with check (true);
create policy match_ingestion_requests_ingest_access on app.match_ingestion_requests
  for all to lol_ingest using (true) with check (true);
create policy organization_matches_ingest_access on app.organization_matches
  for all to lol_ingest using (true) with check (true);

grant select, insert, update on app.data_sources, app.match_ingestion_requests to lol_api;
grant select on app.organization_matches to lol_api;
grant select, update on app.data_sources to lol_ingest;
grant select, update on app.match_ingestion_requests to lol_ingest;
grant select, insert, update on app.organization_matches to lol_ingest;
grant usage, select on all sequences in schema app to lol_api, lol_ingest;
