use crate::storage::WeatherCityRecord;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

static WEATHER_CACHE: std::sync::LazyLock<Mutex<HashMap<String, (i64, Value)>>> =
    std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

static INSTALLED_APPS_CACHE: std::sync::LazyLock<
    Mutex<Option<(std::time::Instant, Vec<InstalledAppInfo>)>>,
> = std::sync::LazyLock::new(|| Mutex::new(None));

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppInfo {
    pub id: String,
    pub name: String,
    pub target: String,
    pub kind: String,
    pub source: String,
    pub icon_url: Option<String>,
}

pub fn save_keyring_secret(scope: &str, api_key: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).map_err(|e| e.to_string())?;
    entry.set_password(api_key).map_err(|e| e.to_string())
}

pub fn load_keyring_secret(scope: &str) -> Option<String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).ok()?;
    entry.get_password().ok().filter(|s| !s.trim().is_empty())
}

pub fn delete_keyring_secret(scope: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).map_err(|e| e.to_string())?;
    let _ = entry.delete_credential();
    Ok(())
}

pub fn launch_windows_target(target: &str) -> Result<(), String> {
    let cleaned = target.trim().trim_matches('"').trim();
    if cleaned.is_empty() {
        return Err("Пустой путь для запуска".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows::core::PCWSTR;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let op_w: Vec<u16> = "open\0".encode_utf16().collect();
        let file_w: Vec<u16> = format!("{cleaned}\0").encode_utf16().collect();
        let hinst = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(op_w.as_ptr()),
                PCWSTR(file_w.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (hinst.0 as isize) > 32 {
            return Ok(());
        }

        std::process::Command::new("cmd")
            .args(["/C", "start", "", cleaned])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = cleaned;
    Ok(())
}

pub fn reveal_path_in_explorer(
    path: Option<&str>,
    fallback_dir: Option<&str>,
) -> Result<(), String> {
    let cleaned_file = path
        .map(|s| s.trim().trim_matches('"').trim())
        .filter(|s| !s.is_empty());
    let cleaned_dir = fallback_dir
        .map(|s| s.trim().trim_matches('"').trim())
        .filter(|s| !s.is_empty());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::path::Path;

        if let Some(file_str) = cleaned_file {
            let p = Path::new(file_str);
            if p.is_file() {
                let sanitized = file_str.replace('"', "");
                return std::process::Command::new("explorer.exe")
                    .raw_arg(format!("/select,\"{sanitized}\""))
                    .creation_flags(0x0800_0000)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| e.to_string());
            }
            if p.is_dir() {
                return launch_windows_target(file_str);
            }
            if let Some(parent) = p.parent() {
                if parent.is_dir() {
                    return launch_windows_target(&parent.to_string_lossy());
                }
            }
        }

        if let Some(dir_str) = cleaned_dir {
            let dp = Path::new(dir_str);
            if dp.is_dir() {
                return launch_windows_target(dir_str);
            }
        }

        if let Ok(profile) = std::env::var("USERPROFILE") {
            let dl = Path::new(&profile).join("Downloads");
            if dl.is_dir() {
                return launch_windows_target(&dl.to_string_lossy());
            }
            let home = Path::new(&profile);
            if home.is_dir() {
                return launch_windows_target(&home.to_string_lossy());
            }
        }
        return Err("Файл и папка загрузок не найдены".into());
    }
    #[cfg(not(windows))]
    {
        let _ = (cleaned_file, cleaned_dir);
        Ok(())
    }
}

#[cfg(windows)]
pub fn extract_icon_data_url(path: &str) -> Option<String> {
    use base64::Engine;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS,
    };
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};

    let trimmed = path.trim().trim_matches('"').trim();
    if trimmed.is_empty()
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("shell:")
    {
        return None;
    }
    let clean_path = trimmed
        .split_once(',')
        .map(|(p, _)| p.trim().trim_matches('"'))
        .unwrap_or(trimmed);
    if !std::path::Path::new(clean_path).exists() {
        return None;
    }

    let wide: Vec<u16> = format!("{clean_path}\0").encode_utf16().collect();
    unsafe {
        let mut shfi = SHFILEINFOW::default();
        let res = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut shfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res == 0 || shfi.hIcon.0.is_null() {
            return None;
        }

        let mut ii = ICONINFO::default();
        let ok_info = GetIconInfo(shfi.hIcon, &mut ii).is_ok();
        let mut out_data_url = None;

        if ok_info && !ii.hbmColor.0.is_null() {
            let hdc_screen = GetDC(None);
            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    ..Default::default()
                },
                ..Default::default()
            };
            let queried = GetDIBits(
                hdc_screen,
                ii.hbmColor,
                0,
                0,
                None,
                &mut bmi,
                DIB_RGB_COLORS,
            );
            let w = bmi.bmiHeader.biWidth.clamp(0, 256);
            let h = bmi.bmiHeader.biHeight.abs().clamp(0, 256);
            if queried != 0 && w >= 8 && h >= 8 {
                bmi.bmiHeader.biWidth = w;
                bmi.bmiHeader.biHeight = -h;
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB.0;
                bmi.bmiHeader.biSizeImage = 0;

                let mut pixels = vec![0u8; (w * h * 4) as usize];
                let got = GetDIBits(
                    hdc_screen,
                    ii.hbmColor,
                    0,
                    h as u32,
                    Some(pixels.as_mut_ptr() as *mut _),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                if got != 0 {
                    for chunk in pixels.chunks_exact_mut(4) {
                        chunk.swap(0, 2);
                    }
                    let all_zero_alpha = pixels.chunks_exact(4).all(|c| c[3] == 0);
                    if all_zero_alpha {
                        let mut applied_mask = false;
                        if !ii.hbmMask.0.is_null() {
                            let mut mask_bmi = BITMAPINFO {
                                bmiHeader: BITMAPINFOHEADER {
                                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                                    biWidth: w,
                                    biHeight: -h,
                                    biPlanes: 1,
                                    biBitCount: 32,
                                    biCompression: BI_RGB.0,
                                    ..Default::default()
                                },
                                ..Default::default()
                            };
                            let mut mask_px = vec![0u8; (w * h * 4) as usize];
                            if GetDIBits(
                                hdc_screen,
                                ii.hbmMask,
                                0,
                                h as u32,
                                Some(mask_px.as_mut_ptr() as *mut _),
                                &mut mask_bmi,
                                DIB_RGB_COLORS,
                            ) != 0
                            {
                                for (px, mk) in
                                    pixels.chunks_exact_mut(4).zip(mask_px.chunks_exact(4))
                                {
                                    px[3] = if mk[0] == 0 { 255 } else { 0 };
                                }
                                applied_mask = true;
                            }
                        }
                        if !applied_mask {
                            for px in pixels.chunks_exact_mut(4) {
                                if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                                    px[3] = 255;
                                }
                            }
                        }
                    }

                    if let Some(rgba_img) = image::RgbaImage::from_raw(w as u32, h as u32, pixels) {
                        let final_img = if w != 32 || h != 32 {
                            image::imageops::resize(
                                &rgba_img,
                                32,
                                32,
                                image::imageops::FilterType::Triangle,
                            )
                        } else {
                            rgba_img
                        };
                        let mut png_bytes = Vec::with_capacity(1024);
                        use image::codecs::png::{CompressionType, FilterType, PngEncoder};
                        use image::ImageEncoder;
                        let enc = PngEncoder::new_with_quality(
                            &mut png_bytes,
                            CompressionType::Fast,
                            FilterType::NoFilter,
                        );
                        if enc
                            .write_image(
                                final_img.as_raw(),
                                32,
                                32,
                                image::ExtendedColorType::Rgba8,
                            )
                            .is_ok()
                        {
                            let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
                            out_data_url = Some(format!("data:image/png;base64,{b64}"));
                        }
                    }
                }
            }
            ReleaseDC(None, hdc_screen);
        }

        if ok_info {
            if !ii.hbmColor.0.is_null() {
                let _ = DeleteObject(ii.hbmColor.into());
            }
            if !ii.hbmMask.0.is_null() {
                let _ = DeleteObject(ii.hbmMask.into());
            }
        }
        let _ = DestroyIcon(shfi.hIcon);
        out_data_url
    }
}

#[cfg(not(windows))]
pub fn extract_icon_data_url(_path: &str) -> Option<String> {
    None
}

#[cfg(windows)]
fn is_noise_shortcut_name(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    if lower.is_empty() {
        return true;
    }
    const NOISE: &[&str] = &[
        "uninstall",
        "удалить",
        "удаление",
        "деинсталл",
        "readme",
        "manual",
        "documentation",
        "справка",
        "помощь",
        "help",
        "website",
        "веб-сайт",
        "release notes",
        "changelog",
        "license",
        "лицензия",
        "unins000",
    ];
    NOISE.iter().any(|kw| lower.contains(kw))
}

#[cfg(windows)]
fn walk_shortcut_dir(
    dir: &std::path::Path,
    depth: usize,
    source: &str,
    out: &mut Vec<(String, String, String, Option<String>)>,
) {
    if depth == 0 || !dir.is_dir() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_shortcut_dir(&path, depth - 1, source, out);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "lnk" && ext != "exe" && ext != "url" {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let name = stem.trim().to_string();
        if is_noise_shortcut_name(&name) {
            continue;
        }
        let target = path.to_string_lossy().to_string();
        let icon_hint = if ext == "url" { None } else { Some(target.clone()) };
        out.push((name, target, source.to_string(), icon_hint));
    }
}

#[cfg(windows)]
fn read_reg_string_value(
    hkey: windows::Win32::System::Registry::HKEY,
    val_name: Option<&str>,
) -> Option<String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegQueryValueExW, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE};

    let wide_name: Option<Vec<u16>> = val_name.map(|s| format!("{s}\0").encode_utf16().collect());
    let pcw_name = wide_name
        .as_ref()
        .map(|v| PCWSTR(v.as_ptr()))
        .unwrap_or_else(PCWSTR::null);

    let mut val_type = REG_VALUE_TYPE(0);
    let mut byte_len: u32 = 0;
    let res = unsafe {
        RegQueryValueExW(
            hkey,
            pcw_name,
            None,
            Some(&mut val_type),
            None,
            Some(&mut byte_len),
        )
    };
    if res != ERROR_SUCCESS || byte_len == 0 || byte_len > 4096 {
        return None;
    }
    if val_type != REG_SZ && val_type != REG_EXPAND_SZ {
        return None;
    }
    let mut buf = vec![0u16; (byte_len as usize + 1) / 2];
    let res2 = unsafe {
        RegQueryValueExW(
            hkey,
            pcw_name,
            None,
            Some(&mut val_type),
            Some(buf.as_mut_ptr() as *mut u8),
            Some(&mut byte_len),
        )
    };
    if res2 != ERROR_SUCCESS {
        return None;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let raw = String::from_utf16_lossy(&buf[..end]).trim().to_string();
    if raw.is_empty() {
        None
    } else {
        Some(raw)
    }
}

#[cfg(windows)]
fn collect_registry_apps(out: &mut Vec<(String, String, String, Option<String>)>) {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, REG_DWORD,
    };

    // 1. App Paths
    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let sub: Vec<u16> = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\0"
            .encode_utf16()
            .collect();
        let mut hkey = HKEY::default();
        if unsafe { RegOpenKeyExW(root, PCWSTR(sub.as_ptr()), Some(0), KEY_READ, &mut hkey) }
            != ERROR_SUCCESS
        {
            continue;
        }
        let mut idx = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            if unsafe {
                RegEnumKeyExW(
                    hkey,
                    idx,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            } != ERROR_SUCCESS
            {
                break;
            }
            idx += 1;
            let key_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let mut subkey = HKEY::default();
            if unsafe {
                RegOpenKeyExW(
                    hkey,
                    PCWSTR(name_buf.as_ptr()),
                    Some(0),
                    KEY_READ,
                    &mut subkey,
                )
            } == ERROR_SUCCESS
            {
                if let Some(exe_raw) = read_reg_string_value(subkey, None) {
                    let exe_clean = exe_raw.trim_matches('"').trim().to_string();
                    if exe_clean.to_ascii_lowercase().ends_with(".exe")
                        && std::path::Path::new(&exe_clean).exists()
                    {
                        let disp = key_name
                            .strip_suffix(".exe")
                            .or_else(|| key_name.strip_suffix(".EXE"))
                            .unwrap_or(&key_name)
                            .trim()
                            .to_string();
                        if !is_noise_shortcut_name(&disp) {
                            out.push((disp, exe_clean.clone(), "registry".into(), Some(exe_clean)));
                        }
                    }
                }
                let _ = unsafe { RegCloseKey(subkey) };
            }
        }
        let _ = unsafe { RegCloseKey(hkey) };
    }

    // 2. Uninstall entries with DisplayIcon pointing to an .exe
    let uninstall_roots = [
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\0",
        ),
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\0",
        ),
        (
            HKEY_CURRENT_USER,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\0",
        ),
    ];
    for (root, sub_str) in uninstall_roots {
        let sub: Vec<u16> = sub_str.encode_utf16().collect();
        let mut hkey = HKEY::default();
        if unsafe { RegOpenKeyExW(root, PCWSTR(sub.as_ptr()), Some(0), KEY_READ, &mut hkey) }
            != ERROR_SUCCESS
        {
            continue;
        }
        let mut idx = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            if unsafe {
                RegEnumKeyExW(
                    hkey,
                    idx,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            } != ERROR_SUCCESS
            {
                break;
            }
            idx += 1;
            let mut subkey = HKEY::default();
            if unsafe {
                RegOpenKeyExW(
                    hkey,
                    PCWSTR(name_buf.as_ptr()),
                    Some(0),
                    KEY_READ,
                    &mut subkey,
                )
            } == ERROR_SUCCESS
            {
                let sys_comp_w: Vec<u16> = "SystemComponent\0".encode_utf16().collect();
                let mut sys_val: u32 = 0;
                let mut sys_len = std::mem::size_of::<u32>() as u32;
                let mut reg_t = REG_DWORD;
                let is_sys = unsafe {
                    RegQueryValueExW(
                        subkey,
                        PCWSTR(sys_comp_w.as_ptr()),
                        None,
                        Some(&mut reg_t),
                        Some(&mut sys_val as *mut u32 as *mut u8),
                        Some(&mut sys_len),
                    ) == ERROR_SUCCESS
                        && sys_val == 1
                };
                if !is_sys {
                    if let Some(disp_name) = read_reg_string_value(subkey, Some("DisplayName")) {
                        let lower_disp = disp_name.to_lowercase();
                        let skip_pkg = is_noise_shortcut_name(&disp_name)
                            || lower_disp.contains("redistributable")
                            || lower_disp.contains("update for ")
                            || lower_disp.contains("hotfix")
                            || lower_disp.contains("webview2")
                            || lower_disp.contains("sdk");
                        if !skip_pkg {
                            if let Some(icon_raw) = read_reg_string_value(subkey, Some("DisplayIcon"))
                            {
                                let icon_path = icon_raw
                                    .split(',')
                                    .next()
                                    .unwrap_or(&icon_raw)
                                    .trim()
                                    .trim_matches('"')
                                    .to_string();
                                let low_icon = icon_path.to_ascii_lowercase();
                                if low_icon.ends_with(".exe")
                                    && !low_icon.contains("unins")
                                    && !low_icon.contains("setup")
                                    && std::path::Path::new(&icon_path).exists()
                                {
                                    out.push((
                                        disp_name,
                                        icon_path.clone(),
                                        "registry".into(),
                                        Some(icon_path),
                                    ));
                                }
                            }
                        }
                    }
                }
                let _ = unsafe { RegCloseKey(subkey) };
            }
        }
        let _ = unsafe { RegCloseKey(hkey) };
    }
}

#[cfg(windows)]
fn collect_uwp_start_apps(out: &mut Vec<(String, String, String, Option<String>)>) {
    use std::os::windows::process::CommandExt;
    let script = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress";
    let Ok(output) = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000)
        .output()
    else {
        return;
    };
    if !output.status.success() {
        return;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let Ok(parsed) = serde_json::from_str::<Value>(text.trim()) else {
        return;
    };
    let items: Vec<Value> = match parsed {
        Value::Array(arr) => arr,
        obj @ Value::Object(_) => vec![obj],
        _ => Vec::new(),
    };
    for item in items {
        let Some(name) = item.get("Name").and_then(|v| v.as_str()).map(|s| s.trim()) else {
            continue;
        };
        let Some(app_id) = item.get("AppID").and_then(|v| v.as_str()).map(|s| s.trim()) else {
            continue;
        };
        if name.is_empty() || app_id.is_empty() || is_noise_shortcut_name(name) {
            continue;
        }
        if app_id.contains('!') {
            out.push((
                name.to_string(),
                format!("shell:AppsFolder\\{app_id}"),
                "uwp".into(),
                None,
            ));
        } else if app_id.to_ascii_lowercase().ends_with(".exe")
            && std::path::Path::new(app_id).exists()
        {
            out.push((
                name.to_string(),
                app_id.to_string(),
                "start_menu".into(),
                Some(app_id.to_string()),
            ));
        }
    }
}

pub fn list_installed_apps(force_refresh: bool) -> Vec<InstalledAppInfo> {
    if !force_refresh {
        if let Ok(guard) = INSTALLED_APPS_CACHE.lock() {
            if let Some((ts, ref cached)) = *guard {
                if ts.elapsed() < std::time::Duration::from_secs(120) {
                    return cached.clone();
                }
            }
        }
    }

    #[cfg(windows)]
    let apps = {
        let mut raw: Vec<(String, String, String, Option<String>)> = Vec::new();

        // 1. Desktop shortcuts
        for env_key in ["USERPROFILE", "PUBLIC"] {
            if let Ok(base) = std::env::var(env_key) {
                let p = std::path::PathBuf::from(base).join("Desktop");
                walk_shortcut_dir(&p, 2, "desktop", &mut raw);
            }
        }

        // 2. Start Menu Programs
        if let Ok(pd) = std::env::var("ProgramData") {
            let p = std::path::PathBuf::from(pd)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs");
            walk_shortcut_dir(&p, 4, "start_menu", &mut raw);
        }
        if let Ok(ad) = std::env::var("APPDATA") {
            let p = std::path::PathBuf::from(ad)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs");
            walk_shortcut_dir(&p, 4, "start_menu", &mut raw);
        }

        // 3. Registry App Paths & Uninstall
        collect_registry_apps(&mut raw);

        // 4. UWP / Start Apps via Get-StartApps
        collect_uwp_start_apps(&mut raw);

        // 5. Essential built-in tools
        let sys_dir = std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into());
        let builtins = [
            ("Блокнот", format!("{sys_dir}\\System32\\notepad.exe")),
            ("Проводник", format!("{sys_dir}\\explorer.exe")),
            ("Диспетчер задач", format!("{sys_dir}\\System32\\taskmgr.exe")),
            ("Командная строка", format!("{sys_dir}\\System32\\cmd.exe")),
        ];
        for (name, exe) in builtins {
            if std::path::Path::new(&exe).exists() {
                raw.push((name.into(), exe.clone(), "system".into(), Some(exe)));
            }
        }

        let mut seen_names: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut seen_targets: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut deduped: Vec<(String, String, String, Option<String>)> = Vec::new();
        for item in raw {
            let name_key = item.0.trim().to_lowercase();
            let target_key = item.1.trim().to_lowercase();
            if name_key.is_empty()
                || target_key.is_empty()
                || seen_names.contains(&name_key)
                || seen_targets.contains(&target_key)
            {
                continue;
            }
            seen_names.insert(name_key);
            seen_targets.insert(target_key);
            deduped.push(item);
        }

        deduped.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
        deduped.truncate(320);

        let result: Vec<InstalledAppInfo> = deduped
            .into_iter()
            .enumerate()
            .map(|(idx, (name, target, source, icon_hint))| {
                let icon_url = icon_hint.as_deref().and_then(extract_icon_data_url);
                InstalledAppInfo {
                    id: format!("app-{idx}"),
                    name,
                    target,
                    kind: "app".into(),
                    source,
                    icon_url,
                }
            })
            .collect();

        if let Ok(mut guard) = INSTALLED_APPS_CACHE.lock() {
            *guard = Some((std::time::Instant::now(), result.clone()));
        }
        result
    };

    #[cfg(not(windows))]
    let apps = Vec::new();

    apps
}

pub fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", byte));
            }
        }
    }
    out
}

pub fn normalize_shortcut_str(keys: &str) -> String {
    keys.split('+')
        .map(|part| {
            let p = part.trim();
            if p.eq_ignore_ascii_case("ctrl") || p.eq_ignore_ascii_case("control") {
                "CommandOrControl".to_string()
            } else {
                p.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("+")
}

fn map_met_symbol_to_label(symbol: &str) -> &'static str {
    let s = symbol.to_lowercase();
    if s.contains("thunder") {
        "Гроза"
    } else if s.contains("snow") {
        "Снег"
    } else if s.contains("sleet") {
        "Мокрый снег"
    } else if s.contains("rain") || s.contains("drizzle") {
        "Дождь"
    } else if s.contains("fog") {
        "Туман"
    } else if s.contains("partlycloudy") {
        "Переменная облачность"
    } else if s.contains("cloudy") {
        "Облачно"
    } else if s.contains("fair") {
        "Малооблачно"
    } else {
        "Ясно"
    }
}

fn compute_sunrise_sunset(lat: f64) -> (String, String) {
    use chrono::Datelike;
    let now = chrono::Local::now();
    let day_of_year = now.ordinal() as f64;
    let decl = 23.44 * ((360.0 / 365.0) * (day_of_year - 81.0)).to_radians().sin();
    let lat_rad = lat.to_radians();
    let decl_rad = decl.to_radians();
    let cos_h = (-lat_rad.tan() * decl_rad.tan()).clamp(-0.98, 0.98);
    let half_day_hours = cos_h.acos().to_degrees() / 15.0;
    let fmt = |h: f64| {
        let hrs = h.floor() as i32;
        let mins = (((h - hrs as f64) * 60.0).round() as i32) % 60;
        format!("{:02}:{:02}", hrs.clamp(0, 23), mins.clamp(0, 59))
    };
    (fmt(12.0 - half_day_hours), fmt(12.0 + half_day_hours))
}

pub async fn search_weather_cities(q: &str) -> Result<Vec<WeatherCityRecord>, String> {
    let trimmed = q.trim();
    if trimmed.is_empty() {
        return Ok(vec![]);
    }
    let url = format!(
        "https://geocoding-api.open-meteo.com/v1/search?name={}&count=6&language=ru&format=json",
        url_encode(trimmed)
    );
    let client = reqwest::Client::new();
    let data: Value = client
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let results = data
        .get("results")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|r| {
            let id_num = r.get("id")?.as_i64()?;
            let name = r.get("name")?.as_str()?.to_string();
            let country = r
                .get("country_code")
                .or_else(|| r.get("country"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let lat = r.get("latitude")?.as_f64()?;
            let lon = r.get("longitude")?.as_f64()?;
            Some(WeatherCityRecord {
                id: format!("city-{id_num}"),
                name,
                country,
                lat,
                lon,
            })
        })
        .collect();
    Ok(results)
}

pub async fn fetch_weather_forecast(city: WeatherCityRecord) -> Result<Value, String> {
    let cache_key = format!("{:.3},{:.3}", city.lat, city.lon);
    let now_ms = chrono::Utc::now().timestamp_millis();
    if let Ok(guard) = WEATHER_CACHE.lock() {
        if let Some((ts, cached)) = guard.get(&cache_key) {
            if now_ms - *ts < 15 * 60_000 {
                return Ok(cached.clone());
            }
        }
    }

    let url = format!(
        "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat={:.4}&lon={:.4}",
        city.lat, city.lon
    );
    let client = reqwest::Client::new();
    let resp = client
        .get(url)
        .header("User-Agent", "IslandDesktop/1.2.14 github.com/exuupery/island")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("MET Norway HTTP {}", resp.status().as_u16()));
    }
    let raw: Value = resp.json().await.map_err(|e| e.to_string())?;
    let series = raw
        .get("properties")
        .and_then(|p| p.get("timeseries"))
        .and_then(|s| s.as_array())
        .ok_or("Empty forecast series")?;
    if series.is_empty() {
        return Err("Empty forecast series".into());
    }

    let cur = &series[0];
    let inst = &cur["data"]["instant"]["details"];
    let next1h = cur["data"]
        .get("next_1_hours")
        .or_else(|| cur["data"].get("next_6_hours"))
        .cloned()
        .unwrap_or(Value::Null);
    let symbol = next1h["summary"]["symbol_code"]
        .as_str()
        .unwrap_or("cloudy")
        .to_string();

    let air_temp = inst["air_temperature"].as_f64().unwrap_or(0.0);
    let temp = air_temp.round() as i64;
    let wind_ms = inst["wind_speed"].as_f64().unwrap_or(0.0).round() as i64;
    let wind_deg = inst["wind_from_direction"].as_f64().unwrap_or(0.0).round() as i64;
    let humidity_pct = inst["relative_humidity"].as_f64().unwrap_or(50.0).round() as i64;
    let pressure_hpa = inst["air_pressure_at_sea_level"].as_f64().unwrap_or(1013.0).round() as i64;
    let pressure_mm_hg = ((pressure_hpa as f64) * 0.750062).round() as i64;

    let e_vp = ((humidity_pct as f64) / 100.0)
        * 6.105
        * ((17.27 * air_temp) / (237.7 + air_temp)).exp();
    let feels_like_c = (air_temp + 0.33 * e_vp - 0.7 * (wind_ms as f64) - 4.0).round() as i64;
    let dew_point_c = (air_temp - (100.0 - humidity_pct as f64) / 5.0).round() as i64;

    let mut hourly = Vec::new();
    for (idx, pt) in series.iter().take(24).enumerate() {
        let time_iso = pt["time"].as_str().unwrap_or("").to_string();
        let hour_label = if idx == 0 {
            "Сейчас".to_string()
        } else if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(&time_iso) {
            let local_dt = dt.with_timezone(&chrono::Local);
            format!("{:02}:00", chrono::Timelike::hour(&local_dt))
        } else {
            "00:00".to_string()
        };
        let p_next = pt["data"]
            .get("next_1_hours")
            .or_else(|| pt["data"].get("next_6_hours"))
            .cloned()
            .unwrap_or(Value::Null);
        let p_sym = p_next["summary"]["symbol_code"]
            .as_str()
            .unwrap_or("cloudy")
            .to_string();
        let p_precip = ((p_next["details"]["precipitation_amount"]
            .as_f64()
            .unwrap_or(0.0)
            * 10.0)
            .round())
            / 10.0;
        let t_c = pt["data"]["instant"]["details"]["air_temperature"]
            .as_f64()
            .unwrap_or(air_temp)
            .round() as i64;
        hourly.push(json!({
            "timeIso": time_iso,
            "hourLabel": hour_label,
            "tempC": t_c,
            "symbol": p_sym,
            "precipMm": p_precip
        }));
    }

    let mut day_order: Vec<String> = Vec::new();
    let mut day_temps: HashMap<String, Vec<f64>> = HashMap::new();
    let mut day_syms: HashMap<String, Vec<String>> = HashMap::new();
    let mut day_precip: HashMap<String, f64> = HashMap::new();

    for pt in series {
        let time_iso = pt["time"].as_str().unwrap_or("");
        if time_iso.len() < 10 {
            continue;
        }
        let day_key = time_iso[..10].to_string();
        if !day_temps.contains_key(&day_key) {
            day_order.push(day_key.clone());
        }
        let t_val = pt["data"]["instant"]["details"]["air_temperature"]
            .as_f64()
            .unwrap_or(air_temp);
        day_temps.entry(day_key.clone()).or_default().push(t_val);
        if let Some(s) = pt["data"]
            .get("next_1_hours")
            .or_else(|| pt["data"].get("next_6_hours"))
            .and_then(|n| n["summary"]["symbol_code"].as_str())
        {
            day_syms.entry(day_key.clone()).or_default().push(s.to_string());
        }
        let precip = pt["data"]["next_1_hours"]["details"]["precipitation_amount"]
            .as_f64()
            .unwrap_or(0.0);
        *day_precip.entry(day_key).or_insert(0.0) += precip;
    }

    let mut daily = Vec::new();
    for day_key in day_order.into_iter().take(7) {
        let temps = day_temps.get(&day_key).cloned().unwrap_or_else(|| vec![air_temp]);
        let min_c = temps.iter().cloned().fold(f64::INFINITY, f64::min).round() as i64;
        let max_c = temps.iter().cloned().fold(f64::NEG_INFINITY, f64::max).round() as i64;
        let syms = day_syms.get(&day_key).cloned().unwrap_or_default();
        let mid_sym = syms
            .get(syms.len() / 2)
            .cloned()
            .unwrap_or_else(|| "cloudy".to_string());
        let precip_mm = ((*day_precip.get(&day_key).unwrap_or(&0.0) * 10.0).round()) / 10.0;

        let day_label = if let Ok(d) = chrono::NaiveDate::parse_from_str(&day_key, "%Y-%m-%d") {
            let wd = match chrono::Datelike::weekday(&d) {
                chrono::Weekday::Mon => "пн",
                chrono::Weekday::Tue => "вт",
                chrono::Weekday::Wed => "ср",
                chrono::Weekday::Thu => "чт",
                chrono::Weekday::Fri => "пт",
                chrono::Weekday::Sat => "сб",
                chrono::Weekday::Sun => "вс",
            };
            format!("{wd}, {}", chrono::Datelike::day(&d))
        } else {
            day_key.clone()
        };

        daily.push(json!({
            "dateIso": day_key,
            "dayLabel": day_label,
            "minC": min_c,
            "maxC": max_c,
            "symbol": mid_sym,
            "precipMm": precip_mm
        }));
    }

    let precip_24h: f64 = hourly
        .iter()
        .filter_map(|h| h["precipMm"].as_f64())
        .sum();
    let precip_24h_rounded = (precip_24h * 10.0).round() / 10.0;
    let rain_in_next_hour = (hourly.first().and_then(|h| h["precipMm"].as_f64()).unwrap_or(0.0) > 0.1
        || hourly.get(1).and_then(|h| h["precipMm"].as_f64()).unwrap_or(0.0) > 0.1)
        && (symbol.contains("rain") || symbol.contains("snow") || symbol.contains("sleet"));

    let pressure_future = series
        .get(6)
        .and_then(|p| p["data"]["instant"]["details"]["air_pressure_at_sea_level"].as_f64())
        .map(|v| v.round() as i64)
        .unwrap_or(pressure_hpa);
    let pressure_trend = if pressure_future - pressure_hpa > 1 {
        "rising"
    } else if pressure_future - pressure_hpa < -1 {
        "falling"
    } else {
        "steady"
    };

    let (sunrise, sunset) = compute_sunrise_sunset(city.lat);
    let now_hr = chrono::Timelike::hour(&chrono::Local::now());
    let is_night = now_hr < 7 || now_hr >= 20;
    let today_min = daily.first().and_then(|d| d["minC"].as_i64()).unwrap_or(temp - 2);
    let today_max = daily.first().and_then(|d| d["maxC"].as_i64()).unwrap_or(temp + 2);
    let cond_label = map_met_symbol_to_label(&symbol);
    let rain_summary = if rain_in_next_hour {
        format!("{cond_label} в ближайший час · ночью до {today_min}°")
    } else {
        format!("Осадков в ближайший час не ожидается · ночью до {today_min}°")
    };

    let forecast = json!({
        "city": city,
        "currentTempC": temp,
        "feelsLikeC": feels_like_c,
        "conditionCode": symbol,
        "conditionLabel": cond_label,
        "isNight": is_night,
        "todayMinC": today_min,
        "todayMaxC": today_max,
        "windMs": wind_ms,
        "windDeg": wind_deg,
        "humidityPct": humidity_pct,
        "dewPointC": dew_point_c,
        "pressureHpa": pressure_hpa,
        "pressureMmHg": pressure_mm_hg,
        "pressureTrend": pressure_trend,
        "sunrise": sunrise,
        "sunset": sunset,
        "precip24hMm": precip_24h_rounded,
        "uvIndex": if is_night { 0 } else if symbol.contains("clear") { 3 } else { 1 },
        "uvMaxTomorrow": 2,
        "rainSummary": rain_summary,
        "rainInNextHour": rain_in_next_hour,
        "hourly": hourly,
        "daily": daily,
        "fetchedAt": now_ms
    });

    if let Ok(mut guard) = WEATHER_CACHE.lock() {
        guard.insert(cache_key, (now_ms, forecast.clone()));
    }
    Ok(forecast)
}

pub async fn fetch_lyrics(artist: &str, title: &str) -> Value {
    if artist.trim().is_empty() || title.trim().is_empty() {
        return json!({ "syncedLyrics": null, "plainLyrics": null });
    }
    let url = format!(
        "https://lrclib.net/api/get?artist_name={}&track_name={}",
        url_encode(artist.trim()),
        url_encode(title.trim())
    );
    let client = reqwest::Client::new();
    let Ok(resp) = client
        .get(url)
        .header("User-Agent", "IslandDesktop/1.2.14")
        .send()
        .await
    else {
        return json!({ "syncedLyrics": null, "plainLyrics": null });
    };
    if !resp.status().is_success() {
        return json!({ "syncedLyrics": null, "plainLyrics": null });
    }
    let Ok(data) = resp.json::<Value>().await else {
        return json!({ "syncedLyrics": null, "plainLyrics": null });
    };
    json!({
        "syncedLyrics": data.get("syncedLyrics").cloned().unwrap_or(Value::Null),
        "plainLyrics": data.get("plainLyrics").cloned().unwrap_or(Value::Null)
    })
}

pub async fn check_github_updates(repo: &str) -> Value {
    let trimmed = repo.trim();
    if trimmed.is_empty() || !trimmed.contains('/') {
        return json!({ "ok": false, "currentVersion": "1.2.14", "error": "Неверный формат owner/repo" });
    }
    let url = format!("https://api.github.com/repos/{trimmed}/releases/latest");
    let client = reqwest::Client::new();
    let resp = match client
        .get(url)
        .header("User-Agent", "IslandDesktop/1.2.14")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return json!({ "ok": false, "currentVersion": "1.2.14", "error": e.to_string() });
        }
    };
    if !resp.status().is_success() {
        return json!({
            "ok": false,
            "currentVersion": "1.2.14",
            "error": format!("GitHub HTTP {}", resp.status().as_u16())
        });
    }
    match resp.json::<Value>().await {
        Ok(data) => json!({
            "ok": true,
            "currentVersion": "1.2.14",
            "latestTag": data.get("tag_name").cloned().unwrap_or(Value::Null),
            "name": data.get("name").cloned().unwrap_or(Value::Null),
            "body": data.get("body").cloned().unwrap_or(Value::Null),
            "htmlUrl": data.get("html_url").cloned().unwrap_or(Value::Null),
            "publishedAt": data.get("published_at").cloned().unwrap_or(Value::Null)
        }),
        Err(e) => json!({ "ok": false, "currentVersion": "1.2.14", "error": e.to_string() }),
    }
}

pub async fn test_ai_connection(provider: &str, base_url: &str) -> Value {
    let key = load_keyring_secret("ai").unwrap_or_default();
    if key.is_empty() && provider != "ollama" {
        return json!({ "ok": false, "error": "Ключ API не сохранён" });
    }
    let client = reqwest::Client::new();
    if provider == "gemini" {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models?key={}",
            url_encode(&key)
        );
        match client.get(url).send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(data) = resp.json::<Value>().await {
                    let models: Vec<String> = data["models"]
                        .as_array()
                        .cloned()
                        .unwrap_or_default()
                        .into_iter()
                        .filter_map(|m| m["name"].as_str().map(|s| s.replace("models/", "")))
                        .take(25)
                        .collect();
                    return json!({ "ok": true, "models": models });
                }
                return json!({ "ok": false, "error": "Invalid Gemini JSON" });
            }
            Ok(resp) => {
                return json!({ "ok": false, "error": format!("HTTP {}", resp.status().as_u16()) });
            }
            Err(e) => return json!({ "ok": false, "error": e.to_string() }),
        }
    }

    let endpoint = format!("{}/models", base_url.trim_end_matches('/'));
    let mut req = client.get(endpoint);
    if !key.is_empty() {
        req = req.bearer_auth(&key);
    }
    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(data) = resp.json::<Value>().await {
                let models: Vec<String> = data["data"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
                    .filter_map(|m| m["id"].as_str().map(|s| s.to_string()))
                    .take(30)
                    .collect();
                return json!({ "ok": true, "models": models });
            }
            json!({ "ok": false, "error": "Invalid JSON response" })
        }
        Ok(resp) => json!({ "ok": false, "error": format!("HTTP {}", resp.status().as_u16()) }),
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

pub async fn stream_ai_chat(
    app: &AppHandle,
    request_id: &str,
    provider: &str,
    base_url: &str,
    model: &str,
    messages: Vec<Value>,
) {
    let key = load_keyring_secret("ai").unwrap_or_default();
    if key.is_empty() && provider != "ollama" {
        let _ = app.emit(
            "island://ai-error",
            json!({ "requestId": request_id, "error": "Не задан API-ключ в Настройках → ИИ" }),
        );
        return;
    }

    let client = reqwest::Client::new();

    if provider == "gemini" {
        let gemini_model = if model.contains("gemini") {
            model
        } else {
            "gemini-2.5-flash"
        };
        let contents: Vec<Value> = messages
            .iter()
            .map(|m| {
                let mut parts = Vec::new();
                if let Some(txt) = m.get("text").and_then(|v| v.as_str()) {
                    if !txt.is_empty() {
                        parts.push(json!({ "text": txt }));
                    }
                }
                if let Some(atts) = m.get("attachments").and_then(|v| v.as_array()) {
                    for att in atts {
                        if let Some(ext) = att.get("extractedText").and_then(|v| v.as_str()) {
                            let name = att.get("name").and_then(|v| v.as_str()).unwrap_or("file");
                            parts.push(json!({ "text": format!("[Файл {name}]:\n{ext}") }));
                        }
                        if let Some(durl) = att.get("dataUrl").and_then(|v| v.as_str()) {
                            if let Some((meta, b64)) = durl.split_once(',') {
                                let mime = meta
                                    .strip_prefix("data:")
                                    .and_then(|s| s.split(';').next())
                                    .unwrap_or("image/png");
                                parts.push(json!({
                                    "inline_data": { "mime_type": mime, "data": b64 }
                                }));
                            }
                        }
                    }
                }
                let role = if m.get("role").and_then(|v| v.as_str()) == Some("assistant") {
                    "model"
                } else {
                    "user"
                };
                json!({ "role": role, "parts": parts })
            })
            .collect();

        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}:streamGenerateContent?alt=sse&key={}",
            url_encode(gemini_model),
            url_encode(&key)
        );
        let Ok(mut resp) = client.post(url).json(&json!({ "contents": contents })).send().await else {
            let _ = app.emit(
                "island://ai-error",
                json!({ "requestId": request_id, "error": "Gemini connection failed" }),
            );
            return;
        };
        if !resp.status().is_success() {
            let _ = app.emit(
                "island://ai-error",
                json!({ "requestId": request_id, "error": format!("Gemini HTTP {}", resp.status().as_u16()) }),
            );
            return;
        }
        let mut buf = String::new();
        while let Ok(Some(chunk)) = resp.chunk().await {
            buf.push_str(&String::from_utf8_lossy(&chunk));
            while let Some(pos) = buf.find('\n') {
                let line = buf[..pos].trim().to_string();
                buf = buf[pos + 1..].to_string();
                if let Some(raw) = line.strip_prefix("data:") {
                    let payload = raw.trim();
                    if payload.is_empty() || payload == "[DONE]" {
                        continue;
                    }
                    if let Ok(parsed) = serde_json::from_str::<Value>(payload) {
                        if let Some(delta) = parsed["candidates"][0]["content"]["parts"][0]["text"].as_str() {
                            if !delta.is_empty() {
                                let _ = app.emit(
                                    "island://ai-delta",
                                    json!({ "requestId": request_id, "delta": delta }),
                                );
                            }
                        }
                    }
                }
            }
        }
        let _ = app.emit("island://ai-done", json!({ "requestId": request_id }));
        return;
    }

    // OpenAI-compatible SSE stream
    let formatted_msgs: Vec<Value> = messages
        .iter()
        .map(|m| {
            let mut content_parts = Vec::new();
            if let Some(txt) = m.get("text").and_then(|v| v.as_str()) {
                if !txt.is_empty() {
                    content_parts.push(json!({ "type": "text", "text": txt }));
                }
            }
            if let Some(atts) = m.get("attachments").and_then(|v| v.as_array()) {
                for att in atts {
                    if let Some(ext) = att.get("extractedText").and_then(|v| v.as_str()) {
                        let name = att.get("name").and_then(|v| v.as_str()).unwrap_or("file");
                        content_parts.push(json!({ "type": "text", "text": format!("[Файл {name}]:\n{ext}") }));
                    }
                    if let Some(durl) = att.get("dataUrl").and_then(|v| v.as_str()) {
                        content_parts.push(json!({ "type": "image_url", "image_url": { "url": durl } }));
                    }
                }
            }
            let role = m.get("role").and_then(|v| v.as_str()).unwrap_or("user");
            if content_parts.len() == 1 && content_parts[0]["type"] == "text" {
                json!({ "role": role, "content": content_parts[0]["text"] })
            } else {
                json!({ "role": role, "content": content_parts })
            }
        })
        .collect();

    let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
    let mut req = client.post(url).json(&json!({
        "model": model,
        "messages": formatted_msgs,
        "stream": true
    }));
    if !key.is_empty() {
        req = req.bearer_auth(&key);
    }

    let Ok(mut resp) = req.send().await else {
        let _ = app.emit(
            "island://ai-error",
            json!({ "requestId": request_id, "error": "AI connection failed" }),
        );
        return;
    };
    if !resp.status().is_success() {
        let status = resp.status().as_u16();
        let err_body = resp.text().await.unwrap_or_default();
        let snippet: String = err_body.chars().take(120).collect();
        let _ = app.emit(
            "island://ai-error",
            json!({ "requestId": request_id, "error": format!("HTTP {status} {snippet}") }),
        );
        return;
    }

    let mut buf = String::new();
    while let Ok(Some(chunk)) = resp.chunk().await {
        buf.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(pos) = buf.find('\n') {
            let line = buf[..pos].trim().to_string();
            buf = buf[pos + 1..].to_string();
            if let Some(raw) = line.strip_prefix("data:") {
                let payload = raw.trim();
                if payload.is_empty() {
                    continue;
                }
                if payload == "[DONE]" {
                    let _ = app.emit("island://ai-done", json!({ "requestId": request_id }));
                    return;
                }
                if let Ok(parsed) = serde_json::from_str::<Value>(payload) {
                    if let Some(delta) = parsed["choices"][0]["delta"]["content"].as_str() {
                        if !delta.is_empty() {
                            let _ = app.emit(
                                "island://ai-delta",
                                json!({ "requestId": request_id, "delta": delta }),
                            );
                        }
                    }
                }
            }
        }
    }
    let _ = app.emit("island://ai-done", json!({ "requestId": request_id }));
}

pub async fn transcribe_audio_api(
    provider: &str,
    base_url: &str,
    model: &str,
    language: &str,
    use_ai_key: bool,
    audio_bytes: Vec<u8>,
    mime_type: &str,
) -> Result<String, String> {
    let key = if use_ai_key {
        load_keyring_secret("ai").or_else(|| load_keyring_secret("stt"))
    } else {
        load_keyring_secret("stt").or_else(|| load_keyring_secret("ai"))
    }
    .unwrap_or_default();

    if key.is_empty() {
        return Err("NO_STT_KEY".into());
    }

    let client = reqwest::Client::new();
    if provider == "gemini" {
        use base64::Engine;
        let gemini_model = if model.contains("gemini") {
            model
        } else {
            "gemini-2.5-flash"
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(&audio_bytes);
        let lang_hint = match language {
            "ru" => "Russian",
            "en" => "English",
            _ => "the spoken language",
        };
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
            url_encode(gemini_model),
            url_encode(&key)
        );
        let resp = client
            .post(url)
            .json(&json!({
                "contents": [{
                    "role": "user",
                    "parts": [
                        { "text": format!("Transcribe this audio verbatim in {lang_hint}. Return only the recognized text without explanations or markdown.") },
                        { "inline_data": { "mime_type": mime_type, "data": b64 } }
                    ]
                }]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("Gemini STT HTTP {}", resp.status().as_u16()));
        }
        let data: Value = resp.json().await.map_err(|e| e.to_string())?;
        let text = data["candidates"][0]["content"]["parts"][0]["text"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_string();
        return Ok(text);
    }

    let ext = if mime_type.contains("wav") {
        "wav"
    } else if mime_type.contains("mp4") || mime_type.contains("m4a") {
        "m4a"
    } else {
        "webm"
    };
    let part = reqwest::multipart::Part::bytes(audio_bytes)
        .file_name(format!("voice.{ext}"))
        .mime_str(mime_type)
        .map_err(|e| e.to_string())?;

    let mut form = reqwest::multipart::Form::new()
        .part("file", part)
        .text("model", model.to_string());
    if language != "auto" && !language.is_empty() {
        form = form.text("language", language.to_string());
    }

    let url = format!("{}/audio/transcriptions", base_url.trim_end_matches('/'));
    let resp = client
        .post(url)
        .bearer_auth(&key)
        .multipart(form)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        let st = resp.status().as_u16();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("Whisper HTTP {st}: {err_txt}"));
    }
    let data: Value = resp.json().await.map_err(|e| e.to_string())?;
    Ok(data["text"].as_str().unwrap_or("").trim().to_string())
}
