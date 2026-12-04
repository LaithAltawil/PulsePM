pub mod repo;

use anyhow::{Context, Result};
use chrono::Utc;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::models::{BackupInfo, ProjectTemplate};

pub const SCHEMA_SQL: &str = include_str!("schema.sql");
pub const DEFAULT_TEMPLATES_JSON: &str = include_str!("../../config/templates/templates.json");

pub struct Database {
    conn: Mutex<Connection>,
    db_path: Option<PathBuf>,
    backup_dir_override: Option<PathBuf>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        Self::open_with_backup_dir(path, None)
    }

    pub fn open_with_backup_dir(path: &Path, backup_dir: Option<PathBuf>) -> Result<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .with_context(|| format!("Failed to create db dir: {}", parent.display()))?;
            }
        }
        let conn = Connection::open(path)
            .with_context(|| format!("Failed to open SQLite db: {}", path.display()))?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: Some(path.to_path_buf()),
            backup_dir_override: backup_dir.filter(|p| !p.as_os_str().is_empty()),
        };
        db.init()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: None,
            backup_dir_override: None,
        };
        db.init()?;
        Ok(db)
    }

    fn init(&self) -> Result<()> {
        {
            let conn = self.conn.lock().expect("db mutex poisoned");
            conn.execute_batch(SCHEMA_SQL)?;
            Self::migrate_columns(&conn)?;
        }
        self.seed_default_templates()?;
        Ok(())
    }

    fn migrate_columns(conn: &Connection) -> Result<()> {
        let project_cols: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA table_info(projects)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols
        };
        if !project_cols.iter().any(|c| c == "wip_limits_json") {
            conn.execute(
                "ALTER TABLE projects ADD COLUMN wip_limits_json TEXT NOT NULL DEFAULT '{\"in_progress\":3,\"in_review\":3}'",
                [],
            )?;
        }
        if !project_cols.iter().any(|c| c == "domain") {
            conn.execute(
                "ALTER TABLE projects ADD COLUMN domain TEXT NOT NULL DEFAULT 'dev'",
                [],
            )?;
            // Backfill sensible domains for existing academic / life projects
            conn.execute(
                "UPDATE projects SET domain = 'academic' WHERE template_id IN ('thesis', 'research')",
                [],
            )?;
            conn.execute(
                "UPDATE projects SET domain = 'life' WHERE template_id IN ('life_area', 'personal_sprint')",
                [],
            )?;
        }

        let task_cols: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA table_info(tasks)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols
        };
        let additions = [
            ("sprint_id", "ALTER TABLE tasks ADD COLUMN sprint_id TEXT REFERENCES sprints(id) ON DELETE SET NULL"),
            ("story_points", "ALTER TABLE tasks ADD COLUMN story_points INTEGER"),
            ("started_at", "ALTER TABLE tasks ADD COLUMN started_at TEXT"),
            ("completed_at", "ALTER TABLE tasks ADD COLUMN completed_at TEXT"),
            ("blocked_reason", "ALTER TABLE tasks ADD COLUMN blocked_reason TEXT"),
            ("checklist_json", "ALTER TABLE tasks ADD COLUMN checklist_json TEXT NOT NULL DEFAULT '[]'"),
            ("is_focus", "ALTER TABLE tasks ADD COLUMN is_focus INTEGER NOT NULL DEFAULT 0"),
        ];
        for (col, sql) in additions {
            if !task_cols.iter().any(|c| c == col) {
                conn.execute(sql, [])?;
            }
        }
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tasks_sprint ON tasks(sprint_id)", [])?;
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tasks_focus ON tasks(is_focus)", [])?;
        Ok(())
    }

    pub(crate) fn with_conn<F, T>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&Connection) -> Result<T>,
    {
        let conn = self.conn.lock().expect("db mutex poisoned");
        f(&conn)
    }

    pub fn backup_dir(&self) -> Option<PathBuf> {
        if let Some(dir) = &self.backup_dir_override {
            return Some(dir.clone());
        }
        self.db_path
            .as_ref()
            .and_then(|p| p.parent().map(|d| d.join("backups")))
    }

    /// Flushes and truncates the SQLite WAL file into the main database file.
    pub fn checkpoint_wal(&self) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })
    }

    /// Validates that a backup filename is strictly `[A-Za-z0-9._-]+.db` without path traversal.
    pub fn is_valid_backup_filename(filename: &str) -> bool {
        !filename.is_empty()
            && filename.ends_with(".db")
            && !filename.contains('/')
            && !filename.contains('\\')
            && !filename.contains("..")
            && filename
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    }

    /// Resolves a validated backup filename inside `backup_dir()` if it exists as a regular file.
    pub fn get_backup_path(&self, filename: &str) -> Option<PathBuf> {
        if !Self::is_valid_backup_filename(filename) {
            return None;
        }
        let path = self.backup_dir()?.join(filename);
        if path.is_file() {
            Some(path)
        } else {
            None
        }
    }

    /// Creates a WAL-safe hot backup using SQLite `VACUUM INTO` and prunes old snapshots.
    pub fn create_backup(&self, max_keep: usize) -> Result<BackupInfo> {
        let dir = self
            .backup_dir()
            .ok_or_else(|| anyhow::anyhow!("Backups are only available for file-backed databases"))?;
        std::fs::create_dir_all(&dir)?;
        let ts = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
        let filename = format!("pms-{}.db", ts);
        let dest = dir.join(&filename);
        let dest_str = dest.to_string_lossy().replace('\'', "''");
        self.with_conn(|conn| {
            conn.execute_batch(&format!("VACUUM INTO '{}';", dest_str))?;
            Ok(())
        })?;

        // Prune oldest snapshots beyond max_keep
        let mut backups = self.list_backups()?;
        if max_keep > 0 && backups.len() > max_keep {
            for old in backups.drain(max_keep..) {
                let _ = std::fs::remove_file(dir.join(&old.filename));
            }
        }

        let meta = std::fs::metadata(&dest)?;
        Ok(BackupInfo {
            filename,
            size_bytes: meta.len(),
            created_at: now_iso(),
        })
    }

    pub fn list_backups(&self) -> Result<Vec<BackupInfo>> {
        let Some(dir) = self.backup_dir() else {
            return Ok(Vec::new());
        };
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut items = Vec::new();
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("db") {
                continue;
            }
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let meta = entry.metadata()?;
            let created_at = meta
                .modified()
                .ok()
                .map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339())
                .unwrap_or_else(now_iso);
            items.push(BackupInfo {
                filename: name.to_string(),
                size_bytes: meta.len(),
                created_at,
            });
        }
        items.sort_by(|a, b| b.filename.cmp(&a.filename));
        Ok(items)
    }

    fn seed_default_templates(&self) -> Result<()> {
        let templates: Vec<ProjectTemplate> = serde_json::from_str(DEFAULT_TEMPLATES_JSON)?;
        let now = now_iso();
        self.with_conn(|conn| {
            for t in templates {
                let default_modules = serde_json::to_string(&t.default_modules)?;
                let columns_json = serde_json::to_string(&t.columns)?;
                let schema_json = serde_json::to_string(&t.custom_field_schema)?;
                conn.execute(
                    "INSERT OR IGNORE INTO templates
                     (id, name, description, default_modules, columns_json, custom_field_schema, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    rusqlite::params![
                        t.id,
                        t.name,
                        t.description,
                        default_modules,
                        columns_json,
                        schema_json,
                        now,
                        now
                    ],
                )?;
            }
            Ok(())
        })
    }
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut last_dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_end_matches('-').to_string();
    if trimmed.is_empty() {
        format!("project-{}", &new_id()[..8])
    } else {
        trimmed
    }
}
