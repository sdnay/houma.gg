import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

const combatStats = {
  totalDamageDealt: 118_000, physicalDamageToChampions: 1_000, magicDamageToChampions: 31_000,
  trueDamageToChampions: 600, damageTaken: 24_000, physicalDamageTaken: 11_000,
  magicDamageTaken: 12_000, trueDamageTaken: 1_000, damageSelfMitigated: 18_000,
  totalHeal: 9_100, totalUnitsHealed: 5, timeCcingOthers: 35, totalTimeCrowdControlDealt: 81,
  damageToObjectives: 0, damageToTurrets: 2_100, turretKills: 1, inhibitorKills: 0,
  goldSpent: 13_800, neutralMinionsKilled: 0, largestCriticalStrike: 0, largestKillingSpree: 4,
  largestMultiKill: 2, killingSprees: 2, doubleKills: 1, tripleKills: 0, quadraKills: 0,
  pentaKills: 0, longestTimeSpentLiving: 390, visionScore: 0, wardsPlaced: 0, wardsKilled: 0,
};

const augments = [
  { id: 1037, name: "Trousse de secours", apiName: "ARAM_FirstAidKit", rarity: "silver", iconDataUrl: "/assets/ddragon/16.13.1/item/3107.png", affinity: { tier: "OP", score: 94, confidence: "haute", basis: "affinite-kit-v1", reasons: ["Renforce les soins, boucliers ou interactions avec les allies."] } },
  { id: 1133, name: "Projectiles magiques", apiName: "ARAM_MagicMissile", rarity: "gold", iconDataUrl: "/assets/ddragon/16.13.1/item/6653.png", affinity: { tier: "A", score: 79, confidence: "haute", basis: "affinite-kit-v1", reasons: ["Compatible avec les sorts et les statistiques de mage."] } },
  { id: 1180, name: "Gros cerveau", apiName: "ARAM_BigBrain", rarity: "prismatic", iconDataUrl: "/assets/ddragon/16.13.1/item/3089.png", affinity: { tier: "S", score: 86, confidence: "moyenne", basis: "affinite-kit-v1", reasons: ["Compatible avec les sorts et les statistiques de mage."] } },
  { id: 1141, name: "Tout pour vous", apiName: "ARAM_AllForYou", rarity: "prismatic", iconDataUrl: "/assets/ddragon/16.13.1/item/6617.png", affinity: { tier: "OP", score: 94, confidence: "haute", basis: "affinite-kit-v1", reasons: ["Renforce les soins, boucliers ou interactions avec les allies."] } },
];

function participant(overrides: Record<string, unknown> = {}) {
  return {
    displayName: "S A Y#SDN4Y", profileIconDataUrl: "/assets/ddragon/16.13.1/champion/Seraphine.png",
    isLocal: true, isRiotFriend: false, teamId: 100, championId: 147, level: 18,
    kills: 5, deaths: 11, assists: 43, damageToChampions: 31_000, damagePerMinute: 1_340,
    damageShare: 0.24, killParticipation: 0.78, goldEarned: 14_200, minionsKilled: 38,
    itemIds: [6653, 3020, 3165, 3089, 3135, 3003], spellIds: [4, 32], perkIds: [8229],
    augments, buildArchetype: "Support mage", impactBreakdown: { offense: 69, durability: 48, utility: 92, outcome: 100 },
    combatStats, impactScore: 82, impactRank: 1, ...overrides,
  };
}

function match(matchKey: string, championId: number, win: boolean, createdAt: string) {
  const local = participant(championId === 147 ? {} : { championId, buildArchetype: "Mage", augments: [], kills: 14, deaths: 7, assists: 29, impactScore: 76, impactRank: 2 });
  const enemy = participant({ displayName: "Adversaire", profileIconDataUrl: null, isLocal: false, teamId: 200, championId: 14, kills: 9, deaths: 8, assists: 19, itemIds: [3065, 2504, 3075], augments: [], buildArchetype: "Tank", impactScore: 68, impactRank: 4 });
  return {
    matchKey, gameCreatedAt: createdAt, patchVersion: "16.13", gameDurationSeconds: 1_283,
    queueId: 450, gameMode: "ARAM", championId, win, kills: local.kills, deaths: local.deaths,
    assists: local.assists, damageToChampions: local.damageToChampions, damageTaken: 24_000,
    goldEarned: 14_200, minionsKilled: 38, itemIds: local.itemIds, impactScore: local.impactScore,
    impactRank: local.impactRank, contextComplete: false, killParticipation: local.killParticipation,
    damageShare: local.damageShare, damagePerMinute: local.damagePerMinute, participants: [local, enemy],
  };
}

const profile = {
  syncState: "synced", syncMessage: "2 parties synchronisees.", syncedAt: "2026-07-14T14:06:00Z",
  source: "local_lcu_match_history_cache", sampleGames: 33, wins: 15, winRate: 0.45,
  averageKda: 3.18, averageKills: 6.2, averageDeaths: 11.8, averageAssists: 28.7,
  averageDamageToChampions: 25_300, averageImpactScore: 68, topChampionId: 147,
  algorithmVersion: "houma-aram-impact-v5", caveats: ["Score descriptif local avec issue de partie bornee."],
  frequentTeammates: [{ displayName: "KAIZER#EUW", profileIconDataUrl: "/assets/ddragon/16.13.1/champion/Annie.png", gamesTogether: 15, winsTogether: 7, winRate: 0.47, lastPlayedAt: "2026-07-14T12:00:00Z", mostPlayedChampionId: 1, isRiotFriend: true }],
  recentMatches: [
    match("EUW1_100", 103, true, "2026-07-14T12:00:00Z"),
    match("EUW1_099", 147, true, "2026-07-13T18:00:00Z"),
  ],
};

const live = {
  sessionKey: "live-seraphine", observedAt: "2026-07-14T14:08:00Z", gameTimeSeconds: 742,
  championName: "Seraphine", level: 13, currentGold: 1_420, healthPercent: 0.76,
  kills: 4, deaths: 5, assists: 21, items: [{ id: 6653, name: "Tourment de Liandry", count: 1 }, { id: 3020, name: "Chaussures du sorcier", count: 1 }],
  allies: ["Caitlyn", "Thresh", "Gragas", "Ahri"], enemies: ["Sion", "Dr. Mundo", "Lux", "Jinx", "Nautilus"],
  abilities: [{ slot: "Q", name: "High Note", rank: 5 }, { slot: "W", name: "Surround Sound", rank: 2 }, { slot: "E", name: "Beat Drop", rank: 3 }, { slot: "R", name: "Encore", rank: 2 }],
  participants: [
    { championName: "Seraphine", isLocal: true, isAlly: true, level: 13, kills: 4, deaths: 5, assists: 21, itemIds: [6653, 3020] },
    { championName: "Caitlyn", isLocal: false, isAlly: true, level: 13, kills: 9, deaths: 4, assists: 12, itemIds: [3031, 6672] },
    { championName: "Sion", isLocal: false, isAlly: false, level: 13, kills: 2, deaths: 7, assists: 13, itemIds: [3065, 2504] },
    { championName: "Dr. Mundo", isLocal: false, isAlly: false, level: 13, kills: 5, deaths: 5, assists: 8, itemIds: [3065, 3074] },
  ],
};

const strategy = {
  state: "available", championName: "Seraphine", preferredStyle: "adaptive", phase: "milieu", confidence: 0.78,
  algorithmVersion: "houma-live-context-v2", caveats: ["Choix contextuels en lecture seule."],
  skill: { state: "available", slot: "W", displayName: "Surround Sound", currentRank: 2, nextRank: 3, availableNow: true, alternativeSlot: "E", sequence: ["W", "E", "W", "R"], reason: "Priorite protection et controle.", confidence: 0.82, algorithmVersion: "houma-skill-context-v1" },
  options: [
    { style: "burn", title: "Brulure et pression", score: 92, reason: "Deux frontlines et du sustain adverses sont visibles.", itemCandidates: [{ id: 3165, name: "Morellonomicon", reason: "Reduit les soins adverses." }, { id: 3135, name: "Baton du vide", reason: "Repond a la resistance magique." }, { id: 3118, name: "Malignance", reason: "Pression par les ultimes." }], synergies: ["Profite du controle allie."], answers: ["2 frontlines adverses detectees."], reconsiderWhen: "Reconsidere si les cibles fragiles deviennent prioritaires." },
    { style: "support", title: "Controle et protection", score: 88, reason: "Caitlyn peut convertir les soins, boucliers et controles.", itemCandidates: [{ id: 6617, name: "Chant des flots", reason: "Soutient le carry." }, { id: 6616, name: "Baton des eaux", reason: "Amplifie les allies." }, { id: 3504, name: "Encensoir ardent", reason: "Soutient les attaques." }], synergies: ["Soutient le carry allie."], answers: ["Carry allie detecte."], reconsiderWhen: "Reconsidere si Caitlyn ne peut plus avancer." },
    { style: "burst", title: "Burst et fenetres courtes", score: 70, reason: "Plan secondaire contre Lux et Jinx.", itemCandidates: [{ id: 3089, name: "Coiffe de Rabadon", reason: "Concentre les degats." }, { id: 4645, name: "Flamme-ombre", reason: "Cibles fragiles." }], synergies: ["Suit le controle de Thresh."], answers: ["Backline fragile visible."], reconsiderWhen: "Reconsidere si les ennemis empilent des PV." },
  ],
};

test("populated dashboard keeps context visible and toggles match details", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(({ profileValue, liveValue, strategyValue, augmentsValue }) => {
    const internals = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        const values: Record<string, unknown> = {
          probe_client: { state: "in_game", phase: "InProgress", checkedAt: liveValue.observedAt, message: "Client League connecte." },
          connected_account: { gameName: "S A Y", tagLine: "SDN4Y", profileIconId: 29, profileIconDataUrl: "/assets/ddragon/16.13.1/champion/Seraphine.png", summonerLevel: 166 },
          sync_aram_profile: profileValue, observe_live_aram: liveValue, read_champ_select: null,
          list_aram_history: [], recommend_aram_build: { state: "available", championName: "Seraphine", itemIds: [6653, 3089, 3135], sampleGames: 8, confidence: 0.44, algorithmVersion: "personal-aram-item-frequency-v1", inventorySemantics: "unordered_late_game_inventory", caveats: [], global: null },
          champion_augment_guide: augmentsValue,
          recommend_aram_strategy: strategyValue, sync_overlay: null, preview_overlay: null,
          get_desktop_preferences: { overlayShortcut: "Ctrl+Shift+H", overlayEnabled: true },
          check_for_update: { state: "up_to_date", currentVersion: "1.0.0-beta.2", latestVersion: null, notes: null, message: "Houma.gg est a jour." },
        };
        if (command === "set_aram_playstyle") return args.style;
        return values[command] ?? null;
      },
    };
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: internals });
  }, { profileValue: profile, liveValue: live, strategyValue: strategy, augmentsValue: augments });

  const consoleErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /S A Y#SDN4Y/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plans contextuels" })).toBeVisible();
  await expect(page.getByText("Brulure et pression")).toBeVisible();

  const seraphineRow = page.getByRole("button", { name: /Seraphine/ }).first();
  await expect(seraphineRow).toHaveAttribute("aria-expanded", "false");
  await seraphineRow.click();
  await expect(seraphineRow).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".augment-tier small").first()).toHaveText("Seraphine");
  await expect(page.locator(".augment-tier--s").first()).toContainText("S");
  await expect(page.locator(".augment-tier--op").first()).toContainText("OP");

  const enemyRow = page.getByRole("button", { name: /Afficher les details de Adversaire/ });
  await enemyRow.click();
  await expect(page.getByText("JOUEUR SELECTIONNE")).toBeVisible();
  await expect(page.locator(".inspector-match").getByText("Sion / Tank")).toBeVisible();
  await expect(page.locator(".inspector-match").getByText("Aucun augment enregistre pour ce joueur.")).toBeVisible();
  await page.getByRole("button", { name: /Afficher les details de S A Y#SDN4Y/ }).click();

  const qaDir = join(tmpdir(), "houma-qa");
  mkdirSync(qaDir, { recursive: true });
  await page.screenshot({ path: join(qaDir, "dashboard-populated-top.png"), fullPage: false });
  await page.locator(".strategy-panel").screenshot({ path: join(qaDir, "dashboard-strategy-panel.png") });

  const topbarPosition = await page.locator(".desktop-topbar").evaluate((node) => getComputedStyle(node).position);
  const inspectorPosition = await page.locator(".match-inspector").evaluate((node) => getComputedStyle(node).position);
  expect({ topbarPosition, inspectorPosition }).toEqual({ topbarPosition: "sticky", inspectorPosition: "sticky" });
  await page.locator(".desktop-main").evaluate((node) => { node.scrollTo(0, 700); });
  const titlebarBottom = await page.locator(".desktop-titlebar").evaluate((node) => Math.round(node.getBoundingClientRect().bottom));
  await expect.poll(async () => page.locator(".desktop-topbar").evaluate((node) => Math.round(node.getBoundingClientRect().top))).toBe(titlebarBottom);

  await page.screenshot({ path: join(qaDir, "dashboard-populated-scrolled.png"), fullPage: false });
  await page.getByTitle("Fermer les details").click();
  await expect(seraphineRow).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("Aucune partie selectionnee")).toBeVisible();
  await page.setViewportSize({ width: 720, height: 800 });
  await expect(page.locator(".desktop-titlebar")).toBeVisible();
  await expect.poll(async () => page.locator(".desktop-nav").evaluate((node) => Math.round(node.getBoundingClientRect().width))).toBe(68);
  const responsiveOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(responsiveOverflow).toBe(false);
  expect(consoleErrors).toEqual([]);
});

test("populated overlay preview shows adaptive paths and augment affinity", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1124 });
  const preview = {
    championId: 147, itemIds: [6653, 3020, 3165], augments,
    allyChampionIds: [147, 51, 412, 79, 103], enemyChampionIds: [14, 36, 99, 222, 111],
    kills: 5, deaths: 11, assists: 43, impactScore: 82, impactRank: 1,
    buildArchetype: "Support mage", gameCreatedAt: "2026-07-13T18:00:00Z", patchVersion: "16.13",
  };
  await page.addInitScript(({ previewValue, strategyValue }) => {
    const internals = {
      metadata: { currentWindow: { label: "overlay" }, currentWebview: { label: "overlay" } },
      invoke: async (command: string) => {
        const values: Record<string, unknown> = {
          observe_live_aram: null,
          connected_account: { gameName: "S A Y", tagLine: "SDN4Y", profileIconId: 29, profileIconDataUrl: "/assets/ddragon/16.13.1/champion/Seraphine.png", summonerLevel: 166 },
          probe_client: { state: "client_ready", phase: "Lobby", checkedAt: "2026-07-14T14:08:00Z", message: "Client League connecte." },
          get_overlay_preview: previewValue,
          recommend_aram_build: { state: "available", championName: "Seraphine", itemIds: [6653, 3089, 3135], sampleGames: 8, confidence: 0.44, algorithmVersion: "personal-aram-item-frequency-v1", inventorySemantics: "unordered_late_game_inventory", caveats: [] },
          recommend_aram_strategy: strategyValue,
          get_desktop_preferences: { overlayShortcut: "Ctrl+Shift+H", overlayEnabled: true },
          check_for_update: { state: "up_to_date", currentVersion: "1.0.0-beta.2", latestVersion: null, notes: null, message: "Houma.gg est a jour." },
        };
        return values[command] ?? null;
      },
    };
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: internals });
  }, { previewValue: preview, strategyValue: strategy });
  await page.goto("/");
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent("houma-overlay-mode", { detail: "preview" })); });
  await expect(page.getByText("MODE APERCU")).toBeVisible();
  await expect(page.getByText("PLANS ADAPTATIFS")).toBeVisible();
  await expect(page.getByText("AUGMENTS JOUES")).toBeVisible();
  await expect(page.locator(".hud-augment-tier--s").first()).toHaveText("S");
  await expect(page.locator(".hud-augment-tier--op").first()).toHaveText("OP");
  await expect(page.locator(".hud-card-tier")).toHaveCount(3);
  await expect(page.locator(".hud-skill")).toContainText("W / Z");
  await expect(page.locator(".hud-scale-stage")).toHaveAttribute("data-hud-scale", "1.0000");
  await page.getByTitle("Configurer les modules").click();
  const teamsToggle = page.getByRole("checkbox", { name: "Compositions" });
  await teamsToggle.uncheck();
  await expect(page.locator(".hud-module--teams")).toHaveCount(0);
  await teamsToggle.check();
  await expect(page.locator(".hud-module--teams")).toBeVisible();
  const buildBefore = await page.locator(".hud-module--build").boundingBox();
  const buildHandle = await page.getByTitle("Deplacer Plans et objets").boundingBox();
  if (!buildBefore || !buildHandle) throw new Error("Build module drag handle is unavailable");
  await page.mouse.move(buildHandle.x + buildHandle.width / 2, buildHandle.y + buildHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(buildHandle.x + buildHandle.width / 2 + 90, buildHandle.y + buildHandle.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  const buildAfter = await page.locator(".hud-module--build").boundingBox();
  expect(buildAfter?.x).toBeGreaterThan(buildBefore.x + 80);
  expect(buildAfter?.y).toBeLessThan(buildBefore.y - 50);
  await expect.poll(async () => page.evaluate(() => window.localStorage.getItem("houma.overlay-layout.v1"))).not.toBeNull();
  await page.getByRole("button", { name: "Reinitialiser" }).click();
  await page.getByTitle("Configurer les modules").click();
  const fullHdCenters = await page.locator(".hud-card-tier").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x + node.getBoundingClientRect().width / 2)));
  expect(fullHdCenters).toEqual([610, 960, 1310]);

  await page.setViewportSize({ width: 1280, height: 764 });
  await expect(page.locator(".hud-scale-stage")).toHaveAttribute("data-hud-scale", "0.6667");
  const hdCenters = await page.locator(".hud-card-tier").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x + node.getBoundingClientRect().width / 2)));
  expect(hdCenters).toEqual([407, 640, 873]);
  await expect(page.locator(".hud-team-zone")).toBeVisible();

  await page.setViewportSize({ width: 2560, height: 1484 });
  await expect(page.locator(".hud-scale-stage")).toHaveAttribute("data-hud-scale", "1.3333");
  const qhdCenters = await page.locator(".hud-card-tier").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x + node.getBoundingClientRect().width / 2)));
  expect(qhdCenters).toEqual([813, 1280, 1747]);
  const qaDir = join(tmpdir(), "houma-qa");
  mkdirSync(qaDir, { recursive: true });
  await page.screenshot({ path: join(qaDir, "overlay-populated.png"), fullPage: false });
});
