create table riot_match.draft_bans (
  match_id text not null,
  team_id integer not null,
  pick_turn integer not null check (pick_turn between 1 and 20),
  champion_id integer check (champion_id is null or champion_id > 0),
  is_skipped boolean not null,
  primary key (match_id, team_id, pick_turn),
  foreign key (match_id, team_id)
    references riot_match.teams (match_id, team_id)
    on delete cascade,
  check (
    (is_skipped and champion_id is null)
    or (not is_skipped and champion_id is not null)
  )
);

insert into riot_match.draft_bans (
  match_id,
  team_id,
  pick_turn,
  champion_id,
  is_skipped
)
select
  teams.match_id,
  teams.team_id,
  (ban.value ->> 'pickTurn')::integer,
  case
    when (ban.value ->> 'championId')::integer > 0
      then (ban.value ->> 'championId')::integer
    else null
  end,
  (ban.value ->> 'championId')::integer <= 0
from riot_match.teams
cross join lateral jsonb_array_elements(teams.bans) as ban(value)
where jsonb_typeof(ban.value) = 'object'
  and (ban.value ->> 'pickTurn') ~ '^[0-9]+$'
  and (ban.value ->> 'championId') ~ '^-?[0-9]+$'
  and (ban.value ->> 'pickTurn')::integer between 1 and 20
on conflict do nothing;

alter table riot_match.teams
  drop column bans;

create table riot_match.timeline_frames (
  match_id text not null references riot_match.matches(match_id) on delete cascade,
  frame_index integer not null check (frame_index >= 0),
  timestamp_ms bigint not null check (timestamp_ms >= 0),
  primary key (match_id, frame_index)
);

create table riot_match.participant_frames (
  match_id text not null,
  frame_index integer not null,
  participant_id integer not null,
  level integer check (level is null or level between 1 and 30),
  xp integer check (xp is null or xp >= 0),
  total_gold integer check (total_gold is null or total_gold >= 0),
  current_gold integer check (current_gold is null or current_gold >= 0),
  minions_killed integer check (minions_killed is null or minions_killed >= 0),
  jungle_minions_killed integer check (
    jungle_minions_killed is null or jungle_minions_killed >= 0
  ),
  position_x integer,
  position_y integer,
  primary key (match_id, frame_index, participant_id),
  foreign key (match_id, frame_index)
    references riot_match.timeline_frames (match_id, frame_index)
    on delete cascade,
  foreign key (match_id, participant_id)
    references riot_match.participants (match_id, participant_id)
    on delete cascade
);

create table riot_match.timeline_events (
  match_id text not null,
  frame_index integer not null,
  event_index integer not null check (event_index >= 0),
  timestamp_ms bigint not null check (timestamp_ms >= 0),
  event_type text not null check (event_type ~ '^[A-Z0-9_]{2,80}$'),
  participant_id integer check (participant_id is null or participant_id between 1 and 20),
  killer_id integer check (killer_id is null or killer_id between 0 and 20),
  victim_id integer check (victim_id is null or victim_id between 1 and 20),
  creator_id integer check (creator_id is null or creator_id between 0 and 20),
  assisting_participant_ids integer[] not null default '{}'::integer[] check (
    cardinality(assisting_participant_ids) <= 20
    and assisting_participant_ids <@ array[
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20
    ]::integer[]
  ),
  item_id integer check (item_id is null or item_id >= 0),
  before_item_id integer check (before_item_id is null or before_item_id >= 0),
  after_item_id integer check (after_item_id is null or after_item_id >= 0),
  skill_slot integer check (skill_slot is null or skill_slot between 0 and 8),
  level_up_type text check (level_up_type is null or char_length(level_up_type) <= 40),
  killer_team_id integer check (killer_team_id is null or killer_team_id in (100, 200)),
  monster_type text check (monster_type is null or char_length(monster_type) <= 80),
  monster_sub_type text check (monster_sub_type is null or char_length(monster_sub_type) <= 80),
  building_type text check (building_type is null or char_length(building_type) <= 80),
  tower_type text check (tower_type is null or char_length(tower_type) <= 80),
  lane_type text check (lane_type is null or char_length(lane_type) <= 80),
  ward_type text check (ward_type is null or char_length(ward_type) <= 80),
  position_x integer,
  position_y integer,
  primary key (match_id, frame_index, event_index),
  foreign key (match_id, frame_index)
    references riot_match.timeline_frames (match_id, frame_index)
    on delete cascade
);

create index draft_bans_champion_idx
  on riot_match.draft_bans (champion_id, match_id)
  where champion_id is not null;
create index participant_frames_progression_idx
  on riot_match.participant_frames (match_id, participant_id, frame_index);
create index timeline_events_type_time_idx
  on riot_match.timeline_events (event_type, timestamp_ms, match_id);
create index timeline_events_participant_time_idx
  on riot_match.timeline_events (match_id, participant_id, timestamp_ms)
  where participant_id is not null;
create index timeline_events_item_idx
  on riot_match.timeline_events (item_id, match_id)
  where item_id is not null and item_id > 0;

grant select on
  riot_match.draft_bans,
  riot_match.timeline_frames,
  riot_match.participant_frames,
  riot_match.timeline_events
to lol_api;

grant select, insert, update, delete on
  riot_match.draft_bans,
  riot_match.timeline_frames,
  riot_match.participant_frames,
  riot_match.timeline_events
to lol_ingest;
