create index teams_tenant_cursor_idx
  on app.teams (organization_id, id)
  where archived_at is null;

create index players_tenant_cursor_idx
  on app.players (organization_id, id)
  where archived_at is null;

create index player_accounts_tenant_cursor_idx
  on app.player_accounts (organization_id, player_id, id)
  where archived_at is null;

create index audit_events_tenant_cursor_idx
  on app.audit_events (organization_id, id desc);

drop policy organizations_tenant_isolation on app.organizations;
drop policy organization_memberships_tenant_isolation on app.organization_memberships;
drop policy teams_tenant_isolation on app.teams;
drop policy players_tenant_isolation on app.players;
drop policy player_accounts_tenant_isolation on app.player_accounts;
drop policy account_evidence_tenant_isolation on app.account_evidence;
drop policy audit_events_tenant_isolation on app.audit_events;

create policy organizations_tenant_isolation on app.organizations
  for all to lol_api
  using (id = (select app_private.current_organization_id()))
  with check (id = (select app_private.current_organization_id()));

create policy organization_memberships_tenant_isolation on app.organization_memberships
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy teams_tenant_isolation on app.teams
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy players_tenant_isolation on app.players
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy player_accounts_tenant_isolation on app.player_accounts
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy account_evidence_tenant_isolation on app.account_evidence
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));

create policy audit_events_tenant_isolation on app.audit_events
  for all to lol_api
  using (organization_id = (select app_private.current_organization_id()))
  with check (organization_id = (select app_private.current_organization_id()));
