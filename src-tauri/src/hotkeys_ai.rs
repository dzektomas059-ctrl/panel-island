use crate::storage::WeatherCityRecord;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

static WEATHER_CACHE: std::sync::LazyLock<Mutex<HashMap<String, (i64, Value)>>> =
    std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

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
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", target])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = target;
    Ok(())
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
