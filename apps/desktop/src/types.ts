export interface ClientProbe {
  readonly state: "desktop_unavailable" | "client_offline" | "client_ready" | "in_game" | "error";
  readonly phase: string | null;
  readonly checkedAt: string;
  readonly message: string;
}

export interface ConnectedAccount {
  readonly gameName: string;
  readonly tagLine: string;
  readonly profileIconId: number;
  readonly profileIconDataUrl: string | null;
  readonly summonerLevel: number;
}

export interface ChampSelectAction {
  readonly sequence: number;
  readonly actionType: "pick" | "ban";
  readonly side: "ally" | "opponent";
  readonly state: "completed" | "in_progress" | "pending";
  readonly championId: number | null;
}
export interface ChampSelectSnapshot {
  readonly observedAt: string;
  readonly phase: string;
  readonly timeLeftMs: number;
  readonly actions: readonly ChampSelectAction[];
}

export interface AramItem { readonly id: number; readonly name: string; readonly count: number }
export interface LiveAbility { readonly slot: "Q" | "W" | "E" | "R"; readonly name: string; readonly rank: number }
export interface LiveAramParticipant {
  readonly championName: string;
  readonly isLocal: boolean;
  readonly isAlly: boolean;
  readonly level: number;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly itemIds: readonly number[];
}
export interface LiveAramSnapshot {
  readonly sessionKey: string; readonly observedAt: string; readonly gameTimeSeconds: number; readonly championName: string;
  readonly level: number; readonly currentGold: number; readonly healthPercent: number; readonly kills: number; readonly deaths: number; readonly assists: number;
  readonly items: readonly AramItem[]; readonly allies: readonly string[]; readonly enemies: readonly string[];
  readonly abilities: readonly LiveAbility[];
  readonly participants: readonly LiveAramParticipant[];
}
export interface AramHistoryEntry extends LiveAramSnapshot { readonly firstObservedAt: string; readonly lastObservedAt: string }
export interface AramAugment {
  readonly id: number;
  readonly name: string;
  readonly apiName: string;
  readonly rarity: "silver" | "gold" | "prismatic" | "unknown";
  readonly iconDataUrl: string | null;
  readonly affinity: AugmentAffinity | null;
}
export interface AugmentAffinity {
  readonly tier: "OP" | "S" | "A" | "B" | "C" | "D";
  readonly score: number;
  readonly confidence: "haute" | "moyenne" | "faible";
  readonly basis: "affinite-kit-v1";
  readonly reasons: readonly string[];
}
export interface AramMatchParticipant {
  readonly displayName: string | null;
  readonly profileIconDataUrl: string | null;
  readonly isLocal: boolean;
  readonly isRiotFriend: boolean;
  readonly teamId: number;
  readonly championId: number;
  readonly level: number;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly damageToChampions: number;
  readonly damagePerMinute: number;
  readonly damageShare: number;
  readonly killParticipation: number;
  readonly goldEarned: number;
  readonly minionsKilled: number;
  readonly itemIds: readonly number[];
  readonly spellIds: readonly number[];
  readonly perkIds: readonly number[];
  readonly augments: readonly AramAugment[];
  readonly buildArchetype: string;
  readonly impactBreakdown: ImpactBreakdown;
  readonly combatStats: AramCombatStats;
  readonly impactScore: number;
  readonly impactRank: number;
}

export interface ImpactBreakdown { readonly offense: number; readonly durability: number; readonly utility: number; readonly outcome: number; }

export interface AramCombatStats {
  readonly totalDamageDealt: number;
  readonly physicalDamageToChampions: number;
  readonly magicDamageToChampions: number;
  readonly trueDamageToChampions: number;
  readonly damageTaken: number;
  readonly physicalDamageTaken: number;
  readonly magicDamageTaken: number;
  readonly trueDamageTaken: number;
  readonly damageSelfMitigated: number;
  readonly totalHeal: number;
  readonly totalUnitsHealed: number;
  readonly timeCcingOthers: number;
  readonly totalTimeCrowdControlDealt: number;
  readonly damageToObjectives: number;
  readonly damageToTurrets: number;
  readonly turretKills: number;
  readonly inhibitorKills: number;
  readonly goldSpent: number;
  readonly neutralMinionsKilled: number;
  readonly largestCriticalStrike: number;
  readonly largestKillingSpree: number;
  readonly largestMultiKill: number;
  readonly killingSprees: number;
  readonly doubleKills: number;
  readonly tripleKills: number;
  readonly quadraKills: number;
  readonly pentaKills: number;
  readonly longestTimeSpentLiving: number;
  readonly visionScore: number;
  readonly wardsPlaced: number;
  readonly wardsKilled: number;
}
export interface CompletedAramMatch {
  readonly matchKey: string;
  readonly gameCreatedAt: string;
  readonly patchVersion: string;
  readonly gameDurationSeconds: number;
  readonly queueId: number;
  readonly gameMode: string;
  readonly championId: number;
  readonly win: boolean;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly damageToChampions: number;
  readonly damageTaken: number;
  readonly goldEarned: number;
  readonly minionsKilled: number;
  readonly itemIds: readonly number[];
  readonly impactScore: number;
  readonly impactRank: number;
  readonly contextComplete: boolean;
  readonly killParticipation: number;
  readonly damageShare: number;
  readonly damagePerMinute: number;
  readonly participants: readonly AramMatchParticipant[];
}
export interface FrequentTeammate {
  readonly displayName: string | null;
  readonly profileIconDataUrl: string | null;
  readonly gamesTogether: number;
  readonly winsTogether: number;
  readonly winRate: number;
  readonly lastPlayedAt: string;
  readonly mostPlayedChampionId: number;
  readonly isRiotFriend: boolean;
}

export interface OverlayPreview {
  readonly championId: number;
  readonly itemIds: readonly number[];
  readonly augments: readonly AramAugment[];
  readonly allyChampionIds: readonly number[];
  readonly enemyChampionIds: readonly number[];
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly impactScore: number;
  readonly impactRank: number;
  readonly buildArchetype: string;
  readonly gameCreatedAt: string;
  readonly patchVersion: string;
}
export interface AramProfile {
  readonly syncState: "synced" | "cached";
  readonly syncMessage: string;
  readonly syncedAt: string | null;
  readonly source: "local_lcu_match_history_cache";
  readonly sampleGames: number;
  readonly wins: number;
  readonly winRate: number;
  readonly averageKda: number;
  readonly averageKills: number;
  readonly averageDeaths: number;
  readonly averageAssists: number;
  readonly averageDamageToChampions: number;
  readonly averageImpactScore: number;
  readonly topChampionId: number | null;
  readonly algorithmVersion: "houma-aram-impact-v5";
  readonly caveats: readonly string[];
  readonly frequentTeammates: readonly FrequentTeammate[];
  readonly recentMatches: readonly CompletedAramMatch[];
}
export interface CorpusBuildItem {
  readonly itemId: number;
  readonly selectionRate: number;
  readonly sampleGames: number;
}
export interface GlobalBuild {
  readonly source: string;
  readonly patch: string;
  readonly championWinRate: number | null;
  readonly sampleGames: number;
  readonly confidence: number;
  readonly coreItems: readonly CorpusBuildItem[];
}
export interface LocalBuildRecommendation {
  readonly state: "available" | "insufficient_data";
  readonly championName: string;
  readonly itemIds: readonly number[];
  readonly sampleGames: number;
  readonly confidence: number;
  readonly algorithmVersion: "personal-aram-item-frequency-v1";
  readonly inventorySemantics: "unordered_late_game_inventory";
  readonly caveats: readonly string[];
  readonly global: GlobalBuild | null;
}

export type AramPlaystyle = "adaptive" | "support" | "burst" | "burn" | "carry" | "frontline";
export interface StrategyItem {
  readonly id: number;
  readonly name: string;
  readonly reason: string;
}
export interface StrategyPath {
  readonly style: Exclude<AramPlaystyle, "adaptive">;
  readonly title: string;
  readonly score: number;
  readonly reason: string;
  readonly itemCandidates: readonly StrategyItem[];
  readonly synergies: readonly string[];
  readonly answers: readonly string[];
  readonly reconsiderWhen: string;
}
export interface LiveStrategyRecommendation {
  readonly state: "available" | "limited";
  readonly championName: string;
  readonly preferredStyle: AramPlaystyle;
  readonly phase: "ouverture" | "milieu" | "fin";
  readonly confidence: number;
  readonly options: readonly StrategyPath[];
  readonly skill: SkillRecommendation | null;
  readonly algorithmVersion: "houma-live-context-v2";
  readonly caveats: readonly string[];
}
export interface SkillRecommendation {
  readonly state: "available" | "limited";
  readonly slot: "Q" | "W" | "E" | "R";
  readonly displayName: string;
  readonly currentRank: number;
  readonly nextRank: number;
  readonly availableNow: boolean;
  readonly alternativeSlot: "Q" | "W" | "E" | "R" | null;
  readonly sequence: readonly ("Q" | "W" | "E" | "R")[];
  readonly reason: string;
  readonly confidence: number;
  readonly algorithmVersion: "houma-skill-context-v1";
}
export interface DesktopPreferences {
  readonly overlayShortcut: "Ctrl+Shift+H" | "Alt+Shift+H" | "Ctrl+Alt+H" | "Alt+H";
  readonly overlayEnabled: boolean;
}
export interface OverlayViewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface AppUpdateStatus {
  readonly state: "checking" | "available" | "up_to_date" | "unavailable" | "installing" | "installed";
  readonly currentVersion: string;
  readonly latestVersion: string | null;
  readonly notes: string | null;
  readonly message: string;
}
