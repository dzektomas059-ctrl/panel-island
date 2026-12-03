mod capture_ocr;
mod clipboard_shelf;
mod hotkeys_ai;
mod media_audio;
mod storage;
mod system_controls;
mod win32_overlay;

use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder,
};

struct AppState {
    storage: Arc<storage::AppStorage>,
}

#[tauri::command]
fn get_system_metrics() -> system_controls::WindowsSystemMetrics {
    system_controls::read_windows_metrics()
}

#[tauri::command]
fn get_smtc_media() -> Option<media_audio::SmtcMediaInfo> {
    media_audio::query_smtc_media()
}

#[tauri::command]
fn send_media_command(command: String, position_sec: Option<f64>) -> Result<(), String> {
    media_audio::send_smtc_command(&command, position_sec)
}

#[tauri::command]
fn set_window_focus_mode(app: AppHandle, allow_input: bool) {
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            win32_overlay::set_interactive_focus(hwnd.0 as isize, allow_input);
        }
    }
}

#[tauri::command]
fn set_capture_visibility(app: AppHandle, show_in_captures: bool) {
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            win32_overlay::set_capture_visibility(hwnd.0 as isize, show_in_captures);
        }
    }
}

#[tauri::command]
fn set_windows_autostart(enabled: bool) -> Result<(), String> {
    win32_overlay::set_windows_autostart(enabled)
}

#[tauri::command]
fn execute_power_action(action: String) -> Result<(), String> {
    system_controls::execute_power_command(&action)
}

#[tauri::command]
fn paste_text_to_active_window(text: String) -> Result<(), String> {
    clipboard_shelf::paste_text_via_sendinput(&text)
}

#[tauri::command]
fn save_secret_key(scope: String, api_key: String) -> Result<(), String> {
    hotkeys_ai::save_keyring_secret(&scope, &api_key)
}

#[tauri::command]
fn delete_secret_key(scope: String) -> Result<(), String> {
    hotkeys_ai::delete_keyring_secret(&scope)
}

#[tauri::command]
fn launch_target(target: String) -> Result<(), String> {
    hotkeys_ai::launch_windows_target(&target)
}

#[tauri::command]
fn open_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("index.html?window=settings".into()))
        .title("Island — Настройки")
        .inner_size(940.0, 660.0)
        .resizable(true)
        .decorations(false)
        .transparent(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn close_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn list_clipboard_records(state: State<AppState>, limit: i64) -> Vec<storage::ClipboardRecord> {
    state.storage.list_clipboard(limit)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(storage::AppStorage::open().expect("Failed to initialize SQLite storage"));

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState { storage: store })
        .setup(|app| {
            if let Some(main_win) = app.get_webview_window("main") {
                if let Ok(hwnd) = main_win.hwnd() {
                    let raw = hwnd.0 as isize;
                    win32_overlay::apply_overlay_window_styles(raw, false);
                    win32_overlay::position_top_center(raw, 940, 8);
                }
            }

            let open_item = MenuItem::with_id(app, "toggle", "Открыть / Скрыть", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Настройки", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выйти из Island", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &settings_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "toggle" => {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let visible = win.is_visible().unwrap_or(true);
                            if visible { let _ = win.hide(); } else { let _ = win.show(); }
                        }
                    }
                    "settings" => {
                        let _ = open_settings_window(app_handle.clone());
                    }
                    "quit" => app_handle.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_metrics,
            get_smtc_media,
            send_media_command,
            set_window_focus_mode,
            set_capture_visibility,
            set_windows_autostart,
            execute_power_action,
            paste_text_to_active_window,
            save_secret_key,
            delete_secret_key,
            launch_target,
            open_settings_window,
            close_settings_window,
            list_clipboard_records,
        ])
        .run(tauri::generate_context!())
        .expect("Error running Island Tauri application");
}
