use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub file_path: String,
}

#[cfg(windows)]
fn wait_info(info: &windows::Foundation::IAsyncInfo) -> Result<(), String> {
    use windows::Foundation::AsyncStatus;
    loop {
        match info.Status().map_err(|e| e.to_string())? {
            AsyncStatus::Started => std::thread::sleep(std::time::Duration::from_millis(2)),
            AsyncStatus::Completed => return Ok(()),
            status => return Err(format!("WinRT async failed: {:?}", status)),
        }
    }
}

#[cfg(windows)]
pub fn capture_region_gdi(x: i32, y: i32, width: i32, height: i32, out_path: &std::path::Path) -> Result<CaptureResult, String> {
    use base64::Engine;
    use image::{ImageBuffer, Rgba};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };

    let w = width.max(1);
    let h = height.max(1);
    unsafe {
        let hdc_screen = GetDC(None);
        let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
        let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
        let old = SelectObject(hdc_mem, hbm.into());
        let _ = BitBlt(hdc_mem, 0, 0, w, h, Some(hdc_screen), x, y, SRCCOPY);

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
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        GetDIBits(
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

        // BGRA -> RGBA
        for chunk in pixels.chunks_exact_mut(4) {
            chunk.swap(0, 2);
            chunk[3] = 255;
        }
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_raw(w as u32, h as u32, pixels).ok_or("Image buffer error")?;
        img.save(out_path).map_err(|e| e.to_string())?;
        let png_bytes = std::fs::read(out_path).map_err(|e| e.to_string())?;
        let data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png_bytes)
        );
        Ok(CaptureResult {
            data_url,
            width: w as u32,
            height: h as u32,
            file_path: out_path.display().to_string(),
        })
    }
}

#[cfg(windows)]
pub fn run_windows_ocr(png_bytes: &[u8]) -> Result<String, String> {
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Graphics::Imaging::BitmapDecoder;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let stream = InMemoryRandomAccessStream::new().map_err(|e| e.to_string())?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(|e| e.to_string())?;
    writer.WriteBytes(png_bytes).map_err(|e| e.to_string())?;

    let store_op = writer.StoreAsync().map_err(|e| e.to_string())?;
    let store_info: IAsyncInfo = store_op.cast().map_err(|e| e.to_string())?;
    wait_info(&store_info)?;
    store_op.GetResults().map_err(|e| e.to_string())?;
    stream.Seek(0).map_err(|e| e.to_string())?;

    let dec_op = BitmapDecoder::CreateAsync(&stream).map_err(|e| e.to_string())?;
    let dec_info: IAsyncInfo = dec_op.cast().map_err(|e| e.to_string())?;
    wait_info(&dec_info)?;
    let decoder = dec_op.GetResults().map_err(|e| e.to_string())?;

    let bmp_op = decoder.GetSoftwareBitmapAsync().map_err(|e| e.to_string())?;
    let bmp_info: IAsyncInfo = bmp_op.cast().map_err(|e| e.to_string())?;
    wait_info(&bmp_info)?;
    let bitmap = bmp_op.GetResults().map_err(|e| e.to_string())?;

    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|e| e.to_string())?;
    let ocr_op = engine.RecognizeAsync(&bitmap).map_err(|e| e.to_string())?;
    let ocr_info: IAsyncInfo = ocr_op.cast().map_err(|e| e.to_string())?;
    wait_info(&ocr_info)?;
    let result = ocr_op.GetResults().map_err(|e| e.to_string())?;
    Ok(result.Text().map_err(|e| e.to_string())?.to_string())
}

pub fn decode_qr_from_png(png_bytes: &[u8]) -> Result<String, String> {
    let img = image::load_from_memory(png_bytes)
        .map_err(|e| e.to_string())?
        .to_luma8();
    let mut prepared = rqrr::PreparedImage::prepare(img);
    let grids = prepared.detect_grids();
    if let Some(grid) = grids.into_iter().next() {
        let (_meta, content) = grid.decode().map_err(|e| format!("{e:?}"))?;
        return Ok(content);
    }
    Err("QR-код не найден".into())
}

#[cfg(not(windows))]
pub fn capture_region_gdi(_x: i32, _y: i32, _w: i32, _h: i32, _out_path: &std::path::Path) -> Result<CaptureResult, String> {
    Err("GDI capture available on Windows".into())
}

#[cfg(not(windows))]
pub fn run_windows_ocr(_png_bytes: &[u8]) -> Result<String, String> {
    Err("Windows OCR available on Windows".into())
}
