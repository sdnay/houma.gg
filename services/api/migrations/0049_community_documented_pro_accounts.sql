alter table esports_reference.pro_player_accounts
  drop constraint if exists pro_player_accounts_attestation_check;

alter table esports_reference.pro_player_accounts
  add constraint pro_player_accounts_attestation_check
  check (attestation in (
    'player_published', 'team_published', 'tournament_published',
    'community_documented'
  ));
