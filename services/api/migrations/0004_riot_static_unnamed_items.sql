alter table riot_static.item_versions
  drop constraint item_versions_name_check;

alter table riot_static.item_versions
  add constraint item_versions_name_length_check
  check (char_length(name) <= 200);

alter table riot_static.item_versions
  add column is_displayable boolean not null default true;

create index item_versions_displayable_name_idx
  on riot_static.item_versions (patch_id, locale, lower(name))
  where is_displayable;
