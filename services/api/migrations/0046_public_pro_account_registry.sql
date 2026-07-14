create table esports_reference.pro_account_registry_runs (
  id bigint generated always as identity primary key,
  registry_key text not null check (registry_key ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  schema_version integer not null check (schema_version = 1),
  source_url text not null check (source_url like 'https://%'),
  status text not null check (status in ('running', 'completed', 'unchanged', 'failed')),
  source_content_sha256 text check (
    source_content_sha256 is null or source_content_sha256 ~ '^[a-f0-9]{64}$'
  ),
  account_count integer not null default 0 check (account_count >= 0),
  projected_account_count integer not null default 0 check (projected_account_count >= 0),
  conflict_count integer not null default 0 check (conflict_count >= 0),
  unresolved_player_count integer not null default 0 check (unresolved_player_count >= 0),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{3,80}$'),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check (
    (status = 'running' and finished_at is null)
    or (status <> 'running' and finished_at is not null)
  )
);

create table esports_reference.pro_account_registry_schedules (
  registry_key text primary key check (registry_key ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  status text not null default 'idle'
    check (status in ('idle', 'processing', 'backoff')),
  next_run_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count between 0 and 20),
  lease_owner text,
  lease_expires_at timestamptz,
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_source_content_sha256 text check (
    last_source_content_sha256 is null or last_source_content_sha256 ~ '^[a-f0-9]{64}$'
  ),
  last_account_count integer not null default 0 check (last_account_count >= 0),
  last_projected_account_count integer not null default 0
    check (last_projected_account_count >= 0),
  last_conflict_count integer not null default 0 check (last_conflict_count >= 0),
  last_unresolved_player_count integer not null default 0
    check (last_unresolved_player_count >= 0),
  last_error_code text check (
    last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'
  ),
  updated_at timestamptz not null default now(),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

insert into esports_reference.pro_account_registry_schedules (registry_key)
values ('public_pro_accounts_v1');

create table esports_reference.pro_player_accounts (
  id bigint generated always as identity primary key,
  registry_key text not null references esports_reference.pro_account_registry_schedules(registry_key),
  esports_player_id bigint not null references esports_reference.players(id) on delete restrict,
  platform_region text not null check (platform_region ~ '^[A-Z0-9]{2,8}$'),
  game_name text not null check (char_length(game_name) between 1 and 80),
  tag_line text not null check (char_length(tag_line) between 1 and 16),
  account_type text not null check (account_type in ('official', 'soloq', 'bootcamp')),
  attestation text not null check (
    attestation in ('player_published', 'team_published', 'tournament_published')
  ),
  source_url text not null check (source_url like 'https://%'),
  observed_at timestamptz not null,
  source_content_sha256 text not null check (source_content_sha256 ~ '^[a-f0-9]{64}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active boolean not null default true,
  unique (registry_key, esports_player_id, platform_region, game_name, tag_line)
);

create index pro_player_accounts_player_idx
  on esports_reference.pro_player_accounts (esports_player_id, active, last_seen_at desc);
create index pro_account_registry_runs_key_idx
  on esports_reference.pro_account_registry_runs (registry_key, started_at desc);
create index pro_account_registry_schedule_claim_idx
  on esports_reference.pro_account_registry_schedules (next_run_at, registry_key)
  where status in ('idle', 'backoff', 'processing');

create trigger pro_account_registry_schedules_set_updated_at
before update on esports_reference.pro_account_registry_schedules
for each row execute function app_private.set_updated_at();

grant select, insert, update on
  esports_reference.pro_account_registry_runs,
  esports_reference.pro_account_registry_schedules,
  esports_reference.pro_player_accounts
to lol_ingest;

grant select on
  esports_reference.pro_account_registry_runs,
  esports_reference.pro_account_registry_schedules
to lol_api;

grant usage, select on all sequences in schema esports_reference to lol_ingest;

grant select, insert on app.account_evidence, app.audit_events to lol_ingest;
grant select, insert on app.riot_account_resolution_jobs to lol_ingest;
grant insert on app.player_accounts to lol_ingest;
grant update (
  account_type, status, confidence, source_type, archived_at, last_seen_at
) on app.player_accounts to lol_ingest;
