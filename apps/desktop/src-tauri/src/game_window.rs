use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameWindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[cfg(windows)]
mod platform {
    use super::GameWindowBounds;
    use windows_sys::core::BOOL;
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, POINT, RECT},
        Graphics::Gdi::ClientToScreen,
        UI::WindowsAndMessaging::{
            EnumWindows, GetClassNameW, GetClientRect, GetWindowTextW, IsWindowVisible,
            SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
        },
    };

    #[derive(Default)]
    struct WindowSearch {
        bounds: Option<GameWindowBounds>,
    }

    pub fn league_game_window_bounds() -> Option<GameWindowBounds> {
        let mut search = WindowSearch::default();
        let search_ptr = &mut search as *mut WindowSearch;

        // EnumWindows invokes this callback synchronously and never retains the pointer.
        unsafe {
            EnumWindows(Some(visit_window), search_ptr as LPARAM);
        }
        search.bounds
    }

    /// Force l'overlay au premier plan (HWND_TOPMOST).
    ///
    /// Windows peut retirer une fenetre du rang topmost quand une autre fenetre
    /// topmost (le client de jeu par exemple) passe devant. Cette fonction est
    /// donc re-appelee a chaque cycle de poll de l'overlay (`fit_overlay_to_game`)
    /// et de la fenetre principale (`sync_overlay`) pour reasserter le rang.
    /// On n'ajoute volontairement aucun style de fenetre supplementaire ici :
    /// tout changement de fenetrage doit etre valide par un build Windows reel.
    pub fn pin_overlay_topmost(window: &tauri::WebviewWindow) -> Result<(), String> {
        let raw_window = window
            .hwnd()
            .map_err(|error| format!("ARAM overlay native handle failed: {error}"))?;
        let result = unsafe {
            SetWindowPos(
                raw_window.0 as HWND,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
        };
        if result == 0 {
            return Err(format!(
                "ARAM overlay topmost pin failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(())
    }

    unsafe extern "system" fn visit_window(window: HWND, context: LPARAM) -> BOOL {
        if IsWindowVisible(window) == 0 {
            return 1;
        }

        let title = read_window_text(window);
        let class_name = read_class_name(window);
        if !is_league_game_window(&title, &class_name) {
            return 1;
        }

        let search = &mut *(context as *mut WindowSearch);
        if let Some(bounds) = read_client_bounds(window) {
            search.bounds = Some(bounds);
            return 0;
        }
        1
    }

    unsafe fn read_window_text(window: HWND) -> String {
        let mut buffer = [0_u16; 256];
        let length = GetWindowTextW(window, buffer.as_mut_ptr(), buffer.len() as i32);
        decode_utf16(&buffer, length)
    }

    unsafe fn read_class_name(window: HWND) -> String {
        let mut buffer = [0_u16; 128];
        let length = GetClassNameW(window, buffer.as_mut_ptr(), buffer.len() as i32);
        decode_utf16(&buffer, length)
    }

    fn decode_utf16(buffer: &[u16], length: i32) -> String {
        let length = usize::try_from(length.max(0))
            .unwrap_or(0)
            .min(buffer.len());
        String::from_utf16_lossy(&buffer[..length])
    }

    unsafe fn read_client_bounds(window: HWND) -> Option<GameWindowBounds> {
        let mut client = RECT::default();
        if GetClientRect(window, &mut client) == 0 {
            return None;
        }

        let mut top_left = POINT {
            x: client.left,
            y: client.top,
        };
        let mut bottom_right = POINT {
            x: client.right,
            y: client.bottom,
        };
        if ClientToScreen(window, &mut top_left) == 0
            || ClientToScreen(window, &mut bottom_right) == 0
        {
            return None;
        }

        let width = u32::try_from(bottom_right.x - top_left.x).ok()?;
        let height = u32::try_from(bottom_right.y - top_left.y).ok()?;
        if width < 800 || height < 450 {
            return None;
        }
        Some(GameWindowBounds {
            x: top_left.x,
            y: top_left.y,
            width,
            height,
        })
    }

    fn is_league_game_window(title: &str, class_name: &str) -> bool {
        class_name.eq_ignore_ascii_case("RiotWindowClass")
            && title.to_ascii_lowercase().contains("league of legends")
    }

    #[cfg(test)]
    mod tests {
        use super::is_league_game_window;

        #[test]
        fn accepts_only_the_league_game_window() {
            assert!(is_league_game_window(
                "League of Legends (TM) Client",
                "RiotWindowClass"
            ));
            assert!(!is_league_game_window(
                "League of Legends",
                "Chrome_WidgetWin_1"
            ));
            assert!(!is_league_game_window("VALORANT", "RiotWindowClass"));
        }
    }
}

#[cfg(windows)]
pub use platform::{league_game_window_bounds, pin_overlay_topmost};

#[cfg(not(windows))]
pub fn league_game_window_bounds() -> Option<GameWindowBounds> {
    None
}

#[cfg(not(windows))]
pub fn pin_overlay_topmost(_window: &tauri::WebviewWindow) -> Result<(), String> {
    Ok(())
}
