alter table app.player_accounts
  drop constraint if exists player_accounts_source_type_check;

alter table app.player_accounts
  add constraint player_accounts_source_type_check
  check (source_type in (
    'riot_api', 'organization', 'player_confirmed', 'import', 'public_documentation'
  ));

alter table app.account_evidence
  drop constraint if exists account_evidence_source_type_check;

alter table app.account_evidence
  add constraint account_evidence_source_type_check
  check (source_type in (
    'riot_api', 'organization', 'player_confirmed', 'import', 'public_documentation'
  ));

create table app.player_account_match_discoveries (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  player_account_id bigint not null references app.player_accounts(id) on delete cascade,
  ingestion_request_id bigint not null references app.match_ingestion_requests(id) on delete cascade,
  first_discovered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (organization_id, player_account_id, ingestion_request_id)
);

create index player_account_match_discoveries_account_idx
  on app.player_account_match_discoveries (organization_id, player_account_id, last_seen_at desc);
create index player_account_match_discoveries_request_idx
  on app.player_account_match_discoveries (organization_id, ingestion_request_id);

alter table app.player_account_match_discoveries enable row level security;
alter table app.player_account_match_discoveries force row level security;

create policy player_account_match_discoveries_api_tenant_isolation
  on app.player_account_match_discoveries
  for select to lol_api
  using (organization_id = (select app_private.current_organization_id()));

create policy player_account_match_discoveries_ingest_access
  on app.player_account_match_discoveries
  for all to lol_ingest using (true) with check (true);

grant select on app.player_account_match_discoveries to lol_api;
grant select, insert, update on app.player_account_match_discoveries to lol_ingest;
grant usage, select on all sequences in schema app to lol_api, lol_ingest;
