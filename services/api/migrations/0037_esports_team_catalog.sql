alter table esports_reference.teams
  add column catalog_region text not null default 'INTERNATIONAL'
    check (catalog_region in ('EMEA', 'KOREA', 'CHINA', 'AMERICAS', 'PACIFIC', 'INTERNATIONAL'));

update esports_reference.teams
set catalog_region = case
  when upper(region) = 'KR' then 'KOREA'
  when upper(region) = 'CN' then 'CHINA'
  when upper(region) = any(array[
    'US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'UY', 'PY', 'BO', 'EC', 'VE',
    'CR', 'PA', 'GT', 'HN', 'SV', 'NI', 'DO', 'PR'
  ]) then 'AMERICAS'
  when upper(region) = any(array[
    'JP', 'AU', 'NZ', 'TW', 'HK', 'MO', 'VN', 'TH', 'PH', 'SG', 'MY', 'ID', 'IN'
  ]) then 'PACIFIC'
  when upper(region) = any(array[
    'AL', 'AD', 'AT', 'BE', 'BA', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
    'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'MD', 'MC',
    'ME', 'NL', 'MK', 'NO', 'PL', 'PT', 'RO', 'SM', 'RS', 'SK', 'SI', 'ES', 'SE',
    'CH', 'TR', 'UA', 'GB', 'UK', 'IL', 'SA', 'AE', 'QA', 'KW', 'BH', 'OM', 'JO',
    'LB', 'EG', 'MA', 'DZ', 'TN', 'ZA'
  ]) then 'EMEA'
  else 'INTERNATIONAL'
end;

create index esports_teams_catalog_region_idx
  on esports_reference.teams (catalog_region, name, provider, id)
  where active;

create table esports_reference.catalog_schedules (
  provider text primary key check (provider in ('grid', 'pandascore')),
  status text not null default 'idle'
    check (status in ('idle', 'processing', 'backoff')),
  next_page integer not null default 1 check (next_page >= 1),
  page_size integer not null default 100 check (page_size between 1 and 100),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_run_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error_code text check (
    last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'
  ),
  updated_at timestamptz not null default now(),
  check (
    (status = 'processing' and lease_owner is not null and lease_expires_at is not null)
    or (status <> 'processing' and lease_owner is null and lease_expires_at is null)
  )
);

insert into esports_reference.catalog_schedules (provider)
values ('pandascore');

create index esports_catalog_schedule_claim_idx
  on esports_reference.catalog_schedules (next_run_at, provider)
  where status in ('idle', 'backoff', 'processing');

grant select on esports_reference.catalog_schedules to lol_api;
grant select, insert, update on esports_reference.catalog_schedules to lol_ingest;
grant select (catalog_region) on esports_reference.teams to lol_api;
grant select, update (catalog_region) on esports_reference.teams to lol_ingest;
