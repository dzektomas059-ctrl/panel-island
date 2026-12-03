#![recursion_limit = "256"]

mod capture_ocr;
mod clipboard_shelf;
mod hotkeys_ai;
mod media_audio;
mod storage;
mod system_controls;
mod win32_overlay;

use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};

#[derive(Clone)]
struct OverlayHitState {
    expanded: bool,
    modal_open: bool,
    selection_active: bool,
    through_mode: bool,
    has_live_card: bool,
    collapsed_width: f64,
    collapsed_height: f64,
    scale_pct: f64,
    hide_in_fullscreen: bool,
    peek_over_fullscreen: bool,
    last_win_w: i32,
    last_win_h: i32,
}

impl Default for OverlayHitState {
    fn default() -> Self {
        Self {
            expanded: false,
            modal_open: false,
            selection_active: false,
            through_mode: false,
            has_live_card: false,
            collapsed_width: 240.0,
            collapsed_height: 42.0,
            scale_pct: 100.0,
            hide_in_fullscreen: true,
            peek_over_fullscreen: false,
            last_win_w: 300,
            last_win_h: 96,
        }
    }
}

fn desired_overlay_window_size(ov: &OverlayHitState) -> (i32, i32) {
    let s = (ov.scale_pct / 100.0).clamp(0.7, 1.5);
    if ov.modal_open {
        (860, 540)
    } else if ov.expanded {
        ((850.0 * s).ceil() as i32, (496.0 * s).ceil() as i32)
    } else if ov.has_live_card {
        (
            ((ov.collapsed_width.max(470.0) + 56.0) * s).ceil() as i32,
            (196.0 * s).ceil() as i32,
        )
    } else {
        (
            ((ov.collapsed_width + 56.0).clamp(300.0, 520.0) * s).ceil() as i32,
            ((ov.collapsed_height + 54.0).max(96.0) * s).ceil() as i32,
        )
    }
}

struct AppState {
    storage: Arc<storage::AppStorage>,
    phone_share: Arc<Mutex<Option<clipboard_shelf::PhoneShareState>>>,
    voice: Arc<media_audio::VoiceRecorderState>,
    overlay: Arc<Mutex<OverlayHitState>>,
    metrics_cache: Arc<tokio::sync::RwLock<system_controls::WindowsSystemMetrics>>,
    media_cache: Arc<tokio::sync::RwLock<media_audio::MediaSnapshotEnvelope>>,
    external_media: Arc<media_audio::ExternalMediaHub>,
    preferred_media_id: Arc<tokio::sync::RwLock<Option<String>>>,
    resize_gen: Arc<AtomicU64>,
}

async fn run_blocking_timeout<T, F>(timeout_ms: u64, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    match tokio::time::timeout(
        std::time::Duration::from_millis(timeout_ms),
        tokio::task::spawn_blocking(f),
    )
    .await
    {
        Ok(Ok(res)) => res,
        Ok(Err(join_err)) => Err(join_err.to_string()),
        Err(_) => Err("Операция превысила таймаут".to_string()),
    }
}

fn default_settings_json(autostart_enabled: bool) -> Value {
    let has_ai = hotkeys_ai::load_keyring_secret("ai").is_some();
    let has_stt = hotkeys_ai::load_keyring_secret("stt").is_some();
    let live_events = json!({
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
    });
    let enabled_tabs = json!(["home", "clipboard", "shelf", "text", "chat", "note", "weather", "controls"]);
    let ignored_apps = json!(["KeePassXC.exe", "1Password.exe", "Bitwarden.exe"]);
    let ai_cfg = json!({
        "provider": "groq",
        "baseUrl": "https://api.groq.com/openai/v1",
        "model": "llama-3.3-70b-versatile",
        "hasKey": has_ai,
        "proxyUrl": "",
        "webMode": "island"
    });
    let stt_cfg = json!({
        "provider": "groq",
        "baseUrl": "https://api.groq.com/openai/v1",
        "model": "whisper-large-v3-turbo",
        "useAiKey": true,
        "hasKey": has_stt,
        "language": "auto",
        "autoPaste": true
    });
    let hotkeys = json!([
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
    ]);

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
        "showInCaptures": true,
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
        "liveEvents": live_events,
        "clipboardLimit": 200,
        "clipboardRetentionDays": 30,
        "clipboardAutoPaste": true,
        "clipboardIgnoredApps": ignored_apps,
        "enabledTabs": enabled_tabs,
        "homeShowPlayer": true,
        "homeShowVolume": true,
        "homeShowActions": true,
        "homeShowLauncher": true,
        "githubRepo": "exuupery/island",
        "ai": ai_cfg,
        "stt": stt_cfg,
        "hotkeys": hotkeys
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

/// One-time migration on existing SQLite DBs so `showInCaptures` defaults to `true`
/// instead of carrying over `false` from older versions.
fn load_and_migrate_settings(storage: &storage::AppStorage, autostart: bool) -> Value {
    let mut settings = load_kv_json(storage, "settings", default_settings_json(autostart));
    if storage.get_kv("migrated_show_captures_v2").as_deref() != Some("1") {
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("showInCaptures".into(), Value::Bool(true));
        }
        let _ = storage.set_kv("settings", &settings.to_string());
        let _ = storage.set_kv("migrated_show_captures_v2", "1");
    }
    settings
}

fn merge_json(target: &mut Value, patch: &Value) {
    if let (Some(target_map), Some(patch_map)) = (target.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_map {
            if v.is_object() {
                if let Some(existing) = target_map.get_mut(k) {
                    if existing.is_object() {
                        merge_json(existing, v);
                        continue;
                    }
                }
            }
            target_map.insert(k.clone(), v.clone());
        }
    }
}

fn get_phone_server_port(phone_share: &Arc<Mutex<Option<clipboard_shelf::PhoneShareState>>>) -> u16 {
    if let Ok(guard) = phone_share.lock() {
        if let Some(ref st) = *guard {
            return st.port.lock().map(|p| *p).unwrap_or(0);
        }
    }
    0
}

fn register_hotkeys_from_settings(app: &AppHandle, settings: &Value) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let Some(list) = settings.get("hotkeys").and_then(|v| v.as_array()) else {
        return;
    };
    for entry in list {
        let Some(id) = entry.get("id").and_then(|v| v.as_str()) else { continue; };
        let Some(keys) = entry.get("keys").and_then(|v| v.as_str()) else { continue; };
        let norm = hotkeys_ai::normalize_shortcut_str(keys);
        if norm.is_empty() {
            continue;
        }
        let action_id = id.to_string();
        let _ = manager.on_shortcut(norm.as_str(), move |app_h, _sc, ev| {
            if ev.state == ShortcutState::Pressed {
                let _ = app_h.emit("island://hotkey", json!({ "id": action_id }));
            }
        });
    }
}

#[tauri::command]
async fn bootstrap_app(state: State<'_, AppState>) -> Result<Value, String> {
    let storage = state.storage.clone();
    let phone_share = state.phone_share.clone();
    run_blocking_timeout(2000, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let mut settings = load_and_migrate_settings(&storage, autostart);
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("autoStart".into(), Value::Bool(autostart));
            if let Some(ai_obj) = obj.get_mut("ai").and_then(|v| v.as_object_mut()) {
                ai_obj.insert("hasKey".into(), Value::Bool(hotkeys_ai::load_keyring_secret("ai").is_some()));
            }
            if let Some(stt_obj) = obj.get_mut("stt").and_then(|v| v.as_object_mut()) {
                stt_obj.insert("hasKey".into(), Value::Bool(hotkeys_ai::load_keyring_secret("stt").is_some()));
            }
        }
        let _ = storage.set_kv("settings", &settings.to_string());

        let controls = load_kv_json(&storage, "system_controls", default_controls_json());
        let mut audio = load_kv_json(&storage, "audio_state", default_audio_json());
        if let Ok(live_vol) = media_audio::get_master_volume_pct() {
            if let Some(obj) = audio.as_object_mut() {
                obj.insert("masterVolume".into(), Value::Number(live_vol.into()));
            }
        }
        let clip_limit = settings
            .get("clipboardLimit")
            .and_then(|v| v.as_i64())
            .unwrap_or(200);
        let clipboard = storage.list_clipboard(clip_limit);
        let port = get_phone_server_port(&phone_share);
        let shelf: Vec<Value> = storage
            .list_shelf_items()
            .iter()
            .map(|r| clipboard_shelf::shelf_record_to_json(r, port))
            .collect();
        let notes = load_kv_json(&storage, "note_folders_json", json!([]));
        let reminders = load_kv_json(&storage, "reminders_json", json!([]));
        let shortcuts = load_kv_json(&storage, "shortcuts_json", json!([]));
        let cities = storage.list_weather_cities();
        let chat_threads = storage.list_chat_threads();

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
    })
    .await
}

#[tauri::command]
async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: Value,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let overlay = state.overlay.clone();
    let patch_c = patch.clone();
    let app_c = app.clone();

    let updated = run_blocking_timeout(1800, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let mut current = load_and_migrate_settings(&storage, autostart);
        let prev_autostart = current.get("autoStart").and_then(|v| v.as_bool()).unwrap_or(autostart);

        merge_json(&mut current, &patch_c);

        if let Some(next_autostart) = patch_c.get("autoStart").and_then(|v| v.as_bool()) {
            if next_autostart != prev_autostart || win32_overlay::get_windows_autostart() != next_autostart {
                win32_overlay::set_windows_autostart(next_autostart)?;
            }
        }
        if let Ok(mut ov) = overlay.lock() {
            if let Some(v) = current.get("throughMode").and_then(|x| x.as_bool()) {
                ov.through_mode = v;
            }
            if let Some(v) = current.get("scalePct").and_then(|x| x.as_f64()) {
                ov.scale_pct = v;
            }
            if let Some(v) = current.get("hideInFullscreen").and_then(|x| x.as_bool()) {
                ov.hide_in_fullscreen = v;
            }
            if let Some(v) = current.get("peekOverFullscreen").and_then(|x| x.as_bool()) {
                ov.peek_over_fullscreen = v;
            }
        }
        storage.set_kv("settings", &current.to_string())?;
        Ok(current)
    })
    .await?;

    if let Some(show) = patch.get("showInCaptures").and_then(|v| v.as_bool()) {
        let app_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_main.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::set_capture_visibility(hwnd.0 as isize, show);
                }
            }
        });
    }
    if patch.get("hotkeys").is_some() {
        let app_hk = app.clone();
        let upd_hk = updated.clone();
        let _ = app.run_on_main_thread(move || {
            register_hotkeys_from_settings(&app_hk, &upd_hk);
        });
    }

    let _ = app_c.emit("island://settings-updated", &updated);
    Ok(updated)
}

#[tauri::command]
async fn update_system_controls(state: State<'_, AppState>, patch: Value) -> Result<Value, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(2000, move || {
        let mut current = load_kv_json(&storage, "system_controls", default_controls_json());
        merge_json(&mut current, &patch);
        if let Some(dark) = patch.get("windowsDarkTheme").and_then(|v| v.as_bool()) {
            let _ = system_controls::set_windows_dark_theme(dark);
        }
        if let Some(monitors) = patch.get("monitors").and_then(|v| v.as_array()) {
            for (idx, m) in monitors.iter().enumerate() {
                if let Some(b) = m.get("brightness").and_then(|v| v.as_u64()) {
                    let _ = system_controls::set_monitor_ddc_brightness(idx, b as u32);
                }
            }
        }
        storage.set_kv("system_controls", &current.to_string())?;
        Ok(current)
    })
    .await
}

#[tauri::command]
async fn update_audio_state(state: State<'_, AppState>, patch: Value) -> Result<Value, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut current = load_kv_json(&storage, "audio_state", default_audio_json());
        merge_json(&mut current, &patch);
        if let Some(muted) = patch.get("muted").and_then(|v| v.as_bool()) {
            if muted {
                let _ = media_audio::set_master_volume_pct(0);
            } else if let Some(vol) = current.get("masterVolume").and_then(|v| v.as_u64()) {
                let _ = media_audio::set_master_volume_pct(vol as u32);
            }
        } else if let Some(vol) = patch.get("masterVolume").and_then(|v| v.as_u64()) {
            let _ = media_audio::set_master_volume_pct(vol as u32);
        }
        storage.set_kv("audio_state", &current.to_string())?;
        Ok(current)
    })
    .await
}

#[tauri::command]
async fn add_clipboard_item(
    state: State<'_, AppState>,
    item: Value,
) -> Result<storage::ClipboardRecord, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let record = storage::ClipboardRecord {
            id: item
                .get("id")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("clip-{}", &uuid::Uuid::new_v4().to_string()[..8])),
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
        storage.insert_clipboard(&record)?;
        Ok(record)
    })
    .await
}

#[tauri::command]
async fn pin_clipboard_item(state: State<'_, AppState>, id: String, pinned: bool) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || storage.set_clipboard_pinned(&id, pinned)).await
}

#[tauri::command]
async fn delete_clipboard_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || storage.delete_clipboard(&id)).await
}

#[tauri::command]
async fn read_system_clipboard_text() -> Result<Option<String>, String> {
    run_blocking_timeout(1200, || Ok(clipboard_shelf::read_clipboard_text_win32())).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadFileInput {
    name: String,
    mime_type: Option<String>,
    bytes_base64: String,
}

#[tauri::command]
async fn upload_shelf_files(
    app: AppHandle,
    state: State<'_, AppState>,
    files: Vec<UploadFileInput>,
    source: Option<String>,
) -> Result<Vec<Value>, String> {
    let storage = state.storage.clone();
    let phone_share = state.phone_share.clone();
    let created = run_blocking_timeout(2000, move || {
        use base64::Engine;
        let src = if source.as_deref() == Some("phone") { "phone" } else { "pc" };
        let port = get_phone_server_port(&phone_share);
        let shelf_dir = storage.data_dir.join("shelf");
        let mut created = Vec::new();

        for f in files {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(f.bytes_base64.trim())
                .map_err(|e| e.to_string())?;
            let base_name = std::path::Path::new(&f.name)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("file.bin")
                .to_string();
            let now = chrono::Utc::now().timestamp_millis();
            let target = shelf_dir.join(format!("{now}_{base_name}"));
            std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;

            let ext = std::path::Path::new(&base_name)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("FILE")
                .to_uppercase();
            let mime = f
                .mime_type
                .filter(|m| !m.trim().is_empty())
                .unwrap_or_else(|| clipboard_shelf::guess_mime_from_ext(&ext).to_string());
            let id = format!("shelf-{}", &uuid::Uuid::new_v4().to_string()[..8]);
            let rec = storage::ShelfRecord {
                id,
                name: base_name,
                size_bytes: bytes.len() as i64,
                mime_type: mime,
                ext,
                source: src.to_string(),
                stored_path: target.display().to_string(),
                created_at: now,
            };
            storage.insert_shelf_item(&rec)?;
            created.push(clipboard_shelf::shelf_record_to_json(&rec, port));
        }

        if !created.is_empty() {
            let _ = app.emit("island://shelf-added", json!({ "source": src, "items": created }));
        }
        Ok(created)
    })
    .await?;
    Ok(created)
}

#[tauri::command]
async fn delete_shelf_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || storage.delete_shelf_item(&id)).await
}

#[tauri::command]
async fn get_phone_share_session(state: State<'_, AppState>) -> Result<Value, String> {
    let phone_share = state.phone_share.clone();
    run_blocking_timeout(1500, move || {
        let guard = phone_share.lock().ok();
        if let Some(Some(ps)) = guard.as_deref() {
            let token = ps.token.lock().map(|g| g.clone()).unwrap_or_default();
            let connected = ps.connected.lock().map(|g| *g).unwrap_or(false);
            let port = ps.port.lock().map(|g| *g).unwrap_or(0);
            let ip = clipboard_shelf::get_local_lan_ip();
            let share_url = if port > 0 {
                format!("http://{ip}:{port}/phone/{token}")
            } else {
                format!("http://{ip}:47921/phone/{token}")
            };
            let svg = clipboard_shelf::generate_qr_svg(&share_url);
            return Ok(json!({
                "token": token,
                "shareUrl": share_url,
                "qrDataUrl": format!("data:image/svg+xml;utf8,{}", svg.replace('#', "%23")),
                "connected": connected
            }));
        }
        let token = uuid::Uuid::new_v4()
            .to_string()
            .replace('-', "")
            .chars()
            .take(12)
            .collect::<String>();
        let ip = clipboard_shelf::get_local_lan_ip();
        let share_url = format!("http://{ip}:47921/phone/{token}");
        let svg = clipboard_shelf::generate_qr_svg(&share_url);
        Ok(json!({
            "token": token,
            "shareUrl": share_url,
            "qrDataUrl": format!("data:image/svg+xml;utf8,{}", svg.replace('#', "%23")),
            "connected": false
        }))
    })
    .await
}

#[tauri::command]
async fn disconnect_phone_share(state: State<'_, AppState>) -> Result<(), String> {
    let phone_share = state.phone_share.clone();
    run_blocking_timeout(1200, move || {
        if let Ok(guard) = phone_share.lock() {
            if let Some(ref ps) = *guard {
                if let Ok(mut tok) = ps.token.lock() {
                    *tok = uuid::Uuid::new_v4().to_string().replace('-', "").chars().take(12).collect();
                }
                if let Ok(mut conn) = ps.connected.lock() {
                    *conn = false;
                }
            }
        }
        Ok(())
    })
    .await
}

#[tauri::command]
async fn save_note_folder(state: State<'_, AppState>, folder: Value) -> Result<Value, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "note_folders_json", json!([]));
        let fid = folder.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if let Some(arr) = list.as_array_mut() {
            if let Some(idx) = arr.iter().position(|x| x.get("id").and_then(|v| v.as_str()) == Some(fid.as_str())) {
                arr[idx] = folder.clone();
            } else {
                arr.push(folder.clone());
            }
        }
        storage.set_kv("note_folders_json", &list.to_string())?;
        Ok(folder)
    })
    .await
}

#[tauri::command]
async fn delete_note_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "note_folders_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
        }
        storage.set_kv("note_folders_json", &list.to_string())
    })
    .await
}

#[tauri::command]
async fn create_reminder(
    state: State<'_, AppState>,
    text: String,
    due_at: i64,
    repeat_rule: String,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "reminders_json", json!([]));
        let item = json!({
            "id": format!("rem-{}", &uuid::Uuid::new_v4().to_string()[..8]),
            "text": text,
            "dueAt": due_at,
            "repeatRule": repeat_rule,
            "completed": false
        });
        if let Some(arr) = list.as_array_mut() {
            arr.push(item.clone());
        }
        storage.set_kv("reminders_json", &list.to_string())?;
        Ok(item)
    })
    .await
}

#[tauri::command]
async fn update_reminder(state: State<'_, AppState>, id: String, patch: Value) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "reminders_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            if let Some(target) = arr.iter_mut().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(id.as_str())) {
                merge_json(target, &patch);
            }
        }
        storage.set_kv("reminders_json", &list.to_string())
    })
    .await
}

#[tauri::command]
async fn delete_reminder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "reminders_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
        }
        storage.set_kv("reminders_json", &list.to_string())
    })
    .await
}

#[tauri::command]
async fn add_launcher_shortcut(state: State<'_, AppState>, shortcut: Value) -> Result<Value, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "shortcuts_json", json!([]));
        let mut item = shortcut;
        if let Some(obj) = item.as_object_mut() {
            obj.insert("id".into(), Value::String(format!("sc-{}", &uuid::Uuid::new_v4().to_string()[..6])));
        }
        if let Some(arr) = list.as_array_mut() {
            arr.push(item.clone());
        }
        storage.set_kv("shortcuts_json", &list.to_string())?;
        Ok(item)
    })
    .await
}

#[tauri::command]
async fn delete_launcher_shortcut(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "shortcuts_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
        }
        storage.set_kv("shortcuts_json", &list.to_string())
    })
    .await
}

#[tauri::command]
async fn search_weather_cities(q: String) -> Result<Vec<storage::WeatherCityRecord>, String> {
    hotkeys_ai::search_weather_cities(&q).await
}

#[tauri::command]
async fn add_weather_city(
    state: State<'_, AppState>,
    city: storage::WeatherCityRecord,
) -> Result<storage::WeatherCityRecord, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        storage.upsert_weather_city(&city)?;
        Ok(city)
    })
    .await
}

#[tauri::command]
async fn remove_weather_city(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || storage.delete_weather_city(&id)).await
}

#[tauri::command]
async fn get_weather_forecast(city: storage::WeatherCityRecord) -> Result<Value, String> {
    hotkeys_ai::fetch_weather_forecast(city).await
}

#[tauri::command]
async fn get_lyrics(artist: String, title: String) -> Value {
    hotkeys_ai::fetch_lyrics(&artist, &title).await
}

#[tauri::command]
async fn test_ai_connection(provider: String, base_url: String) -> Value {
    hotkeys_ai::test_ai_connection(&provider, &base_url).await
}

#[tauri::command]
async fn stream_ai_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    request_id: String,
    thread_id: Option<String>,
    title: Option<String>,
    messages: Vec<Value>,
) -> Result<(), String> {
    let storage = state.storage.clone();
    let messages_c = messages.clone();
    let (provider, base_url, model) = run_blocking_timeout(1500, move || {
        let settings = load_kv_json(&storage, "settings", default_settings_json(false));
        let provider = settings["ai"]["provider"].as_str().unwrap_or("groq").to_string();
        let base_url = settings["ai"]["baseUrl"]
            .as_str()
            .unwrap_or("https://api.groq.com/openai/v1")
            .to_string();
        let model = settings["ai"]["model"]
            .as_str()
            .unwrap_or("llama-3.3-70b-versatile")
            .to_string();

        if let Some(tid) = thread_id {
            let now = chrono::Utc::now().timestamp_millis();
            let _ = storage.upsert_chat_thread(
                &tid,
                title.as_deref().unwrap_or("Диалог"),
                &serde_json::to_string(&messages_c).unwrap_or_else(|_| "[]".into()),
                now,
            );
        }
        Ok((provider, base_url, model))
    })
    .await?;

    tauri::async_runtime::spawn(async move {
        hotkeys_ai::stream_ai_chat(&app, &request_id, &provider, &base_url, &model, messages).await;
    });
    Ok(())
}

#[tauri::command]
async fn save_chat_thread(state: State<'_, AppState>, thread: Value) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        let id = thread.get("id").and_then(|v| v.as_str()).unwrap_or("thread-1");
        let title = thread.get("title").and_then(|v| v.as_str()).unwrap_or("Новый чат");
        let msgs = serde_json::to_string(thread.get("messages").unwrap_or(&json!([])))
            .map_err(|e| e.to_string())?;
        let updated_at = thread
            .get("updatedAt")
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| chrono::Utc::now().timestamp_millis());
        storage.upsert_chat_thread(id, title, &msgs, updated_at)
    })
    .await
}

#[tauri::command]
async fn check_updates(repo: String) -> Value {
    hotkeys_ai::check_github_updates(&repo).await
}

#[tauri::command]
async fn start_voice_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let voice = state.voice.clone();
    run_blocking_timeout(2000, move || media_audio::start_cpal_capture(&voice, app)).await
}

#[tauri::command]
async fn stop_voice_capture(state: State<'_, AppState>, cancel: bool) -> Result<Option<String>, String> {
    let voice = state.voice.clone();
    run_blocking_timeout(2000, move || media_audio::stop_cpal_capture_to_wav_base64(&voice, cancel)).await
}

#[tauri::command]
async fn transcribe_audio(
    state: State<'_, AppState>,
    audio_base64: String,
    mime_type: Option<String>,
) -> Result<Value, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|e| e.to_string())?;
    let storage = state.storage.clone();
    let (provider, base_url, model, language, use_ai_key) = run_blocking_timeout(1500, move || {
        let settings = load_kv_json(&storage, "settings", default_settings_json(false));
        Ok((
            settings["stt"]["provider"].as_str().unwrap_or("groq").to_string(),
            settings["stt"]["baseUrl"]
                .as_str()
                .unwrap_or("https://api.groq.com/openai/v1")
                .to_string(),
            settings["stt"]["model"]
                .as_str()
                .unwrap_or("whisper-large-v3-turbo")
                .to_string(),
            settings["stt"]["language"].as_str().unwrap_or("auto").to_string(),
            settings["stt"]["useAiKey"].as_bool().unwrap_or(true),
        ))
    })
    .await?;
    let mime = mime_type.unwrap_or_else(|| "audio/wav".to_string());

    match hotkeys_ai::transcribe_audio_api(&provider, &base_url, &model, &language, use_ai_key, bytes, &mime).await {
        Ok(text) => Ok(json!({ "ok": true, "text": text })),
        Err(err) => Ok(json!({ "ok": false, "error": err })),
    }
}

#[tauri::command]
async fn capture_fullscreen(state: State<'_, AppState>) -> Result<capture_ocr::CaptureResult, String> {
    let out = state
        .storage
        .data_dir
        .join("captures")
        .join(format!("full_{}.png", chrono::Utc::now().timestamp_millis()));
    run_blocking_timeout(2000, move || capture_ocr::capture_fullscreen_gdi(&out)).await
}

#[tauri::command]
async fn capture_screen_region(
    state: State<'_, AppState>,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<capture_ocr::CaptureResult, String> {
    let out = state
        .storage
        .data_dir
        .join("captures")
        .join(format!("region_{}.png", chrono::Utc::now().timestamp_millis()));
    run_blocking_timeout(2000, move || capture_ocr::capture_region_gdi(x, y, width, height, &out)).await
}

#[tauri::command]
async fn ocr_screen_region(
    state: State<'_, AppState>,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<String, String> {
    let out = state
        .storage
        .data_dir
        .join("captures")
        .join(format!("ocr_{}.png", chrono::Utc::now().timestamp_millis()));
    run_blocking_timeout(2000, move || {
        capture_ocr::capture_region_gdi(x, y, width, height, &out)?;
        let bytes = std::fs::read(&out).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&out);
        capture_ocr::run_windows_ocr(&bytes)
    })
    .await
}

#[tauri::command]
async fn scan_qr_screen_region(
    state: State<'_, AppState>,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<String, String> {
    let out = state
        .storage
        .data_dir
        .join("captures")
        .join(format!("qr_{}.png", chrono::Utc::now().timestamp_millis()));
    run_blocking_timeout(2000, move || {
        capture_ocr::capture_region_gdi(x, y, width, height, &out)?;
        let bytes = std::fs::read(&out).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&out);
        capture_ocr::decode_qr_from_png(&bytes)
    })
    .await
}

#[tauri::command]
async fn pick_screen_color(x: i32, y: i32) -> Result<capture_ocr::ColorPickResult, String> {
    run_blocking_timeout(1200, move || capture_ocr::pick_pixel_color_gdi(x, y)).await
}

#[tauri::command]
async fn set_selection_fullscreen(app: AppHandle, state: State<'_, AppState>, active: bool) -> Result<(), String> {
    let (norm_w, norm_h) = if let Ok(mut ov) = state.overlay.lock() {
        ov.selection_active = active;
        desired_overlay_window_size(&ov)
    } else {
        (300, 96)
    };
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("main") {
            let _ = win.set_ignore_cursor_events(false);
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::set_selection_fullscreen(hwnd.0 as isize, active, norm_w, norm_h);
            }
        }
    });
    Ok(())
}

#[tauri::command]
async fn sync_island_window_state(
    app: AppHandle,
    state: State<'_, AppState>,
    expanded: bool,
    modal_open: bool,
    through_mode: bool,
    has_live_card: Option<bool>,
    collapsed_width: f64,
    collapsed_height: f64,
    scale_pct: f64,
) -> Result<(), String> {
    let (target_w, target_h, prev_w, prev_h, sel_active, expanding_or_modal) =
        if let Ok(mut ov) = state.overlay.lock() {
            ov.expanded = expanded;
            ov.modal_open = modal_open;
            ov.through_mode = through_mode;
            ov.has_live_card = has_live_card.unwrap_or(false);
            ov.collapsed_width = collapsed_width;
            ov.collapsed_height = collapsed_height;
            ov.scale_pct = scale_pct;
            let (tw, th) = desired_overlay_window_size(&ov);
            let pw = ov.last_win_w;
            let ph = ov.last_win_h;
            let growing = tw > pw || th > ph || ov.expanded || ov.modal_open || ov.has_live_card;
            if growing && !ov.selection_active {
                ov.last_win_w = tw;
                ov.last_win_h = th;
            }
            (tw, th, pw, ph, ov.selection_active, growing)
        } else {
            return Ok(());
        };

    if sel_active || (target_w == prev_w && target_h == prev_h) {
        return Ok(());
    }

    let my_gen = state.resize_gen.fetch_add(1, Ordering::SeqCst) + 1;

    if expanding_or_modal {
        let app_c = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_c.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::resize_and_center_top(hwnd.0 as isize, target_w, target_h);
                }
            }
        });
    } else {
        let app_c = app.clone();
        let ov_arc = state.overlay.clone();
        let gen_arc = state.resize_gen.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(340)).await;
            if gen_arc.load(Ordering::SeqCst) != my_gen {
                return;
            }
            let maybe_size = if let Ok(mut ov) = ov_arc.lock() {
                if !ov.selection_active && !ov.expanded && !ov.modal_open && !ov.has_live_card {
                    let (cw, ch) = desired_overlay_window_size(&ov);
                    if cw != ov.last_win_w || ch != ov.last_win_h {
                        ov.last_win_w = cw;
                        ov.last_win_h = ch;
                        Some((cw, ch))
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            };
            if let Some((cw, ch)) = maybe_size {
                let app_m = app_c.clone();
                let _ = app_c.run_on_main_thread(move || {
                    if let Some(win) = app_m.get_webview_window("main") {
                        if let Ok(hwnd) = win.hwnd() {
                            win32_overlay::resize_and_center_top(hwnd.0 as isize, cw, ch);
                        }
                    }
                });
            }
        });
    }
    Ok(())
}

#[tauri::command]
async fn get_system_metrics(state: State<'_, AppState>) -> Result<system_controls::WindowsSystemMetrics, String> {
    // Sub-millisecond read from background Tokio RwLock snapshot (never blocks UI thread)
    let snap = state.metrics_cache.read().await.clone();
    Ok(snap)
}

#[tauri::command]
async fn get_smtc_media(state: State<'_, AppState>) -> Result<Option<media_audio::SmtcMediaInfo>, String> {
    let snap = state.media_cache.read().await;
    Ok(snap.active.clone())
}

#[tauri::command]
async fn get_smtc_sessions(state: State<'_, AppState>) -> Result<Vec<media_audio::SmtcMediaInfo>, String> {
    let snap = state.media_cache.read().await;
    Ok(snap.sessions.clone())
}

#[tauri::command]
async fn switch_smtc_session(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Option<media_audio::SmtcMediaInfo>, String> {
    {
        let mut pref = state.preferred_media_id.write().await;
        *pref = Some(session_id.clone());
    }
    let ext = state.external_media.clone();
    let snap = run_blocking_timeout(1500, move || {
        Ok(media_audio::query_media_snapshot(Some(&session_id), &ext))
    })
    .await?;
    let active = snap.active.clone();
    {
        let mut w = state.media_cache.write().await;
        *w = snap;
    }
    Ok(active)
}

#[tauri::command]
async fn send_media_command(
    state: State<'_, AppState>,
    command: String,
    position_sec: Option<f64>,
) -> Result<(), String> {
    let preferred = state.preferred_media_id.read().await.clone();
    let ext = state.external_media.clone();
    let pref_c = preferred.clone();
    run_blocking_timeout(1500, move || {
        media_audio::send_smtc_command(&command, position_sec, pref_c.as_deref(), &ext)
    })
    .await?;

    // Immediately refresh cached media snapshot after control command
    let ext2 = state.external_media.clone();
    if let Ok(snap) = run_blocking_timeout(1200, move || {
        Ok(media_audio::query_media_snapshot(preferred.as_deref(), &ext2))
    })
    .await
    {
        let mut w = state.media_cache.write().await;
        *w = snap;
    }
    Ok(())
}

#[tauri::command]
async fn set_window_focus_mode(app: AppHandle, allow_input: bool) -> Result<(), String> {
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("main") {
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::set_interactive_focus(hwnd.0 as isize, allow_input);
            }
        }
    });
    Ok(())
}

#[tauri::command]
async fn set_capture_visibility(app: AppHandle, show_in_captures: bool) -> Result<(), String> {
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("main") {
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::set_capture_visibility(hwnd.0 as isize, show_in_captures);
            }
        }
    });
    Ok(())
}

#[tauri::command]
async fn get_windows_autostart() -> Result<bool, String> {
    run_blocking_timeout(1200, || Ok(win32_overlay::get_windows_autostart())).await
}

#[tauri::command]
async fn set_windows_autostart(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || {
        win32_overlay::set_windows_autostart(enabled)?;
        let mut settings = load_and_migrate_settings(&storage, enabled);
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("autoStart".into(), Value::Bool(enabled));
        }
        storage.set_kv("settings", &settings.to_string())
    })
    .await
}

#[tauri::command]
async fn execute_power_action(action: String) -> Result<(), String> {
    run_blocking_timeout(1500, move || system_controls::execute_power_command(&action)).await
}

#[tauri::command]
async fn paste_text_to_active_window(text: String) -> Result<(), String> {
    run_blocking_timeout(1500, move || clipboard_shelf::paste_text_via_sendinput(&text)).await
}

#[tauri::command]
async fn save_secret_key(
    app: AppHandle,
    state: State<'_, AppState>,
    scope: String,
    api_key: String,
) -> Result<(), String> {
    let storage = state.storage.clone();
    let current = run_blocking_timeout(1500, move || {
        hotkeys_ai::save_keyring_secret(&scope, &api_key)?;
        let mut current = load_and_migrate_settings(&storage, false);
        if scope == "ai" {
            if let Some(ai_obj) = current.get_mut("ai").and_then(|v| v.as_object_mut()) {
                ai_obj.insert("hasKey".into(), Value::Bool(true));
            }
        } else if scope == "stt" {
            if let Some(stt_obj) = current.get_mut("stt").and_then(|v| v.as_object_mut()) {
                stt_obj.insert("hasKey".into(), Value::Bool(true));
            }
        }
        let _ = storage.set_kv("settings", &current.to_string());
        Ok(current)
    })
    .await?;
    let _ = app.emit("island://settings-updated", &current);
    Ok(())
}

#[tauri::command]
async fn delete_secret_key(
    app: AppHandle,
    state: State<'_, AppState>,
    scope: String,
) -> Result<(), String> {
    let storage = state.storage.clone();
    let current = run_blocking_timeout(1500, move || {
        hotkeys_ai::delete_keyring_secret(&scope)?;
        let mut current = load_and_migrate_settings(&storage, false);
        if scope == "ai" {
            if let Some(ai_obj) = current.get_mut("ai").and_then(|v| v.as_object_mut()) {
                ai_obj.insert("hasKey".into(), Value::Bool(false));
            }
        } else if scope == "stt" {
            if let Some(stt_obj) = current.get_mut("stt").and_then(|v| v.as_object_mut()) {
                stt_obj.insert("hasKey".into(), Value::Bool(false));
            }
        }
        let _ = storage.set_kv("settings", &current.to_string());
        Ok(current)
    })
    .await?;
    let _ = app.emit("island://settings-updated", &current);
    Ok(())
}

#[tauri::command]
async fn launch_target(target: String) -> Result<(), String> {
    run_blocking_timeout(1500, move || hotkeys_ai::launch_windows_target(&target)).await
}

#[tauri::command]
async fn open_settings_window(app: AppHandle, section: Option<String>) -> Result<(), String> {
    let sec = section.unwrap_or_else(|| "general".to_string());
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("settings") {
            let _ = win.show();
            let _ = win.set_focus();
            let _ = app_c.emit("island://settings-section", json!({ "section": sec }));
            return;
        }
        let url = format!("index.html?window=settings&section={sec}");
        let _ = WebviewWindowBuilder::new(&app_c, "settings", WebviewUrl::App(url.into()))
            .title("Island — Настройки")
            .inner_size(940.0, 660.0)
            .resizable(true)
            .decorations(false)
            .transparent(true)
            .background_color(tauri::window::Color(0, 0, 0, 0))
            .center()
            .build();
    });
    Ok(())
}

#[tauri::command]
async fn close_settings_window(app: AppHandle) -> Result<(), String> {
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("settings") {
            let _ = win.close();
        }
    });
    Ok(())
}

#[tauri::command]
async fn list_clipboard_records(
    state: State<'_, AppState>,
    limit: i64,
) -> Result<Vec<storage::ClipboardRecord>, String> {
    let storage = state.storage.clone();
    run_blocking_timeout(1500, move || Ok(storage.list_clipboard(limit))).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(storage::AppStorage::open().expect("Failed to initialize SQLite storage"));
    let phone_share = Arc::new(Mutex::new(None));
    let voice = Arc::new(media_audio::VoiceRecorderState::default());
    let overlay = Arc::new(Mutex::new(OverlayHitState::default()));
    let external_media = Arc::new(media_audio::ExternalMediaHub::default());
    let metrics_cache = Arc::new(tokio::sync::RwLock::new(
        system_controls::read_windows_metrics(),
    ));
    let media_cache = Arc::new(tokio::sync::RwLock::new(
        media_audio::MediaSnapshotEnvelope::default(),
    ));
    let preferred_media_id = Arc::new(tokio::sync::RwLock::new(None));
    let resize_gen = Arc::new(AtomicU64::new(0));

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            storage: store.clone(),
            phone_share: phone_share.clone(),
            voice,
            overlay: overlay.clone(),
            metrics_cache: metrics_cache.clone(),
            media_cache: media_cache.clone(),
            external_media: external_media.clone(),
            preferred_media_id: preferred_media_id.clone(),
            resize_gen,
        })
        .setup(move |app| {
            let autostart = win32_overlay::get_windows_autostart();
            let initial_settings = load_and_migrate_settings(&store, autostart);
            let (init_w, init_h) = if let Ok(mut ov) = overlay.lock() {
                ov.through_mode = initial_settings["throughMode"].as_bool().unwrap_or(false);
                ov.scale_pct = initial_settings["scalePct"].as_f64().unwrap_or(100.0);
                ov.hide_in_fullscreen = initial_settings["hideInFullscreen"].as_bool().unwrap_or(true);
                ov.peek_over_fullscreen = initial_settings["peekOverFullscreen"].as_bool().unwrap_or(false);
                let (w, h) = desired_overlay_window_size(&ov);
                ov.last_win_w = w;
                ov.last_win_h = h;
                (w, h)
            } else {
                (300, 96)
            };

            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                let _ = main_win.set_ignore_cursor_events(true);
                if let Ok(hwnd) = main_win.hwnd() {
                    let raw = hwnd.0 as isize;
                    // Always start with WDA_NONE (0) so Windows screenshots never turn black
                    win32_overlay::apply_overlay_window_styles(raw);
                    win32_overlay::resize_and_center_top(raw, init_w, init_h);
                }
            }

            register_hotkeys_from_settings(app.handle(), &initial_settings);

            // Start Phone Share + External Media local HTTP server (port 47921 with fallback)
            let ps_holder = phone_share.clone();
            let ps_storage = store.clone();
            let ps_app = app.handle().clone();
            let ps_ext = external_media.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(ps) = clipboard_shelf::start_phone_share_server(ps_storage, ps_app, ps_ext).await {
                    if let Ok(mut g) = ps_holder.lock() {
                        *g = Some(ps);
                    }
                }
            });

            // Background 850ms Tokio collector for System Metrics & Windows SMTC / Sutemi Music
            let bg_metrics = metrics_cache.clone();
            let bg_media = media_cache.clone();
            let bg_ext = external_media.clone();
            let bg_pref = preferred_media_id.clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_millis(850));
                loop {
                    interval.tick().await;
                    if let Ok(m) = run_blocking_timeout(1500, || Ok(system_controls::read_windows_metrics())).await {
                        let mut w = bg_metrics.write().await;
                        *w = m;
                    }
                    let pref = bg_pref.read().await.clone();
                    let ext_c = bg_ext.clone();
                    if let Ok(snap) = run_blocking_timeout(1500, move || {
                        Ok(media_audio::query_media_snapshot(pref.as_deref(), &ext_c))
                    })
                    .await
                    {
                        let mut w = bg_media.write().await;
                        *w = snap;
                    }
                }
            });

            // Background hit-test (25ms) & fullscreen visibility thread.
            // Strictly caches previous values and ONLY invokes Win32/Tauri APIs on actual transitions.
            #[cfg(windows)]
            {
                let hit_app = app.handle().clone();
                let hit_state = overlay.clone();
                std::thread::spawn(move || {
                    let mut last_ignore: Option<bool> = Some(true);
                    let mut hidden_by_fs = false;
                    let mut fs_tick: u32 = 0;

                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(25));
                        let Some(main_win) = hit_app.get_webview_window("main") else {
                            continue;
                        };
                        let Ok(hwnd) = main_win.hwnd() else {
                            continue;
                        };
                        let raw = hwnd.0 as isize;
                        let ov = hit_state.lock().map(|g| g.clone()).unwrap_or_default();

                        fs_tick = fs_tick.wrapping_add(1);
                        if fs_tick % 10 == 0 {
                            if ov.hide_in_fullscreen && !ov.expanded && !ov.modal_open && !ov.selection_active {
                                let is_fs = win32_overlay::is_foreground_fullscreen(raw);
                                let peek = ov.peek_over_fullscreen && win32_overlay::is_cursor_at_top_edge(8);
                                let should_hide = is_fs && !peek;
                                if should_hide != hidden_by_fs {
                                    if should_hide {
                                        let _ = main_win.hide();
                                    } else {
                                        let _ = main_win.show();
                                    }
                                    hidden_by_fs = should_hide;
                                }
                            } else if hidden_by_fs {
                                let _ = main_win.show();
                                hidden_by_fs = false;
                            }
                        }

                        let should_ignore = if ov.selection_active || ov.modal_open {
                            false
                        } else if ov.through_mode {
                            true
                        } else if let Some((cx, cy, wx, wy, w_px, scale)) =
                            win32_overlay::get_cursor_and_window_pos(raw)
                        {
                            let win_center_x = wx as f64 + (w_px as f64) / 2.0;
                            let factor = (ov.scale_pct / 100.0).max(0.5) * scale;

                            if ov.expanded {
                                let half_w = (800.0 / 2.0 + 16.0) * factor;
                                let max_h = (448.0 + 18.0) * factor;
                                let inside = (cx as f64) >= win_center_x - half_w
                                    && (cx as f64) <= win_center_x + half_w
                                    && (cy as f64) >= (wy as f64) - 4.0
                                    && (cy as f64) <= (wy as f64) + max_h;
                                !inside
                            } else if ov.has_live_card {
                                let half_w = (ov.collapsed_width.max(360.0) / 2.0 + 14.0) * factor;
                                let max_h = (ov.collapsed_height + 115.0) * factor;
                                let inside = (cx as f64) >= win_center_x - half_w
                                    && (cx as f64) <= win_center_x + half_w
                                    && (cy as f64) >= (wy as f64) - 4.0
                                    && (cy as f64) <= (wy as f64) + max_h;
                                !inside
                            } else {
                                let half_w = (ov.collapsed_width / 2.0 + 14.0) * factor;
                                let max_h = (ov.collapsed_height + 16.0) * factor;
                                let inside = (cx as f64) >= win_center_x - half_w
                                    && (cx as f64) <= win_center_x + half_w
                                    && (cy as f64) >= (wy as f64) - 4.0
                                    && (cy as f64) <= (wy as f64) + max_h;
                                !inside
                            }
                        } else {
                            continue;
                        };

                        if Some(should_ignore) != last_ignore {
                            let _ = main_win.set_ignore_cursor_events(should_ignore);
                            last_ignore = Some(should_ignore);
                        }
                    }
                });
            }

            // Background Windows clipboard monitor thread
            #[cfg(windows)]
            {
                let clip_app = app.handle().clone();
                let clip_store = store.clone();
                std::thread::spawn(move || {
                    let mut last_seq = clipboard_shelf::get_clipboard_seq_win32();
                    let mut last_text = String::new();
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(600));
                        let seq = clipboard_shelf::get_clipboard_seq_win32();
                        if seq == last_seq {
                            continue;
                        }
                        last_seq = seq;

                        let src_app = clipboard_shelf::get_foreground_exe_name();
                        let cur_settings = load_kv_json(&clip_store, "settings", json!({}));
                        if let Some(ignored) = cur_settings.get("clipboardIgnoredApps").and_then(|v| v.as_array()) {
                            let is_ignored = ignored.iter().any(|x| {
                                x.as_str()
                                    .map(|s| s.eq_ignore_ascii_case(&src_app))
                                    .unwrap_or(false)
                            });
                            if is_ignored {
                                continue;
                            }
                        }

                        if let Some(txt) = clipboard_shelf::read_clipboard_text_win32() {
                            if txt == last_text {
                                continue;
                            }
                            last_text = txt.clone();
                            let rec = storage::ClipboardRecord {
                                id: format!("clip-{}", &uuid::Uuid::new_v4().to_string()[..8]),
                                kind: "text".to_string(),
                                content: txt.clone(),
                                preview_text: txt.chars().take(220).collect(),
                                image_url: None,
                                file_path: None,
                                color_hex: None,
                                source_app: src_app,
                                pinned: false,
                                created_at: chrono::Utc::now().timestamp_millis(),
                            };
                            if clip_store.insert_clipboard(&rec).is_ok() {
                                let _ = clip_app.emit("island://clipboard-added", &rec);
                            }
                        }
                    }
                });
            }

            // Background Downloads watcher via notify crate
            #[cfg(windows)]
            {
                let dl_app = app.handle().clone();
                if let Ok(profile) = std::env::var("USERPROFILE") {
                    let dl_dir = std::path::PathBuf::from(profile).join("Downloads");
                    if dl_dir.exists() {
                        std::thread::spawn(move || {
                            use notify::{RecursiveMode, Watcher};
                            let dl_app_cb = dl_app.clone();
                            let mut watcher = match notify::recommended_watcher(
                                move |res: Result<notify::Event, notify::Error>| {
                                    if let Ok(ev) = res {
                                        for p in ev.paths {
                                            let Some(name) = p.file_name().and_then(|s| s.to_str()) else { continue; };
                                            let lower = name.to_lowercase();
                                            let in_progress = lower.ends_with(".crdownload")
                                                || lower.ends_with(".part")
                                                || lower.ends_with(".tmp");
                                            let size_mb = std::fs::metadata(&p)
                                                .map(|m| (m.len() as f64) / 1_048_576.0)
                                                .unwrap_or(0.0);
                                            if in_progress {
                                                let _ = dl_app_cb.emit(
                                                    "island://download-state",
                                                    json!({
                                                        "active": true,
                                                        "fileName": name,
                                                        "downloadedMb": size_mb,
                                                        "totalMb": (size_mb + 2.0).max(1.0),
                                                        "speedMbps": 4.2,
                                                        "progressPct": 60
                                                    }),
                                                );
                                            } else if matches!(ev.kind, notify::EventKind::Create(_) | notify::EventKind::Modify(_)) {
                                                let _ = dl_app_cb.emit(
                                                    "island://download-state",
                                                    json!({
                                                        "active": false,
                                                        "completed": true,
                                                        "fileName": name,
                                                        "downloadedMb": size_mb,
                                                        "totalMb": size_mb,
                                                        "speedMbps": 0.0,
                                                        "progressPct": 100
                                                    }),
                                                );
                                            }
                                        }
                                    }
                                },
                            ) {
                                Ok(w) => w,
                                Err(_) => return,
                            };
                            if watcher.watch(&dl_dir, RecursiveMode::NonRecursive).is_ok() {
                                loop {
                                    std::thread::sleep(std::time::Duration::from_secs(60));
                                }
                            }
                        });
                    }
                }
            }

            let open_item = MenuItem::with_id(app, "toggle", "Открыть / Скрыть", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Настройки", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выйти из Island", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &settings_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new().menu(&menu);
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "toggle" => {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let visible = win.is_visible().unwrap_or(true);
                            if visible {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                            }
                        }
                    }
                    "settings" => {
                        let app_s = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = open_settings_window(app_s, None).await;
                        });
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
            read_system_clipboard_text,
            upload_shelf_files,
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
            search_weather_cities,
            add_weather_city,
            remove_weather_city,
            get_weather_forecast,
            get_lyrics,
            test_ai_connection,
            stream_ai_chat,
            save_chat_thread,
            check_updates,
            start_voice_capture,
            stop_voice_capture,
            transcribe_audio,
            capture_fullscreen,
            capture_screen_region,
            ocr_screen_region,
            scan_qr_screen_region,
            pick_screen_color,
            set_selection_fullscreen,
            sync_island_window_state,
            get_system_metrics,
            get_smtc_media,
            get_smtc_sessions,
            switch_smtc_session,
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
