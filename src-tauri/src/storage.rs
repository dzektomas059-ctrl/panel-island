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

pub struct AppStorage {
    pub conn: Mutex<Connection>,
    pub data_dir: PathBuf,
}

impl AppStorage {
    pub fn open() -> Result<Self, String> {
        let base = std::env::var("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("Island");
        std::fs::create_dir_all(base.join("clipboard")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(base.join("shelf")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(base.join("captures")).map_err(|e| e.to_string())?;

        let conn = Connection::open(base.join("island.db")).map_err(|e| e.to_string())?;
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
        guard
            .execute("DELETE FROM clipboard_items WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
