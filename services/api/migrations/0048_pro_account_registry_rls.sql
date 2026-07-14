create policy account_evidence_pro_registry_ingest_access
  on app.account_evidence
  for select to lol_ingest using (true);

create policy account_evidence_pro_registry_ingest_insert
  on app.account_evidence
  for insert to lol_ingest with check (true);

create policy audit_events_pro_registry_ingest_insert
  on app.audit_events
  for insert to lol_ingest with check (true);
