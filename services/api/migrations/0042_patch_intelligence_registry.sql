create table riot_static.patch_registry_syncs (
  id bigint generated always as identity primary key,
  source_document_id bigint not null references riot_static.source_documents(id) on delete restrict,
  registry_sha256 text not null unique check (registry_sha256 ~ '^[a-f0-9]{64}$'),
  version_count integer not null check (version_count > 0),
  semantic_version_count integer not null check (semantic_version_count >= 0),
  legacy_version_count integer not null check (legacy_version_count >= 0),
  fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (version_count = semantic_version_count + legacy_version_count)
);

create table riot_static.patch_registry_entries (
  version text primary key check (char_length(version) between 3 and 80),
  version_family text not null check (version_family in ('semantic', 'legacy')),
  version_major integer check (version_major is null or version_major >= 0),
  version_minor integer check (version_minor is null or version_minor >= 0),
  version_build integer check (version_build is null or version_build >= 0),
  registry_position integer not null check (registry_position >= 0),
  latest_sync_id bigint not null references riot_static.patch_registry_syncs(id) on delete restrict,
  is_available boolean not null default true,
  first_discovered_at timestamptz not null,
  last_seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (version_family = 'semantic' and version_major is not null and version_minor is not null and version_build is not null)
    or (version_family = 'legacy' and version_major is null and version_minor is null and version_build is null)
  ),
  check (last_seen_at >= first_discovered_at)
);

create table riot_static.patch_registry_schedules (
  source text primary key check (source = 'data_dragon'),
  interval_seconds integer not null check (interval_seconds between 900 and 604800),
  next_run_at timestamptz not null,
  lease_owner text,
  lease_expires_at timestamptz,
  last_sync_id bigint references riot_static.patch_registry_syncs(id) on delete restrict,
  last_started_at timestamptz,
  last_finished_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{3,80}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (lease_owner is null and lease_expires_at is null)
    or (lease_owner is not null and lease_expires_at is not null)
  )
);

create index patch_registry_entries_listing_idx
  on riot_static.patch_registry_entries (version_family, is_available, registry_position, version);
create index patch_registry_entries_semantic_idx
  on riot_static.patch_registry_entries (
    version_major desc, version_minor desc, version_build desc, version
  ) where version_family = 'semantic' and is_available;
create index patch_registry_schedules_due_idx
  on riot_static.patch_registry_schedules (next_run_at)
  where lease_owner is null or lease_expires_at is not null;

create trigger patch_registry_entries_set_updated_at
before update on riot_static.patch_registry_entries
for each row execute function app_private.set_updated_at();

insert into riot_static.patch_registry_schedules (
  source, interval_seconds, next_run_at
) values ('data_dragon', 21600, now())
on conflict (source) do nothing;

grant select on
  riot_static.patch_registry_syncs,
  riot_static.patch_registry_entries,
  riot_static.patch_registry_schedules
to lol_api;

grant select, insert on riot_static.patch_registry_syncs to lol_ingest;
grant select, insert, update on
  riot_static.patch_registry_entries,
  riot_static.patch_registry_schedules
to lol_ingest;
grant usage, select on all sequences in schema riot_static to lol_ingest;
