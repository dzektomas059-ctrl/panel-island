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
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    SetForegroundWindow, SetWindowDisplayAffinity, SetWindowLongPtrW, SetWindowPos, ShowWindow,
    GWL_EXSTYLE, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SW_HIDE, SW_SHOWNOACTIVATE, WDA_NONE, WINDOW_DISPLAY_AFFINITY, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
};

#[cfg(windows)]
static PREV_FOREGROUND_HWND: AtomicIsize = AtomicIsize::new(0);
#[cfg(windows)]
static INPUT_FOCUS_ALLOWED: AtomicBool = AtomicBool::new(false);

/// Applies topmost / toolwindow / non-activating overlay styles on startup.
/// Always initializes display affinity with WDA_NONE (0) so the pill is never
/// replaced by a solid black capture box on Windows screenshots.
#[cfg(windows)]
pub fn apply_overlay_window_styles(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next_style = ex_style
            | (WS_EX_TOPMOST.0 as isize)
            | (WS_EX_TOOLWINDOW.0 as isize)
            | (WS_EX_NOACTIVATE.0 as isize);
        if next_style != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_style);
        }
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
        SetWindowDisplayAffinity(hwnd, WDA_NONE).ok();
    }
}

/// Only called when the user explicitly toggles capture visibility in Settings.
#[cfg(windows)]
pub fn set_capture_visibility(hwnd_raw: isize, show_in_captures: bool) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let affinity = if show_in_captures {
            WDA_NONE
        } else {
            WINDOW_DISPLAY_AFFINITY(0x00000011)
        };
        SetWindowDisplayAffinity(hwnd, affinity).ok();
    }
}

/// Sizes the fixed transparent overlay window once on startup (clamped to current monitor)
/// and centers it flush at the top edge (`y = rcMonitor.top`), avoiding any resize during animations.
#[cfg(windows)]
pub fn init_fixed_overlay_window(hwnd_raw: isize, desired_w_logical: i32, desired_h_logical: i32) {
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
            let phys_w = ((desired_w_logical.max(320) as f64 * scale).round() as i32).min(mon_w);
            let phys_h = ((desired_h_logical.max(240) as f64 * scale).round() as i32).min(mon_h);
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
        let mut cls = [0u16; 64];
        let len = GetClassNameW(fg, &mut cls);
        let class_name = String::from_utf16_lossy(&cls[..len as usize]);
        if class_name == "Progman" || class_name == "WorkerW" || class_name == "Shell_TrayWnd" {
            return false;
        }
        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return false;
        }
        let monitor = MonitorFromWindow(fg, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(monitor, &mut mi).as_bool() {
            return false;
        }
        rect.left <= mi.rcMonitor.left
            && rect.top <= mi.rcMonitor.top
            && rect.right >= mi.rcMonitor.right
            && rect.bottom >= mi.rcMonitor.bottom
    }
}

#[cfg(windows)]
pub fn is_cursor_at_top_edge(threshold_px: i32) -> bool {
    unsafe {
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_ok() {
            return pt.y <= threshold_px;
        }
        false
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
            let quoted = format!("\"{}\"", exe.display());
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
            && data_len > 0;
        let _ = RegCloseKey(hkey);
        exists
    }
}

#[cfg(not(windows))]
pub fn apply_overlay_window_styles(_hwnd_raw: isize) {}
#[cfg(not(windows))]
pub fn set_capture_visibility(_hwnd_raw: isize, _show_in_captures: bool) {}
#[cfg(not(windows))]
pub fn init_fixed_overlay_window(_hwnd_raw: isize, _desired_w_logical: i32, _desired_h_logical: i32) {}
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
pub fn is_cursor_at_top_edge(_threshold_px: i32) -> bool {
    false
}
#[cfg(not(windows))]
pub fn set_windows_autostart(_enabled: bool) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn get_windows_autostart() -> bool {
    false
}
