#!/bin/sh
set -eu

: "${INGEST_DATABASE_PASSWORD:?INGEST_DATABASE_PASSWORD is required}"

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=ingest_password="$INGEST_DATABASE_PASSWORD" \
  --set=ON_ERROR_STOP=1 <<'SQL'
select format('create role lol_ingest login password %L', :'ingest_password')
where not exists (select 1 from pg_roles where rolname = 'lol_ingest')
\gexec

select format('alter role lol_ingest password %L', :'ingest_password')
where exists (select 1 from pg_roles where rolname = 'lol_ingest')
\gexec
SQL
