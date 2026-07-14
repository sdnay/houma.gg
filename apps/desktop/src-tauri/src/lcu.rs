use std::{
    collections::{HashMap, HashSet},
    env, fs,
    path::{Path, PathBuf},
    sync::OnceLock,
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{SecondsFormat, Utc};
use reqwest::{Client, StatusCode};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::{
    advice,
    models::{
        AramAugment, AramCombatStats, AramMatchParticipant, ChampSelectAction, ChampSelectSnapshot,
        CompletedAramMatch, ConnectedAccount, ImpactBreakdown,
    },
};

#[derive(Debug, Clone, Copy, Default)]
struct ItemSignals {
    tank: i64,
    marksman: i64,
    mage: i64,
    support: i64,
    fighter: i64,
}

#[derive(Debug, Clone, Copy, Default)]
struct FriendProfile {
    profile_icon_id: Option<i64>,
}

#[derive(Debug, Clone)]
struct AugmentMetadata {
    name: String,
    api_name: String,
    rarity: String,
    icon_path: Option<String>,
}

struct ImpactEvaluation {
    score: i64,
    kill_participation: f64,
    damage_share: f64,
    damage_per_minute: f64,
    breakdown: ImpactBreakdown,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LcuCredentials {
    pub port: u16,
    pub password: String,
    pub protocol: String,
}

pub fn discover_lockfile() -> Result<LcuCredentials, String> {
    candidate_lockfiles()
        .into_iter()
        .find_map(|path| read_lockfile(&path).ok())
        .ok_or_else(|| {
            "League client lockfile was not found in an approved local install path".to_string()
        })
}

pub async fn gameflow_phase(
    client: &Client,
    credentials: &LcuCredentials,
) -> Result<String, String> {
    let url = format!(
        "{}://127.0.0.1:{}/lol-gameflow/v1/gameflow-phase",
        credentials.protocol, credentials.port
    );
    let response = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| "League client did not answer the local status request".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "League client status returned {}",
            response.status().as_u16()
        ));
    }
    response
        .json::<String>()
        .await
        .map_err(|_| "League client returned an invalid gameflow phase".to_string())
}

pub async fn current_account(
    client: &Client,
    credentials: &LcuCredentials,
) -> Result<ConnectedAccount, String> {
    let url = format!(
        "{}://127.0.0.1:{}/lol-summoner/v1/current-summoner",
        credentials.protocol, credentials.port
    );
    let response = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| "League client did not answer the local account request".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "League client account returned {}",
            response.status().as_u16()
        ));
    }
    let payload = response
        .json::<Value>()
        .await
        .map_err(|_| "League client returned an invalid account profile".to_string())?;
    let mut account = sanitize_current_account(&payload)?;
    if account.profile_icon_id > 0 {
        account.profile_icon_data_url =
            profile_icon_data_url(client, credentials, account.profile_icon_id).await;
    }
    Ok(account)
}

pub async fn aram_match_history(
    client: &Client,
    credentials: &LcuCredentials,
    limit: i64,
    identity_salt: &str,
) -> Result<Vec<CompletedAramMatch>, String> {
    let account_url = format!(
        "{}://127.0.0.1:{}/lol-summoner/v1/current-summoner",
        credentials.protocol, credentials.port
    );
    let account = client
        .get(account_url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| "League client did not answer the local profile request".to_string())?;
    if !account.status().is_success() {
        return Err(format!(
            "League client profile returned {}",
            account.status().as_u16()
        ));
    }
    let account_payload = account
        .json::<Value>()
        .await
        .map_err(|_| "League client returned an invalid local profile".to_string())?;
    let puuid = account_payload
        .get("puuid")
        .and_then(Value::as_str)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 128
                && value
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || "-_".contains(character))
        })
        .ok_or_else(|| {
            "League client profile does not expose a valid local account key".to_string()
        })?;
    let end_index = limit.clamp(1, 100) - 1;
    let history_url = format!(
        "{}://127.0.0.1:{}/lol-match-history/v1/products/lol/{}/matches",
        credentials.protocol, credentials.port, puuid
    );
    let response = client
        .get(history_url)
        .query(&[("begIndex", 0_i64), ("endIndex", end_index)])
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| "League client did not answer the local ARAM history request".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "League client ARAM history returned {}",
            response.status().as_u16()
        ));
    }
    let payload = response
        .json::<Value>()
        .await
        .map_err(|_| "League client returned an invalid ARAM history".to_string())?;

    let friend_profiles = local_friend_profiles(client, credentials).await;
    let games = payload
        .pointer("/games/games")
        .and_then(Value::as_array)
        .ok_or_else(|| "League client ARAM history is missing its game list".to_string())?;
    let platform = payload
        .get("platformId")
        .and_then(Value::as_str)
        .unwrap_or("LOCAL");
    let augment_catalog = aram_augment_catalog(client, credentials)
        .await
        .unwrap_or_default();
    let mut matches = Vec::new();
    for summary in games {
        if !is_aram(summary) {
            continue;
        }
        let game_id = integer(summary.get("gameId"));
        let detailed = if game_id > 0 {
            let detail_url = format!(
                "{}://127.0.0.1:{}/lol-match-history/v1/games/{game_id}",
                credentials.protocol, credentials.port
            );
            match client
                .get(detail_url)
                .basic_auth("riot", Some(&credentials.password))
                .send()
                .await
            {
                Ok(detail) if detail.status().is_success() => detail
                    .json::<Value>()
                    .await
                    .unwrap_or_else(|_| summary.clone()),
                _ => summary.clone(),
            }
        } else {
            summary.clone()
        };
        if let Some(completed) = sanitize_aram_game(
            &detailed,
            platform,
            puuid,
            identity_salt,
            &friend_profiles,
            &augment_catalog,
        ) {
            matches.push(completed);
        }
    }
    matches.sort_by(|left, right| right.game_created_at.cmp(&left.game_created_at));
    attach_local_augment_icons(client, credentials, &augment_catalog, &mut matches).await;
    attach_frequent_friend_icons(client, credentials, &mut matches).await;
    Ok(matches)
}

#[cfg(test)]
fn sanitize_aram_match_history(
    payload: &Value,
    local_puuid: &str,
    identity_salt: &str,
    friend_puuids: &HashSet<String>,
) -> Result<Vec<CompletedAramMatch>, String> {
    let games = payload
        .pointer("/games/games")
        .and_then(Value::as_array)
        .ok_or_else(|| "League client ARAM history is missing its game list".to_string())?;
    let platform = payload
        .get("platformId")
        .and_then(Value::as_str)
        .unwrap_or("LOCAL");
    let friend_profiles = friend_puuids
        .iter()
        .map(|puuid| (puuid.clone(), FriendProfile::default()))
        .collect::<HashMap<_, _>>();
    let augment_catalog = HashMap::new();
    let mut matches = games
        .iter()
        .filter(|game| is_aram(game))
        .filter_map(|game| {
            sanitize_aram_game(
                game,
                platform,
                local_puuid,
                identity_salt,
                &friend_profiles,
                &augment_catalog,
            )
        })
        .collect::<Vec<_>>();
    matches.sort_by(|left, right| right.game_created_at.cmp(&left.game_created_at));
    Ok(matches)
}

fn sanitize_aram_game(
    game: &Value,
    platform: &str,
    local_puuid: &str,
    identity_salt: &str,
    friend_profiles: &HashMap<String, FriendProfile>,
    augment_catalog: &HashMap<i64, AugmentMetadata>,
) -> Option<CompletedAramMatch> {
    let identities = game
        .get("participantIdentities")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();
    let participants = game
        .get("participants")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();
    let local_participant_id = identities.iter().find_map(|identity| {
        let player = identity.get("player")?;
        (player.get("puuid").and_then(Value::as_str) == Some(local_puuid))
            .then(|| integer(identity.get("participantId")))
    })?;
    let identity_by_participant = identities
        .iter()
        .map(|identity| (integer(identity.get("participantId")), identity))
        .collect::<HashMap<_, _>>();
    let duration = normalized_duration(integer(game.get("gameDuration")));
    let team_counts = participants
        .iter()
        .fold(HashMap::<i64, usize>::new(), |mut counts, item| {
            *counts.entry(integer(item.get("teamId"))).or_default() += 1;
            counts
        });
    let mut sanitized = participants
        .iter()
        .map(|participant| {
            let participant_id = integer(participant.get("participantId"));
            let player = identity_by_participant
                .get(&participant_id)
                .and_then(|identity| identity.get("player"));
            let puuid = player
                .and_then(|value| value.get("puuid"))
                .and_then(Value::as_str)
                .unwrap_or_default();
            let stats = participant.get("stats").unwrap_or(&Value::Null);
            let team_id = integer(participant.get("teamId"));
            let team = participants
                .iter()
                .filter(|candidate| integer(candidate.get("teamId")) == team_id)
                .collect::<Vec<_>>();
            let team_kills = team
                .iter()
                .map(|candidate| integer(candidate.pointer("/stats/kills")))
                .sum::<i64>();
            let team_damage = team
                .iter()
                .map(|candidate| integer(candidate.pointer("/stats/totalDamageDealtToChampions")))
                .sum::<i64>();
            let team_defense = team
                .iter()
                .map(|candidate| {
                    integer(candidate.pointer("/stats/totalDamageTaken"))
                        + integer(candidate.pointer("/stats/damageSelfMitigated"))
                })
                .sum::<i64>();
            let team_healing = team
                .iter()
                .map(|candidate| integer(candidate.pointer("/stats/totalHeal")))
                .sum::<i64>();
            let team_cc = team
                .iter()
                .map(|candidate| integer(candidate.pointer("/stats/timeCCingOthers")))
                .sum::<i64>();
            let kills = integer(stats.get("kills"));
            let deaths = integer(stats.get("deaths"));
            let assists = integer(stats.get("assists"));
            let damage = integer(stats.get("totalDamageDealtToChampions"));
            let mut item_ids = (0..=6)
                .filter_map(|index| {
                    let value = integer(stats.get(format!("item{index}").as_str()));
                    (value > 0).then_some(value)
                })
                .collect::<Vec<_>>();
            item_ids.truncate(6);
            let spell_ids = [
                integer(participant.get("spell1Id")),
                integer(participant.get("spell2Id")),
            ]
            .into_iter()
            .filter(|value| *value > 0)
            .collect();
            let perk_ids = (0..=5)
                .filter_map(|index| {
                    let value = integer(stats.get(format!("perk{index}").as_str()));
                    (value > 0).then_some(value)
                })
                .collect();
            let mut augments = (1..=6)
                .filter_map(|index| {
                    let id = integer(stats.get(format!("playerAugment{index}").as_str()));
                    (id > 0).then(|| augment_reference(id, augment_catalog))
                })
                .collect::<Vec<_>>();
            let combat_stats = combat_stats(stats);
            let build_archetype = classify_archetype(&item_ids, &combat_stats, kills, assists);
            advice::decorate_augments(
                integer(participant.get("championId")),
                &build_archetype,
                &mut augments,
            );
            let win = boolean(stats.get("win"));
            let performance = performance_score(
                kills,
                deaths,
                assists,
                damage,
                &combat_stats,
                team_kills,
                team_damage,
                team_defense,
                team_healing,
                team_cc,
                duration,
                team_counts.get(&team_id).copied().unwrap_or_default() >= 5,
                win,
                &build_archetype,
            );
            let friend_profile = friend_profiles.get(puuid).copied().unwrap_or_default();
            AramMatchParticipant {
                identity_key: if puuid.is_empty() {
                    format!("match:{}:{participant_id}", integer(game.get("gameId")))
                } else {
                    pseudonymous_identity(identity_salt, puuid)
                },
                profile_icon_id: friend_profile.profile_icon_id,
                display_name: player.and_then(participant_display_name),
                profile_icon_data_url: None,
                is_local: puuid == local_puuid,
                is_riot_friend: !puuid.is_empty() && friend_profiles.contains_key(puuid),
                team_id,
                champion_id: integer(participant.get("championId")),
                level: integer(stats.get("champLevel")),
                kills,
                deaths,
                assists,
                damage_to_champions: damage,
                damage_per_minute: performance.damage_per_minute,
                damage_share: performance.damage_share,
                kill_participation: performance.kill_participation,
                gold_earned: integer(stats.get("goldEarned")),
                minions_killed: integer(stats.get("totalMinionsKilled")),
                item_ids,
                spell_ids,
                perk_ids,
                augments,
                build_archetype,
                impact_breakdown: performance.breakdown,
                combat_stats,
                impact_score: performance.score,
                impact_rank: 0,
            }
        })
        .collect::<Vec<_>>();
    let mut ranking = (0..sanitized.len()).collect::<Vec<_>>();
    ranking.sort_by(|left, right| {
        sanitized[*right]
            .impact_score
            .cmp(&sanitized[*left].impact_score)
            .then(
                sanitized[*right]
                    .damage_to_champions
                    .cmp(&sanitized[*left].damage_to_champions),
            )
            .then(sanitized[*left].deaths.cmp(&sanitized[*right].deaths))
    });
    for (position, index) in ranking.into_iter().enumerate() {
        sanitized[index].impact_rank = position as i64 + 1;
    }
    let local = sanitized
        .iter()
        .find(|participant| participant.is_local)?
        .clone();
    let local_source = participants
        .iter()
        .find(|participant| integer(participant.get("participantId")) == local_participant_id)?;
    let local_stats = local_source.get("stats").unwrap_or(&Value::Null);
    let game_id = integer(game.get("gameId"));
    let created_millis = integer(game.get("gameCreation"));
    let created_at = chrono::DateTime::from_timestamp_millis(created_millis)
        .unwrap_or_else(Utc::now)
        .to_rfc3339_opts(SecondsFormat::Millis, true);
    Some(CompletedAramMatch {
        match_key: format!("{}_{game_id}", platform.to_ascii_uppercase()),
        game_created_at: created_at,
        patch_version: patch_version(game),
        game_duration_seconds: duration,
        queue_id: integer(game.get("queueId")),
        game_mode: game
            .get("gameMode")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_ascii_uppercase(),
        champion_id: local.champion_id,
        win: boolean(local_stats.get("win")),
        kills: local.kills,
        deaths: local.deaths,
        assists: local.assists,
        damage_to_champions: local.damage_to_champions,
        damage_taken: integer(local_stats.get("totalDamageTaken")),
        gold_earned: local.gold_earned,
        minions_killed: local.minions_killed,
        item_ids: local.item_ids.clone(),
        impact_score: local.impact_score,
        impact_rank: local.impact_rank,
        context_complete: sanitized.len() == 10
            && team_counts.values().filter(|count| **count == 5).count() == 2,
        kill_participation: local.kill_participation,
        damage_share: local.damage_share,
        damage_per_minute: local.damage_per_minute,
        participants: sanitized,
    })
}

async fn aram_augment_catalog(
    client: &Client,
    credentials: &LcuCredentials,
) -> Result<HashMap<i64, AugmentMetadata>, String> {
    let url = format!(
        "{}://127.0.0.1:{}/lol-game-data/assets/v1/cherry-augments.json",
        credentials.protocol, credentials.port
    );
    let response = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| {
            "League client did not answer the local augment catalog request".to_string()
        })?;
    if !response.status().is_success() {
        return Err(format!(
            "League client augment catalog returned {}",
            response.status().as_u16()
        ));
    }
    let payload = response
        .json::<Value>()
        .await
        .map_err(|_| "League client returned an invalid augment catalog".to_string())?;
    Ok(parse_augment_catalog(&payload))
}

fn parse_augment_catalog(payload: &Value) -> HashMap<i64, AugmentMetadata> {
    payload
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let id = positive_integer(item.get("id"))?;
            let name = bounded_static_text(item.get("nameTRA"), 96)
                .unwrap_or_else(|| format!("Augment {id}"));
            let api_name = bounded_static_text(item.get("augmentNameId"), 128)
                .unwrap_or_else(|| format!("augment_{id}"));
            let rarity = match item.get("rarity").and_then(Value::as_str) {
                Some("kSilver") => "silver",
                Some("kGold") => "gold",
                Some("kPrismatic") => "prismatic",
                _ => "unknown",
            }
            .to_string();
            let icon_path = item
                .get("augmentSmallIconPath")
                .and_then(Value::as_str)
                .filter(|path| valid_augment_asset_path(path))
                .map(str::to_string);
            Some((
                id,
                AugmentMetadata {
                    name,
                    api_name,
                    rarity,
                    icon_path,
                },
            ))
        })
        .collect()
}

fn augment_reference(id: i64, catalog: &HashMap<i64, AugmentMetadata>) -> AramAugment {
    let metadata = catalog.get(&id);
    AramAugment {
        id,
        name: metadata
            .map(|item| item.name.clone())
            .unwrap_or_else(|| format!("Augment {id}")),
        api_name: metadata
            .map(|item| item.api_name.clone())
            .unwrap_or_else(|| format!("augment_{id}")),
        rarity: metadata
            .map(|item| item.rarity.clone())
            .unwrap_or_else(|| "unknown".to_string()),
        icon_data_url: None,
        affinity: None,
    }
}

async fn attach_local_augment_icons(
    client: &Client,
    credentials: &LcuCredentials,
    catalog: &HashMap<i64, AugmentMetadata>,
    matches: &mut [CompletedAramMatch],
) {
    let mut ids = matches
        .iter()
        .flat_map(|game| game.participants.iter())
        .filter(|participant| participant.is_local)
        .flat_map(|participant| participant.augments.iter().map(|augment| augment.id))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();
    ids.sort_unstable();
    ids.truncate(96);

    let mut icons = HashMap::<i64, String>::new();
    for id in ids {
        let Some(path) = catalog.get(&id).and_then(|item| item.icon_path.as_deref()) else {
            continue;
        };
        if let Some(icon) = augment_icon_data_url(client, credentials, path).await {
            icons.insert(id, icon);
        }
    }
    for augment in matches
        .iter_mut()
        .flat_map(|game| game.participants.iter_mut())
        .flat_map(|participant| participant.augments.iter_mut())
    {
        if let Some(icon) = icons.get(&augment.id) {
            augment.icon_data_url = Some(icon.clone());
        }
    }
}

async fn augment_icon_data_url(
    client: &Client,
    credentials: &LcuCredentials,
    path: &str,
) -> Option<String> {
    if !valid_augment_asset_path(path) {
        return None;
    }
    let url = format!(
        "{}://127.0.0.1:{}{}",
        credentials.protocol, credentials.port, path
    );
    let response = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    (!bytes.is_empty() && bytes.len() <= 512 * 1024)
        .then(|| format!("data:image/png;base64,{}", BASE64.encode(bytes)))
}

fn valid_augment_asset_path(path: &str) -> bool {
    path.starts_with("/lol-game-data/assets/ASSETS/")
        && path.len() <= 512
        && !path.contains("..")
        && path
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "/_-.".contains(character))
}

fn bounded_static_text(value: Option<&Value>, maximum: usize) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(|text| text.chars().take(maximum).collect())
}

fn patch_version(game: &Value) -> String {
    let version = game
        .get("gameVersion")
        .and_then(Value::as_str)
        .unwrap_or("unknown");
    let compact = version.split('.').take(2).collect::<Vec<_>>().join(".");
    if compact.is_empty() {
        "unknown".to_string()
    } else {
        compact
    }
}

async fn local_friend_profiles(
    client: &Client,
    credentials: &LcuCredentials,
) -> HashMap<String, FriendProfile> {
    let url = format!(
        "{}://127.0.0.1:{}/lol-chat/v1/friends",
        credentials.protocol, credentials.port
    );
    let Ok(response) = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
    else {
        return HashMap::new();
    };
    if !response.status().is_success() {
        return HashMap::new();
    }
    response
        .json::<Value>()
        .await
        .ok()
        .and_then(|payload| {
            payload.as_array().map(|friends| {
                friends
                    .iter()
                    .filter_map(|friend| {
                        let puuid = friend
                            .get("puuid")
                            .and_then(Value::as_str)
                            .filter(|value| !value.is_empty())?;
                        let profile_icon_id = positive_integer(friend.get("icon"))
                            .or_else(|| positive_integer(friend.get("profileIconId")))
                            .or_else(|| {
                                friend
                                    .pointer("/lol/profileIcon")
                                    .and_then(value_as_positive_integer)
                            })
                            .or_else(|| {
                                friend
                                    .pointer("/lol/profileIconId")
                                    .and_then(value_as_positive_integer)
                            });
                        Some((puuid.to_string(), FriendProfile { profile_icon_id }))
                    })
                    .collect()
            })
        })
        .unwrap_or_default()
}

async fn attach_frequent_friend_icons(
    client: &Client,
    credentials: &LcuCredentials,
    matches: &mut [CompletedAramMatch],
) {
    let mut frequencies = HashMap::<String, (i64, i64)>::new();
    for game in matches.iter() {
        let Some(team_id) = game
            .participants
            .iter()
            .find(|participant| participant.is_local)
            .map(|participant| participant.team_id)
        else {
            continue;
        };
        for participant in game.participants.iter().filter(|participant| {
            participant.is_riot_friend && !participant.is_local && participant.team_id == team_id
        }) {
            let Some(icon_id) = participant.profile_icon_id else {
                continue;
            };
            let entry = frequencies
                .entry(participant.identity_key.clone())
                .or_insert((0, icon_id));
            entry.0 += 1;
            entry.1 = icon_id;
        }
    }
    let mut ranked = frequencies.into_iter().collect::<Vec<_>>();
    ranked.sort_by(|left, right| right.1 .0.cmp(&left.1 .0));
    ranked.truncate(5);

    let mut icons = HashMap::<String, String>::new();
    for (identity_key, (_, icon_id)) in ranked {
        if let Some(data_url) = profile_icon_data_url(client, credentials, icon_id).await {
            icons.insert(identity_key, data_url);
        }
    }
    for (identity_key, data_url) in icons {
        if let Some(participant) = matches
            .iter_mut()
            .flat_map(|game| game.participants.iter_mut())
            .find(|participant| participant.identity_key == identity_key)
        {
            participant.profile_icon_data_url = Some(data_url);
        }
    }
}

async fn profile_icon_data_url(
    client: &Client,
    credentials: &LcuCredentials,
    profile_icon_id: i64,
) -> Option<String> {
    if profile_icon_id <= 0 {
        return None;
    }
    let icon_url = format!(
        "{}://127.0.0.1:{}/lol-game-data/assets/v1/profile-icons/{profile_icon_id}.jpg",
        credentials.protocol, credentials.port
    );
    let response = client
        .get(icon_url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    (!bytes.is_empty() && bytes.len() <= 512 * 1024)
        .then(|| format!("data:image/jpeg;base64,{}", BASE64.encode(bytes)))
}

fn participant_display_name(player: &Value) -> Option<String> {
    let game_name = player
        .get("gameName")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty());
    let tag_line = player
        .get("tagLine")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty());
    let display = match (game_name, tag_line) {
        (Some(name), Some(tag)) => format!("{name}#{tag}"),
        (Some(name), None) => name.to_string(),
        _ => player
            .get("summonerName")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
    };
    (!display.trim().is_empty()).then(|| display.chars().take(48).collect())
}

fn pseudonymous_identity(identity_salt: &str, puuid: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(identity_salt.as_bytes());
    hasher.update(b":");
    hasher.update(puuid.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn is_aram(game: &Value) -> bool {
    let game_mode = game
        .get("gameMode")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_ascii_uppercase();
    integer(game.get("mapId")) == 12 || game_mode.contains("ARAM")
}

fn performance_score(
    kills: i64,
    deaths: i64,
    assists: i64,
    damage: i64,
    combat: &AramCombatStats,
    team_kills: i64,
    team_damage: i64,
    team_defense: i64,
    team_healing: i64,
    team_cc: i64,
    duration_seconds: i64,
    team_context_complete: bool,
    win: bool,
    archetype: &str,
) -> ImpactEvaluation {
    let minutes = (duration_seconds as f64 / 60.0).max(1.0);
    let kda = (kills + assists) as f64 / deaths.max(1) as f64;
    let damage_per_minute = damage as f64 / minutes;
    let death_rate = deaths as f64 / minutes;
    let survival = (1.0 - death_rate / 0.65).clamp(0.0, 1.0);
    let defense = combat.damage_taken + combat.damage_self_mitigated;
    let (kill_participation, damage_share, defense_share, healing_share, cc_share) =
        if team_context_complete {
            let kill_participation =
                ((kills + assists) as f64 / team_kills.max(1) as f64).clamp(0.0, 1.0);
            let damage_share = (damage as f64 / team_damage.max(1) as f64).clamp(0.0, 1.0);
            let defense_share = (defense as f64 / team_defense.max(1) as f64).clamp(0.0, 1.0);
            let healing_share =
                (combat.total_heal as f64 / team_healing.max(1) as f64).clamp(0.0, 1.0);
            let cc_share =
                (combat.time_ccing_others as f64 / team_cc.max(1) as f64).clamp(0.0, 1.0);
            (
                kill_participation,
                damage_share,
                defense_share,
                healing_share,
                cc_share,
            )
        } else {
            (
                -1.0,
                -1.0,
                (defense as f64 / (35_000.0_f64.max(1.0))).clamp(0.0, 1.0) * 0.30,
                (combat.total_heal as f64 / 15_000.0).clamp(0.0, 1.0) * 0.30,
                (combat.time_ccing_others as f64 / 45.0).clamp(0.0, 1.0) * 0.30,
            )
        };

    let effective_kp = if kill_participation >= 0.0 {
        kill_participation
    } else {
        ((kills + assists) as f64 / 35.0).clamp(0.0, 1.0)
    };
    let effective_damage_share = if damage_share >= 0.0 {
        damage_share
    } else {
        (damage_per_minute / 4_000.0).clamp(0.0, 0.30)
    };
    let offense = (0.40 * (effective_damage_share / 0.30).clamp(0.0, 1.0)
        + 0.35 * (damage_per_minute / 1_600.0).clamp(0.0, 1.0)
        + 0.25 * (kda / 5.0).clamp(0.0, 1.0))
    .clamp(0.0, 1.0);
    let durability =
        (0.60 * (defense_share / 0.30).clamp(0.0, 1.0) + 0.40 * survival).clamp(0.0, 1.0);
    let utility = (0.45 * effective_kp
        + 0.30 * (cc_share / 0.30).clamp(0.0, 1.0)
        + 0.25 * (healing_share / 0.30).clamp(0.0, 1.0))
    .clamp(0.0, 1.0);
    let (offense_weight, durability_weight, utility_weight) = match archetype {
        "Tank" => (0.20, 0.55, 0.25),
        "Support" => (0.15, 0.20, 0.65),
        "Carry physique" | "Mage" => (0.65, 0.15, 0.20),
        "Bruiser" => (0.45, 0.40, 0.15),
        _ => (0.45, 0.25, 0.30),
    };
    let core = offense * offense_weight + durability * durability_weight + utility * utility_weight;
    let outcome = f64::from(win);
    let score = 100.0 * (0.92 * core + 0.08 * outcome);
    ImpactEvaluation {
        score: (score.round() as i64).clamp(0, 100),
        kill_participation,
        damage_share,
        damage_per_minute,
        breakdown: ImpactBreakdown {
            offense: (offense * 100.0).round() as i64,
            durability: (durability * 100.0).round() as i64,
            utility: (utility * 100.0).round() as i64,
            outcome: if win { 100 } else { 0 },
        },
    }
}

fn combat_stats(stats: &Value) -> AramCombatStats {
    AramCombatStats {
        total_damage_dealt: integer(stats.get("totalDamageDealt")),
        physical_damage_to_champions: integer(stats.get("physicalDamageDealtToChampions")),
        magic_damage_to_champions: integer(stats.get("magicDamageDealtToChampions")),
        true_damage_to_champions: integer(stats.get("trueDamageDealtToChampions")),
        damage_taken: integer(stats.get("totalDamageTaken")),
        physical_damage_taken: integer(stats.get("physicalDamageTaken")),
        magic_damage_taken: integer(stats.get("magicalDamageTaken")),
        true_damage_taken: integer(stats.get("trueDamageTaken")),
        damage_self_mitigated: integer(stats.get("damageSelfMitigated")),
        total_heal: integer(stats.get("totalHeal")),
        total_units_healed: integer(stats.get("totalUnitsHealed")),
        time_ccing_others: integer(stats.get("timeCCingOthers")),
        total_time_crowd_control_dealt: integer(stats.get("totalTimeCrowdControlDealt")),
        damage_to_objectives: integer(stats.get("damageDealtToObjectives")),
        damage_to_turrets: integer(stats.get("damageDealtToTurrets")),
        turret_kills: integer(stats.get("turretKills")),
        inhibitor_kills: integer(stats.get("inhibitorKills")),
        gold_spent: integer(stats.get("goldSpent")),
        neutral_minions_killed: integer(stats.get("neutralMinionsKilled")),
        largest_critical_strike: integer(stats.get("largestCriticalStrike")),
        largest_killing_spree: integer(stats.get("largestKillingSpree")),
        largest_multi_kill: integer(stats.get("largestMultiKill")),
        killing_sprees: integer(stats.get("killingSprees")),
        double_kills: integer(stats.get("doubleKills")),
        triple_kills: integer(stats.get("tripleKills")),
        quadra_kills: integer(stats.get("quadraKills")),
        penta_kills: integer(stats.get("pentaKills")),
        longest_time_spent_living: integer(stats.get("longestTimeSpentLiving")),
        vision_score: number(stats.get("visionScore")),
        wards_placed: integer(stats.get("wardsPlaced")),
        wards_killed: integer(stats.get("wardsKilled")),
    }
}

fn classify_archetype(
    item_ids: &[i64],
    combat: &AramCombatStats,
    kills: i64,
    assists: i64,
) -> String {
    let signals = item_ids
        .iter()
        .filter_map(|id| item_catalog().get(id))
        .fold(ItemSignals::default(), |mut total, item| {
            total.tank += item.tank;
            total.marksman += item.marksman;
            total.mage += item.mage;
            total.support += item.support;
            total.fighter += item.fighter;
            total
        });
    let champion_damage = (combat.physical_damage_to_champions
        + combat.magic_damage_to_champions
        + combat.true_damage_to_champions)
        .max(1) as f64;
    let physical_ratio = combat.physical_damage_to_champions as f64 / champion_damage;
    let magic_ratio = combat.magic_damage_to_champions as f64 / champion_damage;
    let defense = combat.damage_taken + combat.damage_self_mitigated;

    if signals.tank >= 3 && defense >= champion_damage as i64 {
        "Tank".to_string()
    } else if signals.support >= 2
        && assists >= kills.saturating_mul(2)
        && (combat.total_heal > 0 || combat.time_ccing_others > 0)
    {
        "Support".to_string()
    } else if signals.marksman >= 2 && physical_ratio >= 0.55 {
        "Carry physique".to_string()
    } else if signals.mage >= 2 && magic_ratio >= 0.55 {
        "Mage".to_string()
    } else if signals.fighter >= 2 || (signals.tank >= 2 && (signals.mage + signals.marksman) > 0) {
        "Bruiser".to_string()
    } else {
        "Hybride".to_string()
    }
}

fn item_catalog() -> &'static HashMap<i64, ItemSignals> {
    static CATALOG: OnceLock<HashMap<i64, ItemSignals>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        let payload: Value = serde_json::from_str(include_str!(
            "../../../web/public/assets/ddragon/16.13.1/data/en_US/item.json"
        ))
        .unwrap_or(Value::Null);
        payload
            .get("data")
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(|(id, item)| {
                let id = id.parse::<i64>().ok()?;
                let tags = item
                    .get("tags")
                    .and_then(Value::as_array)
                    .map(Vec::as_slice)
                    .unwrap_or_default();
                let has_tag =
                    |expected: &str| tags.iter().any(|tag| tag.as_str() == Some(expected));
                let heal_power = item
                    .pointer("/stats/PercentHealAndShieldPowerMod")
                    .and_then(Value::as_f64)
                    .unwrap_or_default()
                    > 0.0;
                Some((
                    id,
                    ItemSignals {
                        tank: i64::from(
                            has_tag("Armor") || has_tag("SpellBlock") || has_tag("Health"),
                        ),
                        marksman: i64::from(
                            has_tag("AttackSpeed") || has_tag("CriticalStrike") || has_tag("OnHit"),
                        ),
                        mage: i64::from(has_tag("SpellDamage") || has_tag("MagicPenetration")),
                        support: i64::from(
                            heal_power
                                || has_tag("Aura")
                                || (has_tag("ManaRegen") && has_tag("Health")),
                        ),
                        fighter: i64::from(has_tag("Damage") && has_tag("Health")),
                    },
                ))
            })
            .collect()
    })
}

fn normalized_duration(value: i64) -> i64 {
    if value > 86_400 {
        value / 1_000
    } else {
        value.max(0)
    }
}

fn integer(value: Option<&Value>) -> i64 {
    value.and_then(Value::as_i64).unwrap_or(0).max(0)
}

fn number(value: Option<&Value>) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(0.0).max(0.0)
}

fn positive_integer(value: Option<&Value>) -> Option<i64> {
    value.and_then(value_as_positive_integer)
}

fn value_as_positive_integer(value: &Value) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
        .filter(|value| *value > 0)
}

fn boolean(value: Option<&Value>) -> bool {
    value
        .and_then(|item| {
            item.as_bool()
                .or_else(|| item.as_str().map(|text| text.eq_ignore_ascii_case("win")))
        })
        .unwrap_or(false)
}

fn sanitize_current_account(payload: &Value) -> Result<ConnectedAccount, String> {
    let game_name = payload
        .get("gameName")
        .or_else(|| payload.get("displayName"))
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "League account is missing its game name".to_string())?;
    let tag_line = payload
        .get("tagLine")
        .and_then(Value::as_str)
        .unwrap_or_default();
    Ok(ConnectedAccount {
        game_name: game_name.chars().take(32).collect(),
        tag_line: tag_line.chars().take(8).collect(),
        profile_icon_id: payload
            .get("profileIconId")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0),
        profile_icon_data_url: None,
        summoner_level: payload
            .get("summonerLevel")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0),
    })
}

pub async fn champ_select_snapshot(
    client: &Client,
    credentials: &LcuCredentials,
) -> Result<Option<ChampSelectSnapshot>, String> {
    let url = format!(
        "{}://127.0.0.1:{}/lol-champ-select/v1/session",
        credentials.protocol, credentials.port
    );
    let response = client
        .get(url)
        .basic_auth("riot", Some(&credentials.password))
        .send()
        .await
        .map_err(|_| "League client did not answer the local draft request".to_string())?;
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!(
            "League client draft returned {}",
            response.status().as_u16()
        ));
    }
    let payload = response
        .json::<Value>()
        .await
        .map_err(|_| "League client returned an invalid draft session".to_string())?;
    sanitize_champ_select(&payload).map(Some)
}

fn sanitize_champ_select(payload: &Value) -> Result<ChampSelectSnapshot, String> {
    let groups = payload
        .get("actions")
        .and_then(Value::as_array)
        .ok_or_else(|| "League draft session is missing actions".to_string())?;
    let mut actions = Vec::new();
    for action in groups.iter().flat_map(|group| {
        group
            .as_array()
            .map(|items| items.as_slice())
            .unwrap_or_default()
    }) {
        let action_type = action
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if action_type != "pick" && action_type != "ban" {
            continue;
        }
        let champion_id = action
            .get("championId")
            .and_then(Value::as_i64)
            .filter(|value| *value > 0);
        let completed = action
            .get("completed")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let in_progress = action
            .get("isInProgress")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        actions.push(ChampSelectAction {
            sequence: actions.len() as i64 + 1,
            action_type: action_type.to_string(),
            side: if action
                .get("isAllyAction")
                .and_then(Value::as_bool)
                .unwrap_or(false)
            {
                "ally"
            } else {
                "opponent"
            },
            state: if completed {
                "completed"
            } else if in_progress {
                "in_progress"
            } else {
                "pending"
            },
            champion_id,
        });
    }
    let timer = payload.get("timer").and_then(Value::as_object);
    Ok(ChampSelectSnapshot {
        observed_at: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
        phase: timer
            .and_then(|value| value.get("phase"))
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string(),
        time_left_ms: timer
            .and_then(|value| value.get("adjustedTimeLeftInPhase"))
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0),
        actions,
    })
}

fn candidate_lockfiles() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(configured) = env::var("LEAGUE_INSTALL_DIR") {
        roots.push(PathBuf::from(configured));
    }
    roots.push(PathBuf::from(r"C:\Riot Games\League of Legends"));
    if let Ok(program_files) = env::var("ProgramFiles") {
        roots.push(
            PathBuf::from(program_files)
                .join("Riot Games")
                .join("League of Legends"),
        );
    }
    roots
        .into_iter()
        .map(|root| root.join("lockfile"))
        .collect()
}

fn read_lockfile(path: &Path) -> Result<LcuCredentials, String> {
    let content = fs::read_to_string(path)
        .map_err(|_| "League client lockfile cannot be read".to_string())?;
    parse_lockfile(content.trim())
}

pub fn parse_lockfile(content: &str) -> Result<LcuCredentials, String> {
    let fields: Vec<&str> = content.split(':').collect();
    if fields.len() != 5 || fields[0] != "LeagueClient" {
        return Err("League client lockfile has an invalid structure".to_string());
    }
    let port = fields[2]
        .parse::<u16>()
        .map_err(|_| "League client lockfile port is invalid".to_string())?;
    if port == 0 || fields[3].is_empty() || fields[3].len() > 512 {
        return Err("League client lockfile credentials are invalid".to_string());
    }
    let protocol = fields[4].to_ascii_lowercase();
    if protocol != "https" {
        return Err("Only local HTTPS League client connections are allowed".to_string());
    }
    Ok(LcuCredentials {
        port,
        password: fields[3].to_string(),
        protocol,
    })
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::{
        parse_augment_catalog, parse_lockfile, performance_score, sanitize_aram_match_history,
        sanitize_champ_select, sanitize_current_account,
    };

    #[test]
    fn parses_https_lockfile_without_exposing_process_fields() {
        let parsed = parse_lockfile("LeagueClient:1234:51234:secret:https").unwrap();
        assert_eq!(parsed.port, 51234);
        assert_eq!(parsed.password, "secret");
    }

    #[test]
    fn rejects_non_https_and_malformed_lockfiles() {
        assert!(parse_lockfile("LeagueClient:1:5000:secret:http").is_err());
        assert!(parse_lockfile("not-a-lockfile").is_err());
    }

    #[test]
    fn strips_player_identity_from_local_draft_actions() {
        let snapshot = sanitize_champ_select(&json!({
            "actions": [[
                {
                    "type": "ban", "championId": 266, "completed": true,
                    "isInProgress": false, "isAllyAction": true, "actorCellId": 3
                },
                {
                    "type": "pick", "championId": 103, "completed": false,
                    "isInProgress": true, "isAllyAction": false, "actorCellId": 7
                }
            ]],
            "myTeam": [{"summonerId": 123456, "assignedPosition": "mid"}],
            "timer": {"phase": "BAN_PICK", "adjustedTimeLeftInPhase": 12000}
        }))
        .unwrap();

        assert_eq!(snapshot.actions.len(), 2);
        assert_eq!(snapshot.actions[0].side, "ally");
        assert_eq!(snapshot.actions[1].state, "in_progress");
        assert_eq!(snapshot.time_left_ms, 12000);
    }

    #[test]
    fn exposes_only_the_local_display_profile() {
        let profile = sanitize_current_account(&json!({
            "gameName": "Player",
            "tagLine": "EUW",
            "profileIconId": 29,
            "summonerLevel": 123,
            "puuid": "private-puuid",
            "accountId": 999,
            "summonerId": 888
        }))
        .unwrap();
        let serialized = serde_json::to_string(&profile).unwrap();
        assert!(serialized.contains("Player"));
        assert!(!serialized.contains("private-puuid"));
        assert!(!serialized.contains("accountId"));
        assert!(!serialized.contains("summonerId"));
    }

    #[test]
    fn sanitizes_local_aram_history_and_scores_the_match() {
        let payload = json!({
            "platformId": "EUW1",
            "games": { "games": [{
                "gameId": 42,
                "gameCreation": 1783987200000_i64,
                "gameVersion": "16.13.123.456",
                "gameDuration": 1200,
                "gameMode": "ARAM",
                "mapId": 12,
                "queueId": 450,
                "participantIdentities": [
                    {"participantId": 1, "player": {"puuid": "private-local-puuid", "gameName": "Hidden"}},
                    {"participantId": 2, "player": {"puuid": "private-other-puuid"}}
                ],
                "participants": [
                    {"participantId": 1, "teamId": 100, "championId": 103, "stats": {
                        "win": true, "kills": 10, "deaths": 5, "assists": 20,
                        "totalDamageDealtToChampions": 30000, "totalDamageTaken": 15000,
                        "magicDamageDealtToChampions": 29000, "damageSelfMitigated": 12000,
                        "timeCCingOthers": 18,
                        "goldEarned": 14000, "totalMinionsKilled": 44, "item0": 3089, "item1": 3020,
                        "playerAugment1": 2010, "playerAugment2": 1022
                    }},
                    {"participantId": 2, "teamId": 100, "championId": 99, "stats": {
                        "kills": 5, "totalDamageDealtToChampions": 20000
                    }},
                    {"participantId": 3, "teamId": 100, "championId": 22, "stats": {
                        "kills": 4, "totalDamageDealtToChampions": 10000
                    }},
                    {"participantId": 4, "teamId": 100, "championId": 81, "stats": {
                        "kills": 3, "totalDamageDealtToChampions": 8000
                    }},
                    {"participantId": 5, "teamId": 100, "championId": 89, "stats": {
                        "kills": 2, "totalDamageDealtToChampions": 7000
                    }}
                ]
            }]}
        });
        let matches = sanitize_aram_match_history(
            &payload,
            "private-local-puuid",
            "test-installation-salt",
            &HashSet::new(),
        )
        .unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].match_key, "EUW1_42");
        assert_eq!(matches[0].champion_id, 103);
        assert_eq!(matches[0].item_ids, vec![3089, 3020]);
        assert_eq!(matches[0].patch_version, "16.13");
        assert_eq!(matches[0].participants[0].augments.len(), 2);
        assert_eq!(matches[0].participants[0].augments[0].id, 2010);
        assert!(matches[0].impact_score >= 65);
        assert_eq!(matches[0].participants[0].build_archetype, "Mage");
        assert_eq!(
            matches[0].participants[0].combat_stats.time_ccing_others,
            18
        );
        let serialized = serde_json::to_string(&matches).unwrap();
        assert!(!serialized.contains("private-local-puuid"));
        assert!(!serialized.contains("private-other-puuid"));
        assert!(serialized.contains("Hidden"));
        assert!(!serialized.contains("identityKey"));
    }

    #[test]
    fn reweights_score_when_team_context_is_missing() {
        let combat = super::AramCombatStats {
            damage_taken: 24_000,
            damage_self_mitigated: 12_000,
            time_ccing_others: 18,
            ..super::AramCombatStats::default()
        };
        let performance = performance_score(
            1, 15, 28, 16_000, &combat, 1, 16_000, 36_000, 0, 18, 989, false, false, "Tank",
        );
        assert!(performance.score < 80);
        assert_eq!(performance.kill_participation, -1.0);
        assert_eq!(performance.damage_share, -1.0);
    }

    #[test]
    fn outcome_is_a_bounded_part_of_the_impact_score() {
        let combat = super::AramCombatStats {
            damage_taken: 18_000,
            total_heal: 4_000,
            time_ccing_others: 10,
            ..super::AramCombatStats::default()
        };
        let loss = performance_score(
            8, 6, 20, 30_000, &combat, 45, 120_000, 100_000, 12_000, 40, 1_100, true, false, "Mage",
        );
        let win = performance_score(
            8, 6, 20, 30_000, &combat, 45, 120_000, 100_000, 12_000, 40, 1_100, true, true, "Mage",
        );
        assert_eq!(win.score - loss.score, 8);
        assert_eq!(win.breakdown.outcome, 100);
        assert_eq!(loss.breakdown.outcome, 0);
    }

    #[test]
    fn parses_the_fixed_local_riot_augment_catalog_contract() {
        let catalog = parse_augment_catalog(&json!([{
            "augmentNameId": "ARAM_DoubleTap",
            "augmentSmallIconPath": "/lol-game-data/assets/ASSETS/UX/Kiwi/Augments/Icons/DoubleTap_small.png",
            "id": 2010,
            "nameTRA": "Malefices de zone",
            "rarity": "kGold"
        }]));
        let augment = catalog.get(&2010).unwrap();
        assert_eq!(augment.name, "Malefices de zone");
        assert_eq!(augment.rarity, "gold");
        assert!(augment
            .icon_path
            .as_deref()
            .unwrap()
            .starts_with("/lol-game-data/assets/ASSETS/"));
    }
}
