use chrono::{Duration, SecondsFormat, Utc};
use reqwest::Client;
use serde_json::Value;

use crate::models::{AramItem, LiveAbility, LiveAramParticipant, LiveAramSnapshot};

const LIVE_DATA_URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";

pub async fn read_live_aram(client: &Client) -> Result<Option<LiveAramSnapshot>, String> {
    let response = match client.get(LIVE_DATA_URL).send().await {
        Ok(response) => response,
        Err(_) => return Ok(None),
    };
    if !response.status().is_success() {
        return Ok(None);
    }
    let payload = response
        .json::<Value>()
        .await
        .map_err(|_| "Live Client Data returned invalid JSON".to_string())?;
    sanitize_live_aram(&payload)
}

pub fn sanitize_live_aram(payload: &Value) -> Result<Option<LiveAramSnapshot>, String> {
    let game = payload
        .get("gameData")
        .and_then(Value::as_object)
        .ok_or_else(|| "Live Client Data is missing gameData".to_string())?;
    let mode = game
        .get("gameMode")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let map = game
        .get("mapName")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if !is_howling_abyss(mode, map) {
        return Ok(None);
    }
    let active = payload
        .get("activePlayer")
        .and_then(Value::as_object)
        .ok_or_else(|| "Live Client Data is missing activePlayer".to_string())?;
    let active_identity = active
        .get("riotId")
        .or_else(|| active.get("summonerName"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let players = payload
        .get("allPlayers")
        .and_then(Value::as_array)
        .ok_or_else(|| "Live Client Data is missing allPlayers".to_string())?;
    let active_player = players
        .iter()
        .find(|player| {
            player
                .get("riotId")
                .or_else(|| player.get("summonerName"))
                .and_then(Value::as_str)
                == Some(active_identity)
        })
        .or_else(|| {
            players
                .iter()
                .find(|player| player.get("isActivePlayer").and_then(Value::as_bool) == Some(true))
        })
        .ok_or_else(|| "The active player could not be resolved in Live Client Data".to_string())?;
    let champion_name = required_string(active_player, "championName")?;
    let active_team = active_player
        .get("team")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let allies = champion_names(players, Some(active_team), &champion_name);
    let enemies = champion_names(players, None, &champion_name)
        .into_iter()
        .filter(|name| {
            players
                .iter()
                .find(|player| player.get("championName").and_then(Value::as_str) == Some(name))
                .and_then(|player| player.get("team"))
                .and_then(Value::as_str)
                != Some(active_team)
        })
        .collect();
    let stats = active.get("championStats").and_then(Value::as_object);
    let current_health = stats
        .and_then(|value| value.get("currentHealth"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let max_health = stats
        .and_then(|value| value.get("maxHealth"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let scores = active_player.get("scores").and_then(Value::as_object);
    let game_time = game
        .get("gameTime")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .max(0.0);
    let observed = Utc::now();
    let start = observed - Duration::seconds(game_time.round() as i64);
    let session_key = format!(
        "{}-{}",
        start.timestamp() / 60,
        champion_name.to_ascii_lowercase()
    );
    let items = active_player
        .get("items")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_item).collect())
        .unwrap_or_default();
    let abilities = active
        .get("abilities")
        .and_then(Value::as_object)
        .map(parse_abilities)
        .unwrap_or_default();
    let participants = players
        .iter()
        .filter_map(|player| {
            let champion_name = player.get("championName")?.as_str()?.to_string();
            let identity = player
                .get("riotId")
                .or_else(|| player.get("summonerName"))
                .and_then(Value::as_str)
                .unwrap_or_default();
            let is_local = identity == active_identity
                || player.get("isActivePlayer").and_then(Value::as_bool) == Some(true);
            let scores = player.get("scores").and_then(Value::as_object);
            let item_ids = player
                .get("items")
                .and_then(Value::as_array)
                .map(|values| {
                    values
                        .iter()
                        .filter_map(parse_item)
                        .map(|item| item.id)
                        .collect()
                })
                .unwrap_or_default();
            Some(LiveAramParticipant {
                champion_name,
                is_local,
                is_ally: player.get("team").and_then(Value::as_str) == Some(active_team),
                level: if is_local {
                    active.get("level").and_then(Value::as_i64).unwrap_or(0)
                } else {
                    player.get("level").and_then(Value::as_i64).unwrap_or(0)
                },
                kills: score(scores, "kills"),
                deaths: score(scores, "deaths"),
                assists: score(scores, "assists"),
                item_ids,
            })
        })
        .collect();
    Ok(Some(LiveAramSnapshot {
        session_key,
        observed_at: observed.to_rfc3339_opts(SecondsFormat::Millis, true),
        game_time_seconds: game_time,
        champion_name,
        level: active.get("level").and_then(Value::as_i64).unwrap_or(0),
        current_gold: active
            .get("currentGold")
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        health_percent: if max_health > 0.0 {
            (current_health / max_health).clamp(0.0, 1.0)
        } else {
            0.0
        },
        kills: score(scores, "kills"),
        deaths: score(scores, "deaths"),
        assists: score(scores, "assists"),
        items,
        allies,
        enemies,
        abilities,
        participants,
    }))
}

fn parse_abilities(abilities: &serde_json::Map<String, Value>) -> Vec<LiveAbility> {
    ["Q", "W", "E", "R"]
        .into_iter()
        .filter_map(|slot| {
            let ability = abilities
                .get(slot)
                .or_else(|| abilities.get(&slot.to_ascii_lowercase()))?;
            Some(LiveAbility {
                slot: slot.to_string(),
                name: ability
                    .get("displayName")
                    .or_else(|| ability.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or(slot)
                    .to_string(),
                rank: ability
                    .get("abilityLevel")
                    .or_else(|| ability.get("level"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .clamp(0, if slot == "R" { 3 } else { 5 }),
            })
        })
        .collect()
}

fn is_howling_abyss(mode: &str, map: &str) -> bool {
    mode == "ARAM"
        || map.eq_ignore_ascii_case("Map12")
        || map.to_ascii_lowercase().contains("howling abyss")
}

fn champion_names(players: &[Value], team: Option<&str>, active: &str) -> Vec<String> {
    players
        .iter()
        .filter(|player| team.is_none() || player.get("team").and_then(Value::as_str) == team)
        .filter_map(|player| player.get("championName").and_then(Value::as_str))
        .filter(|name| *name != active)
        .map(str::to_string)
        .collect()
}
fn parse_item(value: &Value) -> Option<AramItem> {
    let id = value
        .get("itemID")
        .or_else(|| value.get("itemId"))
        .and_then(Value::as_i64)?;
    if id <= 0 {
        return None;
    }
    Some(AramItem {
        id,
        name: value
            .get("displayName")
            .and_then(Value::as_str)
            .unwrap_or("Unknown item")
            .to_string(),
        count: value
            .get("count")
            .and_then(Value::as_i64)
            .unwrap_or(1)
            .max(1),
    })
}
fn score(scores: Option<&serde_json::Map<String, Value>>, key: &str) -> i64 {
    scores
        .and_then(|value| value.get(key))
        .and_then(Value::as_i64)
        .unwrap_or(0)
}
fn required_string(value: &Value, key: &str) -> Result<String, String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .filter(|item| !item.is_empty())
        .map(str::to_string)
        .ok_or_else(|| format!("Live Client Data is missing {key}"))
}

#[cfg(test)]
mod tests {
    use super::sanitize_live_aram;
    use serde_json::json;

    #[test]
    fn sanitizes_aram_without_returning_player_identity() {
        let payload = json!({"gameData":{"gameMode":"ARAM","gameTime":700.0},"activePlayer":{"riotId":"Private#EUW","level":12,"currentGold":800.0,"championStats":{"currentHealth":500.0,"maxHealth":1000.0},"abilities":{"Q":{"displayName":"Orb of Deception","abilityLevel":5},"W":{"displayName":"Fox-Fire","abilityLevel":2},"E":{"displayName":"Charm","abilityLevel":3},"R":{"displayName":"Spirit Rush","abilityLevel":2}}},"allPlayers":[{"riotId":"Private#EUW","championName":"Ahri","team":"ORDER","scores":{"kills":5,"deaths":3,"assists":9},"items":[{"itemID":3089,"displayName":"Rabadon"}]},{"riotId":"Other#EUW","championName":"Lux","team":"CHAOS","scores":{},"items":[]}]});
        let snapshot = sanitize_live_aram(&payload).unwrap().unwrap();
        assert_eq!(snapshot.champion_name, "Ahri");
        assert_eq!(snapshot.enemies, vec!["Lux"]);
        assert_eq!(snapshot.participants.len(), 2);
        assert!(snapshot.participants[0].is_local);
        assert!(!snapshot.participants[1].is_ally);
        assert_eq!(snapshot.abilities.len(), 4);
        assert_eq!(snapshot.abilities[0].slot, "Q");
        assert_eq!(snapshot.abilities[0].rank, 5);
        assert_eq!(snapshot.health_percent, 0.5);
        assert!(!serde_json::to_string(&snapshot)
            .unwrap()
            .contains("Private"));
    }

    #[test]
    fn ignores_non_aram_games() {
        let payload = json!({"gameData":{"gameMode":"CLASSIC"},"activePlayer":{},"allPlayers":[]});
        assert!(sanitize_live_aram(&payload).unwrap().is_none());
    }

    #[test]
    fn accepts_howling_abyss_when_live_client_uses_an_event_mode_code() {
        let payload = json!({"gameData":{"gameMode":"KIWI","mapName":"Map12","gameTime":700.0},"activePlayer":{"riotId":"Private#EUW","level":12,"currentGold":800.0,"championStats":{"currentHealth":500.0,"maxHealth":1000.0}},"allPlayers":[{"riotId":"Private#EUW","championName":"Ahri","team":"ORDER","scores":{},"items":[]}]});
        assert!(sanitize_live_aram(&payload).unwrap().is_some());
    }
}
