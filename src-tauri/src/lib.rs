mod capture_ocr;
mod clipboard_shelf;
mod hotkeys_ai;
mod media_audio;
mod storage;
mod system_controls;
mod win32_overlay;

use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder,
};

struct AppState {
    storage: Arc<storage::AppStorage>,
}

fn default_settings_json(autostart_enabled: bool) -> Value {
    json!({
        "language": "ru",
        "theme": "dark",
        "accentColor": "#6E87FF",
        "scalePct": 100,
        "collapsedOpacity": 96,
        "expandedOpacity": 98,
        "autoStart": autostart_enabled,
        "hideInFullscreen": true,
        "peekOverFullscreen": false,
        "showInCaptures": false,
        "gpuAcceleration": true,
        "autoHide": false,
        "throughMode": false,
        "notchMode": false,
        "hoverOpenDelayMs": 180,
        "showSeconds": false,
        "character": "liquid",
        "characterScale": 100,
        "keepLiquidEdgeWithCharacter": true,
        "holidayMode": "off",
        "holidaySnowOnScreen": false,
        "holidayGarland": true,
        "musicPillStyle": "compact",
        "lyricsEnabled": true,
        "liveEvents": {
            "liquid_default": true,
            "clock_battery": true,
            "music": true,
            "system_load": true,
            "timer": true,
            "privacy_mic_cam": true,
            "voice_to_text": true,
            "screen_record": true,
            "download": true,
            "shelf_files": true,
            "character": true,
            "holiday": true
        },
        "clipboardLimit": 200,
        "clipboardRetentionDays": 30,
        "clipboardAutoPaste": true,
        "clipboardIgnoredApps": ["KeePassXC.exe", "1Password.exe", "Bitwarden.exe"],
        "enabledTabs": ["home", "clipboard", "shelf", "text", "chat", "note", "weather", "controls"],
        "homeShowPlayer": true,
        "homeShowVolume": true,
        "homeShowActions": true,
        "homeShowLauncher": true,
        "githubRepo": "exuupery/island",
        "ai": {
            "provider": "groq",
            "baseUrl": "https://api.groq.com/openai/v1",
            "model": "llama-3.3-70b-versatile",
            "hasKey": false,
            "proxyUrl": "",
            "webMode": "island"
        },
        "stt": {
            "provider": "groq",
            "baseUrl": "https://api.groq.com/openai/v1",
            "model": "whisper-large-v3-turbo",
            "useAiKey": true,
            "hasKey": false,
            "language": "auto",
            "autoPaste": true
        },
        "hotkeys": [
            { "id": "toggle_island", "action": "Открыть / скрыть остров", "keys": "Ctrl+Alt+I" },
            { "id": "command_bar", "action": "Командная строка", "keys": "Alt+Space" },
            { "id": "ai_chat", "action": "Чат ИИ", "keys": "Ctrl+Alt+A" },
            { "id": "voice_to_text", "action": "Голос в текст", "keys": "Ctrl+Alt+D" },
            { "id": "clipboard", "action": "История буфера", "keys": "Ctrl+Alt+V" },
            { "id": "screenshot_region", "action": "Скриншот области", "keys": "Ctrl+Alt+S" },
            { "id": "screenshot_full", "action": "Скриншот экрана", "keys": "Ctrl+Alt+Shift+S" },
            { "id": "ocr", "action": "Текст с экрана (OCR)", "keys": "Ctrl+Alt+O" },
            { "id": "qr_scan", "action": "QR-код с экрана", "keys": "Ctrl+Alt+Q" },
            { "id": "color_picker", "action": "Пипетка", "keys": "Ctrl+Alt+C" },
            { "id": "screen_record", "action": "Запись экрана", "keys": "Ctrl+Alt+R" },
            { "id": "plain_paste", "action": "Вставить чистый текст", "keys": "Ctrl+Alt+Shift+V" },
            { "id": "mic_mute", "action": "Микрофон вкл/выкл", "keys": "Ctrl+Alt+M" }
        ]
    })
}

fn default_controls_json() -> Value {
    json!({
        "wifiEnabled": true,
        "wifiSsid": "Wi-Fi",
        "wifiNetworks": [],
        "bluetoothEnabled": true,
        "bluetoothDevices": [],
        "windowsDarkTheme": true,
        "vpnConnected": false,
        "vpnProvider": "WireGuard",
        "vpnCountry": "",
        "vpnIp": "",
        "monitors": [
            { "id": "mon-1", "name": "Основной монитор", "brightness": 75, "supportsDdc": true }
        ]
    })
}

fn default_audio_json() -> Value {
    let master_vol = media_audio::get_master_volume_pct().unwrap_or(62);
    json!({
        "masterVolume": master_vol,
        "muted": false,
        "micMuted": false,
        "activeDeviceId": "dev-speakers",
        "devices": [
            { "id": "dev-speakers", "name": "Динамики", "kind": "speakers", "isDefault": true }
        ],
        "sessions": [],
        "inputDevices": [
            { "id": "mic-1", "name": "Микрофон по умолчанию", "isDefault": true }
        ],
        "selectedInputId": "mic-1"
    })
}

fn load_kv_json(storage: &storage::AppStorage, key: &str, fallback: Value) -> Value {
    if let Some(raw) = storage.get_kv(key) {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            return parsed;
        }
    }
    let _ = storage.set_kv(key, &fallback.to_string());
    fallback
}

fn merge_json(target: &mut Value, patch: &Value) {
    if let (Some(target_map), Some(patch_map)) = (target.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_map {
            target_map.insert(k.clone(), v.clone());
        }
    }
}

#[tauri::command]
fn bootstrap_app(state: State<AppState>) -> Result<Value, String> {
    let autostart = win32_overlay::get_windows_autostart();
    let mut settings = load_kv_json(&state.storage, "settings", default_settings_json(autostart));
    if let Some(obj) = settings.as_object_mut() {
        obj.insert("autoStart".into(), Value::Bool(autostart));
    }
    let _ = state.storage.set_kv("settings", &settings.to_string());

    let controls = load_kv_json(&state.storage, "system_controls", default_controls_json());
    let audio = load_kv_json(&state.storage, "audio_state", default_audio_json());
    let clipboard = state.storage.list_clipboard(200);
    let shelf = load_kv_json(&state.storage, "shelf_items_json", json!([]));
    let notes = load_kv_json(
        &state.storage,
        "note_folders_json",
        json!([{
            "id": "folder-note",
            "name": "Заметка",
            "contentHtml": "",
            "tasks": [],
            "updatedAt": chrono::Utc::now().timestamp_millis()
        }]),
    );
    let reminders = load_kv_json(&state.storage, "reminders_json", json!([]));
    let shortcuts = load_kv_json(&state.storage, "shortcuts_json", json!([]));
    let cities = load_kv_json(
        &state.storage,
        "weather_cities_json",
        json!([
            { "id": "city-moscow", "name": "Москва", "country": "RU", "lat": 55.7558, "lon": 37.6173 }
        ]),
    );
    let chat_threads = load_kv_json(&state.storage, "chat_threads_json", json!([]));

    Ok(json!({
        "settings": settings,
        "controls": controls,
        "audio": audio,
        "clipboard": clipboard,
        "shelf": shelf,
        "notes": notes,
        "reminders": reminders,
        "shortcuts": shortcuts,
        "cities": cities,
        "chatThreads": chat_threads
    }))
}

#[tauri::command]
fn update_settings(app: AppHandle, state: State<AppState>, patch: Value) -> Result<Value, String> {
    let autostart = win32_overlay::get_windows_autostart();
    let mut current = load_kv_json(&state.storage, "settings", default_settings_json(autostart));
    let prev_autostart = current.get("autoStart").and_then(|v| v.as_bool()).unwrap_or(autostart);

    merge_json(&mut current, &patch);

    if let Some(next_autostart) = patch.get("autoStart").and_then(|v| v.as_bool()) {
        if next_autostart != prev_autostart || win32_overlay::get_windows_autostart() != next_autostart {
            win32_overlay::set_windows_autostart(next_autostart)?;
        }
    }
    if let Some(show) = patch.get("showInCaptures").and_then(|v| v.as_bool()) {
        if let Some(win) = app.get_webview_window("main") {
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::set_capture_visibility(hwnd.0 as isize, show);
            }
        }
    }

    state.storage.set_kv("settings", &current.to_string())?;
    Ok(current)
}

#[tauri::command]
fn update_system_controls(state: State<AppState>, patch: Value) -> Result<Value, String> {
    let mut current = load_kv_json(&state.storage, "system_controls", default_controls_json());
    merge_json(&mut current, &patch);
    if let Some(dark) = patch.get("windowsDarkTheme").and_then(|v| v.as_bool()) {
        let _ = system_controls::set_windows_dark_theme(dark);
    }
    state.storage.set_kv("system_controls", &current.to_string())?;
    Ok(current)
}

#[tauri::command]
fn update_audio_state(state: State<AppState>, patch: Value) -> Result<Value, String> {
    let mut current = load_kv_json(&state.storage, "audio_state", default_audio_json());
    merge_json(&mut current, &patch);
    if let Some(vol) = patch.get("masterVolume").and_then(|v| v.as_u64()) {
        let _ = media_audio::set_master_volume_pct(vol as u32);
    }
    state.storage.set_kv("audio_state", &current.to_string())?;
    Ok(current)
}

#[tauri::command]
fn add_clipboard_item(state: State<AppState>, item: Value) -> Result<storage::ClipboardRecord, String> {
    let record = storage::ClipboardRecord {
        id: item
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("clip-{}", uuid::Uuid::new_v4())),
        kind: item.get("kind").and_then(|v| v.as_str()).unwrap_or("text").to_string(),
        content: item.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        preview_text: item
            .get("previewText")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        image_url: item.get("imageUrl").and_then(|v| v.as_str()).map(|s| s.to_string()),
        file_path: item.get("filePath").and_then(|v| v.as_str()).map(|s| s.to_string()),
        color_hex: item.get("colorHex").and_then(|v| v.as_str()).map(|s| s.to_string()),
        source_app: item
            .get("sourceApp")
            .and_then(|v| v.as_str())
            .unwrap_or("Island")
            .to_string(),
        pinned: item.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false),
        created_at: chrono::Utc::now().timestamp_millis(),
    };
    state.storage.insert_clipboard(&record)?;
    Ok(record)
}

#[tauri::command]
fn pin_clipboard_item(state: State<AppState>, id: String, pinned: bool) -> Result<(), String> {
    state.storage.set_clipboard_pinned(&id, pinned)
}

#[tauri::command]
fn delete_clipboard_item(state: State<AppState>, id: String) -> Result<(), String> {
    state.storage.delete_clipboard(&id)
}

#[tauri::command]
fn delete_shelf_item(state: State<AppState>, id: String) -> Result<(), String> {
    let mut list = load_kv_json(&state.storage, "shelf_items_json", json!([]));
    if let Some(arr) = list.as_array_mut() {
        arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
    }
    state.storage.set_kv("shelf_items_json", &list.to_string())
}

#[tauri::command]
fn get_phone_share_session() -> Value {
    let token = uuid::Uuid::new_v4().to_string().chars().take(10).collect::<String>();
    let ip = clipboard_shelf::get_local_lan_ip();
    let share_url = format!("http://{ip}:3000/phone/{token}");
    let svg = clipboard_shelf::generate_qr_svg(&share_url);
    json!({
        "token": token,
        "shareUrl": share_url,
        "qrDataUrl": format!("data:image/svg+xml;utf8,{}", svg.replace('#', "%23")),
        "connected": false
    })
}

#[tauri::command]
fn disconnect_phone_share() -> Result<(), String> {
    Ok(())
}

#[tauri::command]
fn save_note_folder(state: State<AppState>, folder: Value) -> Result<Value, String> {
    let mut list = load_kv_json(&state.storage, "note_folders_json", json!([]));
    let fid = folder.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if let Some(arr) = list.as_array_mut() {
        if let Some(idx) = arr.iter().position(|x| x.get("id").and_then(|v| v.as_str()) == Some(fid.as_str())) {
            arr[idx] = folder.clone();
        } else {
            arr.push(folder.clone());
        }
    }
    state.storage.set_kv("note_folders_json", &list.to_string())?;
    Ok(folder)
}

#[tauri::command]
fn delete_note_folder(state: State<AppState>, id: String) -> Result<(), String> {
    let mut list = load_kv_json(&state.storage, "note_folders_json", json!([]));
    if let Some(arr) = list.as_array_mut() {
        arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
    }
    state.storage.set_kv("note_folders_json", &list.to_string())
}

#[tauri::command]
fn create_reminder(state: State<AppState>, text: String, due_at: i64, repeat_rule: String) -> Result<Value, String> {
    let mut list = load_kv_json(&state.storage, "reminders_json", json!([]));
    let item = json!({
        "id": format!("rem-{}", uuid::Uuid::new_v4()),
        "text": text,
        "dueAt": due_at,
        "repeatRule": repeat_rule,
        "completed": false
    });
    if let Some(arr) = list.as_array_mut() {
        arr.push(item.clone());
    }
    state.storage.set_kv("reminders_json", &list.to_string())?;
    Ok(item)
}

#[tauri::command]
fn update_reminder(state: State<AppState>, id: String, patch: Value) -> Result<(), String> {
    let mut list = load_kv_json(&state.storage, "reminders_json", json!([]));
    if let Some(arr) = list.as_array_mut() {
        if let Some(target) = arr.iter_mut().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(id.as_str())) {
            merge_json(target, &patch);
        }
    }
    state.storage.set_kv("reminders_json", &list.to_string())
}

#[tauri::command]
fn delete_reminder(state: State<AppState>, id: String) -> Result<(), String> {
    let mut list = load_kv_json(&state.storage, "reminders_json", json!([]));
    if let Some(arr) = list.as_array_mut() {
        arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
    }
    state.storage.set_kv("reminders_json", &list.to_string())
}

#[tauri::command]
fn add_launcher_shortcut(state: State<AppState>, shortcut: Value) -> Result<Value, String> {
    let mut list = load_kv_json(&state.storage, "shortcuts_json", json!([]));
    let mut item = shortcut;
    if let Some(obj) = item.as_object_mut() {
        obj.insert("id".into(), Value::String(format!("sc-{}", uuid::Uuid::new_v4())));
    }
    if let Some(arr) = list.as_array_mut() {
        arr.push(item.clone());
    }
    state.storage.set_kv("shortcuts_json", &list.to_string())?;
    Ok(item)
}

#[tauri::command]
fn delete_launcher_shortcut(state: State<AppState>, id: String) -> Result<(), String> {
    let mut list = load_kv_json(&state.storage, "shortcuts_json", json!([]));
    if let Some(arr) = list.as_array_mut() {
        arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
    }
    state.storage.set_kv("shortcuts_json", &list.to_string())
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
fn get_windows_autostart() -> bool {
    win32_overlay::get_windows_autostart()
}

#[tauri::command]
fn set_windows_autostart(state: State<AppState>, enabled: bool) -> Result<(), String> {
    win32_overlay::set_windows_autostart(enabled)?;
    let mut settings = load_kv_json(&state.storage, "settings", default_settings_json(enabled));
    if let Some(obj) = settings.as_object_mut() {
        obj.insert("autoStart".into(), Value::Bool(enabled));
    }
    state.storage.set_kv("settings", &settings.to_string())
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
            bootstrap_app,
            update_settings,
            update_system_controls,
            update_audio_state,
            add_clipboard_item,
            pin_clipboard_item,
            delete_clipboard_item,
            delete_shelf_item,
            get_phone_share_session,
            disconnect_phone_share,
            save_note_folder,
            delete_note_folder,
            create_reminder,
            update_reminder,
            delete_reminder,
            add_launcher_shortcut,
            delete_launcher_shortcut,
            get_system_metrics,
            get_smtc_media,
            send_media_command,
            set_window_focus_mode,
            set_capture_visibility,
            get_windows_autostart,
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
