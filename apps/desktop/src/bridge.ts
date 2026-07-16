import { invoke } from "@tauri-apps/api/core";

import type { AppUpdateStatus, AramAugment, AramHistoryEntry, AramPlaystyle, AramProfile, ChampSelectSnapshot, ClientProbe, ConnectedAccount, DesktopPreferences, LiveAramSnapshot, LiveStrategyRecommendation, LocalBuildRecommendation, OverlayPreview, OverlayViewport } from "./types";

declare global { interface Window { __TAURI_INTERNALS__?: unknown } }

export const hasDesktopBridge = () => typeof window !== "undefined" && window.__TAURI_INTERNALS__ !== undefined;

export async function probeClient(): Promise<ClientProbe> {
  if (!hasDesktopBridge()) return { state: "desktop_unavailable", phase: null, checkedAt: new Date().toISOString(), message: "Open this interface through the signed desktop application to connect to League." };
  return invoke<ClientProbe>("probe_client");
}
export async function connectedAccount(): Promise<ConnectedAccount | null> { return hasDesktopBridge() ? invoke<ConnectedAccount | null>("connected_account") : null; }
export async function syncAramProfile(): Promise<AramProfile> { return hasDesktopBridge() ? invoke<AramProfile>("sync_aram_profile") : emptyAramProfile(); }
export async function syncOverlay(active: boolean): Promise<OverlayViewport | null> { return hasDesktopBridge() ? invoke<OverlayViewport | null>("sync_overlay", { active }) : null; }
export async function fitOverlayToGame(): Promise<OverlayViewport | null> { return hasDesktopBridge() ? invoke<OverlayViewport | null>("fit_overlay_to_game") : null; }
export async function previewOverlay(): Promise<void> { if (hasDesktopBridge()) await invoke("preview_overlay"); }
export async function hideOverlayPreview(): Promise<void> { if (hasDesktopBridge()) await invoke("hide_overlay_preview"); }
export async function getOverlayPreview(): Promise<OverlayPreview | null> { return hasDesktopBridge() ? invoke<OverlayPreview | null>("get_overlay_preview") : null; }
export async function readLiveAram(): Promise<LiveAramSnapshot | null> { return hasDesktopBridge() ? invoke<LiveAramSnapshot | null>("read_live_aram") : null; }
export async function observeLiveAram(): Promise<LiveAramSnapshot | null> { return hasDesktopBridge() ? invoke<LiveAramSnapshot | null>("observe_live_aram") : null; }
export async function readChampSelect(): Promise<ChampSelectSnapshot | null> { return hasDesktopBridge() ? invoke<ChampSelectSnapshot | null>("read_champ_select") : null; }
export async function captureLiveAram(): Promise<LiveAramSnapshot> { if (!hasDesktopBridge()) throw new Error("Desktop bridge unavailable"); return invoke<LiveAramSnapshot>("capture_live_aram"); }
export async function listAramHistory(): Promise<readonly AramHistoryEntry[]> { return hasDesktopBridge() ? invoke<AramHistoryEntry[]>("list_aram_history") : []; }
export async function recommendAramBuild(championName: string): Promise<LocalBuildRecommendation> { if (!hasDesktopBridge()) return unavailableBuild(championName); return invoke<LocalBuildRecommendation>("recommend_aram_build", { championName }); }
export async function recommendAramStrategy(snapshot: LiveAramSnapshot): Promise<LiveStrategyRecommendation | null> { return hasDesktopBridge() ? invoke<LiveStrategyRecommendation>("recommend_aram_strategy", { snapshot }) : null; }
export async function championAugmentGuide(championName: string): Promise<readonly AramAugment[]> { if (!hasDesktopBridge()) return []; const guide = await invoke<AramAugment[] | null>("champion_augment_guide", { championName }); return Array.isArray(guide) ? guide : []; }
export async function setAramPlaystyle(championName: string, style: AramPlaystyle): Promise<AramPlaystyle> { return hasDesktopBridge() ? invoke<AramPlaystyle>("set_aram_playstyle", { championName, style }) : style; }
export async function getDesktopPreferences(): Promise<DesktopPreferences> { return hasDesktopBridge() ? invoke<DesktopPreferences>("get_desktop_preferences") : { overlayShortcut: "Ctrl+Shift+H", overlayEnabled: true }; }
export async function setOverlayEnabled(enabled: boolean): Promise<DesktopPreferences> { return hasDesktopBridge() ? invoke<DesktopPreferences>("set_overlay_enabled", { enabled }) : { overlayShortcut: "Ctrl+Shift+H", overlayEnabled: enabled }; }
export async function setOverlayShortcut(shortcut: DesktopPreferences["overlayShortcut"]): Promise<DesktopPreferences> { return hasDesktopBridge() ? invoke<DesktopPreferences>("set_overlay_shortcut", { shortcut }) : { overlayShortcut: shortcut, overlayEnabled: true }; }
export async function checkForUpdate(): Promise<AppUpdateStatus> { return hasDesktopBridge() ? invoke<AppUpdateStatus>("check_for_update") : { state: "unavailable", currentVersion: "1.0.0-beta.2", latestVersion: null, notes: null, message: "Les mises a jour sont disponibles dans l'application installee." }; }
export async function installUpdate(): Promise<AppUpdateStatus> { if (!hasDesktopBridge()) return checkForUpdate(); return invoke<AppUpdateStatus>("install_update"); }
export function unavailableBuild(championName: string): LocalBuildRecommendation { return { state: "insufficient_data", championName, itemIds: [], sampleGames: 0, confidence: 0, algorithmVersion: "personal-aram-item-frequency-v1", inventorySemantics: "unordered_late_game_inventory", caveats: ["At least three locally observed late-game ARAM sessions are required.", "No purchase order is inferred."], global: null }; }
export function emptyAramProfile(): AramProfile { return { syncState: "cached", syncMessage: "Open Houma.gg through the desktop application to synchronize ARAM history.", syncedAt: null, source: "local_lcu_match_history_cache", sampleGames: 0, wins: 0, winRate: 0, averageKda: 0, averageKills: 0, averageDeaths: 0, averageAssists: 0, averageDamageToChampions: 0, averageImpactScore: 0, topChampionId: null, algorithmVersion: "houma-aram-impact-v5", caveats: ["Impact Houma is a descriptive local score, not Riot's post-game mastery grade or hidden MMR.", "It adapts offense, durability, utility and a bounded match outcome component."], frequentTeammates: [], recentMatches: [] }; }
