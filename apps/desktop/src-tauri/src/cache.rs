use std::{collections::HashMap, path::Path};

use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};

use crate::{
    advice,
    models::{
        AramCombatStats, AramHistoryEntry, AramItem, AramMatchParticipant, AramProfile,
        CompletedAramMatch, DesktopPreferences, FrequentTeammate, ImpactBreakdown,
        LiveAramSnapshot, LocalBuildRecommendation, OverlayPreview,
    },
};

pub struct AramCache {
    connection: Connection,
}

struct TeammateAggregate {
    display_name: Option<String>,
    games: i64,
    wins: i64,
    last_played_at: String,
    champion_counts: HashMap<i64, i64>,
    is_riot_friend: bool,
    profile_icon_data_url: Option<String>,
}

impl AramCache {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, rusqlite::Error> {
        let connection = Connection::open(path)?;
        connection.execute_batch(
            "pragma journal_mode = wal;
             pragma foreign_keys = on;
             create table if not exists aram_sessions (
               session_key text primary key,
               first_observed_at text not null,
               last_observed_at text not null,
               game_time_seconds real not null,
               champion_name text not null,
               level integer not null,
               current_gold real not null,
               health_percent real not null,
               kills integer not null,
               deaths integer not null,
               assists integer not null,
               items_json text not null,
               allies_json text not null,
               enemies_json text not null,
               participants_json text not null default '[]'
             );
             create index if not exists aram_sessions_champion_time_idx
               on aram_sessions(champion_name, game_time_seconds desc, last_observed_at desc);
             create table if not exists aram_completed_matches (
               match_key text primary key,
               game_created_at text not null,
               patch_version text not null default 'unknown',
               game_duration_seconds integer not null,
               queue_id integer not null,
               game_mode text not null,
               champion_id integer not null,
               win integer not null check (win in (0,1)),
               kills integer not null,
               deaths integer not null,
               assists integer not null,
               damage_to_champions integer not null,
               damage_taken integer not null,
               gold_earned integer not null,
               minions_killed integer not null,
               item_ids_json text not null,
               houma_score integer not null check (houma_score between 0 and 100),
               houma_grade text not null,
               kill_participation real not null,
               damage_share real not null,
               damage_per_minute real not null
             );
             create index if not exists aram_completed_matches_created_idx
               on aram_completed_matches(game_created_at desc);
             create table if not exists aram_match_participants (
               match_key text not null references aram_completed_matches(match_key) on delete cascade,
               slot integer not null,
               identity_key text not null,
               is_local integer not null check (is_local in (0,1)),
               is_riot_friend integer not null check (is_riot_friend in (0,1)),
               team_id integer not null,
               champion_id integer not null,
               level integer not null,
               kills integer not null,
               deaths integer not null,
               assists integer not null,
               damage_to_champions integer not null,
               damage_per_minute real not null,
               damage_share real not null,
               kill_participation real not null,
               gold_earned integer not null,
               minions_killed integer not null,
               item_ids_json text not null,
               spell_ids_json text not null,
               perk_ids_json text not null,
               augments_json text not null default '[]',
               build_archetype text not null default 'unknown',
               combat_stats_json text not null default '{}',
               impact_breakdown_json text not null default '{}',
               impact_score integer not null check (impact_score between 0 and 100),
               impact_rank integer not null,
               primary key (match_key, slot)
             );
             create index if not exists aram_match_participants_identity_idx
               on aram_match_participants(identity_key, is_local);
             create table if not exists aram_profile_metadata (
               key text primary key,
               value text not null
             );
             create table if not exists aram_playstyle_preferences (
               champion_name text primary key,
               style text not null,
               updated_at text not null
             );",
        )?;
        ensure_column(
            &connection,
            "aram_sessions",
            "participants_json",
            "text not null default '[]'",
        )?;
        ensure_column(
            &connection,
            "aram_completed_matches",
            "patch_version",
            "text not null default 'unknown'",
        )?;
        ensure_column(
            &connection,
            "aram_match_participants",
            "augments_json",
            "text not null default '[]'",
        )?;
        ensure_column(
            &connection,
            "aram_match_participants",
            "build_archetype",
            "text not null default 'unknown'",
        )?;
        ensure_column(
            &connection,
            "aram_match_participants",
            "combat_stats_json",
            "text not null default '{}'",
        )?;
        ensure_column(
            &connection,
            "aram_match_participants",
            "impact_breakdown_json",
            "text not null default '{}'",
        )?;
        Ok(Self { connection })
    }

    pub fn upsert(&self, snapshot: &LiveAramSnapshot) -> Result<(), String> {
        self.connection.execute("insert into aram_sessions (session_key, first_observed_at, last_observed_at, game_time_seconds, champion_name, level, current_gold, health_percent, kills, deaths, assists, items_json, allies_json, enemies_json, participants_json) values (?1,?2,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14) on conflict(session_key) do update set last_observed_at=excluded.last_observed_at, game_time_seconds=max(aram_sessions.game_time_seconds,excluded.game_time_seconds), level=excluded.level, current_gold=excluded.current_gold, health_percent=excluded.health_percent, kills=excluded.kills, deaths=excluded.deaths, assists=excluded.assists, items_json=excluded.items_json, allies_json=excluded.allies_json, enemies_json=excluded.enemies_json, participants_json=excluded.participants_json", params![snapshot.session_key, snapshot.observed_at, snapshot.game_time_seconds, snapshot.champion_name, snapshot.level, snapshot.current_gold, snapshot.health_percent, snapshot.kills, snapshot.deaths, snapshot.assists, json(&snapshot.items)?, json(&snapshot.allies)?, json(&snapshot.enemies)?, json(&snapshot.participants)?]).map_err(|error| format!("Local ARAM cache write failed: {error}"))?;
        Ok(())
    }

    pub fn list(&self, limit: i64) -> Result<Vec<AramHistoryEntry>, String> {
        let mut statement = self.connection.prepare("select session_key, first_observed_at, last_observed_at, game_time_seconds, champion_name, level, current_gold, health_percent, kills, deaths, assists, items_json, allies_json, enemies_json, participants_json from aram_sessions order by last_observed_at desc limit ?1").map_err(db_error)?;
        let rows = statement
            .query_map([limit], |row| {
                let items: String = row.get(11)?;
                let allies: String = row.get(12)?;
                let enemies: String = row.get(13)?;
                let participants: String = row.get(14)?;
                let last: String = row.get(2)?;
                Ok(AramHistoryEntry {
                    snapshot: LiveAramSnapshot {
                        session_key: row.get(0)?,
                        observed_at: last.clone(),
                        game_time_seconds: row.get(3)?,
                        champion_name: row.get(4)?,
                        level: row.get(5)?,
                        current_gold: row.get(6)?,
                        health_percent: row.get(7)?,
                        kills: row.get(8)?,
                        deaths: row.get(9)?,
                        assists: row.get(10)?,
                        items: serde_json::from_str(&items).unwrap_or_default(),
                        allies: serde_json::from_str(&allies).unwrap_or_default(),
                        enemies: serde_json::from_str(&enemies).unwrap_or_default(),
                        abilities: Vec::new(),
                        participants: serde_json::from_str(&participants).unwrap_or_default(),
                    },
                    first_observed_at: row.get(1)?,
                    last_observed_at: last,
                })
            })
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)
    }

    pub fn upsert_completed_matches(&self, matches: &[CompletedAramMatch]) -> Result<(), String> {
        let transaction = self.connection.unchecked_transaction().map_err(db_error)?;
        for item in matches {
            transaction.execute(
                "insert into aram_completed_matches (match_key, game_created_at, patch_version, game_duration_seconds, queue_id, game_mode, champion_id, win, kills, deaths, assists, damage_to_champions, damage_taken, gold_earned, minions_killed, item_ids_json, houma_score, houma_grade, kill_participation, damage_share, damage_per_minute) values (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21) on conflict(match_key) do update set game_created_at=excluded.game_created_at, patch_version=excluded.patch_version, game_duration_seconds=excluded.game_duration_seconds, queue_id=excluded.queue_id, game_mode=excluded.game_mode, champion_id=excluded.champion_id, win=excluded.win, kills=excluded.kills, deaths=excluded.deaths, assists=excluded.assists, damage_to_champions=excluded.damage_to_champions, damage_taken=excluded.damage_taken, gold_earned=excluded.gold_earned, minions_killed=excluded.minions_killed, item_ids_json=excluded.item_ids_json, houma_score=excluded.houma_score, houma_grade=excluded.houma_grade, kill_participation=excluded.kill_participation, damage_share=excluded.damage_share, damage_per_minute=excluded.damage_per_minute",
                params![item.match_key, item.game_created_at, item.patch_version, item.game_duration_seconds, item.queue_id, item.game_mode, item.champion_id, item.win, item.kills, item.deaths, item.assists, item.damage_to_champions, item.damage_taken, item.gold_earned, item.minions_killed, json(&item.item_ids)?, item.impact_score, "impact", item.kill_participation, item.damage_share, item.damage_per_minute],
            ).map_err(db_error)?;
            transaction
                .execute(
                    "delete from aram_match_participants where match_key = ?1",
                    [&item.match_key],
                )
                .map_err(db_error)?;
            for (slot, participant) in item.participants.iter().enumerate() {
                transaction.execute(
                    "insert into aram_match_participants (match_key, slot, identity_key, is_local, is_riot_friend, team_id, champion_id, level, kills, deaths, assists, damage_to_champions, damage_per_minute, damage_share, kill_participation, gold_earned, minions_killed, item_ids_json, spell_ids_json, perk_ids_json, augments_json, build_archetype, combat_stats_json, impact_breakdown_json, impact_score, impact_rank) values (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)",
                    params![item.match_key, slot as i64, participant.identity_key, participant.is_local, participant.is_riot_friend, participant.team_id, participant.champion_id, participant.level, participant.kills, participant.deaths, participant.assists, participant.damage_to_champions, participant.damage_per_minute, participant.damage_share, participant.kill_participation, participant.gold_earned, participant.minions_killed, json(&participant.item_ids)?, json(&participant.spell_ids)?, json(&participant.perk_ids)?, json(&participant.augments)?, participant.build_archetype, json(&participant.combat_stats)?, json(&participant.impact_breakdown)?, participant.impact_score, participant.impact_rank],
                ).map_err(db_error)?;
            }
        }
        let synced_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
        transaction.execute("insert into aram_profile_metadata (key, value) values ('last_synced_at', ?1) on conflict(key) do update set value=excluded.value", [synced_at]).map_err(db_error)?;
        transaction.commit().map_err(db_error)
    }

    pub fn completed_matches(&self, limit: i64) -> Result<Vec<CompletedAramMatch>, String> {
        let mut statement = self.connection.prepare("select match_key, game_created_at, patch_version, game_duration_seconds, queue_id, game_mode, champion_id, win, kills, deaths, assists, damage_to_champions, damage_taken, gold_earned, minions_killed, item_ids_json, houma_score, kill_participation, damage_share, damage_per_minute from aram_completed_matches order by game_created_at desc limit ?1").map_err(db_error)?;
        let rows = statement
            .query_map([limit.clamp(1, 100)], |row| {
                let item_ids: String = row.get(15)?;
                Ok(CompletedAramMatch {
                    match_key: row.get(0)?,
                    game_created_at: row.get(1)?,
                    patch_version: row.get(2)?,
                    game_duration_seconds: row.get(3)?,
                    queue_id: row.get(4)?,
                    game_mode: row.get(5)?,
                    champion_id: row.get(6)?,
                    win: row.get(7)?,
                    kills: row.get(8)?,
                    deaths: row.get(9)?,
                    assists: row.get(10)?,
                    damage_to_champions: row.get(11)?,
                    damage_taken: row.get(12)?,
                    gold_earned: row.get(13)?,
                    minions_killed: row.get(14)?,
                    item_ids: serde_json::from_str(&item_ids).unwrap_or_default(),
                    impact_score: row.get(16)?,
                    impact_rank: 0,
                    context_complete: false,
                    kill_participation: row.get(17)?,
                    damage_share: row.get(18)?,
                    damage_per_minute: row.get(19)?,
                    participants: Vec::new(),
                })
            })
            .map_err(db_error)?;
        let mut matches = rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?;
        drop(statement);
        for item in &mut matches {
            item.participants = self.match_participants(&item.match_key)?;
            item.impact_rank = item
                .participants
                .iter()
                .find(|participant| participant.is_local)
                .map(|participant| participant.impact_rank)
                .unwrap_or_default();
            item.context_complete = item.participants.len() == 10;
        }
        Ok(matches)
    }

    fn match_participants(&self, match_key: &str) -> Result<Vec<AramMatchParticipant>, String> {
        let mut statement = self.connection.prepare("select identity_key, is_local, is_riot_friend, team_id, champion_id, level, kills, deaths, assists, damage_to_champions, damage_per_minute, damage_share, kill_participation, gold_earned, minions_killed, item_ids_json, spell_ids_json, perk_ids_json, augments_json, build_archetype, combat_stats_json, impact_breakdown_json, impact_score, impact_rank from aram_match_participants where match_key = ?1 order by slot").map_err(db_error)?;
        let rows = statement
            .query_map([match_key], |row| {
                let item_ids: String = row.get(15)?;
                let spell_ids: String = row.get(16)?;
                let perk_ids: String = row.get(17)?;
                let augments: String = row.get(18)?;
                let combat_stats: String = row.get(20)?;
                let impact_breakdown: String = row.get(21)?;
                Ok(AramMatchParticipant {
                    identity_key: row.get(0)?,
                    profile_icon_id: None,
                    display_name: None,
                    profile_icon_data_url: None,
                    is_local: row.get(1)?,
                    is_riot_friend: row.get(2)?,
                    team_id: row.get(3)?,
                    champion_id: row.get(4)?,
                    level: row.get(5)?,
                    kills: row.get(6)?,
                    deaths: row.get(7)?,
                    assists: row.get(8)?,
                    damage_to_champions: row.get(9)?,
                    damage_per_minute: row.get(10)?,
                    damage_share: row.get(11)?,
                    kill_participation: row.get(12)?,
                    gold_earned: row.get(13)?,
                    minions_killed: row.get(14)?,
                    item_ids: serde_json::from_str(&item_ids).unwrap_or_default(),
                    spell_ids: serde_json::from_str(&spell_ids).unwrap_or_default(),
                    perk_ids: serde_json::from_str(&perk_ids).unwrap_or_default(),
                    augments: serde_json::from_str(&augments).unwrap_or_default(),
                    build_archetype: row.get(19)?,
                    combat_stats: serde_json::from_str::<AramCombatStats>(&combat_stats)
                        .unwrap_or_default(),
                    impact_breakdown: serde_json::from_str::<ImpactBreakdown>(&impact_breakdown)
                        .unwrap_or_default(),
                    impact_score: row.get(22)?,
                    impact_rank: row.get(23)?,
                })
            })
            .map_err(db_error)?;
        let mut participants = rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?;
        for participant in &mut participants {
            advice::decorate_augments(
                participant.champion_id,
                &participant.build_archetype,
                &mut participant.augments,
            );
        }
        Ok(participants)
    }

    pub fn identity_salt(&self) -> Result<String, String> {
        if let Ok(value) = self.connection.query_row(
            "select value from aram_profile_metadata where key='identity_salt_v1'",
            [],
            |row| row.get::<_, String>(0),
        ) {
            return Ok(value);
        }
        let mut bytes = [0_u8; 32];
        getrandom::fill(&mut bytes)
            .map_err(|_| "Local identity salt generation failed".to_string())?;
        let value = bytes
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        self.connection
            .execute(
                "insert into aram_profile_metadata (key, value) values ('identity_salt_v1', ?1) on conflict(key) do nothing",
                [&value],
            )
            .map_err(db_error)?;
        Ok(value)
    }

    pub fn aram_profile(
        &self,
        sync_state: &'static str,
        sync_message: impl Into<String>,
    ) -> Result<AramProfile, String> {
        let matches = self.completed_matches(40)?;
        self.build_profile(sync_state, sync_message.into(), matches)
    }

    pub fn aram_profile_with_matches(
        &self,
        sync_state: &'static str,
        sync_message: impl Into<String>,
        matches: Vec<CompletedAramMatch>,
    ) -> Result<AramProfile, String> {
        self.build_profile(sync_state, sync_message.into(), matches)
    }

    pub fn overlay_preview(&self) -> Result<Option<OverlayPreview>, String> {
        let Some(game) = self.completed_matches(40)?.into_iter().next() else {
            return Ok(None);
        };
        let Some(local) = game
            .participants
            .iter()
            .find(|participant| participant.is_local)
        else {
            return Ok(None);
        };
        let ally_champion_ids = game
            .participants
            .iter()
            .filter(|participant| participant.team_id == local.team_id)
            .map(|participant| participant.champion_id)
            .collect();
        let enemy_champion_ids = game
            .participants
            .iter()
            .filter(|participant| participant.team_id != local.team_id)
            .map(|participant| participant.champion_id)
            .collect();
        Ok(Some(OverlayPreview {
            champion_id: game.champion_id,
            item_ids: game.item_ids,
            augments: local.augments.clone(),
            ally_champion_ids,
            enemy_champion_ids,
            kills: game.kills,
            deaths: game.deaths,
            assists: game.assists,
            impact_score: game.impact_score,
            impact_rank: game.impact_rank,
            build_archetype: local.build_archetype.clone(),
            game_created_at: game.game_created_at,
            patch_version: game.patch_version,
        }))
    }

    fn build_profile(
        &self,
        sync_state: &'static str,
        sync_message: String,
        matches: Vec<CompletedAramMatch>,
    ) -> Result<AramProfile, String> {
        let sample_games = matches.len() as i64;
        let wins = matches.iter().filter(|item| item.win).count() as i64;
        let denominator = sample_games.max(1) as f64;
        let average = |value: fn(&CompletedAramMatch) -> f64| {
            matches.iter().map(value).sum::<f64>() / denominator
        };
        let mut champion_counts = HashMap::<i64, i64>::new();
        for item in &matches {
            *champion_counts.entry(item.champion_id).or_default() += 1;
        }
        let top_champion_id = champion_counts
            .into_iter()
            .max_by(|left, right| left.1.cmp(&right.1).then(right.0.cmp(&left.0)))
            .map(|item| item.0);
        let synced_at = self
            .connection
            .query_row(
                "select value from aram_profile_metadata where key='last_synced_at'",
                [],
                |row| row.get(0),
            )
            .ok();
        Ok(AramProfile {
            sync_state,
            sync_message,
            synced_at,
            source: "local_lcu_match_history_cache",
            sample_games,
            wins,
            win_rate: wins as f64 / denominator,
            average_kda: average(|item| (item.kills + item.assists) as f64 / item.deaths.max(1) as f64),
            average_kills: average(|item| item.kills as f64),
            average_deaths: average(|item| item.deaths as f64),
            average_assists: average(|item| item.assists as f64),
            average_damage_to_champions: average(|item| item.damage_to_champions as f64),
            average_impact_score: average(|item| item.impact_score as f64),
            top_champion_id,
            algorithm_version: "houma-aram-impact-v5",
            caveats: vec![
                "Impact Houma is a descriptive local score, not Riot's post-game mastery grade or hidden MMR.".to_string(),
                "It adapts offense, durability and utility weights to the observed build archetype, with a bounded outcome component.".to_string(),
            ],
            frequent_teammates: frequent_teammates(&matches),
            recent_matches: matches,
        })
    }

    pub fn recommend(&self, champion_name: &str) -> Result<LocalBuildRecommendation, String> {
        let sessions = self
            .list(500)?
            .into_iter()
            .filter(|entry| {
                entry
                    .snapshot
                    .champion_name
                    .eq_ignore_ascii_case(champion_name)
                    && entry.snapshot.game_time_seconds >= 600.0
            })
            .collect::<Vec<_>>();
        let sample_games = sessions.len() as i64;
        if sample_games < 3 {
            return Ok(insufficient(champion_name, sample_games));
        }
        let mut frequency: HashMap<i64, i64> = HashMap::new();
        for session in &sessions {
            for AramItem { id, .. } in &session.snapshot.items {
                *frequency.entry(*id).or_default() += 1;
            }
        }
        let mut items = frequency.into_iter().collect::<Vec<_>>();
        items.sort_by(|left, right| right.1.cmp(&left.1).then(left.0.cmp(&right.0)));
        Ok(LocalBuildRecommendation {
            state: "available",
            champion_name: champion_name.to_string(),
            item_ids: items.into_iter().take(6).map(|item| item.0).collect(),
            sample_games,
            confidence: (sample_games as f64 / (sample_games as f64 + 10.0)).min(0.8),
            algorithm_version: "personal-aram-item-frequency-v1",
            inventory_semantics: "unordered_late_game_inventory",
            caveats: vec![
                "Personal late-game frequency is descriptive, not a causal win-rate estimate."
                    .to_string(),
                "No purchase order is inferred; adapt to the current threats and shop state."
                    .to_string(),
            ],
            global: None,
        })
    }

    pub fn playstyle(&self, champion_name: &str) -> Result<String, String> {
        self.connection
            .query_row(
                "select style from aram_playstyle_preferences where champion_name = ?1",
                [champion_name.to_ascii_lowercase()],
                |row| row.get::<_, String>(0),
            )
            .or_else(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => Ok("adaptive".to_string()),
                other => Err(other),
            })
            .map_err(db_error)
    }

    pub fn set_playstyle(&self, champion_name: &str, style: &str) -> Result<String, String> {
        let style = advice::valid_style(style);
        let updated_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
        self.connection
            .execute(
                "insert into aram_playstyle_preferences (champion_name, style, updated_at) values (?1, ?2, ?3) on conflict(champion_name) do update set style=excluded.style, updated_at=excluded.updated_at",
                params![champion_name.to_ascii_lowercase(), style, updated_at],
            )
            .map_err(db_error)?;
        Ok(style.to_string())
    }

    pub fn desktop_preferences(&self) -> Result<DesktopPreferences, String> {
        let overlay_shortcut = self
            .metadata_value("overlay_shortcut_v1")?
            .unwrap_or_else(|| "Ctrl+Shift+H".to_string());
        let overlay_enabled = self
            .metadata_value("overlay_enabled_v1")?
            .map(|value| value != "false")
            .unwrap_or(true);
        Ok(DesktopPreferences {
            overlay_shortcut,
            overlay_enabled,
        })
    }

    pub fn set_overlay_shortcut(&self, shortcut: &str) -> Result<(), String> {
        self.set_metadata_value("overlay_shortcut_v1", shortcut)
    }

    pub fn set_overlay_enabled(&self, enabled: bool) -> Result<(), String> {
        self.set_metadata_value("overlay_enabled_v1", if enabled { "true" } else { "false" })
    }

    fn metadata_value(&self, key: &str) -> Result<Option<String>, String> {
        self.connection
            .query_row(
                "select value from aram_profile_metadata where key = ?1",
                [key],
                |row| row.get::<_, String>(0),
            )
            .map(Some)
            .or_else(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => Ok(None),
                other => Err(other),
            })
            .map_err(db_error)
    }

    fn set_metadata_value(&self, key: &str, value: &str) -> Result<(), String> {
        self.connection
            .execute(
                "insert into aram_profile_metadata (key, value) values (?1, ?2) on conflict(key) do update set value=excluded.value",
                params![key, value],
            )
            .map_err(db_error)?;
        Ok(())
    }
}

fn frequent_teammates(matches: &[CompletedAramMatch]) -> Vec<FrequentTeammate> {
    let mut aggregates = HashMap::<String, TeammateAggregate>::new();
    for game in matches {
        let Some(local_team_id) = game
            .participants
            .iter()
            .find(|participant| participant.is_local)
            .map(|participant| participant.team_id)
        else {
            continue;
        };
        for participant in game
            .participants
            .iter()
            .filter(|participant| !participant.is_local && participant.team_id == local_team_id)
        {
            let aggregate = aggregates
                .entry(participant.identity_key.clone())
                .or_insert_with(|| TeammateAggregate {
                    display_name: None,
                    games: 0,
                    wins: 0,
                    last_played_at: game.game_created_at.clone(),
                    champion_counts: HashMap::new(),
                    is_riot_friend: false,
                    profile_icon_data_url: None,
                });
            if participant.display_name.is_some() {
                aggregate.display_name = participant.display_name.clone();
            }
            aggregate.games += 1;
            aggregate.wins += i64::from(game.win);
            aggregate.last_played_at = aggregate
                .last_played_at
                .clone()
                .max(game.game_created_at.clone());
            *aggregate
                .champion_counts
                .entry(participant.champion_id)
                .or_default() += 1;
            aggregate.is_riot_friend |= participant.is_riot_friend;
            if participant.profile_icon_data_url.is_some() {
                aggregate.profile_icon_data_url = participant.profile_icon_data_url.clone();
            }
        }
    }
    let mut frequent = aggregates
        .into_values()
        .filter(|aggregate| aggregate.games >= 2)
        .map(|aggregate| {
            let champion_id = aggregate
                .champion_counts
                .into_iter()
                .max_by(|left, right| left.1.cmp(&right.1).then(right.0.cmp(&left.0)))
                .map(|item| item.0)
                .unwrap_or_default();
            FrequentTeammate {
                display_name: aggregate.display_name,
                profile_icon_data_url: aggregate.profile_icon_data_url,
                games_together: aggregate.games,
                wins_together: aggregate.wins,
                win_rate: aggregate.wins as f64 / aggregate.games as f64,
                last_played_at: aggregate.last_played_at,
                most_played_champion_id: champion_id,
                is_riot_friend: aggregate.is_riot_friend,
            }
        })
        .collect::<Vec<_>>();
    frequent.sort_by(|left, right| {
        right
            .games_together
            .cmp(&left.games_together)
            .then_with(|| right.last_played_at.cmp(&left.last_played_at))
    });
    frequent.truncate(5);
    frequent
}

fn insufficient(champion: &str, sample_games: i64) -> LocalBuildRecommendation {
    LocalBuildRecommendation {
        state: "insufficient_data",
        champion_name: champion.to_string(),
        item_ids: Vec::new(),
        sample_games,
        confidence: 0.0,
        algorithm_version: "personal-aram-item-frequency-v1",
        inventory_semantics: "unordered_late_game_inventory",
        caveats: vec![
            "At least three distinct late-game ARAM sessions are required.".to_string(),
            "No purchase order is inferred.".to_string(),
        ],
        global: None,
    }
}
fn json<T: serde::Serialize>(value: &T) -> Result<String, String> {
    serde_json::to_string(value)
        .map_err(|error| format!("Local ARAM cache serialization failed: {error}"))
}
fn db_error(error: rusqlite::Error) -> String {
    format!("Local ARAM cache query failed: {error}")
}

fn ensure_column(
    connection: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), rusqlite::Error> {
    let mut statement = connection.prepare(&format!("pragma table_info({table})"))?;
    let existing = statement
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !existing.iter().any(|name| name == column) {
        connection.execute(
            &format!("alter table {table} add column {column} {definition}"),
            [],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::models::{
        AramAugment, AramCombatStats, AramItem, AramMatchParticipant, CompletedAramMatch,
        ImpactBreakdown, LiveAramSnapshot,
    };

    use super::AramCache;

    fn snapshot(key: &str, items: &[i64]) -> LiveAramSnapshot {
        LiveAramSnapshot {
            session_key: key.to_string(),
            observed_at: "2026-07-13T00:00:00.000Z".to_string(),
            game_time_seconds: 900.0,
            champion_name: "Ahri".to_string(),
            level: 16,
            current_gold: 500.0,
            health_percent: 0.8,
            kills: 8,
            deaths: 4,
            assists: 15,
            items: items
                .iter()
                .map(|id| AramItem {
                    id: *id,
                    name: format!("Item {id}"),
                    count: 1,
                })
                .collect(),
            allies: Vec::new(),
            enemies: Vec::new(),
            abilities: Vec::new(),
            participants: Vec::new(),
        }
    }

    #[test]
    fn deduplicates_sessions_and_requires_three_late_games() {
        let cache = AramCache::open(":memory:").unwrap();
        cache.upsert(&snapshot("game-1", &[3089, 3020])).unwrap();
        cache.upsert(&snapshot("game-1", &[3089, 3020])).unwrap();
        assert_eq!(cache.recommend("Ahri").unwrap().state, "insufficient_data");
        cache.upsert(&snapshot("game-2", &[3089, 3157])).unwrap();
        cache.upsert(&snapshot("game-3", &[3089, 3135])).unwrap();
        let recommendation = cache.recommend("Ahri").unwrap();
        assert_eq!(recommendation.state, "available");
        assert_eq!(recommendation.sample_games, 3);
        assert_eq!(recommendation.item_ids[0], 3089);
    }

    #[test]
    fn caches_only_sanitized_completed_matches_and_builds_profile() {
        let cache = AramCache::open(":memory:").unwrap();
        let completed = CompletedAramMatch {
            match_key: "EUW1_42".to_string(),
            game_created_at: "2026-07-14T00:00:00.000Z".to_string(),
            patch_version: "16.13".to_string(),
            game_duration_seconds: 1200,
            queue_id: 450,
            game_mode: "ARAM".to_string(),
            champion_id: 103,
            win: true,
            kills: 10,
            deaths: 5,
            assists: 20,
            damage_to_champions: 30000,
            damage_taken: 15000,
            gold_earned: 14000,
            minions_killed: 44,
            item_ids: vec![3089, 3020],
            impact_score: 87,
            impact_rank: 1,
            context_complete: false,
            kill_participation: 0.75,
            damage_share: 0.30,
            damage_per_minute: 1500.0,
            participants: vec![AramMatchParticipant {
                identity_key: "private-installation-hash".to_string(),
                profile_icon_id: Some(29),
                display_name: Some("Must not persist".to_string()),
                profile_icon_data_url: Some("data:image/jpeg;base64,private".to_string()),
                is_local: true,
                is_riot_friend: false,
                team_id: 100,
                champion_id: 103,
                level: 18,
                kills: 10,
                deaths: 5,
                assists: 20,
                damage_to_champions: 30000,
                damage_per_minute: 1500.0,
                damage_share: 0.30,
                kill_participation: 0.75,
                gold_earned: 14000,
                minions_killed: 44,
                item_ids: vec![3089, 3020],
                spell_ids: vec![4, 32],
                perk_ids: vec![8112],
                augments: vec![AramAugment {
                    id: 2010,
                    name: "Malefices de zone".to_string(),
                    api_name: "ARAM_DoubleTap".to_string(),
                    rarity: "gold".to_string(),
                    icon_data_url: Some("data:image/png;base64,static".to_string()),
                    affinity: None,
                }],
                build_archetype: "Mage".to_string(),
                impact_breakdown: ImpactBreakdown {
                    offense: 90,
                    durability: 42,
                    utility: 63,
                    outcome: 100,
                },
                combat_stats: AramCombatStats {
                    damage_taken: 15_000,
                    magic_damage_to_champions: 30_000,
                    ..AramCombatStats::default()
                },
                impact_score: 87,
                impact_rank: 1,
            }],
        };
        cache
            .upsert_completed_matches(&[completed.clone(), completed])
            .unwrap();
        let profile = cache
            .aram_profile("synced", "History synchronized")
            .unwrap();
        assert_eq!(profile.sample_games, 1);
        assert_eq!(profile.wins, 1);
        assert_eq!(profile.top_champion_id, Some(103));
        assert_eq!(profile.recent_matches[0].impact_score, 87);
        assert_eq!(profile.recent_matches[0].patch_version, "16.13");
        assert_eq!(
            profile.recent_matches[0].participants[0].augments[0].id,
            2010
        );
        assert_eq!(profile.recent_matches[0].participants.len(), 1);
        assert!(profile.recent_matches[0].participants[0]
            .display_name
            .is_none());
        assert!(profile.recent_matches[0].participants[0]
            .profile_icon_data_url
            .is_none());
        let serialized = serde_json::to_string(&profile).unwrap();
        assert!(!serialized.to_ascii_lowercase().contains("puuid"));
        assert!(!serialized.contains("gameName"));
        assert!(!serialized.contains("private-installation-hash"));
        assert!(!serialized.contains("Must not persist"));
        assert_eq!(
            cache.identity_salt().unwrap(),
            cache.identity_salt().unwrap()
        );
    }

    #[test]
    fn persists_a_validated_playstyle_per_champion() {
        let cache = AramCache::open(":memory:").unwrap();
        assert_eq!(cache.playstyle("Seraphine").unwrap(), "adaptive");
        assert_eq!(
            cache.set_playstyle("Seraphine", "support").unwrap(),
            "support"
        );
        assert_eq!(cache.playstyle("SERAPHINE").unwrap(), "support");
        assert_eq!(
            cache.set_playstyle("Seraphine", "invalid").unwrap(),
            "adaptive"
        );
    }
}
