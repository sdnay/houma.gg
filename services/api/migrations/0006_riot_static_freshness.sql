create table riot_static.source_freshness_checks (
  id bigint generated always as identity primary key,
  source text not null check (source = 'data_dragon'),
  locale text not null check (locale ~ '^[a-z]{2}_[A-Z]{2}$'),
  official_version text not null check (char_length(official_version) between 5 and 40),
  ingested_version text check (
    ingested_version is null or char_length(ingested_version) between 5 and 40
  ),
  status text not null check (status in ('current', 'stale', 'missing', 'ahead')),
  lag_versions integer check (lag_versions is null or lag_versions >= 0),
  registry_sha256 text not null check (registry_sha256 ~ '^[a-f0-9]{64}$'),
  checked_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((status = 'missing') = (ingested_version is null)),
  check ((status = 'missing') = (lag_versions is null))
);

create index source_freshness_latest_idx
  on riot_static.source_freshness_checks (source, locale, checked_at desc, id desc);

grant select on riot_static.source_freshness_checks to lol_api;
grant select, insert on riot_static.source_freshness_checks to lol_ingest;
grant usage, select on sequence riot_static.source_freshness_checks_id_seq to lol_ingest;
