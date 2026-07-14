alter table riot_match.batch_entries
  drop constraint batch_entries_ingestion_job_id_fkey;

alter table riot_match.batch_entries
  add constraint batch_entries_ingestion_job_id_fkey
  foreign key (ingestion_job_id)
  references riot_match.ingestion_jobs (id)
  on delete restrict;
