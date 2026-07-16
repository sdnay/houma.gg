mod advice;
mod cache;
mod commands;
mod game_window;
mod lcu;
mod live_client;
mod models;

use std::{
    fs,
    path::Path,
    sync::{atomic::AtomicBool, Mutex},
    time::Duration,
};

use cache::AramCache;
use commands::AppState;
use tauri::Manager;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        commands::handle_overlay_shortcut(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            migrate_legacy_app_data(&data_dir)?;
            let cache = AramCache::open(data_dir.join("aram-history.sqlite3"))?;
            let preferences =
                cache
                    .desktop_preferences()
                    .unwrap_or(crate::models::DesktopPreferences {
                        overlay_shortcut: "Ctrl+Shift+H".to_string(),
                        overlay_enabled: true,
                    });
            let local_http = reqwest::Client::builder()
                .danger_accept_invalid_certs(true)
                .connect_timeout(Duration::from_secs(1))
                .timeout(Duration::from_secs(2))
                .no_proxy()
                .build()?;
            let history_http = reqwest::Client::builder()
                .danger_accept_invalid_certs(true)
                .connect_timeout(Duration::from_secs(1))
                .timeout(Duration::from_secs(10))
                .no_proxy()
                .build()?;
            app.manage(AppState {
                local_http,
                history_http,
                cache: Mutex::new(cache),
                overlay_preview_open: AtomicBool::new(false),
                game_active: AtomicBool::new(false),
                overlay_enabled: AtomicBool::new(preferences.overlay_enabled),
                overlay_shortcut: Mutex::new(preferences.overlay_shortcut.clone()),
            });
            app.global_shortcut()
                .register(preferences.overlay_shortcut.as_str())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main"
                && matches!(event, tauri::WindowEvent::CloseRequested { .. })
            {
                window.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::probe_client,
            commands::connected_account,
            commands::sync_aram_profile,
            commands::sync_overlay,
            commands::fit_overlay_to_game,
            commands::preview_overlay,
            commands::hide_overlay_preview,
            commands::get_overlay_preview,
            commands::read_live_aram,
            commands::observe_live_aram,
            commands::read_champ_select,
            commands::capture_live_aram,
            commands::list_aram_history,
            commands::recommend_aram_build,
            commands::champion_augment_guide,
            commands::recommend_aram_strategy,
            commands::set_aram_playstyle,
            commands::get_desktop_preferences,
            commands::set_overlay_enabled,
            commands::set_overlay_shortcut,
            commands::check_for_update,
            commands::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("Houma.gg ARAM failed to start");
}

fn migrate_legacy_app_data(data_dir: &Path) -> std::io::Result<()> {
    let Some(parent) = data_dir.parent() else {
        return Ok(());
    };
    let legacy_dir = parent.join("com.draftlab.aram");
    if legacy_dir == data_dir || !legacy_dir.is_dir() {
        return Ok(());
    }

    for file_name in [
        "aram-history.sqlite3",
        "aram-history.sqlite3-wal",
        "aram-history.sqlite3-shm",
    ] {
        let source = legacy_dir.join(file_name);
        let destination = data_dir.join(file_name);
        if source.is_file() && !destination.exists() {
            fs::copy(source, destination)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::migrate_legacy_app_data;
    use std::{fs, time::SystemTime};

    #[test]
    fn migrates_the_legacy_cache_without_overwriting_new_data() {
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let root = std::env::temp_dir().join(format!("houma-app-data-migration-{nonce}"));
        let legacy = root.join("com.draftlab.aram");
        let current = root.join("gg.houma.aram");
        fs::create_dir_all(&legacy).expect("legacy directory");
        fs::create_dir_all(&current).expect("current directory");
        fs::write(legacy.join("aram-history.sqlite3"), b"legacy").expect("legacy cache");

        migrate_legacy_app_data(&current).expect("migration");
        assert_eq!(
            fs::read(current.join("aram-history.sqlite3")).expect("migrated cache"),
            b"legacy"
        );

        fs::write(current.join("aram-history.sqlite3"), b"current").expect("current cache");
        migrate_legacy_app_data(&current).expect("idempotent migration");
        assert_eq!(
            fs::read(current.join("aram-history.sqlite3")).expect("preserved cache"),
            b"current"
        );
        fs::remove_dir_all(root).expect("cleanup");
    }
}
