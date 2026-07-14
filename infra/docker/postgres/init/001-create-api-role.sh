#!/bin/sh
set -eu

: "${APP_DATABASE_PASSWORD:?APP_DATABASE_PASSWORD is required}"

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=api_password="$APP_DATABASE_PASSWORD" \
  --set=ON_ERROR_STOP=1 <<'SQL'
select format('create role lol_api login password %L', :'api_password')
where not exists (select 1 from pg_roles where rolname = 'lol_api')
\gexec

select format('alter role lol_api password %L', :'api_password')
where exists (select 1 from pg_roles where rolname = 'lol_api')
\gexec
SQL
