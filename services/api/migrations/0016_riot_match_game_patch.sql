alter table riot_match.matches
  add column game_patch text generated always as (
    split_part(game_version, '.', 1) || '.' || split_part(game_version, '.', 2)
  ) stored;

alter table riot_match.matches
  add constraint matches_game_patch_check
  check (game_patch ~ '^[0-9]+\.[0-9]+$');

create index matches_patch_creation_cursor_idx
  on riot_match.matches (game_patch, game_creation, match_id);
