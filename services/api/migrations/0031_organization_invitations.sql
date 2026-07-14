create table app.organization_invitations (
  id bigint generated always as identity primary key,
  organization_id bigint not null references app.organizations(id) on delete cascade,
  invitee_email text not null check (
    char_length(invitee_email) between 3 and 320 and invitee_email = lower(invitee_email)
  ),
  role text not null check (role in ('admin', 'coach', 'analyst', 'player', 'viewer')),
  token_sha256 text not null unique check (token_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'revoked', 'expired')
  ),
  expires_at timestamptz not null,
  invited_by_subject text not null check (char_length(invited_by_subject) between 3 and 255),
  accepted_by_subject text check (
    accepted_by_subject is null or char_length(accepted_by_subject) between 3 and 255
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  unique (organization_id, id),
  check (expires_at > created_at),
  check ((status = 'accepted' and accepted_by_subject is not null and accepted_at is not null)
    or status <> 'accepted')
);

create unique index organization_invitations_pending_email_key
  on app.organization_invitations (organization_id, invitee_email)
  where status = 'pending';
create index organization_invitations_tenant_status_idx
  on app.organization_invitations (organization_id, status, created_at desc, id desc);

create trigger organization_invitations_set_updated_at
before update on app.organization_invitations
for each row execute function app_private.set_updated_at();

alter table app.organization_invitations enable row level security;
alter table app.organization_invitations force row level security;
create policy organization_invitations_tenant_isolation on app.organization_invitations
  for all to lol_api
  using (organization_id = app_private.current_organization_id())
  with check (organization_id = app_private.current_organization_id());

grant select, insert, update on app.organization_invitations to lol_api;
grant usage, select on all sequences in schema app to lol_api;
