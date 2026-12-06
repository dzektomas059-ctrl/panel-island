use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
#[cfg(windows)]
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};

pub const DRAGSHIFT_WIN_SIZE: i32 = 360;
const DRAGSHIFT_INNER_R: f64 = 40.0;
const DRAGSHIFT_OUTER_R: f64 = 168.0;

static DRAGSHIFT_OPEN: AtomicBool = AtomicBool::new(false);
static DRAGSHIFT_LBUTTON_DOWN: AtomicBool = AtomicBool::new(false);
static DRAGSHIFT_SHIFT_DOWN: AtomicBool = AtomicBool::new(false);
static DRAGSHIFT_WAIT_DROP: AtomicBool = AtomicBool::new(false);
static DRAGSHIFT_PAGE_IDX: AtomicU8 = AtomicU8::new(0); // 0 = images, 1 = pdf
static LAST_MOVE_X: AtomicI32 = AtomicI32::new(i32::MIN);
static LAST_MOVE_Y: AtomicI32 = AtomicI32::new(i32::MIN);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DragShiftResult {
    pub action: String,
    pub action_label: String,
    pub output_path: String,
    pub output_name: String,
    pub created_paths: Vec<String>,
    pub input_count: usize,
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub folder_path: Option<String>,
}

#[derive(Default)]
pub struct DragShiftRuntime {
    pub current_files: Mutex<Vec<String>>,
    pub hovered_sector: AtomicI32,
}

impl DragShiftRuntime {
    pub fn set_files(&self, files: Vec<String>) {
        if let Ok(mut g) = self.current_files.lock() {
            *g = files;
        }
    }

    pub fn get_files(&self) -> Vec<String> {
        self.current_files
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }
}

pub fn page_str_from_idx(idx: u8) -> &'static str {
    if idx == 1 {
        "pdf"
    } else {
        "images"
    }
}

pub fn classify_files(paths: &[String]) -> (&'static str, &'static str) {
    if paths.is_empty() {
        return ("unknown", "images");
    }
    let mut img = 0usize;
    let mut pdf = 0usize;
    let mut other = 0usize;
    for p in paths {
        let ext = Path::new(p)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        match ext.as_str() {
            "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif" | "ico" => img += 1,
            "pdf" => pdf += 1,
            _ => other += 1,
        }
    }
    let category = if img > 0 && pdf == 0 && other == 0 {
        "image"
    } else if pdf > 0 && img == 0 && other == 0 {
        "pdf"
    } else if img > 0 || pdf > 0 {
        "mixed"
    } else {
        "unknown"
    };
    let page = if category == "pdf" { "pdf" } else { "images" };
    (category, page)
}

pub fn hit_test_sector(dx: f64, dy: f64, sector_count: usize) -> i32 {
    if !dx.is_finite() || !dy.is_finite() || sector_count == 0 {
        return -1;
    }
    let dist = dx.hypot(dy);
    if dist < DRAGSHIFT_INNER_R || dist > DRAGSHIFT_OUTER_R {
        return -1;
    }
    let step_deg = 360.0 / (sector_count as f64);
    let angle_deg = dx.atan2(-dy).to_degrees();
    let shifted = ((angle_deg + step_deg / 2.0) % 360.0 + 360.0) % 360.0;
    ((shifted / step_deg).floor() as usize % sector_count) as i32
}

pub fn action_for_sector(page: &str, sector_idx: i32) -> Option<&'static str> {
    match (page, sector_idx) {
        ("images", 0) => Some("to_jpg"),
        ("images", 1) => Some("to_png"),
        ("images", 2) => Some("to_webp"),
        ("images", 3) => Some("compress"),
        ("images", 4) => Some("resize_50"),
        ("images", 5) => Some("strip_exif"),
        ("pdf", 0) => Some("images_to_pdf"),
        ("pdf", 1) => Some("pdf_merge"),
        ("pdf", 2) => Some("pdf_split"),
        ("pdf", 3) => Some("pdf_rotate_90"),
        ("pdf", 4) => Some("to_ico"),
        ("pdf", 5) => Some("resize_1920"),
        _ => None,
    }
}

pub fn action_label_ru(action: &str) -> &'static str {
    match action {
        "to_jpg" => "Конвертация в JPG",
        "to_png" => "Конвертация в PNG",
        "to_webp" => "Конвертация в WEBP",
        "to_ico" => "Иконка ICO",
        "compress" => "Сжатие",
        "resize_50" => "Уменьшение 50%",
        "resize_1920" => "Ресайз до 1920px",
        "strip_exif" => "Очистка EXIF",
        "images_to_pdf" => "Сборка PDF",
        "pdf_merge" => "Склейка PDF",
        "pdf_split" => "Разбиение PDF",
        "pdf_rotate_90" => "Поворот PDF 90°",
        _ => "DragShift",
    }
}

pub fn ensure_dragshift_window_created(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(win) = app.get_webview_window("dragshift") {
        return Some(win);
    }
    let builder = WebviewWindowBuilder::new(
        app,
        "dragshift",
        WebviewUrl::App("index.html?window=dragshift".into()),
    )
    .title("Island DragShift")
    .inner_size(DRAGSHIFT_WIN_SIZE as f64, DRAGSHIFT_WIN_SIZE as f64)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .shadow(false)
    .visible(false)
    .background_color(tauri::window::Color(0, 0, 0, 0));

    match builder.build() {
        Ok(win) => {
            let _ = win.set_ignore_cursor_events(false);
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                apply_dragshift_window_styles(hwnd.0 as isize);
            }
            Some(win)
        }
        Err(_) => None,
    }
}

#[cfg(windows)]
fn apply_dragshift_window_styles(hwnd_raw: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_TOPMOST,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        // Must have WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW and MUST NOT have WS_EX_TRANSPARENT
        // so Explorer OLE DoDragDrop can deliver DragDrop events cleanly without stealing focus.
        let next_style = (ex_style
            | (WS_EX_TOPMOST.0 as isize)
            | (WS_EX_TOOLWINDOW.0 as isize)
            | (WS_EX_NOACTIVATE.0 as isize))
            & !(WS_EX_TRANSPARENT.0 as isize);
        if next_style != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_style);
        }
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
}

#[cfg(windows)]
fn show_dragshift_at_cursor_win32(hwnd_raw: isize, cx: i32, cy: i32) {
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, GetDpiForWindow, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SW_SHOWNOACTIVATE,
    };

    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        apply_dragshift_window_styles(hwnd_raw);

        let pt = POINT { x: cx, y: cy };
        let monitor = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let mut dpi_x = 96u32;
        let mut dpi_y = 96u32;
        if GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_err()
            || dpi_x == 0
        {
            dpi_x = GetDpiForWindow(hwnd).max(96);
        }
        let scale = (dpi_x as f64) / 96.0;
        let phys_size = ((DRAGSHIFT_WIN_SIZE as f64) * scale).round() as i32;

        let (mut left, mut top) = (cx - phys_size / 2, cy - phys_size / 2);
        if GetMonitorInfoW(monitor, &mut mi).as_bool() {
            let max_left = (mi.rcMonitor.right - phys_size).max(mi.rcMonitor.left);
            let max_top = (mi.rcMonitor.bottom - phys_size).max(mi.rcMonitor.top);
            left = left.clamp(mi.rcMonitor.left, max_left);
            top = top.clamp(mi.rcMonitor.top, max_top);
        }

        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            left,
            top,
            phys_size,
            phys_size,
            SWP_NOACTIVATE,
        );
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
}

#[cfg(windows)]
fn hide_dragshift_win32(hwnd_raw: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
    unsafe {
        let _ = ShowWindow(HWND(hwnd_raw as *mut _), SW_HIDE);
    }
}

pub fn hide_dragshift_window(app: &AppHandle, runtime: &Arc<DragShiftRuntime>) {
    DRAGSHIFT_OPEN.store(false, Ordering::SeqCst);
    DRAGSHIFT_WAIT_DROP.store(false, Ordering::SeqCst);
    runtime.hovered_sector.store(-1, Ordering::SeqCst);
    LAST_MOVE_X.store(i32::MIN, Ordering::Relaxed);
    LAST_MOVE_Y.store(i32::MIN, Ordering::Relaxed);

    let _ = app.emit_to("dragshift", "island://dragshift-close", json!({}));
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("dragshift") {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                hide_dragshift_win32(hwnd.0 as isize);
            }
            #[cfg(not(windows))]
            let _ = win.hide();
        }
    });
}

#[cfg(windows)]
fn emit_cursor_hover_from_phys(app: &AppHandle, runtime: &Arc<DragShiftRuntime>, cx: i32, cy: i32) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

    let Some(win) = app.get_webview_window("dragshift") else {
        return;
    };
    let Ok(hwnd_tauri) = win.hwnd() else {
        return;
    };
    let hwnd = HWND(hwnd_tauri.0 as *mut _);
    unsafe {
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return;
        }
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = (dpi / 96.0).max(1.0);
        let local_x = ((cx - rect.left) as f64) / scale;
        let local_y = ((cy - rect.top) as f64) / scale;
        update_hover_logical(app, runtime, local_x, local_y);
    }
}

pub fn update_hover_logical(
    app: &AppHandle,
    runtime: &Arc<DragShiftRuntime>,
    local_x: f64,
    local_y: f64,
) {
    if !DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
        return;
    }
    let half = (DRAGSHIFT_WIN_SIZE as f64) / 2.0;
    let sector = hit_test_sector(local_x - half, local_y - half, 6);
    runtime.hovered_sector.store(sector, Ordering::SeqCst);
    let _ = app.emit_to(
        "dragshift",
        "island://dragshift-hover",
        json!({ "localX": local_x, "localY": local_y }),
    );
}

pub fn update_files_on_drag_enter(
    app: &AppHandle,
    runtime: &Arc<DragShiftRuntime>,
    paths: Vec<String>,
) {
    if paths.is_empty() || !DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
        return;
    }
    let (category, suggested_page) = classify_files(&paths);
    let was_empty = runtime.get_files().is_empty();
    runtime.set_files(paths.clone());
    if was_empty && suggested_page == "pdf" {
        DRAGSHIFT_PAGE_IDX.store(1, Ordering::SeqCst);
    }
    let page = page_str_from_idx(DRAGSHIFT_PAGE_IDX.load(Ordering::SeqCst));
    let _ = app.emit_to(
        "dragshift",
        "island://dragshift-files",
        json!({
            "files": paths,
            "category": category,
            "page": page,
        }),
    );
}

#[cfg(windows)]
fn read_selected_explorer_files() -> Vec<String> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IServiceProvider,
        CLSCTX_ALL, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Shell::{
        IShellBrowser, IShellItemArray, IShellWindows, IWebBrowserApp, ShellWindows,
        SID_STopLevelBrowser, SIGDN_FILESYSPATH, SVGIO_SELECTION,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    let mut out = Vec::new();
    unsafe {
        let hr_init = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let should_uninit = hr_init.is_ok();

        let result = (|| -> windows::core::Result<()> {
            let shell_windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL)?;
            let count = shell_windows.Count()?;
            let fg_raw = GetForegroundWindow().0 as isize;

            let mut fallback_items: Vec<String> = Vec::new();
            for i in 0..count {
                let idx_var = VARIANT::from(i);
                let Ok(disp) = shell_windows.Item(&idx_var) else {
                    continue;
                };
                let is_fg = disp
                    .cast::<IWebBrowserApp>()
                    .and_then(|wb| wb.HWND())
                    .map(|h| h.0 == fg_raw)
                    .unwrap_or(false);

                let Ok(sp) = disp.cast::<IServiceProvider>() else {
                    continue;
                };
                let Ok(browser) = sp.QueryService::<IShellBrowser>(&SID_STopLevelBrowser) else {
                    continue;
                };
                let Ok(view) = browser.QueryActiveShellView() else {
                    continue;
                };
                let Ok(items) = view.GetItemObject::<IShellItemArray>(SVGIO_SELECTION)
                else {
                    continue;
                };
                let n = items.GetCount().unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let mut paths = Vec::with_capacity(n as usize);
                for j in 0..n {
                    if let Ok(item) = items.GetItemAt(j) {
                        if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                            if let Ok(s) = pwstr.to_string() {
                                if !s.trim().is_empty() {
                                    paths.push(s);
                                }
                            }
                            CoTaskMemFree(Some(pwstr.0 as *const _));
                        }
                    }
                }
                if !paths.is_empty() {
                    if is_fg {
                        out = paths;
                        break;
                    } else if fallback_items.is_empty() {
                        fallback_items = paths;
                    }
                }
            }
            if out.is_empty() {
                out = fallback_items;
            }
            Ok(())
        })();

        let _ = result;
        if should_uninit {
            CoUninitialize();
        }
    }
    out
}

#[cfg(not(windows))]
fn read_selected_explorer_files() -> Vec<String> {
    Vec::new()
}

pub fn handle_window_drop(
    app: &AppHandle,
    runtime: &Arc<DragShiftRuntime>,
    dropped_paths: Vec<String>,
    local_x: f64,
    local_y: f64,
) {
    let was_open = DRAGSHIFT_OPEN.load(Ordering::SeqCst);
    let last_hovered = runtime.hovered_sector.load(Ordering::SeqCst);
    let page_idx = DRAGSHIFT_PAGE_IDX.load(Ordering::SeqCst);
    let page = page_str_from_idx(page_idx);

    let files = if !dropped_paths.is_empty() {
        dropped_paths
    } else {
        runtime.get_files()
    };

    hide_dragshift_window(app, runtime);
    if !was_open || files.is_empty() {
        return;
    }

    let half = (DRAGSHIFT_WIN_SIZE as f64) / 2.0;
    let drop_sector = hit_test_sector(local_x - half, local_y - half, 6);
    let sector = if drop_sector >= 0 {
        drop_sector
    } else {
        last_hovered
    };
    if sector < 0 {
        return;
    }

    let Some(action) = action_for_sector(page, sector) else {
        return;
    };
    spawn_process_action(app.clone(), action.to_string(), files);
}

pub fn spawn_process_action(app: AppHandle, action: String, files: Vec<String>) {
    let action_c = action.clone();
    let files_c = files.clone();
    tauri::async_runtime::spawn(async move {
        match tokio::task::spawn_blocking(move || execute_dragshift_action(&action_c, &files_c))
            .await
        {
            Ok(Ok(res)) => {
                let _ = app.emit_to("main", "island://dragshift-result", &res);
            }
            Ok(Err(err)) => {
                let _ = app.emit_to(
                    "main",
                    "island://dragshift-error",
                    json!({ "error": err }),
                );
            }
            Err(err) => {
                let _ = app.emit_to(
                    "main",
                    "island://dragshift-error",
                    json!({ "error": err.to_string() }),
                );
            }
        }
    });
}

#[cfg(windows)]
enum HookSignal {
    OpenAt { x: i32, y: i32 },
    CyclePage,
    MouseMoved { x: i32, y: i32 },
    MouseReleased,
    Close,
}

#[cfg(windows)]
static HOOK_TX: std::sync::OnceLock<tokio::sync::mpsc::UnboundedSender<HookSignal>> =
    std::sync::OnceLock::new();

#[cfg(windows)]
unsafe extern "system" fn mouse_hook_proc(
    ncode: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, HC_ACTION, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE,
    };

    if ncode == HC_ACTION as i32 && lparam.0 != 0 {
        let msg = wparam.0 as u32;
        let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        match msg {
            WM_LBUTTONDOWN => {
                DRAGSHIFT_LBUTTON_DOWN.store(true, Ordering::Relaxed);
            }
            WM_LBUTTONUP => {
                DRAGSHIFT_LBUTTON_DOWN.store(false, Ordering::Relaxed);
                if DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
                    DRAGSHIFT_WAIT_DROP.store(true, Ordering::SeqCst);
                    if let Some(tx) = HOOK_TX.get() {
                        let _ = tx.send(HookSignal::MouseReleased);
                    }
                }
            }
            WM_MOUSEMOVE => {
                if DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
                    let prev_x = LAST_MOVE_X.load(Ordering::Relaxed);
                    let prev_y = LAST_MOVE_Y.load(Ordering::Relaxed);
                    if (info.pt.x - prev_x).abs() >= 2 || (info.pt.y - prev_y).abs() >= 2 {
                        LAST_MOVE_X.store(info.pt.x, Ordering::Relaxed);
                        LAST_MOVE_Y.store(info.pt.y, Ordering::Relaxed);
                        if let Some(tx) = HOOK_TX.get() {
                            let _ = tx.send(HookSignal::MouseMoved {
                                x: info.pt.x,
                                y: info.pt.y,
                            });
                        }
                    }
                }
            }
            _ => {}
        }
    }
    CallNextHookEx(None, ncode, wparam, lparam)
}

#[cfg(windows)]
unsafe extern "system" fn keyboard_hook_proc(
    ncode: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_ESCAPE, VK_LBUTTON, VK_LSHIFT, VK_RSHIFT, VK_SHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, GetCursorPos, HC_ACTION, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_KEYUP,
        WM_SYSKEYDOWN, WM_SYSKEYUP,
    };

    if ncode == HC_ACTION as i32 && lparam.0 != 0 {
        let msg = wparam.0 as u32;
        let kbd = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let vk = kbd.vkCode;
        let is_shift =
            vk == VK_LSHIFT.0 as u32 || vk == VK_RSHIFT.0 as u32 || vk == VK_SHIFT.0 as u32;

        if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
            if is_shift {
                let was_down = DRAGSHIFT_SHIFT_DOWN.swap(true, Ordering::SeqCst);
                if !was_down {
                    if DRAGSHIFT_OPEN.load(Ordering::SeqCst) {
                        if let Some(tx) = HOOK_TX.get() {
                            let _ = tx.send(HookSignal::CyclePage);
                        }
                    } else {
                        let lbtn = DRAGSHIFT_LBUTTON_DOWN.load(Ordering::Relaxed)
                            || (GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0);
                        if lbtn {
                            let mut pt = POINT::default();
                            if GetCursorPos(&mut pt).is_ok() {
                                if let Some(tx) = HOOK_TX.get() {
                                    let _ = tx.send(HookSignal::OpenAt { x: pt.x, y: pt.y });
                                }
                            }
                        }
                    }
                }
            } else if vk == VK_ESCAPE.0 as u32 && DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
                if let Some(tx) = HOOK_TX.get() {
                    let _ = tx.send(HookSignal::Close);
                }
            }
        } else if (msg == WM_KEYUP || msg == WM_SYSKEYUP) && is_shift {
            DRAGSHIFT_SHIFT_DOWN.store(false, Ordering::SeqCst);
        }
    }
    CallNextHookEx(None, ncode, wparam, lparam)
}

#[cfg(windows)]
pub fn start_dragshift_service(app: AppHandle, runtime: Arc<DragShiftRuntime>) {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<HookSignal>();
    if HOOK_TX.set(tx).is_err() {
        return;
    }

    // Async signal processor: 0% CPU while awaiting messages
    let app_worker = app.clone();
    let rt_worker = runtime.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(sig) = rx.recv().await {
            match sig {
                HookSignal::OpenAt { x, y } => {
                    let files = tokio::task::spawn_blocking(read_selected_explorer_files)
                        .await
                        .unwrap_or_default();
                    let (category, suggested_page) = classify_files(&files);
                    let page_idx = if suggested_page == "pdf" { 1 } else { 0 };
                    DRAGSHIFT_PAGE_IDX.store(page_idx, Ordering::SeqCst);
                    DRAGSHIFT_OPEN.store(true, Ordering::SeqCst);
                    DRAGSHIFT_WAIT_DROP.store(false, Ordering::SeqCst);
                    rt_worker.hovered_sector.store(-1, Ordering::SeqCst);
                    rt_worker.set_files(files.clone());

                    let app_m = app_worker.clone();
                    let files_ev = files.clone();
                    let _ = app_worker.run_on_main_thread(move || {
                        if let Some(win) = ensure_dragshift_window_created(&app_m) {
                            #[cfg(windows)]
                            if let Ok(hwnd) = win.hwnd() {
                                show_dragshift_at_cursor_win32(hwnd.0 as isize, x, y);
                            }
                            #[cfg(not(windows))]
                            let _ = win.show();
                            let _ = app_m.emit_to(
                                "dragshift",
                                "island://dragshift-open",
                                json!({
                                    "page": suggested_page,
                                    "files": files_ev,
                                    "category": category,
                                    "cursorX": x,
                                    "cursorY": y,
                                }),
                            );
                        }
                    });
                }
                HookSignal::CyclePage => {
                    if !DRAGSHIFT_OPEN.load(Ordering::SeqCst) {
                        continue;
                    }
                    let prev = DRAGSHIFT_PAGE_IDX.load(Ordering::SeqCst);
                    let next = if prev == 0 { 1 } else { 0 };
                    DRAGSHIFT_PAGE_IDX.store(next, Ordering::SeqCst);
                    let page = page_str_from_idx(next);
                    let _ = app_worker.emit_to(
                        "dragshift",
                        "island://dragshift-page",
                        json!({ "page": page }),
                    );
                }
                HookSignal::MouseMoved { x, y } => {
                    if DRAGSHIFT_OPEN.load(Ordering::Relaxed) {
                        emit_cursor_hover_from_phys(&app_worker, &rt_worker, x, y);
                    }
                }
                HookSignal::MouseReleased => {
                    let app_rel = app_worker.clone();
                    let rt_rel = rt_worker.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(140)).await;
                        if DRAGSHIFT_WAIT_DROP.swap(false, Ordering::SeqCst)
                            && DRAGSHIFT_OPEN.load(Ordering::SeqCst)
                        {
                            hide_dragshift_window(&app_rel, &rt_rel);
                        }
                    });
                }
                HookSignal::Close => {
                    hide_dragshift_window(&app_worker, &rt_worker);
                }
            }
        }
    });

    // Dedicated WinAPI LL hook thread with standard blocking GetMessageW loop (0% idle CPU)
    std::thread::Builder::new()
        .name("island-dragshift-hooks".into())
        .spawn(move || unsafe {
            use windows::Win32::UI::WindowsAndMessaging::{
                DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
                UnhookWindowsHookEx, MSG, WH_KEYBOARD_LL, WH_MOUSE_LL,
            };
            let h_mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), None, 0).ok();
            let h_kbd = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook_proc), None, 0).ok();

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if let Some(h) = h_mouse {
                let _ = UnhookWindowsHookEx(h);
            }
            if let Some(h) = h_kbd {
                let _ = UnhookWindowsHookEx(h);
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_dragshift_service(_app: AppHandle, _runtime: Arc<DragShiftRuntime>) {}

// ============================================================================
// Native Rust File Processors (image = "0.25", lopdf = "0.48", trash = "5")
// ============================================================================

fn unique_output_path(dir: &Path, stem: &str, suffix: &str, ext: &str) -> PathBuf {
    let base_name = if suffix.is_empty() {
        format!("{stem}.{ext}")
    } else {
        format!("{stem}{suffix}.{ext}")
    };
    let candidate = dir.join(&base_name);
    if !candidate.exists() {
        return candidate;
    }
    for idx in 2..10_000 {
        let numbered = if suffix.is_empty() {
            format!("{stem}_{idx}.{ext}")
        } else {
            format!("{stem}{suffix}_{idx}.{ext}")
        };
        let p = dir.join(numbered);
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("{stem}_{}.{ext}", chrono::Utc::now().timestamp_millis()))
}

fn unique_dir_path(parent: &Path, folder_name: &str) -> PathBuf {
    let candidate = parent.join(folder_name);
    if !candidate.exists() {
        return candidate;
    }
    for idx in 2..10_000 {
        let p = parent.join(format!("{folder_name}_{idx}"));
        if !p.exists() {
            return p;
        }
    }
    parent.join(format!("{folder_name}_{}", chrono::Utc::now().timestamp_millis()))
}

fn file_size(p: &Path) -> u64 {
    std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
}

fn norm_path_str(p: &Path) -> String {
    crate::wallpaper::normalize_os_path_string(p)
}

fn is_image_path(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif" | "ico"
    )
}

fn is_pdf_path(p: &Path) -> bool {
    p.extension()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

fn image_format_from_path(p: &Path) -> ImageFormat {
    match p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => ImageFormat::Jpeg,
        "webp" => ImageFormat::WebP,
        "bmp" => ImageFormat::Bmp,
        "gif" => ImageFormat::Gif,
        "ico" => ImageFormat::Ico,
        _ => ImageFormat::Png,
    }
}

fn write_jpeg_file(img: &DynamicImage, out_path: &Path, quality: u8) -> Result<(), String> {
    let rgb = img.to_rgb8();
    let file = File::create(out_path).map_err(|e| e.to_string())?;
    let mut writer = BufWriter::new(file);
    let encoder = JpegEncoder::new_with_quality(&mut writer, quality);
    DynamicImage::ImageRgb8(rgb)
        .write_with_encoder(encoder)
        .map_err(|e| e.to_string())
}

fn write_png_best(img: &DynamicImage, out_path: &Path) -> Result<(), String> {
    let file = File::create(out_path).map_err(|e| e.to_string())?;
    let mut writer = BufWriter::new(file);
    let encoder =
        PngEncoder::new_with_quality(&mut writer, CompressionType::Best, PngFilterType::Adaptive);
    img.write_with_encoder(encoder).map_err(|e| e.to_string())
}

fn write_image_preserving_format(
    img: &DynamicImage,
    out_path: &Path,
    fmt: ImageFormat,
    jpeg_quality: u8,
) -> Result<(), String> {
    match fmt {
        ImageFormat::Jpeg => write_jpeg_file(img, out_path, jpeg_quality),
        ImageFormat::Png => write_png_best(img, out_path),
        ImageFormat::Ico => {
            let (w, h) = img.dimensions();
            if w > 256 || h > 256 {
                img.resize(256, 256, FilterType::Lanczos3)
                    .save_with_format(out_path, fmt)
                    .map_err(|e| e.to_string())
            } else {
                img.save_with_format(out_path, fmt)
                    .map_err(|e| e.to_string())
            }
        }
        _ => img.save_with_format(out_path, fmt).map_err(|e| e.to_string()),
    }
}

pub fn execute_dragshift_action(action: &str, raw_paths: &[String]) -> Result<DragShiftResult, String> {
    let valid_paths: Vec<PathBuf> = raw_paths
        .iter()
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| p.is_file())
        .collect();
    if valid_paths.is_empty() {
        return Err("Не найдены файлы для обработки".into());
    }

    match action {
        "to_jpg" | "to_png" | "to_webp" | "to_ico" | "compress" | "resize_50" | "resize_1920"
        | "strip_exif" => process_images_action(action, &valid_paths),
        "images_to_pdf" => process_images_to_pdf(&valid_paths),
        "pdf_merge" => process_pdf_merge(&valid_paths),
        "pdf_split" => process_pdf_split(&valid_paths),
        "pdf_rotate_90" => process_pdf_rotate_90(&valid_paths),
        _ => Err(format!("Неизвестное действие DragShift: {action}")),
    }
}

fn process_images_action(action: &str, paths: &[PathBuf]) -> Result<DragShiftResult, String> {
    let imgs: Vec<&PathBuf> = paths.iter().filter(|p| is_image_path(p)).collect();
    if imgs.is_empty() {
        return Err("Выберите одно или несколько изображений".into());
    }

    let mut before_total = 0u64;
    let mut after_total = 0u64;
    let mut created: Vec<PathBuf> = Vec::new();

    for src in &imgs {
        before_total = before_total.saturating_add(file_size(src));
        let parent = src.parent().unwrap_or_else(|| Path::new("."));
        let stem = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("image");
        let img = image::open(src).map_err(|e| format!("Ошибка чтения {}: {e}", src.display()))?;

        let out_path = match action {
            "to_jpg" => {
                let p = unique_output_path(parent, stem, "", "jpg");
                write_jpeg_file(&img, &p, 88)?;
                p
            }
            "to_png" => {
                let p = unique_output_path(parent, stem, "", "png");
                write_png_best(&img, &p)?;
                p
            }
            "to_webp" => {
                let p = unique_output_path(parent, stem, "", "webp");
                img.save_with_format(&p, ImageFormat::WebP)
                    .map_err(|e| e.to_string())?;
                p
            }
            "to_ico" => {
                let (w, h) = img.dimensions();
                let icon_img = if w > 256 || h > 256 {
                    img.resize(256, 256, FilterType::Lanczos3)
                } else {
                    img
                };
                let p = unique_output_path(parent, stem, "", "ico");
                icon_img
                    .save_with_format(&p, ImageFormat::Ico)
                    .map_err(|e| e.to_string())?;
                p
            }
            "compress" => {
                let orig_fmt = image_format_from_path(src);
                match orig_fmt {
                    ImageFormat::Png => {
                        let p = unique_output_path(parent, stem, "_compressed", "png");
                        write_png_best(&img, &p)?;
                        p
                    }
                    ImageFormat::WebP => {
                        let p = unique_output_path(parent, stem, "_compressed", "webp");
                        img.save_with_format(&p, ImageFormat::WebP)
                            .map_err(|e| e.to_string())?;
                        p
                    }
                    _ => {
                        let p = unique_output_path(parent, stem, "_compressed", "jpg");
                        write_jpeg_file(&img, &p, 72)?;
                        p
                    }
                }
            }
            "resize_50" => {
                let (w, h) = img.dimensions();
                let nw = (w / 2).max(1);
                let nh = (h / 2).max(1);
                let resized = img.resize_exact(nw, nh, FilterType::Lanczos3);
                let fmt = image_format_from_path(src);
                let ext = src
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("png")
                    .to_ascii_lowercase();
                let p = unique_output_path(parent, stem, "_50pct", &ext);
                write_image_preserving_format(&resized, &p, fmt, 88)?;
                p
            }
            "resize_1920" => {
                let (w, h) = img.dimensions();
                let resized = if w > 1920 || h > 1920 {
                    img.resize(1920, 1920, FilterType::Lanczos3)
                } else {
                    img
                };
                let fmt = image_format_from_path(src);
                let ext = src
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("png")
                    .to_ascii_lowercase();
                let p = unique_output_path(parent, stem, "_1920px", &ext);
                write_image_preserving_format(&resized, &p, fmt, 88)?;
                p
            }
            "strip_exif" => {
                let fmt = image_format_from_path(src);
                let ext = src
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("png")
                    .to_ascii_lowercase();
                let p = unique_output_path(parent, stem, "_clean", &ext);
                write_image_preserving_format(&img, &p, fmt, 92)?;
                p
            }
            _ => return Err("Неподдерживаемая операция над изображением".into()),
        };

        after_total = after_total.saturating_add(file_size(&out_path));
        created.push(out_path);
    }

    let primary = created.first().ok_or("Результат не создан")?;
    let output_name = if created.len() == 1 {
        primary
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("output")
            .to_string()
    } else {
        format!("{} ({} файлов)", action_label_ru(action), created.len())
    };
    let folder_path = primary.parent().map(norm_path_str);

    Ok(DragShiftResult {
        action: action.to_string(),
        action_label: action_label_ru(action).to_string(),
        output_path: norm_path_str(primary),
        output_name,
        created_paths: created.iter().map(|p| norm_path_str(p)).collect(),
        input_count: imgs.len(),
        before_bytes: before_total,
        after_bytes: after_total,
        folder_path,
    })
}

fn process_images_to_pdf(paths: &[PathBuf]) -> Result<DragShiftResult, String> {
    let imgs: Vec<&PathBuf> = paths.iter().filter(|p| is_image_path(p)).collect();
    if imgs.is_empty() {
        return Err("Выберите изображения для сборки PDF".into());
    }

    let first = imgs[0];
    let parent = first.parent().unwrap_or_else(|| Path::new("."));
    let stem = first
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("images");
    let suffix = if imgs.len() > 1 { "_bundle" } else { "" };
    let out_path = unique_output_path(parent, stem, suffix, "pdf");

    let mut before_total = 0u64;
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut page_ids: Vec<Object> = Vec::with_capacity(imgs.len());

    for src in &imgs {
        before_total = before_total.saturating_add(file_size(src));
        let img = image::open(src).map_err(|e| format!("Ошибка чтения {}: {e}", src.display()))?;
        let rgb = img.to_rgb8();
        let (w_px, h_px) = rgb.dimensions();
        let mut jpeg_buf: Vec<u8> = Vec::new();
        {
            let encoder = JpegEncoder::new_with_quality(&mut jpeg_buf, 90);
            DynamicImage::ImageRgb8(rgb)
                .write_with_encoder(encoder)
                .map_err(|e| e.to_string())?;
        }

        let w_pt = ((w_px.max(1) as f64) * 0.75).clamp(72.0, 4000.0);
        let h_pt = ((h_px.max(1) as f64) * 0.75).clamp(72.0, 4000.0);

        let img_stream = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w_px as i64,
                "Height" => h_px as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8_i64,
                "Filter" => "DCTDecode",
            },
            jpeg_buf,
        );
        let img_id = doc.add_object(img_stream);

        let content_ops = format!("q {w_pt:.2} 0 0 {h_pt:.2} 0 0 cm /Im0 Do Q");
        let content_id = doc.add_object(Stream::new(dictionary! {}, content_ops.into_bytes()));

        let resources_dict = dictionary! {
            "XObject" => dictionary! {
                "Im0" => Object::Reference(img_id),
            },
        };
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => Object::Reference(pages_id),
            "MediaBox" => vec![0.into(), 0.into(), w_pt.into(), h_pt.into()],
            "Resources" => resources_dict,
            "Contents" => Object::Reference(content_id),
        });
        page_ids.push(Object::Reference(page_id));
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => page_ids.len() as i64,
            "Kids" => page_ids,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => Object::Reference(pages_id),
    });
    doc.trailer.set("Root", catalog_id);
    doc.renumber_objects();
    doc.save(&out_path).map_err(|e| e.to_string())?;

    let after_total = file_size(&out_path);
    let output_name = out_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("output.pdf")
        .to_string();
    let norm_out = norm_path_str(&out_path);

    Ok(DragShiftResult {
        action: "images_to_pdf".into(),
        action_label: action_label_ru("images_to_pdf").into(),
        output_path: norm_out.clone(),
        output_name,
        created_paths: vec![norm_out],
        input_count: imgs.len(),
        before_bytes: before_total,
        after_bytes: after_total,
        folder_path: out_path.parent().map(norm_path_str),
    })
}

fn find_inherited_page_attr(doc: &Document, page_id: ObjectId, key: &[u8]) -> Option<Object> {
    let mut cur_id = Some(page_id);
    for _ in 0..16 {
        let id = cur_id?;
        let dict = doc.get_dictionary(id).ok()?;
        if let Ok(val) = dict.get(key) {
            return Some(val.clone());
        }
        cur_id = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    None
}

fn process_pdf_merge(paths: &[PathBuf]) -> Result<DragShiftResult, String> {
    let pdfs: Vec<&PathBuf> = paths.iter().filter(|p| is_pdf_path(p)).collect();
    if pdfs.len() < 2 {
        return Err("Для склейки выберите минимум 2 PDF-файла".into());
    }

    let first = pdfs[0];
    let parent = first.parent().unwrap_or_else(|| Path::new("."));
    let stem = first
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("merged");
    let out_path = unique_output_path(parent, stem, "_merged", "pdf");

    let mut before_total = 0u64;
    let mut max_id = 1u32;
    let mut all_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut page_ids: Vec<ObjectId> = Vec::new();

    for src in &pdfs {
        before_total = before_total.saturating_add(file_size(src));
        let mut doc = Document::load(src).map_err(|e| format!("Ошибка PDF {}: {e}", src.display()))?;
        let orig_pages: Vec<ObjectId> = doc.get_pages().into_values().collect();
        for pid in orig_pages {
            let media_box = find_inherited_page_attr(&doc, pid, b"MediaBox");
            let resources = find_inherited_page_attr(&doc, pid, b"Resources");
            if let Ok(dict) = doc.get_dictionary_mut(pid) {
                if dict.get(b"MediaBox").is_err() {
                    if let Some(mb) = media_box {
                        dict.set("MediaBox", mb);
                    }
                }
                if dict.get(b"Resources").is_err() {
                    if let Some(res) = resources {
                        dict.set("Resources", res);
                    }
                }
            }
        }
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id.saturating_add(1);
        let renumbered_pages: Vec<ObjectId> = doc.get_pages().into_values().collect();
        page_ids.extend(renumbered_pages);
        all_objects.extend(doc.objects);
    }

    if page_ids.is_empty() {
        return Err("В выбранных PDF нет страниц".into());
    }

    let mut merged = Document::with_version("1.5");
    merged.objects = all_objects;
    merged.max_id = max_id;

    let pages_id = merged.new_object_id();
    let mut kids: Vec<Object> = Vec::with_capacity(page_ids.len());
    for pid in page_ids {
        if let Ok(dict) = merged.get_dictionary_mut(pid) {
            dict.set("Parent", Object::Reference(pages_id));
        }
        kids.push(Object::Reference(pid));
    }

    merged.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => kids.len() as i64,
            "Kids" => kids,
        }),
    );
    let catalog_id = merged.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => Object::Reference(pages_id),
    });
    merged.trailer.set("Root", catalog_id);
    merged.renumber_objects();
    merged.save(&out_path).map_err(|e| e.to_string())?;

    let after_total = file_size(&out_path);
    let output_name = out_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("merged.pdf")
        .to_string();
    let norm_out = norm_path_str(&out_path);

    Ok(DragShiftResult {
        action: "pdf_merge".into(),
        action_label: action_label_ru("pdf_merge").into(),
        output_path: norm_out.clone(),
        output_name,
        created_paths: vec![norm_out],
        input_count: pdfs.len(),
        before_bytes: before_total,
        after_bytes: after_total,
        folder_path: out_path.parent().map(norm_path_str),
    })
}

fn process_pdf_split(paths: &[PathBuf]) -> Result<DragShiftResult, String> {
    let pdfs: Vec<&PathBuf> = paths.iter().filter(|p| is_pdf_path(p)).collect();
    if pdfs.is_empty() {
        return Err("Выберите PDF-файл для разбиения".into());
    }

    let mut before_total = 0u64;
    let mut after_total = 0u64;
    let mut created_files: Vec<PathBuf> = Vec::new();
    let mut created_dirs: Vec<PathBuf> = Vec::new();

    for src in &pdfs {
        before_total = before_total.saturating_add(file_size(src));
        let parent = src.parent().unwrap_or_else(|| Path::new("."));
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("doc");
        let base_doc = Document::load(src).map_err(|e| format!("Ошибка PDF {}: {e}", src.display()))?;
        let total_pages = base_doc.get_pages().len() as u32;
        if total_pages == 0 {
            continue;
        }

        let out_dir = unique_dir_path(parent, &format!("{stem}_pages"));
        std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
        created_dirs.push(out_dir.clone());

        let all_pages: Vec<u32> = (1..=total_pages).collect();
        for p in 1..=total_pages {
            let mut single = base_doc.clone();
            let del: Vec<u32> = all_pages.iter().copied().filter(|&n| n != p).collect();
            if !del.is_empty() {
                single.delete_pages(&del);
            }
            single.prune_objects();
            single.renumber_objects();
            let page_file = out_dir.join(format!("{stem}_p{p:03}.pdf"));
            single.save(&page_file).map_err(|e| e.to_string())?;
            after_total = after_total.saturating_add(file_size(&page_file));
            created_files.push(page_file);
        }
    }

    let primary = created_files.first().ok_or("Не удалось разбить PDF")?;
    let folder = created_dirs.first().map(|d| norm_path_str(d));
    let undo_targets: Vec<String> = if !created_dirs.is_empty() {
        created_dirs.iter().map(|d| norm_path_str(d)).collect()
    } else {
        created_files.iter().map(|f| norm_path_str(f)).collect()
    };

    Ok(DragShiftResult {
        action: "pdf_split".into(),
        action_label: action_label_ru("pdf_split").into(),
        output_path: norm_path_str(primary),
        output_name: format!("{} стр. в папке", created_files.len()),
        created_paths: undo_targets,
        input_count: pdfs.len(),
        before_bytes: before_total,
        after_bytes: after_total,
        folder_path: folder,
    })
}

fn process_pdf_rotate_90(paths: &[PathBuf]) -> Result<DragShiftResult, String> {
    let pdfs: Vec<&PathBuf> = paths.iter().filter(|p| is_pdf_path(p)).collect();
    if pdfs.is_empty() {
        return Err("Выберите PDF-файл для поворота".into());
    }

    let mut before_total = 0u64;
    let mut after_total = 0u64;
    let mut created: Vec<PathBuf> = Vec::new();

    for src in &pdfs {
        before_total = before_total.saturating_add(file_size(src));
        let parent = src.parent().unwrap_or_else(|| Path::new("."));
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("doc");
        let mut doc = Document::load(src).map_err(|e| format!("Ошибка PDF {}: {e}", src.display()))?;

        let pages = doc.get_pages();
        for (_page_num, page_id) in pages {
            let current = find_inherited_page_attr(&doc, page_id, b"Rotate")
                .and_then(|o| o.as_i64().ok())
                .unwrap_or(0);
            let next = (current + 90).rem_euclid(360);
            if let Ok(dict) = doc.get_dictionary_mut(page_id) {
                dict.set("Rotate", Object::Integer(next));
            }
        }

        let out_path = unique_output_path(parent, stem, "_rotated", "pdf");
        doc.save(&out_path).map_err(|e| e.to_string())?;
        after_total = after_total.saturating_add(file_size(&out_path));
        created.push(out_path);
    }

    let primary = created.first().ok_or("Результат не создан")?;
    let output_name = if created.len() == 1 {
        primary
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("rotated.pdf")
            .to_string()
    } else {
        format!("Повернуто ({} PDF)", created.len())
    };

    Ok(DragShiftResult {
        action: "pdf_rotate_90".into(),
        action_label: action_label_ru("pdf_rotate_90").into(),
        output_path: norm_path_str(primary),
        output_name,
        created_paths: created.iter().map(|p| norm_path_str(p)).collect(),
        input_count: pdfs.len(),
        before_bytes: before_total,
        after_bytes: after_total,
        folder_path: primary.parent().map(norm_path_str),
    })
}

pub fn trash_paths_undo(paths: &[String]) -> Result<(), String> {
    let mut errors = Vec::new();
    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let p = Path::new(trimmed);
        if p.exists() {
            if let Err(err) = trash::delete(p) {
                errors.push(format!("{trimmed}: {err}"));
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors.join("; "));
    }
    Ok(())
}
