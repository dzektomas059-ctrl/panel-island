use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardRecord {
    pub id: String,
    pub kind: String,
    pub content: String,
    pub preview_text: String,
    pub image_url: Option<String>,
    pub file_path: Option<String>,
    pub color_hex: Option<String>,
    pub source_app: String,
    pub pinned: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfRecord {
    pub id: String,
    pub name: String,
    pub size_bytes: i64,
    pub mime_type: String,
    pub ext: String,
    pub source: String,
    pub stored_path: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFolderRecord {
    pub id: String,
    pub name: String,
    pub content_html: String,
    pub tasks_json: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderRecord {
    pub id: String,
    pub text: String,
    pub due_at: i64,
    pub repeat_rule: String,
    pub completed: bool,
    pub snoozed_until: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutRecord {
    pub id: String,
    pub name: String,
    pub target: String,
    pub kind: String,
    pub icon_key: String,
    pub hotkey: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherCityRecord {
    pub id: String,
    pub name: String,
    pub country: String,
    pub lat: f64,
    pub lon: f64,
}

pub struct AppStorage {
    pub conn: Mutex<Connection>,
    pub data_dir: PathBuf,
}

pub fn resolve_data_dir() -> PathBuf {
    let primary = std::env::var("LOCALAPPDATA")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| PathBuf::from(s).join("Island"));
    if let Some(dir) = primary {
        if std::fs::create_dir_all(&dir).is_ok() {
            return dir;
        }
    }
    let fallback = std::env::temp_dir().join("Island");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

pub fn log_diag(msg: &str) {
    use std::io::Write;
    let path = resolve_data_dir().join("island.log");
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
        let _ = writeln!(file, "[{ts}] {msg}");
    }
}

impl AppStorage {
    pub fn open() -> Result<Self, String> {
        let candidates = [
            std::env::var("LOCALAPPDATA")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .map(|s| PathBuf::from(s).join("Island")),
            Some(std::env::temp_dir().join("Island")),
            Some(PathBuf::from(".").join("IslandData")),
        ];

        let mut last_err = String::from("No writable storage directory");
        let mut opened: Option<(PathBuf, Connection)> = None;
        for cand in candidates.into_iter().flatten() {
            if let Err(e) = std::fs::create_dir_all(cand.join("clipboard")) {
                last_err = e.to_string();
                continue;
            }
            if let Err(e) = std::fs::create_dir_all(cand.join("shelf")) {
                last_err = e.to_string();
                continue;
            }
            if let Err(e) = std::fs::create_dir_all(cand.join("captures")) {
                last_err = e.to_string();
                continue;
            }
            match Connection::open(cand.join("island.db")) {
                Ok(conn) => {
                    opened = Some((cand, conn));
                    break;
                }
                Err(e) => {
                    last_err = e.to_string();
                }
            }
        }

        let (base, conn) = opened.ok_or(last_err)?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS kv_store (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS clipboard_items (
              id TEXT PRIMARY KEY,
              kind TEXT NOT NULL,
              content TEXT NOT NULL,
              preview_text TEXT NOT NULL,
              image_url TEXT,
              file_path TEXT,
              color_hex TEXT,
              source_app TEXT NOT NULL,
              pinned INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS shelf_items (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              size_bytes INTEGER NOT NULL,
              mime_type TEXT NOT NULL,
              ext TEXT NOT NULL,
              source TEXT NOT NULL,
              stored_path TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS note_folders (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              content_html TEXT NOT NULL,
              tasks_json TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS reminders (
              id TEXT PRIMARY KEY,
              text TEXT NOT NULL,
              due_at INTEGER NOT NULL,
              repeat_rule TEXT NOT NULL,
              completed INTEGER NOT NULL DEFAULT 0,
              snoozed_until INTEGER
            );
            CREATE TABLE IF NOT EXISTS chat_threads (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              messages_json TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS launcher_shortcuts (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              target TEXT NOT NULL,
              kind TEXT NOT NULL,
              icon_key TEXT NOT NULL,
              hotkey TEXT
            );
            CREATE TABLE IF NOT EXISTS weather_cities (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              country TEXT NOT NULL,
              lat REAL NOT NULL,
              lon REAL NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;

        // Seed default Moscow city if weather_cities is empty
        let city_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM weather_cities", [], |r| r.get(0))
            .unwrap_or(0);
        if city_count == 0 {
            let _ = conn.execute(
                "INSERT INTO weather_cities (id, name, country, lat, lon) VALUES (?1, ?2, ?3, ?4, ?5)",
                params!["city-moscow", "Москва", "RU", 55.7558_f64, 37.6173_f64],
            );
        }

        Ok(Self {
            conn: Mutex::new(conn),
            data_dir: base,
        })
    }

    pub fn get_kv(&self, key: &str) -> Option<String> {
        let guard = self.conn.lock().ok()?;
        guard
            .query_row("SELECT value FROM kv_store WHERE key = ?1", params![key], |r| r.get(0))
            .ok()
    }

    pub fn set_kv(&self, key: &str, value: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT INTO kv_store (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_kv(&self, key: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute("DELETE FROM kv_store WHERE key = ?1", params![key])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn insert_clipboard(&self, item: &ClipboardRecord) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT OR REPLACE INTO clipboard_items (id, kind, content, preview_text, image_url, file_path, color_hex, source_app, pinned, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    item.id,
                    item.kind,
                    item.content,
                    item.preview_text,
                    item.image_url,
                    item.file_path,
                    item.color_hex,
                    item.source_app,
                    if item.pinned { 1 } else { 0 },
                    item.created_at
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_clipboard(&self, limit: i64) -> Vec<ClipboardRecord> {
        let Ok(guard) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = guard.prepare(
            "SELECT id, kind, content, preview_text, image_url, file_path, color_hex, source_app, pinned, created_at
             FROM clipboard_items ORDER BY pinned DESC, created_at DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map(params![limit], |r| {
            Ok(ClipboardRecord {
                id: r.get(0)?,
                kind: r.get(1)?,
                content: r.get(2)?,
                preview_text: r.get(3)?,
                image_url: r.get(4)?,
                file_path: r.get(5)?,
                color_hex: r.get(6)?,
                source_app: r.get(7)?,
                pinned: r.get::<_, i64>(8)? != 0,
                created_at: r.get(9)?,
            })
        }) else {
            return vec![];
        };
        rows.filter_map(|r| r.ok()).collect()
    }

    pub fn set_clipboard_pinned(&self, id: &str, pinned: bool) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "UPDATE clipboard_items SET pinned = ?1 WHERE id = ?2",
                params![if pinned { 1 } else { 0 }, id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_clipboard(&self, id: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        if id == "unpinned" {
            guard
                .execute("DELETE FROM clipboard_items WHERE pinned = 0", [])
                .map_err(|e| e.to_string())?;
        } else {
            guard
                .execute("DELETE FROM clipboard_items WHERE id = ?1", params![id])
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn insert_shelf_item(&self, item: &ShelfRecord) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT OR REPLACE INTO shelf_items (id, name, size_bytes, mime_type, ext, source, stored_path, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item.id,
                    item.name,
                    item.size_bytes,
                    item.mime_type,
                    item.ext,
                    item.source,
                    item.stored_path,
                    item.created_at
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_shelf_items(&self) -> Vec<ShelfRecord> {
        let Ok(guard) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = guard.prepare(
            "SELECT id, name, size_bytes, mime_type, ext, source, stored_path, created_at
             FROM shelf_items ORDER BY created_at DESC",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |r| {
            Ok(ShelfRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                size_bytes: r.get(2)?,
                mime_type: r.get(3)?,
                ext: r.get(4)?,
                source: r.get(5)?,
                stored_path: r.get(6)?,
                created_at: r.get(7)?,
            })
        }) else {
            return vec![];
        };
        rows.filter_map(|r| r.ok()).collect()
    }

    pub fn get_shelf_item(&self, id: &str) -> Option<ShelfRecord> {
        let guard = self.conn.lock().ok()?;
        guard
            .query_row(
                "SELECT id, name, size_bytes, mime_type, ext, source, stored_path, created_at FROM shelf_items WHERE id = ?1",
                params![id],
                |r| {
                    Ok(ShelfRecord {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        size_bytes: r.get(2)?,
                        mime_type: r.get(3)?,
                        ext: r.get(4)?,
                        source: r.get(5)?,
                        stored_path: r.get(6)?,
                        created_at: r.get(7)?,
                    })
                },
            )
            .ok()
    }

    pub fn delete_shelf_item(&self, id: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        if id == "all" {
            if let Ok(mut stmt) = guard.prepare("SELECT stored_path FROM shelf_items") {
                if let Ok(paths) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                    for p in paths.flatten() {
                        let _ = std::fs::remove_file(p);
                    }
                }
            }
            guard
                .execute("DELETE FROM shelf_items", [])
                .map_err(|e| e.to_string())?;
        } else {
            if let Ok(path) = guard.query_row(
                "SELECT stored_path FROM shelf_items WHERE id = ?1",
                params![id],
                |r| r.get::<_, String>(0),
            ) {
                let _ = std::fs::remove_file(path);
            }
            guard
                .execute("DELETE FROM shelf_items WHERE id = ?1", params![id])
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn list_weather_cities(&self) -> Vec<WeatherCityRecord> {
        let Ok(guard) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = guard.prepare("SELECT id, name, country, lat, lon FROM weather_cities") else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |r| {
            Ok(WeatherCityRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                country: r.get(2)?,
                lat: r.get(3)?,
                lon: r.get(4)?,
            })
        }) else {
            return vec![];
        };
        rows.filter_map(|r| r.ok()).collect()
    }

    pub fn upsert_weather_city(&self, city: &WeatherCityRecord) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT OR REPLACE INTO weather_cities (id, name, country, lat, lon) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![city.id, city.name, city.country, city.lat, city.lon],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_weather_city(&self, id: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute("DELETE FROM weather_cities WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_chat_threads(&self) -> Vec<serde_json::Value> {
        let Ok(guard) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = guard.prepare(
            "SELECT id, title, messages_json, updated_at FROM chat_threads ORDER BY updated_at DESC",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |r| {
            let id: String = r.get(0)?;
            let title: String = r.get(1)?;
            let msgs_raw: String = r.get(2)?;
            let updated_at: i64 = r.get(3)?;
            let messages: serde_json::Value =
                serde_json::from_str(&msgs_raw).unwrap_or_else(|_| serde_json::json!([]));
            Ok(serde_json::json!({
                "id": id,
                "title": title,
                "messages": messages,
                "updatedAt": updated_at
            }))
        }) else {
            return vec![];
        };
        rows.filter_map(|r| r.ok()).collect()
    }

    pub fn upsert_chat_thread(&self, id: &str, title: &str, messages_json: &str, updated_at: i64) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT INTO chat_threads (id, title, messages_json, updated_at) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, messages_json = excluded.messages_json, updated_at = excluded.updated_at",
                params![id, title, messages_json, updated_at],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
