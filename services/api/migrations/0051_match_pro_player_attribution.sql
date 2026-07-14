alter table app.player_account_match_discoveries
  add column participant_id smallint
  check (participant_id is null or participant_id between 1 and 20);

create index player_account_match_discoveries_participant_idx
  on app.player_account_match_discoveries (
    organization_id, ingestion_request_id, participant_id
  )
  where participant_id is not null;

update app.player_account_match_discoveries discoveries
set participant_id = attributed.participant_id
from app.player_accounts accounts,
     app.match_ingestion_requests requests,
     lateral (
       select (participant ->> 'participantId')::smallint as participant_id
       from riot_match.matches matches
       join riot_match_private.source_documents documents
         on documents.id = matches.match_document_id
       cross join lateral jsonb_array_elements(
         documents.payload -> 'info' -> 'participants'
       ) participant
       where matches.match_id = requests.match_id
         and participant ->> 'puuid' = accounts.puuid
       limit 1
     ) attributed
where accounts.id = discoveries.player_account_id
  and requests.id = discoveries.ingestion_request_id
  and accounts.organization_id = discoveries.organization_id
  and requests.organization_id = discoveries.organization_id
  and discoveries.participant_id is null;
