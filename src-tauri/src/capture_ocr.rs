use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub file_path: String,
    pub origin_x: i32,
    pub origin_y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorPickResult {
    pub hex: String,
    pub rgb: String,
}

#[cfg(windows)]
fn wait_info_timeout(info: &windows::Foundation::IAsyncInfo, timeout_ms: u64) -> Result<(), String> {
    use windows::Foundation::AsyncStatus;
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        match info.Status().map_err(|e| e.to_string())? {
            AsyncStatus::Started => {
                if std::time::Instant::now() >= deadline {
                    return Err("WinRT async operation timed out".into());
                }
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
            AsyncStatus::Completed => return Ok(()),
            status => return Err(format!("WinRT async failed: {:?}", status)),
        }
    }
}

#[cfg(windows)]
pub fn get_virtual_screen_bounds() -> (i32, i32, i32, i32) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXSCREEN, SM_CXVIRTUALSCREEN, SM_CYSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };
    unsafe {
        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if vw > 0 && vh > 0 {
            (vx, vy, vw, vh)
        } else {
            (0, 0, GetSystemMetrics(SM_CXSCREEN).max(1), GetSystemMetrics(SM_CYSCREEN).max(1))
        }
    }
}

#[cfg(windows)]
pub fn capture_region_bgra_gdi(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(Vec<u8>, i32, i32), String> {
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };

    let w = width.max(1);
    let h = height.max(1);
    unsafe {
        let hdc_screen = GetDC(None);
        if hdc_screen.0.is_null() {
            return Err("GetDC failed".into());
        }
        let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
        if hdc_mem.0.is_null() {
            ReleaseDC(None, hdc_screen);
            return Err("CreateCompatibleDC failed".into());
        }
        let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
        if hbm.0.is_null() {
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            return Err("CreateCompatibleBitmap failed".into());
        }
        let old = SelectObject(hdc_mem, hbm.into());
        let bitblt_ok = BitBlt(hdc_mem, 0, 0, w, h, Some(hdc_screen), x, y, SRCCOPY).is_ok();

        let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
        if bitblt_ok {
            let mut bmi = BITMAPINFO {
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
            let scan_lines = GetDIBits(
                hdc_mem,
                hbm,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            SelectObject(hdc_mem, old);
            let _ = DeleteObject(hbm.into());
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            if scan_lines == 0 {
                return Err("GetDIBits failed".into());
            }
            Ok((pixels, w, h))
        } else {
            SelectObject(hdc_mem, old);
            let _ = DeleteObject(hbm.into());
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            Err("BitBlt failed".into())
        }
    }
}

#[cfg(windows)]
pub fn capture_region_gdi(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    out_path: &std::path::Path,
) -> Result<CaptureResult, String> {
    use base64::Engine;

    let (mut pixels, w, h) = capture_region_bgra_gdi(x, y, width, height)?;

    // BGRA -> RGBA
    for chunk in pixels.chunks_exact_mut(4) {
        chunk.swap(0, 2);
        chunk[3] = 255;
    }
    let mut png_bytes = Vec::with_capacity((w * h) as usize / 2);
    {
        use image::codecs::png::{CompressionType, FilterType, PngEncoder};
        use image::ImageEncoder;
        let encoder = PngEncoder::new_with_quality(
            &mut png_bytes,
            CompressionType::Fast,
            FilterType::NoFilter,
        );
        encoder
            .write_image(&pixels, w as u32, h as u32, image::ExtendedColorType::Rgba8)
            .map_err(|e| e.to_string())?;
    }
    if let Some(parent) = out_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(out_path, &png_bytes).map_err(|e| e.to_string())?;
    let data_url = format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&png_bytes)
    );
    Ok(CaptureResult {
        data_url,
        width: w as u32,
        height: h as u32,
        file_path: out_path.display().to_string(),
        origin_x: x,
        origin_y: y,
    })
}

#[cfg(windows)]
pub fn capture_fullscreen_gdi(out_path: &std::path::Path) -> Result<CaptureResult, String> {
    let (x, y, w, h) = get_virtual_screen_bounds();
    capture_region_gdi(x, y, w, h, out_path)
}

#[cfg(windows)]
pub fn pick_pixel_color_gdi(x: i32, y: i32) -> Result<ColorPickResult, String> {
    use windows::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC};
    unsafe {
        let hdc = GetDC(None);
        let color_ref = GetPixel(hdc, x, y);
        ReleaseDC(None, hdc);
        let raw = color_ref.0;
        if raw == u32::MAX {
            return Err("Не удалось прочитать цвет пикселя".into());
        }
        let r = (raw & 0xFF) as u8;
        let g = ((raw >> 8) & 0xFF) as u8;
        let b = ((raw >> 16) & 0xFF) as u8;
        Ok(ColorPickResult {
            hex: format!("#{:02X}{:02X}{:02X}", r, g, b),
            rgb: format!("rgb({r}, {g}, {b})"),
        })
    }
}

#[cfg(windows)]
pub fn run_windows_ocr_bgra(bgra: &[u8], width: i32, height: i32) -> Result<String, String> {
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let writer = DataWriter::new().map_err(|e| e.to_string())?;
    writer.WriteBytes(bgra).map_err(|e| e.to_string())?;
    let buffer = writer.DetachBuffer().map_err(|e| e.to_string())?;
    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &buffer,
        BitmapPixelFormat::Bgra8,
        width.max(1),
        height.max(1),
        BitmapAlphaMode::Ignore,
    )
    .map_err(|e| e.to_string())?;

    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|e| e.to_string())?;
    let ocr_op = engine.RecognizeAsync(&bitmap).map_err(|e| e.to_string())?;
    let ocr_info: IAsyncInfo = ocr_op.cast().map_err(|e| e.to_string())?;
    wait_info_timeout(&ocr_info, 1800)?;
    let result = ocr_op.GetResults().map_err(|e| e.to_string())?;
    Ok(result.Text().map_err(|e| e.to_string())?.to_string())
}

pub fn decode_qr_from_bgra(bgra: &[u8], width: i32, height: i32) -> Result<String, String> {
    let w = width.max(1) as usize;
    let h = height.max(1) as usize;
    if bgra.len() < w * h * 4 {
        return Err("Invalid image buffer".into());
    }
    let mut prepared = rqrr::PreparedImage::prepare_from_greyscale(w, h, |x, y| {
        let idx = (y * w + x) * 4;
        let b = bgra[idx] as u32;
        let g = bgra[idx + 1] as u32;
        let r = bgra[idx + 2] as u32;
        ((r * 77 + g * 150 + b * 29) >> 8) as u8
    });
    let grids = prepared.detect_grids();
    if let Some(grid) = grids.into_iter().next() {
        let (_meta, content) = grid.decode().map_err(|e| format!("{e:?}"))?;
        return Ok(content);
    }
    Err("QR-код не найден".into())
}

#[cfg(not(windows))]
pub fn get_virtual_screen_bounds() -> (i32, i32, i32, i32) {
    (0, 0, 1920, 1080)
}

#[cfg(not(windows))]
pub fn capture_region_bgra_gdi(
    _x: i32,
    _y: i32,
    _width: i32,
    _height: i32,
) -> Result<(Vec<u8>, i32, i32), String> {
    Err("GDI capture available on Windows".into())
}

#[cfg(not(windows))]
pub fn capture_region_gdi(
    _x: i32,
    _y: i32,
    _w: i32,
    _h: i32,
    _out_path: &std::path::Path,
) -> Result<CaptureResult, String> {
    Err("GDI capture available on Windows".into())
}

#[cfg(not(windows))]
pub fn capture_fullscreen_gdi(_out_path: &std::path::Path) -> Result<CaptureResult, String> {
    Err("GDI fullscreen capture available on Windows".into())
}

#[cfg(not(windows))]
pub fn pick_pixel_color_gdi(_x: i32, _y: i32) -> Result<ColorPickResult, String> {
    Err("GDI pixel picker available on Windows".into())
}

#[cfg(not(windows))]
pub fn run_windows_ocr_bgra(_bgra: &[u8], _width: i32, _height: i32) -> Result<String, String> {
    Err("Windows OCR available on Windows".into())
}
