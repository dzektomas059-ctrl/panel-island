#![recursion_limit = "256"]

mod capture_ocr;
mod clipboard_shelf;
mod dragshift;
mod hotkeys_ai;
mod media_audio;
mod storage;
mod system_controls;
mod wallpaper;
mod win32_overlay;

use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const FIXED_OVERLAY_W: i32 = 930;
const FIXED_OVERLAY_H: i32 = 510;
const DOCK_OVERLAY_W: i32 = 1484;
const DOCK_OVERLAY_H: i32 = 300;
#[cfg(windows)]
const WEBVIEW2_BROWSER_ARGS: &str = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";
#[cfg(windows)]
const WEBVIEW2_BROWSER_ARGS_NO_GPU: &str = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-gpu --disable-gpu-compositing";

struct TaskbarRestoreGuard;

impl Drop for TaskbarRestoreGuard {
    fn drop(&mut self) {
        win32_overlay::restore_windows_taskbars(true);
    }
}

#[cfg(windows)]
fn build_webview2_args(gpu_accel: bool) -> &'static str {
    if gpu_accel {
        WEBVIEW2_BROWSER_ARGS
    } else {
        WEBVIEW2_BROWSER_ARGS_NO_GPU
    }
}

#[derive(Clone)]
struct OverlayHitState {
    expanded: bool,
    modal_open: bool,
    selection_active: bool,
    through_mode: bool,
    has_live_card: bool,
    island_hidden: bool,
    collapsed_width: f64,
    collapsed_height: f64,
    scale_pct: f64,
    dock_width: f64,
    dock_height: f64,
    dock_menu_open: bool,
    hide_in_fullscreen: bool,
    peek_over_fullscreen: bool,
}

impl Default for OverlayHitState {
    fn default() -> Self {
        Self {
            expanded: false,
            modal_open: false,
            selection_active: false,
            through_mode: false,
            has_live_card: false,
            island_hidden: false,
            collapsed_width: 240.0,
            collapsed_height: 42.0,
            scale_pct: 100.0,
            dock_width: 1120.0,
            dock_height: 62.0,
            dock_menu_open: false,
            hide_in_fullscreen: true,
            peek_over_fullscreen: false,
        }
    }
}

struct AppState {
    storage: Arc<storage::AppStorage>,
    phone_share: Arc<Mutex<Option<clipboard_shelf::PhoneShareState>>>,
    voice: Arc<media_audio::VoiceRecorderState>,
    overlay: Arc<Mutex<OverlayHitState>>,
    metrics_cache: Arc<tokio::sync::RwLock<system_controls::WindowsSystemMetrics>>,
    media_cache: Arc<tokio::sync::RwLock<media_audio::MediaSnapshotEnvelope>>,
    controls_cache: Arc<tokio::sync::RwLock<Value>>,
    audio_cache: Arc<tokio::sync::RwLock<Value>>,
    external_media: Arc<media_audio::ExternalMediaHub>,
    preferred_media_id: Arc<tokio::sync::RwLock<Option<String>>>,
    visibility_gen: Arc<AtomicU64>,
    window_size_gen: Arc<AtomicU64>,
    window_ready_shown: Arc<AtomicBool>,
    dock_ready_shown: Arc<AtomicBool>,
    smtc_notify: Arc<tokio::sync::Notify>,
    clipboard_ignored_apps: Arc<tokio::sync::RwLock<Vec<String>>>,
    hotkey_statuses: Arc<Mutex<Vec<Value>>>,
    wallpaper: Arc<wallpaper::WallpaperState>,
    dragshift: Arc<dragshift::DragShiftRuntime>,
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
        { "id": "toggle_island", "action": "Показать / скрыть остров", "keys": "Ctrl+Alt+Space" },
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
        { "id": "mic_mute", "action": "Микрофон вкл/выкл", "keys": "Ctrl+Alt+M" },
        { "id": "wallpaper_picker", "action": "Сменить обои", "keys": "Ctrl+Alt+W" }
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
        "hoverOpenDelayMs": 105,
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
        "dockTheme": "midnight",
        "dockWidgets": ["media", "volume", "wifi", "bluetooth", "focus", "notes", "stats", "progress", "clock", "battery"],
        "ai": ai_cfg,
        "stt": stt_cfg,
        "hotkeys": hotkeys
    })
}

fn fallback_controls_json() -> Value {
    json!({
        "wifiEnabled": false,
        "wifiSsid": "",
        "wifiNetworks": [],
        "bluetoothEnabled": false,
        "bluetoothDevices": [],
        "windowsDarkTheme": system_controls::read_windows_dark_theme(),
        "vpnConnected": false,
        "vpnProvider": "VPN",
        "vpnCountry": "",
        "vpnIp": "",
        "monitors": []
    })
}

fn fallback_audio_json() -> Value {
    json!({
        "masterVolume": 62,
        "muted": false,
        "micMuted": false,
        "activeDeviceId": "",
        "devices": [],
        "sessions": [],
        "inputDevices": [],
        "selectedInputId": ""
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

/// Migrations on existing SQLite DBs:
/// - v2: `showInCaptures` defaults to `true`
/// - v3: upgrade default `toggle_island` shortcut to `Ctrl+Alt+Space` and hover delay to `105ms`
fn load_and_migrate_settings(storage: &storage::AppStorage, autostart: bool) -> Value {
    let mut settings = load_kv_json(storage, "settings", default_settings_json(autostart));
    let mut dirty = false;
    if storage.get_kv("migrated_show_captures_v2").as_deref() != Some("1") {
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("showInCaptures".into(), Value::Bool(true));
        }
        let _ = storage.set_kv("migrated_show_captures_v2", "1");
        dirty = true;
    }
    if storage.get_kv("migrated_overlay_v3").as_deref() != Some("1") {
        if let Some(obj) = settings.as_object_mut() {
            if obj.get("hoverOpenDelayMs").and_then(|v| v.as_i64()) == Some(180) {
                obj.insert("hoverOpenDelayMs".into(), json!(105));
            }
            if let Some(arr) = obj.get_mut("hotkeys").and_then(|v| v.as_array_mut()) {
                for entry in arr.iter_mut() {
                    if entry.get("id").and_then(|v| v.as_str()) == Some("toggle_island") {
                        if let Some(hk_obj) = entry.as_object_mut() {
                            hk_obj.insert("action".into(), json!("Показать / скрыть остров"));
                            if hk_obj.get("keys").and_then(|v| v.as_str()) == Some("Ctrl+Alt+I") {
                                hk_obj.insert("keys".into(), json!("Ctrl+Alt+Space"));
                            }
                        }
                    }
                }
            }
        }
        let _ = storage.set_kv("migrated_overlay_v3", "1");
        dirty = true;
    }
    if storage.get_kv("migrated_wallpaper_hotkey_v4").as_deref() != Some("1") {
        if let Some(obj) = settings.as_object_mut() {
            if let Some(arr) = obj.get_mut("hotkeys").and_then(|v| v.as_array_mut()) {
                let exists = arr
                    .iter()
                    .any(|e| e.get("id").and_then(|v| v.as_str()) == Some("wallpaper_picker"));
                if !exists {
                    arr.push(json!({
                        "id": "wallpaper_picker",
                        "action": "Сменить обои",
                        "keys": "Ctrl+Alt+W"
                    }));
                }
            }
        }
        let _ = storage.set_kv("migrated_wallpaper_hotkey_v4", "1");
        dirty = true;
    }
    if dirty {
        let _ = storage.set_kv("settings", &settings.to_string());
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

struct TrayHolder(#[allow(dead_code)] Mutex<Option<TrayIcon>>);

fn build_fallback_tray_icon() -> tauri::image::Image<'static> {
    let size = 32usize;
    let mut rgba = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let idx = (y * size + x) * 4;
            let in_pill = y >= 9 && y <= 22 && x >= 3 && x <= 28;
            if in_pill {
                let is_dot = ((x as i32 - 11).pow(2) + (y as i32 - 16).pow(2)) <= 6;
                if is_dot {
                    rgba[idx] = 110;
                    rgba[idx + 1] = 135;
                    rgba[idx + 2] = 255;
                    rgba[idx + 3] = 255;
                } else {
                    rgba[idx] = 14;
                    rgba[idx + 1] = 17;
                    rgba[idx + 2] = 24;
                    rgba[idx + 3] = 255;
                }
            }
        }
    }
    tauri::image::Image::new_owned(rgba, size as u32, size as u32)
}

fn show_main_overlay_non_activating(win: &WebviewWindow) {
    let _ = win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    if let Ok(hwnd) = win.hwnd() {
        let raw = hwnd.0 as isize;
        win32_overlay::apply_overlay_window_styles(raw);
        let prev_fg = win32_overlay::capture_foreground_hwnd();
        let _ = win.show();
        win32_overlay::show_window_no_activate(raw);
        win32_overlay::restore_foreground_if_stolen(raw, prev_fg);
    } else {
        let _ = win.show();
    }
}

fn hide_main_overlay(win: &WebviewWindow) {
    let _ = win.set_ignore_cursor_events(true);
    if let Ok(hwnd) = win.hwnd() {
        let raw = hwnd.0 as isize;
        win32_overlay::set_interactive_focus(raw, false);
        win32_overlay::hide_window_overlay(raw);
    }
    let _ = win.hide();
}

fn toggle_island_visibility(
    app: &AppHandle,
    overlay: &Arc<Mutex<OverlayHitState>>,
    vis_gen: &Arc<AtomicU64>,
    force_hidden: Option<bool>,
) {
    let next_hidden = if let Ok(mut ov) = overlay.lock() {
        let target = force_hidden.unwrap_or(!ov.island_hidden);
        if ov.island_hidden == target {
            return;
        }
        ov.island_hidden = target;
        if target {
            ov.expanded = false;
        }
        target
    } else {
        return;
    };

    let my_gen = vis_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_main.get_webview_window("main") {
            if next_hidden {
                let _ = win.set_ignore_cursor_events(true);
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::set_interactive_focus(hwnd.0 as isize, false);
                }
            } else {
                show_main_overlay_non_activating(&win);
            }
        }
    });

    let _ = app.emit("island://visibility", json!({ "hidden": next_hidden }));

    if next_hidden {
        let app_hide = app.clone();
        let ov_arc = overlay.clone();
        let gen_arc = vis_gen.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(240)).await;
            if gen_arc.load(Ordering::SeqCst) != my_gen {
                return;
            }
            let still_hidden = ov_arc.lock().map(|ov| ov.island_hidden).unwrap_or(false);
            if still_hidden {
                let app_m = app_hide.clone();
                let _ = app_hide.run_on_main_thread(move || {
                    if let Some(win) = app_m.get_webview_window("main") {
                        hide_main_overlay(&win);
                    }
                });
            }
        });
    }
}

fn register_hotkeys_from_settings(
    app: &AppHandle,
    settings: &Value,
    overlay: &Arc<Mutex<OverlayHitState>>,
    vis_gen: &Arc<AtomicU64>,
    statuses_out: &Arc<Mutex<Vec<Value>>>,
) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let mut statuses: Vec<Value> = Vec::new();
    let Some(list) = settings.get("hotkeys").and_then(|v| v.as_array()) else {
        if let Ok(mut g) = statuses_out.lock() {
            *g = statuses;
        }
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
        let ov_c = overlay.clone();
        let vis_c = vis_gen.clone();
        match manager.on_shortcut(norm.as_str(), move |app_h, _sc, ev| {
            if ev.state == ShortcutState::Pressed {
                if action_id == "toggle_island" {
                    toggle_island_visibility(app_h, &ov_c, &vis_c, None);
                } else {
                    let was_hidden = ov_c.lock().map(|g| g.island_hidden).unwrap_or(false);
                    if was_hidden {
                        toggle_island_visibility(app_h, &ov_c, &vis_c, Some(false));
                    }
                    let _ = app_h.emit("island://hotkey", json!({ "id": action_id }));
                }
            }
        }) {
            Ok(_) => {
                statuses.push(json!({ "id": id, "keys": keys, "ok": true }));
            }
            Err(err) => {
                statuses.push(json!({
                    "id": id,
                    "keys": keys,
                    "ok": false,
                    "error": format!("Занята другой программой или недопустима ({err})")
                }));
            }
        }
    }

    if let Ok(mut g) = statuses_out.lock() {
        *g = statuses.clone();
    }
    let _ = app.emit("island://hotkey-status", &statuses);
}

#[tauri::command]
async fn bootstrap_app(state: State<'_, AppState>) -> Result<Value, String> {
    let storage = state.storage.clone();
    let phone_share = state.phone_share.clone();
    let mut controls = state.controls_cache.read().await.clone();
    let audio = state.audio_cache.read().await.clone();

    run_blocking_timeout(3000, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let os_locale = win32_overlay::get_windows_ui_locale();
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

        if let Some(obj) = controls.as_object_mut() {
            obj.insert(
                "windowsDarkTheme".into(),
                Value::Bool(system_controls::read_windows_dark_theme()),
            );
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
            "osLocale": os_locale,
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

    let updated = run_blocking_timeout(3000, move || {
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

    if let Some(arr) = updated.get("clipboardIgnoredApps").and_then(|v| v.as_array()) {
        let list: Vec<String> = arr
            .iter()
            .filter_map(|x| x.as_str().map(|s| s.to_string()))
            .collect();
        let mut w = state.clipboard_ignored_apps.write().await;
        *w = list;
    }

    if let Some(show) = patch.get("showInCaptures").and_then(|v| v.as_bool()) {
        let app_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            for label in ["main", "dock"] {
                if let Some(win) = app_main.get_webview_window(label) {
                    if let Ok(hwnd) = win.hwnd() {
                        win32_overlay::set_capture_visibility(hwnd.0 as isize, show);
                    }
                }
            }
        });
    }
    let notch_enabled = updated.get("notchMode").and_then(|v| v.as_bool()).unwrap_or(false);
    if patch.get("notchMode").is_some() || (patch.get("scalePct").is_some() && notch_enabled) {
        let scale = updated.get("scalePct").and_then(|v| v.as_f64()).unwrap_or(100.0);
        let strip_h = ((42.0 * (scale / 100.0).clamp(0.7, 1.5)).round() as i32).max(28);
        let app_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_main.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::set_notch_workarea(hwnd.0 as isize, notch_enabled, strip_h);
                }
            }
        });
    }
    if patch.get("hotkeys").is_some() {
        let app_hk = app.clone();
        let upd_hk = updated.clone();
        let ov_hk = state.overlay.clone();
        let vis_hk = state.visibility_gen.clone();
        let st_hk = state.hotkey_statuses.clone();
        let _ = app.run_on_main_thread(move || {
            register_hotkeys_from_settings(&app_hk, &upd_hk, &ov_hk, &vis_hk, &st_hk);
        });
    }

    let _ = app_c.emit("island://settings-updated", &updated);
    Ok(updated)
}

fn load_live_controls_merged(storage: &storage::AppStorage, force_refresh_bt: bool) -> Value {
    let saved = storage
        .get_kv("system_controls")
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
    let mut live = serde_json::to_value(system_controls::read_live_controls(force_refresh_bt))
        .unwrap_or_else(|_| fallback_controls_json());
    if let (Some(live_obj), Some(saved_obj)) = (live.as_object_mut(), saved.as_ref().and_then(|v| v.as_object())) {
        for k in ["vpnCountry", "vpnIp"] {
            if let Some(v) = saved_obj.get(k).and_then(|x| x.as_str()) {
                if !v.is_empty() {
                    live_obj.insert(k.into(), Value::String(v.to_string()));
                }
            }
        }
    }
    let _ = storage.set_kv("system_controls", &live.to_string());
    live
}

#[tauri::command]
async fn get_system_controls(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let refresh_bt = force_refresh.unwrap_or(false);
    let fresh = run_blocking_timeout(5000, move || Ok(load_live_controls_merged(&storage, refresh_bt))).await?;
    {
        let mut w = state.controls_cache.write().await;
        *w = fresh.clone();
    }
    Ok(fresh)
}

#[tauri::command]
async fn update_system_controls(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: Value,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let fresh = run_blocking_timeout(5000, move || {
        let prev = load_kv_json(&storage, "system_controls", fallback_controls_json());

        if let Some(wifi) = patch.get("wifiEnabled").and_then(|v| v.as_bool()) {
            let prev_wifi = prev.get("wifiEnabled").and_then(|v| v.as_bool()).unwrap_or(wifi);
            if wifi != prev_wifi || patch.as_object().map(|m| m.len() == 1).unwrap_or(false) {
                system_controls::set_wifi_enabled(wifi)?;
            }
        }
        if let Some(bt) = patch.get("bluetoothEnabled").and_then(|v| v.as_bool()) {
            let prev_bt = prev.get("bluetoothEnabled").and_then(|v| v.as_bool()).unwrap_or(bt);
            if bt != prev_bt || patch.as_object().map(|m| m.len() == 1).unwrap_or(false) {
                system_controls::set_bluetooth_enabled(bt)?;
            }
        }
        if let Some(dark) = patch.get("windowsDarkTheme").and_then(|v| v.as_bool()) {
            system_controls::set_windows_dark_theme(dark)?;
        }
        if let Some(vpn_req) = patch.get("vpnConnected").and_then(|v| v.as_bool()) {
            let prev_vpn = prev.get("vpnConnected").and_then(|v| v.as_bool()).unwrap_or(false);
            if vpn_req != prev_vpn {
                system_controls::open_windows_vpn_settings()?;
            }
        }
        if let Some(monitors) = patch.get("monitors").and_then(|v| v.as_array()) {
            let prev_mons = prev.get("monitors").and_then(|v| v.as_array());
            for (idx, m) in monitors.iter().enumerate() {
                if let Some(b) = m.get("brightness").and_then(|v| v.as_u64()) {
                    let prev_b = prev_mons
                        .and_then(|arr| arr.get(idx))
                        .and_then(|pm| pm.get("brightness"))
                        .and_then(|v| v.as_u64());
                    if prev_b != Some(b) || monitors.len() == 1 {
                        system_controls::set_monitor_ddc_brightness(idx, b as u32)?;
                    }
                }
            }
        }

        Ok(load_live_controls_merged(&storage, false))
    })
    .await?;
    {
        let mut w = state.controls_cache.write().await;
        *w = fresh.clone();
    }
    let _ = app.emit("island://controls-updated", &fresh);
    Ok(fresh)
}

#[tauri::command]
async fn connect_wifi_network(
    app: AppHandle,
    state: State<'_, AppState>,
    ssid: String,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let fresh = run_blocking_timeout(5000, move || {
        system_controls::connect_wifi_network(&ssid)?;
        std::thread::sleep(std::time::Duration::from_millis(250));
        Ok(load_live_controls_merged(&storage, false))
    })
    .await?;
    {
        let mut w = state.controls_cache.write().await;
        *w = fresh.clone();
    }
    let _ = app.emit("island://controls-updated", &fresh);
    Ok(fresh)
}

#[tauri::command]
async fn launch_task_manager() -> Result<(), String> {
    run_blocking_timeout(1500, system_controls::launch_task_manager).await
}

#[tauri::command]
async fn open_bluetooth_settings() -> Result<(), String> {
    run_blocking_timeout(1500, system_controls::open_windows_bluetooth_settings).await
}

#[tauri::command]
async fn open_vpn_settings() -> Result<(), String> {
    run_blocking_timeout(1500, system_controls::open_windows_vpn_settings).await
}

#[tauri::command]
async fn get_audio_state(state: State<'_, AppState>) -> Result<Value, String> {
    let storage = state.storage.clone();
    let fresh = run_blocking_timeout(2500, move || {
        let snap = serde_json::to_value(media_audio::read_live_audio_snapshot())
            .map_err(|e| e.to_string())?;
        let _ = storage.set_kv("audio_state", &snap.to_string());
        Ok(snap)
    })
    .await?;
    {
        let mut w = state.audio_cache.write().await;
        *w = fresh.clone();
    }
    Ok(fresh)
}

#[tauri::command]
async fn update_audio_state(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: Value,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let fresh = run_blocking_timeout(2500, move || {
        let prev = load_kv_json(&storage, "audio_state", fallback_audio_json());
        if let Some(dev_id) = patch.get("activeDeviceId").and_then(|v| v.as_str()) {
            let prev_id = prev.get("activeDeviceId").and_then(|v| v.as_str()).unwrap_or("");
            if !dev_id.is_empty() && dev_id != prev_id {
                media_audio::set_default_audio_endpoint(dev_id)?;
            }
        }
        if let Some(muted) = patch.get("muted").and_then(|v| v.as_bool()) {
            media_audio::set_master_mute(muted)?;
        }
        if let Some(vol) = patch.get("masterVolume").and_then(|v| v.as_u64()) {
            media_audio::set_master_volume_pct(vol as u32)?;
        }
        if let Some(mic_muted) = patch.get("micMuted").and_then(|v| v.as_bool()) {
            let sel_in = patch
                .get("selectedInputId")
                .and_then(|v| v.as_str())
                .or_else(|| prev.get("selectedInputId").and_then(|v| v.as_str()));
            media_audio::set_mic_mute(mic_muted, sel_in)?;
        }
        if let Some(sessions) = patch.get("sessions").and_then(|v| v.as_array()) {
            for s in sessions {
                if let (Some(pid), Some(vol)) = (
                    s.get("pid").and_then(|v| v.as_u64()),
                    s.get("volume").and_then(|v| v.as_u64()),
                ) {
                    let muted = s.get("muted").and_then(|v| v.as_bool());
                    let _ = media_audio::set_audio_session_volume(pid as u32, vol as u32, muted);
                }
            }
        }
        let fresh = serde_json::to_value(media_audio::read_live_audio_snapshot())
            .map_err(|e| e.to_string())?;
        storage.set_kv("audio_state", &fresh.to_string())?;
        Ok(fresh)
    })
    .await?;
    {
        let mut w = state.audio_cache.write().await;
        *w = fresh.clone();
    }
    let _ = app.emit("island://audio-updated", &fresh);
    Ok(fresh)
}

#[tauri::command]
async fn set_audio_session_volume(
    app: AppHandle,
    state: State<'_, AppState>,
    pid: u32,
    volume: u32,
    muted: Option<bool>,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let fresh = run_blocking_timeout(2000, move || {
        media_audio::set_audio_session_volume(pid, volume, muted)?;
        let fresh = serde_json::to_value(media_audio::read_live_audio_snapshot())
            .map_err(|e| e.to_string())?;
        let _ = storage.set_kv("audio_state", &fresh.to_string());
        Ok(fresh)
    })
    .await?;
    {
        let mut w = state.audio_cache.write().await;
        *w = fresh.clone();
    }
    let _ = app.emit("island://audio-updated", &fresh);
    Ok(fresh)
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
async fn save_note_folder(app: AppHandle, state: State<'_, AppState>, folder: Value) -> Result<Value, String> {
    let storage = state.storage.clone();
    let (saved, list) = run_blocking_timeout(1500, move || {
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
        Ok((folder, list))
    })
    .await?;
    let _ = app.emit("island://notes-updated", &list);
    Ok(saved)
}

#[tauri::command]
async fn delete_note_folder(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let storage = state.storage.clone();
    let list = run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "note_folders_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
        }
        storage.set_kv("note_folders_json", &list.to_string())?;
        Ok(list)
    })
    .await?;
    let _ = app.emit("island://notes-updated", &list);
    Ok(())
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
async fn list_installed_apps(
    force_refresh: Option<bool>,
) -> Result<Vec<hotkeys_ai::InstalledAppInfo>, String> {
    let force = force_refresh.unwrap_or(false);
    run_blocking_timeout(6000, move || Ok(hotkeys_ai::list_installed_apps(force))).await
}

#[tauri::command]
async fn add_launcher_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcut: Value,
) -> Result<Value, String> {
    let storage = state.storage.clone();
    let (item, list) = run_blocking_timeout(2000, move || {
        let mut list = load_kv_json(&storage, "shortcuts_json", json!([]));
        let mut item = shortcut;
        if let Some(obj) = item.as_object_mut() {
            obj.insert("id".into(), Value::String(format!("sc-{}", &uuid::Uuid::new_v4().to_string()[..6])));
            let has_icon_url = obj
                .get("iconUrl")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false);
            if !has_icon_url {
                if let Some(target_str) = obj.get("target").and_then(|v| v.as_str()) {
                    if let Some(data_url) = hotkeys_ai::extract_icon_data_url(target_str) {
                        obj.insert("iconUrl".into(), Value::String(data_url));
                    }
                }
            }
        }
        if let Some(arr) = list.as_array_mut() {
            arr.push(item.clone());
        }
        storage.set_kv("shortcuts_json", &list.to_string())?;
        Ok((item, list))
    })
    .await?;
    let _ = app.emit("island://shortcuts-updated", &list);
    Ok(item)
}

#[tauri::command]
async fn delete_launcher_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let storage = state.storage.clone();
    let list = run_blocking_timeout(1500, move || {
        let mut list = load_kv_json(&storage, "shortcuts_json", json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id.as_str()));
        }
        storage.set_kv("shortcuts_json", &list.to_string())?;
        Ok(list)
    })
    .await?;
    let _ = app.emit("island://shortcuts-updated", &list);
    Ok(())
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
    run_blocking_timeout(5000, move || capture_ocr::capture_fullscreen_gdi(&out)).await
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
    run_blocking_timeout(3500, move || capture_ocr::capture_region_gdi(x, y, width, height, &out)).await
}

#[tauri::command]
async fn ocr_screen_region(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<String, String> {
    run_blocking_timeout(3500, move || {
        let (bgra, w, h) = capture_ocr::capture_region_bgra_gdi(x, y, width, height)?;
        capture_ocr::run_windows_ocr_bgra(&bgra, w, h)
    })
    .await
}

#[tauri::command]
async fn scan_qr_screen_region(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<String, String> {
    run_blocking_timeout(3500, move || {
        let (bgra, w, h) = capture_ocr::capture_region_bgra_gdi(x, y, width, height)?;
        capture_ocr::decode_qr_from_bgra(&bgra, w, h)
    })
    .await
}

#[tauri::command]
async fn pick_screen_color(x: i32, y: i32) -> Result<capture_ocr::ColorPickResult, String> {
    run_blocking_timeout(1200, move || capture_ocr::pick_pixel_color_gdi(x, y)).await
}

#[tauri::command]
async fn notify_island_ready(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.window_ready_shown.store(true, Ordering::SeqCst);
    let hidden = state.overlay.lock().map(|ov| ov.island_hidden).unwrap_or(false);
    if !hidden {
        let app_c = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_c.get_webview_window("main") {
                show_main_overlay_non_activating(&win);
            }
        });
    }
    Ok(())
}

#[tauri::command]
async fn notify_dock_ready(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.dock_ready_shown.store(true, Ordering::SeqCst);
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("dock") {
            show_main_overlay_non_activating(&win);
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::ensure_dock_no_activate(hwnd.0 as isize);
                win32_overlay::position_dock_window(hwnd.0 as isize, DOCK_OVERLAY_W, DOCK_OVERLAY_H);
            }
        }
    });
    let _ = app.emit_to("main", "island://dock-request-snapshot", json!({}));
    Ok(())
}

#[tauri::command]
async fn sync_dock_window_state(
    state: State<'_, AppState>,
    width: f64,
    height: f64,
    menu_open: Option<bool>,
) -> Result<(), String> {
    if let Ok(mut ov) = state.overlay.lock() {
        ov.dock_width = width.clamp(240.0, DOCK_OVERLAY_W as f64);
        ov.dock_height = height.clamp(40.0, DOCK_OVERLAY_H as f64);
        if let Some(m) = menu_open {
            ov.dock_menu_open = m;
        }
    }
    Ok(())
}

#[tauri::command]
async fn get_dock_windows() -> Result<Vec<win32_overlay::DockWindowInfo>, String> {
    run_blocking_timeout(1500, || Ok(win32_overlay::enumerate_open_windows())).await
}

#[tauri::command]
async fn focus_dock_window(hwnd: isize) -> Result<(), String> {
    run_blocking_timeout(1500, move || win32_overlay::focus_or_minimize_window(hwnd)).await
}

#[tauri::command]
async fn close_dock_window(hwnd: isize) -> Result<(), String> {
    run_blocking_timeout(1500, move || win32_overlay::close_dock_window(hwnd)).await
}

#[tauri::command]
async fn sync_dock_snapshot(app: AppHandle, payload: Value) -> Result<(), String> {
    let _ = app.emit_to("dock", "island://dock-snapshot", payload);
    Ok(())
}

#[tauri::command]
async fn dock_dispatch_command(app: AppHandle, state: State<'_, AppState>, command: Value) -> Result<(), String> {
    let kind = command.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    if kind == "open_tab" || kind == "open_command_bar" || kind == "open_all_widgets" {
        let needs_focus = kind == "open_command_bar" || kind == "open_all_widgets";
        if let Ok(mut ov) = state.overlay.lock() {
            ov.island_hidden = false;
            if needs_focus {
                ov.modal_open = true;
            }
        }
        let _ = app.emit_to("main", "island://visibility", json!({ "hidden": false }));
        let app_c = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_c.get_webview_window("main") {
                show_main_overlay_non_activating(&win);
                if needs_focus {
                    let _ = win.set_ignore_cursor_events(false);
                    if let Ok(hwnd) = win.hwnd() {
                        win32_overlay::set_interactive_focus(hwnd.0 as isize, true);
                    }
                }
            }
        });
    }
    let _ = app.emit_to("main", "island://dock-command", command);
    Ok(())
}

#[tauri::command]
async fn set_selection_fullscreen(app: AppHandle, state: State<'_, AppState>, active: bool) -> Result<Value, String> {
    let ov_snapshot = if let Ok(mut ov) = state.overlay.lock() {
        ov.selection_active = active;
        ov.clone()
    } else {
        OverlayHitState::default()
    };
    let _ = state.window_size_gen.fetch_add(1, Ordering::SeqCst);
    let factor = (ov_snapshot.scale_pct / 100.0).clamp(0.7, 1.5);
    let restore_w = ((FIXED_OVERLAY_W as f64) * factor.max(1.0)).round() as i32;
    let restore_h = ((FIXED_OVERLAY_H as f64) * factor.max(1.0)).round() as i32;
    let app_c = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    let _ = app.run_on_main_thread(move || {
        let mut res = (0i32, 0i32, 1.0f64);
        if let Some(win) = app_c.get_webview_window("main") {
            let _ = win.set_ignore_cursor_events(!active);
            if let Ok(hwnd) = win.hwnd() {
                res = win32_overlay::set_selection_fullscreen(
                    hwnd.0 as isize,
                    active,
                    restore_w,
                    restore_h,
                );
            }
        }
        let _ = tx.send(res);
    });
    let (origin_x, origin_y, scale) = match tokio::time::timeout(std::time::Duration::from_millis(600), rx).await {
        Ok(Ok(v)) => v,
        _ => (0, 0, 1.0),
    };
    Ok(json!({ "originX": origin_x, "originY": origin_y, "scale": scale }))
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
    let live_card = has_live_card.unwrap_or(false);
    let (selection_active, prev_scale) = if let Ok(mut ov) = state.overlay.lock() {
        let prev_s = ov.scale_pct;
        ov.expanded = expanded;
        ov.modal_open = modal_open;
        ov.through_mode = through_mode;
        ov.has_live_card = live_card;
        ov.collapsed_width = collapsed_width;
        ov.collapsed_height = collapsed_height;
        ov.scale_pct = scale_pct;
        (ov.selection_active, prev_s)
    } else {
        (false, 100.0)
    };

    if selection_active {
        return Ok(());
    }

    // Keep the transparent overlay HWND at stable FIXED_OVERLAY_W x FIXED_OVERLAY_H bounds
    // (only adjust if scale_pct changes) so hovering/expanding never triggers SetWindowPos origin jumps,
    // WM_SIZE WebView2 compositor flashes, or stale cachedRect mismatches.
    if (prev_scale - scale_pct).abs() > 0.1 {
        let factor = (scale_pct / 100.0).clamp(0.7, 1.5);
        let fixed_w = ((FIXED_OVERLAY_W as f64) * factor.max(1.0)).round() as i32;
        let fixed_h = ((FIXED_OVERLAY_H as f64) * factor.max(1.0)).round() as i32;
        let app_m = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_m.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::resize_overlay_window_centered(hwnd.0 as isize, fixed_w, fixed_h);
                }
            }
        });
    }
    Ok(())
}

#[tauri::command]
async fn get_hotkey_statuses(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    Ok(state
        .hotkey_statuses
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default())
}

#[tauri::command]
async fn set_island_hidden(
    app: AppHandle,
    state: State<'_, AppState>,
    hidden: bool,
) -> Result<(), String> {
    toggle_island_visibility(&app, &state.overlay, &state.visibility_gen, Some(hidden));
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
    app: AppHandle,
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
        *w = snap.clone();
    }
    let _ = app.emit("island://media-updated", &snap);
    Ok(active)
}

#[tauri::command]
async fn send_media_command(
    app: AppHandle,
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
        {
            let mut w = state.media_cache.write().await;
            *w = snap.clone();
        }
        let _ = app.emit("island://media-updated", &snap);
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
        for label in ["main", "dock"] {
            if let Some(win) = app_c.get_webview_window(label) {
                if let Ok(hwnd) = win.hwnd() {
                    win32_overlay::set_capture_visibility(hwnd.0 as isize, show_in_captures);
                }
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
async fn reveal_in_folder(
    path: Option<String>,
    fallback_dir: Option<String>,
) -> Result<(), String> {
    run_blocking_timeout(1500, move || {
        hotkeys_ai::reveal_path_in_explorer(path.as_deref(), fallback_dir.as_deref())
    })
    .await
}

fn ensure_dock_window_created(app: &AppHandle, show_in_captures: bool) {
    if let Some(dock_win) = app.get_webview_window("dock") {
        let _ = dock_win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        if let Ok(hwnd) = dock_win.hwnd() {
            let raw = hwnd.0 as isize;
            win32_overlay::apply_overlay_window_styles(raw);
            win32_overlay::set_capture_visibility(raw, show_in_captures);
            win32_overlay::position_dock_window(raw, DOCK_OVERLAY_W, DOCK_OVERLAY_H);
        }
        return;
    }
    if let Ok(dock_win) = WebviewWindowBuilder::new(
        app,
        "dock",
        WebviewUrl::App("index.html?window=dock".into()),
    )
    .title("Island Dock")
    .inner_size(DOCK_OVERLAY_W as f64, DOCK_OVERLAY_H as f64)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .shadow(false)
    .visible(false)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    .build()
    {
        let _ = dock_win.set_ignore_cursor_events(true);
        if let Ok(hwnd) = dock_win.hwnd() {
            let raw = hwnd.0 as isize;
            win32_overlay::apply_overlay_window_styles(raw);
            win32_overlay::set_capture_visibility(raw, show_in_captures);
            win32_overlay::position_dock_window(raw, DOCK_OVERLAY_W, DOCK_OVERLAY_H);
        }
    }
}

fn ensure_settings_window_created(app: &AppHandle, section: &str, visible: bool) {
    if let Some(win) = app.get_webview_window("settings") {
        if visible {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            let _ = app.emit("island://settings-section", json!({ "section": section }));
        }
        return;
    }
    let url = format!("index.html?window=settings&section={section}");
    let _ = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App(url.into()))
        .title("Island — Настройки")
        .inner_size(940.0, 660.0)
        .min_inner_size(760.0, 520.0)
        .resizable(true)
        .decorations(false)
        .transparent(true)
        .visible(visible)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .center()
        .build();
}

#[tauri::command]
async fn open_settings_window(app: AppHandle, section: Option<String>) -> Result<(), String> {
    let sec = section.unwrap_or_else(|| "general".to_string());
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        ensure_settings_window_created(&app_c, &sec, true);
    });
    Ok(())
}

#[tauri::command]
async fn close_settings_window(app: AppHandle) -> Result<(), String> {
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("settings") {
            let _ = win.hide();
        }
    });
    Ok(())
}

fn cleanup_overlay_on_exit(app: &AppHandle) {
    win32_overlay::restore_windows_taskbars(true);
    let wp = app.state::<AppState>().wallpaper.clone();
    wallpaper::destroy_live_wallpaper_blocking_on_exit(app, &wp);
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("main") {
            if let Ok(hwnd) = win.hwnd() {
                win32_overlay::set_notch_workarea(hwnd.0 as isize, false, 40);
            }
        }
    });
}

#[tauri::command]
async fn quit_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    win32_overlay::restore_windows_taskbars(true);
    wallpaper::destroy_live_wallpaper_async_on_exit(&app, &state.wallpaper).await;
    cleanup_overlay_on_exit(&app);
    tokio::time::sleep(std::time::Duration::from_millis(40)).await;
    app.exit(0);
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

#[tauri::command]
async fn list_wallpapers(
    state: State<'_, AppState>,
    folder: Option<String>,
) -> Result<wallpaper::WallpaperListResponse, String> {
    let storage = state.storage.clone();
    let wp = state.wallpaper.clone();
    let port = get_phone_server_port(&state.phone_share);
    run_blocking_timeout(6000, move || {
        let settings = load_kv_json(&storage, "settings", default_settings_json(false));
        let saved_folder = settings
            .get("wallpaperFolder")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let resolved = wallpaper::resolve_wallpaper_folder(
            folder.as_deref(),
            saved_folder.as_deref(),
        );
        Ok(wallpaper::scan_wallpapers_in_folder(&wp, &resolved, port))
    })
    .await
}

#[tauri::command]
async fn pick_wallpaper_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<wallpaper::WallpaperListResponse>, String> {
    let chosen = tokio::task::spawn_blocking(wallpaper::pick_wallpaper_folder_dialog)
        .await
        .map_err(|e| e.to_string())??;
    let Some(folder_path) = chosen else {
        return Ok(None);
    };

    let storage = state.storage.clone();
    let wp = state.wallpaper.clone();
    let port = get_phone_server_port(&state.phone_share);
    let folder_c = folder_path.clone();

    let (updated_settings, list) = run_blocking_timeout(6000, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let mut settings = load_and_migrate_settings(&storage, autostart);
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("wallpaperFolder".into(), Value::String(folder_c.clone()));
        }
        storage.set_kv("settings", &settings.to_string())?;
        let resp = wallpaper::scan_wallpapers_in_folder(
            &wp,
            std::path::Path::new(&folder_c),
            port,
        );
        Ok((settings, resp))
    })
    .await?;

    let _ = app.emit("island://settings-updated", &updated_settings);
    Ok(Some(list))
}

#[tauri::command]
async fn get_wallpaper_monitors() -> Result<Vec<wallpaper::WallpaperMonitorInfo>, String> {
    run_blocking_timeout(3000, wallpaper::enumerate_wallpaper_monitors).await
}

#[tauri::command]
async fn apply_wallpaper(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    kind: String,
    monitor_index: Option<usize>,
    sync_accent: Option<bool>,
) -> Result<wallpaper::ApplyWallpaperResult, String> {
    let src_path = std::path::PathBuf::from(path.trim());
    if !src_path.is_file() {
        return Err("Файл обоев не найден".into());
    }
    let ext = src_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let detected_kind = wallpaper::classify_wallpaper_ext(ext)
        .ok_or_else(|| "Неподдерживаемый формат обоев".to_string())?;
    let target_kind = if kind == "live" || kind == "picture" {
        if kind != detected_kind {
            return Err("Тип файла не соответствует выбранному режиму обоев".into());
        }
        kind
    } else {
        detected_kind.to_string()
    };

    let id = wallpaper::compute_wallpaper_id(&src_path);
    let norm_path = wallpaper::normalize_os_path_string(&src_path);
    state.wallpaper.register_path(&id, &src_path);

    let want_accent = sync_accent.unwrap_or(false);
    let thumbs_dir = state.wallpaper.thumbs_dir.clone();
    let mut accent_color: Option<String> = None;

    if target_kind == "picture" {
        wallpaper::stop_live_wallpaper(&app, &state.wallpaper);
        let thumbs_c = thumbs_dir.clone();
        let id_c = id.clone();
        let src_c = src_path.clone();
        accent_color = run_blocking_timeout(8000, move || {
            wallpaper::apply_static_wallpaper_win32(&thumbs_c, &id_c, &src_c, monitor_index)?;
            if want_accent {
                Ok(wallpaper::compute_accent_for_wallpaper(
                    &thumbs_c,
                    &id_c,
                    &src_c,
                    "picture",
                )
                .ok())
            } else {
                Ok(None)
            }
        })
        .await?;
    } else {
        let port = get_phone_server_port(&state.phone_share);
        let app_c = app.clone();
        let wp_c = state.wallpaper.clone();
        let id_c = id.clone();
        let src_c = src_path.clone();
        run_blocking_timeout(6000, move || {
            wallpaper::start_live_wallpaper(&app_c, &wp_c, &id_c, &src_c, port, monitor_index)
        })
        .await?;

        if want_accent {
            let thumbs_c = thumbs_dir.clone();
            let id_c2 = id.clone();
            let src_c2 = src_path.clone();
            accent_color = run_blocking_timeout(5000, move || {
                Ok(wallpaper::compute_accent_for_wallpaper(
                    &thumbs_c,
                    &id_c2,
                    &src_c2,
                    "live",
                )
                .ok())
            })
            .await
            .ok()
            .flatten();
        }
    }

    let storage = state.storage.clone();
    let norm_c = norm_path.clone();
    let kind_c = target_kind.clone();
    let accent_c = accent_color.clone();
    let updated_settings = run_blocking_timeout(2000, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let mut settings = load_and_migrate_settings(&storage, autostart);
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("activeWallpaperPath".into(), Value::String(norm_c));
            obj.insert("activeWallpaperKind".into(), Value::String(kind_c));
            obj.insert(
                "wallpaperMonitorIndex".into(),
                monitor_index.map(|i| json!(i)).unwrap_or(Value::Null),
            );
            if let Some(ref hex) = accent_c {
                obj.insert("accentColor".into(), Value::String(hex.clone()));
            }
        }
        storage.set_kv("settings", &settings.to_string())?;
        Ok(settings)
    })
    .await?;

    let _ = app.emit("island://settings-updated", &updated_settings);

    Ok(wallpaper::ApplyWallpaperResult {
        ok: true,
        kind: target_kind,
        path: norm_path,
        accent_color,
    })
}

#[tauri::command]
async fn stop_live_wallpaper(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    wallpaper::stop_live_wallpaper(&app, &state.wallpaper);
    let storage = state.storage.clone();
    if let Ok(updated) = run_blocking_timeout(1500, move || {
        let autostart = win32_overlay::get_windows_autostart();
        let mut settings = load_and_migrate_settings(&storage, autostart);
        let was_live = settings
            .get("activeWallpaperKind")
            .and_then(|v| v.as_str())
            == Some("live");
        if was_live {
            if let Some(obj) = settings.as_object_mut() {
                obj.insert("activeWallpaperPath".into(), Value::Null);
                obj.insert("activeWallpaperKind".into(), Value::Null);
            }
            let _ = storage.set_kv("settings", &settings.to_string());
        }
        Ok(if was_live { Some(settings) } else { None })
    })
    .await
    {
        if let Some(s) = updated {
            let _ = app.emit("island://settings-updated", &s);
        }
    }
    Ok(())
}

#[tauri::command]
async fn dragshift_trigger_action(
    app: AppHandle,
    state: State<'_, AppState>,
    action: String,
    paths: Vec<String>,
) -> Result<dragshift::DragShiftResult, String> {
    dragshift::hide_dragshift_window(&app, &state.dragshift);
    let res = run_blocking_timeout(60_000, move || {
        dragshift::execute_dragshift_action(&action, &paths)
    })
    .await?;
    let _ = app.emit_to("main", "island://dragshift-result", &res);
    Ok(res)
}

#[tauri::command]
async fn dragshift_close(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    dragshift::hide_dragshift_window(&app, &state.dragshift);
    Ok(())
}

#[tauri::command]
async fn dragshift_open_file(path: String) -> Result<(), String> {
    run_blocking_timeout(1500, move || hotkeys_ai::launch_windows_target(&path)).await
}

#[tauri::command]
async fn dragshift_undo(paths: Vec<String>) -> Result<(), String> {
    run_blocking_timeout(5000, move || dragshift::trash_paths_undo(&paths)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    std::panic::set_hook(Box::new(|info| {
        win32_overlay::restore_windows_taskbars(true);
        storage::log_diag(&format!("PANIC: {info}"));
    }));
    win32_overlay::register_console_ctrl_handler();
    let _taskbar_guard = TaskbarRestoreGuard;

    let store = match storage::AppStorage::open() {
        Ok(s) => Arc::new(s),
        Err(err) => {
            storage::log_diag(&format!("Failed to initialize SQLite storage: {err}"));
            return;
        }
    };
    let autostart_boot = win32_overlay::get_windows_autostart();
    let boot_settings = load_and_migrate_settings(&store, autostart_boot);
    #[cfg(windows)]
    {
        let gpu_accel = boot_settings["gpuAcceleration"].as_bool().unwrap_or(true);
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", build_webview2_args(gpu_accel));
    }
    #[cfg(not(windows))]
    let _ = &boot_settings;

    let mut initial_controls = load_kv_json(&store, "system_controls", fallback_controls_json());
    if let Some(obj) = initial_controls.as_object_mut() {
        obj.insert(
            "windowsDarkTheme".into(),
            Value::Bool(system_controls::read_windows_dark_theme()),
        );
    }
    let initial_audio = load_kv_json(&store, "audio_state", fallback_audio_json());
    let initial_ignored_apps: Vec<String> = boot_settings
        .get("clipboardIgnoredApps")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let phone_share = Arc::new(Mutex::new(None));
    let voice = Arc::new(media_audio::VoiceRecorderState::default());
    let overlay = Arc::new(Mutex::new(OverlayHitState::default()));
    let external_media = Arc::new(media_audio::ExternalMediaHub::default());
    let metrics_cache = Arc::new(tokio::sync::RwLock::new(
        system_controls::WindowsSystemMetrics::default(),
    ));
    let media_cache = Arc::new(tokio::sync::RwLock::new(
        media_audio::MediaSnapshotEnvelope::default(),
    ));
    let controls_cache = Arc::new(tokio::sync::RwLock::new(initial_controls));
    let audio_cache = Arc::new(tokio::sync::RwLock::new(initial_audio));
    let preferred_media_id = Arc::new(tokio::sync::RwLock::new(None));
    let visibility_gen = Arc::new(AtomicU64::new(0));
    let window_size_gen = Arc::new(AtomicU64::new(0));
    let window_ready_shown = Arc::new(AtomicBool::new(false));
    let dock_ready_shown = Arc::new(AtomicBool::new(false));
    let smtc_notify = Arc::new(tokio::sync::Notify::new());
    let clipboard_ignored_apps = Arc::new(tokio::sync::RwLock::new(initial_ignored_apps));
    let hotkey_statuses = Arc::new(Mutex::new(Vec::new()));
    let wallpaper_state = Arc::new(wallpaper::WallpaperState::new(
        store.data_dir.join("wallpaper_thumbs"),
    ));
    let dragshift_state = Arc::new(dragshift::DragShiftRuntime::default());

    let app_build = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            storage: store.clone(),
            phone_share: phone_share.clone(),
            voice,
            overlay: overlay.clone(),
            metrics_cache: metrics_cache.clone(),
            media_cache: media_cache.clone(),
            controls_cache: controls_cache.clone(),
            audio_cache: audio_cache.clone(),
            external_media: external_media.clone(),
            preferred_media_id: preferred_media_id.clone(),
            visibility_gen: visibility_gen.clone(),
            window_size_gen: window_size_gen.clone(),
            window_ready_shown: window_ready_shown.clone(),
            dock_ready_shown: dock_ready_shown.clone(),
            smtc_notify: smtc_notify.clone(),
            clipboard_ignored_apps: clipboard_ignored_apps.clone(),
            hotkey_statuses: hotkey_statuses.clone(),
            wallpaper: wallpaper_state.clone(),
            dragshift: dragshift_state.clone(),
        })
        .on_window_event(|window, event| {
            if window.label() == "dragshift" {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let rt = window.app_handle().state::<AppState>().dragshift.clone();
                        dragshift::hide_dragshift_window(window.app_handle(), &rt);
                    }
                    tauri::WindowEvent::DragDrop(ev) => {
                        let app_h = window.app_handle();
                        let rt = app_h.state::<AppState>().dragshift.clone();
                        let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
                        match ev {
                            tauri::DragDropEvent::Enter { paths, position } => {
                                let str_paths: Vec<String> = paths
                                    .iter()
                                    .map(|p| p.to_string_lossy().to_string())
                                    .collect();
                                dragshift::update_files_on_drag_enter(app_h, &rt, str_paths);
                                dragshift::update_hover_logical(
                                    app_h,
                                    &rt,
                                    position.x / scale,
                                    position.y / scale,
                                );
                            }
                            tauri::DragDropEvent::Over { position } => {
                                dragshift::update_hover_logical(
                                    app_h,
                                    &rt,
                                    position.x / scale,
                                    position.y / scale,
                                );
                            }
                            tauri::DragDropEvent::Drop { paths, position } => {
                                let str_paths: Vec<String> = paths
                                    .iter()
                                    .map(|p| p.to_string_lossy().to_string())
                                    .collect();
                                dragshift::handle_window_drop(
                                    app_h,
                                    &rt,
                                    str_paths,
                                    position.x / scale,
                                    position.y / scale,
                                );
                            }
                            tauri::DragDropEvent::Leave => {
                                rt.hovered_sector.store(-1, Ordering::SeqCst);
                                let _ = app_h.emit_to(
                                    "dragshift",
                                    "island://dragshift-hover",
                                    json!({ "localX": -999.0, "localY": -999.0 }),
                                );
                            }
                            _ => {}
                        }
                    }
                    _ => {}
                }
                return;
            }
            if window.label() == "settings" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            } else if window.label() == "main"
                && matches!(
                    event,
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                )
            {
                win32_overlay::restore_windows_taskbars(true);
                let wp = window.app_handle().state::<AppState>().wallpaper.clone();
                wallpaper::destroy_live_wallpaper_on_main_thread(window.app_handle(), &wp);
            }
        })
        .setup(move |app| {
            let autostart = win32_overlay::get_windows_autostart();
            let initial_settings = load_and_migrate_settings(&store, autostart);
            let show_in_captures = initial_settings["showInCaptures"].as_bool().unwrap_or(true);
            let notch_mode = initial_settings["notchMode"].as_bool().unwrap_or(false);
            let scale_pct = initial_settings["scalePct"].as_f64().unwrap_or(100.0);
            if let Ok(mut ov) = overlay.lock() {
                ov.through_mode = initial_settings["throughMode"].as_bool().unwrap_or(false);
                ov.scale_pct = scale_pct;
                ov.hide_in_fullscreen = initial_settings["hideInFullscreen"].as_bool().unwrap_or(true);
                ov.peek_over_fullscreen = initial_settings["peekOverFullscreen"].as_bool().unwrap_or(false);
            }

            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                let _ = main_win.set_ignore_cursor_events(true);
                if let Ok(hwnd) = main_win.hwnd() {
                    let raw = hwnd.0 as isize;
                    win32_overlay::apply_overlay_window_styles(raw);
                    win32_overlay::set_capture_visibility(raw, show_in_captures);
                    let factor = (scale_pct / 100.0).clamp(0.7, 1.5);
                    let init_w = ((FIXED_OVERLAY_W as f64) * factor.max(1.0)).round() as i32;
                    let init_h = ((FIXED_OVERLAY_H as f64) * factor.max(1.0)).round() as i32;
                    win32_overlay::init_fixed_overlay_window(raw, init_w, init_h);
                    if notch_mode {
                        let strip_h = ((42.0 * factor).round() as i32).max(28);
                        win32_overlay::set_notch_workarea(raw, true, strip_h);
                    }
                }
            }

            // Hide standard Windows taskbars and initialize the compact Bottom Dock Island window
            win32_overlay::hide_windows_taskbars();
            ensure_dock_window_created(app.handle(), show_in_captures);

            // Safety fallback: show main and dock windows after 1200ms if frontend ready hasn't arrived yet
            {
                let fallback_app = app.handle().clone();
                let fallback_ready = window_ready_shown.clone();
                let fallback_dock_ready = dock_ready_shown.clone();
                let fallback_ov = overlay.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                    let hidden = fallback_ov.lock().map(|ov| ov.island_hidden).unwrap_or(false);
                    if !fallback_ready.swap(true, Ordering::SeqCst) && !hidden {
                        let app_m = fallback_app.clone();
                        let _ = fallback_app.run_on_main_thread(move || {
                            if let Some(win) = app_m.get_webview_window("main") {
                                show_main_overlay_non_activating(&win);
                            }
                        });
                    }
                    if !fallback_dock_ready.swap(true, Ordering::SeqCst) {
                        let app_d = fallback_app.clone();
                        let _ = fallback_app.run_on_main_thread(move || {
                            if let Some(dock_win) = app_d.get_webview_window("dock") {
                                show_main_overlay_non_activating(&dock_win);
                                if let Ok(hwnd) = dock_win.hwnd() {
                                    win32_overlay::position_dock_window(
                                        hwnd.0 as isize,
                                        DOCK_OVERLAY_W,
                                        DOCK_OVERLAY_H,
                                    );
                                }
                            }
                        });
                    }
                });
            }

            // Preload hidden Settings & DragShift windows after launch so triggers open instantaneously
            {
                let preload_app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
                    let app_ds = preload_app.clone();
                    let _ = preload_app.run_on_main_thread(move || {
                        let _ = dragshift::ensure_dragshift_window_created(&app_ds);
                    });
                    tokio::time::sleep(std::time::Duration::from_millis(1700)).await;
                    let app_m = preload_app.clone();
                    let _ = preload_app.run_on_main_thread(move || {
                        ensure_settings_window_created(&app_m, "general", false);
                    });
                });
            }

            // Start zero-idle WinAPI DragShift hook listener (WH_MOUSE_LL + WH_KEYBOARD_LL)
            dragshift::start_dragshift_service(app.handle().clone(), dragshift_state.clone());

            register_hotkeys_from_settings(
                app.handle(),
                &initial_settings,
                &overlay,
                &visibility_gen,
                &hotkey_statuses,
            );

            // Async hardware warmup so startup & settings windows never block on PowerShell/WMI/COM
            let warm_app = app.handle().clone();
            let warm_store = store.clone();
            let warm_controls = controls_cache.clone();
            let warm_audio = audio_cache.clone();
            let warm_metrics = metrics_cache.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(m) = run_blocking_timeout(1500, || Ok(system_controls::read_windows_metrics())).await {
                    let mut w = warm_metrics.write().await;
                    *w = m;
                }
                let st_c = warm_store.clone();
                if let Ok(ctrl) = run_blocking_timeout(8000, move || Ok(load_live_controls_merged(&st_c, false))).await {
                    {
                        let mut w = warm_controls.write().await;
                        *w = ctrl.clone();
                    }
                    let _ = warm_app.emit("island://controls-updated", &ctrl);
                }
                let st_a = warm_store.clone();
                if let Ok(aud) = run_blocking_timeout(5000, move || {
                    let snap = serde_json::to_value(media_audio::read_live_audio_snapshot())
                        .map_err(|e| e.to_string())?;
                    let _ = st_a.set_kv("audio_state", &snap.to_string());
                    Ok(snap)
                })
                .await
                {
                    {
                        let mut w = warm_audio.write().await;
                        *w = aud.clone();
                    }
                    let _ = warm_app.emit("island://audio-updated", &aud);
                }
            });

            // Start Phone Share + External Media + Wallpaper local HTTP server (port 47921 with fallback)
            let ps_holder = phone_share.clone();
            let ps_storage = store.clone();
            let ps_app = app.handle().clone();
            let ps_ext = external_media.clone();
            let ps_wp = wallpaper_state.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(ps) =
                    clipboard_shelf::start_phone_share_server(ps_storage, ps_app, ps_ext, ps_wp).await
                {
                    if let Ok(mut g) = ps_holder.lock() {
                        *g = Some(ps);
                    }
                }
            });

            // Background WinRT SMTC event listener + event-driven collector (with 3800ms fallback)
            media_audio::start_smtc_event_listener(smtc_notify.clone());
            {
                let bg_media = media_cache.clone();
                let bg_ext = external_media.clone();
                let bg_pref = preferred_media_id.clone();
                let bg_notify = smtc_notify.clone();
                let bg_media_app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let mut prev_emitted = media_audio::MediaSnapshotEnvelope::default();
                    loop {
                        let event_woken = tokio::select! {
                            _ = bg_notify.notified() => {
                                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                                true
                            }
                            _ = tokio::time::sleep(std::time::Duration::from_millis(3800)) => {
                                false
                            }
                        };
                        let pref = bg_pref.read().await.clone();
                        let ext_c = bg_ext.clone();
                        if let Ok(snap) = run_blocking_timeout(1500, move || {
                            Ok(media_audio::query_media_snapshot(pref.as_deref(), &ext_c))
                        })
                        .await
                        {
                            let changed = media_audio::media_snapshot_changed(&prev_emitted, &snap);
                            {
                                let mut w = bg_media.write().await;
                                *w = snap.clone();
                            }
                            if changed || (event_woken && snap.active.is_some()) {
                                prev_emitted = snap.clone();
                                let _ = bg_media_app.emit("island://media-updated", &snap);
                            }
                        }
                    }
                });
            }

            // Background system metrics (1500ms) and Windows theme watcher (3500ms)
            let bg_metrics = metrics_cache.clone();
            let bg_controls = controls_cache.clone();
            let bg_storage = store.clone();
            let bg_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_millis(1500));
                let mut tick_count: u64 = 0;
                loop {
                    interval.tick().await;
                    tick_count = tick_count.wrapping_add(1);
                    if let Ok(m) = run_blocking_timeout(1500, || Ok(system_controls::read_windows_metrics())).await {
                        let _ = bg_app.emit_to("dock", "island://metrics-updated", &m);
                        let mut w = bg_metrics.write().await;
                        *w = m;
                    }
                    if tick_count % 2 == 0 {
                        let dark_now = system_controls::read_windows_dark_theme();
                        let prev_dark = bg_controls
                            .read()
                            .await
                            .get("windowsDarkTheme")
                            .and_then(|v| v.as_bool());
                        if prev_dark != Some(dark_now) {
                            let updated_ctrl = {
                                let mut w = bg_controls.write().await;
                                if let Some(obj) = w.as_object_mut() {
                                    obj.insert("windowsDarkTheme".into(), Value::Bool(dark_now));
                                }
                                w.clone()
                            };
                            let _ = bg_storage.set_kv("system_controls", &updated_ctrl.to_string());
                            let _ = bg_app.emit("island://controls-updated", &updated_ctrl);
                        }
                    }
                }
            });

            // Adaptive background hit-test (8ms in top trigger zone / expanded, 45ms when idle far away)
            // + cursor-move forwarding so WS_EX_TRANSPARENT collapsed pill still receives hover/magnetic pull.
            // All ShowWindow/SetWindowPos/set_ignore_cursor_events transitions dispatch cleanly to main GUI thread.
            #[cfg(windows)]
            {
                let hit_app = app.handle().clone();
                let hit_state = overlay.clone();
                let hit_wp = wallpaper_state.clone();
                std::thread::spawn(move || {
                    let mut last_ignore: Option<bool> = Some(true);
                    let mut last_dock_ignore: Option<bool> = Some(true);
                    let mut last_dock_auto_hidden: Option<bool> = None;
                    let mut dock_obstructed = false;
                    let mut last_dock_obstruct_check: Option<std::time::Instant> = None;
                    let mut dock_reveal_until: Option<std::time::Instant> = None;
                    let mut hidden_by_fs = false;
                    let mut dock_hidden_by_fs = false;
                    let mut is_fs_cached = false;
                    let mut last_fs_check: Option<std::time::Instant> = None;
                    let mut top_edge_since: Option<std::time::Instant> = None;
                    let mut peek_until: Option<std::time::Instant> = None;
                    let mut last_cursor_px: (i32, i32) = (i32::MIN, i32::MIN);
                    let mut was_in_zone = false;
                    let mut next_sleep_ms: u64 = 35;

                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(next_sleep_ms));
                        let Some(main_win) = hit_app.get_webview_window("main") else {
                            continue;
                        };
                        let Ok(hwnd) = main_win.hwnd() else {
                            continue;
                        };
                        let raw = hwnd.0 as isize;
                        win32_overlay::refresh_last_external_foreground();
                        let ov = hit_state.lock().map(|g| g.clone()).unwrap_or_default();
                        let live_active = hit_wp.is_live_active();

                        if last_fs_check
                            .map(|t| t.elapsed() >= std::time::Duration::from_millis(250))
                            .unwrap_or(true)
                        {
                            last_fs_check = Some(std::time::Instant::now());
                            if ov.hide_in_fullscreen {
                                is_fs_cached = win32_overlay::is_foreground_fullscreen(raw);
                            } else {
                                is_fs_cached = false;
                            }
                            if live_active {
                                wallpaper::set_live_wallpaper_paused(
                                    &hit_app,
                                    &hit_wp,
                                    ov.hide_in_fullscreen && is_fs_cached,
                                );
                            }
                        }

                        // Hide/restore bottom dock during exclusive fullscreen
                        let dock_should_hide_fs = ov.hide_in_fullscreen && is_fs_cached;
                        if dock_should_hide_fs != dock_hidden_by_fs {
                            let app_d = hit_app.clone();
                            let _ = hit_app.run_on_main_thread(move || {
                                if let Some(dwin) = app_d.get_webview_window("dock") {
                                    if dock_should_hide_fs {
                                        hide_main_overlay(&dwin);
                                    } else {
                                        show_main_overlay_non_activating(&dwin);
                                        if let Ok(dh) = dwin.hwnd() {
                                            win32_overlay::ensure_dock_no_activate(dh.0 as isize);
                                        }
                                    }
                                }
                            });
                            dock_hidden_by_fs = dock_should_hide_fs;
                            if dock_hidden_by_fs {
                                last_dock_ignore = Some(true);
                            }
                        }

                        // Smart auto-hide + Hit-test Bottom Dock overlay window
                        if !dock_hidden_by_fs {
                            if let Some(dock_win) = hit_app.get_webview_window("dock") {
                                if let Ok(dock_hwnd) = dock_win.hwnd() {
                                    let dock_raw = dock_hwnd.0 as isize;
                                    let now = std::time::Instant::now();
                                    if last_dock_obstruct_check
                                        .map(|t| t.elapsed() >= std::time::Duration::from_millis(120))
                                        .unwrap_or(true)
                                    {
                                        last_dock_obstruct_check = Some(now);
                                        dock_obstructed = win32_overlay::is_bottom_dock_obstructed(
                                            dock_raw,
                                            ov.dock_width,
                                            ov.dock_height,
                                        );
                                    }
                                    let at_bottom_trigger =
                                        win32_overlay::is_cursor_at_dock_bottom_trigger(
                                            dock_raw,
                                            ov.dock_width,
                                        );

                                    let mut inside_dock = false;
                                    if let Some((cx, cy, wx, wy, w_px, h_px, scale)) =
                                        win32_overlay::get_cursor_and_window_rect(dock_raw)
                                    {
                                        let sc = scale.max(1.0);
                                        let local_x = (cx - wx) as f64 / sc;
                                        let local_y = (cy - wy) as f64 / sc;
                                        let win_w = (w_px as f64) / sc;
                                        let win_h = (h_px as f64) / sc;
                                        let dock_cx = win_w / 2.0;
                                        let top_pad = if ov.dock_menu_open { 235.0 } else { 14.0 };
                                        inside_dock = (local_x - dock_cx).abs()
                                            <= (ov.dock_width / 2.0 + 14.0)
                                            && local_y >= (win_h - ov.dock_height - top_pad)
                                            && local_y <= (win_h + 4.0);
                                    }

                                    let dock_auto_hidden = if !dock_obstructed
                                        || inside_dock
                                        || at_bottom_trigger
                                        || ov.dock_menu_open
                                    {
                                        if inside_dock || at_bottom_trigger || ov.dock_menu_open {
                                            dock_reveal_until =
                                                Some(now + std::time::Duration::from_millis(420));
                                        }
                                        false
                                    } else if dock_reveal_until.map(|u| now < u).unwrap_or(false) {
                                        false
                                    } else {
                                        dock_reveal_until = None;
                                        true
                                    };

                                    if Some(dock_auto_hidden) != last_dock_auto_hidden {
                                        last_dock_auto_hidden = Some(dock_auto_hidden);
                                        let _ = hit_app.emit_to(
                                            "dock",
                                            "island://dock-visibility",
                                            json!({ "autoHidden": dock_auto_hidden }),
                                        );
                                    }

                                    let dock_ignore =
                                        dock_auto_hidden || (!inside_dock && !ov.dock_menu_open);
                                    if Some(dock_ignore) != last_dock_ignore {
                                        let app_d = hit_app.clone();
                                        let _ = hit_app.run_on_main_thread(move || {
                                            if let Some(dwin) = app_d.get_webview_window("dock") {
                                                let _ = dwin.set_ignore_cursor_events(dock_ignore);
                                                if let Ok(dh) = dwin.hwnd() {
                                                    win32_overlay::ensure_dock_no_activate(
                                                        dh.0 as isize,
                                                    );
                                                }
                                            }
                                        });
                                        last_dock_ignore = Some(dock_ignore);
                                    }
                                }
                            }
                        }

                        let mut peek_active = false;
                        if is_fs_cached && ov.peek_over_fullscreen && !ov.island_hidden {
                            let factor = (ov.scale_pct / 100.0).clamp(0.7, 1.5);
                            let pill_half_w = ((ov.collapsed_width / 2.0 + 32.0) * factor).round() as i32;
                            let band_h = ((ov.collapsed_height + 28.0) * factor).round() as i32;
                            let at_top_edge = win32_overlay::is_cursor_near_island_top(raw, 8, None);
                            let in_revealed_band =
                                win32_overlay::is_cursor_near_island_top(raw, band_h, Some(pill_half_w));
                            let now = std::time::Instant::now();
                            if at_top_edge {
                                let started = top_edge_since.get_or_insert(now);
                                if now.duration_since(*started) >= std::time::Duration::from_millis(450) {
                                    peek_until = Some(now + std::time::Duration::from_millis(900));
                                }
                            } else {
                                top_edge_since = None;
                            }
                            if !hidden_by_fs && in_revealed_band && peek_until.is_some() {
                                peek_until = Some(now + std::time::Duration::from_millis(650));
                            }
                            peek_active = peek_until.map(|u| now < u).unwrap_or(false);
                            if !peek_active {
                                peek_until = None;
                            }
                        } else {
                            top_edge_since = None;
                            peek_until = None;
                        }

                        if !ov.island_hidden
                            && ov.hide_in_fullscreen
                            && !ov.expanded
                            && !ov.modal_open
                            && !ov.selection_active
                        {
                            let should_hide = is_fs_cached && !peek_active;
                            if should_hide != hidden_by_fs {
                                let app_m = hit_app.clone();
                                let _ = hit_app.run_on_main_thread(move || {
                                    if let Some(win) = app_m.get_webview_window("main") {
                                        if should_hide {
                                            hide_main_overlay(&win);
                                        } else {
                                            show_main_overlay_non_activating(&win);
                                        }
                                    }
                                });
                                hidden_by_fs = should_hide;
                            }
                        } else if hidden_by_fs && !ov.island_hidden {
                            let app_m = hit_app.clone();
                            let _ = hit_app.run_on_main_thread(move || {
                                if let Some(win) = app_m.get_webview_window("main") {
                                    show_main_overlay_non_activating(&win);
                                }
                            });
                            hidden_by_fs = false;
                        }

                        if ov.island_hidden || hidden_by_fs {
                            next_sleep_ms = if is_fs_cached && ov.peek_over_fullscreen && !ov.island_hidden {
                                80
                            } else {
                                120
                            };
                            if last_ignore != Some(true) {
                                let app_m = hit_app.clone();
                                let _ = hit_app.run_on_main_thread(move || {
                                    if let Some(win) = app_m.get_webview_window("main") {
                                        let _ = win.set_ignore_cursor_events(true);
                                    }
                                });
                                last_ignore = Some(true);
                            }
                            if was_in_zone {
                                was_in_zone = false;
                                let _ = hit_app.emit(
                                    "island://cursor-move",
                                    json!({ "x": -9999.0, "y": -9999.0, "inZone": false }),
                                );
                            }
                            continue;
                        }

                        let should_ignore = if ov.selection_active || ov.modal_open {
                            next_sleep_ms = 16;
                            false
                        } else if let Some((cx, cy, wx, wy, w_px, scale)) =
                            win32_overlay::get_cursor_and_window_pos(raw)
                        {
                            let factor = (ov.scale_pct / 100.0).clamp(0.7, 1.5);
                            let local_x = (cx - wx) as f64 / scale.max(1.0);
                            let local_y = (cy - wy) as f64 / scale.max(1.0);
                            let win_w_logical = (w_px as f64) / scale.max(1.0);
                            let center_x = win_w_logical / 2.0;

                            let zone_half_w = if ov.expanded {
                                430.0 * factor
                            } else {
                                (ov.collapsed_width / 2.0 + 96.0) * factor
                            };
                            let zone_max_y = if ov.expanded {
                                500.0 * factor
                            } else {
                                (ov.collapsed_height + 100.0) * factor
                            };
                            let in_zone_now = (local_x - center_x).abs() <= zone_half_w
                                && local_y >= -4.0
                                && local_y <= zone_max_y;

                            next_sleep_ms = if in_zone_now || ov.expanded || ov.has_live_card {
                                8
                            } else {
                                45
                            };

                            if (cx, cy) != last_cursor_px {
                                last_cursor_px = (cx, cy);
                                if in_zone_now || was_in_zone {
                                    let _ = hit_app.emit(
                                        "island://cursor-move",
                                        json!({
                                            "x": local_x,
                                            "y": local_y,
                                            "inZone": in_zone_now
                                        }),
                                    );
                                }
                            }
                            was_in_zone = in_zone_now;

                            if ov.through_mode && !ov.expanded && !ov.has_live_card {
                                true
                            } else if ov.expanded {
                                let half_w = (800.0 / 2.0 + 12.0) * factor;
                                let max_h = (448.0 + 14.0) * factor;
                                let inside = (local_x - center_x).abs() <= half_w
                                    && local_y >= -2.0
                                    && local_y <= max_h;
                                !inside
                            } else if ov.has_live_card {
                                let half_w = (ov.collapsed_width.max(510.0) / 2.0 + 22.0) * factor;
                                let max_h = (ov.collapsed_height + 24.0) * factor;
                                let inside = (local_x - center_x).abs() <= half_w
                                    && local_y >= -2.0
                                    && local_y <= max_h;
                                !inside
                            } else {
                                let half_w = (ov.collapsed_width / 2.0 + 6.0) * factor;
                                let max_h = (ov.collapsed_height + 6.0) * factor;
                                let inside = (local_x - center_x).abs() <= half_w
                                    && local_y >= -2.0
                                    && local_y <= max_h;
                                !inside
                            }
                        } else {
                            next_sleep_ms = 45;
                            continue;
                        };

                        if Some(should_ignore) != last_ignore {
                            let app_m = hit_app.clone();
                            let _ = hit_app.run_on_main_thread(move || {
                                if let Some(win) = app_m.get_webview_window("main") {
                                    let _ = win.set_ignore_cursor_events(should_ignore);
                                    if let Ok(hwnd) = win.hwnd() {
                                        win32_overlay::ensure_overlay_topmost_toolwindow(hwnd.0 as isize);
                                    }
                                }
                            });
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
                let clip_ignored = clipboard_ignored_apps.clone();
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
                        let is_ignored = clip_ignored
                            .try_read()
                            .map(|list| list.iter().any(|s| s.eq_ignore_ascii_case(&src_app)))
                            .unwrap_or(false);
                        if is_ignored {
                            continue;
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
                        let folder_str = wallpaper::normalize_os_path_string(&dl_dir);
                        std::thread::spawn(move || {
                            use notify::{RecursiveMode, Watcher};
                            use std::collections::HashMap;
                            let dl_app_cb = dl_app.clone();
                            let recent_done: Mutex<HashMap<String, std::time::Instant>> =
                                Mutex::new(HashMap::new());
                            let mut watcher = match notify::recommended_watcher(
                                move |res: Result<notify::Event, notify::Error>| {
                                    if let Ok(ev) = res {
                                        for p in ev.paths {
                                            let Some(name) = p.file_name().and_then(|s| s.to_str()) else { continue; };
                                            let lower = name.to_lowercase();
                                            if lower == "desktop.ini"
                                                || lower == "thumbs.db"
                                                || lower == ".ds_store"
                                                || lower.starts_with('.')
                                            {
                                                continue;
                                            }
                                            let in_progress = lower.ends_with(".crdownload")
                                                || lower.ends_with(".part")
                                                || lower.ends_with(".tmp")
                                                || lower.ends_with(".opdownload")
                                                || lower.ends_with(".download");
                                            let full_path = wallpaper::normalize_os_path_string(&p);
                                            let meta = std::fs::metadata(&p).ok();
                                            let is_file = meta.as_ref().map(|m| m.is_file()).unwrap_or(false);
                                            let size_mb = meta
                                                .map(|m| (m.len() as f64) / 1_048_576.0)
                                                .unwrap_or(0.0);
                                            if in_progress {
                                                let _ = dl_app_cb.emit(
                                                    "island://download-state",
                                                    json!({
                                                        "active": true,
                                                        "fileName": name,
                                                        "filePath": full_path,
                                                        "folderPath": folder_str,
                                                        "downloadedMb": size_mb,
                                                        "totalMb": (size_mb + 2.0).max(1.0),
                                                        "speedMbps": 4.2,
                                                        "progressPct": 60
                                                    }),
                                                );
                                            } else if is_file
                                                && matches!(
                                                    ev.kind,
                                                    notify::EventKind::Create(_) | notify::EventKind::Modify(_)
                                                )
                                            {
                                                let dedup_key = full_path.to_lowercase();
                                                let mut skip = false;
                                                if let Ok(mut map) = recent_done.lock() {
                                                    let now = std::time::Instant::now();
                                                    map.retain(|_, ts| now.duration_since(*ts).as_millis() < 10_000);
                                                    if let Some(prev) = map.get(&dedup_key) {
                                                        if now.duration_since(*prev).as_millis() < 2500 {
                                                            skip = true;
                                                        }
                                                    }
                                                    if !skip {
                                                        map.insert(dedup_key, now);
                                                    }
                                                }
                                                if skip {
                                                    continue;
                                                }
                                                let _ = dl_app_cb.emit(
                                                    "island://download-state",
                                                    json!({
                                                        "active": false,
                                                        "completed": true,
                                                        "fileName": name,
                                                        "filePath": full_path,
                                                        "folderPath": folder_str,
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

            match (|| -> Result<TrayIcon, String> {
                let open_item = MenuItem::with_id(app, "toggle", "Показать / Скрыть остров", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let settings_item = MenuItem::with_id(app, "settings", "Настройки", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let quit_item = MenuItem::with_id(app, "quit", "Выйти из Island", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let menu = Menu::with_items(app, &[&open_item, &settings_item, &quit_item])
                    .map_err(|e| e.to_string())?;

                let icon = match app.default_window_icon() {
                    Some(img) => tauri::image::Image::new_owned(
                        img.rgba().to_vec(),
                        img.width(),
                        img.height(),
                    ),
                    None => build_fallback_tray_icon(),
                };
                let tray_ov = overlay.clone();
                let tray_vis = visibility_gen.clone();
                let tray_ov_click = overlay.clone();
                let tray_vis_click = visibility_gen.clone();

                TrayIconBuilder::with_id("main-tray")
                    .icon(icon)
                    .tooltip("Island")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_tray_icon_event(move |tray_icon, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app_handle = tray_icon.app_handle();
                            toggle_island_visibility(app_handle, &tray_ov_click, &tray_vis_click, None);
                        }
                    })
                    .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                        "toggle" => {
                            toggle_island_visibility(app_handle, &tray_ov, &tray_vis, None);
                        }
                        "settings" => {
                            let app_s = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = open_settings_window(app_s, None).await;
                            });
                        }
                        "quit" => {
                            cleanup_overlay_on_exit(app_handle);
                            let app_exit = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                tokio::time::sleep(std::time::Duration::from_millis(60)).await;
                                app_exit.exit(0);
                            });
                        }
                        _ => {}
                    })
                    .build(app)
                    .map_err(|e| e.to_string())
            })() {
                Ok(tray) => {
                    app.manage(TrayHolder(Mutex::new(Some(tray))));
                }
                Err(err) => {
                    storage::log_diag(&format!("Tray creation warning: {err}"));
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap_app,
            update_settings,
            get_system_controls,
            update_system_controls,
            connect_wifi_network,
            launch_task_manager,
            open_bluetooth_settings,
            open_vpn_settings,
            get_audio_state,
            update_audio_state,
            set_audio_session_volume,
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
            list_installed_apps,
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
            notify_island_ready,
            notify_dock_ready,
            sync_island_window_state,
            sync_dock_window_state,
            get_dock_windows,
            focus_dock_window,
            close_dock_window,
            sync_dock_snapshot,
            dock_dispatch_command,
            get_hotkey_statuses,
            set_island_hidden,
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
            reveal_in_folder,
            open_settings_window,
            close_settings_window,
            quit_app,
            list_clipboard_records,
            list_wallpapers,
            pick_wallpaper_folder,
            get_wallpaper_monitors,
            apply_wallpaper,
            stop_live_wallpaper,
            dragshift_trigger_action,
            dragshift_close,
            dragshift_open_file,
            dragshift_undo,
        ])
        .build(tauri::generate_context!());

    match app_build {
        Ok(app) => {
            app.run(|_app_handle, event| {
                if matches!(
                    event,
                    tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
                ) {
                    win32_overlay::restore_windows_taskbars(true);
                }
            });
        }
        Err(err) => {
            win32_overlay::restore_windows_taskbars(true);
            storage::log_diag(&format!("Error building Island Tauri application: {err}"));
        }
    }
}
