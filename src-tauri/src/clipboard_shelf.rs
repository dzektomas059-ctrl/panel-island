use axum::{
    extract::{Multipart, Path, State},
    http::StatusCode,
    response::{Html, IntoResponse, Json},
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneShareSessionInfo {
    pub token: String,
    pub share_url: String,
    pub qr_svg: String,
    pub connected: bool,
}

#[derive(Clone)]
pub struct PhoneShareState {
    pub token: Arc<Mutex<String>>,
    pub connected: Arc<Mutex<bool>>,
    pub shelf_dir: PathBuf,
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
            .min_dimensions(200, 200)
            .dark_color(svg::Color("#F2F5FB"))
            .light_color(svg::Color("#12151C"))
            .build(),
        Err(_) => String::new(),
    }
}

pub async fn start_phone_share_server(shelf_dir: PathBuf) -> Result<(u16, PhoneShareState), String> {
    let token = uuid::Uuid::new_v4().to_string().chars().take(10).collect::<String>();
    let state = PhoneShareState {
        token: Arc::new(Mutex::new(token)),
        connected: Arc::new(Mutex::new(false)),
        shelf_dir,
    };

    let app = Router::new()
        .route("/phone/{token}", get(serve_mobile_page))
        .route("/api/phone/upload/{token}", post(handle_mobile_upload))
        .with_state(state.clone());

    let listener = tokio::net::TcpListener::bind("0.0.0.0:0")
        .await
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();

    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    Ok((port, state))
}

async fn serve_mobile_page(
    Path(token): Path<String>,
    State(state): State<PhoneShareState>,
) -> impl IntoResponse {
    let active = state.token.lock().map(|g| g.clone()).unwrap_or_default();
    if token != active {
        return (StatusCode::FORBIDDEN, Html("<h3>Session expired</h3>".to_string()));
    }
    if let Ok(mut c) = state.connected.lock() {
        *c = true;
    }
    let html = format!(
        r#"<!doctype html><html><body style="background:#08090C;color:#F2F5FB;font-family:system-ui;padding:24px;">
        <h2>Island · Обмен с ПК</h2>
        <form action="/api/phone/upload/{token}" method="post" enctype="multipart/form-data">
          <input type="file" name="file" multiple /><br/><br/>
          <button type="submit" style="padding:10px 18px;border-radius:10px;background:#6E87FF;border:none;">Отправить на Полку</button>
        </form></body></html>"#
    );
    (StatusCode::OK, Html(html))
}

async fn handle_mobile_upload(
    Path(token): Path<String>,
    State(state): State<PhoneShareState>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    let active = state.token.lock().map(|g| g.clone()).unwrap_or_default();
    if token != active {
        return (StatusCode::FORBIDDEN, Json(serde_json::json!({"ok": false})));
    }
    let mut saved = Vec::new();
    while let Ok(Some(field)) = multipart.next_field().await {
        if let Some(name) = field.file_name().map(|s| s.to_string()) {
            if let Ok(bytes) = field.bytes().await {
                let target = state.shelf_dir.join(&name);
                if tokio::fs::write(&target, &bytes).await.is_ok() {
                    saved.push(name);
                }
            }
        }
    }
    (StatusCode::OK, Json(serde_json::json!({"ok": true, "files": saved})))
}

#[cfg(windows)]
pub fn paste_text_via_sendinput(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_V,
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
                } else {
                    let _ = hmem;
                }
            }
            let _ = CloseClipboard();
        }

        // Send Ctrl+V without stealing foreground focus
        let make_key = |vk: u16, flags: u32| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY(vk),
                    wScan: 0,
                    dwFlags: windows::Win32::UI::Input::KeyboardAndMouse::KEYBD_EVENT_FLAGS(flags),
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
