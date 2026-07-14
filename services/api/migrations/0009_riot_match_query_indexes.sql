drop index riot_match.matches_queue_creation_idx;

create index matches_creation_cursor_idx
  on riot_match.matches (game_creation desc, match_id desc);

create index matches_queue_creation_cursor_idx
  on riot_match.matches (queue_id, game_creation desc, match_id desc);

create index matches_platform_creation_cursor_idx
  on riot_match.matches (platform_id, game_creation desc, match_id desc);
