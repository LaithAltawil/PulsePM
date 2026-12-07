pub mod repo;

use anyhow::{Context, Result};
use chrono::Utc;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::models::{BackupInfo, ModuleDefinition, ProjectTemplate};

pub const SCHEMA_SQL: &str = include_str!("schema.sql");
pub const DEFAULT_TEMPLATES_JSON: &str = include_str!("../../config/templates/templates.json");
pub const DEFAULT_MODULES_JSON: &str = include_str!("../../config/modules/modules.json");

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
        self.seed_default_spaces()?;
        self.seed_default_modules()?;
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
            ("recurrence", "ALTER TABLE tasks ADD COLUMN recurrence TEXT"),
        ];
        for (col, sql) in additions {
            if !task_cols.iter().any(|c| c == col) {
                conn.execute(sql, [])?;
            }
        }
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tasks_sprint ON tasks(sprint_id)", [])?;
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tasks_focus ON tasks(is_focus)", [])?;
        Self::migrate_relax_domain_checks(conn)?;
        Ok(())
    }

    /// Removes legacy hardcoded `CHECK (domain IN ('dev','academic','life'))` constraints
    /// so existing databases seamlessly support user-created custom Spaces without losing data.
    fn migrate_relax_domain_checks(conn: &Connection) -> Result<()> {
        let proj_sql: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='projects'",
                [],
                |r| r.get(0),
            )
            .ok();
        if proj_sql
            .as_deref()
            .is_some_and(|s| s.contains("CHECK (domain IN"))
        {
            conn.execute_batch(
                "PRAGMA foreign_keys = OFF;
                 BEGIN IMMEDIATE;
                 CREATE TABLE projects_v2 (
                     id TEXT PRIMARY KEY,
                     slug TEXT NOT NULL UNIQUE,
                     name TEXT NOT NULL,
                     description TEXT NOT NULL DEFAULT '',
                     lifecycle TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'sidelined', 'completed', 'archived')),
                     domain TEXT NOT NULL DEFAULT 'dev',
                     template_id TEXT NOT NULL DEFAULT 'dev',
                     enabled_modules TEXT NOT NULL DEFAULT '[\"kanban\",\"sprints\",\"timeline\",\"git_links\"]',
                     columns_json TEXT NOT NULL DEFAULT '[\"backlog\",\"todo\",\"in_progress\",\"in_review\",\"done\"]',
                     wip_limits_json TEXT NOT NULL DEFAULT '{\"in_progress\":3,\"in_review\":3}',
                     repo_path TEXT,
                     resume_summary TEXT NOT NULL DEFAULT '',
                     custom_fields TEXT NOT NULL DEFAULT '{}',
                     created_at TEXT NOT NULL,
                     updated_at TEXT NOT NULL
                 );
                 INSERT INTO projects_v2 (id, slug, name, description, lifecycle, domain, template_id, enabled_modules, columns_json, wip_limits_json, repo_path, resume_summary, custom_fields, created_at, updated_at)
                 SELECT id, slug, name, description, lifecycle, domain, template_id, enabled_modules, columns_json, wip_limits_json, repo_path, resume_summary, custom_fields, created_at, updated_at FROM projects;
                 DROP TABLE projects;
                 ALTER TABLE projects_v2 RENAME TO projects;
                 CREATE INDEX IF NOT EXISTS idx_projects_lifecycle ON projects(lifecycle);
                 CREATE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);
                 COMMIT;
                 PRAGMA foreign_keys = ON;",
            )?;
        }

        let inbox_sql: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='inbox_items'",
                [],
                |r| r.get(0),
            )
            .ok();
        if inbox_sql
            .as_deref()
            .is_some_and(|s| s.contains("CHECK (domain IN"))
        {
            conn.execute_batch(
                "PRAGMA foreign_keys = OFF;
                 BEGIN IMMEDIATE;
                 CREATE TABLE inbox_items_v2 (
                     id TEXT PRIMARY KEY,
                     title TEXT NOT NULL,
                     notes TEXT NOT NULL DEFAULT '',
                     domain TEXT NOT NULL DEFAULT 'life',
                     status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'promoted', 'archived')),
                     promoted_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
                     created_at TEXT NOT NULL,
                     updated_at TEXT NOT NULL
                 );
                 INSERT INTO inbox_items_v2 (id, title, notes, domain, status, promoted_task_id, created_at, updated_at)
                 SELECT id, title, notes, domain, status, promoted_task_id, created_at, updated_at FROM inbox_items;
                 DROP TABLE inbox_items;
                 ALTER TABLE inbox_items_v2 RENAME TO inbox_items;
                 CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_items(status, created_at DESC);
                 COMMIT;
                 PRAGMA foreign_keys = ON;",
            )?;
        }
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

    fn seed_default_spaces(&self) -> Result<()> {
        let now = now_iso();
        let defaults = [
            ("dev", "Engineering", "⌘", "#6366f1", 0i32),
            ("academic", "Academic", "◎", "#0ea5e9", 1i32),
            ("life", "Life", "✦", "#10b981", 2i32),
        ];
        self.with_conn(|conn| {
            let count: i64 = conn.query_row("SELECT COUNT(*) FROM spaces", [], |r| r.get(0))?;
            if count == 0 {
                for (id, name, icon, color, pos) in defaults {
                    conn.execute(
                        "INSERT OR IGNORE INTO spaces (id, name, icon, color, position, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        rusqlite::params![id, name, icon, color, pos, now, now],
                    )?;
                }
            }
            Ok(())
        })
    }

    fn seed_default_modules(&self) -> Result<()> {
        let modules: Vec<ModuleDefinition> = serde_json::from_str(DEFAULT_MODULES_JSON)?;
        let now = now_iso();
        self.with_conn(|conn| {
            for m in modules {
                let statuses_json = serde_json::to_string(&m.statuses)?;
                let fields_json = serde_json::to_string(&m.fields)?;
                conn.execute(
                    "INSERT OR IGNORE INTO custom_modules
                     (id, name, category, description, storage, renderer, statuses_json, fields_json, is_builtin, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10)",
                    rusqlite::params![
                        m.id,
                        m.name,
                        m.category,
                        m.description,
                        m.storage,
                        m.renderer,
                        statuses_json,
                        fields_json,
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
