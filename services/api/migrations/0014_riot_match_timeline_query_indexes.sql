drop index riot_match.timeline_events_participant_time_idx;

create index timeline_events_match_type_cursor_idx
  on riot_match.timeline_events (match_id, event_type, frame_index, event_index);

create index timeline_events_match_participant_cursor_idx
  on riot_match.timeline_events (match_id, participant_id, frame_index, event_index)
  where participant_id is not null;

create index timeline_events_match_item_cursor_idx
  on riot_match.timeline_events (match_id, frame_index, event_index)
  where item_id is not null;
