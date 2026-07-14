do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'lol_ingest') then
    raise exception 'Database role lol_ingest must be provisioned before migration 0003';
  end if;
end
$$;

create schema riot_static;
revoke all on schema riot_static from public;

create table riot_static.patches (
  id bigint generated always as identity primary key,
  data_dragon_version text not null unique check (char_length(data_dragon_version) between 5 and 40),
  version_major integer not null check (version_major >= 0),
  version_minor integer not null check (version_minor >= 0),
  version_build integer not null check (version_build >= 0),
  source_url text not null check (source_url like 'https://%'),
  first_discovered_at timestamptz not null,
  last_ingested_at timestamptz,
  created_at timestamptz not null default now()
);

create table riot_static.ingestion_runs (
  id bigint generated always as identity primary key,
  patch_id bigint not null references riot_static.patches(id) on delete restrict,
  source text not null check (source = 'data_dragon'),
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  schema_version integer not null check (schema_version > 0),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('running', 'completed', 'unchanged', 'failed')),
  counts jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object'),
  error_summary text check (error_summary is null or char_length(error_summary) <= 2000),
  started_at timestamptz not null,
  finished_at timestamptz,
  check (
    (status = 'running' and finished_at is null)
    or (status <> 'running' and finished_at is not null)
  )
);

create table riot_static.source_documents (
  id bigint generated always as identity primary key,
  sha256 text not null unique check (sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint not null check (byte_size > 0),
  payload jsonb not null check (jsonb_typeof(payload) in ('array', 'object')),
  first_source_url text not null check (first_source_url like 'https://%'),
  first_fetched_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table riot_static.ingestion_run_documents (
  ingestion_run_id bigint not null references riot_static.ingestion_runs(id) on delete cascade,
  document_type text not null check (document_type in ('versions', 'champions', 'items')),
  source_document_id bigint not null references riot_static.source_documents(id) on delete restrict,
  source_url text not null check (source_url like 'https://%'),
  fetched_at timestamptz not null,
  primary key (ingestion_run_id, document_type)
);

create table riot_static.champions (
  id integer primary key check (id > 0),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (last_seen_at >= first_seen_at)
);

create table riot_static.champion_versions (
  patch_id bigint not null references riot_static.patches(id) on delete cascade,
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  champion_id integer not null references riot_static.champions(id) on delete restrict,
  ingestion_run_id bigint not null references riot_static.ingestion_runs(id) on delete restrict,
  source_document_id bigint not null references riot_static.source_documents(id) on delete restrict,
  data_dragon_id text not null check (char_length(data_dragon_id) between 1 and 80),
  name text not null check (char_length(name) between 1 and 120),
  title text not null check (char_length(title) <= 200),
  blurb text not null,
  tags text[] not null default '{}',
  resource_type text not null,
  info jsonb not null check (jsonb_typeof(info) = 'object'),
  stats jsonb not null check (jsonb_typeof(stats) = 'object'),
  image_file text not null check (image_file ~ '^[A-Za-z0-9_.-]+$'),
  created_at timestamptz not null default now(),
  primary key (patch_id, locale, champion_id)
);

create table riot_static.items (
  id integer primary key check (id > 0),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (last_seen_at >= first_seen_at)
);

create table riot_static.item_versions (
  patch_id bigint not null references riot_static.patches(id) on delete cascade,
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  item_id integer not null references riot_static.items(id) on delete restrict,
  ingestion_run_id bigint not null references riot_static.ingestion_runs(id) on delete restrict,
  source_document_id bigint not null references riot_static.source_documents(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 200),
  description_markup text not null,
  plain_text text not null,
  tags text[] not null default '{}',
  from_item_ids integer[] not null default '{}',
  into_item_ids integer[] not null default '{}',
  maps jsonb not null check (jsonb_typeof(maps) = 'object'),
  stats jsonb not null check (jsonb_typeof(stats) = 'object'),
  purchasable boolean not null,
  base_gold integer not null check (base_gold >= 0),
  total_gold integer not null check (total_gold >= 0),
  sell_gold integer not null check (sell_gold >= 0),
  image_file text not null check (image_file ~ '^[A-Za-z0-9_.-]+$'),
  created_at timestamptz not null default now(),
  primary key (patch_id, locale, item_id)
);

create table riot_static.patch_locales (
  patch_id bigint not null references riot_static.patches(id) on delete cascade,
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  active_ingestion_run_id bigint not null references riot_static.ingestion_runs(id) on delete restrict,
  manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  champion_count integer not null check (champion_count >= 0),
  item_count integer not null check (item_count >= 0),
  refreshed_at timestamptz not null,
  primary key (patch_id, locale)
);

create index ingestion_runs_patch_locale_time_idx
  on riot_static.ingestion_runs (patch_id, locale, started_at desc);
create index ingestion_run_documents_source_idx
  on riot_static.ingestion_run_documents (source_document_id);
create index champion_versions_name_idx
  on riot_static.champion_versions (patch_id, locale, lower(name));
create index champion_versions_tags_idx
  on riot_static.champion_versions using gin (tags);
create index item_versions_name_idx
  on riot_static.item_versions (patch_id, locale, lower(name));
create index item_versions_tags_idx
  on riot_static.item_versions using gin (tags);
create index item_versions_gold_idx
  on riot_static.item_versions (patch_id, locale, total_gold)
  where purchasable;

grant usage on schema riot_static to lol_api, lol_ingest;
grant select on all tables in schema riot_static to lol_api;

grant select, insert, update on
  riot_static.patches,
  riot_static.ingestion_runs,
  riot_static.champions,
  riot_static.items,
  riot_static.patch_locales
to lol_ingest;

grant select, insert on
  riot_static.source_documents,
  riot_static.ingestion_run_documents
to lol_ingest;

grant select, insert, update, delete on
  riot_static.champion_versions,
  riot_static.item_versions
to lol_ingest;

grant usage, select on all sequences in schema riot_static to lol_ingest;

alter default privileges in schema riot_static grant select on tables to lol_api;
