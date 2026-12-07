use std::collections::{HashMap, HashSet};

use anyhow::{bail, Context, Result};
use chrono::{DateTime, Datelike, Duration, NaiveDate, Utc};
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension, Row};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

use crate::db::{new_id, now_iso, slugify, Database};
use crate::models::*;

#[derive(Debug, thiserror::Error)]
pub enum RepoError {
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Conflict: {0}")]
    Conflict(String),
    #[error("Validation error: {0}")]
    Validation(String),
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

const TEMPLATE_COLS: &str =
    "id, name, description, default_modules, columns_json, custom_field_schema, created_at, updated_at";
const PROJECT_COLS: &str =
    "id, slug, name, description, lifecycle, domain, template_id, enabled_modules, columns_json, wip_limits_json, repo_path, resume_summary, custom_fields, created_at, updated_at";
const SPRINT_COLS: &str =
    "id, project_id, name, goal, status, start_date, end_date, committed_points, completed_points, retro_went_well, retro_to_improve, retro_actions, created_at, updated_at";
const TASK_COLS: &str =
    "id, project_id, title, description, status, priority, assignee, claimed_by_agent, claimed_at, tags, due_date, custom_fields, position, sprint_id, story_points, started_at, completed_at, blocked_reason, checklist_json, is_focus, recurrence, created_at, updated_at";
const SPACE_COLS: &str =
    "id, name, icon, color, position, created_at, updated_at";
const MODULE_COLS: &str =
    "id, name, category, description, storage, renderer, statuses_json, fields_json, is_builtin";
const MILESTONE_COLS: &str =
    "id, project_id, title, description, kind, due_date, status, depends_on, created_at, updated_at";
const AGENT_COLS: &str =
    "agent_id, agent_name, project_id, task_id, state, current_action, workspace, branch, metadata, last_heartbeat";
const LOG_COLS: &str =
    "id, project_id, task_id, kind, author, title, body, links, created_at";
const MODULE_ITEM_COLS: &str =
    "id, project_id, module_id, item_type, title, status, data_json, position, created_at, updated_at";
const INBOX_COLS: &str =
    "id, title, notes, domain, status, promoted_task_id, created_at, updated_at";
const WEEKLY_REVIEW_COLS: &str =
    "id, week_start, wins, drainers, next_week_focus, energy_score, stats_json, created_at, updated_at";

fn parse_json_col<T: DeserializeOwned>(row: &Row<'_>, idx: usize) -> rusqlite::Result<T> {
    let raw: String = row.get(idx)?;
    serde_json::from_str(&raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(idx, rusqlite::types::Type::Text, Box::new(e))
    })
}

fn row_to_template(row: &Row<'_>) -> rusqlite::Result<ProjectTemplate> {
    Ok(ProjectTemplate {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        default_modules: parse_json_col(row, 3)?,
        columns: parse_json_col(row, 4)?,
        custom_field_schema: parse_json_col(row, 5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn row_to_project(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        slug: row.get(1)?,
        name: row.get(2)?,
        description: row.get(3)?,
        lifecycle: row.get(4)?,
        domain: row.get(5)?,
        template_id: row.get(6)?,
        enabled_modules: parse_json_col(row, 7)?,
        columns: parse_json_col(row, 8)?,
        wip_limits: parse_json_col(row, 9)?,
        repo_path: row.get(10)?,
        resume_summary: row.get(11)?,
        custom_fields: parse_json_col(row, 12)?,
        created_at: row.get(13)?,
        updated_at: row.get(14)?,
    })
}

fn row_to_sprint(row: &Row<'_>) -> rusqlite::Result<Sprint> {
    Ok(Sprint {
        id: row.get(0)?,
        project_id: row.get(1)?,
        name: row.get(2)?,
        goal: row.get(3)?,
        status: row.get(4)?,
        start_date: row.get(5)?,
        end_date: row.get(6)?,
        committed_points: row.get(7)?,
        completed_points: row.get(8)?,
        retro_went_well: row.get(9)?,
        retro_to_improve: row.get(10)?,
        retro_actions: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn row_to_task(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        status: row.get(4)?,
        priority: row.get(5)?,
        assignee: row.get(6)?,
        claimed_by_agent: row.get(7)?,
        claimed_at: row.get(8)?,
        tags: parse_json_col(row, 9)?,
        due_date: row.get(10)?,
        custom_fields: parse_json_col(row, 11)?,
        position: row.get(12)?,
        sprint_id: row.get(13)?,
        story_points: row.get(14)?,
        started_at: row.get(15)?,
        completed_at: row.get(16)?,
        blocked_reason: row.get(17)?,
        checklist: parse_json_col(row, 18)?,
        is_focus: row.get::<_, i64>(19)? != 0,
        recurrence: row.get(20)?,
        created_at: row.get(21)?,
        updated_at: row.get(22)?,
    })
}

fn row_to_space(row: &Row<'_>) -> rusqlite::Result<Space> {
    Ok(Space {
        id: row.get(0)?,
        name: row.get(1)?,
        icon: row.get(2)?,
        color: row.get(3)?,
        position: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

fn row_to_module(row: &Row<'_>) -> rusqlite::Result<ModuleDefinition> {
    Ok(ModuleDefinition {
        id: row.get(0)?,
        name: row.get(1)?,
        category: row.get(2)?,
        description: row.get(3)?,
        storage: row.get(4)?,
        renderer: row.get(5)?,
        statuses: parse_json_col(row, 6)?,
        fields: parse_json_col(row, 7)?,
        is_builtin: row.get::<_, i64>(8)? != 0,
    })
}

fn row_to_milestone(row: &Row<'_>) -> rusqlite::Result<Milestone> {
    Ok(Milestone {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        kind: row.get(4)?,
        due_date: row.get(5)?,
        status: row.get(6)?,
        depends_on: parse_json_col(row, 7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn row_to_agent(row: &Row<'_>) -> rusqlite::Result<AgentPresence> {
    Ok(AgentPresence {
        agent_id: row.get(0)?,
        agent_name: row.get(1)?,
        project_id: row.get(2)?,
        task_id: row.get(3)?,
        state: row.get(4)?,
        current_action: row.get(5)?,
        workspace: row.get(6)?,
        branch: row.get(7)?,
        metadata: parse_json_col(row, 8)?,
        last_heartbeat: row.get(9)?,
    })
}

fn row_to_log(row: &Row<'_>) -> rusqlite::Result<LogEntry> {
    Ok(LogEntry {
        id: row.get(0)?,
        project_id: row.get(1)?,
        task_id: row.get(2)?,
        kind: row.get(3)?,
        author: row.get(4)?,
        title: row.get(5)?,
        body: row.get(6)?,
        links: parse_json_col(row, 7)?,
        created_at: row.get(8)?,
    })
}

fn row_to_module_item(row: &Row<'_>) -> rusqlite::Result<ModuleItem> {
    Ok(ModuleItem {
        id: row.get(0)?,
        project_id: row.get(1)?,
        module_id: row.get(2)?,
        item_type: row.get(3)?,
        title: row.get(4)?,
        status: row.get(5)?,
        data: parse_json_col(row, 6)?,
        position: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn row_to_inbox_item(row: &Row<'_>) -> rusqlite::Result<InboxItem> {
    Ok(InboxItem {
        id: row.get(0)?,
        title: row.get(1)?,
        notes: row.get(2)?,
        domain: row.get(3)?,
        status: row.get(4)?,
        promoted_task_id: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn row_to_weekly_review(row: &Row<'_>) -> rusqlite::Result<WeeklyReview> {
    Ok(WeeklyReview {
        id: row.get(0)?,
        week_start: row.get(1)?,
        wins: row.get(2)?,
        drainers: row.get(3)?,
        next_week_focus: row.get(4)?,
        energy_score: row.get(5)?,
        stats: parse_json_col(row, 6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn validate_inbox_status(status: &str) -> Result<()> {
    match status {
        "open" | "promoted" | "archived" => Ok(()),
        _ => bail!("Invalid inbox status: {}", status),
    }
}

pub fn current_week_start() -> String {
    let today = Utc::now().date_naive();
    let days_since_monday = today.weekday().num_days_from_monday() as i64;
    let monday = today - Duration::days(days_since_monday);
    monday.format("%Y-%m-%d").to_string()
}

fn validate_milestone_kind(kind: &str) -> Result<()> {
    match kind {
        "release" | "academic" | "defense" | "submission" | "custom" => Ok(()),
        _ => bail!("Invalid milestone kind: {}", kind),
    }
}

fn validate_milestone_status(status: &str) -> Result<()> {
    match status {
        "upcoming" | "in_progress" | "completed" | "missed" => Ok(()),
        _ => bail!("Invalid milestone status: {}", status),
    }
}

fn default_modules() -> Vec<String> {
    vec![
        "kanban".to_string(),
        "timeline".to_string(),
        "git_links".to_string(),
    ]
}

fn default_columns() -> Vec<String> {
    vec![
        "backlog".to_string(),
        "todo".to_string(),
        "in_progress".to_string(),
        "in_review".to_string(),
        "done".to_string(),
    ]
}

fn default_wip_limits() -> HashMap<String, usize> {
    let mut map = HashMap::new();
    map.insert("in_progress".to_string(), 3);
    map.insert("in_review".to_string(), 3);
    map
}

fn trim_non_empty(opt: Option<String>) -> Option<String> {
    opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn normalize_recurrence(raw: Option<String>) -> Result<Option<String>> {
    match trim_non_empty(raw) {
        Some(r) => {
            if !is_valid_recurrence(&r) {
                bail!("Invalid recurrence: {}", r);
            }
            Ok(Some(r))
        }
        None => Ok(None),
    }
}

fn slugify_identifier(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut last_sep = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_sep = false;
        } else if ch == '_' {
            out.push('_');
            last_sep = false;
        } else if !last_sep && !out.is_empty() {
            out.push('-');
            last_sep = true;
        }
    }
    out.trim_matches(|c| c == '-' || c == '_').to_string()
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let first_next = NaiveDate::from_ymd_opt(ny, nm, 1).expect("valid next month");
    first_next.pred_opt().expect("valid prev day").day()
}

fn next_due_date(current_due: Option<&str>, recurrence: &str) -> String {
    let base = current_due
        .and_then(|s| {
            let trimmed = s.trim();
            NaiveDate::parse_from_str(trimmed, "%Y-%m-%d")
                .ok()
                .or_else(|| {
                    trimmed
                        .get(..10)
                        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
                })
        })
        .unwrap_or_else(|| Utc::now().date_naive());

    let next = match recurrence {
        "daily" => base + Duration::days(1),
        "weekdays" => match base.weekday() {
            chrono::Weekday::Fri => base + Duration::days(3),
            chrono::Weekday::Sat => base + Duration::days(2),
            _ => base + Duration::days(1),
        },
        "weekly" => base + Duration::days(7),
        "monthly" => {
            let (next_year, next_month) = if base.month() == 12 {
                (base.year() + 1, 1)
            } else {
                (base.year(), base.month() + 1)
            };
            let last_day = days_in_month(next_year, next_month);
            let clamped_day = base.day().min(last_day);
            NaiveDate::from_ymd_opt(next_year, next_month, clamped_day)
                .unwrap_or_else(|| base + Duration::days(30))
        }
        _ => base + Duration::days(1),
    };

    next.format("%Y-%m-%d").to_string()
}

fn parse_rfc3339_utc(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

fn task_points(task: &Task) -> i32 {
    task.story_points.unwrap_or(1)
}

fn is_task_blocked(task: &Task) -> bool {
    task.status != "done"
        && task
            .blocked_reason
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
}

fn task_completed_since(task: &Task, cutoff: DateTime<Utc>) -> bool {
    task.status == "done"
        && task
            .completed_at
            .as_deref()
            .and_then(parse_rfc3339_utc)
            .is_some_and(|dt| dt >= cutoff)
}

#[derive(Deserialize)]
struct ImportProjectData {
    name: String,
    #[serde(default)]
    slug: Option<String>,
    #[serde(default)]
    description: String,
    #[serde(default)]
    lifecycle: Option<String>,
    #[serde(default)]
    domain: Option<String>,
    #[serde(default)]
    template_id: Option<String>,
    #[serde(default)]
    enabled_modules: Option<Vec<String>>,
    #[serde(default)]
    columns: Option<Vec<String>>,
    #[serde(default)]
    wip_limits: Option<HashMap<String, usize>>,
    #[serde(default)]
    repo_path: Option<String>,
    #[serde(default)]
    resume_summary: String,
    #[serde(default)]
    custom_fields: Option<Value>,
}

#[derive(Deserialize)]
struct ImportTaskData {
    #[serde(default)]
    id: Option<String>,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    priority: Option<String>,
    #[serde(default)]
    assignee: Option<String>,
    #[serde(default)]
    tags: Option<Vec<String>>,
    #[serde(default)]
    due_date: Option<String>,
    #[serde(default)]
    custom_fields: Option<Value>,
    #[serde(default)]
    position: Option<f64>,
    #[serde(default)]
    story_points: Option<i32>,
    #[serde(default)]
    started_at: Option<String>,
    #[serde(default)]
    completed_at: Option<String>,
    #[serde(default)]
    blocked_reason: Option<String>,
    #[serde(default)]
    checklist: Option<Vec<ChecklistItem>>,
    #[serde(default)]
    is_focus: Option<bool>,
    #[serde(default)]
    recurrence: Option<String>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

#[derive(Deserialize)]
struct ImportMilestoneData {
    #[serde(default)]
    id: Option<String>,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    due_date: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    depends_on: Option<Vec<String>>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

#[derive(Deserialize)]
struct ImportLogData {
    #[serde(default)]
    task_id: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    author: String,
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    links: Option<Vec<String>>,
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(Deserialize)]
struct ImportModuleItemData {
    module_id: String,
    #[serde(default)]
    item_type: Option<String>,
    title: String,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    data: Value,
    #[serde(default)]
    position: Option<f64>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

impl Database {
    fn get_template_conn(conn: &Connection, id: &str) -> Result<Option<ProjectTemplate>> {
        let sql = format!("SELECT {} FROM templates WHERE id = ?1", TEMPLATE_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_template)
            .optional()?)
    }

    fn get_project_conn(conn: &Connection, id: &str) -> Result<Option<Project>> {
        let sql = format!("SELECT {} FROM projects WHERE id = ?1", PROJECT_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_project)
            .optional()?)
    }

    fn get_project_by_id_or_slug_conn(
        conn: &Connection,
        id_or_slug: &str,
    ) -> Result<Option<Project>> {
        let sql = format!(
            "SELECT {} FROM projects WHERE id = ?1 OR slug = ?1 LIMIT 1",
            PROJECT_COLS
        );
        Ok(conn
            .query_row(&sql, params![id_or_slug], row_to_project)
            .optional()?)
    }

    fn resolve_project_id_filter(
        conn: &Connection,
        project_id: Option<&str>,
    ) -> Result<Option<String>> {
        match project_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(pid) => {
                if let Some(proj) = Self::get_project_by_id_or_slug_conn(conn, pid)? {
                    Ok(Some(proj.id))
                } else {
                    Ok(Some(pid.to_string()))
                }
            }
            None => Ok(None),
        }
    }

    fn unique_slug_conn(conn: &Connection, base: &str) -> Result<String> {
        let mut candidate = base.to_string();
        loop {
            let exists: Option<i64> = conn
                .query_row(
                    "SELECT 1 FROM projects WHERE slug = ?1 LIMIT 1",
                    params![candidate],
                    |r| r.get(0),
                )
                .optional()?;
            if exists.is_none() {
                return Ok(candidate);
            }
            let suffix = &new_id()[..4];
            candidate = format!("{}-{}", base, suffix);
        }
    }

    fn get_task_conn(conn: &Connection, id: &str) -> Result<Option<Task>> {
        let sql = format!("SELECT {} FROM tasks WHERE id = ?1", TASK_COLS);
        Ok(conn.query_row(&sql, params![id], row_to_task).optional()?)
    }

    fn get_sprint_conn(conn: &Connection, id: &str) -> Result<Option<Sprint>> {
        let sql = format!("SELECT {} FROM sprints WHERE id = ?1", SPRINT_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_sprint)
            .optional()?)
    }

    fn get_milestone_conn(conn: &Connection, id: &str) -> Result<Option<Milestone>> {
        let sql = format!("SELECT {} FROM milestones WHERE id = ?1", MILESTONE_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_milestone)
            .optional()?)
    }

    fn get_module_item_conn(conn: &Connection, id: &str) -> Result<Option<ModuleItem>> {
        let sql = format!("SELECT {} FROM module_items WHERE id = ?1", MODULE_ITEM_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_module_item)
            .optional()?)
    }

    fn get_inbox_item_conn(conn: &Connection, id: &str) -> Result<Option<InboxItem>> {
        let sql = format!("SELECT {} FROM inbox_items WHERE id = ?1", INBOX_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_inbox_item)
            .optional()?)
    }

    fn list_inbox_conn(conn: &Connection, status: Option<&str>) -> Result<Vec<InboxItem>> {
        let mut sql = format!("SELECT {} FROM inbox_items WHERE 1=1", INBOX_COLS);
        let mut sql_params: Vec<SqlValue> = Vec::new();

        match status.map(str::trim).filter(|s| !s.is_empty()) {
            Some("all") => {}
            Some(st) => {
                sql.push_str(" AND status = ?");
                sql_params.push(SqlValue::Text(st.to_string()));
            }
            None => {
                sql.push_str(" AND status = 'open'");
            }
        }

        sql.push_str(" ORDER BY created_at DESC");

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(sql_params), row_to_inbox_item)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    fn list_weekly_reviews_conn(conn: &Connection, limit: usize) -> Result<Vec<WeeklyReview>> {
        let capped_limit = limit.clamp(1, 200) as i64;
        let sql = format!(
            "SELECT {} FROM weekly_reviews ORDER BY week_start DESC LIMIT ?1",
            WEEKLY_REVIEW_COLS
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![capped_limit], row_to_weekly_review)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn list_templates(&self) -> Result<Vec<ProjectTemplate>> {
        self.with_conn(Self::list_templates_conn)
    }

    fn list_templates_conn(conn: &Connection) -> Result<Vec<ProjectTemplate>> {
        let sql = format!("SELECT {} FROM templates ORDER BY created_at ASC, id ASC", TEMPLATE_COLS);
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], row_to_template)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    fn upsert_template_conn(conn: &Connection, tpl: ProjectTemplate) -> Result<ProjectTemplate> {
        let now = now_iso();
        let created_at = if tpl.created_at.trim().is_empty() {
            now.clone()
        } else {
            tpl.created_at.clone()
        };
        let default_modules = serde_json::to_string(&tpl.default_modules)?;
        let columns_json = serde_json::to_string(&tpl.columns)?;
        let schema_json = serde_json::to_string(&tpl.custom_field_schema)?;

        conn.execute(
            "INSERT INTO templates
             (id, name, description, default_modules, columns_json, custom_field_schema, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                default_modules = excluded.default_modules,
                columns_json = excluded.columns_json,
                custom_field_schema = excluded.custom_field_schema,
                updated_at = excluded.updated_at",
            params![
                tpl.id,
                tpl.name,
                tpl.description,
                default_modules,
                columns_json,
                schema_json,
                created_at,
                now
            ],
        )?;
        Self::get_template_conn(conn, &tpl.id)?
            .context("Upserted template could not be reloaded")
    }

    pub fn upsert_template(&self, tpl: ProjectTemplate) -> Result<ProjectTemplate> {
        self.with_conn(|conn| Self::upsert_template_conn(conn, tpl))
    }

    pub fn list_projects(
        &self,
        lifecycle: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<Project>> {
        self.list_projects_filtered(lifecycle, None, search)
    }

    pub fn list_projects_filtered(
        &self,
        lifecycle: Option<&str>,
        domain: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<Project>> {
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM projects WHERE 1=1", PROJECT_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(lc) = lifecycle.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
                sql.push_str(" AND lifecycle = ?");
                sql_params.push(SqlValue::Text(lc.to_string()));
            }

            if let Some(dm) = domain.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
                sql.push_str(" AND domain = ?");
                sql_params.push(SqlValue::Text(dm.to_string()));
            }

            if let Some(q) = search.map(str::trim).filter(|s| !s.is_empty()) {
                let pattern = format!("%{}%", q.to_lowercase());
                sql.push_str(
                    " AND (LOWER(name) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(description) LIKE ? OR LOWER(resume_summary) LIKE ?)",
                );
                for _ in 0..4 {
                    sql_params.push(SqlValue::Text(pattern.clone()));
                }
            }

            sql.push_str(" ORDER BY updated_at DESC");

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_project)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn get_project(&self, id: &str) -> Result<Option<Project>> {
        self.with_conn(|conn| Self::get_project_conn(conn, id))
    }

    pub fn get_project_by_id_or_slug(&self, id_or_slug: &str) -> Result<Option<Project>> {
        self.with_conn(|conn| Self::get_project_by_id_or_slug_conn(conn, id_or_slug))
    }

    pub fn create_project(&self, input: CreateProjectInput) -> Result<Project> {
        self.with_conn(|conn| {
            let template_id = input
                .template_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("dev")
                .to_string();

            let domain = match input.domain {
                Some(d) => {
                    let trimmed = d.trim();
                    if !is_valid_domain(trimmed) {
                        bail!("Invalid domain: {}", d);
                    }
                    trimmed.to_string()
                }
                None => infer_domain_from_template(&template_id).to_string(),
            };

            let tpl = Self::get_template_conn(conn, &template_id)?;
            let enabled_modules = input.enabled_modules.unwrap_or_else(|| {
                tpl.as_ref()
                    .map(|t| t.default_modules.clone())
                    .unwrap_or_else(default_modules)
            });
            let columns = input.columns.unwrap_or_else(|| {
                tpl.as_ref()
                    .map(|t| t.columns.clone())
                    .unwrap_or_else(default_columns)
            });

            let base_slug = match input.slug.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(s) => slugify(s),
                None => slugify(&input.name),
            };
            let slug = Self::unique_slug_conn(conn, &base_slug)?;

            let id = new_id();
            let now = now_iso();
            let wip_limits = input.wip_limits.unwrap_or_else(default_wip_limits);
            let custom_fields = input.custom_fields.unwrap_or_else(|| serde_json::json!({}));

            let project = Project {
                id,
                slug,
                name: input.name,
                description: input.description,
                lifecycle: ProjectLifecycle::Active.as_str().to_string(),
                domain,
                template_id,
                enabled_modules,
                columns,
                wip_limits,
                repo_path: input.repo_path,
                resume_summary: input.resume_summary,
                custom_fields,
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO projects
                 (id, slug, name, description, lifecycle, domain, template_id, enabled_modules, columns_json, wip_limits_json, repo_path, resume_summary, custom_fields, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                params![
                    project.id,
                    project.slug,
                    project.name,
                    project.description,
                    project.lifecycle,
                    project.domain,
                    project.template_id,
                    serde_json::to_string(&project.enabled_modules)?,
                    serde_json::to_string(&project.columns)?,
                    serde_json::to_string(&project.wip_limits)?,
                    project.repo_path,
                    project.resume_summary,
                    serde_json::to_string(&project.custom_fields)?,
                    project.created_at,
                    project.updated_at
                ],
            )?;

            Ok(project)
        })
    }

    pub fn update_project(&self, id_or_slug: &str, input: UpdateProjectInput) -> Result<Project> {
        if let Some(ref lc) = input.lifecycle {
            if ProjectLifecycle::parse(lc).is_none() {
                bail!("Invalid lifecycle: {}", lc);
            }
        }
        if let Some(ref dm) = input.domain {
            if !is_valid_domain(dm) {
                bail!("Invalid domain: {}", dm);
            }
        }

        self.with_conn(|conn| {
            let mut project = Self::get_project_by_id_or_slug_conn(conn, id_or_slug)?
                .with_context(|| format!("Project not found: {}", id_or_slug))?;

            if let Some(name) = input.name {
                project.name = name;
            }
            if let Some(description) = input.description {
                project.description = description;
            }
            if let Some(lifecycle) = input.lifecycle {
                project.lifecycle = lifecycle;
            }
            if let Some(domain) = input.domain {
                project.domain = domain;
            }
            if let Some(enabled_modules) = input.enabled_modules {
                project.enabled_modules = enabled_modules;
            }
            if let Some(columns) = input.columns {
                project.columns = columns;
            }
            if let Some(wip_limits) = input.wip_limits {
                project.wip_limits = wip_limits;
            }
            if let Some(repo_path) = input.repo_path {
                project.repo_path = repo_path;
            }
            if let Some(resume_summary) = input.resume_summary {
                project.resume_summary = resume_summary;
            }
            if let Some(custom_fields) = input.custom_fields {
                project.custom_fields = custom_fields;
            }
            project.updated_at = now_iso();

            conn.execute(
                "UPDATE projects SET
                    name = ?1,
                    description = ?2,
                    lifecycle = ?3,
                    domain = ?4,
                    enabled_modules = ?5,
                    columns_json = ?6,
                    wip_limits_json = ?7,
                    repo_path = ?8,
                    resume_summary = ?9,
                    custom_fields = ?10,
                    updated_at = ?11
                 WHERE id = ?12",
                params![
                    project.name,
                    project.description,
                    project.lifecycle,
                    project.domain,
                    serde_json::to_string(&project.enabled_modules)?,
                    serde_json::to_string(&project.columns)?,
                    serde_json::to_string(&project.wip_limits)?,
                    project.repo_path,
                    project.resume_summary,
                    serde_json::to_string(&project.custom_fields)?,
                    project.updated_at,
                    project.id
                ],
            )?;

            Ok(project)
        })
    }

    pub fn list_tasks(
        &self,
        project_id: Option<&str>,
        status: Option<&str>,
        priority: Option<&str>,
        claimed_by: Option<&str>,
    ) -> Result<Vec<Task>> {
        self.list_tasks_filtered(project_id, status, priority, claimed_by, None)
    }

    pub fn list_tasks_filtered(
        &self,
        project_id: Option<&str>,
        status: Option<&str>,
        priority: Option<&str>,
        claimed_by: Option<&str>,
        sprint_id: Option<&str>,
    ) -> Result<Vec<Task>> {
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM tasks WHERE 1=1", TASK_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(pid) = Self::resolve_project_id_filter(conn, project_id)? {
                sql.push_str(" AND project_id = ?");
                sql_params.push(SqlValue::Text(pid));
            }
            if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND status = ?");
                sql_params.push(SqlValue::Text(st.to_string()));
            }
            if let Some(pr) = priority.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND priority = ?");
                sql_params.push(SqlValue::Text(pr.to_string()));
            }
            if let Some(cb) = claimed_by.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND claimed_by_agent = ?");
                sql_params.push(SqlValue::Text(cb.to_string()));
            }
            if let Some(sid) = sprint_id.map(str::trim).filter(|s| !s.is_empty()) {
                if sid == "backlog" {
                    sql.push_str(" AND sprint_id IS NULL");
                } else {
                    sql.push_str(" AND sprint_id = ?");
                    sql_params.push(SqlValue::Text(sid.to_string()));
                }
            }

            sql.push_str(" ORDER BY position ASC, created_at ASC");

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_task)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn get_task(&self, id: &str) -> Result<Option<Task>> {
        self.with_conn(|conn| Self::get_task_conn(conn, id))
    }

    pub fn create_task(&self, input: CreateTaskInput) -> Result<Task> {
        let priority = input
            .priority
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("medium")
            .to_string();
        if Priority::parse(&priority).is_none() {
            bail!("Invalid priority: {}", priority);
        }

        let status = input
            .status
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("todo")
            .to_string();

        let recurrence = normalize_recurrence(input.recurrence)?;

        self.with_conn(|conn| {
            let project = Self::get_project_by_id_or_slug_conn(conn, &input.project_id)?
                .with_context(|| format!("Project not found: {}", input.project_id))?;

            let position = match input.position {
                Some(pos) => pos,
                None => {
                    let max_pos: Option<f64> = conn.query_row(
                        "SELECT MAX(position) FROM tasks WHERE project_id = ?1 AND status = ?2",
                        params![project.id, status],
                        |r| r.get(0),
                    )?;
                    max_pos.map(|m| m + 1.0).unwrap_or(1.0)
                }
            };

            let now = now_iso();
            let started_at = if status == "in_progress" || status == "done" {
                Some(now.clone())
            } else {
                None
            };
            let completed_at = if status == "done" {
                Some(now.clone())
            } else {
                None
            };
            let sprint_id = trim_non_empty(input.sprint_id);
            let blocked_reason = trim_non_empty(input.blocked_reason);

            let task = Task {
                id: new_id(),
                project_id: project.id,
                title: input.title,
                description: input.description,
                status,
                priority,
                assignee: input.assignee,
                claimed_by_agent: None,
                claimed_at: None,
                tags: input.tags.unwrap_or_default(),
                due_date: input.due_date,
                custom_fields: input.custom_fields.unwrap_or_else(|| serde_json::json!({})),
                position,
                sprint_id,
                story_points: input.story_points,
                started_at,
                completed_at,
                blocked_reason,
                checklist: input.checklist.unwrap_or_default(),
                is_focus: input.is_focus.unwrap_or(false),
                recurrence,
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO tasks
                 (id, project_id, title, description, status, priority, assignee, claimed_by_agent, claimed_at, tags, due_date, custom_fields, position, sprint_id, story_points, started_at, completed_at, blocked_reason, checklist_json, is_focus, recurrence, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)",
                params![
                    task.id,
                    task.project_id,
                    task.title,
                    task.description,
                    task.status,
                    task.priority,
                    task.assignee,
                    task.claimed_by_agent,
                    task.claimed_at,
                    serde_json::to_string(&task.tags)?,
                    task.due_date,
                    serde_json::to_string(&task.custom_fields)?,
                    task.position,
                    task.sprint_id,
                    task.story_points,
                    task.started_at,
                    task.completed_at,
                    task.blocked_reason,
                    serde_json::to_string(&task.checklist)?,
                    i64::from(task.is_focus),
                    task.recurrence,
                    task.created_at,
                    task.updated_at
                ],
            )?;

            Ok(task)
        })
    }

    pub fn update_task(&self, id: &str, input: UpdateTaskInput) -> Result<Task> {
        if let Some(ref priority) = input.priority {
            if Priority::parse(priority).is_none() {
                bail!("Invalid priority: {}", priority);
            }
        }
        let next_recurrence = match input.recurrence {
            Some(opt) => Some(normalize_recurrence(opt)?),
            None => None,
        };

        self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;
            let mut task =
                Self::get_task_conn(&tx, id)?.with_context(|| format!("Task not found: {}", id))?;
            let prev_status = task.status.clone();
            let prev_due_date = task.due_date.clone();
            let now = now_iso();

            if let Some(title) = input.title {
                task.title = title;
            }
            if let Some(description) = input.description {
                task.description = description;
            }
            if let Some(status) = input.status {
                task.status = status;
            }
            if let Some(priority) = input.priority {
                task.priority = priority;
            }
            if let Some(assignee) = input.assignee {
                task.assignee = assignee;
            }
            if input.release_claim == Some(true) {
                task.claimed_by_agent = None;
                task.claimed_at = None;
            }
            if let Some(tags) = input.tags {
                task.tags = tags;
            }
            if let Some(due_date) = input.due_date {
                task.due_date = due_date;
            }
            if let Some(custom_fields) = input.custom_fields {
                task.custom_fields = custom_fields;
            }
            if let Some(position) = input.position {
                task.position = position;
            }
            if let Some(sprint_id) = input.sprint_id {
                task.sprint_id = trim_non_empty(sprint_id);
            }
            if let Some(story_points) = input.story_points {
                task.story_points = story_points;
            }
            if let Some(blocked_reason) = input.blocked_reason {
                task.blocked_reason = trim_non_empty(blocked_reason);
            }
            if let Some(checklist) = input.checklist {
                task.checklist = checklist;
            }
            if let Some(is_focus) = input.is_focus {
                task.is_focus = is_focus;
            }
            if let Some(recurrence) = next_recurrence {
                task.recurrence = recurrence;
            }

            if task.status != prev_status {
                if task.status == "done" {
                    task.completed_at = Some(now.clone());
                    if task.started_at.is_none() {
                        task.started_at = Some(now.clone());
                    }
                } else {
                    if prev_status == "done" {
                        task.completed_at = None;
                    }
                    if matches!(
                        task.status.as_str(),
                        "in_progress" | "in_review" | "advisor_review"
                    ) && task.started_at.is_none()
                    {
                        task.started_at = Some(now.clone());
                    }
                }
            }

            task.updated_at = now.clone();

            tx.execute(
                "UPDATE tasks SET
                    title = ?1,
                    description = ?2,
                    status = ?3,
                    priority = ?4,
                    assignee = ?5,
                    claimed_by_agent = ?6,
                    claimed_at = ?7,
                    tags = ?8,
                    due_date = ?9,
                    custom_fields = ?10,
                    position = ?11,
                    sprint_id = ?12,
                    story_points = ?13,
                    started_at = ?14,
                    completed_at = ?15,
                    blocked_reason = ?16,
                    checklist_json = ?17,
                    is_focus = ?18,
                    recurrence = ?19,
                    updated_at = ?20
                 WHERE id = ?21",
                params![
                    task.title,
                    task.description,
                    task.status,
                    task.priority,
                    task.assignee,
                    task.claimed_by_agent,
                    task.claimed_at,
                    serde_json::to_string(&task.tags)?,
                    task.due_date,
                    serde_json::to_string(&task.custom_fields)?,
                    task.position,
                    task.sprint_id,
                    task.story_points,
                    task.started_at,
                    task.completed_at,
                    task.blocked_reason,
                    serde_json::to_string(&task.checklist)?,
                    i64::from(task.is_focus),
                    task.recurrence,
                    task.updated_at,
                    task.id
                ],
            )?;

            if prev_status != "done" && task.status == "done" {
                if let Some(ref rec) = task.recurrence {
                    if !rec.is_empty() {
                        let next_date = next_due_date(prev_due_date.as_deref(), rec);
                        let max_pos: Option<f64> = tx.query_row(
                            "SELECT MAX(position) FROM tasks WHERE project_id = ?1 AND status = 'todo'",
                            params![task.project_id],
                            |r| r.get(0),
                        )?;
                        let next_pos = max_pos.map(|m| m + 1.0).unwrap_or(1.0);
                        let next_checklist: Vec<ChecklistItem> = task
                            .checklist
                            .iter()
                            .map(|item| ChecklistItem {
                                id: new_id(),
                                text: item.text.clone(),
                                done: false,
                            })
                            .collect();
                        let next_id = new_id();

                        tx.execute(
                            "INSERT INTO tasks
                             (id, project_id, title, description, status, priority, assignee, claimed_by_agent, claimed_at, tags, due_date, custom_fields, position, sprint_id, story_points, started_at, completed_at, blocked_reason, checklist_json, is_focus, recurrence, created_at, updated_at)
                             VALUES (?1, ?2, ?3, ?4, 'todo', ?5, ?6, NULL, NULL, ?7, ?8, ?9, ?10, ?11, ?12, NULL, NULL, NULL, ?13, 0, ?14, ?15, ?16)",
                            params![
                                next_id,
                                task.project_id,
                                task.title,
                                task.description,
                                task.priority,
                                task.assignee,
                                serde_json::to_string(&task.tags)?,
                                next_date,
                                serde_json::to_string(&task.custom_fields)?,
                                next_pos,
                                task.sprint_id,
                                task.story_points,
                                serde_json::to_string(&next_checklist)?,
                                rec,
                                now,
                                now
                            ],
                        )?;
                    }
                }
            }

            tx.commit()?;
            Ok(task)
        })
    }

    pub fn delete_task(&self, id: &str) -> Result<bool> {
        self.with_conn(|conn| {
            let deleted = conn.execute("DELETE FROM tasks WHERE id = ?1", params![id])?;
            Ok(deleted > 0)
        })
    }

    pub fn claim_task(&self, input: ClaimTaskInput) -> std::result::Result<Task, RepoError> {
        let outcome = self.with_conn(|conn| {
            let Some(mut task) = Self::get_task_conn(conn, &input.task_id)? else {
                return Ok(Err(RepoError::NotFound(format!(
                    "Task not found: {}",
                    input.task_id
                ))));
            };

            if let Some(ref current_owner) = task.claimed_by_agent {
                if current_owner != &input.agent_id && !input.force {
                    return Ok(Err(RepoError::Conflict(format!(
                        "Task already claimed by {}",
                        current_owner
                    ))));
                }
            }

            let now = now_iso();
            task.claimed_by_agent = Some(input.agent_id);
            task.claimed_at = Some(now.clone());
            if task.status == "todo" || task.status == "backlog" {
                task.status = "in_progress".to_string();
                if task.started_at.is_none() {
                    task.started_at = Some(now.clone());
                }
            }
            task.updated_at = now;

            conn.execute(
                "UPDATE tasks SET
                    claimed_by_agent = ?1,
                    claimed_at = ?2,
                    status = ?3,
                    started_at = ?4,
                    updated_at = ?5
                 WHERE id = ?6",
                params![
                    task.claimed_by_agent,
                    task.claimed_at,
                    task.status,
                    task.started_at,
                    task.updated_at,
                    task.id
                ],
            )?;

            Ok(Ok(task))
        })?;

        outcome
    }

    pub fn list_sprints(&self, project_id: Option<&str>, status: Option<&str>) -> Result<Vec<Sprint>> {
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM sprints WHERE 1=1", SPRINT_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(pid) = Self::resolve_project_id_filter(conn, project_id)? {
                sql.push_str(" AND project_id = ?");
                sql_params.push(SqlValue::Text(pid));
            }
            if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND status = ?");
                sql_params.push(SqlValue::Text(st.to_string()));
            }

            sql.push_str(
                " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END ASC, created_at DESC",
            );

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_sprint)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn get_sprint(&self, id: &str) -> Result<Option<Sprint>> {
        self.with_conn(|conn| Self::get_sprint_conn(conn, id))
    }

    pub fn create_sprint(&self, input: CreateSprintInput) -> Result<Sprint> {
        self.with_conn(|conn| {
            let project = Self::get_project_by_id_or_slug_conn(conn, &input.project_id)?
                .with_context(|| format!("Project not found: {}", input.project_id))?;

            let now = now_iso();
            let sprint = Sprint {
                id: new_id(),
                project_id: project.id,
                name: input.name,
                goal: input.goal,
                status: "planned".to_string(),
                start_date: trim_non_empty(input.start_date),
                end_date: trim_non_empty(input.end_date),
                committed_points: 0,
                completed_points: 0,
                retro_went_well: String::new(),
                retro_to_improve: String::new(),
                retro_actions: String::new(),
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO sprints
                 (id, project_id, name, goal, status, start_date, end_date, committed_points, completed_points, retro_went_well, retro_to_improve, retro_actions, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    sprint.id,
                    sprint.project_id,
                    sprint.name,
                    sprint.goal,
                    sprint.status,
                    sprint.start_date,
                    sprint.end_date,
                    sprint.committed_points,
                    sprint.completed_points,
                    sprint.retro_went_well,
                    sprint.retro_to_improve,
                    sprint.retro_actions,
                    sprint.created_at,
                    sprint.updated_at
                ],
            )?;

            Ok(sprint)
        })
    }

    pub fn update_sprint(&self, id: &str, input: UpdateSprintInput) -> Result<Sprint> {
        self.with_conn(|conn| {
            let mut sprint = Self::get_sprint_conn(conn, id)?
                .with_context(|| format!("Sprint not found: {}", id))?;

            if let Some(name) = input.name {
                sprint.name = name;
            }
            if let Some(goal) = input.goal {
                sprint.goal = goal;
            }
            if let Some(start_date) = input.start_date {
                sprint.start_date = trim_non_empty(start_date);
            }
            if let Some(end_date) = input.end_date {
                sprint.end_date = trim_non_empty(end_date);
            }
            if let Some(retro_went_well) = input.retro_went_well {
                sprint.retro_went_well = retro_went_well;
            }
            if let Some(retro_to_improve) = input.retro_to_improve {
                sprint.retro_to_improve = retro_to_improve;
            }
            if let Some(retro_actions) = input.retro_actions {
                sprint.retro_actions = retro_actions;
            }
            sprint.updated_at = now_iso();

            conn.execute(
                "UPDATE sprints SET
                    name = ?1,
                    goal = ?2,
                    start_date = ?3,
                    end_date = ?4,
                    retro_went_well = ?5,
                    retro_to_improve = ?6,
                    retro_actions = ?7,
                    updated_at = ?8
                 WHERE id = ?9",
                params![
                    sprint.name,
                    sprint.goal,
                    sprint.start_date,
                    sprint.end_date,
                    sprint.retro_went_well,
                    sprint.retro_to_improve,
                    sprint.retro_actions,
                    sprint.updated_at,
                    sprint.id
                ],
            )?;

            Ok(sprint)
        })
    }

    pub fn delete_sprint(&self, id: &str) -> Result<bool> {
        self.with_conn(|conn| {
            let deleted = conn.execute("DELETE FROM sprints WHERE id = ?1", params![id])?;
            Ok(deleted > 0)
        })
    }

    pub fn start_sprint(&self, id: &str) -> std::result::Result<Sprint, RepoError> {
        let outcome = self.with_conn(|conn| {
            let Some(mut sprint) = Self::get_sprint_conn(conn, id)? else {
                return Ok(Err(RepoError::NotFound(format!("Sprint not found: {}", id))));
            };

            let active_other: Option<String> = conn
                .query_row(
                    "SELECT id FROM sprints WHERE project_id = ?1 AND status = 'active' AND id != ?2 LIMIT 1",
                    params![sprint.project_id, sprint.id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(other_id) = active_other {
                return Ok(Err(RepoError::Conflict(format!(
                    "Another sprint ({}) is already active in this project",
                    other_id
                ))));
            }

            let committed_points: i64 = conn.query_row(
                "SELECT COALESCE(SUM(COALESCE(story_points, 1)), 0) FROM tasks WHERE sprint_id = ?1",
                params![sprint.id],
                |r| r.get(0),
            )?;

            let today = Utc::now().date_naive();
            let start_date = trim_non_empty(sprint.start_date.take())
                .unwrap_or_else(|| today.format("%Y-%m-%d").to_string());
            let end_date = trim_non_empty(sprint.end_date.take()).unwrap_or_else(|| {
                (today + Duration::days(14))
                    .format("%Y-%m-%d")
                    .to_string()
            });

            sprint.status = "active".to_string();
            sprint.start_date = Some(start_date);
            sprint.end_date = Some(end_date);
            sprint.committed_points = committed_points as i32;
            sprint.updated_at = now_iso();

            conn.execute(
                "UPDATE sprints SET
                    status = ?1,
                    start_date = ?2,
                    end_date = ?3,
                    committed_points = ?4,
                    updated_at = ?5
                 WHERE id = ?6",
                params![
                    sprint.status,
                    sprint.start_date,
                    sprint.end_date,
                    sprint.committed_points,
                    sprint.updated_at,
                    sprint.id
                ],
            )?;

            Ok(Ok(sprint))
        })?;

        outcome
    }

    pub fn complete_sprint(
        &self,
        id: &str,
        input: CompleteSprintInput,
    ) -> std::result::Result<Sprint, RepoError> {
        let outcome = self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;
            let Some(mut sprint) = Self::get_sprint_conn(&tx, id)? else {
                return Ok(Err(RepoError::NotFound(format!("Sprint not found: {}", id))));
            };

            let target_sprint_id = trim_non_empty(input.move_unfinished_to_sprint_id);
            if let Some(ref target_id) = target_sprint_id {
                if target_id == &sprint.id {
                    return Ok(Err(RepoError::Validation(
                        "Cannot move unfinished tasks to the completed sprint itself".to_string(),
                    )));
                }
                if Self::get_sprint_conn(&tx, target_id)?.is_none() {
                    return Ok(Err(RepoError::NotFound(format!(
                        "Target sprint not found: {}",
                        target_id
                    ))));
                }
            }

            let completed_points: i64 = tx.query_row(
                "SELECT COALESCE(SUM(COALESCE(story_points, 1)), 0) FROM tasks WHERE sprint_id = ?1 AND status = 'done'",
                params![sprint.id],
                |r| r.get(0),
            )?;

            if let Some(v) = input.retro_went_well {
                sprint.retro_went_well = v;
            }
            if let Some(v) = input.retro_to_improve {
                sprint.retro_to_improve = v;
            }
            if let Some(v) = input.retro_actions {
                sprint.retro_actions = v;
            }

            let now = now_iso();
            sprint.status = "completed".to_string();
            sprint.completed_points = completed_points as i32;
            sprint.updated_at = now.clone();

            tx.execute(
                "UPDATE sprints SET
                    status = ?1,
                    completed_points = ?2,
                    retro_went_well = ?3,
                    retro_to_improve = ?4,
                    retro_actions = ?5,
                    updated_at = ?6
                 WHERE id = ?7",
                params![
                    sprint.status,
                    sprint.completed_points,
                    sprint.retro_went_well,
                    sprint.retro_to_improve,
                    sprint.retro_actions,
                    sprint.updated_at,
                    sprint.id
                ],
            )?;

            tx.execute(
                "UPDATE tasks SET sprint_id = ?1, updated_at = ?2 WHERE sprint_id = ?3 AND status != 'done'",
                params![target_sprint_id, now, sprint.id],
            )?;

            tx.commit()?;
            Ok(Ok(sprint))
        })?;

        outcome
    }

    pub fn get_agile_metrics(&self, id_or_slug: &str) -> Result<Option<AgileMetrics>> {
        self.with_conn(|conn| {
            let Some(project) = Self::get_project_by_id_or_slug_conn(conn, id_or_slug)? else {
                return Ok(None);
            };

            let tasks = {
                let sql = format!(
                    "SELECT {} FROM tasks WHERE project_id = ?1 ORDER BY position ASC, created_at ASC",
                    TASK_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_task)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let sprints = {
                let sql = format!(
                    "SELECT {} FROM sprints WHERE project_id = ?1 ORDER BY created_at ASC",
                    SPRINT_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_sprint)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let active_sprint = sprints.iter().find(|s| s.status == "active").cloned();

            let mut active_sprint_total_tasks = 0usize;
            let mut active_sprint_done_tasks = 0usize;
            let mut active_sprint_total_points = 0i32;
            let mut active_sprint_done_points = 0i32;
            if let Some(ref sp) = active_sprint {
                for t in tasks
                    .iter()
                    .filter(|t| t.sprint_id.as_deref() == Some(sp.id.as_str()))
                {
                    let pts = task_points(t);
                    active_sprint_total_tasks += 1;
                    active_sprint_total_points += pts;
                    if t.status == "done" {
                        active_sprint_done_tasks += 1;
                        active_sprint_done_points += pts;
                    }
                }
            }

            let mut backlog_tasks = 0usize;
            let mut backlog_points = 0i32;
            let mut blocked_tasks = 0usize;
            let mut wip_counts: HashMap<String, usize> = HashMap::new();

            let mut cycle_sum = 0.0f64;
            let mut cycle_count = 0usize;
            let mut lead_sum = 0.0f64;
            let mut lead_count = 0usize;

            let now_utc = Utc::now();
            let week_cutoff = now_utc - Duration::days(7);
            let mut weekly_completed_tasks = 0usize;
            let mut weekly_completed_points = 0i32;

            for t in &tasks {
                *wip_counts.entry(t.status.clone()).or_insert(0) += 1;
                if t.sprint_id.is_none() && t.status != "done" {
                    backlog_tasks += 1;
                    backlog_points += task_points(t);
                }
                if is_task_blocked(t) {
                    blocked_tasks += 1;
                }
                if t.status == "done" {
                    if let Some(completed_dt) = t.completed_at.as_deref().and_then(parse_rfc3339_utc) {
                        if let Some(started_dt) = t.started_at.as_deref().and_then(parse_rfc3339_utc) {
                            let hours = (completed_dt.signed_duration_since(started_dt))
                                .num_seconds() as f64
                                / 3600.0;
                            cycle_sum += hours.max(0.0);
                            cycle_count += 1;
                        }
                        if let Some(created_dt) = parse_rfc3339_utc(&t.created_at) {
                            let hours = (completed_dt.signed_duration_since(created_dt))
                                .num_seconds() as f64
                                / 3600.0;
                            lead_sum += hours.max(0.0);
                            lead_count += 1;
                        }
                        if completed_dt >= week_cutoff {
                            weekly_completed_tasks += 1;
                            weekly_completed_points += task_points(t);
                        }
                    }
                }
            }

            let avg_cycle_time_hours = if cycle_count > 0 {
                Some(cycle_sum / cycle_count as f64)
            } else {
                None
            };
            let avg_lead_time_hours = if lead_count > 0 {
                Some(lead_sum / lead_count as f64)
            } else {
                None
            };

            let burndown = if let Some(ref sp) = active_sprint {
                let today = now_utc.date_naive();
                let start = sp
                    .start_date
                    .as_deref()
                    .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
                    .unwrap_or(today);
                let raw_end = sp
                    .end_date
                    .as_deref()
                    .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
                    .unwrap_or_else(|| start + Duration::days(14));
                let end = if raw_end < start { start } else { raw_end };
                let total_days = ((end - start).num_days() + 1).clamp(1, 31) as usize;
                let total_pts = active_sprint_total_points as f64;

                let sprint_done_dates: Vec<(NaiveDate, i32)> = tasks
                    .iter()
                    .filter(|t| {
                        t.sprint_id.as_deref() == Some(sp.id.as_str()) && t.status == "done"
                    })
                    .filter_map(|t| {
                        let done_dt = t
                            .completed_at
                            .as_deref()
                            .and_then(parse_rfc3339_utc)
                            .or_else(|| parse_rfc3339_utc(&t.updated_at))?;
                        Some((done_dt.date_naive(), task_points(t)))
                    })
                    .collect();

                (0..total_days)
                    .map(|i| {
                        let day = start + Duration::days(i as i64);
                        let ideal_remaining = if total_days <= 1 {
                            0.0
                        } else {
                            total_pts * (1.0 - (i as f64) / ((total_days - 1) as f64))
                        };
                        let actual_remaining = if day > today {
                            -1.0
                        } else {
                            let done_pts: i32 = sprint_done_dates
                                .iter()
                                .filter(|(d, _)| *d <= day)
                                .map(|(_, pts)| *pts)
                                .sum();
                            (active_sprint_total_points - done_pts).max(0) as f64
                        };
                        BurndownPoint {
                            date: day.format("%Y-%m-%d").to_string(),
                            ideal_remaining,
                            actual_remaining,
                        }
                    })
                    .collect()
            } else {
                Vec::new()
            };

            let relevant_sprints: Vec<&Sprint> = sprints
                .iter()
                .filter(|s| s.status == "completed" || s.status == "active")
                .collect();
            let start_idx = relevant_sprints.len().saturating_sub(8);
            let velocity = relevant_sprints[start_idx..]
                .iter()
                .map(|s| {
                    let completed_tasks = tasks
                        .iter()
                        .filter(|t| {
                            t.sprint_id.as_deref() == Some(s.id.as_str()) && t.status == "done"
                        })
                        .count();
                    let (committed_points, completed_points) = if s.status == "active" {
                        let committed = if s.committed_points > 0 {
                            s.committed_points
                        } else {
                            active_sprint_total_points
                        };
                        (committed, active_sprint_done_points)
                    } else {
                        (s.committed_points, s.completed_points)
                    };
                    VelocityEntry {
                        sprint_id: s.id.clone(),
                        sprint_name: s.name.clone(),
                        committed_points,
                        completed_points,
                        completed_tasks,
                    }
                })
                .collect();

            Ok(Some(AgileMetrics {
                active_sprint,
                active_sprint_total_tasks,
                active_sprint_done_tasks,
                active_sprint_total_points,
                active_sprint_done_points,
                backlog_tasks,
                backlog_points,
                blocked_tasks,
                wip_counts,
                wip_limits: project.wip_limits,
                avg_cycle_time_hours,
                avg_lead_time_hours,
                weekly_completed_tasks,
                weekly_completed_points,
                burndown,
                velocity,
            }))
        })
    }

    pub fn list_milestones(&self, project_id: Option<&str>) -> Result<Vec<Milestone>> {
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM milestones WHERE 1=1", MILESTONE_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(pid) = Self::resolve_project_id_filter(conn, project_id)? {
                sql.push_str(" AND project_id = ?");
                sql_params.push(SqlValue::Text(pid));
            }

            sql.push_str(" ORDER BY due_date IS NULL ASC, due_date ASC, created_at ASC");

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_milestone)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn create_milestone(&self, input: CreateMilestoneInput) -> Result<Milestone> {
        let kind = input
            .kind
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("custom")
            .to_string();
        validate_milestone_kind(&kind)?;

        let status = input
            .status
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("upcoming")
            .to_string();
        validate_milestone_status(&status)?;

        self.with_conn(|conn| {
            let project = Self::get_project_by_id_or_slug_conn(conn, &input.project_id)?
                .with_context(|| format!("Project not found: {}", input.project_id))?;

            let now = now_iso();
            let milestone = Milestone {
                id: new_id(),
                project_id: project.id,
                title: input.title,
                description: input.description,
                kind,
                due_date: input.due_date,
                status,
                depends_on: input.depends_on.unwrap_or_default(),
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO milestones
                 (id, project_id, title, description, kind, due_date, status, depends_on, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    milestone.id,
                    milestone.project_id,
                    milestone.title,
                    milestone.description,
                    milestone.kind,
                    milestone.due_date,
                    milestone.status,
                    serde_json::to_string(&milestone.depends_on)?,
                    milestone.created_at,
                    milestone.updated_at
                ],
            )?;

            Ok(milestone)
        })
    }

    pub fn update_milestone(&self, id: &str, input: UpdateMilestoneInput) -> Result<Milestone> {
        if let Some(ref kind) = input.kind {
            validate_milestone_kind(kind)?;
        }
        if let Some(ref status) = input.status {
            validate_milestone_status(status)?;
        }

        self.with_conn(|conn| {
            let mut milestone = Self::get_milestone_conn(conn, id)?
                .with_context(|| format!("Milestone not found: {}", id))?;

            if let Some(title) = input.title {
                milestone.title = title;
            }
            if let Some(description) = input.description {
                milestone.description = description;
            }
            if let Some(kind) = input.kind {
                milestone.kind = kind;
            }
            if let Some(due_date) = input.due_date {
                milestone.due_date = due_date;
            }
            if let Some(status) = input.status {
                milestone.status = status;
            }
            if let Some(depends_on) = input.depends_on {
                milestone.depends_on = depends_on;
            }
            milestone.updated_at = now_iso();

            conn.execute(
                "UPDATE milestones SET
                    title = ?1,
                    description = ?2,
                    kind = ?3,
                    due_date = ?4,
                    status = ?5,
                    depends_on = ?6,
                    updated_at = ?7
                 WHERE id = ?8",
                params![
                    milestone.title,
                    milestone.description,
                    milestone.kind,
                    milestone.due_date,
                    milestone.status,
                    serde_json::to_string(&milestone.depends_on)?,
                    milestone.updated_at,
                    milestone.id
                ],
            )?;

            Ok(milestone)
        })
    }

    pub fn delete_milestone(&self, id: &str) -> Result<bool> {
        self.with_conn(|conn| {
            let deleted = conn.execute("DELETE FROM milestones WHERE id = ?1", params![id])?;
            Ok(deleted > 0)
        })
    }

    pub fn upsert_agent_heartbeat(&self, input: AgentHeartbeatInput) -> Result<AgentPresence> {
        if AgentState::parse(&input.state).is_none() {
            bail!("Invalid agent state: {}", input.state);
        }

        self.with_conn(|conn| {
            let resolved_project_id = match input
                .project_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(pid) => Self::get_project_by_id_or_slug_conn(conn, pid)?.map(|p| p.id),
                None => None,
            };

            let resolved_task_id = match input
                .task_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(tid) => Self::get_task_conn(conn, tid)?.map(|t| t.id),
                None => None,
            };

            let agent = AgentPresence {
                agent_id: input.agent_id,
                agent_name: input.agent_name,
                project_id: resolved_project_id,
                task_id: resolved_task_id,
                state: input.state,
                current_action: input.current_action,
                workspace: input.workspace,
                branch: input.branch,
                metadata: input.metadata.unwrap_or_else(|| serde_json::json!({})),
                last_heartbeat: now_iso(),
            };

            conn.execute(
                "INSERT INTO agent_presence
                 (agent_id, agent_name, project_id, task_id, state, current_action, workspace, branch, metadata, last_heartbeat)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(agent_id) DO UPDATE SET
                    agent_name = excluded.agent_name,
                    project_id = excluded.project_id,
                    task_id = excluded.task_id,
                    state = excluded.state,
                    current_action = excluded.current_action,
                    workspace = excluded.workspace,
                    branch = excluded.branch,
                    metadata = excluded.metadata,
                    last_heartbeat = excluded.last_heartbeat",
                params![
                    agent.agent_id,
                    agent.agent_name,
                    agent.project_id,
                    agent.task_id,
                    agent.state,
                    agent.current_action,
                    agent.workspace,
                    agent.branch,
                    serde_json::to_string(&agent.metadata)?,
                    agent.last_heartbeat
                ],
            )?;

            Ok(agent)
        })
    }

    pub fn list_agents(&self, project_id: Option<&str>) -> Result<Vec<AgentPresence>> {
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM agent_presence WHERE 1=1", AGENT_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(pid) = Self::resolve_project_id_filter(conn, project_id)? {
                sql.push_str(" AND project_id = ?");
                sql_params.push(SqlValue::Text(pid));
            }

            sql.push_str(" ORDER BY last_heartbeat DESC");

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_agent)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn add_log(&self, input: CreateLogInput) -> Result<LogEntry> {
        if LogKind::parse(&input.kind).is_none() {
            bail!("Invalid log kind: {}", input.kind);
        }

        self.with_conn(|conn| {
            let project = Self::get_project_by_id_or_slug_conn(conn, &input.project_id)?
                .with_context(|| format!("Project not found: {}", input.project_id))?;

            let entry = LogEntry {
                id: new_id(),
                project_id: project.id,
                task_id: input.task_id.filter(|s| !s.trim().is_empty()),
                kind: input.kind,
                author: input.author,
                title: input.title,
                body: input.body,
                links: input.links.unwrap_or_default(),
                created_at: now_iso(),
            };

            conn.execute(
                "INSERT INTO logs
                 (id, project_id, task_id, kind, author, title, body, links, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    entry.id,
                    entry.project_id,
                    entry.task_id,
                    entry.kind,
                    entry.author,
                    entry.title,
                    entry.body,
                    serde_json::to_string(&entry.links)?,
                    entry.created_at
                ],
            )?;

            Ok(entry)
        })
    }

    pub fn list_logs(
        &self,
        project_id: Option<&str>,
        kind: Option<&str>,
        limit: usize,
    ) -> Result<Vec<LogEntry>> {
        let capped_limit = limit.clamp(1, 500) as i64;
        self.with_conn(|conn| {
            let mut sql = format!("SELECT {} FROM logs WHERE 1=1", LOG_COLS);
            let mut sql_params: Vec<SqlValue> = Vec::new();

            if let Some(pid) = Self::resolve_project_id_filter(conn, project_id)? {
                sql.push_str(" AND project_id = ?");
                sql_params.push(SqlValue::Text(pid));
            }
            if let Some(k) = kind.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND kind = ?");
                sql_params.push(SqlValue::Text(k.to_string()));
            }

            sql.push_str(" ORDER BY created_at DESC LIMIT ?");
            sql_params.push(SqlValue::Integer(capped_limit));

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_log)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn list_module_items(
        &self,
        project_id: &str,
        module_id: Option<&str>,
        status: Option<&str>,
    ) -> Result<Vec<ModuleItem>> {
        self.with_conn(|conn| {
            let resolved_pid = Self::get_project_by_id_or_slug_conn(conn, project_id)?
                .map(|p| p.id)
                .unwrap_or_else(|| project_id.to_string());

            let mut sql = format!(
                "SELECT {} FROM module_items WHERE project_id = ?",
                MODULE_ITEM_COLS
            );
            let mut sql_params: Vec<SqlValue> = vec![SqlValue::Text(resolved_pid)];

            if let Some(mid) = module_id.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND module_id = ?");
                sql_params.push(SqlValue::Text(mid.to_string()));
            }
            if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty()) {
                sql.push_str(" AND status = ?");
                sql_params.push(SqlValue::Text(st.to_string()));
            }

            sql.push_str(" ORDER BY position ASC, updated_at DESC");

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(sql_params), row_to_module_item)?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            Ok(out)
        })
    }

    pub fn get_module_item(&self, id: &str) -> Result<Option<ModuleItem>> {
        self.with_conn(|conn| Self::get_module_item_conn(conn, id))
    }

    pub fn upsert_module_item(&self, input: UpsertModuleItemInput) -> Result<ModuleItem> {
        self.with_conn(|conn| {
            let project = Self::get_project_by_id_or_slug_conn(conn, &input.project_id)?
                .with_context(|| format!("Project not found: {}", input.project_id))?;

            let now = now_iso();

            if let Some(ref existing_id) = input.id {
                if let Some(mut item) = Self::get_module_item_conn(conn, existing_id)? {
                    item.title = input.title;
                    if let Some(status) = input.status {
                        item.status = status;
                    }
                    if let Some(item_type) = input.item_type {
                        item.item_type = item_type;
                    }
                    if !input.data.is_null() {
                        item.data = input.data;
                    }
                    if let Some(position) = input.position {
                        item.position = position;
                    }
                    item.updated_at = now;

                    conn.execute(
                        "UPDATE module_items SET
                            title = ?1,
                            status = ?2,
                            item_type = ?3,
                            data_json = ?4,
                            position = ?5,
                            updated_at = ?6
                         WHERE id = ?7",
                        params![
                            item.title,
                            item.status,
                            item.item_type,
                            serde_json::to_string(&item.data)?,
                            item.position,
                            item.updated_at,
                            item.id
                        ],
                    )?;

                    return Ok(item);
                }
            }

            let data = if input.data.is_null() {
                serde_json::json!({})
            } else {
                input.data
            };

            let item = ModuleItem {
                id: input.id.unwrap_or_else(new_id),
                project_id: project.id,
                module_id: input.module_id,
                item_type: input.item_type.unwrap_or_else(|| "item".to_string()),
                title: input.title,
                status: input.status.unwrap_or_else(|| "open".to_string()),
                data,
                position: input.position.unwrap_or(0.0),
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO module_items
                 (id, project_id, module_id, item_type, title, status, data_json, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    item.id,
                    item.project_id,
                    item.module_id,
                    item.item_type,
                    item.title,
                    item.status,
                    serde_json::to_string(&item.data)?,
                    item.position,
                    item.created_at,
                    item.updated_at
                ],
            )?;

            Ok(item)
        })
    }

    pub fn delete_module_item(&self, id: &str) -> Result<bool> {
        self.with_conn(|conn| {
            let deleted = conn.execute("DELETE FROM module_items WHERE id = ?1", params![id])?;
            Ok(deleted > 0)
        })
    }

    pub fn get_project_context(&self, id_or_slug: &str) -> Result<Option<ProjectContext>> {
        self.with_conn(|conn| {
            let Some(project) = Self::get_project_by_id_or_slug_conn(conn, id_or_slug)? else {
                return Ok(None);
            };

            let active_agents = {
                let sql = format!(
                    "SELECT {} FROM agent_presence WHERE project_id = ?1 ORDER BY last_heartbeat DESC",
                    AGENT_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_agent)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let open_tasks = {
                let sql = format!(
                    "SELECT {} FROM tasks WHERE project_id = ?1 AND status != 'done' ORDER BY position ASC, created_at ASC",
                    TASK_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_task)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let milestones = {
                let sql = format!(
                    "SELECT {} FROM milestones WHERE project_id = ?1 ORDER BY due_date IS NULL ASC, due_date ASC, created_at ASC",
                    MILESTONE_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_milestone)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let recent_logs = {
                let sql = format!(
                    "SELECT {} FROM logs WHERE project_id = ?1 ORDER BY created_at DESC LIMIT 15",
                    LOG_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_log)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let blockers = {
                let sql = format!(
                    "SELECT {} FROM logs WHERE project_id = ?1 AND kind = 'blocker' ORDER BY created_at DESC LIMIT 10",
                    LOG_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![project.id], row_to_log)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let module_counts = {
                let mut stmt = conn.prepare(
                    "SELECT module_id, COUNT(*) FROM module_items WHERE project_id = ?1 GROUP BY module_id",
                )?;
                let rows = stmt.query_map(params![project.id], |r| {
                    let module_id: String = r.get(0)?;
                    let count: i64 = r.get(1)?;
                    Ok((module_id, count.max(0) as usize))
                })?;
                let mut map = HashMap::new();
                for r in rows {
                    let (k, v) = r?;
                    map.insert(k, v);
                }
                map
            };

            let active_sprint = {
                let sql = format!(
                    "SELECT {} FROM sprints WHERE project_id = ?1 AND status = 'active' ORDER BY created_at DESC LIMIT 1",
                    SPRINT_COLS
                );
                conn.query_row(&sql, params![project.id], row_to_sprint)
                    .optional()?
            };

            Ok(Some(ProjectContext {
                project,
                active_agents,
                open_tasks,
                milestones,
                recent_logs,
                blockers,
                module_counts,
                active_sprint,
            }))
        })
    }

    pub fn get_dashboard_summary(&self) -> Result<DashboardSummary> {
        self.with_conn(|conn| {
            let projects = {
                let sql = format!("SELECT {} FROM projects ORDER BY updated_at DESC", PROJECT_COLS);
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_project)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let agents = {
                let sql = format!(
                    "SELECT {} FROM agent_presence ORDER BY last_heartbeat DESC",
                    AGENT_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_agent)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let review_tasks = {
                let mut stmt = conn.prepare(
                    "SELECT t.id, t.project_id, t.title, t.description, t.status, t.priority,
                            t.assignee, t.claimed_by_agent, t.claimed_at, t.tags, t.due_date,
                            t.custom_fields, t.position, t.sprint_id, t.story_points, t.started_at,
                            t.completed_at, t.blocked_reason, t.checklist_json, t.is_focus, t.recurrence,
                            t.created_at, t.updated_at
                     FROM tasks t
                     JOIN projects p ON t.project_id = p.id
                     WHERE p.lifecycle = 'active' AND t.status IN ('in_review', 'advisor_review')
                     ORDER BY t.updated_at DESC",
                )?;
                let rows = stmt.query_map([], row_to_task)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let recent_blockers = {
                let mut stmt = conn.prepare(
                    "SELECT l.id, l.project_id, l.task_id, l.kind, l.author, l.title,
                            l.body, l.links, l.created_at
                     FROM logs l
                     JOIN projects p ON l.project_id = p.id
                     WHERE p.lifecycle = 'active' AND l.kind = 'blocker'
                     ORDER BY l.created_at DESC
                     LIMIT 10",
                )?;
                let rows = stmt.query_map([], row_to_log)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let upcoming_milestones = {
                let mut stmt = conn.prepare(
                    "SELECT m.id, m.project_id, m.title, m.description, m.kind, m.due_date,
                            m.status, m.depends_on, m.created_at, m.updated_at
                     FROM milestones m
                     JOIN projects p ON m.project_id = p.id
                     WHERE p.lifecycle = 'active' AND m.status != 'completed'
                     ORDER BY m.due_date IS NULL ASC, m.due_date ASC, m.created_at ASC
                     LIMIT 10",
                )?;
                let rows = stmt.query_map([], row_to_milestone)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let all_active_sprints = {
                let sql = format!(
                    "SELECT {} FROM sprints WHERE status = 'active' ORDER BY created_at DESC",
                    SPRINT_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_sprint)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let all_tasks = {
                let sql = format!(
                    "SELECT {} FROM tasks ORDER BY updated_at DESC, position ASC",
                    TASK_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_task)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let active_project_ids: HashSet<&str> = projects
                .iter()
                .filter(|p| p.lifecycle == "active")
                .map(|p| p.id.as_str())
                .collect();

            let active_sprints: Vec<Sprint> = all_active_sprints
                .iter()
                .filter(|s| active_project_ids.contains(s.project_id.as_str()))
                .cloned()
                .collect();

            let week_cutoff = Utc::now() - Duration::days(7);
            let mut blocked_tasks = Vec::new();
            let mut weekly_completed_tasks = 0usize;
            let mut weekly_completed_points = 0i32;
            let mut tasks_by_project: HashMap<&str, Vec<&Task>> = HashMap::new();

            for t in &all_tasks {
                tasks_by_project
                    .entry(t.project_id.as_str())
                    .or_default()
                    .push(t);

                if active_project_ids.contains(t.project_id.as_str()) {
                    if is_task_blocked(t) {
                        blocked_tasks.push(t.clone());
                    }
                    if task_completed_since(t, week_cutoff) {
                        weekly_completed_tasks += 1;
                        weekly_completed_points += task_points(t);
                    }
                }
            }

            let project_health: Vec<ProjectHealth> = projects
                .iter()
                .map(|p| {
                    let proj_tasks = tasks_by_project
                        .get(p.id.as_str())
                        .map(Vec::as_slice)
                        .unwrap_or(&[]);
                    let mut open_tasks = 0usize;
                    let mut done_tasks = 0usize;
                    let mut proj_blocked = 0usize;
                    let mut in_review_tasks = 0usize;
                    let mut proj_weekly_completed = 0usize;

                    for t in proj_tasks {
                        if t.status == "done" {
                            done_tasks += 1;
                            if task_completed_since(t, week_cutoff) {
                                proj_weekly_completed += 1;
                            }
                        } else {
                            open_tasks += 1;
                            if is_task_blocked(t) {
                                proj_blocked += 1;
                            }
                            if t.status == "in_review" || t.status == "advisor_review" {
                                in_review_tasks += 1;
                            }
                        }
                    }

                    let active_sprint = all_active_sprints.iter().find(|s| s.project_id == p.id);
                    let (active_sprint_name, active_sprint_done_points, active_sprint_total_points) =
                        match active_sprint {
                            Some(sp) => {
                                let mut sp_done = 0i32;
                                let mut sp_total = 0i32;
                                for t in proj_tasks
                                    .iter()
                                    .filter(|t| t.sprint_id.as_deref() == Some(sp.id.as_str()))
                                {
                                    let pts = task_points(t);
                                    sp_total += pts;
                                    if t.status == "done" {
                                        sp_done += pts;
                                    }
                                }
                                (Some(sp.name.clone()), sp_done, sp_total)
                            }
                            None => (None, 0, 0),
                        };

                    ProjectHealth {
                        project_id: p.id.clone(),
                        open_tasks,
                        done_tasks,
                        blocked_tasks: proj_blocked,
                        in_review_tasks,
                        active_sprint_name,
                        active_sprint_done_points,
                        active_sprint_total_points,
                        weekly_completed_tasks: proj_weekly_completed,
                    }
                })
                .collect();

            Ok(DashboardSummary {
                projects,
                agents,
                review_tasks,
                recent_blockers,
                upcoming_milestones,
                active_sprints,
                project_health,
                blocked_tasks,
                weekly_completed_tasks,
                weekly_completed_points,
            })
        })
    }

    pub fn import_project_json(&self, bundle: Value) -> Result<Project> {
        let proj_val = bundle
            .get("project")
            .context("Missing 'project' field in import bundle")?
            .clone();
        let imported_proj: ImportProjectData =
            serde_json::from_value(proj_val).context("Invalid 'project' object in import bundle")?;

        let imported_tasks: Vec<ImportTaskData> = match bundle.get("tasks") {
            Some(v) if !v.is_null() => serde_json::from_value(v.clone())?,
            _ => Vec::new(),
        };
        let imported_milestones: Vec<ImportMilestoneData> = match bundle.get("milestones") {
            Some(v) if !v.is_null() => serde_json::from_value(v.clone())?,
            _ => Vec::new(),
        };
        let imported_logs: Vec<ImportLogData> = match bundle.get("logs") {
            Some(v) if !v.is_null() => serde_json::from_value(v.clone())?,
            _ => Vec::new(),
        };
        let imported_items: Vec<ImportModuleItemData> = match bundle.get("module_items") {
            Some(v) if !v.is_null() => serde_json::from_value(v.clone())?,
            _ => Vec::new(),
        };

        self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;
            let now = now_iso();

            let template_id = imported_proj
                .template_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("dev")
                .to_string();
            let tpl = Self::get_template_conn(&tx, &template_id)?;

            let enabled_modules = imported_proj.enabled_modules.unwrap_or_else(|| {
                tpl.as_ref()
                    .map(|t| t.default_modules.clone())
                    .unwrap_or_else(default_modules)
            });
            let columns = imported_proj.columns.unwrap_or_else(|| {
                tpl.as_ref()
                    .map(|t| t.columns.clone())
                    .unwrap_or_else(default_columns)
            });

            let lifecycle = imported_proj
                .lifecycle
                .as_deref()
                .and_then(ProjectLifecycle::parse)
                .map(|l| l.as_str().to_string())
                .unwrap_or_else(|| ProjectLifecycle::Active.as_str().to_string());

            let domain = imported_proj
                .domain
                .as_deref()
                .map(str::trim)
                .filter(|d| is_valid_domain(d))
                .unwrap_or_else(|| infer_domain_from_template(&template_id))
                .to_string();

            let base_slug = match imported_proj
                .slug
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(s) => slugify(s),
                None => slugify(&imported_proj.name),
            };
            let slug = Self::unique_slug_conn(&tx, &base_slug)?;

            let project = Project {
                id: new_id(),
                slug,
                name: imported_proj.name,
                description: imported_proj.description,
                lifecycle,
                domain,
                template_id,
                enabled_modules,
                columns,
                wip_limits: imported_proj.wip_limits.unwrap_or_else(default_wip_limits),
                repo_path: imported_proj.repo_path,
                resume_summary: imported_proj.resume_summary,
                custom_fields: imported_proj
                    .custom_fields
                    .unwrap_or_else(|| serde_json::json!({})),
                created_at: now.clone(),
                updated_at: now.clone(),
            };

            tx.execute(
                "INSERT INTO projects
                 (id, slug, name, description, lifecycle, domain, template_id, enabled_modules, columns_json, wip_limits_json, repo_path, resume_summary, custom_fields, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                params![
                    project.id,
                    project.slug,
                    project.name,
                    project.description,
                    project.lifecycle,
                    project.domain,
                    project.template_id,
                    serde_json::to_string(&project.enabled_modules)?,
                    serde_json::to_string(&project.columns)?,
                    serde_json::to_string(&project.wip_limits)?,
                    project.repo_path,
                    project.resume_summary,
                    serde_json::to_string(&project.custom_fields)?,
                    project.created_at,
                    project.updated_at
                ],
            )?;

            let mut task_id_map: HashMap<String, String> = HashMap::new();
            for (idx, t) in imported_tasks.into_iter().enumerate() {
                let new_task_id = new_id();
                if let Some(old_id) = t.id {
                    task_id_map.insert(old_id, new_task_id.clone());
                }
                let priority = t
                    .priority
                    .as_deref()
                    .and_then(Priority::parse)
                    .map(|p| p.as_str().to_string())
                    .unwrap_or_else(|| "medium".to_string());
                let status = t.status.unwrap_or_else(|| "todo".to_string());
                let created_at = t.created_at.unwrap_or_else(|| now.clone());
                let updated_at = t.updated_at.unwrap_or_else(|| now.clone());
                let tags_json = serde_json::to_string(&t.tags.unwrap_or_default())?;
                let cf_json = serde_json::to_string(
                    &t.custom_fields.unwrap_or_else(|| serde_json::json!({})),
                )?;
                let blocked_reason = trim_non_empty(t.blocked_reason);
                let checklist_json = serde_json::to_string(&t.checklist.unwrap_or_default())?;
                let is_focus = i64::from(t.is_focus.unwrap_or(false));
                let recurrence = trim_non_empty(t.recurrence).filter(|r| is_valid_recurrence(r));

                tx.execute(
                    "INSERT INTO tasks
                     (id, project_id, title, description, status, priority, assignee, claimed_by_agent, claimed_at, tags, due_date, custom_fields, position, sprint_id, story_points, started_at, completed_at, blocked_reason, checklist_json, is_focus, recurrence, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL, ?8, ?9, ?10, ?11, NULL, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
                    params![
                        new_task_id,
                        project.id,
                        t.title,
                        t.description,
                        status,
                        priority,
                        t.assignee,
                        tags_json,
                        t.due_date,
                        cf_json,
                        t.position.unwrap_or((idx + 1) as f64),
                        t.story_points,
                        t.started_at,
                        t.completed_at,
                        blocked_reason,
                        checklist_json,
                        is_focus,
                        recurrence,
                        created_at,
                        updated_at
                    ],
                )?;
            }

            let mut milestone_id_map: HashMap<String, String> = HashMap::new();
            let mut prepared_milestones = Vec::with_capacity(imported_milestones.len());
            for m in imported_milestones {
                let new_ms_id = new_id();
                if let Some(ref old_id) = m.id {
                    milestone_id_map.insert(old_id.clone(), new_ms_id.clone());
                }
                prepared_milestones.push((new_ms_id, m));
            }
            for (new_ms_id, m) in prepared_milestones {
                let kind = m
                    .kind
                    .as_deref()
                    .filter(|k| validate_milestone_kind(k).is_ok())
                    .unwrap_or("custom")
                    .to_string();
                let status = m
                    .status
                    .as_deref()
                    .filter(|s| validate_milestone_status(s).is_ok())
                    .unwrap_or("upcoming")
                    .to_string();
                let depends_on: Vec<String> = m
                    .depends_on
                    .unwrap_or_default()
                    .into_iter()
                    .map(|dep| milestone_id_map.get(&dep).cloned().unwrap_or(dep))
                    .collect();
                let created_at = m.created_at.unwrap_or_else(|| now.clone());
                let updated_at = m.updated_at.unwrap_or_else(|| now.clone());

                tx.execute(
                    "INSERT INTO milestones
                     (id, project_id, title, description, kind, due_date, status, depends_on, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        new_ms_id,
                        project.id,
                        m.title,
                        m.description,
                        kind,
                        m.due_date,
                        status,
                        serde_json::to_string(&depends_on)?,
                        created_at,
                        updated_at
                    ],
                )?;
            }

            for l in imported_logs {
                let kind = l
                    .kind
                    .as_deref()
                    .and_then(LogKind::parse)
                    .map(|k| k.as_str().to_string())
                    .unwrap_or_else(|| "progress".to_string());
                let mapped_task_id = l
                    .task_id
                    .and_then(|old_tid| task_id_map.get(&old_tid).cloned());
                let created_at = l.created_at.unwrap_or_else(|| now.clone());

                tx.execute(
                    "INSERT INTO logs
                     (id, project_id, task_id, kind, author, title, body, links, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    params![
                        new_id(),
                        project.id,
                        mapped_task_id,
                        kind,
                        l.author,
                        l.title,
                        l.body,
                        serde_json::to_string(&l.links.unwrap_or_default())?,
                        created_at
                    ],
                )?;
            }

            for item in imported_items {
                let data = if item.data.is_null() {
                    serde_json::json!({})
                } else {
                    item.data
                };
                let created_at = item.created_at.unwrap_or_else(|| now.clone());
                let updated_at = item.updated_at.unwrap_or_else(|| now.clone());

                tx.execute(
                    "INSERT INTO module_items
                     (id, project_id, module_id, item_type, title, status, data_json, position, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        new_id(),
                        project.id,
                        item.module_id,
                        item.item_type.unwrap_or_else(|| "item".to_string()),
                        item.title,
                        item.status.unwrap_or_else(|| "open".to_string()),
                        serde_json::to_string(&data)?,
                        item.position.unwrap_or(0.0),
                        created_at,
                        updated_at
                    ],
                )?;
            }

            tx.commit()?;
            Ok(project)
        })
    }

    pub fn list_inbox(&self, status: Option<&str>) -> Result<Vec<InboxItem>> {
        self.with_conn(|conn| Self::list_inbox_conn(conn, status))
    }

    pub fn create_inbox_item(&self, input: CreateInboxItemInput) -> Result<InboxItem> {
        let title = input.title.trim().to_string();
        if title.is_empty() {
            bail!("Inbox item title cannot be empty");
        }

        let domain = input
            .domain
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("life")
            .to_string();
        if !is_valid_domain(&domain) {
            bail!("Invalid domain: {}", domain);
        }

        self.with_conn(|conn| {
            let now = now_iso();
            let item = InboxItem {
                id: new_id(),
                title,
                notes: input.notes,
                domain,
                status: "open".to_string(),
                promoted_task_id: None,
                created_at: now.clone(),
                updated_at: now,
            };

            conn.execute(
                "INSERT INTO inbox_items
                 (id, title, notes, domain, status, promoted_task_id, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item.id,
                    item.title,
                    item.notes,
                    item.domain,
                    item.status,
                    item.promoted_task_id,
                    item.created_at,
                    item.updated_at
                ],
            )?;

            Ok(item)
        })
    }

    pub fn update_inbox_item(&self, id: &str, input: UpdateInboxItemInput) -> Result<InboxItem> {
        if let Some(ref dm) = input.domain {
            if !is_valid_domain(dm.trim()) {
                bail!("Invalid domain: {}", dm);
            }
        }
        if let Some(ref st) = input.status {
            validate_inbox_status(st.trim())?;
        }

        self.with_conn(|conn| {
            let mut item = Self::get_inbox_item_conn(conn, id)?
                .with_context(|| format!("Inbox item not found: {}", id))?;

            if let Some(title) = input.title {
                let trimmed = title.trim().to_string();
                if trimmed.is_empty() {
                    bail!("Inbox item title cannot be empty");
                }
                item.title = trimmed;
            }
            if let Some(notes) = input.notes {
                item.notes = notes;
            }
            if let Some(domain) = input.domain {
                item.domain = domain.trim().to_string();
            }
            if let Some(status) = input.status {
                item.status = status.trim().to_string();
            }
            item.updated_at = now_iso();

            conn.execute(
                "UPDATE inbox_items SET
                    title = ?1,
                    notes = ?2,
                    domain = ?3,
                    status = ?4,
                    updated_at = ?5
                 WHERE id = ?6",
                params![
                    item.title,
                    item.notes,
                    item.domain,
                    item.status,
                    item.updated_at,
                    item.id
                ],
            )?;

            Ok(item)
        })
    }

    pub fn delete_inbox_item(&self, id: &str) -> Result<bool> {
        self.with_conn(|conn| {
            let deleted = conn.execute("DELETE FROM inbox_items WHERE id = ?1", params![id])?;
            Ok(deleted > 0)
        })
    }

    pub fn promote_inbox_item(
        &self,
        id: &str,
        input: PromoteInboxInput,
    ) -> std::result::Result<(InboxItem, Task), RepoError> {
        let outcome = self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;

            let Some(mut item) = Self::get_inbox_item_conn(&tx, id)? else {
                return Ok(Err(RepoError::NotFound(format!(
                    "Inbox item not found: {}",
                    id
                ))));
            };

            let Some(project) = Self::get_project_by_id_or_slug_conn(&tx, &input.project_id)?
            else {
                return Ok(Err(RepoError::NotFound(format!(
                    "Project not found: {}",
                    input.project_id
                ))));
            };

            let priority = input
                .priority
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("medium")
                .to_string();
            if Priority::parse(&priority).is_none() {
                return Ok(Err(RepoError::Validation(format!(
                    "Invalid priority: {}",
                    priority
                ))));
            }

            let max_pos: Option<f64> = tx.query_row(
                "SELECT MAX(position) FROM tasks WHERE project_id = ?1 AND status = 'todo'",
                params![project.id],
                |r| r.get(0),
            )?;
            let position = max_pos.map(|m| m + 1.0).unwrap_or(1.0);

            let now = now_iso();
            let task = Task {
                id: new_id(),
                project_id: project.id,
                title: item.title.clone(),
                description: item.notes.clone(),
                status: "todo".to_string(),
                priority,
                assignee: None,
                claimed_by_agent: None,
                claimed_at: None,
                tags: Vec::new(),
                due_date: trim_non_empty(input.due_date),
                custom_fields: serde_json::json!({}),
                position,
                sprint_id: None,
                story_points: None,
                started_at: None,
                completed_at: None,
                blocked_reason: None,
                checklist: Vec::new(),
                is_focus: input.is_focus.unwrap_or(false),
                recurrence: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            };

            tx.execute(
                "INSERT INTO tasks
                 (id, project_id, title, description, status, priority, assignee, claimed_by_agent, claimed_at, tags, due_date, custom_fields, position, sprint_id, story_points, started_at, completed_at, blocked_reason, checklist_json, is_focus, recurrence, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)",
                params![
                    task.id,
                    task.project_id,
                    task.title,
                    task.description,
                    task.status,
                    task.priority,
                    task.assignee,
                    task.claimed_by_agent,
                    task.claimed_at,
                    serde_json::to_string(&task.tags)?,
                    task.due_date,
                    serde_json::to_string(&task.custom_fields)?,
                    task.position,
                    task.sprint_id,
                    task.story_points,
                    task.started_at,
                    task.completed_at,
                    task.blocked_reason,
                    serde_json::to_string(&task.checklist)?,
                    i64::from(task.is_focus),
                    task.recurrence,
                    task.created_at,
                    task.updated_at
                ],
            )?;

            item.status = "promoted".to_string();
            item.promoted_task_id = Some(task.id.clone());
            item.updated_at = now;

            tx.execute(
                "UPDATE inbox_items SET status = ?1, promoted_task_id = ?2, updated_at = ?3 WHERE id = ?4",
                params![item.status, item.promoted_task_id, item.updated_at, item.id],
            )?;

            tx.commit()?;
            Ok(Ok((item, task)))
        })?;

        outcome
    }

    pub fn get_today_summary(&self) -> Result<TodaySummary> {
        let today = Utc::now().format("%Y-%m-%d").to_string();

        self.with_conn(|conn| {
            let active_projects = {
                let sql = format!(
                    "SELECT {} FROM projects WHERE lifecycle = 'active' ORDER BY updated_at DESC",
                    PROJECT_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_project)?;
                let mut list = Vec::new();
                for r in rows {
                    list.push(r?);
                }
                list
            };

            let project_map: HashMap<&str, &Project> = active_projects
                .iter()
                .map(|p| (p.id.as_str(), p))
                .collect();

            let active_sprint_ids: HashSet<String> = {
                let mut stmt = conn.prepare("SELECT id FROM sprints WHERE status = 'active'")?;
                let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
                let mut set = HashSet::new();
                for r in rows {
                    set.insert(r?);
                }
                set
            };

            let open_tasks = {
                let sql = format!(
                    "SELECT {} FROM tasks WHERE status != 'done' ORDER BY position ASC, created_at ASC",
                    TASK_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_task)?;
                let mut list = Vec::new();
                for r in rows {
                    let t = r?;
                    if project_map.contains_key(t.project_id.as_str()) {
                        list.push(t);
                    }
                }
                list
            };

            let mut focus_tasks = Vec::new();
            let mut overdue_tasks = Vec::new();
            let mut due_today_tasks = Vec::new();
            let mut active_sprint_tasks = Vec::new();

            for t in open_tasks {
                if t.is_focus {
                    focus_tasks.push(t.clone());
                }
                if let Some(ref raw_due) = t.due_date {
                    let d = raw_due.trim();
                    if !d.is_empty() {
                        if d.starts_with(&today) {
                            due_today_tasks.push(t.clone());
                        } else if d < today.as_str() {
                            overdue_tasks.push(t.clone());
                        }
                    }
                }
                if active_sprint_tasks.len() < 20
                    && t.sprint_id
                        .as_deref()
                        .is_some_and(|sid| active_sprint_ids.contains(sid))
                    && matches!(t.status.as_str(), "in_progress" | "todo" | "in_review")
                {
                    active_sprint_tasks.push(t);
                }
            }

            let habits = {
                let sql = format!(
                    "SELECT {} FROM module_items WHERE module_id = 'habits' AND status = 'active' ORDER BY position ASC, created_at ASC",
                    MODULE_ITEM_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_module_item)?;
                let mut list = Vec::new();
                for r in rows {
                    let item = r?;
                    if let Some(proj) = project_map.get(item.project_id.as_str()) {
                        list.push(HabitSummary {
                            item,
                            project_name: proj.name.clone(),
                            project_slug: proj.slug.clone(),
                            project_domain: proj.domain.clone(),
                        });
                    }
                }
                list
            };

            let inbox = Self::list_inbox_conn(conn, Some("open"))?;

            Ok(TodaySummary {
                date: today,
                focus_tasks,
                overdue_tasks,
                due_today_tasks,
                active_sprint_tasks,
                habits,
                inbox,
            })
        })
    }

    pub fn list_weekly_reviews(&self, limit: usize) -> Result<Vec<WeeklyReview>> {
        self.with_conn(|conn| Self::list_weekly_reviews_conn(conn, limit))
    }

    pub fn upsert_weekly_review(&self, input: UpsertWeeklyReviewInput) -> Result<WeeklyReview> {
        let week_start = {
            let trimmed = input.week_start.trim();
            if trimmed.is_empty() {
                current_week_start()
            } else {
                trimmed.to_string()
            }
        };
        let energy_score = input.energy_score.unwrap_or(3).clamp(1, 5);
        let stats = match input.stats {
            Some(v) if !v.is_null() => v,
            _ => serde_json::json!({}),
        };
        let stats_json = serde_json::to_string(&stats)?;
        let now = now_iso();
        let id = new_id();

        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO weekly_reviews
                 (id, week_start, wins, drainers, next_week_focus, energy_score, stats_json, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(week_start) DO UPDATE SET
                    wins = excluded.wins,
                    drainers = excluded.drainers,
                    next_week_focus = excluded.next_week_focus,
                    energy_score = excluded.energy_score,
                    stats_json = excluded.stats_json,
                    updated_at = excluded.updated_at",
                params![
                    id,
                    week_start,
                    input.wins,
                    input.drainers,
                    input.next_week_focus,
                    energy_score,
                    stats_json,
                    now,
                    now
                ],
            )?;

            let sql = format!(
                "SELECT {} FROM weekly_reviews WHERE week_start = ?1",
                WEEKLY_REVIEW_COLS
            );
            conn.query_row(&sql, params![week_start], row_to_weekly_review)
                .context("Upserted weekly review could not be reloaded")
        })
    }

    pub fn get_current_weekly_review(&self) -> Result<CurrentWeeklyReviewResponse> {
        let now_utc = Utc::now();
        let today_date = now_utc.date_naive();
        let days_since_monday = today_date.weekday().num_days_from_monday() as i64;
        let monday = today_date - Duration::days(days_since_monday);
        let sunday = monday + Duration::days(6);
        let week_start = monday.format("%Y-%m-%d").to_string();
        let week_end = sunday.format("%Y-%m-%d").to_string();
        let week_cutoff = now_utc - Duration::days(7);
        let start_7d = (today_date - Duration::days(6))
            .format("%Y-%m-%d")
            .to_string();
        let today_str = today_date.format("%Y-%m-%d").to_string();
        let horizon_14d = (today_date + Duration::days(14))
            .format("%Y-%m-%d")
            .to_string();

        self.with_conn(|conn| {
            let review = {
                let sql = format!(
                    "SELECT {} FROM weekly_reviews WHERE week_start = ?1",
                    WEEKLY_REVIEW_COLS
                );
                conn.query_row(&sql, params![week_start], row_to_weekly_review)
                    .optional()?
            };

            let history = Self::list_weekly_reviews_conn(conn, 12)?;

            let project_domains: HashMap<String, String> = {
                let mut stmt = conn.prepare("SELECT id, domain FROM projects")?;
                let rows = stmt.query_map([], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })?;
                let mut map = HashMap::new();
                for r in rows {
                    let (id, domain) = r?;
                    map.insert(id, domain);
                }
                map
            };

            let mut completed_tasks = 0usize;
            let mut completed_points = 0i32;
            let mut completed_by_domain: HashMap<String, usize> = HashMap::new();
            completed_by_domain.insert("dev".to_string(), 0);
            completed_by_domain.insert("academic".to_string(), 0);
            completed_by_domain.insert("life".to_string(), 0);

            {
                let sql = format!(
                    "SELECT {} FROM tasks WHERE status = 'done' AND completed_at IS NOT NULL",
                    TASK_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_task)?;
                for r in rows {
                    let task = r?;
                    if task_completed_since(&task, week_cutoff) {
                        completed_tasks += 1;
                        completed_points += task_points(&task);
                        let domain = project_domains
                            .get(&task.project_id)
                            .cloned()
                            .unwrap_or_else(default_domain);
                        *completed_by_domain.entry(domain).or_insert(0) += 1;
                    }
                }
            }

            let mut habit_checkins_7d = 0usize;
            let mut habit_possible_7d = 0usize;
            {
                let sql = format!(
                    "SELECT {} FROM module_items WHERE module_id = 'habits' AND status = 'active'",
                    MODULE_ITEM_COLS
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map([], row_to_module_item)?;
                for r in rows {
                    let item = r?;
                    if let Some(arr) = item.data.get("checkins").and_then(|v| v.as_array()) {
                        let mut seen = HashSet::new();
                        for val in arr {
                            if let Some(raw) = val.as_str() {
                                let d = raw.trim();
                                if d >= start_7d.as_str()
                                    && d <= today_str.as_str()
                                    && seen.insert(d)
                                {
                                    habit_checkins_7d += 1;
                                }
                            }
                        }
                    } else if let Some(obj) = item.data.get("checkins").and_then(|v| v.as_object()) {
                        for (k, v) in obj {
                            let d = k.trim();
                            if v.as_bool() == Some(true)
                                && d >= start_7d.as_str()
                                && d <= today_str.as_str()
                            {
                                habit_checkins_7d += 1;
                            }
                        }
                    }

                    let freq = item
                        .data
                        .get("frequency")
                        .and_then(|v| v.as_str())
                        .unwrap_or("daily");
                    let default_target = if freq == "weekly" { 1 } else { 7 };
                    let target = item
                        .data
                        .get("target_per_week")
                        .and_then(|v| {
                            v.as_u64().map(|n| n as usize).or_else(|| {
                                v.as_str().and_then(|s| s.trim().parse::<usize>().ok())
                            })
                        })
                        .filter(|&n| n > 0)
                        .unwrap_or(default_target);
                    habit_possible_7d += target;
                }
            }

            let new_module_items_7d = {
                let mut stmt = conn.prepare("SELECT created_at FROM module_items")?;
                let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
                let mut count = 0usize;
                for r in rows {
                    let created_at = r?;
                    if parse_rfc3339_utc(&created_at).is_some_and(|dt| dt >= week_cutoff) {
                        count += 1;
                    }
                }
                count
            };

            let open_inbox_count: usize = conn
                .query_row(
                    "SELECT COUNT(*) FROM inbox_items WHERE status = 'open'",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .map(|c| c.max(0) as usize)?;

            let upcoming_milestones = {
                let mut stmt = conn.prepare(
                    "SELECT m.id, m.project_id, m.title, m.description, m.kind, m.due_date,
                            m.status, m.depends_on, m.created_at, m.updated_at
                     FROM milestones m
                     JOIN projects p ON m.project_id = p.id
                     WHERE p.lifecycle = 'active' AND m.status != 'completed'
                     ORDER BY m.due_date IS NULL ASC, m.due_date ASC, m.created_at ASC",
                )?;
                let rows = stmt.query_map([], row_to_milestone)?;
                let mut all_upcoming = Vec::new();
                for r in rows {
                    all_upcoming.push(r?);
                }
                let within_14d: Vec<Milestone> = all_upcoming
                    .iter()
                    .filter(|m| {
                        m.due_date
                            .as_deref()
                            .map(str::trim)
                            .filter(|d| !d.is_empty())
                            .is_some_and(|d| d <= horizon_14d.as_str())
                    })
                    .take(8)
                    .cloned()
                    .collect();
                if within_14d.is_empty() {
                    all_upcoming.into_iter().take(8).collect()
                } else {
                    within_14d
                }
            };

            let digest = WeeklyDigestStats {
                week_start: week_start.clone(),
                week_end,
                completed_tasks,
                completed_points,
                completed_by_domain,
                habit_checkins_7d,
                habit_possible_7d,
                new_module_items_7d,
                open_inbox_count,
                upcoming_milestones,
            };

            Ok(CurrentWeeklyReviewResponse {
                week_start,
                review,
                digest,
                history,
            })
        })
    }

    fn get_space_conn(conn: &Connection, id: &str) -> Result<Option<Space>> {
        let sql = format!("SELECT {} FROM spaces WHERE id = ?1", SPACE_COLS);
        Ok(conn.query_row(&sql, params![id], row_to_space).optional()?)
    }

    fn list_spaces_conn(conn: &Connection) -> Result<Vec<Space>> {
        let sql = format!(
            "SELECT {} FROM spaces ORDER BY position ASC, created_at ASC",
            SPACE_COLS
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], row_to_space)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    fn upsert_space_conn(conn: &Connection, input: UpsertSpaceInput) -> Result<Space> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            bail!("Space name cannot be empty");
        }

        let id = match trim_non_empty(input.id) {
            Some(raw) => slugify_identifier(&raw),
            None => slugify_identifier(&name),
        };
        if !is_valid_domain(&id) {
            bail!("Invalid space id: {}", id);
        }

        let icon = trim_non_empty(input.icon).unwrap_or_else(|| "●".to_string());
        let color = trim_non_empty(input.color).unwrap_or_else(|| "#6366f1".to_string());
        let position = match input.position {
            Some(pos) => pos,
            None => {
                if let Some(existing) = Self::get_space_conn(conn, &id)? {
                    existing.position
                } else {
                    let max_pos: Option<i32> =
                        conn.query_row("SELECT MAX(position) FROM spaces", [], |r| r.get(0))?;
                    max_pos.map(|m| m + 1).unwrap_or(0)
                }
            }
        };

        let now = now_iso();
        conn.execute(
            "INSERT INTO spaces (id, name, icon, color, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                icon = excluded.icon,
                color = excluded.color,
                position = excluded.position,
                updated_at = excluded.updated_at",
            params![id, name, icon, color, position, now, now],
        )?;

        Self::get_space_conn(conn, &id)?.context("Upserted space could not be reloaded")
    }

    pub fn list_spaces(&self) -> Result<Vec<Space>> {
        self.with_conn(Self::list_spaces_conn)
    }

    pub fn upsert_space(&self, input: UpsertSpaceInput) -> Result<Space> {
        self.with_conn(|conn| Self::upsert_space_conn(conn, input))
    }

    pub fn delete_space(&self, id: &str) -> std::result::Result<bool, RepoError> {
        let outcome = self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;
            let space_ids: Vec<String> = {
                let mut stmt =
                    tx.prepare("SELECT id FROM spaces ORDER BY position ASC, created_at ASC")?;
                let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
                let mut ids = Vec::new();
                for r in rows {
                    ids.push(r?);
                }
                ids
            };

            if !space_ids.iter().any(|s| s == id) {
                return Ok(Ok(false));
            }
            if space_ids.len() <= 1 {
                return Ok(Err(RepoError::Validation(
                    "Cannot delete the last remaining space".into(),
                )));
            }

            let Some(fallback_id) = space_ids.into_iter().find(|s| s != id) else {
                return Ok(Err(RepoError::Validation(
                    "Cannot delete the last remaining space".into(),
                )));
            };

            tx.execute(
                "UPDATE projects SET domain = ?1 WHERE domain = ?2",
                params![fallback_id, id],
            )?;
            tx.execute(
                "UPDATE inbox_items SET domain = ?1 WHERE domain = ?2",
                params![fallback_id, id],
            )?;
            let deleted = tx.execute("DELETE FROM spaces WHERE id = ?1", params![id])?;

            tx.commit()?;
            Ok(Ok(deleted > 0))
        })?;

        outcome
    }

    fn get_module_conn(conn: &Connection, id: &str) -> Result<Option<ModuleDefinition>> {
        let sql = format!("SELECT {} FROM custom_modules WHERE id = ?1", MODULE_COLS);
        Ok(conn
            .query_row(&sql, params![id], row_to_module)
            .optional()?)
    }

    fn list_modules_conn(conn: &Connection) -> Result<Vec<ModuleDefinition>> {
        let sql = format!(
            "SELECT {} FROM custom_modules ORDER BY is_builtin DESC, category ASC, name ASC",
            MODULE_COLS
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], row_to_module)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    fn upsert_module_conn(
        conn: &Connection,
        input: UpsertModuleInput,
    ) -> Result<ModuleDefinition> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            bail!("Module name cannot be empty");
        }

        let id = match trim_non_empty(input.id) {
            Some(raw) => slugify_identifier(&raw),
            None => slugify_identifier(&name),
        };
        if id.is_empty() || !is_valid_domain(&id) {
            bail!("Invalid module id: {}", id);
        }

        let renderer = {
            let trimmed = input.renderer.trim();
            if trimmed.is_empty() {
                "table".to_string()
            } else {
                if !is_valid_renderer(trimmed) {
                    bail!("Invalid module renderer: {}", trimmed);
                }
                trimmed.to_string()
            }
        };

        let category = {
            let trimmed = input.category.trim();
            if trimmed.is_empty() {
                "custom".to_string()
            } else {
                trimmed.to_string()
            }
        };

        let statuses: Vec<String> = {
            let cleaned: Vec<String> = input
                .statuses
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if cleaned.is_empty() {
                vec![
                    "open".to_string(),
                    "in_progress".to_string(),
                    "done".to_string(),
                ]
            } else {
                cleaned
            }
        };

        let existing = Self::get_module_conn(conn, &id)?;
        let (storage, is_builtin) = match existing {
            Some(ref m) if m.is_builtin => (m.storage.clone(), true),
            _ => ("module_items".to_string(), false),
        };

        let statuses_json = serde_json::to_string(&statuses)?;
        let fields_json = serde_json::to_string(&input.fields)?;
        let now = now_iso();

        conn.execute(
            "INSERT INTO custom_modules
             (id, name, category, description, storage, renderer, statuses_json, fields_json, is_builtin, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                category = excluded.category,
                description = excluded.description,
                storage = excluded.storage,
                renderer = excluded.renderer,
                statuses_json = excluded.statuses_json,
                fields_json = excluded.fields_json,
                is_builtin = excluded.is_builtin,
                updated_at = excluded.updated_at",
            params![
                id,
                name,
                category,
                input.description,
                storage,
                renderer,
                statuses_json,
                fields_json,
                i64::from(is_builtin),
                now,
                now
            ],
        )?;

        Self::get_module_conn(conn, &id)?.context("Upserted module could not be reloaded")
    }

    pub fn list_modules(&self) -> Result<Vec<ModuleDefinition>> {
        self.with_conn(Self::list_modules_conn)
    }

    pub fn get_module(&self, id: &str) -> Result<Option<ModuleDefinition>> {
        self.with_conn(|conn| Self::get_module_conn(conn, id))
    }

    pub fn upsert_module(&self, input: UpsertModuleInput) -> Result<ModuleDefinition> {
        self.with_conn(|conn| Self::upsert_module_conn(conn, input))
    }

    pub fn delete_module(&self, id: &str) -> std::result::Result<bool, RepoError> {
        let outcome = self.with_conn(|conn| {
            let Some(module) = Self::get_module_conn(conn, id)? else {
                return Ok(Ok(false));
            };
            if module.is_builtin {
                return Ok(Err(RepoError::Validation(
                    "Built-in modules cannot be deleted (disable them per project instead)".into(),
                )));
            }
            let deleted = conn.execute("DELETE FROM custom_modules WHERE id = ?1", params![id])?;
            Ok(Ok(deleted > 0))
        })?;

        outcome
    }

    fn get_preferences_conn(conn: &Connection) -> Result<UserPreferences> {
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM user_settings WHERE key = 'preferences'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw
            .and_then(|s| serde_json::from_str::<UserPreferences>(&s).ok())
            .unwrap_or_default())
    }

    fn save_preferences_conn(
        conn: &Connection,
        prefs: &UserPreferences,
    ) -> Result<UserPreferences> {
        let json = serde_json::to_string(prefs)?;
        let now = now_iso();
        conn.execute(
            "INSERT INTO user_settings (key, value_json, updated_at)
             VALUES ('preferences', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at",
            params![json, now],
        )?;
        Ok(prefs.clone())
    }

    pub fn get_preferences(&self) -> Result<UserPreferences> {
        self.with_conn(Self::get_preferences_conn)
    }

    pub fn save_preferences(&self, prefs: UserPreferences) -> Result<UserPreferences> {
        self.with_conn(|conn| Self::save_preferences_conn(conn, &prefs))
    }

    fn export_setup_pack_conn(conn: &Connection) -> Result<SetupPack> {
        Ok(SetupPack {
            version: 1,
            exported_at: now_iso(),
            spaces: Self::list_spaces_conn(conn)?,
            modules: Self::list_modules_conn(conn)?,
            templates: Self::list_templates_conn(conn)?,
            preferences: Self::get_preferences_conn(conn)?,
        })
    }

    pub fn export_setup_pack(&self) -> Result<SetupPack> {
        self.with_conn(Self::export_setup_pack_conn)
    }

    pub fn import_setup_pack(&self, pack: SetupPack) -> Result<SetupPack> {
        self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;

            for sp in pack.spaces {
                Self::upsert_space_conn(
                    &tx,
                    UpsertSpaceInput {
                        id: Some(sp.id),
                        name: sp.name,
                        icon: Some(sp.icon),
                        color: Some(sp.color),
                        position: Some(sp.position),
                    },
                )?;
            }

            for m in pack.modules {
                Self::upsert_module_conn(
                    &tx,
                    UpsertModuleInput {
                        id: Some(m.id),
                        name: m.name,
                        category: m.category,
                        description: m.description,
                        renderer: m.renderer,
                        statuses: m.statuses,
                        fields: m.fields,
                    },
                )?;
            }

            for tpl in pack.templates {
                Self::upsert_template_conn(&tx, tpl)?;
            }

            Self::save_preferences_conn(&tx, &pack.preferences)?;

            tx.commit()?;
            Self::export_setup_pack_conn(conn)
        })
    }
}
