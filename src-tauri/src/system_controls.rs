use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Mutex, OnceLock,
};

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
    pub headphone_name: Option<String>,
    pub headphone_pct: Option<u32>,
    pub mic_in_use: bool,
    pub cam_in_use: bool,
    pub hostname: String,
}

impl Default for WindowsSystemMetrics {
    fn default() -> Self {
        Self {
            cpu_pct: 0,
            ram_pct: 0,
            ram_used_gb: 0.0,
            ram_total_gb: 0.0,
            gpu_pct: 0,
            net_down_mbps: 0.0,
            net_up_kbps: 0.0,
            battery_pct: 100,
            battery_status: "ac".to_string(),
            battery_remaining_min: None,
            headphone_name: None,
            headphone_pct: None,
            mic_in_use: false,
            cam_in_use: false,
            hostname: std::env::var("COMPUTERNAME").unwrap_or_else(|_| "PC".to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalMonitorInfo {
    pub id: String,
    pub name: String,
    pub brightness: u32,
    pub supports_ddc: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetworkInfo {
    pub ssid: String,
    pub signal: u32,
    pub secured: bool,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDeviceInfo {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub connected: bool,
    pub battery_pct: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveControlsSnapshot {
    pub wifi_enabled: bool,
    pub wifi_ssid: String,
    pub wifi_networks: Vec<WifiNetworkInfo>,
    pub bluetooth_enabled: bool,
    pub bluetooth_devices: Vec<BluetoothDeviceInfo>,
    pub windows_dark_theme: bool,
    pub vpn_connected: bool,
    pub vpn_provider: String,
    pub vpn_country: String,
    pub vpn_ip: String,
    pub monitors: Vec<PhysicalMonitorInfo>,
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
fn run_hidden_cmd(program: &str, args: &[&str]) -> Result<String, String> {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;

    let mut child = std::process::Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| e.to_string())?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut r) = stdout_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut r) = stderr_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });

    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Ok(st),
            Ok(None) => {
                if std::time::Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err(format!("Таймаут команды {program}"));
                }
                std::thread::sleep(std::time::Duration::from_millis(12));
            }
            Err(e) => break Err(e.to_string()),
        }
    }?;

    let stdout_bytes = out_handle.join().unwrap_or_default();
    let stderr_bytes = err_handle.join().unwrap_or_default();
    let stdout = String::from_utf8_lossy(&stdout_bytes).to_string();
    let stderr = String::from_utf8_lossy(&stderr_bytes).to_string();
    if status.success() {
        Ok(stdout)
    } else if !stdout.trim().is_empty() {
        Err(stdout.trim().to_string())
    } else if !stderr.trim().is_empty() {
        Err(stderr.trim().to_string())
    } else {
        Err(format!("Команда {program} завершилась с ошибкой"))
    }
}

#[cfg(windows)]
fn run_hidden_powershell(script: &str) -> Result<String, String> {
    let wrapped = format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; {script}"
    );
    run_hidden_cmd(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &wrapped,
        ],
    )
}

#[cfg(windows)]
static GPU_USAGE_PCT: AtomicU32 = AtomicU32::new(0);
#[cfg(windows)]
static GPU_SAMPLER_STARTED: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
fn ensure_gpu_sampler_running() {
    if GPU_SAMPLER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        loop {
            let sampled = sample_gpu_once();
            GPU_USAGE_PCT.store(sampled.min(100), Ordering::Relaxed);
            std::thread::sleep(std::time::Duration::from_millis(2500));
        }
    });
}

#[cfg(windows)]
fn sample_gpu_once() -> u32 {
    if let Ok(out) = run_hidden_cmd(
        "nvidia-smi",
        &["--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
    ) {
        if let Some(first) = out.lines().next() {
            if let Ok(val) = first.trim().parse::<f64>() {
                return val.round().clamp(0.0, 100.0) as u32;
            }
        }
    }
    if let Ok(out) = run_hidden_powershell(
        "try { $v = (Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage' -ErrorAction Stop).CounterSamples | Measure-Object -Property CookedValue -Sum; [Math]::Min(100, [Math]::Round([double]$v.Sum)) } catch { 0 }",
    ) {
        if let Ok(val) = out.trim().parse::<f64>() {
            return val.round().clamp(0.0, 100.0) as u32;
        }
    }
    0
}

#[cfg(windows)]
#[derive(Clone)]
struct CachedBtDevices {
    ts: std::time::Instant,
    devices: Vec<BluetoothDeviceInfo>,
}

#[cfg(windows)]
static BT_DEVICES_CACHE: OnceLock<Mutex<Option<CachedBtDevices>>> = OnceLock::new();
#[cfg(windows)]
static BT_REFRESHING: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
fn bt_cache_cell() -> &'static Mutex<Option<CachedBtDevices>> {
    BT_DEVICES_CACHE.get_or_init(|| Mutex::new(None))
}

#[cfg(windows)]
fn spawn_bluetooth_cache_refresh() {
    if BT_REFRESHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        let fresh = query_bluetooth_devices_ps();
        if let Ok(mut guard) = bt_cache_cell().lock() {
            *guard = Some(CachedBtDevices {
                ts: std::time::Instant::now(),
                devices: fresh,
            });
        }
        BT_REFRESHING.store(false, Ordering::SeqCst);
    });
}

#[cfg(windows)]
fn get_cached_bluetooth_devices(force_refresh: bool) -> Vec<BluetoothDeviceInfo> {
    let cell = bt_cache_cell();
    if force_refresh {
        let fresh = query_bluetooth_devices_ps();
        if let Ok(mut guard) = cell.lock() {
            *guard = Some(CachedBtDevices {
                ts: std::time::Instant::now(),
                devices: fresh.clone(),
            });
        }
        return fresh;
    }

    let (cached_list, needs_refresh) = if let Ok(guard) = cell.lock() {
        if let Some(ref c) = *guard {
            (
                c.devices.clone(),
                c.ts.elapsed() >= std::time::Duration::from_secs(30),
            )
        } else {
            (Vec::new(), true)
        }
    } else {
        (Vec::new(), false)
    };

    if needs_refresh {
        spawn_bluetooth_cache_refresh();
    }
    cached_list
}

#[cfg(windows)]
fn query_bluetooth_devices_ps() -> Vec<BluetoothDeviceInfo> {
    let script = r#"
$devs = @()
try {
  $pnp = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object {
    $_.FriendlyName -and
    $_.FriendlyName -notmatch 'Bluetooth Device \(RFCOMM|Enumerator|Transport|LE Enumerator|AVRCP|Hands-Free AG Audio|Adapter|Intel\(R\) Wireless Bluetooth|Realtek Bluetooth|MediaTek Bluetooth|Qualcomm'
  }
  $seen = @{}
  foreach ($d in $pnp) {
    $name = [string]$d.FriendlyName
    if ($seen.ContainsKey($name)) { continue }
    $seen[$name] = $true
    $conn = $false
    try {
      $pres = Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName 'DEVPKEY_Device_IsPresent' -ErrorAction SilentlyContinue
      if ($pres -and $pres.Data -eq $true) { $conn = $true }
    } catch {}
    $bat = $null
    try {
      $bprop = Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue
      if ($bprop -and $null -ne $bprop.Data) { $bat = [int]$bprop.Data }
    } catch {}
    $low = $name.ToLower()
    $kind = if ($low -match 'headphone|airpods|buds|wh-|wf-|sony|jbl|marshall|bose|sennheiser|beats|headset|audio|ear|науш|гарнитур') { 'headphones' }
      elseif ($low -match 'mouse|mx |razer|logitech.*g|мышь') { 'mouse' }
      elseif ($low -match 'keyboard|keychron|клавиатур') { 'keyboard' }
      elseif ($low -match 'speaker|boom|колонк') { 'speaker' }
      else { 'other' }
    $devs += [PSCustomObject]@{
      id = [string]$d.InstanceId
      name = $name
      kind = $kind
      connected = [bool]$conn
      batteryPct = $bat
    }
  }
} catch {}
$devs | ConvertTo-Json -Compress -Depth 3
"#;

    let Ok(raw) = run_hidden_powershell(script) else {
        return vec![];
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return vec![];
    }
    if trimmed.starts_with('[') {
        serde_json::from_str::<Vec<BluetoothDeviceInfo>>(trimmed).unwrap_or_default()
    } else if trimmed.starts_with('{') {
        serde_json::from_str::<BluetoothDeviceInfo>(trimmed)
            .map(|d| vec![d])
            .unwrap_or_default()
    } else {
        vec![]
    }
}

#[cfg(windows)]
fn sample_network_and_vpn() -> (f64, f64, bool, String) {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::Win32::Foundation::NO_ERROR;
    use windows::Win32::NetworkManagement::IpHelper::{
        FreeMibTable, GetIfTable2, MIB_IF_ROW2, MIB_IF_TABLE2,
    };
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;

    static PREV_NET: Mutex<Option<(std::time::Instant, u64, u64)>> = Mutex::new(None);

    struct TableGuard(*mut MIB_IF_TABLE2);
    impl Drop for TableGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    FreeMibTable(self.0 as *const std::ffi::c_void);
                }
            }
        }
    }

    let mut total_rx: u64 = 0;
    let mut total_tx: u64 = 0;
    let mut vpn_connected = false;
    let mut vpn_provider = String::new();

    unsafe {
        let mut table_ptr: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        let status = GetIfTable2(&mut table_ptr);
        if status == NO_ERROR && !table_ptr.is_null() {
            let _guard = TableGuard(table_ptr);
            let table = &*table_ptr;
            let count = table.NumEntries as usize;
            if count > 0 {
                let rows: &[MIB_IF_ROW2] =
                    std::slice::from_raw_parts(table.Table.as_ptr(), count);
                for row in rows {
                    if row.OperStatus != IfOperStatusUp || row.Type == 24 {
                        continue;
                    }
                    let dlen = row
                        .Description
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(row.Description.len());
                    let desc = OsString::from_wide(&row.Description[..dlen])
                        .to_string_lossy()
                        .into_owned();
                    let alen = row
                        .Alias
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(row.Alias.len());
                    let alias = OsString::from_wide(&row.Alias[..alen])
                        .to_string_lossy()
                        .into_owned();
                    let combined = format!("{desc} {alias}").to_lowercase();

                    if combined.contains("wireguard")
                        || combined.contains("wintun")
                        || combined.contains("openvpn")
                        || combined.contains("tap-windows")
                        || combined.contains("tailscale")
                        || combined.contains("nordlynx")
                        || combined.contains("proton")
                        || combined.contains("amnezia")
                        || combined.contains("cloudflare")
                        || combined.contains("cisco anyconnect")
                        || combined.contains("fortinet")
                        || combined.contains("vpn")
                    {
                        vpn_connected = true;
                        if vpn_provider.is_empty() {
                            vpn_provider = if !alias.trim().is_empty() {
                                alias.trim().to_string()
                            } else {
                                desc.trim().to_string()
                            };
                        }
                    }

                    // Skip virtual filter/hyper-v duplicates when summing real NIC throughput
                    if combined.contains("filter")
                        || combined.contains("qos packet")
                        || combined.contains("wfp ")
                        || combined.contains("loopback")
                    {
                        continue;
                    }
                    total_rx = total_rx.saturating_add(row.InOctets);
                    total_tx = total_tx.saturating_add(row.OutOctets);
                }
            }
        }
    }

    let now = std::time::Instant::now();
    let mut guard = PREV_NET.lock().unwrap_or_else(|e| e.into_inner());
    let (down_mbps, up_kbps) = if let Some((prev_ts, prev_rx, prev_tx)) = *guard {
        let dt = now.duration_since(prev_ts).as_secs_f64().max(0.2);
        let drx = total_rx.saturating_sub(prev_rx) as f64;
        let dtx = total_tx.saturating_sub(prev_tx) as f64;
        let down = ((drx * 8.0) / dt / 1_000_000.0 * 10.0).round() / 10.0;
        let up = ((dtx / dt / 1024.0) * 10.0).round() / 10.0;
        (down, up)
    } else {
        (0.0, 0.0)
    };
    *guard = Some((now, total_rx, total_tx));
    (down_mbps, up_kbps, vpn_connected, vpn_provider)
}

#[cfg(windows)]
pub fn read_windows_metrics() -> WindowsSystemMetrics {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    ensure_gpu_sampler_running();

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

    let (net_down_mbps, net_up_kbps, _, _) = sample_network_and_vpn();
    let bt_devices = get_cached_bluetooth_devices(false);
    let headphone = bt_devices
        .iter()
        .find(|d| d.connected && (d.kind == "headphones" || d.kind == "speaker"))
        .or_else(|| bt_devices.iter().find(|d| d.connected && d.battery_pct.is_some()));

    let hostname = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows PC".to_string());

    WindowsSystemMetrics {
        cpu_pct: sample_cpu_usage(),
        ram_pct,
        ram_used_gb: (ram_used_gb * 10.0).round() / 10.0,
        ram_total_gb: (ram_total_gb * 10.0).round() / 10.0,
        gpu_pct: GPU_USAGE_PCT.load(Ordering::Relaxed),
        net_down_mbps,
        net_up_kbps,
        battery_pct,
        battery_status,
        battery_remaining_min,
        headphone_name: headphone.map(|d| d.name.clone()),
        headphone_pct: headphone.and_then(|d| d.battery_pct),
        mic_in_use: check_capability_active("microphone"),
        cam_in_use: check_capability_active("webcam"),
        hostname,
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
        let (mut idle, mut kernel, mut user) =
            (FILETIME::default(), FILETIME::default(), FILETIME::default());
        if GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_err() {
            return 0;
        }
        let i = to_u64(idle);
        let k = to_u64(kernel);
        let u = to_u64(user);
        let mut prev = PREV.lock().unwrap_or_else(|e| e.into_inner());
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
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(wide.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        ) != ERROR_SUCCESS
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
            if RegOpenKeyExW(
                hkey,
                PCWSTR(name_buf.as_ptr()),
                Some(0),
                KEY_READ,
                &mut subkey,
            ) == ERROR_SUCCESS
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
                    && val == 0
                {
                    active = true;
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
fn wait_radio_async(info: &windows::Foundation::IAsyncInfo, timeout_ms: u64) -> bool {
    use windows::Foundation::AsyncStatus;
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        match info.Status() {
            Ok(AsyncStatus::Started) => {
                if std::time::Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(std::time::Duration::from_millis(4));
            }
            Ok(AsyncStatus::Completed) => return true,
            _ => return false,
        }
    }
}

#[cfg(windows)]
fn read_winrt_radio_state(target_kind: windows::Devices::Radios::RadioKind) -> Option<bool> {
    use windows::core::Interface;
    use windows::Devices::Radios::{Radio, RadioState};
    use windows::Foundation::IAsyncInfo;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let op = Radio::GetRadiosAsync().ok()?;
    let info: IAsyncInfo = op.cast().ok()?;
    if !wait_radio_async(&info, 1500) {
        return None;
    }
    let radios = op.GetResults().ok()?;
    let count = radios.Size().unwrap_or(0);
    let mut found_any = false;
    for i in 0..count {
        if let Ok(radio) = radios.GetAt(i) {
            if radio.Kind().ok() == Some(target_kind) {
                found_any = true;
                if radio.State().ok() == Some(RadioState::On) {
                    return Some(true);
                }
            }
        }
    }
    if found_any {
        Some(false)
    } else {
        None
    }
}

#[cfg(windows)]
fn set_winrt_radio_state(
    target_kind: windows::Devices::Radios::RadioKind,
    enabled: bool,
) -> Result<(), String> {
    use windows::core::Interface;
    use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioState};
    use windows::Foundation::IAsyncInfo;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    if let Ok(acc_op) = Radio::RequestAccessAsync() {
        if let Ok(acc_info) = acc_op.cast::<IAsyncInfo>() {
            if wait_radio_async(&acc_info, 1500) {
                if let Ok(status) = acc_op.GetResults() {
                    if status != RadioAccessStatus::Allowed {
                        return Err(
                            "Нет системного разрешения на управление радиомодулями в Windows"
                                .to_string(),
                        );
                    }
                }
            }
        }
    }

    let op = Radio::GetRadiosAsync().map_err(|e| e.to_string())?;
    let info: IAsyncInfo = op.cast().map_err(|e| e.to_string())?;
    if !wait_radio_async(&info, 1800) {
        return Err("Таймаут получения списка радиомодулей Windows".to_string());
    }
    let radios = op.GetResults().map_err(|e| e.to_string())?;
    let count = radios.Size().unwrap_or(0);
    let target_state = if enabled {
        RadioState::On
    } else {
        RadioState::Off
    };

    let mut matched = 0u32;
    for i in 0..count {
        if let Ok(radio) = radios.GetAt(i) {
            if radio.Kind().ok() == Some(target_kind) {
                matched += 1;
                let set_op = radio
                    .SetStateAsync(target_state)
                    .map_err(|e| e.to_string())?;
                let set_info: IAsyncInfo = set_op.cast().map_err(|e| e.to_string())?;
                if !wait_radio_async(&set_info, 2500) {
                    return Err("Таймаут переключения радиомодуля".to_string());
                }
                let status = set_op.GetResults().map_err(|e| e.to_string())?;
                if status != RadioAccessStatus::Allowed {
                    return Err(format!(
                        "Windows отклонила переключение ({status:?})"
                    ));
                }
            }
        }
    }
    if matched == 0 {
        return Err("Адаптер не найден или отключён в системе".to_string());
    }
    Ok(())
}

#[cfg(windows)]
fn parse_wlan_interfaces() -> (bool, String, String) {
    // Returns (connected_or_up, active_ssid, adapter_name)
    let Ok(out) = run_hidden_cmd("cmd.exe", &["/C", "chcp 65001 >nul && netsh wlan show interfaces"]) else {
        return (false, String::new(), String::new());
    };
    let mut adapter_name = String::new();
    let mut connected = false;
    let mut ssid = String::new();

    for line in out.lines() {
        let Some((raw_k, raw_v)) = line.split_once(':') else {
            continue;
        };
        let key = raw_k.trim().to_lowercase();
        let val = raw_v.trim().to_string();

        if (key == "name" || key == "имя") && adapter_name.is_empty() {
            adapter_name = val;
        } else if key == "state" || key == "состояние" {
            let vl = val.to_lowercase();
            if (vl.contains("connected") || vl.contains("подключ"))
                && !vl.contains("disconnected")
                && !vl.contains("отключ")
            {
                connected = true;
            }
        } else if key == "ssid" && !val.is_empty() && connected && ssid.is_empty() {
            ssid = val;
        }
    }
    (connected, ssid, adapter_name)
}

#[cfg(windows)]
fn parse_wlan_networks(active_ssid: &str) -> Vec<WifiNetworkInfo> {
    let Ok(out) = run_hidden_cmd(
        "cmd.exe",
        &["/C", "chcp 65001 >nul && netsh wlan show networks mode=bssid"],
    ) else {
        return vec![];
    };

    let mut list: Vec<WifiNetworkInfo> = Vec::new();
    let mut cur_ssid = String::new();
    let mut cur_secured = true;
    let mut cur_signal: u32 = 0;

    let flush_entry =
        |list: &mut Vec<WifiNetworkInfo>, ssid: &str, signal: u32, secured: bool| {
            let clean = ssid.trim();
            if clean.is_empty() {
                return;
            }
            let is_conn = !active_ssid.is_empty() && clean == active_ssid;
            if let Some(existing) = list.iter_mut().find(|n| n.ssid == clean) {
                existing.signal = existing.signal.max(signal);
                existing.connected = existing.connected || is_conn;
            } else {
                list.push(WifiNetworkInfo {
                    ssid: clean.to_string(),
                    signal,
                    secured,
                    connected: is_conn,
                });
            }
        };

    for line in out.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((raw_k, raw_v)) = trimmed.split_once(':') else {
            continue;
        };
        let key = raw_k.trim();
        let key_low = key.to_lowercase();
        let val = raw_v.trim();

        if key_low.starts_with("ssid ") && !key_low.starts_with("bssid") {
            flush_entry(&mut list, &cur_ssid, cur_signal, cur_secured);
            cur_ssid = val.to_string();
            cur_secured = true;
            cur_signal = 0;
        } else if key_low.contains("authentication")
            || key_low.contains("проверка подлинности")
            || key_low.contains("аутентификация")
        {
            let vl = val.to_lowercase();
            cur_secured = !(vl.contains("open") || vl.contains("открыт"));
        } else if key_low == "signal" || key_low == "сигнал" {
            let digits: String = val.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(sig) = digits.parse::<u32>() {
                cur_signal = cur_signal.max(sig.min(100));
            }
        }
    }
    flush_entry(&mut list, &cur_ssid, cur_signal, cur_secured);

    if !active_ssid.is_empty() && !list.iter().any(|n| n.ssid == active_ssid) {
        list.insert(
            0,
            WifiNetworkInfo {
                ssid: active_ssid.to_string(),
                signal: 100,
                secured: true,
                connected: true,
            },
        );
    }

    list.sort_by(|a, b| {
        b.connected
            .cmp(&a.connected)
            .then_with(|| b.signal.cmp(&a.signal))
    });
    list
}

#[cfg(windows)]
pub fn set_wifi_enabled(enabled: bool) -> Result<(), String> {
    use windows::Devices::Radios::RadioKind;
    if set_winrt_radio_state(RadioKind::WiFi, enabled).is_ok() {
        return Ok(());
    }
    let (_, _, adapter_name) = parse_wlan_interfaces();
    let iface = if adapter_name.is_empty() {
        "Wi-Fi".to_string()
    } else {
        adapter_name
    };
    let state_arg = if enabled { "enabled" } else { "disabled" };
    run_hidden_cmd(
        "netsh",
        &[
            "interface",
            "set",
            "interface",
            &format!("name=\"{iface}\""),
            &format!("admin={state_arg}"),
        ],
    )
    .map(|_| ())
    .map_err(|e| format!("Не удалось переключить Wi-Fi: {e}"))
}

#[cfg(windows)]
pub fn connect_wifi_network(ssid: &str) -> Result<(), String> {
    let clean = ssid.trim();
    if clean.is_empty() {
        return Err("Не указано имя сети Wi-Fi".into());
    }
    let _ = set_wifi_enabled(true);
    let arg = format!("name={clean}");
    match run_hidden_cmd(
        "cmd.exe",
        &[
            "/C",
            &format!("chcp 65001 >nul && netsh wlan connect name=\"{}\"", clean.replace('"', "")),
        ],
    ) {
        Ok(_) => {
            let _ = arg;
            Ok(())
        }
        Err(err) => {
            // If profile doesn't exist yet, open native Windows Wi-Fi flyout for password entry
            let _ = run_hidden_cmd("cmd.exe", &["/C", "start", "", "ms-availablenetworks:"]);
            Err(format!(
                "Нет сохранённого профиля для «{clean}» ({err}). Открыто меню сетей Windows"
            ))
        }
    }
}

#[cfg(windows)]
pub fn set_bluetooth_enabled(enabled: bool) -> Result<(), String> {
    use windows::Devices::Radios::RadioKind;
    set_winrt_radio_state(RadioKind::Bluetooth, enabled)
}

#[cfg(windows)]
pub fn open_windows_bluetooth_settings() -> Result<(), String> {
    run_hidden_cmd("cmd.exe", &["/C", "start", "", "ms-settings:bluetooth"]).map(|_| ())
}

#[cfg(windows)]
pub fn open_windows_vpn_settings() -> Result<(), String> {
    run_hidden_cmd("cmd.exe", &["/C", "start", "", "ms-settings:network-vpn"]).map(|_| ())
}

#[cfg(windows)]
pub fn launch_task_manager() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    match std::process::Command::new("taskmgr.exe").spawn() {
        Ok(_) => Ok(()),
        Err(_) => std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", "taskmgr.exe"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Не удалось открыть Диспетчер задач: {e}")),
    }
}

#[cfg(windows)]
pub fn read_windows_dark_theme() -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY_CURRENT_USER, KEY_READ,
    };

    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\0"
        .encode_utf16()
        .collect();
    let val_name: Vec<u16> = "AppsUseLightTheme\0".encode_utf16().collect();
    unsafe {
        let mut hkey = Default::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return true;
        }
        let mut val: u32 = 0;
        let mut len = std::mem::size_of::<u32>() as u32;
        let ok = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            None,
            Some(&mut val as *mut u32 as *mut u8),
            Some(&mut len),
        ) == ERROR_SUCCESS;
        let _ = RegCloseKey(hkey);
        if ok {
            val == 0
        } else {
            true
        }
    }
}

#[cfg(windows)]
pub fn set_windows_dark_theme(dark: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{ERROR_SUCCESS, LPARAM, WPARAM};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER, KEY_SET_VALUE, REG_DWORD,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
    };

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
fn read_wmi_laptop_brightness() -> Option<u32> {
    let out = run_hidden_powershell(
        "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty CurrentBrightness)",
    )
    .ok()?;
    out.trim().parse::<u32>().ok().map(|v| v.min(100))
}

#[cfg(windows)]
fn set_wmi_laptop_brightness(brightness: u32) -> Result<(), String> {
    let target = brightness.min(100);
    run_hidden_powershell(&format!(
        "$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1; if ($m) {{ Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{{ Timeout = 1; Brightness = {target} }} | Out-Null }}"
    ))
    .map(|_| ())
}

#[cfg(windows)]
pub fn read_physical_monitors() -> Vec<PhysicalMonitorInfo> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::core::PCWSTR;
    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayDevicesW, EnumDisplayMonitors, GetMonitorInfoW, DISPLAY_DEVICEW, HDC,
        HMONITOR, MONITORINFO, MONITORINFOEXW,
    };

    unsafe extern "system" fn enum_cb(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<HMONITOR>);
        list.push(hmon);
        BOOL(1)
    }

    let mut result = Vec::new();
    let wmi_bright = read_wmi_laptop_brightness();

    unsafe {
        let mut monitors: Vec<HMONITOR> = Vec::new();
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(enum_cb),
            LPARAM(&mut monitors as *mut _ as isize),
        );

        for (idx, hmon) in monitors.into_iter().enumerate() {
            let mut friendly_name = format!("Монитор {}", idx + 1);
            let mut mi: MONITORINFOEXW = std::mem::zeroed();
            mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
            if GetMonitorInfoW(hmon, &mut mi.monitorInfo as *mut MONITORINFO).as_bool() {
                let mut dd: DISPLAY_DEVICEW = std::mem::zeroed();
                dd.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
                if EnumDisplayDevicesW(PCWSTR(mi.szDevice.as_ptr()), 0, &mut dd, 0).as_bool() {
                    let len = dd
                        .DeviceString
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(dd.DeviceString.len());
                    let s = OsString::from_wide(&dd.DeviceString[..len])
                        .to_string_lossy()
                        .trim()
                        .to_string();
                    if !s.is_empty() && s != "Generic PnP Monitor" {
                        friendly_name = s;
                    }
                }
            }

            let mut brightness = wmi_bright.unwrap_or(75);
            let mut supports_ddc = false;
            let mut count = 0u32;
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count).is_ok() && count > 0 {
                let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
                if GetPhysicalMonitorsFromHMONITOR(hmon, &mut phys).is_ok() {
                    let desc_buf = phys[0].szPhysicalMonitorDescription;
                    let desc_len = desc_buf
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(desc_buf.len());
                    let phys_desc = OsString::from_wide(&desc_buf[..desc_len])
                        .to_string_lossy()
                        .trim()
                        .to_string();
                    if friendly_name.starts_with("Монитор")
                        && !phys_desc.is_empty()
                        && phys_desc != "Generic PnP Monitor"
                    {
                        friendly_name = phys_desc;
                    }

                    let (mut min_b, mut cur_b, mut max_b) = (0u32, 0u32, 100u32);
                    if GetMonitorBrightness(
                        phys[0].hPhysicalMonitor,
                        &mut min_b,
                        &mut cur_b,
                        &mut max_b,
                    ) != 0
                        && max_b > min_b
                    {
                        brightness =
                            (((cur_b.saturating_sub(min_b)) * 100) / (max_b - min_b)).min(100);
                        supports_ddc = true;
                    }
                    let _ = DestroyPhysicalMonitors(&phys);
                }
            }

            result.push(PhysicalMonitorInfo {
                id: format!("mon-{}", idx + 1),
                name: friendly_name,
                brightness,
                supports_ddc,
            });
        }
    }

    if result.is_empty() {
        result.push(PhysicalMonitorInfo {
            id: "mon-1".to_string(),
            name: "Основной монитор".to_string(),
            brightness: wmi_bright.unwrap_or(75),
            supports_ddc: false,
        });
    }
    result
}

#[cfg(windows)]
pub fn set_monitor_ddc_brightness(monitor_index: usize, brightness: u32) -> Result<(), String> {
    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};

    unsafe extern "system" fn enum_cb(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<HMONITOR>);
        list.push(hmon);
        BOOL(1)
    }

    let clamped = brightness.min(100);
    let mut ddc_applied = false;
    unsafe {
        let mut monitors: Vec<HMONITOR> = Vec::new();
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(enum_cb),
            LPARAM(&mut monitors as *mut _ as isize),
        );
        if let Some(&hmon) = monitors.get(monitor_index) {
            let mut count = 0u32;
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count).is_ok() && count > 0 {
                let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
                if GetPhysicalMonitorsFromHMONITOR(hmon, &mut phys).is_ok() {
                    let (mut min_b, mut cur_b, mut max_b) = (0u32, 0u32, 100u32);
                    if GetMonitorBrightness(
                        phys[0].hPhysicalMonitor,
                        &mut min_b,
                        &mut cur_b,
                        &mut max_b,
                    ) != 0
                        && max_b > min_b
                    {
                        let target = min_b + ((max_b - min_b) * clamped) / 100;
                        if SetMonitorBrightness(phys[0].hPhysicalMonitor, target) != 0 {
                            ddc_applied = true;
                        }
                    }
                    let _ = DestroyPhysicalMonitors(&phys);
                }
            }
        }
    }

    if !ddc_applied {
        set_wmi_laptop_brightness(clamped)?;
    }
    Ok(())
}

#[cfg(windows)]
pub fn read_live_controls(force_refresh_bt: bool) -> LiveControlsSnapshot {
    use windows::Devices::Radios::RadioKind;

    let (wlan_connected, wlan_ssid, _) = parse_wlan_interfaces();
    let wifi_radio = read_winrt_radio_state(RadioKind::WiFi);
    let wifi_enabled = wifi_radio.unwrap_or(wlan_connected || !wlan_ssid.is_empty());
    let wifi_networks = if wifi_enabled {
        parse_wlan_networks(&wlan_ssid)
    } else {
        vec![]
    };

    let bluetooth_enabled = read_winrt_radio_state(RadioKind::Bluetooth).unwrap_or(false);
    let bluetooth_devices = if bluetooth_enabled {
        get_cached_bluetooth_devices(force_refresh_bt)
    } else {
        vec![]
    };

    let (_, _, vpn_connected, vpn_provider) = sample_network_and_vpn();
    let windows_dark_theme = read_windows_dark_theme();
    let monitors = read_physical_monitors();

    LiveControlsSnapshot {
        wifi_enabled,
        wifi_ssid: if wlan_connected && !wlan_ssid.is_empty() {
            wlan_ssid
        } else if wifi_enabled {
            "Не подключено".to_string()
        } else {
            String::new()
        },
        wifi_networks,
        bluetooth_enabled,
        bluetooth_devices,
        windows_dark_theme,
        vpn_connected,
        vpn_provider: if vpn_provider.is_empty() {
            "VPN".to_string()
        } else {
            vpn_provider
        },
        vpn_country: String::new(),
        vpn_ip: String::new(),
        monitors,
    }
}

#[cfg(windows)]
pub fn execute_power_command(action: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use windows::Win32::System::Shutdown::{
        ExitWindowsEx, LockWorkStation, EWX_REBOOT, EWX_SHUTDOWN, SHTDN_REASON_MAJOR_OTHER,
    };

    unsafe {
        match action {
            "lock" => {
                LockWorkStation().map_err(|e| e.to_string())?;
            }
            "sleep" => {
                std::process::Command::new("rundll32.exe")
                    .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                    .creation_flags(CREATE_NO_WINDOW)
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
        cpu_pct: 12,
        ram_pct: 40,
        ram_used_gb: 6.4,
        ram_total_gb: 16.0,
        gpu_pct: 8,
        net_down_mbps: 1.2,
        net_up_kbps: 80.0,
        battery_pct: 82,
        battery_status: "discharging".into(),
        battery_remaining_min: Some(240),
        headphone_name: None,
        headphone_pct: None,
        mic_in_use: false,
        cam_in_use: false,
        hostname: "PC".into(),
    }
}
#[cfg(not(windows))]
pub fn read_live_controls(_force_refresh_bt: bool) -> LiveControlsSnapshot {
    LiveControlsSnapshot {
        wifi_enabled: false,
        wifi_ssid: String::new(),
        wifi_networks: vec![],
        bluetooth_enabled: false,
        bluetooth_devices: vec![],
        windows_dark_theme: true,
        vpn_connected: false,
        vpn_provider: "VPN".into(),
        vpn_country: String::new(),
        vpn_ip: String::new(),
        monitors: vec![],
    }
}
#[cfg(not(windows))]
pub fn set_wifi_enabled(_enabled: bool) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn connect_wifi_network(_ssid: &str) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn set_bluetooth_enabled(_enabled: bool) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn open_windows_bluetooth_settings() -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn open_windows_vpn_settings() -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn launch_task_manager() -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn read_windows_dark_theme() -> bool { true }
#[cfg(not(windows))]
pub fn set_windows_dark_theme(_dark: bool) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn set_monitor_ddc_brightness(_monitor_index: usize, _brightness: u32) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn execute_power_command(_action: &str) -> Result<(), String> { Ok(()) }
