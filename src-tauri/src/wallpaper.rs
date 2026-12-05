use axum::{
    body::Body,
    extract::{Path as AxumPath, State as AxumState},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, RwLock,
};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::io::{AsyncReadExt, AsyncSeekExt};

use crate::clipboard_shelf::PhoneShareState;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperItem {
    pub id: String,
    pub name: String,
    pub file_name: String,
    pub path: String,
    pub kind: String,
    pub ext: String,
    pub size_bytes: u64,
    pub modified_at: i64,
    pub thumb_url: String,
    pub media_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperListResponse {
    pub folder: String,
    pub items: Vec<WallpaperItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperMonitorInfo {
    pub index: usize,
    pub id: String,
    pub name: String,
    pub width: i32,
    pub height: i32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyWallpaperResult {
    pub ok: bool,
    pub kind: String,
    pub path: String,
    pub accent_color: Option<String>,
}

pub struct WallpaperState {
    pub registry: RwLock<HashMap<String, PathBuf>>,
    pub thumbs_dir: PathBuf,
    pub live_active: AtomicBool,
    pub live_paused: AtomicBool,
    pub thumb_gen: AtomicU64,
}

impl WallpaperState {
    pub fn new(thumbs_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&thumbs_dir);
        Self {
            registry: RwLock::new(HashMap::new()),
            thumbs_dir,
            live_active: AtomicBool::new(false),
            live_paused: AtomicBool::new(false),
            thumb_gen: AtomicU64::new(0),
        }
    }

    pub fn is_live_active(&self) -> bool {
        self.live_active.load(Ordering::SeqCst)
    }

    pub fn register_path(&self, id: &str, path: &Path) {
        if let Ok(mut reg) = self.registry.write() {
            reg.insert(id.to_string(), path.to_path_buf());
        }
    }

    pub fn get_registered_path(&self, id: &str) -> Option<PathBuf> {
        if !is_valid_wallpaper_id(id) {
            return None;
        }
        self.registry
            .read()
            .ok()
            .and_then(|reg| reg.get(id).cloned())
    }
}

pub fn is_valid_wallpaper_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn classify_wallpaper_ext(ext: &str) -> Option<&'static str> {
    match ext.trim().to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "bmp" => Some("picture"),
        "mp4" | "webm" => Some("live"),
        _ => None,
    }
}

pub fn guess_wallpaper_mime(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

pub fn normalize_os_path_string(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    let stripped = raw.strip_prefix("\\\\?\\").unwrap_or(&raw);
    #[cfg(windows)]
    {
        stripped.replace('/', "\\")
    }
    #[cfg(not(windows))]
    {
        stripped.to_string()
    }
}

pub fn compute_wallpaper_id(path: &Path) -> String {
    let norm = normalize_os_path_string(path);
    #[cfg(windows)]
    let key = norm.to_ascii_lowercase();
    #[cfg(not(windows))]
    let key = norm;

    // 128-bit FNV-1a deterministic hash (32 lowercase hex chars)
    let mut hash: u128 = 0x6c62_272e_07bb_0142_62b8_2175_6295_c58d;
    const FNV_PRIME_128: u128 = 0x0000_0000_0100_0000_0000_0000_0000_013b;
    for byte in key.as_bytes() {
        hash ^= *byte as u128;
        hash = hash.wrapping_mul(FNV_PRIME_128);
    }
    format!("{hash:032x}")
}

fn dir_has_wallpapers(dir: &Path, recursive: bool, depth: usize) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
                if classify_wallpaper_ext(ext).is_some() {
                    return true;
                }
            }
        } else if recursive && depth > 0 && p.is_dir() && dir_has_wallpapers(&p, true, depth - 1) {
            return true;
        }
    }
    false
}

pub fn resolve_wallpaper_folder(
    override_folder: Option<&str>,
    saved_folder: Option<&str>,
) -> PathBuf {
    if let Some(ovr) = override_folder {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Some(saved) = saved_folder {
        let trimmed = saved.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_dir() {
                return p;
            }
        }
    }

    let user_profile = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let pictures = user_profile.join("Pictures");
    let wallpapers = pictures.join("Wallpapers");
    let win_web = PathBuf::from(r"C:\Windows\Web\Wallpaper");

    if wallpapers.is_dir() && dir_has_wallpapers(&wallpapers, false, 0) {
        return wallpapers;
    }
    if pictures.is_dir() && dir_has_wallpapers(&pictures, false, 0) {
        return pictures;
    }
    if win_web.is_dir() && dir_has_wallpapers(&win_web, true, 3) {
        return win_web;
    }
    if wallpapers.is_dir() {
        return wallpapers;
    }
    if pictures.is_dir() {
        return pictures;
    }
    if win_web.is_dir() {
        return win_web;
    }
    user_profile
}

fn collect_wallpaper_files(dir: &Path, recursive: bool, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
                if classify_wallpaper_ext(ext).is_some() {
                    out.push(p);
                }
            }
        } else if recursive && depth > 0 && p.is_dir() {
            collect_wallpaper_files(&p, true, depth - 1, out);
        }
    }
}

pub fn scan_wallpapers_in_folder(
    wp_state: &Arc<WallpaperState>,
    folder: &Path,
    http_port: u16,
) -> WallpaperListResponse {
    let norm_folder = normalize_os_path_string(folder);
    let is_win_web = norm_folder
        .to_ascii_lowercase()
        .starts_with(r"c:\windows\web\wallpaper");

    let mut files = Vec::new();
    if folder.is_dir() {
        collect_wallpaper_files(folder, is_win_web, if is_win_web { 3 } else { 0 }, &mut files);
    }

    let base_url = if http_port > 0 {
        format!("http://127.0.0.1:{http_port}")
    } else {
        String::new()
    };

    let mut items: Vec<WallpaperItem> = Vec::with_capacity(files.len());
    let mut bg_jobs: Vec<(String, PathBuf, &'static str)> = Vec::new();

    if let Ok(mut reg) = wp_state.registry.write() {
        for p in &files {
            let ext_raw = p.extension().and_then(|s| s.to_str()).unwrap_or("");
            let Some(kind) = classify_wallpaper_ext(ext_raw) else {
                continue;
            };
            let id = compute_wallpaper_id(p);
            reg.insert(id.clone(), p.clone());

            let file_name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("wallpaper")
                .to_string();
            let name = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&file_name)
                .to_string();
            let meta = std::fs::metadata(p).ok();
            let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let modified_at = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            let thumb_path = wp_state.thumbs_dir.join(format!("{id}.jpg"));
            if !thumb_path.exists() {
                bg_jobs.push((id.clone(), p.clone(), kind));
            }

            items.push(WallpaperItem {
                id: id.clone(),
                name,
                file_name,
                path: normalize_os_path_string(p),
                kind: kind.to_string(),
                ext: ext_raw.to_ascii_uppercase(),
                size_bytes,
                modified_at,
                thumb_url: format!("{base_url}/api/wallpaper/thumb/{id}"),
                media_url: format!("{base_url}/api/wallpaper/media/{id}"),
            });
        }
    }

    items.sort_by(|a, b| {
        b.modified_at
            .cmp(&a.modified_at)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    if !bg_jobs.is_empty() {
        let gen_id = wp_state.thumb_gen.fetch_add(1, Ordering::SeqCst) + 1;
        let wp_c = wp_state.clone();
        std::thread::spawn(move || {
            #[cfg(windows)]
            let com_hr = unsafe {
                windows::Win32::System::Com::CoInitializeEx(
                    None,
                    windows::Win32::System::Com::COINIT_APARTMENTTHREADED,
                )
            };

            for (id, src_path, kind) in bg_jobs {
                if wp_c.thumb_gen.load(Ordering::SeqCst) != gen_id {
                    break;
                }
                let _ = ensure_thumbnail_file_sync(&wp_c.thumbs_dir, &id, &src_path, kind);
            }

            #[cfg(windows)]
            if com_hr.is_ok() {
                unsafe {
                    windows::Win32::System::Com::CoUninitialize();
                }
            }
        });
    }

    WallpaperListResponse {
        folder: norm_folder,
        items,
    }
}

fn encode_rgb_to_jpeg(rgb: &image::RgbImage) -> Result<Vec<u8>, String> {
    use image::codecs::jpeg::JpegEncoder;
    use image::ImageEncoder;
    let mut bytes = Vec::with_capacity(24 * 1024);
    let enc = JpegEncoder::new_with_quality(&mut bytes, 82);
    enc.write_image(
        rgb.as_raw(),
        rgb.width(),
        rgb.height(),
        image::ExtendedColorType::Rgb8,
    )
    .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn write_atomic_file(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let tmp = target.with_extension(format!(
        "tmp.{}",
        uuid::Uuid::new_v4().to_string().chars().take(8).collect::<String>()
    ));
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if target.exists() {
        let _ = std::fs::remove_file(&tmp);
        return Ok(());
    }
    if std::fs::rename(&tmp, target).is_err() {
        let _ = std::fs::write(target, bytes);
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
}

#[cfg(windows)]
fn extract_video_thumb_shell(path: &Path) -> Result<image::RgbImage, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS,
    };
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK,
        SIIGBF_RESIZETOFIT, SIIGBF_THUMBNAILONLY,
    };

    let clean_path = normalize_os_path_string(path);
    let wide: Vec<u16> = format!("{clean_path}\0").encode_utf16().collect();

    unsafe {
        let factory: IShellItemImageFactory =
            SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)
                .map_err(|e| e.to_string())?;

        let hbm = factory
            .GetImage(
                SIZE { cx: 480, cy: 270 },
                SIIGBF_RESIZETOFIT | SIIGBF_THUMBNAILONLY,
            )
            .or_else(|_| {
                factory.GetImage(
                    SIZE { cx: 480, cy: 270 },
                    SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK,
                )
            })
            .map_err(|e| e.to_string())?;

        if hbm.0.is_null() {
            return Err("IShellItemImageFactory returned null HBITMAP".into());
        }

        let hdc_screen = GetDC(None);
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                ..Default::default()
            },
            ..Default::default()
        };

        let queried = GetDIBits(hdc_screen, hbm, 0, 0, None, &mut bmi, DIB_RGB_COLORS);
        let w = bmi.bmiHeader.biWidth.clamp(0, 1920);
        let h = bmi.bmiHeader.biHeight.abs().clamp(0, 1080);
        let mut out_img: Option<image::RgbImage> = None;

        if queried != 0 && w >= 4 && h >= 4 {
            bmi.bmiHeader.biWidth = w;
            bmi.bmiHeader.biHeight = -h;
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB.0;
            bmi.bmiHeader.biSizeImage = 0;

            let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
            let got = GetDIBits(
                hdc_screen,
                hbm,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            if got != 0 {
                for chunk in pixels.chunks_exact_mut(4) {
                    chunk.swap(0, 2);
                    chunk[3] = 255;
                }
                if let Some(rgba) = image::RgbaImage::from_raw(w as u32, h as u32, pixels) {
                    let resized = image::DynamicImage::ImageRgba8(rgba).resize_to_fill(
                        480,
                        270,
                        image::imageops::FilterType::Triangle,
                    );
                    out_img = Some(resized.to_rgb8());
                }
            }
        }

        ReleaseDC(None, hdc_screen);
        let _ = DeleteObject(hbm.into());

        out_img.ok_or_else(|| "Failed to convert video HBITMAP".to_string())
    }
}

#[cfg(not(windows))]
fn extract_video_thumb_shell(_path: &Path) -> Result<image::RgbImage, String> {
    Err("IShellItemImageFactory is only available on Windows".into())
}

fn fallback_video_placeholder_rgb() -> image::RgbImage {
    let mut img = image::RgbImage::new(480, 270);
    for (x, y, px) in img.enumerate_pixels_mut() {
        let fx = x as f32 / 480.0;
        let fy = y as f32 / 270.0;
        let r = (14.0 + fx * 26.0 + (1.0 - fy) * 14.0).clamp(0.0, 255.0) as u8;
        let g = (18.0 + fx * 30.0 + fy * 16.0).clamp(0.0, 255.0) as u8;
        let b = (32.0 + fx * 64.0 + (1.0 - fy) * 34.0).clamp(0.0, 255.0) as u8;
        *px = image::Rgb([r, g, b]);
    }
    img
}

/// Generates and caches a 480x270 JPEG thumbnail if not already cached.
/// Note: for `kind == "live"`, expects COM to be initialized on the caller thread (STA).
pub fn ensure_thumbnail_file_sync(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
    kind: &str,
) -> Result<PathBuf, String> {
    let thumb_path = thumbs_dir.join(format!("{id}.jpg"));
    if thumb_path.exists()
        && std::fs::metadata(&thumb_path)
            .map(|m| m.len() > 0)
            .unwrap_or(false)
    {
        return Ok(thumb_path);
    }

    let rgb = if kind == "picture" {
        let dyn_img = image::open(source_path).map_err(|e| e.to_string())?;
        dyn_img
            .resize_to_fill(480, 270, image::imageops::FilterType::Triangle)
            .to_rgb8()
    } else {
        extract_video_thumb_shell(source_path).unwrap_or_else(|_| fallback_video_placeholder_rgb())
    };

    let jpeg = encode_rgb_to_jpeg(&rgb)?;
    write_atomic_file(&thumb_path, &jpeg)?;
    Ok(thumb_path)
}

#[cfg(windows)]
fn run_on_sta_thread<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let com_hr = unsafe {
            windows::Win32::System::Com::CoInitializeEx(
                None,
                windows::Win32::System::Com::COINIT_APARTMENTTHREADED,
            )
        };
        let res = f();
        if com_hr.is_ok() {
            unsafe {
                windows::Win32::System::Com::CoUninitialize();
            }
        }
        let _ = tx.send(res);
    });
    rx.recv().map_err(|e| e.to_string())?
}

fn ensure_thumbnail_with_sta(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
    kind: &str,
) -> Result<PathBuf, String> {
    let thumb_path = thumbs_dir.join(format!("{id}.jpg"));
    if thumb_path.exists()
        && std::fs::metadata(&thumb_path)
            .map(|m| m.len() > 0)
            .unwrap_or(false)
    {
        return Ok(thumb_path);
    }
    if kind == "picture" {
        return ensure_thumbnail_file_sync(thumbs_dir, id, source_path, kind);
    }
    #[cfg(windows)]
    {
        let dir_c = thumbs_dir.to_path_buf();
        let id_c = id.to_string();
        let src_c = source_path.to_path_buf();
        run_on_sta_thread(move || ensure_thumbnail_file_sync(&dir_c, &id_c, &src_c, "live"))
    }
    #[cfg(not(windows))]
    {
        ensure_thumbnail_file_sync(thumbs_dir, id, source_path, kind)
    }
}

pub fn extract_dominant_accent_from_rgb(rgb: &image::RgbImage) -> String {
    #[derive(Clone, Copy, Default)]
    struct Bucket {
        weight: f64,
        r_sum: f64,
        g_sum: f64,
        b_sum: f64,
    }

    const NUM_BUCKETS: usize = 24;
    let mut buckets = [Bucket::default(); NUM_BUCKETS];
    let mut fallback_weight = 0.0f64;
    let mut fallback_r = 0.0f64;
    let mut fallback_g = 0.0f64;
    let mut fallback_b = 0.0f64;

    let width = rgb.width();
    let height = rgb.height();
    for y in (0..height).step_by(2) {
        for x in (0..width).step_by(2) {
            let p = rgb.get_pixel(x, y).0;
            let r = p[0] as f64 / 255.0;
            let g = p[1] as f64 / 255.0;
            let b = p[2] as f64 / 255.0;
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            let delta = max - min;
            let sat = if max > 0.0001 { delta / max } else { 0.0 };

            fallback_weight += 1.0;
            fallback_r += p[0] as f64;
            fallback_g += p[1] as f64;
            fallback_b += p[2] as f64;

            if max < 0.14 || (max > 0.96 && sat < 0.12) || sat < 0.10 {
                continue;
            }

            let mut hue = if delta < 0.0001 {
                0.0
            } else if (max - r).abs() < 0.0001 {
                60.0 * (((g - b) / delta).rem_euclid(6.0))
            } else if (max - g).abs() < 0.0001 {
                60.0 * (((b - r) / delta) + 2.0)
            } else {
                60.0 * (((r - g) / delta) + 4.0)
            };
            if hue < 0.0 {
                hue += 360.0;
            }
            let idx = ((hue / 15.0).floor() as usize).min(NUM_BUCKETS - 1);
            let w = 0.25 + sat * sat * 2.8 * (0.5 + max * 0.5);
            buckets[idx].weight += w;
            buckets[idx].r_sum += (p[0] as f64) * w;
            buckets[idx].g_sum += (p[1] as f64) * w;
            buckets[idx].b_sum += (p[2] as f64) * w;
        }
    }

    let best = buckets
        .iter()
        .max_by(|a, b| a.weight.total_cmp(&b.weight))
        .copied()
        .unwrap_or_default();

    let (mut rf, mut gf, mut bf) = if best.weight > 0.1 {
        (
            best.r_sum / best.weight,
            best.g_sum / best.weight,
            best.b_sum / best.weight,
        )
    } else if fallback_weight > 0.0 {
        (
            fallback_r / fallback_weight,
            fallback_g / fallback_weight,
            fallback_b / fallback_weight,
        )
    } else {
        (110.0, 135.0, 255.0)
    };

    // Lift overly dark accents so they remain crisp on dark Island surfaces
    let max_c = rf.max(gf).max(bf);
    if max_c < 130.0 && max_c > 1.0 {
        let boost = 148.0 / max_c;
        rf = (rf * boost).min(255.0);
        gf = (gf * boost).min(255.0);
        bf = (bf * boost).min(255.0);
    }

    format!(
        "#{:02X}{:02X}{:02X}",
        rf.round().clamp(0.0, 255.0) as u8,
        gf.round().clamp(0.0, 255.0) as u8,
        bf.round().clamp(0.0, 255.0) as u8
    )
}

pub fn compute_accent_for_wallpaper(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
    kind: &str,
) -> Result<String, String> {
    let thumb_path = ensure_thumbnail_with_sta(thumbs_dir, id, source_path, kind)?;
    let img = image::open(&thumb_path).map_err(|e| e.to_string())?.to_rgb8();
    Ok(extract_dominant_accent_from_rgb(&img))
}

#[cfg(windows)]
pub fn pick_wallpaper_folder_dialog() -> Result<Option<String>, String> {
    run_on_sta_thread(|| {
        use windows::core::{HRESULT, PCWSTR};
        use windows::Win32::System::Com::{
            CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER,
        };
        use windows::Win32::UI::Shell::{
            FileOpenDialog, IFileOpenDialog, IShellItem, FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST,
            FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
        };

        unsafe {
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| e.to_string())?;
            let opts = dialog.GetOptions().map_err(|e| e.to_string())?;
            dialog
                .SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST)
                .map_err(|e| e.to_string())?;

            let title_w: Vec<u16> = "Выберите папку с обоями\0".encode_utf16().collect();
            let _ = dialog.SetTitle(PCWSTR(title_w.as_ptr()));

            match dialog.Show(None) {
                Ok(()) => {}
                Err(err) => {
                    // HRESULT_FROM_WIN32(ERROR_CANCELLED) == 0x800704C7
                    if err.code() == HRESULT(0x800704C7u32 as i32) {
                        return Ok(None);
                    }
                    return Err(err.to_string());
                }
            }

            let item: IShellItem = dialog.GetResult().map_err(|e| e.to_string())?;
            let pwstr = item
                .GetDisplayName(SIGDN_FILESYSPATH)
                .map_err(|e| e.to_string())?;
            let chosen = pwstr.to_string().map_err(|e| e.to_string())?;
            CoTaskMemFree(Some(pwstr.0 as *const _));
            if chosen.trim().is_empty() {
                Ok(None)
            } else {
                Ok(Some(chosen))
            }
        }
    })
}

#[cfg(not(windows))]
pub fn pick_wallpaper_folder_dialog() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(windows)]
pub fn enumerate_wallpaper_monitors() -> Result<Vec<WallpaperMonitorInfo>, String> {
    run_on_sta_thread(|| {
        use windows::core::PCWSTR;
        use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};
        use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper};

        unsafe {
            let dw: IDesktopWallpaper =
                CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)
                    .map_err(|e| e.to_string())?;
            let count = dw.GetMonitorDevicePathCount().map_err(|e| e.to_string())?;
            let mut out = Vec::with_capacity(count as usize);

            for idx in 0..count {
                let Ok(pw) = dw.GetMonitorDevicePathAt(idx) else {
                    continue;
                };
                let id_str = pw.to_string().unwrap_or_default();
                let rect = dw.GetMonitorRECT(PCWSTR(pw.0)).ok();
                CoTaskMemFree(Some(pw.0 as *const _));

                let (w, h, is_primary) = match rect {
                    Some(r) => (
                        (r.right - r.left).max(1),
                        (r.bottom - r.top).max(1),
                        r.left == 0 && r.top == 0,
                    ),
                    None => (1920, 1080, idx == 0),
                };

                out.push(WallpaperMonitorInfo {
                    index: idx as usize,
                    id: id_str,
                    name: format!("Монитор {}", idx + 1),
                    width: w,
                    height: h,
                    is_primary,
                });
            }
            Ok(out)
        }
    })
}

#[cfg(not(windows))]
pub fn enumerate_wallpaper_monitors() -> Result<Vec<WallpaperMonitorInfo>, String> {
    Ok(vec![WallpaperMonitorInfo {
        index: 0,
        id: "primary".to_string(),
        name: "Primary Display".to_string(),
        width: 1920,
        height: 1080,
        is_primary: true,
    }])
}

fn prepare_static_wallpaper_path(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
) -> Result<PathBuf, String> {
    let ext = source_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "webp" {
        let converted_path = thumbs_dir.join(format!("converted_{id}.png"));
        if !converted_path.exists() {
            let img = image::open(source_path).map_err(|e| e.to_string())?;
            let tmp = converted_path.with_extension(format!(
                "tmp_{}.png",
                uuid::Uuid::new_v4().to_string().chars().take(6).collect::<String>()
            ));
            img.save_with_format(&tmp, image::ImageFormat::Png)
                .map_err(|e| e.to_string())?;
            if !converted_path.exists() {
                if std::fs::rename(&tmp, &converted_path).is_err() {
                    let _ = std::fs::copy(&tmp, &converted_path);
                    let _ = std::fs::remove_file(&tmp);
                }
            } else {
                let _ = std::fs::remove_file(&tmp);
            }
        }
        return Ok(converted_path);
    }
    Ok(source_path.to_path_buf())
}

#[cfg(windows)]
pub fn apply_static_wallpaper_win32(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
    monitor_index: Option<usize>,
) -> Result<(), String> {
    let final_path = prepare_static_wallpaper_path(thumbs_dir, id, source_path)?;
    let wp_str = normalize_os_path_string(&final_path);

    run_on_sta_thread(move || {
        use windows::core::PCWSTR;
        use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};
        use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DWPOS_FILL};

        unsafe {
            let dw: IDesktopWallpaper =
                CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)
                    .map_err(|e| e.to_string())?;
            let wp_w: Vec<u16> = format!("{wp_str}\0").encode_utf16().collect();

            if let Some(idx) = monitor_index {
                let count = dw.GetMonitorDevicePathCount().map_err(|e| e.to_string())?;
                if (idx as u32) >= count {
                    return Err(format!("Монитор с индексом {idx} не найден"));
                }
                let mon_pw = dw
                    .GetMonitorDevicePathAt(idx as u32)
                    .map_err(|e| e.to_string())?;
                let res = dw.SetWallpaper(PCWSTR(mon_pw.0), PCWSTR(wp_w.as_ptr()));
                CoTaskMemFree(Some(mon_pw.0 as *const _));
                res.map_err(|e| e.to_string())?;
            } else {
                dw.SetWallpaper(PCWSTR::null(), PCWSTR(wp_w.as_ptr()))
                    .map_err(|e| e.to_string())?;
            }

            dw.SetPosition(DWPOS_FILL).map_err(|e| e.to_string())?;
            Ok(())
        }
    })
}

#[cfg(not(windows))]
pub fn apply_static_wallpaper_win32(
    thumbs_dir: &Path,
    id: &str,
    source_path: &Path,
    _monitor_index: Option<usize>,
) -> Result<(), String> {
    let _ = prepare_static_wallpaper_path(thumbs_dir, id, source_path)?;
    Ok(())
}

#[cfg(windows)]
fn get_target_desktop_rect(monitor_index: Option<usize>) -> (i32, i32, i32, i32) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXSCREEN, SM_CXVIRTUALSCREEN, SM_CYSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    if let Some(idx) = monitor_index {
        if let Ok(rect) = run_on_sta_thread(move || {
            use windows::core::PCWSTR;
            use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};
            use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper};

            unsafe {
                let dw: IDesktopWallpaper =
                    CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)
                        .map_err(|e| e.to_string())?;
                let count = dw.GetMonitorDevicePathCount().map_err(|e| e.to_string())?;
                if (idx as u32) < count {
                    let pw = dw
                        .GetMonitorDevicePathAt(idx as u32)
                        .map_err(|e| e.to_string())?;
                    let r = dw.GetMonitorRECT(PCWSTR(pw.0)).map_err(|e| e.to_string())?;
                    CoTaskMemFree(Some(pw.0 as *const _));
                    return Ok((r.left, r.top, r.right, r.bottom));
                }
                Err("monitor out of range".into())
            }
        }) {
            return rect;
        }
    }

    unsafe {
        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if vw > 0 && vh > 0 {
            (vx, vy, vx + vw, vy + vh)
        } else {
            let sw = GetSystemMetrics(SM_CXSCREEN).max(1920);
            let sh = GetSystemMetrics(SM_CYSCREEN).max(1080);
            (0, 0, sw, sh)
        }
    }
}

#[cfg(not(windows))]
fn get_target_desktop_rect(_monitor_index: Option<usize>) -> (i32, i32, i32, i32) {
    (0, 0, 1920, 1080)
}

#[cfg(windows)]
unsafe fn find_classic_workerw() -> Option<windows::Win32::Foundation::HWND> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, FindWindowExW};

    struct SearchCtx {
        defview_cls: Vec<u16>,
        workerw_cls: Vec<u16>,
        found_worker: HWND,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut SearchCtx);
        if let Ok(defview) = FindWindowExW(
            Some(hwnd),
            None,
            PCWSTR(ctx.defview_cls.as_ptr()),
            PCWSTR::null(),
        ) {
            if !defview.0.is_null() {
                if let Ok(worker) = FindWindowExW(
                    None,
                    Some(hwnd),
                    PCWSTR(ctx.workerw_cls.as_ptr()),
                    PCWSTR::null(),
                ) {
                    if !worker.0.is_null() {
                        ctx.found_worker = worker;
                        return BOOL(0);
                    }
                }
            }
        }
        BOOL(1)
    }

    let mut ctx = SearchCtx {
        defview_cls: "SHELLDLL_DefView\0".encode_utf16().collect(),
        workerw_cls: "WorkerW\0".encode_utf16().collect(),
        found_worker: HWND(std::ptr::null_mut()),
    };
    let _ = EnumWindows(Some(enum_cb), LPARAM(&mut ctx as *mut SearchCtx as isize));
    if ctx.found_worker.0.is_null() {
        None
    } else {
        Some(ctx.found_worker)
    }
}

/// Attaches the `wallpaper-live` HWND behind desktop icons on both Win10/11 23H2 and Win11 24H2+.
#[cfg(windows)]
pub fn attach_live_wallpaper_hwnd(live_hwnd_raw: isize, target_rect: (i32, i32, i32, i32)) {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, FindWindowW, GetWindowLongPtrW, GetWindowRect, SendMessageTimeoutW,
        SetLayeredWindowAttributes, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_EXSTYLE, LWA_ALPHA, SMTO_NORMAL, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOZORDER, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    unsafe {
        let live_hwnd = HWND(live_hwnd_raw as *mut _);
        let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
        let defview_cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
        let workerw_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();

        let Ok(progman) = FindWindowW(PCWSTR(progman_cls.as_ptr()), PCWSTR::null()) else {
            return;
        };
        if progman.0.is_null() {
            return;
        }

        let mut result: usize = 0;
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0xD),
            LPARAM(0x1),
            SMTO_NORMAL,
            1000,
            Some(&mut result),
        );

        let defview_in_progman = FindWindowExW(
            Some(progman),
            None,
            PCWSTR(defview_cls.as_ptr()),
            PCWSTR::null(),
        )
        .ok()
        .filter(|h| !h.0.is_null());

        let (t_left, t_top, t_right, t_bottom) = target_rect;
        let w = (t_right - t_left).max(1);
        let h = (t_bottom - t_top).max(1);

        if let Some(defview_hwnd) = defview_in_progman {
            // Win11 24H2+: SHELLDLL_DefView lives directly inside Progman
            let ex_style = GetWindowLongPtrW(live_hwnd, GWL_EXSTYLE);
            let next_ex = ex_style
                | (WS_EX_LAYERED.0 as isize)
                | (WS_EX_TOOLWINDOW.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_TRANSPARENT.0 as isize);
            if next_ex != ex_style {
                SetWindowLongPtrW(live_hwnd, GWL_EXSTYLE, next_ex);
            }
            let _ = SetLayeredWindowAttributes(live_hwnd, COLORREF(0), 255, LWA_ALPHA);
            let _ = SetParent(live_hwnd, Some(progman));

            let mut parent_rect = RECT::default();
            let _ = GetWindowRect(progman, &mut parent_rect);
            let rel_x = t_left - parent_rect.left;
            let rel_y = t_top - parent_rect.top;

            let _ = SetWindowPos(
                live_hwnd,
                Some(defview_hwnd),
                rel_x,
                rel_y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );

            // Push WorkerW strictly behind live_hwnd so it doesn't cover the video
            if let Ok(worker_in_progman) = FindWindowExW(
                Some(progman),
                None,
                PCWSTR(workerw_cls.as_ptr()),
                PCWSTR::null(),
            ) {
                if !worker_in_progman.0.is_null() && worker_in_progman.0 != live_hwnd.0 {
                    let _ = SetWindowPos(
                        worker_in_progman,
                        Some(live_hwnd),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
            let _ = ShowWindow(live_hwnd, SW_SHOWNOACTIVATE);
        } else if let Some(workerw) = find_classic_workerw() {
            // Classic Win10 / Win11 23H2 scheme
            let ex_style = GetWindowLongPtrW(live_hwnd, GWL_EXSTYLE);
            let next_ex = (ex_style & !(WS_EX_LAYERED.0 as isize))
                | (WS_EX_TOOLWINDOW.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_TRANSPARENT.0 as isize);
            if next_ex != ex_style {
                SetWindowLongPtrW(live_hwnd, GWL_EXSTYLE, next_ex);
            }
            let _ = SetParent(live_hwnd, Some(workerw));

            let mut parent_rect = RECT::default();
            let _ = GetWindowRect(workerw, &mut parent_rect);
            let rel_x = t_left - parent_rect.left;
            let rel_y = t_top - parent_rect.top;

            let _ = SetWindowPos(
                live_hwnd,
                None,
                rel_x,
                rel_y,
                w,
                h,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            let _ = ShowWindow(live_hwnd, SW_SHOWNOACTIVATE);
        }
    }
}

#[cfg(not(windows))]
pub fn attach_live_wallpaper_hwnd(_live_hwnd_raw: isize, _target_rect: (i32, i32, i32, i32)) {}

#[cfg(windows)]
pub fn detach_and_hide_live_hwnd(live_hwnd_raw: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetParent, ShowWindow, SW_HIDE};

    unsafe {
        let hwnd = HWND(live_hwnd_raw as *mut _);
        let _ = ShowWindow(hwnd, SW_HIDE);
        let _ = SetParent(hwnd, None);
    }
}

#[cfg(not(windows))]
pub fn detach_and_hide_live_hwnd(_live_hwnd_raw: isize) {}

pub fn stop_live_wallpaper(app: &AppHandle, wp_state: &Arc<WallpaperState>) {
    wp_state.live_active.store(false, Ordering::SeqCst);
    wp_state.live_paused.store(false, Ordering::SeqCst);
    let _ = app.emit(
        "island://wallpaper-live-playback",
        json!({ "playing": false, "clear": true }),
    );

    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("wallpaper-live") {
            if let Ok(hwnd) = win.hwnd() {
                detach_and_hide_live_hwnd(hwnd.0 as isize);
            }
            let _ = win.destroy();
        }
    });
}

/// Detaches, hides, and destroys `wallpaper-live` immediately when already executing on the main GUI thread.
pub fn destroy_live_wallpaper_on_main_thread(app: &AppHandle, wp_state: &Arc<WallpaperState>) {
    wp_state.live_active.store(false, Ordering::SeqCst);
    wp_state.live_paused.store(false, Ordering::SeqCst);
    let _ = app.emit(
        "island://wallpaper-live-playback",
        json!({ "playing": false, "clear": true }),
    );
    if let Some(win) = app.get_webview_window("wallpaper-live") {
        if let Ok(hwnd) = win.hwnd() {
            detach_and_hide_live_hwnd(hwnd.0 as isize);
        }
        let _ = win.destroy();
    }
}

/// Async-safe cleanup for `quit_app`: dispatches destruction to main thread and awaits completion (up to 300ms).
pub async fn destroy_live_wallpaper_async_on_exit(app: &AppHandle, wp_state: &Arc<WallpaperState>) {
    wp_state.live_active.store(false, Ordering::SeqCst);
    wp_state.live_paused.store(false, Ordering::SeqCst);
    let _ = app.emit(
        "island://wallpaper-live-playback",
        json!({ "playing": false, "clear": true }),
    );
    if app.get_webview_window("wallpaper-live").is_none() {
        return;
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let app_c = app.clone();
    if app
        .run_on_main_thread(move || {
            if let Some(win) = app_c.get_webview_window("wallpaper-live") {
                if let Ok(hwnd) = win.hwnd() {
                    detach_and_hide_live_hwnd(hwnd.0 as isize);
                }
                let _ = win.destroy();
            }
            let _ = tx.send(());
        })
        .is_ok()
    {
        let _ = tokio::time::timeout(std::time::Duration::from_millis(300), rx).await;
    }
}

/// Schedules destruction of `wallpaper-live` on the main GUI thread without blocking the current thread.
pub fn destroy_live_wallpaper_blocking_on_exit(app: &AppHandle, wp_state: &Arc<WallpaperState>) {
    wp_state.live_active.store(false, Ordering::SeqCst);
    wp_state.live_paused.store(false, Ordering::SeqCst);
    let _ = app.emit(
        "island://wallpaper-live-playback",
        json!({ "playing": false, "clear": true }),
    );

    if app.get_webview_window("wallpaper-live").is_none() {
        return;
    }
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_c.get_webview_window("wallpaper-live") {
            if let Ok(hwnd) = win.hwnd() {
                detach_and_hide_live_hwnd(hwnd.0 as isize);
            }
            let _ = win.destroy();
        }
    });
}

pub fn set_live_wallpaper_paused(app: &AppHandle, wp_state: &Arc<WallpaperState>, paused: bool) {
    if !wp_state.is_live_active() {
        return;
    }
    let prev = wp_state.live_paused.swap(paused, Ordering::SeqCst);
    if prev != paused {
        let _ = app.emit(
            "island://wallpaper-live-playback",
            json!({ "playing": !paused }),
        );
    }
}

pub fn start_live_wallpaper(
    app: &AppHandle,
    wp_state: &Arc<WallpaperState>,
    id: &str,
    source_path: &Path,
    http_port: u16,
    monitor_index: Option<usize>,
) -> Result<(), String> {
    wp_state.register_path(id, source_path);
    wp_state.live_active.store(true, Ordering::SeqCst);
    wp_state.live_paused.store(false, Ordering::SeqCst);

    let target_rect = get_target_desktop_rect(monitor_index);
    let (r_left, r_top, r_right, r_bottom) = target_rect;
    let width_f = (r_right - r_left).max(320) as f64;
    let height_f = (r_bottom - r_top).max(240) as f64;
    let media_url = if http_port > 0 {
        format!("http://127.0.0.1:{http_port}/api/wallpaper/media/{id}")
    } else {
        format!("/api/wallpaper/media/{id}")
    };

    let url = format!("index.html?window=wallpaper-live&id={id}&port={http_port}");
    let app_c = app.clone();
    let media_url_c = media_url.clone();
    let (tx, rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);

    app.run_on_main_thread(move || {
        let res = (|| -> Result<(), String> {
            if let Some(win) = app_c.get_webview_window("wallpaper-live") {
                if let Ok(hwnd) = win.hwnd() {
                    attach_live_wallpaper_hwnd(hwnd.0 as isize, target_rect);
                }
                let _ = app_c.emit(
                    "island://wallpaper-live-source",
                    json!({ "mediaUrl": media_url_c }),
                );
                let _ = app_c.emit(
                    "island://wallpaper-live-playback",
                    json!({ "playing": true }),
                );
                return Ok(());
            }

            let win = WebviewWindowBuilder::new(
                &app_c,
                "wallpaper-live",
                WebviewUrl::App(url.into()),
            )
            .title("Island Wallpaper")
            .inner_size(width_f, height_f)
            .position(r_left as f64, r_top as f64)
            .resizable(false)
            .decorations(false)
            .skip_taskbar(true)
            .focused(false)
            .shadow(false)
            .visible(false)
            .background_color(tauri::window::Color(0, 0, 0, 255))
            .build()
            .map_err(|e| e.to_string())?;

            if let Ok(hwnd) = win.hwnd() {
                attach_live_wallpaper_hwnd(hwnd.0 as isize, target_rect);
            }
            Ok(())
        })();
        let _ = tx.send(res);
    })
    .map_err(|e| e.to_string())?;

    rx.recv().map_err(|e| e.to_string())?
}

pub async fn handle_wallpaper_thumb(
    AxumPath(id): AxumPath<String>,
    AxumState(state): AxumState<PhoneShareState>,
) -> Response {
    if !is_valid_wallpaper_id(&id) {
        return (StatusCode::BAD_REQUEST, "Invalid wallpaper id").into_response();
    }
    let Some(source_path) = state.wallpaper.get_registered_path(&id) else {
        return (StatusCode::NOT_FOUND, "Wallpaper not found").into_response();
    };
    let ext = source_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let Some(kind) = classify_wallpaper_ext(ext) else {
        return (StatusCode::BAD_REQUEST, "Unsupported wallpaper type").into_response();
    };

    let thumbs_dir = state.wallpaper.thumbs_dir.clone();
    let id_c = id.clone();
    let thumb_path_res = tokio::task::spawn_blocking(move || {
        ensure_thumbnail_with_sta(&thumbs_dir, &id_c, &source_path, kind)
    })
    .await;

    let Ok(Ok(thumb_path)) = thumb_path_res else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to generate thumbnail").into_response();
    };

    match tokio::fs::read(&thumb_path).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "image/jpeg")
            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Error").into_response()),
        Err(_) => (StatusCode::NOT_FOUND, "Thumbnail missing").into_response(),
    }
}

pub fn parse_http_range_header(range_val: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = range_val.trim().strip_prefix("bytes=")?;
    let first_part = spec.split(',').next()?.trim();
    let (start_s, end_s) = first_part.split_once('-')?;

    if start_s.is_empty() {
        let suffix: u64 = end_s.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }

    let start: u64 = start_s.trim().parse().ok()?;
    if start >= total_len {
        return None;
    }
    let max_chunk: u64 = 4 * 1024 * 1024;
    let requested_end = if end_s.trim().is_empty() {
        start.saturating_add(max_chunk - 1).min(total_len - 1)
    } else {
        let parsed_end: u64 = end_s.trim().parse().ok()?;
        parsed_end
            .min(total_len - 1)
            .min(start.saturating_add(max_chunk - 1))
    };

    if requested_end < start {
        return None;
    }
    Some((start, requested_end))
}

pub async fn handle_wallpaper_media(
    method: Method,
    AxumPath(id): AxumPath<String>,
    AxumState(state): AxumState<PhoneShareState>,
    headers: HeaderMap,
) -> Response {
    if !is_valid_wallpaper_id(&id) {
        return (StatusCode::BAD_REQUEST, "Invalid wallpaper id").into_response();
    }
    let Some(source_path) = state.wallpaper.get_registered_path(&id) else {
        return (StatusCode::NOT_FOUND, "Wallpaper not found").into_response();
    };
    let mime = guess_wallpaper_mime(&source_path);

    let Ok(mut file) = tokio::fs::File::open(&source_path).await else {
        return (StatusCode::NOT_FOUND, "File missing").into_response();
    };
    let Ok(meta) = file.metadata().await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Metadata error").into_response();
    };
    let total_len = meta.len();

    if method == Method::HEAD {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, total_len.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::empty())
            .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Error").into_response());
    }

    if let Some(range_hdr) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let Some((start, end)) = parse_http_range_header(range_hdr, total_len) else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::empty())
                .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
        };
        let chunk_len = (end - start + 1) as usize;
        if file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
            return (StatusCode::INTERNAL_SERVER_ERROR, "Seek error").into_response();
        }
        let mut buf = vec![0u8; chunk_len];
        if file.read_exact(&mut buf).await.is_err() {
            return (StatusCode::INTERNAL_SERVER_ERROR, "Read error").into_response();
        }
        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total_len}"),
            )
            .header(header::CONTENT_LENGTH, chunk_len.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(buf))
            .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Error").into_response());
    }

    match tokio::fs::read(&source_path).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, bytes.len().to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Error").into_response()),
        Err(_) => (StatusCode::NOT_FOUND, "File missing").into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_wallpaper_ext() {
        assert_eq!(classify_wallpaper_ext("jpg"), Some("picture"));
        assert_eq!(classify_wallpaper_ext("JPEG"), Some("picture"));
        assert_eq!(classify_wallpaper_ext("png"), Some("picture"));
        assert_eq!(classify_wallpaper_ext("webp"), Some("picture"));
        assert_eq!(classify_wallpaper_ext("bmp"), Some("picture"));
        assert_eq!(classify_wallpaper_ext("mp4"), Some("live"));
        assert_eq!(classify_wallpaper_ext("WEBM"), Some("live"));
        assert_eq!(classify_wallpaper_ext("txt"), None);
    }

    #[test]
    fn test_compute_wallpaper_id_deterministic_and_hex() {
        let id1 = compute_wallpaper_id(Path::new("/tmp/wallpapers/sky.jpg"));
        let id2 = compute_wallpaper_id(Path::new("/tmp/wallpapers/sky.jpg"));
        assert_eq!(id1, id2);
        assert!(is_valid_wallpaper_id(&id1));
    }

    #[test]
    fn test_parse_http_range_header() {
        assert_eq!(parse_http_range_header("bytes=0-", 1000), Some((0, 999)));
        assert_eq!(parse_http_range_header("bytes=100-299", 1000), Some((100, 299)));
        assert_eq!(parse_http_range_header("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_http_range_header("bytes=2000-2500", 1000), None);
        // Caps single open-ended range at 4 MB
        let big = 20 * 1024 * 1024u64;
        assert_eq!(
            parse_http_range_header("bytes=0-", big),
            Some((0, 4 * 1024 * 1024 - 1))
        );
    }

    #[test]
    fn test_extract_dominant_accent_from_rgb() {
        let mut img = image::RgbImage::new(20, 20);
        for px in img.pixels_mut() {
            *px = image::Rgb([40, 120, 240]);
        }
        let hex = extract_dominant_accent_from_rgb(&img);
        assert_eq!(hex, "#2878F0");
    }
}
