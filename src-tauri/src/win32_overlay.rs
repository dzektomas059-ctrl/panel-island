#[cfg(windows)]
use std::collections::HashMap;
#[cfg(windows)]
use std::sync::{LazyLock, Mutex};
#[cfg(windows)]
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
#[cfg(windows)]
use windows::core::{PCWSTR, PWSTR};
#[cfg(windows)]
use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, POINT, RECT};
#[cfg(windows)]
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
#[cfg(windows)]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
#[cfg(windows)]
use windows::Win32::System::Console::{
    SetConsoleCtrlHandler, CTRL_BREAK_EVENT, CTRL_CLOSE_EVENT, CTRL_C_EVENT, CTRL_LOGOFF_EVENT,
    CTRL_SHUTDOWN_EVENT,
};
#[cfg(windows)]
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_SZ,
};
#[cfg(windows)]
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows::Win32::UI::HiDpi::GetDpiForWindow;
#[cfg(windows)]
use windows::Win32::UI::Shell::{SHAppBarMessage, APPBARDATA};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, BringWindowToTop, EnumWindows, FindWindowExW, FindWindowW,
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindow, GetWindowLongPtrW,
    GetWindowRect, GetWindowThreadProcessId, GetWindowTextW, IsIconic, IsWindowVisible, IsZoomed,
    SetForegroundWindow, SetWindowDisplayAffinity, SetWindowLongPtrW, SetWindowPos, ShowWindow,
    GWL_EXSTYLE, GWL_STYLE, GW_OWNER, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_FRAMECHANGED,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE, SW_MINIMIZE, SW_RESTORE, SW_SHOW,
    SW_SHOWNOACTIVATE, WDA_NONE, WINDOW_DISPLAY_AFFINITY, WS_CAPTION, WS_EX_APPWINDOW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockWindowInfo {
    pub hwnd: isize,
    pub pid: u32,
    pub title: String,
    pub exe_name: String,
    pub exe_path: String,
    pub icon_url: Option<String>,
    pub is_active: bool,
    pub is_minimized: bool,
}

#[cfg(windows)]
static PREV_FOREGROUND_HWND: AtomicIsize = AtomicIsize::new(0);
#[cfg(windows)]
static INPUT_FOCUS_ALLOWED: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static APPBAR_REGISTERED: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static TASKBAR_HIDDEN: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static EVER_HID_TASKBAR: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static TASKBAR_RESTORED_FOR_EXIT: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static HIDDEN_TASKBAR_HWNDS: LazyLock<Mutex<Vec<isize>>> = LazyLock::new(|| Mutex::new(Vec::new()));
#[cfg(windows)]
static DOCK_ICON_CACHE: LazyLock<Mutex<HashMap<String, Option<String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Applies topmost / toolwindow / non-activating overlay styles on startup.
#[cfg(windows)]
pub fn apply_overlay_window_styles(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next_style = ex_style
            | (WS_EX_TOPMOST.0 as isize)
            | (WS_EX_TOOLWINDOW.0 as isize)
            | (WS_EX_NOACTIVATE.0 as isize);
        let mut flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        if next_style != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_style);
            flags |= SWP_FRAMECHANGED;
        }
        SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, flags).ok();
    }
}

/// Ensures topmost + toolwindow flags stay intact without overriding interactive focus state.
#[cfg(windows)]
pub fn ensure_overlay_topmost_toolwindow(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let required = (WS_EX_TOPMOST.0 as isize) | (WS_EX_TOOLWINDOW.0 as isize);
        if (ex_style & required) != required {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | required);
            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
            .ok();
        }
    }
}

#[cfg(windows)]
pub fn capture_foreground_hwnd() -> isize {
    unsafe { GetForegroundWindow().0 as isize }
}

#[cfg(windows)]
pub fn restore_foreground_if_stolen(self_hwnd_raw: isize, prev_fg_raw: isize) {
    unsafe {
        let fg = GetForegroundWindow().0 as isize;
        if fg == self_hwnd_raw && prev_fg_raw != 0 && prev_fg_raw != self_hwnd_raw {
            SetForegroundWindow(HWND(prev_fg_raw as *mut _)).ok();
        }
    }
}

/// Applies capture visibility via SetWindowDisplayAffinity (`WDA_NONE` or `WDA_EXCLUDEFROMCAPTURE`,
/// falling back to `WDA_MONITOR` on older Windows 10 builds < 2004).
#[cfg(windows)]
pub fn set_capture_visibility(hwnd_raw: isize, show_in_captures: bool) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        if show_in_captures {
            SetWindowDisplayAffinity(hwnd, WDA_NONE).ok();
        } else if SetWindowDisplayAffinity(hwnd, WINDOW_DISPLAY_AFFINITY(0x00000011)).is_err() {
            SetWindowDisplayAffinity(hwnd, WINDOW_DISPLAY_AFFINITY(0x00000001)).ok();
        }
    }
}

/// Resizes the transparent overlay window (clamped to current monitor and scaled by window DPI)
/// and centers it flush at the top edge (`y = rcMonitor.top`), skipping redundant `SetWindowPos` calls.
#[cfg(windows)]
pub fn resize_overlay_window_centered(
    hwnd_raw: isize,
    desired_w_logical: i32,
    desired_h_logical: i32,
) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut mi).as_bool() {
            let mon_w = (mi.rcMonitor.right - mi.rcMonitor.left).max(320);
            let mon_h = (mi.rcMonitor.bottom - mi.rcMonitor.top).max(240);
            let phys_w = ((desired_w_logical.max(160) as f64 * scale).round() as i32).min(mon_w);
            let phys_h = ((desired_h_logical.max(96) as f64 * scale).round() as i32).min(mon_h);
            let x = mi.rcMonitor.left + (mon_w - phys_w) / 2;
            let y = mi.rcMonitor.top;

            let mut cur_rect = RECT::default();
            if GetWindowRect(hwnd, &mut cur_rect).is_ok()
                && cur_rect.left == x
                && cur_rect.top == y
                && (cur_rect.right - cur_rect.left) == phys_w
                && (cur_rect.bottom - cur_rect.top) == phys_h
            {
                return;
            }

            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                x,
                y,
                phys_w,
                phys_h,
                SWP_NOACTIVATE,
            )
            .ok();
        }
    }
}

/// Sizes the overlay window on startup (clamped to current monitor) centered at the top edge.
#[cfg(windows)]
pub fn init_fixed_overlay_window(hwnd_raw: isize, desired_w_logical: i32, desired_h_logical: i32) {
    resize_overlay_window_centered(hwnd_raw, desired_w_logical.max(320), desired_h_logical.max(240));
}

/// Reserves or releases a thin top notch strip in the Windows work area using SHAppBarMessage.
#[cfg(windows)]
pub fn set_notch_workarea(hwnd_raw: isize, enabled: bool, strip_height_logical: i32) {
    const ABM_NEW: u32 = 0;
    const ABM_REMOVE: u32 = 1;
    const ABM_QUERYPOS: u32 = 2;
    const ABM_SETPOS: u32 = 3;
    const ABE_TOP: u32 = 1;

    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let mut abd: APPBARDATA = std::mem::zeroed();
        abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
        abd.hWnd = hwnd;
        abd.uCallbackMessage = 0x802A;
        abd.uEdge = ABE_TOP;

        if !enabled {
            if APPBAR_REGISTERED.swap(false, Ordering::SeqCst) {
                SHAppBarMessage(ABM_REMOVE, &mut abd);
            }
            return;
        }

        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(monitor, &mut mi).as_bool() {
            return;
        }
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        let phys_strip = ((strip_height_logical.max(24) as f64) * scale).round() as i32;

        if !APPBAR_REGISTERED.swap(true, Ordering::SeqCst) {
            SHAppBarMessage(ABM_NEW, &mut abd);
        }

        abd.rc = RECT {
            left: mi.rcMonitor.left,
            top: mi.rcMonitor.top,
            right: mi.rcMonitor.right,
            bottom: mi.rcMonitor.top + phys_strip,
        };
        SHAppBarMessage(ABM_QUERYPOS, &mut abd);
        abd.rc.bottom = abd.rc.top + phys_strip;
        SHAppBarMessage(ABM_SETPOS, &mut abd);

        // Re-assert topmost so Island sits cleanly inside the reserved top notch strip
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
        .ok();
    }
}

/// Shows the overlay window without stealing focus from any active game or app (`SW_SHOWNOACTIVATE`).
#[cfg(windows)]
pub fn show_window_no_activate(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
        .ok();
    }
}

/// Hides the overlay window at OS level once exit animation has finished so DWM renders 0 pixels.
#[cfg(windows)]
pub fn hide_window_overlay(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let _ = ShowWindow(hwnd, SW_HIDE);
    }
}

#[cfg(windows)]
pub fn set_selection_fullscreen(
    hwnd_raw: isize,
    active: bool,
    normal_w_logical: i32,
    normal_h_logical: i32,
) -> (i32, i32, f64) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        if GetMonitorInfoW(monitor, &mut mi).as_bool() {
            if active {
                let w = mi.rcMonitor.right - mi.rcMonitor.left;
                let h = mi.rcMonitor.bottom - mi.rcMonitor.top;
                SetWindowPos(
                    hwnd,
                    Some(HWND_TOPMOST),
                    mi.rcMonitor.left,
                    mi.rcMonitor.top,
                    w,
                    h,
                    SET_WINDOW_POS_FLAGS(0),
                )
                .ok();
                set_interactive_focus(hwnd_raw, true);
                return (mi.rcMonitor.left, mi.rcMonitor.top, scale);
            } else {
                init_fixed_overlay_window(hwnd_raw, normal_w_logical, normal_h_logical);
                set_interactive_focus(hwnd_raw, false);
                return (mi.rcMonitor.left, mi.rcMonitor.top, scale);
            }
        }
        (0, 0, scale)
    }
}

#[cfg(windows)]
pub fn get_cursor_and_window_pos(hwnd_raw: isize) -> Option<(i32, i32, i32, i32, i32, f64)> {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_err() {
            return None;
        }
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return None;
        }
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        let width_px = rect.right - rect.left;
        Some((pt.x, pt.y, rect.left, rect.top, width_px, scale))
    }
}

#[cfg(windows)]
pub fn set_interactive_focus(hwnd_raw: isize, allow_input: bool) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if allow_input {
            let fg = GetForegroundWindow();
            if fg.0 != hwnd.0 && !fg.0.is_null() {
                PREV_FOREGROUND_HWND.store(fg.0 as isize, Ordering::SeqCst);
            }
            let cleared = ex_style & !(WS_EX_NOACTIVATE.0 as isize);
            if cleared != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, cleared);
            }
            if fg.0 != hwnd.0 {
                SetForegroundWindow(hwnd).ok();
            }
            INPUT_FOCUS_ALLOWED.store(true, Ordering::SeqCst);
        } else {
            let restored = ex_style | (WS_EX_NOACTIVATE.0 as isize);
            if restored != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, restored);
            }
            if INPUT_FOCUS_ALLOWED.swap(false, Ordering::SeqCst) {
                let prev = PREV_FOREGROUND_HWND.load(Ordering::SeqCst);
                if prev != 0 {
                    SetForegroundWindow(HWND(prev as *mut _)).ok();
                }
            }
        }
    }
}

#[cfg(windows)]
pub fn is_foreground_fullscreen(self_hwnd_raw: isize) -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() || fg.0 as isize == self_hwnd_raw {
            return false;
        }
        if !IsWindowVisible(fg).as_bool() || IsIconic(fg).as_bool() {
            return false;
        }
        let mut fg_pid = 0u32;
        GetWindowThreadProcessId(fg, Some(&mut fg_pid));
        if fg_pid != 0 && fg_pid == std::process::id() {
            return false;
        }

        let fg_ex_style = GetWindowLongPtrW(fg, GWL_EXSTYLE);
        if (fg_ex_style & (WS_EX_TOOLWINDOW.0 as isize)) != 0
            || (fg_ex_style & (WS_EX_TRANSPARENT.0 as isize)) != 0
        {
            return false;
        }

        let fg_style = GetWindowLongPtrW(fg, GWL_STYLE);
        if IsZoomed(fg).as_bool() && (fg_style & (WS_CAPTION.0 as isize)) == (WS_CAPTION.0 as isize) {
            return false;
        }

        let mut cls = [0u16; 64];
        let len = GetClassNameW(fg, &mut cls);
        let class_name = String::from_utf16_lossy(&cls[..(len.max(0) as usize).min(cls.len())]);
        if matches!(
            class_name.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "NotifyIconOverflowWindow"
                | "TopLevelWindowForOverflowXamlIsland"
                | "Windows.UI.Core.CoreWindow"
                | "XamlExplorerHostWindow"
                | "ForegroundStaging"
                | "SearchHost"
                | "LockApp"
                | "ApplicationManager_DesktopShellWindow"
                | "EdgeUiInputTopWndClass"
                | "DummyDwmListenerWindow"
        ) {
            return false;
        }

        let self_hwnd = HWND(self_hwnd_raw as *mut _);
        let self_mon = MonitorFromWindow(self_hwnd, MONITOR_DEFAULTTOPRIMARY);
        let fg_mon = MonitorFromWindow(fg, MONITOR_DEFAULTTOPRIMARY);
        if self_mon.0 != fg_mon.0 {
            return false;
        }

        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return false;
        }
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(fg_mon, &mut mi).as_bool() {
            return false;
        }
        rect.left <= mi.rcMonitor.left + 1
            && rect.top <= mi.rcMonitor.top + 1
            && rect.right >= mi.rcMonitor.right - 1
            && rect.bottom >= mi.rcMonitor.bottom - 1
    }
}

/// Checks if the cursor is within `band_h_px` of the top edge of Island's own monitor.
/// When `center_half_w_px` is `Some(w)`, also restricts horizontally around the monitor center.
#[cfg(windows)]
pub fn is_cursor_near_island_top(
    self_hwnd_raw: isize,
    band_h_px: i32,
    center_half_w_px: Option<i32>,
) -> bool {
    unsafe {
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_err() {
            return false;
        }
        let hwnd = HWND(self_hwnd_raw as *mut _);
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(monitor, &mut mi).as_bool() {
            return pt.y <= band_h_px;
        }
        if pt.x < mi.rcMonitor.left
            || pt.x > mi.rcMonitor.right
            || pt.y < mi.rcMonitor.top
            || pt.y > mi.rcMonitor.top + band_h_px
        {
            return false;
        }
        if let Some(half_w) = center_half_w_px {
            let center_x = (mi.rcMonitor.left + mi.rcMonitor.right) / 2;
            return (pt.x - center_x).abs() <= half_w;
        }
        true
    }
}

#[cfg(windows)]
pub fn get_windows_ui_locale() -> String {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::Win32::Foundation::ERROR_SUCCESS;

    unsafe {
        let subkey: Vec<u16> = "Control Panel\\International\0".encode_utf16().collect();
        let val_name: Vec<u16> = "LocaleName\0".encode_utf16().collect();
        let mut hkey = Default::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        ) == ERROR_SUCCESS
        {
            let mut buf = [0u16; 32];
            let mut byte_len = (buf.len() * 2) as u32;
            let ok = RegQueryValueExW(
                hkey,
                PCWSTR(val_name.as_ptr()),
                None,
                None,
                Some(buf.as_mut_ptr() as *mut u8),
                Some(&mut byte_len),
            ) == ERROR_SUCCESS;
            let _ = RegCloseKey(hkey);
            if ok && byte_len >= 2 {
                let u16_len = ((byte_len as usize) / 2).min(buf.len());
                let nul_pos = buf[..u16_len].iter().position(|&c| c == 0).unwrap_or(u16_len);
                let s = OsString::from_wide(&buf[..nul_pos])
                    .to_string_lossy()
                    .trim()
                    .to_string();
                if !s.is_empty() {
                    return s;
                }
            }
        }
        "ru-RU".to_string()
    }
}

#[cfg(windows)]
pub fn set_windows_autostart(enabled: bool) -> Result<(), String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    unsafe {
        let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0"
            .encode_utf16()
            .collect();
        let val_name: Vec<u16> = "Island\0".encode_utf16().collect();
        let mut hkey = Default::default();
        let res = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_SET_VALUE,
            &mut hkey,
        );
        if res != ERROR_SUCCESS {
            return Err(format!("Failed to open Run key: {:?}", res));
        }
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let path_str = exe.to_string_lossy();
            let clean_path = path_str.strip_prefix("\\\\?\\").unwrap_or(&path_str);
            let quoted = format!("\"{clean_path}\"");
            let wide: Vec<u16> = quoted.encode_utf16().chain(std::iter::once(0)).collect();
            let byte_slice = std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
            let set_res = RegSetValueExW(hkey, PCWSTR(val_name.as_ptr()), None, REG_SZ, Some(byte_slice));
            if set_res != ERROR_SUCCESS {
                let _ = RegCloseKey(hkey);
                return Err(format!("Failed to set Run key: {:?}", set_res));
            }
        } else {
            let _ = RegDeleteValueW(hkey, PCWSTR(val_name.as_ptr()));
        }
        let _ = RegCloseKey(hkey);
        Ok(())
    }
}

#[cfg(windows)]
pub fn get_windows_autostart() -> bool {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    unsafe {
        let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0"
            .encode_utf16()
            .collect();
        let val_name: Vec<u16> = "Island\0".encode_utf16().collect();
        let mut hkey = Default::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return false;
        }
        let mut data_len = 0u32;
        let exists = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            None,
            None,
            Some(&mut data_len),
        ) == ERROR_SUCCESS
            && data_len > 2;
        let _ = RegCloseKey(hkey);
        exists
    }
}

#[cfg(windows)]
fn collect_taskbar_hwnds() -> Vec<HWND> {
    let mut list: Vec<HWND> = Vec::new();
    unsafe {
        let primary_cls: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
        if let Ok(primary) = FindWindowW(PCWSTR(primary_cls.as_ptr()), PCWSTR::null()) {
            if !primary.0.is_null() {
                list.push(primary);
            }
        }
        unsafe extern "system" fn enum_secondary_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let mut cls = [0u16; 64];
            let len = GetClassNameW(hwnd, &mut cls);
            if len > 0 {
                let name = String::from_utf16_lossy(&cls[..len as usize]);
                if name == "Shell_SecondaryTrayWnd" {
                    let out = &mut *(lparam.0 as *mut Vec<HWND>);
                    out.push(hwnd);
                }
            }
            BOOL(1)
        }
        let _ = EnumWindows(Some(enum_secondary_cb), LPARAM(&mut list as *mut _ as isize));
    }
    list
}

/// Hides the native Windows taskbars (`Shell_TrayWnd` and `Shell_SecondaryTrayWnd`) while Island is running.
#[cfg(windows)]
pub fn hide_windows_taskbars() {
    if TASKBAR_RESTORED_FOR_EXIT.load(Ordering::SeqCst) {
        return;
    }
    let hwnds = collect_taskbar_hwnds();
    unsafe {
        let mut guard = HIDDEN_TASKBAR_HWNDS.lock().ok();
        for hwnd in hwnds {
            let raw = hwnd.0 as isize;
            if raw == 0 {
                continue;
            }
            if IsWindowVisible(hwnd).as_bool() {
                if let Some(ref mut vec) = guard {
                    if !vec.contains(&raw) {
                        vec.push(raw);
                    }
                }
                let _ = ShowWindow(hwnd, SW_HIDE);
                TASKBAR_HIDDEN.store(true, Ordering::SeqCst);
                EVER_HID_TASKBAR.store(true, Ordering::SeqCst);
            }
        }
    }
}

/// Restores any Windows taskbars hidden by Island (`SW_SHOW`). Always safe to call multiple times.
#[cfg(windows)]
pub fn restore_windows_taskbars(is_exit: bool) {
    if is_exit {
        TASKBAR_RESTORED_FOR_EXIT.store(true, Ordering::SeqCst);
    }
    let was_hidden = TASKBAR_HIDDEN.swap(false, Ordering::SeqCst);
    let ever_hid = EVER_HID_TASKBAR.load(Ordering::SeqCst);
    unsafe {
        if let Ok(mut vec) = HIDDEN_TASKBAR_HWNDS.lock() {
            for raw in vec.drain(..) {
                if raw != 0 {
                    let _ = ShowWindow(HWND(raw as *mut _), SW_SHOW);
                }
            }
        }
        if was_hidden || (is_exit && ever_hid) {
            for hwnd in collect_taskbar_hwnds() {
                if !hwnd.0.is_null() {
                    let _ = ShowWindow(hwnd, SW_SHOW);
                }
            }
        }
    }
}

#[cfg(windows)]
unsafe extern "system" fn console_ctrl_handler(ctrl_type: u32) -> BOOL {
    if matches!(
        ctrl_type,
        CTRL_C_EVENT | CTRL_BREAK_EVENT | CTRL_CLOSE_EVENT | CTRL_LOGOFF_EVENT | CTRL_SHUTDOWN_EVENT
    ) {
        restore_windows_taskbars(true);
    }
    BOOL(0)
}

#[cfg(windows)]
pub fn register_console_ctrl_handler() {
    unsafe {
        let _ = SetConsoleCtrlHandler(Some(Some(console_ctrl_handler)), true);
    }
}

/// Positions the bottom dock overlay window flush at the bottom-center edge of the primary monitor.
#[cfg(windows)]
pub fn position_dock_window(hwnd_raw: isize, width_logical: i32, height_logical: i32) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut mi).as_bool() {
            let mon_w = (mi.rcMonitor.right - mi.rcMonitor.left).max(320);
            let mon_h = (mi.rcMonitor.bottom - mi.rcMonitor.top).max(240);
            let phys_w = ((width_logical.max(240) as f64 * scale).round() as i32).min(mon_w);
            let phys_h = ((height_logical.max(64) as f64 * scale).round() as i32).min(mon_h);
            let x = mi.rcMonitor.left + (mon_w - phys_w) / 2;
            let y = mi.rcMonitor.bottom - phys_h;

            let mut cur_rect = RECT::default();
            if GetWindowRect(hwnd, &mut cur_rect).is_ok()
                && cur_rect.left == x
                && cur_rect.top == y
                && (cur_rect.right - cur_rect.left) == phys_w
                && (cur_rect.bottom - cur_rect.top) == phys_h
            {
                return;
            }

            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                x,
                y,
                phys_w,
                phys_h,
                SWP_NOACTIVATE,
            )
            .ok();
        }
    }
}

/// Returns `(cursor_x, cursor_y, win_left, win_top, win_w, win_h, dpi_scale)`.
#[cfg(windows)]
pub fn get_cursor_and_window_rect(
    hwnd_raw: isize,
) -> Option<(i32, i32, i32, i32, i32, i32, f64)> {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_err() {
            return None;
        }
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return None;
        }
        let dpi = GetDpiForWindow(hwnd).max(96) as f64;
        let scale = dpi / 96.0;
        let width_px = rect.right - rect.left;
        let height_px = rect.bottom - rect.top;
        Some((pt.x, pt.y, rect.left, rect.top, width_px, height_px, scale))
    }
}

#[cfg(windows)]
unsafe fn query_pid_image_path(pid: u32) -> Option<(String, String)> {
    if pid == 0 {
        return None;
    }
    let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
        return None;
    };
    let mut path_buf = [0u16; 520];
    let mut path_len = path_buf.len() as u32;
    let ok = QueryFullProcessImageNameW(
        hproc,
        PROCESS_NAME_FORMAT(0),
        PWSTR(path_buf.as_mut_ptr()),
        &mut path_len,
    )
    .is_ok();
    let _ = CloseHandle(hproc);
    if !ok || path_len == 0 {
        return None;
    }
    let full = String::from_utf16_lossy(&path_buf[..path_len as usize]);
    let exe_name = std::path::Path::new(&full)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    Some((full, exe_name))
}

#[cfg(windows)]
fn get_cached_exe_icon(exe_path: &str) -> Option<String> {
    if exe_path.is_empty() {
        return None;
    }
    let key = exe_path.to_lowercase();
    if let Ok(cache) = DOCK_ICON_CACHE.lock() {
        if let Some(found) = cache.get(&key) {
            return found.clone();
        }
    }
    let extracted = crate::hotkeys_ai::extract_icon_data_url(exe_path);
    if let Ok(mut cache) = DOCK_ICON_CACHE.lock() {
        if cache.len() > 256 {
            cache.clear();
        }
        cache.insert(key, extracted.clone());
    }
    extracted
}

/// Enumerates visible top-level user application windows (Alt-Tab / taskbar style).
#[cfg(windows)]
pub fn enumerate_open_windows() -> Vec<DockWindowInfo> {
    struct ScanCtx {
        self_pid: u32,
        fg_hwnd: isize,
        items: Vec<DockWindowInfo>,
    }

    unsafe extern "system" fn enum_win_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let ctx = &mut *(lparam.0 as *mut ScanCtx);
        let hwnd_raw = hwnd.0 as isize;

        let mut pid = 0u32;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == ctx.self_pid {
            return BOOL(1);
        }

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let is_app_win = (ex_style & (WS_EX_APPWINDOW.0 as isize)) != 0;
        if (ex_style & (WS_EX_TOOLWINDOW.0 as isize)) != 0 && !is_app_win {
            return BOOL(1);
        }

        let has_owner = GetWindow(hwnd, GW_OWNER)
            .ok()
            .filter(|h| !h.0.is_null())
            .is_some();
        if has_owner && !is_app_win {
            return BOOL(1);
        }

        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut std::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        );
        if cloaked != 0 {
            return BOOL(1);
        }

        let mut cls_buf = [0u16; 96];
        let cls_len = GetClassNameW(hwnd, &mut cls_buf);
        let class_name = if cls_len > 0 {
            String::from_utf16_lossy(&cls_buf[..cls_len as usize])
        } else {
            String::new()
        };
        if matches!(
            class_name.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "NotifyIconOverflowWindow"
                | "TopLevelWindowForOverflowXamlIsland"
                | "Windows.UI.Core.CoreWindow"
                | "XamlExplorerHostWindow"
                | "ForegroundStaging"
                | "SearchHost"
                | "LockApp"
                | "ApplicationManager_DesktopShellWindow"
                | "EdgeUiInputTopWndClass"
                | "DummyDwmListenerWindow"
        ) {
            return BOOL(1);
        }

        let mut title_buf = [0u16; 256];
        let t_len = GetWindowTextW(hwnd, &mut title_buf);
        if t_len <= 0 {
            return BOOL(1);
        }
        let title = String::from_utf16_lossy(&title_buf[..t_len as usize])
            .trim()
            .to_string();
        if title.is_empty() {
            return BOOL(1);
        }

        let is_minimized = IsIconic(hwnd).as_bool();
        if !is_minimized {
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_err()
                || (rect.right - rect.left) <= 2
                || (rect.bottom - rect.top) <= 2
            {
                return BOOL(1);
            }
        }

        let (mut exe_path, mut exe_name) = query_pid_image_path(pid).unwrap_or_default();
        if exe_name.eq_ignore_ascii_case("ApplicationFrameHost.exe") {
            let core_cls: Vec<u16> = "Windows.UI.Core.CoreWindow\0".encode_utf16().collect();
            if let Ok(core_hwnd) =
                FindWindowExW(Some(hwnd), None, PCWSTR(core_cls.as_ptr()), PCWSTR::null())
            {
                if !core_hwnd.0.is_null() {
                    let mut core_pid = 0u32;
                    let _ = GetWindowThreadProcessId(core_hwnd, Some(&mut core_pid));
                    if core_pid != 0 {
                        if let Some((cp, cn)) = query_pid_image_path(core_pid) {
                            exe_path = cp;
                            exe_name = cn;
                            pid = core_pid;
                        }
                    }
                }
            }
        }

        let icon_url = get_cached_exe_icon(&exe_path);
        ctx.items.push(DockWindowInfo {
            hwnd: hwnd_raw,
            pid,
            title,
            exe_name,
            exe_path,
            icon_url,
            is_active: hwnd_raw == ctx.fg_hwnd && !is_minimized,
            is_minimized,
        });

        BOOL(1)
    }

    let mut ctx = ScanCtx {
        self_pid: std::process::id(),
        fg_hwnd: unsafe { GetForegroundWindow().0 as isize },
        items: Vec::with_capacity(24),
    };
    unsafe {
        let _ = EnumWindows(Some(enum_win_cb), LPARAM(&mut ctx as *mut _ as isize));
    }
    ctx.items
}

/// Focuses/restores an open window, or minimizes it if it is already active in the foreground.
#[cfg(windows)]
pub fn focus_or_minimize_window(hwnd_raw: isize) -> Result<(), String> {
    if hwnd_raw == 0 {
        return Err("Некорректный дескриптор окна".into());
    }
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        if GetWindowThreadProcessId(hwnd, None) == 0 {
            return Err("Окно уже закрыто".into());
        }
        let fg_hwnd = GetForegroundWindow();
        let is_minimized = IsIconic(hwnd).as_bool();
        if fg_hwnd.0 as isize == hwnd_raw && !is_minimized {
            let _ = ShowWindow(hwnd, SW_MINIMIZE);
            return Ok(());
        }
        if is_minimized {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let _ = AllowSetForegroundWindow(u32::MAX);
        let fg_tid = if !fg_hwnd.0.is_null() {
            GetWindowThreadProcessId(fg_hwnd, None)
        } else {
            0
        };
        let cur_tid = GetCurrentThreadId();
        let attached = fg_tid != 0
            && fg_tid != cur_tid
            && AttachThreadInput(cur_tid, fg_tid, true).as_bool();
        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        if attached {
            let _ = AttachThreadInput(cur_tid, fg_tid, false);
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_overlay_window_styles(_hwnd_raw: isize) {}
#[cfg(not(windows))]
pub fn ensure_overlay_topmost_toolwindow(_hwnd_raw: isize) {}
#[cfg(not(windows))]
pub fn capture_foreground_hwnd() -> isize {
    0
}
#[cfg(not(windows))]
pub fn restore_foreground_if_stolen(_self_hwnd_raw: isize, _prev_fg_raw: isize) {}
#[cfg(not(windows))]
pub fn set_capture_visibility(_hwnd_raw: isize, _show_in_captures: bool) {}
#[cfg(not(windows))]
pub fn resize_overlay_window_centered(
    _hwnd_raw: isize,
    _desired_w_logical: i32,
    _desired_h_logical: i32,
) {
}
#[cfg(not(windows))]
pub fn init_fixed_overlay_window(_hwnd_raw: isize, _desired_w_logical: i32, _desired_h_logical: i32) {}
#[cfg(not(windows))]
pub fn set_notch_workarea(_hwnd_raw: isize, _enabled: bool, _strip_height_logical: i32) {}
#[cfg(not(windows))]
pub fn show_window_no_activate(_hwnd_raw: isize) {}
#[cfg(not(windows))]
pub fn hide_window_overlay(_hwnd_raw: isize) {}
#[cfg(not(windows))]
pub fn set_selection_fullscreen(
    _hwnd_raw: isize,
    _active: bool,
    _normal_w_logical: i32,
    _normal_h_logical: i32,
) -> (i32, i32, f64) {
    (0, 0, 1.0)
}
#[cfg(not(windows))]
pub fn get_cursor_and_window_pos(_hwnd_raw: isize) -> Option<(i32, i32, i32, i32, i32, f64)> {
    None
}
#[cfg(not(windows))]
pub fn set_interactive_focus(_hwnd_raw: isize, _allow_input: bool) {}
#[cfg(not(windows))]
pub fn is_foreground_fullscreen(_self_hwnd_raw: isize) -> bool {
    false
}
#[cfg(not(windows))]
pub fn is_cursor_near_island_top(
    _self_hwnd_raw: isize,
    _band_h_px: i32,
    _center_half_w_px: Option<i32>,
) -> bool {
    false
}
#[cfg(not(windows))]
pub fn get_windows_ui_locale() -> String {
    "ru-RU".to_string()
}
#[cfg(not(windows))]
pub fn set_windows_autostart(_enabled: bool) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn get_windows_autostart() -> bool {
    false
}
#[cfg(not(windows))]
pub fn hide_windows_taskbars() {}
#[cfg(not(windows))]
pub fn restore_windows_taskbars(_is_exit: bool) {}
#[cfg(not(windows))]
pub fn register_console_ctrl_handler() {}
#[cfg(not(windows))]
pub fn position_dock_window(_hwnd_raw: isize, _width_logical: i32, _height_logical: i32) {}
#[cfg(not(windows))]
pub fn get_cursor_and_window_rect(
    _hwnd_raw: isize,
) -> Option<(i32, i32, i32, i32, i32, i32, f64)> {
    None
}
#[cfg(not(windows))]
pub fn enumerate_open_windows() -> Vec<DockWindowInfo> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn focus_or_minimize_window(_hwnd_raw: isize) -> Result<(), String> {
    Ok(())
}
