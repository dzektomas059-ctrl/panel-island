use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsSystemMetrics {
    pub cpu_pct: u32,
    pub ram_pct: u32,
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub gpu_pct: u32,
    pub net_down_mbps: f64,
    pub net_up_kbps: f64,
    pub battery_pct: u32,
    pub battery_status: String,
    pub battery_remaining_min: Option<u32>,
    pub mic_in_use: bool,
    pub cam_in_use: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalMonitorInfo {
    pub id: String,
    pub name: String,
    pub brightness: u32,
    pub supports_ddc: bool,
}

#[cfg(windows)]
pub fn read_windows_metrics() -> WindowsSystemMetrics {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut ram_pct = 0u32;
    let mut ram_used_gb = 0.0;
    let mut ram_total_gb = 0.0;
    unsafe {
        let mut mem = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        if GlobalMemoryStatusEx(&mut mem).is_ok() {
            ram_pct = mem.dwMemoryLoad;
            ram_total_gb = (mem.ullTotalPhys as f64) / 1073741824.0;
            ram_used_gb = ((mem.ullTotalPhys - mem.ullAvailPhys) as f64) / 1073741824.0;
        }
    }

    let mut battery_pct = 100u32;
    let mut battery_status = "ac".to_string();
    let mut battery_remaining_min = None;
    unsafe {
        let mut sps = SYSTEM_POWER_STATUS::default();
        if GetSystemPowerStatus(&mut sps).is_ok() {
            if sps.BatteryLifePercent <= 100 {
                battery_pct = sps.BatteryLifePercent as u32;
            }
            battery_status = if (sps.BatteryFlag & 8) != 0 {
                "charging".to_string()
            } else if sps.ACLineStatus == 1 {
                "ac".to_string()
            } else {
                "discharging".to_string()
            };
            if sps.BatteryLifeTime != u32::MAX {
                battery_remaining_min = Some(sps.BatteryLifeTime / 60);
            }
        }
    }

    let mic_in_use = check_capability_active("microphone");
    let cam_in_use = check_capability_active("webcam");

    WindowsSystemMetrics {
        cpu_pct: sample_cpu_usage(),
        ram_pct,
        ram_used_gb,
        ram_total_gb,
        gpu_pct: 12,
        net_down_mbps: 0.0,
        net_up_kbps: 0.0,
        battery_pct,
        battery_status,
        battery_remaining_min,
        mic_in_use,
        cam_in_use,
    }
}

#[cfg(windows)]
fn sample_cpu_usage() -> u32 {
    use std::sync::Mutex;
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;

    static PREV: Mutex<(u64, u64, u64)> = Mutex::new((0, 0, 0));
    let to_u64 = |ft: FILETIME| ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);

    unsafe {
        let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
        if GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_err() {
            return 0;
        }
        let i = to_u64(idle);
        let k = to_u64(kernel);
        let u = to_u64(user);
        let mut prev = PREV.lock().unwrap();
        let di = i.saturating_sub(prev.0);
        let dk = k.saturating_sub(prev.1);
        let du = u.saturating_sub(prev.2);
        *prev = (i, k, u);
        let total = dk + du;
        if total == 0 {
            return 0;
        }
        (((total.saturating_sub(di)) * 100) / total).min(100) as u32
    }
}

#[cfg(windows)]
fn check_capability_active(cap: &str) -> bool {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY_CURRENT_USER, KEY_READ,
    };

    let path = format!(
        "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\{cap}\0"
    );
    let wide: Vec<u16> = path.encode_utf16().collect();
    unsafe {
        let mut hkey = Default::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wide.as_ptr()), Some(0), KEY_READ, &mut hkey)
            != ERROR_SUCCESS
        {
            return false;
        }
        let mut idx = 0u32;
        let mut active = false;
        loop {
            let mut name_buf = [0u16; 256];
            let mut name_len = name_buf.len() as u32;
            if RegEnumKeyExW(
                hkey,
                idx,
                Some(PWSTR(name_buf.as_mut_ptr())),
                &mut name_len,
                None,
                None,
                None,
                None,
            ) != ERROR_SUCCESS
            {
                break;
            }
            idx += 1;
            let mut subkey = Default::default();
            if RegOpenKeyExW(hkey, PCWSTR(name_buf.as_ptr()), Some(0), KEY_READ, &mut subkey)
                == ERROR_SUCCESS
            {
                let stop_name: Vec<u16> = "LastUsedTimeStop\0".encode_utf16().collect();
                let mut val: u64 = 1;
                let mut val_len = std::mem::size_of::<u64>() as u32;
                if RegQueryValueExW(
                    subkey,
                    PCWSTR(stop_name.as_ptr()),
                    None,
                    None,
                    Some(&mut val as *mut u64 as *mut u8),
                    Some(&mut val_len),
                ) == ERROR_SUCCESS
                {
                    if val == 0 {
                        active = true;
                    }
                }
                let _ = RegCloseKey(subkey);
                if active {
                    break;
                }
            }
        }
        let _ = RegCloseKey(hkey);
        active
    }
}

#[cfg(windows)]
pub fn set_windows_dark_theme(dark: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{ERROR_SUCCESS, LPARAM, WPARAM};
    use windows::Win32::System::Registry::{RegCloseKey, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER, KEY_SET_VALUE, REG_DWORD};
    use windows::Win32::UI::WindowsAndMessaging::{SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE};

    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\0"
        .encode_utf16()
        .collect();
    let val_dword: u32 = if dark { 0 } else { 1 };
    let bytes = val_dword.to_le_bytes();

    unsafe {
        let mut hkey = Default::default();
        let open_res = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_SET_VALUE,
            &mut hkey,
        );
        if open_res != ERROR_SUCCESS {
            return Err(format!("Failed to open Personalize key: {:?}", open_res));
        }
        for name in ["AppsUseLightTheme\0", "SystemUsesLightTheme\0"] {
            let w: Vec<u16> = name.encode_utf16().collect();
            let _ = RegSetValueExW(hkey, PCWSTR(w.as_ptr()), None, REG_DWORD, Some(&bytes));
        }
        let _ = RegCloseKey(hkey);

        let msg: Vec<u16> = "ImmersiveColorSet\0".encode_utf16().collect();
        let mut res = 0usize;
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(msg.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            1000,
            Some(&mut res),
        );
    }
    Ok(())
}

#[cfg(windows)]
pub fn set_monitor_ddc_brightness(monitor_index: usize, brightness: u32) -> Result<(), String> {
    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};

    unsafe extern "system" fn enum_cb(hmon: HMONITOR, _hdc: HDC, _rect: *mut RECT, data: LPARAM) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<HMONITOR>);
        list.push(hmon);
        BOOL(1)
    }

    unsafe {
        let mut monitors: Vec<HMONITOR> = Vec::new();
        let _ = EnumDisplayMonitors(None, None, Some(enum_cb), LPARAM(&mut monitors as *mut _ as isize));
        let Some(&hmon) = monitors.get(monitor_index) else {
            return Err("Monitor index out of range".into());
        };
        let mut count = 0u32;
        if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count).is_err() || count == 0 {
            return Err("No physical monitors".into());
        }
        let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
        if GetPhysicalMonitorsFromHMONITOR(hmon, &mut phys).is_ok() {
            let (mut min_b, mut cur_b, mut max_b) = (0u32, 0u32, 100u32);
            let _ = GetMonitorBrightness(phys[0].hPhysicalMonitor, &mut min_b, &mut cur_b, &mut max_b);
            let target = min_b + ((max_b.saturating_sub(min_b)) * brightness.min(100)) / 100;
            let _ = SetMonitorBrightness(phys[0].hPhysicalMonitor, target);
            let _ = DestroyPhysicalMonitors(&phys);
        }
    }
    Ok(())
}

#[cfg(windows)]
pub fn execute_power_command(action: &str) -> Result<(), String> {
    use windows::Win32::System::Shutdown::{ExitWindowsEx, LockWorkStation, EWX_REBOOT, EWX_SHUTDOWN, SHTDN_REASON_MAJOR_OTHER};

    unsafe {
        match action {
            "lock" => {
                LockWorkStation().map_err(|e| e.to_string())?;
            }
            "sleep" => {
                std::process::Command::new("rundll32.exe")
                    .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                    .spawn()
                    .map_err(|e| e.to_string())?;
            }
            "restart" => {
                let _ = ExitWindowsEx(EWX_REBOOT, SHTDN_REASON_MAJOR_OTHER);
            }
            "shutdown" => {
                let _ = ExitWindowsEx(EWX_SHUTDOWN, SHTDN_REASON_MAJOR_OTHER);
            }
            _ => {}
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn read_windows_metrics() -> WindowsSystemMetrics {
    WindowsSystemMetrics {
        cpu_pct: 12, ram_pct: 40, ram_used_gb: 6.4, ram_total_gb: 16.0,
        gpu_pct: 8, net_down_mbps: 1.2, net_up_kbps: 80.0,
        battery_pct: 82, battery_status: "discharging".into(), battery_remaining_min: Some(240),
        mic_in_use: false, cam_in_use: false,
    }
}
#[cfg(not(windows))]
pub fn set_windows_dark_theme(_dark: bool) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn set_monitor_ddc_brightness(_monitor_index: usize, _brightness: u32) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn execute_power_command(_action: &str) -> Result<(), String> { Ok(()) }
