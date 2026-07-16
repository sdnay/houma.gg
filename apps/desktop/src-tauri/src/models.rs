use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientProbe {
    pub state: &'static str,
    pub phase: Option<String>,
    pub checked_at: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedAccount {
    pub game_name: String,
    pub tag_line: String,
    pub profile_icon_id: i64,
    pub profile_icon_data_url: Option<String>,
    pub summoner_level: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectAction {
    pub sequence: i64,
    pub action_type: String,
    pub side: &'static str,
    pub state: &'static str,
    pub champion_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectSnapshot {
    pub observed_at: String,
    pub phase: String,
    pub time_left_ms: i64,
    pub actions: Vec<ChampSelectAction>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramItem {
    pub id: i64,
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveAramSnapshot {
    pub session_key: String,
    pub observed_at: String,
    pub game_time_seconds: f64,
    pub champion_name: String,
    pub level: i64,
    pub current_gold: f64,
    pub health_percent: f64,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub items: Vec<AramItem>,
    pub allies: Vec<String>,
    pub enemies: Vec<String>,
    #[serde(default)]
    pub abilities: Vec<LiveAbility>,
    #[serde(default)]
    pub participants: Vec<LiveAramParticipant>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveAbility {
    pub slot: String,
    pub name: String,
    pub rank: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveAramParticipant {
    pub champion_name: String,
    pub is_local: bool,
    pub is_ally: bool,
    pub level: i64,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub item_ids: Vec<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramHistoryEntry {
    #[serde(flatten)]
    pub snapshot: LiveAramSnapshot,
    pub first_observed_at: String,
    pub last_observed_at: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramAugment {
    pub id: i64,
    pub name: String,
    pub api_name: String,
    pub rarity: String,
    pub icon_data_url: Option<String>,
    #[serde(default)]
    pub affinity: Option<AugmentAffinity>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AugmentAffinity {
    pub tier: String,
    pub score: i64,
    pub confidence: String,
    pub basis: String,
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramMatchParticipant {
    #[serde(skip_serializing)]
    pub identity_key: String,
    #[serde(skip_serializing)]
    pub profile_icon_id: Option<i64>,
    pub display_name: Option<String>,
    pub profile_icon_data_url: Option<String>,
    pub is_local: bool,
    pub is_riot_friend: bool,
    pub team_id: i64,
    pub champion_id: i64,
    pub level: i64,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub damage_to_champions: i64,
    pub damage_per_minute: f64,
    pub damage_share: f64,
    pub kill_participation: f64,
    pub gold_earned: i64,
    pub minions_killed: i64,
    pub item_ids: Vec<i64>,
    pub spell_ids: Vec<i64>,
    pub perk_ids: Vec<i64>,
    pub augments: Vec<AramAugment>,
    pub build_archetype: String,
    pub impact_breakdown: ImpactBreakdown,
    pub combat_stats: AramCombatStats,
    pub impact_score: i64,
    pub impact_rank: i64,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImpactBreakdown {
    pub offense: i64,
    pub durability: i64,
    pub utility: i64,
    #[serde(default)]
    pub outcome: i64,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramCombatStats {
    pub total_damage_dealt: i64,
    pub physical_damage_to_champions: i64,
    pub magic_damage_to_champions: i64,
    pub true_damage_to_champions: i64,
    pub damage_taken: i64,
    pub physical_damage_taken: i64,
    pub magic_damage_taken: i64,
    pub true_damage_taken: i64,
    pub damage_self_mitigated: i64,
    pub total_heal: i64,
    pub total_units_healed: i64,
    pub time_ccing_others: i64,
    pub total_time_crowd_control_dealt: i64,
    pub damage_to_objectives: i64,
    pub damage_to_turrets: i64,
    pub turret_kills: i64,
    pub inhibitor_kills: i64,
    pub gold_spent: i64,
    pub neutral_minions_killed: i64,
    pub largest_critical_strike: i64,
    pub largest_killing_spree: i64,
    pub largest_multi_kill: i64,
    pub killing_sprees: i64,
    pub double_kills: i64,
    pub triple_kills: i64,
    pub quadra_kills: i64,
    pub penta_kills: i64,
    pub longest_time_spent_living: i64,
    pub vision_score: f64,
    pub wards_placed: i64,
    pub wards_killed: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletedAramMatch {
    pub match_key: String,
    pub game_created_at: String,
    pub patch_version: String,
    pub game_duration_seconds: i64,
    pub queue_id: i64,
    pub game_mode: String,
    pub champion_id: i64,
    pub win: bool,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub damage_to_champions: i64,
    pub damage_taken: i64,
    pub gold_earned: i64,
    pub minions_killed: i64,
    pub item_ids: Vec<i64>,
    pub impact_score: i64,
    pub impact_rank: i64,
    pub context_complete: bool,
    pub kill_participation: f64,
    pub damage_share: f64,
    pub damage_per_minute: f64,
    pub participants: Vec<AramMatchParticipant>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrequentTeammate {
    pub display_name: Option<String>,
    pub profile_icon_data_url: Option<String>,
    pub games_together: i64,
    pub wins_together: i64,
    pub win_rate: f64,
    pub last_played_at: String,
    pub most_played_champion_id: i64,
    pub is_riot_friend: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayPreview {
    pub champion_id: i64,
    pub item_ids: Vec<i64>,
    pub augments: Vec<AramAugment>,
    pub ally_champion_ids: Vec<i64>,
    pub enemy_champion_ids: Vec<i64>,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub impact_score: i64,
    pub impact_rank: i64,
    pub build_archetype: String,
    pub game_created_at: String,
    pub patch_version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AramProfile {
    pub sync_state: &'static str,
    pub sync_message: String,
    pub synced_at: Option<String>,
    pub source: &'static str,
    pub sample_games: i64,
    pub wins: i64,
    pub win_rate: f64,
    pub average_kda: f64,
    pub average_kills: f64,
    pub average_deaths: f64,
    pub average_assists: f64,
    pub average_damage_to_champions: f64,
    pub average_impact_score: f64,
    pub top_champion_id: Option<i64>,
    pub algorithm_version: &'static str,
    pub caveats: Vec<String>,
    pub frequent_teammates: Vec<FrequentTeammate>,
    pub recent_matches: Vec<CompletedAramMatch>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBuildRecommendation {
    pub state: &'static str,
    pub champion_name: String,
    pub item_ids: Vec<i64>,
    pub sample_games: i64,
    pub confidence: f64,
    pub algorithm_version: &'static str,
    pub inventory_semantics: &'static str,
    pub caveats: Vec<String>,
    pub global: Option<GlobalBuild>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CorpusBuildItem {
    pub item_id: i64,
    pub selection_rate: f64,
    pub sample_games: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalBuild {
    pub source: &'static str,
    pub patch: String,
    pub champion_win_rate: Option<f64>,
    pub sample_games: i64,
    pub confidence: f64,
    pub core_items: Vec<CorpusBuildItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrategyItem {
    pub id: i64,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrategyPath {
    pub style: String,
    pub title: String,
    pub score: i64,
    pub reason: String,
    pub item_candidates: Vec<StrategyItem>,
    pub synergies: Vec<String>,
    pub answers: Vec<String>,
    pub reconsider_when: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStrategyRecommendation {
    pub state: &'static str,
    pub champion_name: String,
    pub preferred_style: String,
    pub phase: String,
    pub confidence: f64,
    pub options: Vec<StrategyPath>,
    pub skill: Option<SkillRecommendation>,
    pub algorithm_version: &'static str,
    pub caveats: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillRecommendation {
    pub state: &'static str,
    pub slot: String,
    pub display_name: String,
    pub current_rank: i64,
    pub next_rank: i64,
    pub available_now: bool,
    pub alternative_slot: Option<String>,
    pub sequence: Vec<String>,
    pub reason: String,
    pub confidence: f64,
    pub algorithm_version: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPreferences {
    pub overlay_shortcut: String,
    pub overlay_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateStatus {
    pub state: &'static str,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub notes: Option<String>,
    pub message: String,
}
