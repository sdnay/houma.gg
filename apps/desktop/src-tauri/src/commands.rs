use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use chrono::{SecondsFormat, Utc};
use reqwest::Client;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri_plugin_updater::UpdaterExt;

use crate::{
    advice,
    cache::AramCache,
    game_window::{self, GameWindowBounds},
    lcu, live_client,
    models::{
        AppUpdateStatus, AramAugment, AramHistoryEntry, AramProfile, ChampSelectSnapshot,
        ClientProbe, ConnectedAccount, DesktopPreferences, LiveAramSnapshot,
        LiveStrategyRecommendation, LocalBuildRecommendation, OverlayPreview,
    },
};

pub struct AppState {
    pub local_http: Client,
    pub history_http: Client,
    pub cache: Mutex<AramCache>,
    pub overlay_preview_open: AtomicBool,
    pub game_active: AtomicBool,
    pub overlay_enabled: AtomicBool,
    pub overlay_shortcut: Mutex<String>,
}

#[tauri::command]
pub fn sync_overlay(
    active: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<GameWindowBounds>, String> {
    state.game_active.store(active, Ordering::Relaxed);
    let window = overlay_window(&app)?;
    if active && state.overlay_enabled.load(Ordering::Relaxed) {
        state.overlay_preview_open.store(false, Ordering::Relaxed);
        // Renvoie Some(bounds) si l'overlay a pu se caler sur le jeu, None si le
        // jeu est en plein ecran exclusif (non calable). La fenetre principale
        // s'en sert pour inviter au mode Sans bordure.
        show_live_overlay(&window)
    } else if state.overlay_preview_open.load(Ordering::Relaxed) {
        Ok(None)
    } else {
        set_overlay_mode(&window, "hidden")?;
        window
            .hide()
            .map_err(|error| format!("ARAM overlay could not be hidden: {error}"))?;
        Ok(None)
    }
}

#[tauri::command]
pub fn fit_overlay_to_game(app: AppHandle) -> Result<Option<GameWindowBounds>, String> {
    let window = overlay_window(&app)?;
    let Some(bounds) = fit_overlay_window(&window)? else {
        // Jeu non calable (plein ecran exclusif) : masquer plutot que re-epingler.
        // pin_overlay_topmost utilise SWP_SHOWWINDOW et re-afficherait sinon
        // l'overlay sur le bureau derriere le jeu.
        set_overlay_mode(&window, "hidden")?;
        window
            .hide()
            .map_err(|error| format!("ARAM overlay could not be hidden: {error}"))?;
        return Ok(None);
    };
    window
        .set_always_on_top(true)
        .map_err(|error| format!("ARAM overlay topmost state failed: {error}"))?;
    game_window::pin_overlay_topmost(&window)?;
    Ok(Some(bounds))
}

fn fit_overlay_window(window: &WebviewWindow) -> Result<Option<GameWindowBounds>, String> {
    let Some(bounds) = game_window::league_game_window_bounds() else {
        // Fenetre jeu introuvable = quasi toujours plein ecran exclusif.
        // Un overlay TOPMOST ne peut pas passer au-dessus du plein ecran exclusif,
        // et le forcer en fullscreen ne ferait que couvrir le bureau derriere le jeu.
        // On renvoie None : l'appelant garde l'overlay masque.
        return Ok(None);
    };

    window
        .set_fullscreen(false)
        .map_err(|error| format!("ARAM overlay fullscreen state failed: {error}"))?;
    window
        .set_position(PhysicalPosition::new(bounds.x, bounds.y))
        .map_err(|error| format!("ARAM overlay position failed: {error}"))?;
    window
        .set_size(PhysicalSize::new(bounds.width, bounds.height))
        .map_err(|error| format!("ARAM overlay size failed: {error}"))?;
    Ok(Some(bounds))
}

fn show_live_overlay(window: &WebviewWindow) -> Result<Option<GameWindowBounds>, String> {
    let Some(bounds) = fit_overlay_window(window)? else {
        // Impossible de se caler sur le jeu (plein ecran exclusif) : on masque
        // plutot que de couvrir le bureau.
        set_overlay_mode(window, "hidden")?;
        window
            .hide()
            .map_err(|error| format!("ARAM overlay could not be hidden: {error}"))?;
        return Ok(None);
    };
    window
        .set_always_on_top(true)
        .map_err(|error| format!("ARAM overlay topmost state failed: {error}"))?;
    window
        .set_focusable(false)
        .map_err(|error| format!("ARAM overlay focus state failed: {error}"))?;
    window
        .set_ignore_cursor_events(true)
        .map_err(|error| format!("ARAM overlay click-through state failed: {error}"))?;
    window
        .set_skip_taskbar(true)
        .map_err(|error| format!("ARAM overlay taskbar state failed: {error}"))?;
    set_overlay_mode(window, "live")?;
    window
        .show()
        .map_err(|error| format!("ARAM overlay could not be shown: {error}"))?;
    game_window::pin_overlay_topmost(window)?;
    Ok(Some(bounds))
}

pub fn handle_overlay_shortcut(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.overlay_preview_open.load(Ordering::Relaxed) {
        return;
    }
    let enabled = !state.overlay_enabled.fetch_xor(true, Ordering::Relaxed);
    if let Ok(cache) = state.cache.lock() {
        let _ = cache.set_overlay_enabled(enabled);
    }
    let Ok(window) = overlay_window(app) else {
        return;
    };
    if enabled && state.game_active.load(Ordering::Relaxed) {
        let _ = show_live_overlay(&window);
    } else {
        let _ = set_overlay_mode(&window, "hidden");
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn get_desktop_preferences(state: State<'_, AppState>) -> DesktopPreferences {
    DesktopPreferences {
        overlay_shortcut: state
            .overlay_shortcut
            .lock()
            .map(|value| value.clone())
            .unwrap_or_else(|_| "Ctrl+Shift+H".to_string()),
        overlay_enabled: state.overlay_enabled.load(Ordering::Relaxed),
    }
}

#[tauri::command]
pub fn set_overlay_enabled(
    enabled: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopPreferences, String> {
    state.overlay_enabled.store(enabled, Ordering::Relaxed);
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .set_overlay_enabled(enabled)?;
    let window = overlay_window(&app)?;
    if enabled && state.game_active.load(Ordering::Relaxed) {
        show_live_overlay(&window)?;
    } else if !state.overlay_preview_open.load(Ordering::Relaxed) {
        set_overlay_mode(&window, "hidden")?;
        window
            .hide()
            .map_err(|error| format!("ARAM overlay could not be hidden: {error}"))?;
    }
    Ok(get_desktop_preferences(state))
}

#[tauri::command]
pub fn set_overlay_shortcut(
    shortcut: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopPreferences, String> {
    let shortcut = allowed_shortcut(&shortcut)
        .ok_or_else(|| "Ce raccourci overlay n'est pas autorise".to_string())?;
    let mut current = state
        .overlay_shortcut
        .lock()
        .map_err(|_| "Overlay shortcut lock failed".to_string())?;
    if current.as_str() == shortcut {
        drop(current);
        return Ok(get_desktop_preferences(state));
    }
    app.global_shortcut()
        .unregister(current.as_str())
        .map_err(|error| format!("Ancien raccourci non libere: {error}"))?;
    if let Err(error) = app.global_shortcut().register(shortcut) {
        let _ = app.global_shortcut().register(current.as_str());
        return Err(format!("Raccourci deja utilise ou invalide: {error}"));
    }
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .set_overlay_shortcut(shortcut)?;
    *current = shortcut.to_string();
    drop(current);
    Ok(get_desktop_preferences(state))
}

fn allowed_shortcut(value: &str) -> Option<&'static str> {
    match value.trim() {
        "Ctrl+Shift+H" => Some("Ctrl+Shift+H"),
        "Alt+Shift+H" => Some("Alt+Shift+H"),
        "Ctrl+Alt+H" => Some("Ctrl+Alt+H"),
        "Alt+H" => Some("Alt+H"),
        _ => None,
    }
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<AppUpdateStatus, String> {
    let current_version = app.package_info().version.to_string();
    let updater = app
        .updater()
        .map_err(|error| format!("Update service initialization failed: {error}"))?;
    match updater.check().await {
        Ok(Some(update)) => Ok(AppUpdateStatus {
            state: "available",
            current_version,
            latest_version: Some(update.version),
            notes: update.body,
            message: "Une mise a jour signee Houma.gg est disponible.".to_string(),
        }),
        Ok(None) => Ok(AppUpdateStatus {
            state: "up_to_date",
            current_version,
            latest_version: None,
            notes: None,
            message: "Houma.gg est a jour.".to_string(),
        }),
        Err(error) => Ok(AppUpdateStatus {
            state: "unavailable",
            current_version,
            latest_version: None,
            notes: None,
            message: format!("Verification des mises a jour indisponible: {error}"),
        }),
    }
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<AppUpdateStatus, String> {
    let updater = app
        .updater()
        .map_err(|error| format!("Update service initialization failed: {error}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|error| format!("Update check failed: {error}"))?
    else {
        return check_for_update(app).await;
    };
    let current_version = update.current_version.clone();
    let latest_version = update.version.clone();
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| format!("Update installation failed: {error}"))?;
    Ok(AppUpdateStatus {
        state: "installed",
        current_version,
        latest_version: Some(latest_version),
        notes: None,
        message: "Mise a jour installee. Houma.gg va redemarrer.".to_string(),
    })
}

#[tauri::command]
pub fn preview_overlay(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let window = overlay_window(&app)?;
    state.overlay_preview_open.store(true, Ordering::Relaxed);
    window
        .set_ignore_cursor_events(false)
        .map_err(|error| format!("ARAM preview cursor state failed: {error}"))?;
    window
        .set_focusable(true)
        .map_err(|error| format!("ARAM preview focus state failed: {error}"))?;
    window
        .set_always_on_top(true)
        .map_err(|error| format!("ARAM preview topmost state failed: {error}"))?;
    window
        .set_fullscreen(true)
        .map_err(|error| format!("ARAM preview fullscreen state failed: {error}"))?;
    window
        .set_skip_taskbar(false)
        .map_err(|error| format!("ARAM preview taskbar state failed: {error}"))?;
    set_overlay_mode(&window, "preview")?;
    window
        .show()
        .map_err(|error| format!("ARAM preview could not be shown: {error}"))?;
    game_window::pin_overlay_topmost(&window)?;
    window
        .set_focus()
        .map_err(|error| format!("ARAM preview could not be focused: {error}"))
}

#[tauri::command]
pub fn hide_overlay_preview(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.overlay_preview_open.store(false, Ordering::Relaxed);
    let window = overlay_window(&app)?;
    window
        .set_ignore_cursor_events(false)
        .map_err(|error| format!("ARAM preview cursor state failed: {error}"))?;
    set_overlay_mode(&window, "hidden")?;
    window
        .hide()
        .map_err(|error| format!("ARAM preview could not be hidden: {error}"))?;
    window
        .set_focusable(false)
        .map_err(|error| format!("ARAM preview focus state failed: {error}"))?;
    window
        .set_fullscreen(false)
        .map_err(|error| format!("ARAM preview fullscreen state failed: {error}"))
}

fn overlay_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("overlay")
        .ok_or_else(|| "Preloaded ARAM overlay is unavailable".to_string())
}

fn set_overlay_mode(window: &WebviewWindow, mode: &str) -> Result<(), String> {
    let script = match mode {
        "preview" => {
            "window.dispatchEvent(new CustomEvent('houma-overlay-mode', { detail: 'preview' }))"
        }
        "live" => "window.dispatchEvent(new CustomEvent('houma-overlay-mode', { detail: 'live' }))",
        _ => "window.dispatchEvent(new CustomEvent('houma-overlay-mode', { detail: 'hidden' }))",
    };
    window
        .eval(script)
        .map_err(|error| format!("ARAM overlay mode could not be updated: {error}"))
}

#[tauri::command]
pub fn get_overlay_preview(state: State<'_, AppState>) -> Result<Option<OverlayPreview>, String> {
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .overlay_preview()
}

#[tauri::command]
pub async fn sync_aram_profile(state: State<'_, AppState>) -> Result<AramProfile, String> {
    let credentials = match lcu::discover_lockfile() {
        Ok(value) => value,
        Err(_) => {
            return state
                .cache
                .lock()
                .map_err(|_| "Local ARAM cache lock failed".to_string())?
                .aram_profile(
                    "cached",
                    "League client offline. Showing the last sanitized local sync.",
                )
        }
    };
    let identity_salt = state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .identity_salt()?;
    match lcu::aram_match_history(&state.history_http, &credentials, 40, &identity_salt).await {
        Ok(matches) if matches.is_empty() => state
            .cache
            .lock()
            .map_err(|_| "Local ARAM cache lock failed".to_string())?
            .aram_profile(
                "cached",
                "League returned no ARAM match. Showing the last sanitized local sync.",
            ),
        Ok(matches) => {
            let cache = state
                .cache
                .lock()
                .map_err(|_| "Local ARAM cache lock failed".to_string())?;
            cache.upsert_completed_matches(&matches)?;
            cache.aram_profile_with_matches(
                "synced",
                format!("{} ARAM matches synchronized locally.", matches.len()),
                matches,
            )
        }
        Err(message) => state
            .cache
            .lock()
            .map_err(|_| "Local ARAM cache lock failed".to_string())?
            .aram_profile("cached", message),
    }
}

#[tauri::command]
pub async fn connected_account(
    state: State<'_, AppState>,
) -> Result<Option<ConnectedAccount>, String> {
    let credentials = match lcu::discover_lockfile() {
        Ok(value) => value,
        Err(_) => return Ok(None),
    };
    lcu::current_account(&state.local_http, &credentials)
        .await
        .map(Some)
}

#[tauri::command]
pub async fn probe_client(state: State<'_, AppState>) -> Result<ClientProbe, String> {
    let checked_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let credentials = match lcu::discover_lockfile() {
        Ok(value) => value,
        Err(message) => {
            return Ok(ClientProbe {
                state: "client_offline",
                phase: None,
                checked_at,
                message,
            })
        }
    };
    match lcu::gameflow_phase(&state.local_http, &credentials).await {
        Ok(phase) => {
            let in_game = phase == "InProgress";
            Ok(ClientProbe {
                state: if in_game { "in_game" } else { "client_ready" },
                phase: Some(phase),
                checked_at,
                message: "League client connected through a local read-only endpoint.".to_string(),
            })
        }
        Err(message) => Ok(ClientProbe {
            state: "error",
            phase: None,
            checked_at,
            message,
        }),
    }
}

#[tauri::command]
pub async fn read_live_aram(
    state: State<'_, AppState>,
) -> Result<Option<LiveAramSnapshot>, String> {
    live_client::read_live_aram(&state.local_http).await
}

#[tauri::command]
pub async fn observe_live_aram(
    state: State<'_, AppState>,
) -> Result<Option<LiveAramSnapshot>, String> {
    let snapshot = live_client::read_live_aram(&state.local_http).await?;
    if let Some(value) = &snapshot {
        state
            .cache
            .lock()
            .map_err(|_| "Local ARAM cache lock failed".to_string())?
            .upsert(value)?;
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn read_champ_select(
    state: State<'_, AppState>,
) -> Result<Option<ChampSelectSnapshot>, String> {
    let credentials = match lcu::discover_lockfile() {
        Ok(value) => value,
        Err(_) => return Ok(None),
    };
    lcu::champ_select_snapshot(&state.local_http, &credentials).await
}

#[tauri::command]
pub async fn capture_live_aram(state: State<'_, AppState>) -> Result<LiveAramSnapshot, String> {
    let snapshot = live_client::read_live_aram(&state.local_http)
        .await?
        .ok_or_else(|| "No active ARAM game is available through Live Client Data".to_string())?;
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .upsert(&snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
pub fn list_aram_history(state: State<'_, AppState>) -> Result<Vec<AramHistoryEntry>, String> {
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .list(100)
}

#[tauri::command]
pub fn recommend_aram_build(
    champion_name: String,
    state: State<'_, AppState>,
) -> Result<LocalBuildRecommendation, String> {
    if champion_name.trim().is_empty() || champion_name.len() > 80 {
        return Err("Champion name is invalid".to_string());
    }
    let mut recommendation = state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .recommend(&champion_name)?;
    advice::attach_global_build(&mut recommendation);
    Ok(recommendation)
}

#[tauri::command]
pub fn champion_augment_guide(
    champion_name: String,
    state: State<'_, AppState>,
) -> Result<Vec<AramAugment>, String> {
    if champion_name.trim().is_empty() || champion_name.len() > 80 {
        return Err("Champion name is invalid".to_string());
    }
    let style = state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .playstyle(&champion_name)?;
    Ok(advice::champion_augment_guide(&champion_name, &style, 200))
}

#[tauri::command]
pub fn recommend_aram_strategy(
    snapshot: LiveAramSnapshot,
    state: State<'_, AppState>,
) -> Result<LiveStrategyRecommendation, String> {
    if snapshot.champion_name.trim().is_empty() || snapshot.champion_name.len() > 80 {
        return Err("Champion name is invalid".to_string());
    }
    let preferred_style = state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .playstyle(&snapshot.champion_name)?;
    Ok(advice::recommend_live_strategy(&snapshot, &preferred_style))
}

#[tauri::command]
pub fn set_aram_playstyle(
    champion_name: String,
    style: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if champion_name.trim().is_empty() || champion_name.len() > 80 {
        return Err("Champion name is invalid".to_string());
    }
    state
        .cache
        .lock()
        .map_err(|_| "Local ARAM cache lock failed".to_string())?
        .set_playstyle(&champion_name, &style)
}
