#[cfg(windows)]
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::Foundation::{HWND, POINT, RECT};
#[cfg(windows)]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
#[cfg(windows)]
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_SZ,
};
#[cfg(windows)]
use windows::Win32::UI::HiDpi::GetDpiForWindow;
#[cfg(windows)]
use windows::Win32::UI::Shell::{SHAppBarMessage, APPBARDATA};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, SetForegroundWindow,
    SetWindowDisplayAffinity, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, GWL_STYLE,
    HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SW_HIDE, SW_SHOWNOACTIVATE, WDA_NONE, WINDOW_DISPLAY_AFFINITY, WS_CAPTION, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

#[cfg(windows)]
static PREV_FOREGROUND_HWND: AtomicIsize = AtomicIsize::new(0);
#[cfg(windows)]
static INPUT_FOCUS_ALLOWED: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static APPBAR_REGISTERED: AtomicBool = AtomicBool::new(false);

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
