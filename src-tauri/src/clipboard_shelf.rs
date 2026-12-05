use crate::media_audio::{get_master_volume_pct, ExternalMediaHub, ExternalMediaInput};
use crate::storage::{AppStorage, ClipboardRecord, ShelfRecord};
use axum::{
    body::Body,
    extract::{Multipart, Path, State},
    http::{header, StatusCode},
    response::{Html, IntoResponse, Json, Response},
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneShareSessionInfo {
    pub token: String,
    pub share_url: String,
    pub qr_data_url: String,
    pub connected: bool,
}

#[derive(Clone)]
pub struct PhoneShareState {
    pub token: Arc<Mutex<String>>,
    pub connected: Arc<Mutex<bool>>,
    pub port: Arc<Mutex<u16>>,
    pub storage: Arc<AppStorage>,
    pub app: AppHandle,
    pub external_media: Arc<ExternalMediaHub>,
    pub wallpaper: Arc<crate::wallpaper::WallpaperState>,
}

pub fn get_local_lan_ip() -> String {
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                if let IpAddr::V4(v4) = addr.ip() {
                    return v4.to_string();
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

pub fn generate_qr_svg(content: &str) -> String {
    use qrcode::render::svg;
    use qrcode::QrCode;
    match QrCode::new(content.as_bytes()) {
        Ok(code) => code
            .render::<svg::Color>()
            .min_dimensions(220, 220)
            .dark_color(svg::Color("#F2F5FB"))
            .light_color(svg::Color("#12151C"))
            .build(),
        Err(_) => String::new(),
    }
}

pub fn shelf_record_to_json(rec: &ShelfRecord, port: u16) -> Value {
    let base = if port > 0 {
        format!("http://127.0.0.1:{port}")
    } else {
        String::new()
    };
    let download_url = format!("{base}/api/shelf/download/{}", rec.id);
    let preview_url = if rec.mime_type.starts_with("image/") {
        Some(download_url.clone())
    } else {
        None
    };
    json!({
        "id": rec.id,
        "name": rec.name,
        "sizeBytes": rec.size_bytes,
        "mimeType": rec.mime_type,
        "ext": rec.ext,
        "source": rec.source,
        "previewUrl": preview_url,
        "downloadUrl": download_url,
        "createdAt": rec.created_at
    })
}

fn escape_html(str_val: &str) -> String {
    str_val
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn sanitize_filename(raw: &str) -> String {
    let base = std::path::Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.bin");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric()
                || matches!(c, '.' | '_' | '-' | ' ')
                || ('\u{0400}'..='\u{04FF}').contains(&c)
            {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.trim().is_empty() {
        "file.bin".to_string()
    } else {
        cleaned
    }
}

pub fn guess_mime_from_ext(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "log" | "md" => "text/plain; charset=utf-8",
        "json" => "application/json",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}

pub async fn start_phone_share_server(
    storage: Arc<AppStorage>,
    app: AppHandle,
    external_media: Arc<ExternalMediaHub>,
    wallpaper: Arc<crate::wallpaper::WallpaperState>,
) -> Result<PhoneShareState, String> {
    let token = uuid::Uuid::new_v4()
        .to_string()
        .replace('-', "")
        .chars()
        .take(12)
        .collect::<String>();
    let port_arc = Arc::new(Mutex::new(0u16));
    let state = PhoneShareState {
        token: Arc::new(Mutex::new(token)),
        connected: Arc::new(Mutex::new(false)),
        port: port_arc.clone(),
        storage,
        app,
        external_media,
        wallpaper,
    };

    let router = Router::new()
        .route("/phone/{token}", get(serve_mobile_page))
        .route("/api/phone/text/{token}", post(handle_phone_text))
        .route("/api/phone/upload/{token}", post(handle_mobile_upload))
        .route("/api/shelf/download/{id}", get(handle_shelf_download))
        .route("/api/media/external", post(handle_external_media_post))
        .route("/api/media/external/command", get(handle_external_media_commands))
        .route("/api/wallpaper/thumb/{id}", get(crate::wallpaper::handle_wallpaper_thumb))
        .route("/api/wallpaper/media/{id}", get(crate::wallpaper::handle_wallpaper_media))
        .with_state(state.clone());

    let listener = match tokio::net::TcpListener::bind("0.0.0.0:47921").await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind("0.0.0.0:0")
            .await
            .map_err(|e| e.to_string())?,
    };
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    if let Ok(mut p) = port_arc.lock() {
        *p = port;
    }

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    Ok(state)
}

async fn handle_external_media_post(
    State(state): State<PhoneShareState>,
    Json(body): Json<ExternalMediaInput>,
) -> impl IntoResponse {
    let vol = tokio::task::spawn_blocking(|| get_master_volume_pct().unwrap_or(62))
        .await
        .unwrap_or(62);
    let info = state.external_media.update_from_http(body, vol);
    let commands = state.external_media.drain_commands();
    let _ = state.app.emit("island://external-media-updated", &info);
    (StatusCode::OK, Json(json!({ "ok": true, "media": info, "commands": commands })))
}

async fn handle_external_media_commands(State(state): State<PhoneShareState>) -> impl IntoResponse {
    let commands = state.external_media.drain_commands();
    (StatusCode::OK, Json(json!({ "ok": true, "commands": commands })))
}

#[derive(Deserialize)]
struct PhoneTextPayload {
    text: String,
}

async fn handle_phone_text(
    Path(token): Path<String>,
    State(state): State<PhoneShareState>,
    Json(body): Json<PhoneTextPayload>,
) -> impl IntoResponse {
    let active = state.token.lock().map(|g| g.clone()).unwrap_or_default();
    if token != active {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "ok": false, "error": "Invalid session token" })),
        );
    }
    let text = body.text.trim().to_string();
    if text.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "Empty text" })),
        );
    }
    if let Ok(mut c) = state.connected.lock() {
        *c = true;
    }
    let record = ClipboardRecord {
        id: format!("clip-{}", &uuid::Uuid::new_v4().to_string()[..8]),
        kind: "text".to_string(),
        content: text.clone(),
        preview_text: text.chars().take(220).collect(),
        image_url: None,
        file_path: None,
        color_hex: None,
        source_app: "Phone".to_string(),
        pinned: false,
        created_at: chrono::Utc::now().timestamp_millis(),
    };
    let st = state.storage.clone();
    let rec_c = record.clone();
    let _ = tokio::task::spawn_blocking(move || st.insert_clipboard(&rec_c)).await;
    let _ = state.app.emit("island://phone-clipboard", &record);
    (StatusCode::OK, Json(json!({ "ok": true })))
}

async fn handle_mobile_upload(
    Path(token): Path<String>,
    State(state): State<PhoneShareState>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    let active = state.token.lock().map(|g| g.clone()).unwrap_or_default();
    if token != active {
        return (StatusCode::FORBIDDEN, Json(json!({ "ok": false })));
    }
    if let Ok(mut c) = state.connected.lock() {
        *c = true;
    }
    let port = state.port.lock().map(|g| *g).unwrap_or(0);
    let shelf_dir = state.storage.data_dir.join("shelf");
    let mut created_json = Vec::new();

    while let Ok(Some(field)) = multipart.next_field().await {
        if let Some(raw_name) = field.file_name().map(|s| s.to_string()) {
            let content_type = field.content_type().map(|s| s.to_string());
            if let Ok(bytes) = field.bytes().await {
                let safe_name = sanitize_filename(&raw_name);
                let now = chrono::Utc::now().timestamp_millis();
                let target = shelf_dir.join(format!("{now}_{safe_name}"));
                if tokio::fs::write(&target, &bytes).await.is_ok() {
                    let ext = std::path::Path::new(&safe_name)
                        .extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("FILE")
                        .to_uppercase();
                    let mime =
                        content_type.unwrap_or_else(|| guess_mime_from_ext(&ext).to_string());
                    let id = format!("shelf-{}", &uuid::Uuid::new_v4().to_string()[..8]);
                    let rec = ShelfRecord {
                        id,
                        name: safe_name,
                        size_bytes: bytes.len() as i64,
                        mime_type: mime,
                        ext,
                        source: "phone".to_string(),
                        stored_path: target.display().to_string(),
                        created_at: now,
                    };
                    let st = state.storage.clone();
                    let rec_c = rec.clone();
                    if let Ok(Ok(())) =
                        tokio::task::spawn_blocking(move || st.insert_shelf_item(&rec_c)).await
                    {
                        created_json.push(shelf_record_to_json(&rec, port));
                    }
                }
            }
        }
    }

    if !created_json.is_empty() {
        let _ = state.app.emit(
            "island://shelf-added",
            json!({ "source": "phone", "items": created_json, "phoneConnected": true }),
        );
    }

    (StatusCode::OK, Json(json!({ "ok": true, "items": created_json })))
}

async fn handle_shelf_download(
    Path(id): Path<String>,
    State(state): State<PhoneShareState>,
) -> Response {
    let st = state.storage.clone();
    let id_c = id.clone();
    let rec_opt = tokio::task::spawn_blocking(move || st.get_shelf_item(&id_c))
        .await
        .ok()
        .flatten();
    let Some(rec) = rec_opt else {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    };
    match tokio::fs::read(&rec.stored_path).await {
        Ok(bytes) => {
            let disp = format!("inline; filename=\"{}\"", escape_html(&rec.name));
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, rec.mime_type)
                .header(header::CONTENT_DISPOSITION, disp)
                .body(Body::from(bytes))
                .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Error").into_response())
        }
        Err(_) => (StatusCode::NOT_FOUND, "File missing").into_response(),
    }
}

async fn serve_mobile_page(
    Path(token): Path<String>,
    State(state): State<PhoneShareState>,
) -> impl IntoResponse {
    let active = state.token.lock().map(|g| g.clone()).unwrap_or_default();
    if token != active {
        return (
            StatusCode::NOT_FOUND,
            Html("<h3>Сессия Island устарела. Отсканируйте новый QR-код.</h3>".to_string()),
        );
    }
    if let Ok(mut c) = state.connected.lock() {
        *c = true;
    }
    let _ = state
        .app
        .emit("island://phone-connected", json!({ "connected": true }));

    let st = state.storage.clone();
    let shelf = tokio::task::spawn_blocking(move || st.list_shelf_items())
        .await
        .unwrap_or_default();
    let list_html: String = shelf
        .iter()
        .map(|s| {
            let safe_name = escape_html(&s.name);
            let safe_ext = escape_html(&s.ext);
            let kb = (s.size_bytes as f64 / 1024.0).round() as i64;
            format!(
                r#"<a href="/api/shelf/download/{id}" download="{safe_name}" style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#161922;border:1px solid rgba(200,220,255,0.08);border-radius:14px;color:#F2F5FB;text-decoration:none;margin-bottom:8px;"><span>{safe_name}</span><span style="color:#858EA3;font-size:12px;">{kb} KB · {safe_ext}</span></a>"#,
                id = escape_html(&s.id),
            )
        })
        .collect();

    let empty_block = if list_html.is_empty() {
        r#"<div style="color:#545C70;font-size:13px;">На полке пока пусто</div>"#.to_string()
    } else {
        list_html
    };

    let safe_token = escape_html(&token);
    let html = format!(
        r#"<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Island · Обмен с ПК</title>
</head>
<body style="margin:0;background:#08090C;color:#F2F5FB;font-family:system-ui,-apple-system,sans-serif;padding:20px;max-width:480px;margin-inline:auto;">
  <h1 style="font-size:20px;margin:0 0 6px;">Island · Полка и Буфер</h1>
  <p style="color:#858EA3;font-size:13px;margin:0 0 18px;">Прямая передача на ПК в локальной сети</p>
  <form id="txtForm" style="display:flex;gap:8px;margin-bottom:16px;">
    <input id="txt" placeholder="Текст или ссылка в буфер ПК..." style="flex:1;padding:12px;border-radius:12px;border:1px solid rgba(200,220,255,0.1);background:#12151C;color:#F2F5FB;font-size:14px;">
    <button type="submit" style="padding:12px 16px;border-radius:12px;border:none;background:#6E87FF;color:#08090C;font-weight:600;">Отправить</button>
  </form>
  <label style="display:block;padding:18px;border:1.5px dashed rgba(200,220,255,0.18);border-radius:16px;text-align:center;background:#12151C;margin-bottom:20px;cursor:pointer;">
    <input id="fileInp" type="file" multiple style="display:none">
    <span style="font-size:14px;font-weight:500;">Выбрать фото или файлы для Полки ПК</span>
  </label>
  <div id="status" style="font-size:12px;color:#6E87FF;margin-bottom:12px;"></div>
  <h2 style="font-size:14px;color:#858EA3;margin:0 0 10px;">Файлы на Полке ПК ({count})</h2>
  <div>{empty_block}</div>
  <script>
    const statusEl = document.getElementById('status');
    document.getElementById('txtForm').onsubmit = async (e) => {{
      e.preventDefault();
      const v = document.getElementById('txt').value;
      if (!v) return;
      await fetch('/api/phone/text/{safe_token}', {{ method:'POST', headers:{{'Content-Type':'application/json'}}, body: JSON.stringify({{text:v}}) }});
      document.getElementById('txt').value = '';
      statusEl.textContent = 'Текст отправлен в буфер ПК!';
    }};
    document.getElementById('fileInp').onchange = async (e) => {{
      const fd = new FormData();
      for (const f of e.target.files) fd.append('files', f);
      statusEl.textContent = 'Загрузка...';
      await fetch('/api/phone/upload/{safe_token}', {{ method:'POST', body: fd }});
      statusEl.textContent = 'Файлы отправлены на Полку ПК!';
      setTimeout(() => location.reload(), 600);
    }};
  </script>
</body>
</html>"#,
        count = shelf.len()
    );
    (StatusCode::OK, Html(html))
}

#[cfg(windows)]
pub fn get_clipboard_seq_win32() -> u32 {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    unsafe { GetClipboardSequenceNumber() }
}

#[cfg(not(windows))]
pub fn get_clipboard_seq_win32() -> u32 {
    0
}

#[cfg(windows)]
pub fn get_foreground_exe_name() -> String {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return "Windows".to_string();
        }
        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return "Windows".to_string();
        }
        let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return "Windows".to_string();
        };
        let mut buf = [0u16; 260];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            hproc,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(hproc);
        if !ok || len == 0 {
            return "Windows".to_string();
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        std::path::Path::new(&full)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Windows")
            .to_string()
    }
}

#[cfg(not(windows))]
pub fn get_foreground_exe_name() -> String {
    "Windows".to_string()
}

#[cfg(windows)]
pub fn read_clipboard_text_win32() -> Option<String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};

    unsafe {
        if IsClipboardFormatAvailable(13).is_err() {
            return None;
        }
        if OpenClipboard(None).is_err() {
            return None;
        }
        let mut result: Option<String> = None;
        if let Ok(handle) = GetClipboardData(13) {
            let hglobal = HGLOBAL(handle.0);
            let ptr = GlobalLock(hglobal) as *const u16;
            if !ptr.is_null() {
                let mut len = 0usize;
                while len < 512_000 && *ptr.add(len) != 0 {
                    len += 1;
                }
                let slice = std::slice::from_raw_parts(ptr, len);
                let text = String::from_utf16_lossy(slice);
                if !text.trim().is_empty() {
                    result = Some(text);
                }
                let _ = GlobalUnlock(hglobal);
            }
        }
        let _ = CloseClipboard();
        result
    }
}

#[cfg(not(windows))]
pub fn read_clipboard_text_win32() -> Option<String> {
    None
}

#[cfg(windows)]
pub fn paste_text_via_sendinput(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY, VK_CONTROL, VK_V,
    };

    unsafe {
        if OpenClipboard(None).is_ok() {
            let _ = EmptyClipboard();
            let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes_len = wide.len() * 2;
            if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, bytes_len) {
                let ptr = GlobalLock(hmem) as *mut u16;
                if !ptr.is_null() {
                    std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
                    let _ = GlobalUnlock(hmem);
                    let _ = SetClipboardData(13, Some(HANDLE(hmem.0))); // CF_UNICODETEXT
                }
            }
            let _ = CloseClipboard();
        }

        let make_key = |vk: u16, flags: u32| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    wScan: 0,
                    dwFlags: KEYBD_EVENT_FLAGS(flags),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        let inputs = [
            make_key(VK_CONTROL.0, 0),
            make_key(VK_V.0, 0),
            make_key(VK_V.0, KEYEVENTF_KEYUP.0),
            make_key(VK_CONTROL.0, KEYEVENTF_KEYUP.0),
        ];
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn paste_text_via_sendinput(_text: &str) -> Result<(), String> {
    Ok(())
}
