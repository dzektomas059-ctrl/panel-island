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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshotEnvelope {
    pub active: Option<SmtcMediaInfo>,
    pub sessions: Vec<SmtcMediaInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalMediaInput {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    pub accent_color: Option<String>,
    pub is_playing: Option<bool>,
    pub position_sec: Option<f64>,
    pub duration_sec: Option<f64>,
    pub source_app: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalMediaCommand {
    pub command: String,
    pub position_sec: Option<f64>,
    pub timestamp: i64,
}

#[derive(Clone, Default)]
pub struct ExternalMediaHub {
    pub latest: Arc<Mutex<Option<(i64, SmtcMediaInfo)>>>,
    pub commands: Arc<Mutex<Vec<ExternalMediaCommand>>>,
}

impl ExternalMediaHub {
    pub fn update_from_http(&self, input: ExternalMediaInput, master_vol: u32) -> SmtcMediaInfo {
        let now_ms = chrono::Utc::now().timestamp_millis();
        let source_app = input
            .source_app
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Sutemi Music".to_string());
        let info = SmtcMediaInfo {
            id: format!("external:{}", source_app.to_lowercase()),
            source_app,
            title: input.title.trim().to_string(),
            artist: input.artist.unwrap_or_default().trim().to_string(),
            album: input.album,
            cover_url: input.cover_url.unwrap_or_default(),
            accent_color: input
                .accent_color
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "#6E87FF".to_string()),
            is_playing: input.is_playing.unwrap_or(true),
            position_sec: input.position_sec.unwrap_or(0.0).max(0.0),
            duration_sec: input.duration_sec.unwrap_or(0.0).max(0.0),
            volume: master_vol,
        };
        if let Ok(mut guard) = self.latest.lock() {
            *guard = Some((now_ms, info.clone()));
        }
        info
    }

    pub fn get_fresh(&self) -> Option<SmtcMediaInfo> {
        let now_ms = chrono::Utc::now().timestamp_millis();
        let guard = self.latest.lock().ok()?;
        let (ts, info) = guard.as_ref()?;
        if now_ms - *ts <= 60_000 && !info.title.is_empty() {
            let mut out = info.clone();
            if out.is_playing {
                let elapsed = ((now_ms - *ts).max(0) as f64) / 1000.0;
                let advanced = out.position_sec + elapsed;
                out.position_sec = if out.duration_sec > 0.0 {
                    advanced.min(out.duration_sec)
                } else {
                    advanced
                };
            }
            Some(out)
        } else {
            None
        }
    }

    pub fn push_command(&self, command: &str, position_sec: Option<f64>) {
        let now_ms = chrono::Utc::now().timestamp_millis();
        if let Ok(mut q) = self.commands.lock() {
            q.push(ExternalMediaCommand {
                command: command.to_string(),
                position_sec,
                timestamp: now_ms,
            });
            if q.len() > 32 {
                let drain_n = q.len() - 32;
                q.drain(0..drain_n);
            }
        }
        if let Ok(mut g) = self.latest.lock() {
            if let Some((ts, info)) = g.as_mut() {
                *ts = now_ms;
                match command {
                    "play_pause" => info.is_playing = !info.is_playing,
                    "seek" => {
                        if let Some(pos) = position_sec {
                            info.position_sec = pos.max(0.0);
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    pub fn drain_commands(&self) -> Vec<ExternalMediaCommand> {
        if let Ok(mut q) = self.commands.lock() {
            std::mem::take(&mut *q)
        } else {
            Vec::new()
        }
    }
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

pub fn stop_cpal_capture_to_wav_base64(
    state: &VoiceRecorderState,
    cancel: bool,
) -> Result<Option<String>, String> {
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
#[derive(Clone)]
struct CachedCoverEntry {
    cover_url: String,
    accent_color: String,
    bytes_hash: u64,
    last_used: u64,
    fetched_at: std::time::Instant,
}

#[cfg(windows)]
static COVER_CACHE: std::sync::LazyLock<Mutex<std::collections::HashMap<String, CachedCoverEntry>>> =
    std::sync::LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

#[cfg(windows)]
static COVER_CACHE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

#[cfg(windows)]
fn hash_bytes_fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

pub fn media_snapshot_changed(prev: &MediaSnapshotEnvelope, next: &MediaSnapshotEnvelope) -> bool {
    let same_track_meta = |a: &SmtcMediaInfo, b: &SmtcMediaInfo| {
        a.id == b.id
            && a.source_app == b.source_app
            && a.title == b.title
            && a.artist == b.artist
            && a.album == b.album
            && a.cover_url == b.cover_url
            && a.accent_color == b.accent_color
            && a.is_playing == b.is_playing
            && a.volume == b.volume
            && (a.duration_sec - b.duration_sec).abs() < 0.5
            && (if a.is_playing {
                (a.position_sec - b.position_sec).abs() < 1.2
            } else {
                (a.position_sec - b.position_sec).abs() < 0.35
            })
    };

    let active_same = match (&prev.active, &next.active) {
        (None, None) => true,
        (Some(a), Some(b)) => same_track_meta(a, b),
        _ => false,
    };
    if !active_same {
        return true;
    }
    if prev.sessions.len() != next.sessions.len() {
        return true;
    }
    !prev
        .sessions
        .iter()
        .zip(next.sessions.iter())
        .all(|(a, b)| same_track_meta(a, b))
}

#[cfg(windows)]
static SMTC_CLOCK_FALLBACK: std::sync::LazyLock<
    Mutex<std::collections::HashMap<String, (String, String, i64, bool, std::time::Instant)>>,
> = std::sync::LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

#[cfg(windows)]
static SMTC_SEEK_OVERRIDE: std::sync::LazyLock<
    Mutex<Option<(String, i64, f64, std::time::Instant)>>,
> = std::sync::LazyLock::new(|| Mutex::new(None));

#[cfg(windows)]
fn current_windows_filetime_ticks() -> i64 {
    const EPOCH_DIFF_TICKS: i64 = 116_444_736_000_000_000;
    let dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    (dur.as_secs() as i64) * 10_000_000 + (dur.subsec_nanos() as i64) / 100 + EPOCH_DIFF_TICKS
}

fn friendly_source_app(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("sutemi") {
        return "Sutemi Music".into();
    }
    if lower.contains("spotify") {
        return "Spotify".into();
    }
    if lower.contains("yandex") {
        return "Яндекс Музыка".into();
    }
    if lower.contains("chrome") {
        return "Chrome".into();
    }
    if lower.contains("msedge") || lower.contains("edge") {
        return "Edge".into();
    }
    if lower.contains("brave") {
        return "Brave".into();
    }
    if lower.contains("firefox") {
        return "Firefox".into();
    }
    if lower.contains("opera") {
        return "Opera".into();
    }
    if lower.contains("telegram") {
        return "Telegram".into();
    }
    if lower.contains("zunemusic") || lower.contains("mediaplayer") {
        return "Media Player".into();
    }
    if lower.contains("aimp") {
        return "AIMP".into();
    }
    if lower.contains("foobar") {
        return "foobar2000".into();
    }
    if lower.contains("vlc") {
        return "VLC".into();
    }
    let clean = raw
        .split('!')
        .next()
        .unwrap_or(raw)
        .rsplit('\\')
        .next()
        .unwrap_or(raw)
        .trim_end_matches(".exe")
        .trim_end_matches(".EXE");
    if clean.is_empty() {
        "Плеер".into()
    } else {
        clean.to_string()
    }
}

#[cfg(windows)]
fn wait_info_timeout(info: &windows::Foundation::IAsyncInfo, timeout_ms: u64) -> bool {
    use windows::Foundation::AsyncStatus;
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        match info.Status() {
            Ok(AsyncStatus::Started) => {
                if std::time::Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
            Ok(AsyncStatus::Completed) => return true,
            _ => return false,
        }
    }
}

#[cfg(windows)]
fn extract_dominant_hex(bytes: &[u8]) -> String {
    if let Ok(img) = image::load_from_memory(bytes) {
        let thumb = img
            .resize(16, 16, image::imageops::FilterType::Triangle)
            .to_rgb8();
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
fn read_smtc_session_info(
    session: &windows::Media::Control::GlobalSystemMediaTransportControlsSession,
    master_vol: u32,
) -> Option<SmtcMediaInfo> {
    use base64::Engine;
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus;
    use windows::Storage::Streams::DataReader;

    let props_op = session.TryGetMediaPropertiesAsync().ok()?;
    let props_info: IAsyncInfo = props_op.cast().ok()?;
    if !wait_info_timeout(&props_info, 900) {
        return None;
    }
    let props = props_op.GetResults().ok()?;
    let playback = session.GetPlaybackInfo().ok()?;
    let timeline = session.GetTimelineProperties().ok()?;

    let title = props.Title().ok()?.to_string();
    if title.trim().is_empty() {
        return None;
    }
    let artist = props.Artist().ok().map(|s| s.to_string()).unwrap_or_default();
    let album = props
        .AlbumTitle()
        .ok()
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());
    let raw_source = session
        .SourceAppUserModelId()
        .ok()
        .map(|s| s.to_string())
        .unwrap_or_else(|| "Media".into());
    let source_app = friendly_source_app(&raw_source);

    let cache_key = format!("{raw_source}|{title}|{artist}");
    let seq_now = COVER_CACHE_SEQ.fetch_add(1, Ordering::Relaxed);
    let cached = COVER_CACHE.lock().ok().and_then(|mut map| {
        if let Some(entry) = map.get_mut(&cache_key) {
            if !entry.cover_url.is_empty()
                || entry.fetched_at.elapsed() < std::time::Duration::from_millis(2500)
            {
                entry.last_used = seq_now;
                return Some((entry.cover_url.clone(), entry.accent_color.clone()));
            }
        }
        None
    });

    let (cover_url, accent_color) = if let Some((c, a)) = cached {
        (c, a)
    } else {
        let mut c_url = String::new();
        let mut acc = "#E11D64".to_string();
        let mut bytes_hash = 0u64;
        if let Ok(thumb_ref) = props.Thumbnail() {
            if let Ok(op) = thumb_ref.OpenReadAsync() {
                if let Ok(info) = op.cast::<IAsyncInfo>() {
                    if wait_info_timeout(&info, 900) {
                        if let Ok(stream) = op.GetResults() {
                            let size = stream.Size().unwrap_or(0) as u32;
                            if size > 0 && size < 4_000_000 {
                                if let Ok(input) = stream.GetInputStreamAt(0) {
                                    if let Ok(reader) = DataReader::CreateDataReader(&input) {
                                        if let Ok(load_op) = reader.LoadAsync(size) {
                                            if let Ok(load_info) = load_op.cast::<IAsyncInfo>() {
                                                if wait_info_timeout(&load_info, 900) {
                                                    let _ = load_op.GetResults();
                                                    let mut buf = vec![0u8; size as usize];
                                                    if reader.ReadBytes(&mut buf).is_ok() {
                                                        bytes_hash = hash_bytes_fnv1a(&buf);
                                                        let reused = COVER_CACHE
                                                            .lock()
                                                            .ok()
                                                            .and_then(|map| {
                                                                map.values()
                                                                    .find(|e| {
                                                                        e.bytes_hash == bytes_hash
                                                                            && !e.cover_url.is_empty()
                                                                    })
                                                                    .map(|e| {
                                                                        (
                                                                            e.cover_url.clone(),
                                                                            e.accent_color.clone(),
                                                                        )
                                                                    })
                                                            });
                                                        if let Some((rc, ra)) = reused {
                                                            c_url = rc;
                                                            acc = ra;
                                                        } else {
                                                            acc = extract_dominant_hex(&buf);
                                                            let b64 =
                                                                base64::engine::general_purpose::STANDARD
                                                                    .encode(&buf);
                                                            c_url = format!(
                                                                "data:image/png;base64,{b64}"
                                                            );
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
        }
        if let Ok(mut map) = COVER_CACHE.lock() {
            if map.len() >= 32 && !map.contains_key(&cache_key) {
                if let Some(oldest_k) = map
                    .iter()
                    .min_by_key(|(_, v)| v.last_used)
                    .map(|(k, _)| k.clone())
                {
                    map.remove(&oldest_k);
                }
            }
            map.insert(
                cache_key,
                CachedCoverEntry {
                    cover_url: c_url.clone(),
                    accent_color: acc.clone(),
                    bytes_hash,
                    last_used: seq_now,
                    fetched_at: std::time::Instant::now(),
                },
            );
        }
        (c_url, acc)
    };

    let is_playing = playback.PlaybackStatus().ok()
        == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);

    let start_ticks = timeline.StartTime().map(|d| d.Duration).unwrap_or(0).max(0);
    let end_ticks = timeline.EndTime().map(|d| d.Duration).unwrap_or(0).max(0);
    let max_seek_ticks = timeline.MaxSeekTime().map(|d| d.Duration).unwrap_or(0).max(0);
    let raw_pos_ticks = timeline.Position().map(|d| d.Duration).unwrap_or(0).max(0);
    let updated_ticks = timeline
        .LastUpdatedTime()
        .map(|dt| dt.UniversalTime)
        .unwrap_or(0);

    let effective_end_ticks = if end_ticks > start_ticks {
        end_ticks
    } else {
        max_seek_ticks
    };
    let duration_sec = ((effective_end_ticks - start_ticks).max(0) as f64) / 10_000_000.0;
    let base_pos_ticks = (raw_pos_ticks - start_ticks).max(0);
    let base_pos_sec = (base_pos_ticks as f64) / 10_000_000.0;

    // SMTC Timeline.Position is only a snapshot at LastUpdatedTime, so project live elapsed time while playing.
    const UNIX_EPOCH_FILETIME_TICKS: i64 = 116_444_736_000_000_000;
    let now_ticks = current_windows_filetime_ticks();

    let seek_override = SMTC_SEEK_OVERRIDE.lock().ok().and_then(|mut guard| {
        if let Some((ref ov_id, ov_issued_ft, ov_sec, ov_instant)) = *guard {
            if ov_instant.elapsed() >= std::time::Duration::from_millis(1400) {
                *guard = None;
            } else if ov_id == &raw_source {
                if updated_ticks <= ov_issued_ft {
                    let extra = if is_playing {
                        ov_instant.elapsed().as_secs_f64()
                    } else {
                        0.0
                    };
                    return Some((ov_sec + extra).max(0.0));
                }
                *guard = None;
            }
        }
        None
    });

    let raw_computed_sec = if let Some(ov_pos) = seek_override {
        ov_pos
    } else if !is_playing {
        if let Ok(mut map) = SMTC_CLOCK_FALLBACK.lock() {
            map.insert(
                raw_source.clone(),
                (
                    title.clone(),
                    artist.clone(),
                    raw_pos_ticks,
                    false,
                    std::time::Instant::now(),
                ),
            );
        }
        base_pos_sec
    } else if updated_ticks > UNIX_EPOCH_FILETIME_TICKS {
        let elapsed_sec = ((now_ticks - updated_ticks).max(0) as f64) / 10_000_000.0;
        base_pos_sec + elapsed_sec
    } else {
        // Fallback if a player leaves LastUpdatedTime unset (0): track elapsed locally since anchor changed.
        let elapsed_sec = SMTC_CLOCK_FALLBACK
            .lock()
            .ok()
            .map(|mut map| {
                let now_inst = std::time::Instant::now();
                let entry = map.entry(raw_source.clone()).or_insert_with(|| {
                    (
                        title.clone(),
                        artist.clone(),
                        raw_pos_ticks,
                        true,
                        now_inst,
                    )
                });
                if entry.0 != title || entry.1 != artist || entry.2 != raw_pos_ticks || !entry.3 {
                    *entry = (
                        title.clone(),
                        artist.clone(),
                        raw_pos_ticks,
                        true,
                        now_inst,
                    );
                    0.0
                } else {
                    entry.4.elapsed().as_secs_f64()
                }
            })
            .unwrap_or(0.0);
        base_pos_sec + elapsed_sec
    };

    let position_sec = if duration_sec > 0.0 {
        raw_computed_sec.clamp(0.0, duration_sec)
    } else {
        raw_computed_sec.max(0.0)
    };

    Some(SmtcMediaInfo {
        id: raw_source,
        source_app,
        title,
        artist,
        album,
        cover_url,
        accent_color,
        is_playing,
        position_sec,
        duration_sec,
        volume: master_vol,
    })
}

#[cfg(windows)]
pub fn find_sutemi_window_media(master_vol: u32) -> Option<SmtcMediaInfo> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
    };

    struct ScanHit {
        title: String,
        exe_name: String,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let mut title_buf = [0u16; 512];
        let len = GetWindowTextW(hwnd, &mut title_buf);
        if len <= 0 {
            return BOOL(1);
        }
        let win_title = String::from_utf16_lossy(&title_buf[..len as usize]);
        let title_lower = win_title.to_lowercase();

        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let mut exe_name = String::new();
        if pid != 0 {
            if let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut path_buf = [0u16; 260];
                let mut path_len = path_buf.len() as u32;
                if QueryFullProcessImageNameW(
                    hproc,
                    PROCESS_NAME_FORMAT(0),
                    PWSTR(path_buf.as_mut_ptr()),
                    &mut path_len,
                )
                .is_ok()
                    && path_len > 0
                {
                    let full = String::from_utf16_lossy(&path_buf[..path_len as usize]);
                    exe_name = std::path::Path::new(&full)
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_string();
                }
                let _ = CloseHandle(hproc);
            }
        }

        let exe_lower = exe_name.to_lowercase();
        let is_sutemi = exe_lower.contains("sutemi") || title_lower.contains("sutemi music") || title_lower.ends_with("sutemi");
        // Ignore browsers showing GitHub/web pages about Sutemi unless exe itself is Sutemi
        let is_browser = exe_lower.contains("chrome")
            || exe_lower.contains("msedge")
            || exe_lower.contains("brave")
            || exe_lower.contains("firefox")
            || exe_lower.contains("opera");
        if is_sutemi && (!is_browser || title_lower.contains("sutemi music")) {
            let hits = &mut *(lparam.0 as *mut Vec<ScanHit>);
            hits.push(ScanHit {
                title: win_title,
                exe_name,
            });
        }
        BOOL(1)
    }

    let mut hits: Vec<ScanHit> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(enum_cb), LPARAM(&mut hits as *mut _ as isize));
    }

    let hit = hits.into_iter().next()?;
    let mut cleaned = hit.title.trim().to_string();
    for suffix in [
        " - Sutemi Music",
        " — Sutemi Music",
        " | Sutemi Music",
        " - Sutemi",
        " — Sutemi",
        " | Sutemi",
    ] {
        if let Some(stripped) = cleaned.strip_suffix(suffix) {
            cleaned = stripped.trim().to_string();
        }
    }

    let bare_app = cleaned.eq_ignore_ascii_case("sutemi music")
        || cleaned.eq_ignore_ascii_case("sutemi")
        || cleaned.is_empty();

    let (title, artist, is_playing) = if bare_app {
        ("Sutemi Music".to_string(), "Плеер открыт".to_string(), false)
    } else if let Some((a, t)) = cleaned.split_once(" — ").or_else(|| cleaned.split_once(" - ")) {
        (t.trim().to_string(), a.trim().to_string(), true)
    } else {
        (cleaned, "Sutemi Music".to_string(), true)
    };

    Some(SmtcMediaInfo {
        id: format!("sutemi-win:{}", hit.exe_name),
        source_app: "Sutemi Music".to_string(),
        title,
        artist,
        album: None,
        cover_url: String::new(),
        accent_color: "#6E87FF".to_string(),
        is_playing,
        position_sec: 0.0,
        duration_sec: 0.0,
        volume: master_vol,
    })
}

#[cfg(not(windows))]
pub fn find_sutemi_window_media(_master_vol: u32) -> Option<SmtcMediaInfo> {
    None
}

#[cfg(windows)]
pub fn query_media_snapshot(
    preferred_id: Option<&str>,
    external_hub: &ExternalMediaHub,
) -> MediaSnapshotEnvelope {
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let master_vol = get_master_volume_pct().unwrap_or(62);
    let mut sessions: Vec<SmtcMediaInfo> = Vec::new();
    let mut current_id: Option<String> = None;

    if let Ok(mgr_op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() {
        if let Ok(mgr_info) = mgr_op.cast::<IAsyncInfo>() {
            if wait_info_timeout(&mgr_info, 1100) {
                if let Ok(manager) = mgr_op.GetResults() {
                    if let Ok(cur) = manager.GetCurrentSession() {
                        current_id = cur
                            .SourceAppUserModelId()
                            .ok()
                            .map(|s| s.to_string());
                    }
                    if let Ok(list) = manager.GetSessions() {
                        let count = list.Size().unwrap_or(0).min(12);
                        for idx in 0..count {
                            if let Ok(sess) = list.GetAt(idx) {
                                if let Some(info) = read_smtc_session_info(&sess, master_vol) {
                                    sessions.push(info);
                                }
                            }
                        }
                    }
                    if sessions.is_empty() {
                        if let Ok(cur) = manager.GetCurrentSession() {
                            if let Some(info) = read_smtc_session_info(&cur, master_vol) {
                                sessions.push(info);
                            }
                        }
                    }
                }
            }
        }
    }

    if let Some(ext) = external_hub.get_fresh() {
        if !sessions.iter().any(|s| s.id == ext.id) {
            sessions.push(ext);
        }
    } else if let Some(sutemi) = find_sutemi_window_media(master_vol) {
        if !sessions
            .iter()
            .any(|s| s.source_app.to_lowercase().contains("sutemi"))
        {
            sessions.push(sutemi);
        }
    }

    let active = if let Some(pref) = preferred_id {
        sessions.iter().find(|s| s.id == pref).cloned()
    } else {
        None
    }
    .or_else(|| sessions.iter().find(|s| s.is_playing).cloned())
    .or_else(|| {
        current_id
            .as_ref()
            .and_then(|cid| sessions.iter().find(|s| &s.id == cid).cloned())
    })
    .or_else(|| sessions.first().cloned());

    MediaSnapshotEnvelope { active, sessions }
}

#[cfg(windows)]
pub fn start_smtc_event_listener(notify: Arc<tokio::sync::Notify>) {
    let _ = std::thread::Builder::new()
        .name("smtc-events".into())
        .spawn(move || {
            use windows::core::Interface;
            use windows::Foundation::{IAsyncInfo, TypedEventHandler};
            use windows::Media::Control::{
                GlobalSystemMediaTransportControlsSession,
                GlobalSystemMediaTransportControlsSessionManager,
            };
            use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }

            let mut manager_opt = None;
            for _ in 0..8 {
                if let Ok(mgr_op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() {
                    if let Ok(mgr_info) = mgr_op.cast::<IAsyncInfo>() {
                        if wait_info_timeout(&mgr_info, 1500) {
                            if let Ok(mgr) = mgr_op.GetResults() {
                                manager_opt = Some(mgr);
                                break;
                            }
                        }
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(1200));
            }
            let Some(manager) = manager_opt else {
                return;
            };

            let worker_thread = std::thread::current();
            let rebind_needed = Arc::new(AtomicBool::new(true));

            let rebind_cur = rebind_needed.clone();
            let thr_cur = worker_thread.clone();
            let n_cur = notify.clone();
            let _tok_cur = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
                rebind_cur.store(true, Ordering::Release);
                thr_cur.unpark();
                n_cur.notify_one();
                Ok(())
            }));

            let rebind_sess = rebind_needed.clone();
            let thr_sess = worker_thread.clone();
            let n_sess = notify.clone();
            let _tok_sess = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
                rebind_sess.store(true, Ordering::Release);
                thr_sess.unpark();
                n_sess.notify_one();
                Ok(())
            }));

            let mut attached: Vec<(
                GlobalSystemMediaTransportControlsSession,
                Option<_>,
                Option<_>,
                Option<_>,
            )> = Vec::new();

            loop {
                while !rebind_needed.swap(false, Ordering::AcqRel) {
                    std::thread::park_timeout(std::time::Duration::from_secs(30));
                }

                for (sess, t_m, t_p, t_t) in attached.drain(..) {
                    if let Some(tok) = t_m {
                        let _ = sess.RemoveMediaPropertiesChanged(tok);
                    }
                    if let Some(tok) = t_p {
                        let _ = sess.RemovePlaybackInfoChanged(tok);
                    }
                    if let Some(tok) = t_t {
                        let _ = sess.RemoveTimelinePropertiesChanged(tok);
                    }
                }

                if let Ok(list) = manager.GetSessions() {
                    let count = list.Size().unwrap_or(0).min(12);
                    for idx in 0..count {
                        if let Ok(sess) = list.GetAt(idx) {
                            let n1 = notify.clone();
                            let t_m = sess
                                .MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
                                    n1.notify_one();
                                    Ok(())
                                }))
                                .ok();
                            let n2 = notify.clone();
                            let t_p = sess
                                .PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
                                    n2.notify_one();
                                    Ok(())
                                }))
                                .ok();
                            let n3 = notify.clone();
                            let t_t = sess
                                .TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
                                    n3.notify_one();
                                    Ok(())
                                }))
                                .ok();
                            attached.push((sess, t_m, t_p, t_t));
                        }
                    }
                }
                notify.notify_one();
            }
        });
}

#[cfg(not(windows))]
pub fn query_media_snapshot(
    _preferred_id: Option<&str>,
    external_hub: &ExternalMediaHub,
) -> MediaSnapshotEnvelope {
    if let Some(ext) = external_hub.get_fresh() {
        return MediaSnapshotEnvelope {
            active: Some(ext.clone()),
            sessions: vec![ext],
        };
    }
    MediaSnapshotEnvelope::default()
}

#[cfg(not(windows))]
pub fn start_smtc_event_listener(_notify: Arc<tokio::sync::Notify>) {}

#[cfg(windows)]
fn send_media_key_win32(command: &str) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
        KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
        VK_MEDIA_PREV_TRACK,
    };

    let vk = match command {
        "play_pause" => VK_MEDIA_PLAY_PAUSE.0,
        "next" => VK_MEDIA_NEXT_TRACK.0,
        "prev" => VK_MEDIA_PREV_TRACK.0,
        _ => return,
    };

    let make = |flags: u32| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: 0,
                dwFlags: KEYBD_EVENT_FLAGS(flags),
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [make(0), make(KEYEVENTF_KEYUP.0)];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(windows)]
pub fn send_smtc_command(
    command: &str,
    position_sec: Option<f64>,
    preferred_id: Option<&str>,
    external_hub: &ExternalMediaHub,
) -> Result<(), String> {
    use windows::core::Interface;
    use windows::Foundation::IAsyncInfo;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    // If preferred session is explicitly external/Sutemi, route there first
    if preferred_id.map(|id| id.starts_with("external:") || id.starts_with("sutemi-win:")).unwrap_or(false) {
        external_hub.push_command(command, position_sec);
        if preferred_id.map(|id| id.starts_with("sutemi-win:")).unwrap_or(false) {
            send_media_key_win32(command);
        }
        return Ok(());
    }

    if let Ok(mgr_op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() {
        if let Ok(mgr_info) = mgr_op.cast::<IAsyncInfo>() {
            if wait_info_timeout(&mgr_info, 1100) {
                if let Ok(manager) = mgr_op.GetResults() {
                    let mut target = None;
                    if let Ok(list) = manager.GetSessions() {
                        let count = list.Size().unwrap_or(0).min(12);
                        if let Some(pref) = preferred_id {
                            for i in 0..count {
                                if let Ok(s) = list.GetAt(i) {
                                    if s.SourceAppUserModelId().ok().map(|x| x.to_string()).as_deref() == Some(pref) {
                                        target = Some(s);
                                        break;
                                    }
                                }
                            }
                        }
                        if target.is_none() {
                            for i in 0..count {
                                if let Ok(s) = list.GetAt(i) {
                                    if s.GetPlaybackInfo()
                                        .ok()
                                        .and_then(|p| p.PlaybackStatus().ok())
                                        == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
                                    {
                                        target = Some(s);
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    let session = target.or_else(|| manager.GetCurrentSession().ok());
                    if let Some(session) = session {
                        match command {
                            "play_pause" => {
                                if let Ok(op) = session.TryTogglePlayPauseAsync() {
                                    if let Ok(info) = op.cast::<IAsyncInfo>() {
                                        let _ = wait_info_timeout(&info, 900);
                                        let _ = op.GetResults();
                                    }
                                }
                            }
                            "next" => {
                                if let Ok(mut g) = SMTC_SEEK_OVERRIDE.lock() {
                                    *g = None;
                                }
                                if let Ok(op) = session.TrySkipNextAsync() {
                                    if let Ok(info) = op.cast::<IAsyncInfo>() {
                                        let _ = wait_info_timeout(&info, 900);
                                        let _ = op.GetResults();
                                    }
                                }
                            }
                            "prev" => {
                                if let Ok(mut g) = SMTC_SEEK_OVERRIDE.lock() {
                                    *g = None;
                                }
                                if let Ok(op) = session.TrySkipPreviousAsync() {
                                    if let Ok(info) = op.cast::<IAsyncInfo>() {
                                        let _ = wait_info_timeout(&info, 900);
                                        let _ = op.GetResults();
                                    }
                                }
                            }
                            "seek" => {
                                if let Some(sec) = position_sec {
                                    let clamped = sec.max(0.0);
                                    let sess_id = session
                                        .SourceAppUserModelId()
                                        .ok()
                                        .map(|s| s.to_string())
                                        .unwrap_or_default();
                                    let issued_ft = current_windows_filetime_ticks();
                                    let start_offset = session
                                        .GetTimelineProperties()
                                        .ok()
                                        .and_then(|t| t.StartTime().ok())
                                        .map(|d| d.Duration.max(0))
                                        .unwrap_or(0);
                                    let ticks = start_offset + (clamped * 10_000_000.0) as i64;
                                    if let Ok(op) = session.TryChangePlaybackPositionAsync(ticks) {
                                        if let Ok(info) = op.cast::<IAsyncInfo>() {
                                            let _ = wait_info_timeout(&info, 900);
                                            let _ = op.GetResults();
                                        }
                                    }
                                    if !sess_id.is_empty() {
                                        if let Ok(mut map) = SMTC_CLOCK_FALLBACK.lock() {
                                            map.remove(&sess_id);
                                        }
                                        if let Ok(mut g) = SMTC_SEEK_OVERRIDE.lock() {
                                            *g = Some((sess_id, issued_ft, clamped, std::time::Instant::now()));
                                        }
                                    }
                                }
                            }
                            _ => {}
                        }
                        return Ok(());
                    }
                }
            }
        }
    }

    // Fallback: forward to external HTTP player hub + Windows media keys
    external_hub.push_command(command, position_sec);
    if external_hub.get_fresh().is_none() {
        send_media_key_win32(command);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn send_smtc_command(
    command: &str,
    position_sec: Option<f64>,
    _preferred_id: Option<&str>,
    external_hub: &ExternalMediaHub,
) -> Result<(), String> {
    external_hub.push_command(command, position_sec);
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSessionInfo {
    pub pid: u32,
    pub name: String,
    pub volume: u32,
    pub muted: bool,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveAudioSnapshot {
    pub master_volume: u32,
    pub muted: bool,
    pub mic_muted: bool,
    pub active_device_id: String,
    pub devices: Vec<AudioDeviceInfo>,
    pub sessions: Vec<AudioSessionInfo>,
    pub input_devices: Vec<InputDeviceInfo>,
    pub selected_input_id: String,
}

#[cfg(windows)]
fn read_mmdevice_id_and_name(device: &windows::Win32::Media::Audio::IMMDevice) -> (String, String) {
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::System::Com::StructuredStorage::PropVariantClear;
    use windows::Win32::System::Com::{CoTaskMemFree, STGM_READ};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;

    let id = unsafe {
        match device.GetId() {
            Ok(pwstr) => {
                let s = pwstr.to_string().unwrap_or_default();
                CoTaskMemFree(Some(pwstr.0 as *const std::ffi::c_void));
                s
            }
            Err(_) => String::new(),
        }
    };

    let name = unsafe {
        if let Ok(store) = device.OpenPropertyStore(STGM_READ) {
            let store: IPropertyStore = store;
            if let Ok(mut pv) = store.GetValue(&PKEY_Device_FriendlyName) {
                let s = pv.to_string();
                let _ = PropVariantClear(&mut pv);
                if !s.trim().is_empty() {
                    s
                } else {
                    "Аудиоустройство".to_string()
                }
            } else {
                "Аудиоустройство".to_string()
            }
        } else {
            "Аудиоустройство".to_string()
        }
    };

    (id, name)
}

#[cfg(windows)]
fn classify_render_kind(name: &str) -> String {
    let low = name.to_lowercase();
    if low.contains("headphone")
        || low.contains("headset")
        || low.contains("науш")
        || low.contains("гарнитур")
        || low.contains("airpods")
        || low.contains("buds")
        || low.contains("wh-")
        || low.contains("sony")
        || low.contains("hyperx")
    {
        "headphones".to_string()
    } else if low.contains("hdmi")
        || low.contains("displayport")
        || low.contains("monitor")
        || low.contains("nvidia high definition")
        || low.contains("amd high definition")
    {
        "monitor".to_string()
    } else {
        "speakers".to_string()
    }
}

#[cfg(windows)]
fn process_name_for_pid(pid: u32) -> (String, String) {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    let mut raw_exe = String::new();
    unsafe {
        if let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut buf = [0u16; 260];
            let mut len = buf.len() as u32;
            if QueryFullProcessImageNameW(
                hproc,
                PROCESS_NAME_FORMAT(0),
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok()
                && len > 0
            {
                raw_exe = String::from_utf16_lossy(&buf[..len as usize]);
            }
            let _ = CloseHandle(hproc);
        }
    }

    let friendly = friendly_source_app(&raw_exe);
    let low = friendly.to_lowercase();
    let icon = if low.contains("chrome")
        || low.contains("edge")
        || low.contains("brave")
        || low.contains("firefox")
        || low.contains("opera")
    {
        "globe"
    } else if low.contains("telegram") {
        "send"
    } else if low.contains("discord") {
        "headphones"
    } else {
        "music"
    }
    .to_string();

    (friendly, icon)
}

#[cfg(windows)]
pub fn get_master_volume_pct() -> Result<u32, String> {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let endpoint: IAudioEndpointVolume =
            device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let scalar = endpoint
            .GetMasterVolumeLevelScalar()
            .map_err(|e| e.to_string())?;
        Ok((scalar * 100.0).round() as u32)
    }
}

#[cfg(windows)]
pub fn set_master_volume_pct(pct: u32) -> Result<(), String> {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let endpoint: IAudioEndpointVolume =
            device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let level = (pct.min(100) as f32) / 100.0;
        endpoint
            .SetMasterVolumeLevelScalar(level, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(windows)]
pub fn set_master_mute(muted: bool) -> Result<(), String> {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let endpoint: IAudioEndpointVolume =
            device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        endpoint
            .SetMute(muted, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(windows)]
pub fn set_mic_mute(muted: bool, device_id: Option<&str>) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eCommunications, eConsole, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = if let Some(id) = device_id.filter(|s| !s.trim().is_empty()) {
            let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
            enumerator
                .GetDevice(PCWSTR(wide.as_ptr()))
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eCommunications))
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eConsole))
                .map_err(|e| e.to_string())?
        } else {
            enumerator
                .GetDefaultAudioEndpoint(eCapture, eCommunications)
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eConsole))
                .map_err(|e| e.to_string())?
        };
        let endpoint: IAudioEndpointVolume =
            device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        endpoint
            .SetMute(muted, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(windows)]
pub fn set_default_audio_endpoint(device_id: &str) -> Result<(), String> {
    use windows::core::{GUID, HRESULT, PCWSTR};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    const CLSID_POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    #[windows::core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: windows::core::IUnknown {
        fn GetMixFormat(&self, wszdeviceid: PCWSTR, ppwaveformat: *mut *mut std::ffi::c_void) -> HRESULT;
        fn GetDeviceFormat(&self, wszdeviceid: PCWSTR, bdefault: i32, ppwaveformat: *mut *mut std::ffi::c_void) -> HRESULT;
        fn ResetDeviceFormat(&self, wszdeviceid: PCWSTR) -> HRESULT;
        fn SetDeviceFormat(&self, wszdeviceid: PCWSTR, pwfex: *const std::ffi::c_void, pformat: *const std::ffi::c_void) -> HRESULT;
        fn GetProcessingPeriod(&self, wszdeviceid: PCWSTR, bdefault: i32, p1: *mut i64, p2: *mut i64) -> HRESULT;
        fn SetProcessingPeriod(&self, wszdeviceid: PCWSTR, p1: *const i64) -> HRESULT;
        fn GetShareMode(&self, wszdeviceid: PCWSTR, pmode: *mut std::ffi::c_void) -> HRESULT;
        fn SetShareMode(&self, wszdeviceid: PCWSTR, pmode: *const std::ffi::c_void) -> HRESULT;
        fn GetPropertyValue(&self, wszdeviceid: PCWSTR, key: *const std::ffi::c_void, pv: *mut std::ffi::c_void) -> HRESULT;
        fn SetPropertyValue(&self, wszdeviceid: PCWSTR, key: *const std::ffi::c_void, pv: *const std::ffi::c_void) -> HRESULT;
        fn SetDefaultEndpoint(&self, wszdeviceid: PCWSTR, erole: u32) -> HRESULT;
        fn SetEndpointVisibility(&self, wszdeviceid: PCWSTR, bvisible: i32) -> HRESULT;
    }

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let policy: IPolicyConfig = CoCreateInstance(&CLSID_POLICY_CONFIG_CLIENT, None, CLSCTX_ALL)
            .map_err(|e| e.to_string())?;
        let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();
        let pcw = PCWSTR(wide.as_ptr());
        policy.SetDefaultEndpoint(pcw, 0).ok().map_err(|e| e.to_string())?;
        policy.SetDefaultEndpoint(pcw, 1).ok().map_err(|e| e.to_string())?;
        policy.SetDefaultEndpoint(pcw, 2).ok().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(windows)]
pub fn set_audio_session_volume(pid: u32, volume_pct: u32, muted: Option<bool>) -> Result<(), String> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
        ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| e.to_string())?;
        let mgr: IAudioSessionManager2 =
            device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let sess_enum = mgr.GetSessionEnumerator().map_err(|e| e.to_string())?;
        let count = sess_enum.GetCount().unwrap_or(0);
        let level = (volume_pct.min(100) as f32) / 100.0;

        for i in 0..count {
            if let Ok(ctrl) = sess_enum.GetSession(i) {
                if let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() {
                    if ctrl2.GetProcessId().ok() == Some(pid) {
                        if let Ok(simple) = ctrl.cast::<ISimpleAudioVolume>() {
                            let _ = simple.SetMasterVolume(level, std::ptr::null());
                            if let Some(m) = muted {
                                let _ = simple.SetMute(m, std::ptr::null());
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(windows)]
pub fn read_live_audio_snapshot() -> LiveAudioSnapshot {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eCommunications, eConsole, eMultimedia, eRender, AudioSessionStateExpired,
        IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    let mut snapshot = LiveAudioSnapshot {
        master_volume: 62,
        muted: false,
        mic_muted: false,
        active_device_id: String::new(),
        devices: Vec::new(),
        sessions: Vec::new(),
        input_devices: Vec::new(),
        selected_input_id: String::new(),
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(enumerator) =
            CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
        else {
            return snapshot;
        };

        if let Ok(def_out) = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia) {
            let (def_id, _) = read_mmdevice_id_and_name(&def_out);
            snapshot.active_device_id = def_id;
            if let Ok(ep) = def_out.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                if let Ok(s) = ep.GetMasterVolumeLevelScalar() {
                    snapshot.master_volume = (s * 100.0).round() as u32;
                }
                if let Ok(m) = ep.GetMute() {
                    snapshot.muted = m.as_bool();
                }
            }

            if let Ok(mgr) = def_out.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) {
                if let Ok(sess_enum) = mgr.GetSessionEnumerator() {
                    let count = sess_enum.GetCount().unwrap_or(0).min(24);
                    let mut seen_pids = std::collections::HashSet::new();
                    for i in 0..count {
                        if let Ok(ctrl) = sess_enum.GetSession(i) {
                            if ctrl.GetState().ok() == Some(AudioSessionStateExpired) {
                                continue;
                            }
                            if let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() {
                                let pid = ctrl2.GetProcessId().unwrap_or(0);
                                if pid == 0 || !seen_pids.insert(pid) {
                                    continue;
                                }
                                if let Ok(simple) = ctrl.cast::<ISimpleAudioVolume>() {
                                    let vol = simple
                                        .GetMasterVolume()
                                        .map(|v| (v * 100.0).round() as u32)
                                        .unwrap_or(100);
                                    let muted = simple
                                        .GetMute()
                                        .map(|b| b.as_bool())
                                        .unwrap_or(false);
                                    let (name, icon) = process_name_for_pid(pid);
                                    snapshot.sessions.push(AudioSessionInfo {
                                        pid,
                                        name,
                                        volume: vol,
                                        muted,
                                        icon,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        if let Ok(col) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
            let count = col.GetCount().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = col.Item(i) {
                    let (id, name) = read_mmdevice_id_and_name(&dev);
                    if id.is_empty() {
                        continue;
                    }
                    let is_def = id == snapshot.active_device_id;
                    let kind = classify_render_kind(&name);
                    snapshot.devices.push(AudioDeviceInfo {
                        id,
                        name,
                        kind,
                        is_default: is_def,
                    });
                }
            }
        }

        if let Ok(def_in) = enumerator
            .GetDefaultAudioEndpoint(eCapture, eCommunications)
            .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eConsole))
        {
            let (def_in_id, _) = read_mmdevice_id_and_name(&def_in);
            snapshot.selected_input_id = def_in_id;
            if let Ok(ep) = def_in.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                if let Ok(m) = ep.GetMute() {
                    snapshot.mic_muted = m.as_bool();
                }
            }
        }

        if let Ok(col_in) = enumerator.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE) {
            let count = col_in.GetCount().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = col_in.Item(i) {
                    let (id, name) = read_mmdevice_id_and_name(&dev);
                    if id.is_empty() {
                        continue;
                    }
                    let is_def = id == snapshot.selected_input_id;
                    snapshot.input_devices.push(InputDeviceInfo {
                        id,
                        name,
                        is_default: is_def,
                    });
                }
            }
        }
    }

    snapshot
}

#[cfg(not(windows))]
pub fn get_master_volume_pct() -> Result<u32, String> {
    Ok(62)
}
#[cfg(not(windows))]
pub fn set_master_volume_pct(_pct: u32) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn set_master_mute(_muted: bool) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn set_mic_mute(_muted: bool, _device_id: Option<&str>) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn set_default_audio_endpoint(_device_id: &str) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn set_audio_session_volume(_pid: u32, _volume_pct: u32, _muted: Option<bool>) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn read_live_audio_snapshot() -> LiveAudioSnapshot {
    LiveAudioSnapshot {
        master_volume: 62,
        muted: false,
        mic_muted: false,
        active_device_id: "dev-speakers".into(),
        devices: vec![],
        sessions: vec![],
        input_devices: vec![],
        selected_input_id: "mic-1".into(),
    }
}

