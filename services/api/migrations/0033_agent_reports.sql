create table app.agent_runs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete restrict,
  actor_subject text not null,
  agent_type text not null check (agent_type in ('meta', 'scout', 'draft', 'build')),
  contract_version text not null,
  prompt_version text not null,
  prompt_sha256 text not null check (prompt_sha256 ~ '^[a-f0-9]{64}$'),
  input_sha256 text not null check (input_sha256 ~ '^[a-f0-9]{64}$'),
  request jsonb not null check (jsonb_typeof(request) = 'object'),
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  created_at timestamptz not null default now(),
  unique (organization_id, agent_type, prompt_version, input_sha256)
);

create index agent_runs_tenant_created_idx
  on app.agent_runs (organization_id, created_at desc, id desc);

alter table app.agent_runs enable row level security;
alter table app.agent_runs force row level security;
create policy agent_runs_tenant_policy on app.agent_runs
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

grant select, insert on app.agent_runs to lol_api;
grant usage, select on sequence app.agent_runs_id_seq to lol_api;
