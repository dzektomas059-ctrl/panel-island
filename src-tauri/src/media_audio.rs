use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtcMediaInfo {
    pub id: String,
    pub source_app: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub cover_url: String,
    pub accent_color: String,
    pub is_playing: bool,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub volume: u32,
}

#[cfg(windows)]
fn wait_info(info: &windows::Foundation::IAsyncInfo) -> bool {
    use windows::Foundation::AsyncStatus;
    loop {
        match info.Status() {
            Ok(AsyncStatus::Started) => std::thread::sleep(std::time::Duration::from_millis(2)),
            Ok(AsyncStatus::Completed) => return true,
            _ => return false,
        }
    }
}

#[cfg(windows)]
pub fn query_smtc_media() -> Option<SmtcMediaInfo> {
    use base64::Engine;
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Storage::Streams::DataReader;

    let mgr_op = GlobalSystemMediaTransportControlsSessionManager::RequestAsync().ok()?;
    let mgr_info: IAsyncInfo = mgr_op.cast().ok()?;
    if !wait_info(&mgr_info) {
        return None;
    }
    let manager = mgr_op.GetResults().ok()?;
    let session = manager.GetCurrentSession().ok()?;

    let props_op = session.TryGetMediaPropertiesAsync().ok()?;
    let props_info: IAsyncInfo = props_op.cast().ok()?;
    if !wait_info(&props_info) {
        return None;
    }
    let props = props_op.GetResults().ok()?;
    let playback = session.GetPlaybackInfo().ok()?;
    let timeline = session.GetTimelineProperties().ok()?;

    let title = props.Title().ok()?.to_string();
    let artist = props.Artist().ok().map(|s| s.to_string()).unwrap_or_default();
    let album = props.AlbumTitle().ok().map(|s| s.to_string());
    let source_app = session
        .SourceAppUserModelId()
        .ok()
        .map(|s| s.to_string())
        .unwrap_or_else(|| "Media".into());

    let mut cover_url = String::new();
    let mut accent_color = "#E11D64".to_string();

    if let Ok(thumb_ref) = props.Thumbnail() {
        if let Ok(op) = thumb_ref.OpenReadAsync() {
            if let Ok(info) = op.cast::<IAsyncInfo>() {
                if wait_info(&info) {
                    if let Ok(stream) = op.GetResults() {
                        let size = stream.Size().unwrap_or(0) as u32;
                        if size > 0 && size < 4_000_000 {
                            if let Ok(input) = stream.GetInputStreamAt(0) {
                                if let Ok(reader) = DataReader::CreateDataReader(&input) {
                                    if let Ok(load_op) = reader.LoadAsync(size) {
                                        if let Ok(load_info) = load_op.cast::<IAsyncInfo>() {
                                            if wait_info(&load_info) {
                                                let _ = load_op.GetResults();
                                                let mut buf = vec![0u8; size as usize];
                                                if reader.ReadBytes(&mut buf).is_ok() {
                                                    accent_color = extract_dominant_hex(&buf);
                                                    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
                                                    cover_url = format!("data:image/png;base64,{b64}");
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let is_playing = playback.PlaybackStatus().ok()
        == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);

    let pos_ticks = timeline.Position().map(|d| d.Duration).unwrap_or(0);
    let end_ticks = timeline.EndTime().map(|d| d.Duration).unwrap_or(0);

    Some(SmtcMediaInfo {
        id: source_app.clone(),
        source_app,
        title,
        artist,
        album,
        cover_url,
        accent_color,
        is_playing,
        position_sec: (pos_ticks as f64) / 10_000_000.0,
        duration_sec: (end_ticks as f64) / 10_000_000.0,
        volume: get_master_volume_pct().unwrap_or(62),
    })
}

#[cfg(windows)]
fn extract_dominant_hex(bytes: &[u8]) -> String {
    if let Ok(img) = image::load_from_memory(bytes) {
        let thumb = img.resize(16, 16, image::imageops::FilterType::Triangle).to_rgb8();
        let mut best_score = 0.0f32;
        let mut best = (225u8, 29u8, 100u8);
        for p in thumb.pixels() {
            let [r, g, b] = p.0;
            let max = r.max(g).max(b) as f32;
            let min = r.min(g).min(b) as f32;
            let sat = if max > 0.0 { (max - min) / max } else { 0.0 };
            let lum = (0.299 * r as f32 + 0.587 * g as f32 + 0.114 * b as f32) / 255.0;
            if lum > 0.18 && lum < 0.85 {
                let score = sat * 2.0 + (1.0 - (lum - 0.5).abs());
                if score > best_score {
                    best_score = score;
                    best = (r, g, b);
                }
            }
        }
        return format!("#{:02X}{:02X}{:02X}", best.0, best.1, best.2);
    }
    "#E11D64".to_string()
}

#[cfg(windows)]
pub fn send_smtc_command(command: &str, position_sec: Option<f64>) -> Result<(), String> {
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;

    let mgr_op = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| e.to_string())?;
    let mgr_info: IAsyncInfo = mgr_op.cast().map_err(|e| e.to_string())?;
    if !wait_info(&mgr_info) {
        return Err("SMTC RequestAsync did not complete".into());
    }
    let manager = mgr_op.GetResults().map_err(|e| e.to_string())?;
    let session = manager.GetCurrentSession().map_err(|e| e.to_string())?;
    match command {
        "play_pause" => {
            let op = session.TryTogglePlayPauseAsync().map_err(|e| e.to_string())?;
            if let Ok(info) = op.cast::<IAsyncInfo>() {
                let _ = wait_info(&info);
                let _ = op.GetResults();
            }
        }
        "next" => {
            let op = session.TrySkipNextAsync().map_err(|e| e.to_string())?;
            if let Ok(info) = op.cast::<IAsyncInfo>() {
                let _ = wait_info(&info);
                let _ = op.GetResults();
            }
        }
        "prev" => {
            let op = session.TrySkipPreviousAsync().map_err(|e| e.to_string())?;
            if let Ok(info) = op.cast::<IAsyncInfo>() {
                let _ = wait_info(&info);
                let _ = op.GetResults();
            }
        }
        "seek" => {
            if let Some(sec) = position_sec {
                let ticks = (sec * 10_000_000.0) as i64;
                let op = session
                    .TryChangePlaybackPositionAsync(ticks)
                    .map_err(|e| e.to_string())?;
                if let Ok(info) = op.cast::<IAsyncInfo>() {
                    let _ = wait_info(&info);
                    let _ = op.GetResults();
                }
            }
        }
        _ => {}
    }
    Ok(())
}

#[cfg(windows)]
pub fn get_master_volume_pct() -> Result<u32, String> {
    use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let endpoint: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let scalar = endpoint.GetMasterVolumeLevelScalar().map_err(|e| e.to_string())?;
        Ok((scalar * 100.0).round() as u32)
    }
}

#[cfg(windows)]
pub fn set_master_volume_pct(pct: u32) -> Result<(), String> {
    use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let endpoint: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let level = (pct.min(100) as f32) / 100.0;
        endpoint
            .SetMasterVolumeLevelScalar(level, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(not(windows))]
pub fn query_smtc_media() -> Option<SmtcMediaInfo> { None }
#[cfg(not(windows))]
pub fn send_smtc_command(_command: &str, _position_sec: Option<f64>) -> Result<(), String> { Ok(()) }
#[cfg(not(windows))]
pub fn get_master_volume_pct() -> Result<u32, String> { Ok(62) }
#[cfg(not(windows))]
pub fn set_master_volume_pct(_pct: u32) -> Result<(), String> { Ok(()) }
