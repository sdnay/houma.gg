alter table riot_match.batch_runs
  add column lease_owner text,
  add column lease_expires_at timestamptz,
  add column heartbeat_at timestamptz,
  add column attempt_count integer not null default 1 check (attempt_count between 1 and 1000),
  add constraint match_batch_lease_complete check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  );

create index match_batch_resumable_idx
  on riot_match.batch_runs (lease_expires_at, id)
  where status = 'running';

create table riot_static.ingestion_schedules (
  id bigint generated always as identity primary key,
  task_type text not null check (task_type in ('data_dragon_freshness')),
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  interval_seconds integer not null check (interval_seconds between 300 and 604800),
  enabled boolean not null default true,
  next_run_at timestamptz not null,
  lease_owner text,
  lease_expires_at timestamptz,
  last_started_at timestamptz,
  last_finished_at timestamptz,
  last_status text check (last_status in ('current', 'stale', 'missing', 'ahead', 'failed')),
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_type, locale),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

create index ingestion_schedules_due_idx
  on riot_static.ingestion_schedules (next_run_at, id)
  where enabled;

insert into riot_static.ingestion_schedules (
  task_type, locale, interval_seconds, next_run_at
) values ('data_dragon_freshness', 'en_US', 21600, now())
on conflict (task_type, locale) do nothing;

create table riot_static.freshness_alerts (
  id bigint generated always as identity primary key,
  freshness_check_id bigint not null references riot_static.source_freshness_checks(id) on delete restrict,
  source text not null,
  locale text not null,
  severity text not null check (severity in ('warning', 'critical', 'recovery')),
  status text not null check (status in ('current', 'stale', 'missing', 'ahead')),
  official_version text not null,
  ingested_version text,
  lag_versions integer,
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 255),
  created_at timestamptz not null default now(),
  unique (freshness_check_id),
  unique (dedupe_key)
);

create index freshness_alerts_latest_idx
  on riot_static.freshness_alerts (source, locale, created_at desc, id desc);

grant select, insert, update on riot_static.ingestion_schedules to lol_ingest;
grant select, insert on riot_static.freshness_alerts to lol_ingest;
grant select on riot_static.freshness_alerts to lol_api;
grant usage, select on all sequences in schema riot_static to lol_ingest;
