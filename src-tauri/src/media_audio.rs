use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{AppHandle, Emitter};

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

pub struct VoiceRecorderState {
    pub active: Arc<AtomicBool>,
    pub samples: Arc<Mutex<Vec<i16>>>,
    pub sample_rate: Arc<Mutex<u32>>,
    pub channels: Arc<Mutex<u16>>,
}

impl Default for VoiceRecorderState {
    fn default() -> Self {
        Self {
            active: Arc::new(AtomicBool::new(false)),
            samples: Arc::new(Mutex::new(Vec::new())),
            sample_rate: Arc::new(Mutex::new(16_000)),
            channels: Arc::new(Mutex::new(1)),
        }
    }
}

pub fn start_cpal_capture(state: &VoiceRecorderState, app: AppHandle) -> Result<(), String> {
    if state.active.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    if let Ok(mut buf) = state.samples.lock() {
        buf.clear();
    }

    let active_flag = state.active.clone();
    let samples_buf = state.samples.clone();
    let sr_holder = state.sample_rate.clone();
    let ch_holder = state.channels.clone();

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();

    std::thread::spawn(move || {
        use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
        use cpal::SampleFormat;

        let host = cpal::default_host();
        let Some(device) = host.default_input_device() else {
            active_flag.store(false, Ordering::SeqCst);
            let _ = tx.send(Err("Микрофон не найден".into()));
            return;
        };
        let Ok(config) = device.default_input_config() else {
            active_flag.store(false, Ordering::SeqCst);
            let _ = tx.send(Err("Не удалось получить конфигурацию микрофона".into()));
            return;
        };

        let sample_format = config.sample_format();
        let sr = config.sample_rate().0;
        let ch = config.channels();
        if let Ok(mut g) = sr_holder.lock() {
            *g = sr;
        }
        if let Ok(mut g) = ch_holder.lock() {
            *g = ch;
        }

        let stream_config: cpal::StreamConfig = config.into();
        let buf_cb = samples_buf.clone();
        let active_cb = active_flag.clone();
        let app_cb = app.clone();
        let last_emit = Arc::new(Mutex::new(std::time::Instant::now()));

        let err_fn = |err| {
            eprintln!("cpal input error: {err}");
        };

        let emit_rms = move |rms: f32| {
            if let Ok(mut ts) = last_emit.lock() {
                if ts.elapsed() >= std::time::Duration::from_millis(80) {
                    *ts = std::time::Instant::now();
                    let _ = app_cb.emit("island://voice-rms", serde_json::json!({ "rms": rms.min(1.0) }));
                }
            }
        };

        let stream_res = match sample_format {
            SampleFormat::F32 => {
                let emit_rms_c = emit_rms.clone();
                device.build_input_stream(
                    &stream_config,
                    move |data: &[f32], _| {
                        if !active_cb.load(Ordering::SeqCst) {
                            return;
                        }
                        let mut sum_sq = 0.0f64;
                        if let Ok(mut guard) = buf_cb.lock() {
                            for &s in data {
                                let clamped = s.clamp(-1.0, 1.0);
                                sum_sq += (clamped * clamped) as f64;
                                guard.push((clamped * 32767.0) as i16);
                            }
                        }
                        if !data.is_empty() {
                            let rms = ((sum_sq / data.len() as f64).sqrt() as f32) * 3.5;
                            emit_rms_c(rms);
                        }
                    },
                    err_fn,
                    None,
                )
            }
            SampleFormat::I16 => {
                let emit_rms_c = emit_rms.clone();
                device.build_input_stream(
                    &stream_config,
                    move |data: &[i16], _| {
                        if !active_cb.load(Ordering::SeqCst) {
                            return;
                        }
                        let mut sum_sq = 0.0f64;
                        if let Ok(mut guard) = buf_cb.lock() {
                            guard.extend_from_slice(data);
                        }
                        for &s in data {
                            let n = (s as f64) / 32768.0;
                            sum_sq += n * n;
                        }
                        if !data.is_empty() {
                            let rms = ((sum_sq / data.len() as f64).sqrt() as f32) * 3.5;
                            emit_rms_c(rms);
                        }
                    },
                    err_fn,
                    None,
                )
            }
            SampleFormat::U16 => {
                let emit_rms_c = emit_rms;
                device.build_input_stream(
                    &stream_config,
                    move |data: &[u16], _| {
                        if !active_cb.load(Ordering::SeqCst) {
                            return;
                        }
                        let mut sum_sq = 0.0f64;
                        if let Ok(mut guard) = buf_cb.lock() {
                            for &s in data {
                                let signed = (s as i32 - 32768) as i16;
                                let n = (signed as f64) / 32768.0;
                                sum_sq += n * n;
                                guard.push(signed);
                            }
                        }
                        if !data.is_empty() {
                            let rms = ((sum_sq / data.len() as f64).sqrt() as f32) * 3.5;
                            emit_rms_c(rms);
                        }
                    },
                    err_fn,
                    None,
                )
            }
            _ => {
                active_flag.store(false, Ordering::SeqCst);
                let _ = tx.send(Err("Неподдерживаемый формат аудио".into()));
                return;
            }
        };

        let Ok(stream) = stream_res else {
            active_flag.store(false, Ordering::SeqCst);
            let _ = tx.send(Err("Не удалось открыть поток микрофона".into()));
            return;
        };
        if stream.play().is_err() {
            active_flag.store(false, Ordering::SeqCst);
            let _ = tx.send(Err("Не удалось запустить запись микрофона".into()));
            return;
        }
        let _ = tx.send(Ok(()));

        while active_flag.load(Ordering::SeqCst) {
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        drop(stream);
    });

    rx.recv().map_err(|_| "Audio thread failed".to_string())?
}

pub fn stop_cpal_capture_to_wav_base64(state: &VoiceRecorderState, cancel: bool) -> Result<Option<String>, String> {
    use base64::Engine;
    state.active.store(false, Ordering::SeqCst);
    std::thread::sleep(std::time::Duration::from_millis(60));

    let samples = state
        .samples
        .lock()
        .map(|mut g| std::mem::take(&mut *g))
        .unwrap_or_default();
    if cancel || samples.is_empty() {
        return Ok(None);
    }

    let sample_rate = state.sample_rate.lock().map(|g| *g).unwrap_or(16_000);
    let channels = state.channels.lock().map(|g| *g).unwrap_or(1);

    let data_bytes_len = (samples.len() * 2) as u32;
    let byte_rate = sample_rate * (channels as u32) * 2;
    let block_align = channels * 2;

    let mut wav = Vec::with_capacity(44 + data_bytes_len as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_bytes_len).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_bytes_len.to_le_bytes());
    for s in samples {
        wav.extend_from_slice(&s.to_le_bytes());
    }

    Ok(Some(base64::engine::general_purpose::STANDARD.encode(wav)))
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
