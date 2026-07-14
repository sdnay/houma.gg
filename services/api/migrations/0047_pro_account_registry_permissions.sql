grant select (
  id, organization_id, player_id, platform_region, game_name, tag_line,
  puuid, account_type, status, confidence, source_type, archived_at
) on app.player_accounts to lol_ingest;
