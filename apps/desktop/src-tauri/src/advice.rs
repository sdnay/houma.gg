use std::{collections::HashMap, sync::OnceLock};

use serde::Deserialize;

use crate::models::{
    AramAugment, AugmentAffinity, LiveAramSnapshot, LiveStrategyRecommendation,
    SkillRecommendation, StrategyItem, StrategyPath,
};

const CHAMPION_DATA: &str =
    include_str!("../../../web/public/assets/ddragon/16.13.1/data/en_US/champion.json");
const ITEM_DATA: &str =
    include_str!("../../../web/public/assets/ddragon/16.13.1/data/en_US/item.json");
const AUGMENT_DATA: &str = include_str!("../resources/communitydragon-arena-en_us-2026-07-14.json");
const CHAMPION_SPELL_DATA: &str =
    include_str!("../resources/ddragon-champion-spells-en_us-16.13.1.json");

#[derive(Debug, Deserialize)]
struct ChampionRoot {
    data: HashMap<String, ChampionData>,
}

#[derive(Debug, Deserialize)]
struct ChampionData {
    key: String,
    name: String,
    #[serde(default)]
    tags: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct ItemRoot {
    data: HashMap<String, ItemData>,
}

#[derive(Debug, Deserialize)]
struct ItemData {
    name: String,
    #[serde(default)]
    maps: HashMap<String, bool>,
}

#[derive(Debug, Deserialize)]
struct AugmentRoot {
    augments: Vec<AugmentMechanics>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AugmentMechanics {
    api_name: String,
    name: String,
    #[serde(default)]
    desc: String,
    #[serde(default)]
    tooltip: String,
}

#[derive(Debug, Deserialize)]
struct ChampionSpellRoot {
    champions: Vec<ChampionSpellData>,
}

#[derive(Debug, Deserialize)]
struct ChampionSpellData {
    name: String,
    spells: Vec<ChampionSpell>,
}

#[derive(Debug, Deserialize)]
struct ChampionSpell {
    slot: String,
    name: String,
    description: String,
}

#[derive(Clone, Copy)]
struct LiveContext {
    enemy_tanks: usize,
    enemy_healing: bool,
    enemy_magic_resist: bool,
    enemy_armor: bool,
    enemy_magic_threats: usize,
    enemy_physical_threats: usize,
    ally_carries: usize,
    ally_frontlines: usize,
    ally_supports: usize,
    team_kill_delta: i64,
    minute: i64,
    low_health: bool,
    available_gold: i64,
    owned_item_count: usize,
}

struct ScoredStyle {
    style: &'static str,
    score: i64,
    reasons: Vec<String>,
}

fn champions() -> &'static ChampionRoot {
    static VALUE: OnceLock<ChampionRoot> = OnceLock::new();
    VALUE.get_or_init(|| {
        serde_json::from_str(CHAMPION_DATA).expect("bundled champion data is valid")
    })
}

fn items() -> &'static ItemRoot {
    static VALUE: OnceLock<ItemRoot> = OnceLock::new();
    VALUE.get_or_init(|| serde_json::from_str(ITEM_DATA).expect("bundled item data is valid"))
}

fn augment_mechanics() -> &'static HashMap<String, AugmentMechanics> {
    static VALUE: OnceLock<HashMap<String, AugmentMechanics>> = OnceLock::new();
    VALUE.get_or_init(|| {
        let root: AugmentRoot =
            serde_json::from_str(AUGMENT_DATA).expect("bundled augment data is valid");
        root.augments
            .into_iter()
            .map(|entry| (normalize_api_name(&entry.api_name), entry))
            .collect()
    })
}

fn champion_spells() -> &'static ChampionSpellRoot {
    static VALUE: OnceLock<ChampionSpellRoot> = OnceLock::new();
    VALUE.get_or_init(|| {
        serde_json::from_str(CHAMPION_SPELL_DATA).expect("bundled champion spell data is valid")
    })
}

pub fn decorate_augments(champion_id: i64, archetype: &str, augments: &mut [AramAugment]) {
    for augment in augments {
        augment.affinity = augment_affinity(champion_id, archetype, augment);
    }
}

pub fn augment_affinity(
    champion_id: i64,
    archetype: &str,
    augment: &AramAugment,
) -> Option<AugmentAffinity> {
    let champion = champion_by_id(champion_id)?;
    let mechanics = augment_mechanics().get(&normalize_api_name(&augment.api_name));
    let mechanics_known = mechanics.is_some();
    let text = mechanics
        .map(|value| {
            format!(
                "{} {} {} {}",
                value.api_name, value.name, value.desc, value.tooltip
            )
        })
        .unwrap_or_else(|| format!("{} {}", augment.api_name, augment.name))
        .to_ascii_lowercase();
    let support = signal_count(
        &text,
        &[
            "<healing>",
            "<shield>",
            "shielding",
            "allies",
            " on an ally",
            "heal and shield power",
        ],
    );
    let mage = signal_count(
        &text,
        &[
            "ability power",
            "ability haste",
            "magic damage",
            "with an ability",
            "spellname",
            "mana",
        ],
    );
    let marksman = signal_count(
        &text,
        &[
            "<crit>",
            "basic attack",
            "attack speed",
            "on-hit",
            "attack range",
            "critical strike",
        ],
    );
    let tank = signal_count(
        &text,
        &[
            "max health",
            "armor",
            "magic resist",
            "damage reduction",
            "damage taken",
            "resistances",
        ],
    );
    let assassin = signal_count(
        &text,
        &["dash", "blink", "execute", "lethality", "below 30"],
    );
    let fighter = signal_count(
        &text,
        &[
            "omnivamp",
            "lifesteal",
            "attack damage",
            "physical damage",
            "missing health",
        ],
    );

    let has_tag = |tag: &str| champion.tags.iter().any(|value| value == tag);
    let mut score = 50_i64;
    let mut reasons = Vec::new();
    if has_tag("Support") && support > 0 {
        score += (support as i64 * 12).min(32);
        reasons.push("Renforce les soins, boucliers ou interactions avec les allies.".to_string());
    } else if !has_tag("Support") && support >= 2 {
        score -= 18;
        reasons.push("Une partie de la carte demande un kit de soutien absent.".to_string());
    }
    if has_tag("Mage") && mage > 0 {
        score += (mage as i64 * 7).min(21);
        reasons.push("Compatible avec les sorts et les statistiques de mage.".to_string());
    }
    if has_tag("Marksman") && marksman > 0 {
        score += (marksman as i64 * 8).min(24);
        reasons.push("Compatible avec les attaques, la vitesse ou les critiques.".to_string());
    } else if !has_tag("Marksman") && marksman >= 2 {
        score -= 10;
    }
    if has_tag("Tank") && tank > 0 {
        score += (tank as i64 * 8).min(24);
        reasons.push("Valorise la resistance et la presence en premiere ligne.".to_string());
    }
    if has_tag("Assassin") && assassin > 0 {
        score += (assassin as i64 * 8).min(20);
        reasons.push("Soutient la mobilite ou la finition du kit.".to_string());
    }
    if has_tag("Fighter") && fighter > 0 {
        score += (fighter as i64 * 7).min(18);
        reasons.push("Soutient les echanges prolonges du combattant.".to_string());
    }

    let archetype_lower = archetype.to_ascii_lowercase();
    if archetype_lower.contains("support") && support > 0 {
        score += 10;
        reasons.push("Le build observe confirme une intention support.".to_string());
    }
    if archetype_lower.contains("mage") && mage > 0 {
        score += 5;
    }
    if archetype_lower.contains("carry") && marksman > 0 {
        score += 5;
    }
    if archetype_lower.contains("tank") && tank > 0 {
        score += 5;
    }

    let total_signals = support + mage + marksman + tank + assassin + fighter;
    if total_signals == 0 {
        reasons.push(if mechanics_known {
            "Effet generaliste sans synergie de kit clairement mesurable.".to_string()
        } else {
            "Mecanique detaillee absente du snapshot; evaluation provisoire.".to_string()
        });
    }
    reasons.truncate(2);
    let score = score.clamp(20, 96);
    Some(AugmentAffinity {
        tier: affinity_tier(score).to_string(),
        score,
        confidence: if !mechanics_known {
            "faible"
        } else if total_signals >= 3 {
            "haute"
        } else if total_signals >= 1 {
            "moyenne"
        } else {
            "faible"
        }
        .to_string(),
        basis: "affinite-kit-v1".to_string(),
        reasons,
    })
}

pub fn recommend_live_strategy(
    snapshot: &LiveAramSnapshot,
    preferred_style: &str,
) -> LiveStrategyRecommendation {
    let preferred_style = valid_style(preferred_style);
    let champion = champion_by_name(&snapshot.champion_name);
    let tags = champion
        .map(|value| value.tags.as_slice())
        .unwrap_or_default();
    let context = live_context(snapshot);
    let mut styles = vec![
        score_style("support", tags, context, preferred_style),
        score_style("burst", tags, context, preferred_style),
        score_style("burn", tags, context, preferred_style),
        score_style("carry", tags, context, preferred_style),
        score_style("frontline", tags, context, preferred_style),
    ];
    styles.sort_by(|left, right| {
        right
            .score
            .cmp(&left.score)
            .then(left.style.cmp(right.style))
    });
    let owned = snapshot
        .items
        .iter()
        .map(|item| item.id)
        .collect::<Vec<_>>();
    let options = styles
        .into_iter()
        .take(3)
        .map(|style| build_path(style, context, &owned))
        .collect::<Vec<_>>();
    let skill_style = options
        .first()
        .map(|option| option.style.as_str())
        .unwrap_or(preferred_style);
    let skill = recommend_skill(snapshot, skill_style);
    let observed_players = snapshot.participants.len();
    LiveStrategyRecommendation {
        state: if champion.is_some() { "available" } else { "limited" },
        champion_name: snapshot.champion_name.clone(),
        preferred_style: preferred_style.to_string(),
        phase: game_phase(snapshot.game_time_seconds).to_string(),
        confidence: if observed_players >= 10 { 0.78 } else if observed_players >= 6 { 0.66 } else { 0.52 },
        options,
        skill,
        algorithm_version: "houma-live-context-v2",
        caveats: vec![
            "Choix contextuels fondes uniquement sur les informations visibles de la partie locale.".to_string(),
            "Les objets sont des candidats, pas un ordre d'achat ni une action automatisee.".to_string(),
            "Reevaluation a chaque minute et lors d'un changement d'or, de vie, de KDA, de niveau ou d'inventaire.".to_string(),
        ],
    }
}

pub fn recommend_skill(
    snapshot: &LiveAramSnapshot,
    preferred_style: &str,
) -> Option<SkillRecommendation> {
    let champion = champion_spells()
        .champions
        .iter()
        .find(|entry| entry.name.eq_ignore_ascii_case(&snapshot.champion_name))?;
    if snapshot.level <= 0 {
        return None;
    }

    let mut ranks = snapshot
        .abilities
        .iter()
        .map(|ability| (ability.slot.to_ascii_uppercase(), ability.rank.max(0)))
        .collect::<HashMap<_, _>>();
    for slot in ["Q", "W", "E", "R"] {
        ranks.entry(slot.to_string()).or_insert(0);
    }
    let spent_points = ranks.values().sum::<i64>();
    let has_live_ranks = !snapshot.abilities.is_empty();
    let available_now = has_live_ranks && spent_points < snapshot.level;
    let target_level = if available_now {
        snapshot.level
    } else {
        (snapshot.level + 1).min(18)
    };
    let candidates = skill_candidates(champion, &ranks, target_level, preferred_style);
    let (score, selected) = candidates.first()?;
    let alternative_slot = candidates.get(1).map(|(_, spell)| spell.slot.clone());
    let current_rank = *ranks.get(&selected.slot).unwrap_or(&0);

    let mut simulated_ranks = ranks.clone();
    let mut sequence = Vec::new();
    let mut simulated_level = target_level;
    while simulated_level <= 18 && sequence.len() < 4 {
        let Some((_, next)) =
            skill_candidates(champion, &simulated_ranks, simulated_level, preferred_style)
                .into_iter()
                .next()
        else {
            break;
        };
        sequence.push(next.slot.clone());
        *simulated_ranks.entry(next.slot.clone()).or_insert(0) += 1;
        simulated_level += 1;
    }

    let style_label = match preferred_style {
        "support" => "protection et controle",
        "burst" => "degats immediats",
        "burn" => "pression prolongee",
        "carry" => "degats soutenus",
        "frontline" => "resistance et engagement",
        _ => "plan adaptatif",
    };
    Some(SkillRecommendation {
        state: if has_live_ranks {
            "available"
        } else {
            "limited"
        },
        slot: selected.slot.clone(),
        display_name: selected.name.clone(),
        current_rank,
        next_rank: current_rank + 1,
        available_now,
        alternative_slot,
        sequence,
        reason: if selected.slot == "R" {
            "Le niveau actuel debloque un rang d'ultime prioritaire.".to_string()
        } else {
            format!("Priorite {style_label}; le score contextuel de cette competence est {score}.")
        },
        confidence: if has_live_ranks { 0.82 } else { 0.48 },
        algorithm_version: "houma-skill-context-v1",
    })
}

fn skill_candidates<'a>(
    champion: &'a ChampionSpellData,
    ranks: &HashMap<String, i64>,
    level: i64,
    preferred_style: &str,
) -> Vec<(i64, &'a ChampionSpell)> {
    let mut candidates = champion
        .spells
        .iter()
        .filter_map(|spell| {
            let slot = spell.slot.to_ascii_uppercase();
            let rank = *ranks.get(&slot).unwrap_or(&0);
            if rank >= allowed_skill_rank(&slot, level) {
                return None;
            }
            let text = format!("{} {}", spell.name, spell.description).to_ascii_lowercase();
            if text.contains("no third ability") {
                return None;
            }
            let mut score = match slot.as_str() {
                "R" => 1_000,
                "Q" => 28,
                "E" => 22,
                "W" => 20,
                _ => 0,
            };
            if rank == 0 && slot != "R" {
                score += 30;
            }
            score += rank * 7;
            score += signal_count(&text, &["damage", "damaging", "execute"]) as i64 * 5;
            score += signal_count(
                &text,
                &["stun", "root", "slow", "knock", "charm", "silence"],
            ) as i64
                * 4;
            match preferred_style {
                "support" => {
                    score += signal_count(
                        &text,
                        &[
                            "ally",
                            "allies",
                            "heal",
                            "shield",
                            "move speed",
                            "stun",
                            "root",
                        ],
                    ) as i64
                        * 13;
                }
                "burst" => {
                    score += signal_count(
                        &text,
                        &[
                            "damage",
                            "execute",
                            "critical",
                            "true damage",
                            "additional damage",
                        ],
                    ) as i64
                        * 11;
                }
                "burn" => {
                    score += signal_count(
                        &text,
                        &["each second", "periodically", "over time", "area", "slow"],
                    ) as i64
                        * 11;
                }
                "carry" => {
                    score += signal_count(
                        &text,
                        &[
                            "attack speed",
                            "basic attack",
                            "on-hit",
                            "critical",
                            "range",
                        ],
                    ) as i64
                        * 12;
                }
                "frontline" => {
                    score += signal_count(
                        &text,
                        &[
                            "shield",
                            "heal",
                            "damage reduction",
                            "health",
                            "stun",
                            "knock",
                            "taunt",
                        ],
                    ) as i64
                        * 12;
                }
                _ => {}
            }
            Some((score, spell))
        })
        .collect::<Vec<_>>();
    candidates.sort_by(|left, right| right.0.cmp(&left.0).then(left.1.slot.cmp(&right.1.slot)));
    candidates
}

fn allowed_skill_rank(slot: &str, level: i64) -> i64 {
    if slot == "R" {
        if level >= 16 {
            3
        } else if level >= 11 {
            2
        } else if level >= 6 {
            1
        } else {
            0
        }
    } else if level <= 0 {
        0
    } else {
        ((level + 1) / 2).clamp(1, 5)
    }
}

pub fn valid_style(value: &str) -> &'static str {
    match value.trim().to_ascii_lowercase().as_str() {
        "support" => "support",
        "burst" => "burst",
        "burn" => "burn",
        "carry" => "carry",
        "frontline" => "frontline",
        _ => "adaptive",
    }
}

fn score_style(
    style: &'static str,
    tags: &[String],
    context: LiveContext,
    preferred_style: &str,
) -> ScoredStyle {
    let has_tag = |tag: &str| tags.iter().any(|value| value == tag);
    let mut score = 45_i64;
    let mut reasons = Vec::new();
    match style {
        "support" => {
            if has_tag("Support") {
                score += 30;
                reasons.push("Ton kit apporte deja du controle ou du soutien.".to_string());
            }
            if context.ally_carries >= 2 {
                score += 12;
                reasons.push("Plusieurs carries allies peuvent convertir ton utilite.".to_string());
            }
            if context.ally_supports == 0 {
                score += 7;
            }
            if context.team_kill_delta <= -6 {
                score += 6;
                reasons.push(
                    "L'equipe est derriere en eliminations visibles; l'utilite gagne en valeur."
                        .to_string(),
                );
            }
        }
        "burst" => {
            if has_tag("Mage") || has_tag("Assassin") {
                score += 25;
                reasons.push("Ton kit peut concentrer rapidement ses degats.".to_string());
            }
            if context.enemy_tanks <= 1 {
                score += 10;
                reasons.push("Peu de premieres lignes adverses ont ete detectees.".to_string());
            }
            if context.enemy_magic_resist {
                score -= 8;
            }
            if context.team_kill_delta >= 6 && context.enemy_tanks <= 1 {
                score += 6;
                reasons.push("L'avance visible ouvre davantage de fenetres courtes.".to_string());
            }
        }
        "burn" => {
            if has_tag("Mage") {
                score += 20;
                reasons.push("Tes sorts peuvent entretenir une pression reguliere.".to_string());
            }
            if context.enemy_tanks >= 2 {
                score += 20;
                reasons.push("La composition adverse contient plusieurs frontlines.".to_string());
            }
            if context.enemy_healing {
                score += 7;
            }
            if context.minute >= 15 {
                score += 6;
                reasons.push("Les combats tardifs favorisent une pression prolongee.".to_string());
            }
        }
        "carry" => {
            if has_tag("Marksman") {
                score += 32;
                reasons.push("Ton kit valorise les attaques et la mise a l'echelle.".to_string());
            }
            if has_tag("Fighter") {
                score += 12;
            }
            if context.ally_carries == 0 {
                score += 9;
                reasons.push("Ton equipe manque de degats soutenus identifies.".to_string());
            }
            if context.enemy_armor {
                score -= 5;
            }
            if context.team_kill_delta >= 5 {
                score += 5;
            }
        }
        "frontline" => {
            if has_tag("Tank") || has_tag("Fighter") {
                score += 28;
                reasons.push("Ton kit supporte les echanges au contact.".to_string());
            }
            if context.ally_frontlines == 0 {
                score += 15;
                reasons.push("Aucune autre premiere ligne alliee n'est detectee.".to_string());
            }
            if context.team_kill_delta <= -6 {
                score += 8;
                reasons
                    .push("Le retard visible augmente le besoin d'espace et de temps.".to_string());
            }
        }
        _ => {}
    }
    if preferred_style == style {
        score += 18;
        reasons.push("Ce plan correspond a ton intention choisie.".to_string());
    }
    if reasons.is_empty() {
        reasons
            .push("Plan alternatif conserve pour repondre a l'evolution de la partie.".to_string());
    }
    reasons.truncate(2);
    ScoredStyle {
        style,
        score: score.clamp(15, 99),
        reasons,
    }
}

fn build_path(style: ScoredStyle, context: LiveContext, owned: &[i64]) -> StrategyPath {
    let pool: &[i64] = match style.style {
        "support" => &[6617, 6616, 3504, 3107, 6620, 3110],
        "burst" => &[3089, 4645, 3135, 3118, 3003, 3165],
        "burn" => &[6653, 3165, 3118, 3135, 3003, 3089],
        "carry" => &[3031, 3036, 3072, 6672, 3085, 6675],
        "frontline" => &[2502, 3065, 3075, 2504, 3143, 3110],
        _ => &[],
    };
    let mut prioritized = pool.to_vec();
    if context.enemy_healing && matches!(style.style, "burst" | "burn") {
        move_to_front(&mut prioritized, 3165);
    }
    if context.enemy_magic_resist && matches!(style.style, "burst" | "burn") {
        move_to_front(&mut prioritized, 3135);
    }
    if context.enemy_tanks >= 2 && style.style == "burn" {
        move_to_front(&mut prioritized, 6653);
    }
    if context.enemy_armor && style.style == "carry" {
        move_to_front(&mut prioritized, 3036);
    }
    if style.style == "frontline" && context.enemy_magic_threats > context.enemy_physical_threats {
        move_to_front(&mut prioritized, 3065);
    }
    if style.style == "frontline" && context.enemy_physical_threats > context.enemy_magic_threats {
        move_to_front(&mut prioritized, 3075);
    }
    if style.style == "support" && context.ally_carries >= 2 {
        move_to_front(&mut prioritized, 3504);
    }
    let item_candidates = prioritized
        .into_iter()
        .filter(|id| !owned.contains(id))
        .filter_map(|id| strategy_item(id, style.style, context))
        .take(4)
        .collect::<Vec<_>>();
    let title = match style.style {
        "support" => "Controle et protection",
        "burst" => "Burst et fenetres courtes",
        "burn" => "Brulure et pression",
        "carry" => "Degats soutenus",
        "frontline" => "Frontline et espace",
        _ => "Plan adaptatif",
    };
    let mut synergies = Vec::new();
    if style.style == "support" && context.ally_carries > 0 {
        synergies.push(format!(
            "Soutient {} source(s) de degats alliee(s).",
            context.ally_carries
        ));
    }
    if style.style == "frontline" {
        synergies.push("Cree de l'espace pour les allies a distance.".to_string());
    }
    if matches!(style.style, "burst" | "burn") {
        synergies.push("Profite du controle allie pour placer les sorts.".to_string());
    }
    let mut answers = Vec::new();
    if context.enemy_tanks >= 2 {
        answers.push(format!(
            "{} frontlines adverses detectees.",
            context.enemy_tanks
        ));
    }
    if context.enemy_healing {
        answers.push("Sustain adverse detecte dans les inventaires.".to_string());
    }
    if context.enemy_magic_resist {
        answers.push("Resistance magique adverse visible.".to_string());
    }
    if context.enemy_armor {
        answers.push("Armure adverse visible.".to_string());
    }
    if context.team_kill_delta.abs() >= 6 {
        answers.push(format!(
            "Ecart visible de {} elimination(s) pour ton equipe.",
            context.team_kill_delta
        ));
    }
    if context.low_health {
        answers.push("Vie actuelle basse; reevaluation au prochain retour en combat.".to_string());
    }
    if answers.is_empty() {
        answers.push("Aucune menace d'objet dominante detectee.".to_string());
    }
    StrategyPath {
        style: style.style.to_string(),
        title: title.to_string(),
        score: style.score,
        reason: style.reasons.join(" "),
        item_candidates,
        synergies,
        answers,
        reconsider_when: format!(
            "{} Contexte: minute {}, {} PO visibles, {} objet(s) finalise(s).",
            match style.style {
                "support" => "Reconsidere si les carries allies ne peuvent plus avancer.",
                "burst" => "Reconsidere si les ennemis empilent PV ou resistance magique.",
                "burn" => "Reconsidere si les cibles fragiles deviennent la priorite.",
                "carry" => "Reconsidere si ton equipe ne peut pas te proteger.",
                "frontline" => "Reconsidere si une autre frontline prend deja ce role.",
                _ => "Reconsidere au prochain changement d'inventaire.",
            },
            context.minute,
            context.available_gold,
            context.owned_item_count
        ),
    }
}

fn live_context(snapshot: &LiveAramSnapshot) -> LiveContext {
    let mut context = LiveContext {
        enemy_tanks: 0,
        enemy_healing: false,
        enemy_magic_resist: false,
        enemy_armor: false,
        enemy_magic_threats: 0,
        enemy_physical_threats: 0,
        ally_carries: 0,
        ally_frontlines: 0,
        ally_supports: 0,
        team_kill_delta: 0,
        minute: (snapshot.game_time_seconds / 60.0).floor().max(0.0) as i64,
        low_health: snapshot.health_percent <= 0.35,
        available_gold: snapshot.current_gold.floor().max(0.0) as i64,
        owned_item_count: snapshot.items.len(),
    };
    for player in &snapshot.participants {
        let tags = champion_by_name(&player.champion_name)
            .map(|champion| champion.tags.as_slice())
            .unwrap_or_default();
        let has_tag = |tag: &str| tags.iter().any(|value| value == tag);
        if player.is_ally && !player.is_local {
            context.ally_carries += usize::from(has_tag("Marksman") || has_tag("Assassin"));
            context.ally_frontlines += usize::from(has_tag("Tank") || has_tag("Fighter"));
            context.ally_supports += usize::from(has_tag("Support"));
        }
        if player.is_ally {
            context.team_kill_delta += player.kills;
        } else {
            context.team_kill_delta -= player.kills;
        }
        if !player.is_ally {
            context.enemy_tanks += usize::from(has_tag("Tank") || has_tag("Fighter"));
            context.enemy_magic_threats += usize::from(has_tag("Mage") || has_tag("Support"));
            context.enemy_physical_threats +=
                usize::from(has_tag("Marksman") || has_tag("Assassin") || has_tag("Fighter"));
            context.enemy_healing |= player
                .item_ids
                .iter()
                .any(|id| [3072, 3074, 3153, 6673, 6610, 6620].contains(id));
            context.enemy_magic_resist |= player
                .item_ids
                .iter()
                .any(|id| [3065, 2504, 3155, 3091].contains(id));
            context.enemy_armor |= player
                .item_ids
                .iter()
                .any(|id| [3075, 3143, 3110, 2502].contains(id));
        }
    }
    if !snapshot.participants.iter().any(|player| player.is_local) {
        context.team_kill_delta += snapshot.kills;
    }
    context
}

fn strategy_item(id: i64, style: &str, context: LiveContext) -> Option<StrategyItem> {
    let data = items().data.get(&id.to_string())?;
    if data.maps.get("12") == Some(&false) {
        return None;
    }
    let reason = match id {
        3165 if context.enemy_healing => "Reduit les soins adverses apres degats magiques.",
        3135 if context.enemy_magic_resist => "Repond a la resistance magique deja visible.",
        6653 if context.enemy_tanks >= 2 => "Pression prolongee contre plusieurs cibles robustes.",
        3036 if context.enemy_armor => "Repond a l'armure deja visible.",
        3504 | 6616 | 6617 => "Amplifie la valeur apportee aux carries allies.",
        3065 if context.enemy_magic_threats > context.enemy_physical_threats => {
            "Candidat defensif face a plusieurs menaces magiques visibles."
        }
        3075 if context.enemy_physical_threats > context.enemy_magic_threats => {
            "Candidat defensif face a plusieurs menaces physiques visibles."
        }
        3065 | 2504 | 3110 => "Renforce la tenue face aux menaces observees.",
        _ if style == "burst" => "Candidat pour concentrer les degats sur une fenetre courte.",
        _ if style == "burn" => "Candidat pour maintenir la pression dans les combats longs.",
        _ if style == "carry" => "Candidat pour augmenter les degats soutenus.",
        _ if style == "support" => "Candidat pour proteger ou accelerer l'equipe.",
        _ => "Candidat pour gagner du temps et tenir la frontline.",
    };
    Some(StrategyItem {
        id,
        name: data.name.clone(),
        reason: reason.to_string(),
    })
}

fn champion_by_id(id: i64) -> Option<&'static ChampionData> {
    champions()
        .data
        .values()
        .find(|champion| champion.key.parse::<i64>().ok() == Some(id))
}

fn champion_by_name(name: &str) -> Option<&'static ChampionData> {
    champions()
        .data
        .values()
        .find(|champion| champion.name.eq_ignore_ascii_case(name))
}

fn signal_count(text: &str, patterns: &[&str]) -> usize {
    patterns
        .iter()
        .filter(|pattern| text.contains(**pattern))
        .count()
}

fn normalize_api_name(value: &str) -> String {
    let value = value
        .strip_prefix("ARAM_")
        .or_else(|| value.strip_prefix("aram_"))
        .unwrap_or(value);
    value
        .chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn affinity_tier(score: i64) -> &'static str {
    match score {
        92.. => "OP",
        82..=91 => "S",
        70..=81 => "A",
        56..=69 => "B",
        42..=55 => "C",
        _ => "D",
    }
}

fn game_phase(seconds: f64) -> &'static str {
    if seconds < 360.0 {
        "ouverture"
    } else if seconds < 900.0 {
        "milieu"
    } else {
        "fin"
    }
}

fn move_to_front(items: &mut Vec<i64>, id: i64) {
    if let Some(position) = items.iter().position(|candidate| *candidate == id) {
        let value = items.remove(position);
        items.insert(0, value);
    }
}

#[cfg(test)]
mod tests {
    use super::{augment_affinity, recommend_live_strategy, recommend_skill};
    use crate::models::{
        AramAugment, AramItem, LiveAbility, LiveAramParticipant, LiveAramSnapshot,
    };

    fn first_aid() -> AramAugment {
        AramAugment {
            id: 1037,
            name: "Trousse de secours".to_string(),
            api_name: "ARAM_FirstAidKit".to_string(),
            rarity: "silver".to_string(),
            icon_data_url: None,
            affinity: None,
        }
    }

    #[test]
    fn same_support_augment_is_graded_by_champion_kit() {
        let seraphine = augment_affinity(147, "Support", &first_aid()).unwrap();
        let caitlyn = augment_affinity(51, "Carry physique", &first_aid()).unwrap();
        assert!(seraphine.score >= caitlyn.score + 20);
        assert_eq!(seraphine.tier, "S");
        assert!(matches!(caitlyn.tier.as_str(), "C" | "D"));
    }

    #[test]
    fn live_strategy_returns_multiple_choices_without_player_identities() {
        let mut snapshot = LiveAramSnapshot {
            session_key: "local".to_string(),
            observed_at: "2026-07-14T12:00:00Z".to_string(),
            game_time_seconds: 720.0,
            champion_name: "Seraphine".to_string(),
            level: 11,
            current_gold: 900.0,
            health_percent: 0.7,
            kills: 4,
            deaths: 3,
            assists: 17,
            items: vec![AramItem {
                id: 6653,
                name: "Liandry's Torment".to_string(),
                count: 1,
            }],
            allies: vec!["Caitlyn".to_string()],
            enemies: vec!["Sion".to_string()],
            abilities: vec![
                LiveAbility {
                    slot: "Q".to_string(),
                    name: "High Note".to_string(),
                    rank: 5,
                },
                LiveAbility {
                    slot: "W".to_string(),
                    name: "Surround Sound".to_string(),
                    rank: 2,
                },
                LiveAbility {
                    slot: "E".to_string(),
                    name: "Beat Drop".to_string(),
                    rank: 2,
                },
                LiveAbility {
                    slot: "R".to_string(),
                    name: "Encore".to_string(),
                    rank: 2,
                },
            ],
            participants: vec![LiveAramParticipant {
                champion_name: "Sion".to_string(),
                is_local: false,
                is_ally: false,
                level: 11,
                kills: 2,
                deaths: 5,
                assists: 7,
                item_ids: Vec::new(),
            }],
        };
        let recommendation = recommend_live_strategy(&snapshot, "support");
        assert_eq!(recommendation.algorithm_version, "houma-live-context-v2");
        assert_eq!(recommendation.options.len(), 3);
        assert!(recommendation
            .options
            .iter()
            .any(|option| option.style == "support"));
        assert!(recommendation.skill.is_some());

        snapshot.game_time_seconds = 780.0;
        snapshot.current_gold = 1_800.0;
        snapshot.participants[0].item_ids = vec![3065];
        let updated = recommend_live_strategy(&snapshot, "support");
        let burn = updated
            .options
            .iter()
            .find(|option| option.style == "burn")
            .expect("burn remains a candidate for Seraphine");
        assert_eq!(burn.item_candidates.first().map(|item| item.id), Some(3135));
        assert!(burn
            .answers
            .iter()
            .any(|answer| answer.contains("Resistance magique")));
    }

    #[test]
    fn ultimate_is_prioritized_when_level_six_point_is_available() {
        let snapshot = LiveAramSnapshot {
            session_key: "skill".to_string(),
            observed_at: "2026-07-14T12:00:00Z".to_string(),
            game_time_seconds: 300.0,
            champion_name: "Ahri".to_string(),
            level: 6,
            current_gold: 400.0,
            health_percent: 1.0,
            kills: 1,
            deaths: 0,
            assists: 3,
            items: Vec::new(),
            allies: Vec::new(),
            enemies: Vec::new(),
            abilities: vec![
                LiveAbility {
                    slot: "Q".to_string(),
                    name: "Orb of Deception".to_string(),
                    rank: 3,
                },
                LiveAbility {
                    slot: "W".to_string(),
                    name: "Fox-Fire".to_string(),
                    rank: 1,
                },
                LiveAbility {
                    slot: "E".to_string(),
                    name: "Charm".to_string(),
                    rank: 1,
                },
                LiveAbility {
                    slot: "R".to_string(),
                    name: "Spirit Rush".to_string(),
                    rank: 0,
                },
            ],
            participants: Vec::new(),
        };
        let recommendation = recommend_skill(&snapshot, "burst").unwrap();
        assert!(recommendation.available_now);
        assert_eq!(recommendation.slot, "R");
        assert_eq!(recommendation.next_rank, 1);
    }
}
