use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProjectLifecycle {
    Active,
    Sidelined,
    Completed,
    Archived,
}

impl ProjectLifecycle {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Sidelined => "sidelined",
            Self::Completed => "completed",
            Self::Archived => "archived",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "active" => Some(Self::Active),
            "sidelined" => Some(Self::Sidelined),
            "completed" => Some(Self::Completed),
            "archived" => Some(Self::Archived),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Low,
    Medium,
    High,
    Urgent,
}

impl Priority {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Urgent => "urgent",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "low" => Some(Self::Low),
            "medium" => Some(Self::Medium),
            "high" => Some(Self::High),
            "urgent" => Some(Self::Urgent),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Working,
    InReview,
    Blocked,
    Idle,
}

impl AgentState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Working => "working",
            Self::InReview => "in_review",
            Self::Blocked => "blocked",
            Self::Idle => "idle",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "working" => Some(Self::Working),
            "in_review" => Some(Self::InReview),
            "blocked" => Some(Self::Blocked),
            "idle" => Some(Self::Idle),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LogKind {
    Decision,
    Handoff,
    Progress,
    Blocker,
    AdvisorNote,
    GitEvent,
}

impl LogKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Decision => "decision",
            Self::Handoff => "handoff",
            Self::Progress => "progress",
            Self::Blocker => "blocker",
            Self::AdvisorNote => "advisor_note",
            Self::GitEvent => "git_event",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "decision" => Some(Self::Decision),
            "handoff" => Some(Self::Handoff),
            "progress" => Some(Self::Progress),
            "blocker" => Some(Self::Blocker),
            "advisor_note" => Some(Self::AdvisorNote),
            "git_event" => Some(Self::GitEvent),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub default_modules: Vec<String>,
    pub columns: Vec<String>,
    pub custom_field_schema: Value,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleFieldDef {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub field_type: String,
    #[serde(default)]
    pub options: Vec<String>,
}

pub fn default_renderer() -> String {
    "table".to_string()
}

pub fn is_valid_renderer(r: &str) -> bool {
    matches!(r, "builtin" | "table" | "cards" | "board" | "checklist")
}

pub fn is_valid_recurrence(r: &str) -> bool {
    matches!(r, "daily" | "weekdays" | "weekly" | "monthly")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleDefinition {
    pub id: String,
    pub name: String,
    pub category: String,
    pub description: String,
    pub storage: String,
    #[serde(default = "default_renderer")]
    pub renderer: String,
    pub statuses: Vec<String>,
    #[serde(default)]
    pub fields: Vec<ModuleFieldDef>,
    #[serde(default)]
    pub is_builtin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertModuleInput {
    pub id: Option<String>,
    pub name: String,
    #[serde(default = "default_custom_category")]
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_renderer")]
    pub renderer: String,
    #[serde(default)]
    pub statuses: Vec<String>,
    #[serde(default)]
    pub fields: Vec<ModuleFieldDef>,
}

fn default_custom_category() -> String {
    "custom".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Space {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub position: i32,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertSpaceInput {
    pub id: Option<String>,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub position: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChecklistItem {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub done: bool,
}

pub fn default_domain() -> String {
    "dev".to_string()
}

pub fn infer_domain_from_template(template_id: &str) -> &'static str {
    match template_id {
        "thesis" | "research" => "academic",
        "life_area" | "personal_sprint" => "life",
        _ => "dev",
    }
}

pub fn is_valid_domain(domain: &str) -> bool {
    !domain.is_empty()
        && domain.len() <= 32
        && domain != "all"
        && domain
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub lifecycle: String,
    #[serde(default = "default_domain")]
    pub domain: String,
    pub template_id: String,
    pub enabled_modules: Vec<String>,
    pub columns: Vec<String>,
    #[serde(default)]
    pub wip_limits: std::collections::HashMap<String, usize>,
    pub repo_path: Option<String>,
    pub resume_summary: String,
    pub custom_fields: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateProjectInput {
    pub name: String,
    pub slug: Option<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub domain: Option<String>,
    pub template_id: Option<String>,
    pub enabled_modules: Option<Vec<String>>,
    pub columns: Option<Vec<String>>,
    #[serde(default)]
    pub wip_limits: Option<std::collections::HashMap<String, usize>>,
    pub repo_path: Option<String>,
    #[serde(default)]
    pub resume_summary: String,
    pub custom_fields: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdateProjectInput {
    pub name: Option<String>,
    pub description: Option<String>,
    pub lifecycle: Option<String>,
    pub domain: Option<String>,
    pub enabled_modules: Option<Vec<String>>,
    pub columns: Option<Vec<String>>,
    pub wip_limits: Option<std::collections::HashMap<String, usize>>,
    pub repo_path: Option<Option<String>>,
    pub resume_summary: Option<String>,
    pub custom_fields: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub description: String,
    pub status: String,
    pub priority: String,
    pub assignee: Option<String>,
    pub claimed_by_agent: Option<String>,
    pub claimed_at: Option<String>,
    pub tags: Vec<String>,
    pub due_date: Option<String>,
    pub custom_fields: Value,
    pub position: f64,
    #[serde(default)]
    pub sprint_id: Option<String>,
    #[serde(default)]
    pub story_points: Option<i32>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub completed_at: Option<String>,
    #[serde(default)]
    pub blocked_reason: Option<String>,
    #[serde(default)]
    pub checklist: Vec<ChecklistItem>,
    #[serde(default)]
    pub is_focus: bool,
    #[serde(default)]
    pub recurrence: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTaskInput {
    pub project_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub assignee: Option<String>,
    pub tags: Option<Vec<String>>,
    pub due_date: Option<String>,
    pub custom_fields: Option<Value>,
    pub position: Option<f64>,
    #[serde(default)]
    pub sprint_id: Option<String>,
    #[serde(default)]
    pub story_points: Option<i32>,
    #[serde(default)]
    pub blocked_reason: Option<String>,
    #[serde(default)]
    pub checklist: Option<Vec<ChecklistItem>>,
    #[serde(default)]
    pub is_focus: Option<bool>,
    #[serde(default)]
    pub recurrence: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdateTaskInput {
    pub title: Option<String>,
    pub description: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub assignee: Option<Option<String>>,
    pub release_claim: Option<bool>,
    pub tags: Option<Vec<String>>,
    pub due_date: Option<Option<String>>,
    pub custom_fields: Option<Value>,
    pub position: Option<f64>,
    pub sprint_id: Option<Option<String>>,
    pub story_points: Option<Option<i32>>,
    pub blocked_reason: Option<Option<String>>,
    pub checklist: Option<Vec<ChecklistItem>>,
    pub is_focus: Option<bool>,
    pub recurrence: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sprint {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub goal: String,
    pub status: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub committed_points: i32,
    pub completed_points: i32,
    pub retro_went_well: String,
    pub retro_to_improve: String,
    pub retro_actions: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateSprintInput {
    pub project_id: String,
    pub name: String,
    #[serde(default)]
    pub goal: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdateSprintInput {
    pub name: Option<String>,
    pub goal: Option<String>,
    pub start_date: Option<Option<String>>,
    pub end_date: Option<Option<String>>,
    pub retro_went_well: Option<String>,
    pub retro_to_improve: Option<String>,
    pub retro_actions: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CompleteSprintInput {
    pub move_unfinished_to_sprint_id: Option<String>,
    pub retro_went_well: Option<String>,
    pub retro_to_improve: Option<String>,
    pub retro_actions: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BurndownPoint {
    pub date: String,
    pub ideal_remaining: f64,
    pub actual_remaining: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VelocityEntry {
    pub sprint_id: String,
    pub sprint_name: String,
    pub committed_points: i32,
    pub completed_points: i32,
    pub completed_tasks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgileMetrics {
    pub active_sprint: Option<Sprint>,
    pub active_sprint_total_tasks: usize,
    pub active_sprint_done_tasks: usize,
    pub active_sprint_total_points: i32,
    pub active_sprint_done_points: i32,
    pub backlog_tasks: usize,
    pub backlog_points: i32,
    pub blocked_tasks: usize,
    pub wip_counts: std::collections::HashMap<String, usize>,
    pub wip_limits: std::collections::HashMap<String, usize>,
    pub avg_cycle_time_hours: Option<f64>,
    pub avg_lead_time_hours: Option<f64>,
    pub weekly_completed_tasks: usize,
    pub weekly_completed_points: i32,
    pub burndown: Vec<BurndownPoint>,
    pub velocity: Vec<VelocityEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectHealth {
    pub project_id: String,
    pub open_tasks: usize,
    pub done_tasks: usize,
    pub blocked_tasks: usize,
    pub in_review_tasks: usize,
    pub active_sprint_name: Option<String>,
    pub active_sprint_done_points: i32,
    pub active_sprint_total_points: i32,
    pub weekly_completed_tasks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClaimTaskInput {
    pub task_id: String,
    pub agent_id: String,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Milestone {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub description: String,
    pub kind: String,
    pub due_date: Option<String>,
    pub status: String,
    pub depends_on: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateMilestoneInput {
    pub project_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub kind: Option<String>,
    pub due_date: Option<String>,
    pub status: Option<String>,
    pub depends_on: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdateMilestoneInput {
    pub title: Option<String>,
    pub description: Option<String>,
    pub kind: Option<String>,
    pub due_date: Option<Option<String>>,
    pub status: Option<String>,
    pub depends_on: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentPresence {
    pub agent_id: String,
    pub agent_name: String,
    pub project_id: Option<String>,
    pub task_id: Option<String>,
    pub state: String,
    pub current_action: String,
    pub workspace: Option<String>,
    pub branch: Option<String>,
    pub metadata: Value,
    pub last_heartbeat: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentHeartbeatInput {
    pub agent_id: String,
    pub agent_name: String,
    pub project_id: Option<String>,
    pub task_id: Option<String>,
    pub state: String,
    #[serde(default)]
    pub current_action: String,
    pub workspace: Option<String>,
    pub branch: Option<String>,
    pub metadata: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEntry {
    pub id: String,
    pub project_id: String,
    pub task_id: Option<String>,
    pub kind: String,
    pub author: String,
    pub title: String,
    pub body: String,
    pub links: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateLogInput {
    pub project_id: String,
    pub task_id: Option<String>,
    pub kind: String,
    pub author: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    pub links: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleItem {
    pub id: String,
    pub project_id: String,
    pub module_id: String,
    pub item_type: String,
    pub title: String,
    pub status: String,
    pub data: Value,
    pub position: f64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertModuleItemInput {
    pub id: Option<String>,
    pub project_id: String,
    pub module_id: String,
    pub item_type: Option<String>,
    pub title: String,
    pub status: Option<String>,
    #[serde(default)]
    pub data: Value,
    pub position: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectContext {
    pub project: Project,
    pub active_agents: Vec<AgentPresence>,
    pub open_tasks: Vec<Task>,
    pub milestones: Vec<Milestone>,
    pub recent_logs: Vec<LogEntry>,
    pub blockers: Vec<LogEntry>,
    pub module_counts: std::collections::HashMap<String, usize>,
    #[serde(default)]
    pub active_sprint: Option<Sprint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardSummary {
    pub projects: Vec<Project>,
    pub agents: Vec<AgentPresence>,
    pub review_tasks: Vec<Task>,
    pub recent_blockers: Vec<LogEntry>,
    pub upcoming_milestones: Vec<Milestone>,
    #[serde(default)]
    pub active_sprints: Vec<Sprint>,
    #[serde(default)]
    pub project_health: Vec<ProjectHealth>,
    #[serde(default)]
    pub blocked_tasks: Vec<Task>,
    #[serde(default)]
    pub weekly_completed_tasks: usize,
    #[serde(default)]
    pub weekly_completed_points: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventPayload {
    pub event_type: String,
    pub project_id: Option<String>,
    pub entity_id: Option<String>,
    pub source: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupInfo {
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboxItem {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub domain: String,
    pub status: String,
    pub promoted_task_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateInboxItemInput {
    pub title: String,
    #[serde(default)]
    pub notes: String,
    pub domain: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdateInboxItemInput {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub domain: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromoteInboxInput {
    pub project_id: String,
    pub priority: Option<String>,
    pub due_date: Option<String>,
    pub is_focus: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HabitSummary {
    pub item: ModuleItem,
    pub project_name: String,
    pub project_slug: String,
    pub project_domain: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TodaySummary {
    pub date: String,
    pub focus_tasks: Vec<Task>,
    pub overdue_tasks: Vec<Task>,
    pub due_today_tasks: Vec<Task>,
    pub active_sprint_tasks: Vec<Task>,
    pub habits: Vec<HabitSummary>,
    pub inbox: Vec<InboxItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyReview {
    pub id: String,
    pub week_start: String,
    pub wins: String,
    pub drainers: String,
    pub next_week_focus: String,
    pub energy_score: i32,
    pub stats: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertWeeklyReviewInput {
    pub week_start: String,
    #[serde(default)]
    pub wins: String,
    #[serde(default)]
    pub drainers: String,
    #[serde(default)]
    pub next_week_focus: String,
    pub energy_score: Option<i32>,
    pub stats: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyDigestStats {
    pub week_start: String,
    pub week_end: String,
    pub completed_tasks: usize,
    pub completed_points: i32,
    pub completed_by_domain: std::collections::HashMap<String, usize>,
    pub habit_checkins_7d: usize,
    pub habit_possible_7d: usize,
    pub new_module_items_7d: usize,
    pub open_inbox_count: usize,
    pub upcoming_milestones: Vec<Milestone>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurrentWeeklyReviewResponse {
    pub week_start: String,
    pub review: Option<WeeklyReview>,
    pub digest: WeeklyDigestStats,
    pub history: Vec<WeeklyReview>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WidgetConfig {
    pub id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserPreferences {
    pub theme: String,
    pub accent: String,
    pub density: String,
    pub default_view: String,
    pub today_widgets: Vec<WidgetConfig>,
    pub home_widgets: Vec<WidgetConfig>,
}

impl Default for UserPreferences {
    fn default() -> Self {
        Self {
            theme: "minimal-dark".to_string(),
            accent: "#6366f1".to_string(),
            density: "comfortable".to_string(),
            default_view: "today".to_string(),
            today_widgets: vec![
                WidgetConfig { id: "kpis".into(), enabled: true },
                WidgetConfig { id: "focus".into(), enabled: true },
                WidgetConfig { id: "habits".into(), enabled: true },
                WidgetConfig { id: "inbox".into(), enabled: true },
                WidgetConfig { id: "queue".into(), enabled: true },
            ],
            home_widgets: vec![
                WidgetConfig { id: "kpis".into(), enabled: true },
                WidgetConfig { id: "agents".into(), enabled: true },
                WidgetConfig { id: "attention".into(), enabled: true },
                WidgetConfig { id: "projects".into(), enabled: true },
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    #[serde(default = "default_plugin_version")]
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub entry: Option<String>,
    #[serde(default)]
    pub css: Option<String>,
    #[serde(default)]
    pub module_id: Option<String>,
}

fn default_plugin_version() -> String {
    "0.1.0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetupPack {
    pub version: u32,
    pub exported_at: String,
    pub spaces: Vec<Space>,
    pub modules: Vec<ModuleDefinition>,
    pub templates: Vec<ProjectTemplate>,
    pub preferences: UserPreferences,
}
