alter table app.data_sources
  add column system_key text
    check (system_key is null or system_key in ('verified_roster_accounts_v1'));

create unique index data_sources_tenant_system_key_idx
  on app.data_sources (organization_id, system_key)
  where system_key is not null;

create table app.riot_match_discovery_jobs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_account_id bigint not null references app.player_accounts(id) on delete cascade,
  regional_route text not null check (regional_route in ('americas', 'asia', 'europe', 'sea')),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'failed')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  next_scan_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  last_scanned_at timestamptz,
  last_discovered_count integer not null default 0 check (last_discovered_count >= 0),
  last_queued_count integer not null default 0 check (last_queued_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, player_account_id),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

create index riot_match_discovery_claim_idx
  on app.riot_match_discovery_jobs (next_scan_at, id)
  where status = 'queued' or status = 'processing';
create index riot_match_discovery_tenant_idx
  on app.riot_match_discovery_jobs (organization_id, status, updated_at desc);

create trigger riot_match_discovery_jobs_set_updated_at
before update on app.riot_match_discovery_jobs
for each row execute function app_private.set_updated_at();

alter table app.riot_match_discovery_jobs enable row level security;
alter table app.riot_match_discovery_jobs force row level security;

create policy riot_match_discovery_api_tenant_isolation
  on app.riot_match_discovery_jobs
  for select to lol_api
  using (organization_id = (select app_private.current_organization_id()));

create policy riot_match_discovery_ingest_access
  on app.riot_match_discovery_jobs
  for all to lol_ingest using (true) with check (true);

insert into app.riot_match_discovery_jobs (
  organization_id, player_account_id, regional_route
)
select accounts.organization_id, accounts.id,
  case
    when accounts.platform_region in ('BR1', 'LA1', 'LA2', 'NA1') then 'americas'
    when accounts.platform_region in ('JP1', 'KR') then 'asia'
    when accounts.platform_region in ('EUN1', 'EUW1', 'ME1', 'RU', 'TR1') then 'europe'
    when accounts.platform_region in ('OC1', 'PH2', 'SG2', 'TH2', 'TW2', 'VN2') then 'sea'
  end
from app.player_accounts accounts
where accounts.archived_at is null
  and accounts.puuid is not null
  and accounts.status = 'verified'
  and accounts.source_type in ('organization', 'player_confirmed')
  and accounts.platform_region in (
    'BR1', 'LA1', 'LA2', 'NA1', 'JP1', 'KR', 'EUN1', 'EUW1', 'ME1', 'RU', 'TR1',
    'OC1', 'PH2', 'SG2', 'TH2', 'TW2', 'VN2'
  )
on conflict (organization_id, player_account_id) do nothing;

grant select on app.riot_match_discovery_jobs to lol_api;
grant select, insert, update on app.riot_match_discovery_jobs to lol_ingest;
grant insert on app.data_sources, app.match_ingestion_requests to lol_ingest;
grant usage, select on all sequences in schema app to lol_api, lol_ingest;
