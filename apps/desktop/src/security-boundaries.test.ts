import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const rustRoot = resolve(import.meta.dirname, "../src-tauri/src");
const commands = readFileSync(resolve(rustRoot, "commands.rs"), "utf8");
const lib = readFileSync(resolve(rustRoot, "lib.rs"), "utf8");
const main = readFileSync(resolve(rustRoot, "main.rs"), "utf8");
const lcu = readFileSync(resolve(rustRoot, "lcu.rs"), "utf8");
const live = readFileSync(resolve(rustRoot, "live_client.rs"), "utf8");
const gameWindow = readFileSync(resolve(rustRoot, "game_window.rs"), "utf8");
const models = readFileSync(resolve(rustRoot, "models.rs"), "utf8");
const cache = readFileSync(resolve(rustRoot, "cache.rs"), "utf8");
const capabilities = readFileSync(resolve(import.meta.dirname, "../src-tauri/capabilities/default.json"), "utf8");
const tauriConfig = readFileSync(resolve(import.meta.dirname, "../src-tauri/tauri.conf.json"), "utf8");

describe("desktop native security boundaries", () => {
  it("allows only fixed loopback read endpoints", () => {
    expect(lcu).toContain("127.0.0.1");
    expect(lcu).toContain("/lol-gameflow/v1/gameflow-phase");
    expect(lcu).toContain("/lol-champ-select/v1/session");
    expect(lcu).toContain("/lol-match-history/v1/products/lol/");
    expect(lcu).toContain("/lol-match-history/v1/games/");
    expect(lcu).toContain("/lol-chat/v1/friends");
    expect(lcu).toContain("/lol-game-data/assets/v1/cherry-augments.json");
    expect(lcu).toContain("/lol-game-data/assets/v1/profile-icons/");
    expect(live).toContain("https://127.0.0.1:2999/liveclientdata/allgamedata");
    expect(commands).not.toMatch(/url: String|endpoint: String|path: String/);
    expect(lcu).toContain('path.starts_with("/lol-game-data/assets/ASSETS/")');
    expect(lib).toContain(".timeout(Duration::from_secs(2))");
    expect(lib).toContain(".timeout(Duration::from_secs(10))");
  });

  it("pseudonymizes recurring players before persistence", () => {
    expect(lcu).toContain("pseudonymous_identity");
    expect(models).toContain("#[serde(skip_serializing)]");
    expect(cache).toContain("identity_key text not null");
    expect(cache).not.toContain("display_name text");
  });

  it("does not expose lockfile credentials or gameplay commands to the webview", () => {
    expect(commands).not.toContain("password");
    expect(commands).not.toContain("puuid");
    expect(commands).not.toMatch(/set_rune|select_champion|accept_queue|send_input|create_lobby/);
    expect(lcu).not.toMatch(/\.post\(|\.put\(|\.patch\(|\.delete\(/);
    expect(capabilities).toContain('"core:default"');
    expect(capabilities).toContain('"core:window:allow-close"');
    expect(capabilities).toContain('"core:window:allow-minimize"');
    expect(capabilities).toContain('"overlay"');
    expect(capabilities).not.toContain("shell:");
    expect(capabilities).not.toContain("http:");
  });

  it("fits the overlay with window geometry only", () => {
    expect(commands).toContain("pub fn fit_overlay_to_game");
    expect(gameWindow).toContain("EnumWindows");
    expect(gameWindow).toContain("GetClientRect");
    expect(gameWindow).toContain("ClientToScreen");
    expect(gameWindow).toContain("RiotWindowClass");
    expect(gameWindow).toContain("SetWindowPos");
    expect(gameWindow).toContain("HWND_TOPMOST");
    expect(gameWindow).not.toMatch(/OpenProcess|ReadProcessMemory|WriteProcessMemory|VirtualAllocEx/);
    expect(gameWindow).not.toMatch(/SendInput|mouse_event|keybd_event|SetWindowsHookEx/);
  });

  it("starts with one visible window and an idle hidden overlay", () => {
    expect(main).toContain('windows_subsystem = "windows"');
    expect(lib).not.toContain("WebviewWindowBuilder::new");
    expect(commands).not.toContain("WebviewWindowBuilder::new");
    expect(lib).toContain("commands::sync_overlay");
    expect(commands).toContain("pub fn sync_overlay");
    expect(commands).toContain("pub fn preview_overlay");
    expect(commands).toContain("pub fn hide_overlay_preview");
    expect(commands).toContain("pub fn get_overlay_preview");
    expect(commands).toContain("matches.is_empty()");
    expect(commands).toContain('get_webview_window("overlay")');
    expect(tauriConfig).toContain('"label": "overlay"');
    expect(tauriConfig).toContain('"visible": false');
    expect(tauriConfig).toContain('"skipTaskbar": true');
  });
});
