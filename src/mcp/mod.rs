use anyhow::Result;
use chrono::{NaiveDate, Utc};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader, BufWriter};
use tokio::net::TcpStream;
use tokio::sync::broadcast;

use crate::db::repo::RepoError;
use crate::db::{now_iso, Database};
use crate::models::{
    is_valid_domain, is_valid_recurrence, AgentHeartbeatInput, AgentState, ChecklistItem,
    ClaimTaskInput, CompleteSprintInput, CreateInboxItemInput, CreateLogInput,
    CreateMilestoneInput, CreateProjectInput, CreateSprintInput, CreateTaskInput, EventPayload,
    LogKind, Priority, Project, ProjectLifecycle, PromoteInboxInput, UpdateInboxItemInput,
    UpdateMilestoneInput, UpdateProjectInput, UpdateSprintInput, UpdateTaskInput,
    UpsertModuleItemInput, UpsertWeeklyReviewInput,
};
use crate::modules::ModuleRegistry;

const PROTOCOL_VERSION: &str = "2025-03-26";
const SERVER_NAME: &str = "pms-mcp";
const SERVER_VERSION: &str = "0.2.0";
const SERVER_INSTRUCTIONS: &str = "Personal & multi-agent PM dashboard (dev + thesis/research + life). Call get_project_context before starting work, claim_task to avoid collisions with other agents, agent_heartbeat to report live status, add_log for decisions/handoffs, manage_milestones for deadlines, manage_sprints for agile sprints/metrics, and manage_life for Today, inbox, habits, and weekly reviews.";

#[derive(Clone)]
pub struct McpServer {
    pub db: Arc<Database>,
    pub registry: Arc<ModuleRegistry>,
    pub events_tx: Option<broadcast::Sender<EventPayload>>,
    pub notify_url: Option<String>,
}

impl McpServer {
    pub fn new(
        db: Arc<Database>,
        registry: Arc<ModuleRegistry>,
        events_tx: Option<broadcast::Sender<EventPayload>>,
        notify_url: Option<String>,
    ) -> Self {
        Self {
            db,
            registry,
            events_tx,
            notify_url,
        }
    }

    pub async fn handle_jsonrpc(&self, req: Value) -> Option<Value> {
        let obj = match req.as_object() {
            Some(obj) => obj,
            None => return Some(jsonrpc_error(Value::Null, -32600, "Invalid Request")),
        };

        let id = obj.get("id").cloned();

        let method = match obj.get("method").and_then(|v| v.as_str()) {
            Some(m) => m,
            None => {
                return id.map(|req_id| {
                    jsonrpc_error(req_id, -32600, "Invalid Request: missing method")
                });
            }
        };

        if method == "notifications/initialized" || id.is_none() {
            return None;
        }

        let req_id = id.expect("checked id.is_none() above");

        if obj.get("jsonrpc").and_then(|v| v.as_str()) != Some("2.0") {
            return Some(jsonrpc_error(
                req_id,
                -32600,
                "Invalid Request: jsonrpc must be \"2.0\"",
            ));
        }

        match method {
            "initialize" => {
                let negotiated_version = obj
                    .get("params")
                    .and_then(|p| p.get("protocolVersion"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(PROTOCOL_VERSION);
                Some(jsonrpc_result(
                    req_id,
                    json!({
                        "protocolVersion": negotiated_version,
                        "capabilities": {
                            "tools": { "listChanged": false }
                        },
                        "serverInfo": {
                            "name": SERVER_NAME,
                            "version": SERVER_VERSION
                        },
                        "instructions": SERVER_INSTRUCTIONS
                    }),
                ))
            }
            "ping" => Some(jsonrpc_result(req_id, json!({}))),
            "resources/list" => Some(jsonrpc_result(req_id, json!({ "resources": [] }))),
            "prompts/list" => Some(jsonrpc_result(req_id, json!({ "prompts": [] }))),
            "tools/list" => Some(jsonrpc_result(
                req_id,
                json!({
                    "tools": tool_definitions()
                }),
            )),
            "tools/call" => {
                let Some(params) = obj.get("params").and_then(|v| v.as_object()) else {
                    return Some(jsonrpc_error(
                        req_id,
                        -32602,
                        "Invalid params: params must be an object",
                    ));
                };
                let Some(name) = params.get("name").and_then(|v| v.as_str()) else {
                    return Some(jsonrpc_error(
                        req_id,
                        -32602,
                        "Invalid params: missing tool name",
                    ));
                };
                let arguments = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));

                let result = match self.call_tool(name, arguments).await {
                    Ok(val) => match serde_json::to_string_pretty(&val) {
                        Ok(text) => json!({
                            "content": [{ "type": "text", "text": text }],
                            "isError": false
                        }),
                        Err(e) => json!({
                            "content": [{ "type": "text", "text": format!("Serialization error: {}", e) }],
                            "isError": true
                        }),
                    },
                    Err(err_msg) => json!({
                        "content": [{ "type": "text", "text": err_msg }],
                        "isError": true
                    }),
                };

                Some(jsonrpc_result(req_id, result))
            }
            other => Some(jsonrpc_error(
                req_id,
                -32601,
                format!("Method not found: {}", other),
            )),
        }
    }

    async fn call_tool(&self, name: &str, arguments: Value) -> std::result::Result<Value, String> {
        let args = args_obj(arguments)?;
        match name {
            "list_projects" => self.tool_list_projects(&args),
            "create_project" => self.tool_create_project(&args).await,
            "update_project" => self.tool_update_project(&args).await,
            "get_project_context" => self.tool_get_project_context(&args),
            "list_tasks" => self.tool_list_tasks(&args),
            "create_task" => self.tool_create_task(&args).await,
            "update_task" => self.tool_update_task(&args).await,
            "claim_task" => self.tool_claim_task(&args).await,
            "agent_heartbeat" => self.tool_agent_heartbeat(&args).await,
            "add_log" => self.tool_add_log(&args).await,
            "list_module_items" => self.tool_list_module_items(&args),
            "upsert_module_item" => self.tool_upsert_module_item(&args).await,
            "manage_milestones" => self.tool_manage_milestones(&args).await,
            "manage_sprints" => self.tool_manage_sprints(&args).await,
            "manage_life" => self.tool_manage_life(&args).await,
            _ => Err(format!("Unknown tool: {}", name)),
        }
    }

    fn resolve_project(&self, id_or_slug: &str) -> std::result::Result<Project, String> {
        self.db
            .get_project_by_id_or_slug(id_or_slug)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("Project not found: {}", id_or_slug))
    }

    fn tool_list_projects(&self, args: &Map<String, Value>) -> std::result::Result<Value, String> {
        let lifecycle = opt_str_nonempty(args, "lifecycle")?;
        let effective_lifecycle = match lifecycle.as_deref() {
            None | Some("all") => None,
            Some(lc) => {
                if ProjectLifecycle::parse(lc).is_none() {
                    return Err(format!(
                        "Invalid lifecycle '{}'. Expected: active, sidelined, completed, archived, or all",
                        lc
                    ));
                }
                Some(lc.to_string())
            }
        };
        let search = opt_str_nonempty(args, "search")?;

        let projects = self
            .db
            .list_projects(effective_lifecycle.as_deref(), search.as_deref())
            .map_err(|e| e.to_string())?;
        serde_json::to_value(projects).map_err(|e| e.to_string())
    }

    async fn tool_create_project(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let name = req_str(args, "name")?;
        let domain = opt_str_nonempty(args, "domain")?;
        if let Some(ref d) = domain {
            if !is_valid_domain(d) {
                return Err(format!(
                    "Invalid domain '{}'. Expected: dev, academic, life",
                    d
                ));
            }
        }
        let template_id = opt_str_nonempty(args, "template_id")?;
        let description = opt_str_preserve_empty(args, "description")?.unwrap_or_default();
        let repo_path = opt_str_nonempty(args, "repo_path")?;
        let enabled_modules = opt_str_vec(args, "enabled_modules")?;
        let columns = opt_str_vec(args, "columns")?;
        let wip_limits = opt_wip_limits(args, "wip_limits")?;
        let resume_summary = opt_str_preserve_empty(args, "resume_summary")?.unwrap_or_default();
        let custom_fields = opt_object_value(args, "custom_fields")?;

        let project = self
            .db
            .create_project(CreateProjectInput {
                name,
                slug: None,
                description,
                domain,
                template_id,
                enabled_modules,
                columns,
                wip_limits,
                repo_path,
                resume_summary,
                custom_fields,
            })
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "project.created",
            Some(project.id.clone()),
            Some(project.id.clone()),
        )
        .await;

        serde_json::to_value(project).map_err(|e| e.to_string())
    }

    async fn tool_update_project(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let project_ref = req_str(args, "project")?;
        let name = opt_str_nonempty(args, "name")?;
        let description = opt_str_preserve_empty(args, "description")?;
        let lifecycle = opt_str_nonempty(args, "lifecycle")?;
        if let Some(ref lc) = lifecycle {
            if ProjectLifecycle::parse(lc).is_none() {
                return Err(format!(
                    "Invalid lifecycle '{}'. Expected: active, sidelined, completed, archived",
                    lc
                ));
            }
        }
        let domain = opt_str_nonempty(args, "domain")?;
        if let Some(ref d) = domain {
            if !is_valid_domain(d) {
                return Err(format!(
                    "Invalid domain '{}'. Expected: dev, academic, life",
                    d
                ));
            }
        }
        let enabled_modules = opt_str_vec(args, "enabled_modules")?;
        let columns = opt_str_vec(args, "columns")?;
        let wip_limits = opt_wip_limits(args, "wip_limits")?;
        let repo_path = opt_nullable_str(args, "repo_path")?;
        let resume_summary = opt_str_preserve_empty(args, "resume_summary")?;
        let custom_fields = opt_object_value(args, "custom_fields")?;

        let project = self
            .db
            .update_project(
                &project_ref,
                UpdateProjectInput {
                    name,
                    description,
                    lifecycle,
                    domain,
                    enabled_modules,
                    columns,
                    wip_limits,
                    repo_path,
                    resume_summary,
                    custom_fields,
                },
            )
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "project.updated",
            Some(project.id.clone()),
            Some(project.id.clone()),
        )
        .await;

        serde_json::to_value(project).map_err(|e| e.to_string())
    }

    fn tool_get_project_context(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let project_ref = req_str(args, "project")?;
        let ctx = self
            .db
            .get_project_context(&project_ref)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("Project not found: {}", project_ref))?;
        serde_json::to_value(ctx).map_err(|e| e.to_string())
    }

    fn tool_list_tasks(&self, args: &Map<String, Value>) -> std::result::Result<Value, String> {
        let project_id = match opt_str_nonempty(args, "project")? {
            Some(project_ref) => Some(self.resolve_project(&project_ref)?.id),
            None => None,
        };
        let status = opt_str_nonempty(args, "status")?;
        let priority = opt_str_nonempty(args, "priority")?;
        if let Some(ref p) = priority {
            if Priority::parse(p).is_none() {
                return Err(format!(
                    "Invalid priority '{}'. Expected: low, medium, high, urgent",
                    p
                ));
            }
        }
        let claimed_by = opt_str_nonempty(args, "claimed_by")?;

        let tasks = self
            .db
            .list_tasks(
                project_id.as_deref(),
                status.as_deref(),
                priority.as_deref(),
                claimed_by.as_deref(),
            )
            .map_err(|e| e.to_string())?;
        serde_json::to_value(tasks).map_err(|e| e.to_string())
    }

    async fn tool_create_task(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let project_ref = req_str(args, "project")?;
        let project = self.resolve_project(&project_ref)?;
        let title = req_str(args, "title")?;
        let description = opt_str_preserve_empty(args, "description")?.unwrap_or_default();
        let status = opt_str_nonempty(args, "status")?;
        let priority = opt_str_nonempty(args, "priority")?;
        if let Some(ref p) = priority {
            if Priority::parse(p).is_none() {
                return Err(format!(
                    "Invalid priority '{}'. Expected: low, medium, high, urgent",
                    p
                ));
            }
        }
        let assignee = opt_str_nonempty(args, "assignee")?;
        let tags = opt_str_vec(args, "tags")?;
        let due_date = opt_str_nonempty(args, "due_date")?;
        let sprint_id = opt_str_nonempty(args, "sprint_id")?;
        let story_points = opt_i32(args, "story_points")?;
        let blocked_reason = opt_str_nonempty(args, "blocked_reason")?;
        let checklist = opt_checklist(args, "checklist")?;
        let is_focus = opt_bool(args, "is_focus")?;
        let recurrence = opt_str_nonempty(args, "recurrence")?;
        if let Some(ref rec) = recurrence {
            if !is_valid_recurrence(rec) {
                return Err(format!(
                    "Invalid recurrence '{}'. Expected: daily, weekdays, weekly, monthly",
                    rec
                ));
            }
        }

        let task = self
            .db
            .create_task(CreateTaskInput {
                project_id: project.id,
                title,
                description,
                status,
                priority,
                assignee,
                tags,
                due_date,
                custom_fields: None,
                position: None,
                sprint_id,
                story_points,
                blocked_reason,
                checklist,
                is_focus,
                recurrence,
            })
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "task.created",
            Some(task.project_id.clone()),
            Some(task.id.clone()),
        )
        .await;

        serde_json::to_value(task).map_err(|e| e.to_string())
    }

    async fn tool_update_task(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let task_id = req_str(args, "task_id")?;
        if opt_bool(args, "delete")?.unwrap_or(false) {
            let existing = self.db.get_task(&task_id).map_err(|e| e.to_string())?;
            let deleted = self.db.delete_task(&task_id).map_err(|e| e.to_string())?;
            if !deleted {
                return Err(format!("Task not found: {}", task_id));
            }
            self.emit_event(
                "task.deleted",
                existing.map(|t| t.project_id),
                Some(task_id.clone()),
            )
            .await;
            return Ok(json!({ "deleted": true, "task_id": task_id }));
        }
        let title = opt_str_nonempty(args, "title")?;
        let description = opt_str_preserve_empty(args, "description")?;
        let status = opt_str_nonempty(args, "status")?;
        let priority = opt_str_nonempty(args, "priority")?;
        if let Some(ref p) = priority {
            if Priority::parse(p).is_none() {
                return Err(format!(
                    "Invalid priority '{}'. Expected: low, medium, high, urgent",
                    p
                ));
            }
        }
        let assignee = opt_nullable_str(args, "assignee")?;
        let release_claim = opt_bool(args, "release_claim")?;
        let tags = opt_str_vec(args, "tags")?;
        let due_date = opt_nullable_str(args, "due_date")?;
        let sprint_id = opt_nullable_str(args, "sprint_id")?;
        let story_points = opt_nullable_i32(args, "story_points")?;
        let blocked_reason = opt_nullable_str(args, "blocked_reason")?;
        let checklist = opt_checklist(args, "checklist")?;
        let is_focus = opt_bool(args, "is_focus")?;
        let recurrence = match opt_nullable_str(args, "recurrence")? {
            None => None,
            Some(None) => Some(None),
            Some(Some(s)) => {
                let trimmed = s.trim();
                if trimmed.is_empty() {
                    Some(None)
                } else if !is_valid_recurrence(trimmed) {
                    return Err(format!(
                        "Invalid recurrence '{}'. Expected: daily, weekdays, weekly, monthly, or null",
                        trimmed
                    ));
                } else {
                    Some(Some(trimmed.to_string()))
                }
            }
        };

        let task = self
            .db
            .update_task(
                &task_id,
                UpdateTaskInput {
                    title,
                    description,
                    status,
                    priority,
                    assignee,
                    release_claim,
                    tags,
                    due_date,
                    custom_fields: None,
                    position: None,
                    sprint_id,
                    story_points,
                    blocked_reason,
                    checklist,
                    is_focus,
                    recurrence,
                },
            )
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "task.updated",
            Some(task.project_id.clone()),
            Some(task.id.clone()),
        )
        .await;

        serde_json::to_value(task).map_err(|e| e.to_string())
    }

    async fn tool_claim_task(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let task_id = req_str(args, "task_id")?;
        let agent_id = req_str(args, "agent_id")?;
        let force = opt_bool(args, "force")?.unwrap_or(false);

        let task = self
            .db
            .claim_task(ClaimTaskInput {
                task_id,
                agent_id,
                force,
            })
            .map_err(|err| match err {
                RepoError::Conflict(msg) => {
                    format!("Claim conflict: {}. Pass force=true to override.", msg)
                }
                RepoError::NotFound(msg) => format!("Task not found: {}", msg),
                RepoError::Validation(msg) => format!("Validation error: {}", msg),
                RepoError::Internal(e) => e.to_string(),
            })?;

        self.emit_event(
            "task.claimed",
            Some(task.project_id.clone()),
            Some(task.id.clone()),
        )
        .await;

        serde_json::to_value(task).map_err(|e| e.to_string())
    }

    async fn tool_agent_heartbeat(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let agent_id = req_str(args, "agent_id")?;
        let agent_name = req_str(args, "agent_name")?;
        let project_id = match opt_str_nonempty(args, "project")? {
            Some(project_ref) => Some(self.resolve_project(&project_ref)?.id),
            None => None,
        };
        let task_id = opt_str_nonempty(args, "task_id")?;
        let state = req_str(args, "state")?;
        if AgentState::parse(&state).is_none() {
            return Err(format!(
                "Invalid state '{}'. Expected: working, in_review, blocked, idle",
                state
            ));
        }
        let current_action = opt_str_preserve_empty(args, "current_action")?.unwrap_or_default();
        let workspace = opt_str_nonempty(args, "workspace")?;
        let branch = opt_str_nonempty(args, "branch")?;

        let presence = self
            .db
            .upsert_agent_heartbeat(AgentHeartbeatInput {
                agent_id,
                agent_name,
                project_id,
                task_id,
                state,
                current_action,
                workspace,
                branch,
                metadata: None,
            })
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "agent.heartbeat",
            presence.project_id.clone(),
            Some(presence.agent_id.clone()),
        )
        .await;

        serde_json::to_value(presence).map_err(|e| e.to_string())
    }

    async fn tool_add_log(&self, args: &Map<String, Value>) -> std::result::Result<Value, String> {
        let project_ref = req_str(args, "project")?;
        let project = self.resolve_project(&project_ref)?;
        let kind = req_str(args, "kind")?;
        if LogKind::parse(&kind).is_none() {
            return Err(format!(
                "Invalid log kind '{}'. Expected: decision, handoff, progress, blocker, advisor_note, git_event",
                kind
            ));
        }
        let author = req_str(args, "author")?;
        let title = req_str(args, "title")?;
        let body = opt_str_preserve_empty(args, "body")?.unwrap_or_default();
        let task_id = opt_str_nonempty(args, "task_id")?;
        let links = opt_str_vec(args, "links")?;

        let entry = self
            .db
            .add_log(CreateLogInput {
                project_id: project.id,
                task_id,
                kind,
                author,
                title,
                body,
                links,
            })
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "log.added",
            Some(entry.project_id.clone()),
            Some(entry.id.clone()),
        )
        .await;

        serde_json::to_value(entry).map_err(|e| e.to_string())
    }

    fn tool_list_module_items(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let project_ref = req_str(args, "project")?;
        let project = self.resolve_project(&project_ref)?;
        let module_id = opt_str_nonempty(args, "module_id")?;
        let status = opt_str_nonempty(args, "status")?;

        let items = self
            .db
            .list_module_items(&project.id, module_id.as_deref(), status.as_deref())
            .map_err(|e| e.to_string())?;
        serde_json::to_value(items).map_err(|e| e.to_string())
    }

    async fn tool_upsert_module_item(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        if opt_bool(args, "delete")?.unwrap_or(false) {
            let id = req_str(args, "id")?;
            let existing = self.db.get_module_item(&id).map_err(|e| e.to_string())?;
            let deleted = self
                .db
                .delete_module_item(&id)
                .map_err(|e| e.to_string())?;
            if !deleted {
                return Err(format!("Module item not found: {}", id));
            }
            self.emit_event(
                "module_item.deleted",
                existing.map(|i| i.project_id),
                Some(id.clone()),
            )
            .await;
            return Ok(json!({ "deleted": true, "id": id }));
        }

        let project_ref = req_str(args, "project")?;
        let project = self.resolve_project(&project_ref)?;
        let module_id = req_str(args, "module_id")?;
        let title = req_str(args, "title")?;
        let id = opt_str_nonempty(args, "id")?;
        let item_type = opt_str_nonempty(args, "item_type")?;
        let raw_status = opt_str_nonempty(args, "status")?;
        let raw_data = args.get("data").cloned().unwrap_or(Value::Null);

        let effective_status = match raw_status {
            Some(s) => Some(s),
            None => self
                .db
                .get_module(&module_id)
                .map_err(|e| e.to_string())?
                .and_then(|m| m.statuses.into_iter().next()),
        };

        let (norm_status, norm_data) = self
            .registry
            .normalize_item(&module_id, effective_status, raw_data);

        let item = self
            .db
            .upsert_module_item(UpsertModuleItemInput {
                id,
                project_id: project.id,
                module_id,
                item_type,
                title,
                status: Some(norm_status),
                data: norm_data,
                position: None,
            })
            .map_err(|e| e.to_string())?;

        self.emit_event(
            "module_item.upserted",
            Some(item.project_id.clone()),
            Some(item.id.clone()),
        )
        .await;

        serde_json::to_value(item).map_err(|e| e.to_string())
    }

    async fn tool_manage_milestones(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let action = req_str(args, "action")?;
        match action.as_str() {
            "list" => {
                let project_id = match opt_str_nonempty(args, "project")? {
                    Some(project_ref) => Some(self.resolve_project(&project_ref)?.id),
                    None => None,
                };
                let milestones = self
                    .db
                    .list_milestones(project_id.as_deref())
                    .map_err(|e| e.to_string())?;
                serde_json::to_value(milestones).map_err(|e| e.to_string())
            }
            "create" => {
                let project_ref = req_str(args, "project")?;
                let project = self.resolve_project(&project_ref)?;
                let title = req_str(args, "title")?;
                let description = opt_str_preserve_empty(args, "description")?.unwrap_or_default();
                let kind = opt_str_nonempty(args, "kind")?;
                let due_date = opt_str_nonempty(args, "due_date")?;
                let status = opt_str_nonempty(args, "status")?;
                let depends_on = opt_str_vec(args, "depends_on")?;

                let milestone = self
                    .db
                    .create_milestone(CreateMilestoneInput {
                        project_id: project.id,
                        title,
                        description,
                        kind,
                        due_date,
                        status,
                        depends_on,
                    })
                    .map_err(|e| e.to_string())?;

                self.emit_event(
                    "milestone.created",
                    Some(milestone.project_id.clone()),
                    Some(milestone.id.clone()),
                )
                .await;

                serde_json::to_value(milestone).map_err(|e| e.to_string())
            }
            "update" => {
                let id = req_str_any(args, &["id", "milestone_id"])?;
                let title = opt_str_nonempty(args, "title")?;
                let description = opt_str_preserve_empty(args, "description")?;
                let kind = opt_str_nonempty(args, "kind")?;
                let due_date = opt_nullable_str(args, "due_date")?;
                let status = opt_str_nonempty(args, "status")?;
                let depends_on = opt_str_vec(args, "depends_on")?;

                let milestone = self
                    .db
                    .update_milestone(
                        &id,
                        UpdateMilestoneInput {
                            title,
                            description,
                            kind,
                            due_date,
                            status,
                            depends_on,
                        },
                    )
                    .map_err(|e| e.to_string())?;

                self.emit_event(
                    "milestone.updated",
                    Some(milestone.project_id.clone()),
                    Some(milestone.id.clone()),
                )
                .await;

                serde_json::to_value(milestone).map_err(|e| e.to_string())
            }
            "delete" => {
                let id = req_str_any(args, &["id", "milestone_id"])?;
                let deleted = self.db.delete_milestone(&id).map_err(|e| e.to_string())?;
                if !deleted {
                    return Err(format!("Milestone not found: {}", id));
                }
                self.emit_event("milestone.deleted", None, Some(id.clone()))
                    .await;
                Ok(json!({ "deleted": true, "id": id }))
            }
            other => Err(format!(
                "Invalid action '{}'. Expected: list, create, update, delete",
                other
            )),
        }
    }

    async fn tool_manage_sprints(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let action = req_str(args, "action")?;
        match action.as_str() {
            "list" => {
                let project_id = match opt_str_nonempty(args, "project")? {
                    Some(project_ref) => Some(self.resolve_project(&project_ref)?.id),
                    None => None,
                };
                let status = match opt_str_nonempty(args, "status")? {
                    Some(s) if s == "all" => None,
                    Some(s) if matches!(s.as_str(), "planned" | "active" | "completed") => Some(s),
                    Some(s) => {
                        return Err(format!(
                            "Invalid sprint status '{}'. Expected: planned, active, completed, or all",
                            s
                        ));
                    }
                    None => None,
                };
                let sprints = self
                    .db
                    .list_sprints(project_id.as_deref(), status.as_deref())
                    .map_err(|e| e.to_string())?;
                serde_json::to_value(sprints).map_err(|e| e.to_string())
            }
            "create" => {
                let project_ref = req_str(args, "project")?;
                let project = self.resolve_project(&project_ref)?;
                let name = req_str(args, "name")?;
                let goal = opt_str_preserve_empty(args, "goal")?.unwrap_or_default();
                let start_date = opt_str_nonempty(args, "start_date")?;
                let end_date = opt_str_nonempty(args, "end_date")?;

                let sprint = self
                    .db
                    .create_sprint(CreateSprintInput {
                        project_id: project.id,
                        name,
                        goal,
                        start_date,
                        end_date,
                    })
                    .map_err(|e| e.to_string())?;

                self.emit_event(
                    "sprint.created",
                    Some(sprint.project_id.clone()),
                    Some(sprint.id.clone()),
                )
                .await;

                serde_json::to_value(sprint).map_err(|e| e.to_string())
            }
            "update" => {
                let id = req_str_any(args, &["id", "sprint_id"])?;
                let name = opt_str_nonempty(args, "name")?;
                let goal = opt_str_preserve_empty(args, "goal")?;
                let start_date = opt_nullable_str(args, "start_date")?;
                let end_date = opt_nullable_str(args, "end_date")?;
                let retro_went_well = opt_str_preserve_empty(args, "retro_went_well")?;
                let retro_to_improve = opt_str_preserve_empty(args, "retro_to_improve")?;
                let retro_actions = opt_str_preserve_empty(args, "retro_actions")?;

                let sprint = self
                    .db
                    .update_sprint(
                        &id,
                        UpdateSprintInput {
                            name,
                            goal,
                            start_date,
                            end_date,
                            retro_went_well,
                            retro_to_improve,
                            retro_actions,
                        },
                    )
                    .map_err(|e| e.to_string())?;

                self.emit_event(
                    "sprint.updated",
                    Some(sprint.project_id.clone()),
                    Some(sprint.id.clone()),
                )
                .await;

                serde_json::to_value(sprint).map_err(|e| e.to_string())
            }
            "delete" => {
                let id = req_str_any(args, &["id", "sprint_id"])?;
                let existing = self.db.get_sprint(&id).map_err(|e| e.to_string())?;
                let deleted = self.db.delete_sprint(&id).map_err(|e| e.to_string())?;
                if !deleted {
                    return Err(format!("Sprint not found: {}", id));
                }
                self.emit_event(
                    "sprint.deleted",
                    existing.map(|s| s.project_id),
                    Some(id.clone()),
                )
                .await;
                Ok(json!({ "deleted": true, "id": id }))
            }
            "start" => {
                let id = req_str_any(args, &["id", "sprint_id"])?;
                let sprint = self.db.start_sprint(&id).map_err(format_repo_error)?;
                self.emit_event(
                    "sprint.started",
                    Some(sprint.project_id.clone()),
                    Some(sprint.id.clone()),
                )
                .await;
                serde_json::to_value(sprint).map_err(|e| e.to_string())
            }
            "complete" => {
                let id = req_str_any(args, &["id", "sprint_id"])?;
                let move_unfinished_to_sprint_id =
                    opt_str_nonempty(args, "move_unfinished_to_sprint_id")?;
                let retro_went_well = opt_str_preserve_empty(args, "retro_went_well")?;
                let retro_to_improve = opt_str_preserve_empty(args, "retro_to_improve")?;
                let retro_actions = opt_str_preserve_empty(args, "retro_actions")?;

                let sprint = self
                    .db
                    .complete_sprint(
                        &id,
                        CompleteSprintInput {
                            move_unfinished_to_sprint_id,
                            retro_went_well,
                            retro_to_improve,
                            retro_actions,
                        },
                    )
                    .map_err(format_repo_error)?;

                self.emit_event(
                    "sprint.completed",
                    Some(sprint.project_id.clone()),
                    Some(sprint.id.clone()),
                )
                .await;

                serde_json::to_value(sprint).map_err(|e| e.to_string())
            }
            "metrics" => {
                let project_ref = req_str(args, "project")?;
                let metrics = self
                    .db
                    .get_agile_metrics(&project_ref)
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| format!("Project not found: {}", project_ref))?;
                serde_json::to_value(metrics).map_err(|e| e.to_string())
            }
            other => Err(format!(
                "Invalid action '{}'. Expected: list, create, update, delete, start, complete, metrics",
                other
            )),
        }
    }

    async fn tool_manage_life(
        &self,
        args: &Map<String, Value>,
    ) -> std::result::Result<Value, String> {
        let action = req_str(args, "action")?;
        match action.as_str() {
            "today" => {
                let summary = self.db.get_today_summary().map_err(|e| e.to_string())?;
                serde_json::to_value(summary).map_err(|e| e.to_string())
            }
            "list_inbox" => {
                let status = opt_str_nonempty(args, "status")?;
                if let Some(ref st) = status {
                    if !matches!(st.as_str(), "open" | "promoted" | "archived" | "all") {
                        return Err(format!(
                            "Invalid inbox status '{}'. Expected: open, promoted, archived, or all",
                            st
                        ));
                    }
                }
                let items = self
                    .db
                    .list_inbox(status.as_deref())
                    .map_err(|e| e.to_string())?;
                serde_json::to_value(items).map_err(|e| e.to_string())
            }
            "capture_inbox" => {
                let title = req_str(args, "title")?;
                let notes = opt_str_preserve_empty(args, "notes")?.unwrap_or_default();
                let domain = opt_str_nonempty(args, "domain")?;
                if let Some(ref d) = domain {
                    if !is_valid_domain(d) {
                        return Err(format!(
                            "Invalid domain '{}'. Expected: dev, academic, life",
                            d
                        ));
                    }
                }
                let item = self
                    .db
                    .create_inbox_item(CreateInboxItemInput {
                        title,
                        notes,
                        domain,
                    })
                    .map_err(|e| e.to_string())?;
                self.emit_event("inbox.created", None, Some(item.id.clone()))
                    .await;
                serde_json::to_value(item).map_err(|e| e.to_string())
            }
            "update_inbox" => {
                let id = req_str_any(args, &["id", "inbox_id"])?;
                let title = opt_str_nonempty(args, "title")?;
                let notes = opt_str_preserve_empty(args, "notes")?;
                let domain = opt_str_nonempty(args, "domain")?;
                if let Some(ref d) = domain {
                    if !is_valid_domain(d) {
                        return Err(format!(
                            "Invalid domain '{}'. Expected: dev, academic, life",
                            d
                        ));
                    }
                }
                let status = opt_str_nonempty(args, "status")?;
                let item = self
                    .db
                    .update_inbox_item(
                        &id,
                        UpdateInboxItemInput {
                            title,
                            notes,
                            domain,
                            status,
                        },
                    )
                    .map_err(|e| e.to_string())?;
                self.emit_event("inbox.updated", None, Some(item.id.clone()))
                    .await;
                serde_json::to_value(item).map_err(|e| e.to_string())
            }
            "delete_inbox" => {
                let id = req_str_any(args, &["id", "inbox_id"])?;
                let deleted = self.db.delete_inbox_item(&id).map_err(|e| e.to_string())?;
                if !deleted {
                    return Err(format!("Inbox item not found: {}", id));
                }
                self.emit_event("inbox.deleted", None, Some(id.clone()))
                    .await;
                Ok(json!({ "deleted": true, "id": id }))
            }
            "promote_inbox" => {
                let id = req_str_any(args, &["id", "inbox_id"])?;
                let project = req_str(args, "project")?;
                let priority = opt_str_nonempty(args, "priority")?;
                let due_date = opt_str_nonempty(args, "due_date")?;
                let is_focus = opt_bool(args, "is_focus")?;

                let (inbox_item, task) = self
                    .db
                    .promote_inbox_item(
                        &id,
                        PromoteInboxInput {
                            project_id: project,
                            priority,
                            due_date,
                            is_focus,
                        },
                    )
                    .map_err(format_repo_error)?;

                self.emit_event(
                    "inbox.promoted",
                    Some(task.project_id.clone()),
                    Some(task.id.clone()),
                )
                .await;

                Ok(json!({
                    "inbox": inbox_item,
                    "task": task,
                }))
            }
            "get_review" => {
                let review = self
                    .db
                    .get_current_weekly_review()
                    .map_err(|e| e.to_string())?;
                serde_json::to_value(review).map_err(|e| e.to_string())
            }
            "save_review" => {
                let current = self
                    .db
                    .get_current_weekly_review()
                    .map_err(|e| e.to_string())?;
                let week_start = opt_str_nonempty(args, "week_start")?
                    .unwrap_or_else(|| current.week_start.clone());
                let existing = if week_start == current.week_start {
                    current.review
                } else {
                    self.db
                        .list_weekly_reviews(200)
                        .map_err(|e| e.to_string())?
                        .into_iter()
                        .find(|r| r.week_start == week_start)
                };

                let wins = opt_str_preserve_empty(args, "wins")?.unwrap_or_else(|| {
                    existing
                        .as_ref()
                        .map(|r| r.wins.clone())
                        .unwrap_or_default()
                });
                let drainers = opt_str_preserve_empty(args, "drainers")?.unwrap_or_else(|| {
                    existing
                        .as_ref()
                        .map(|r| r.drainers.clone())
                        .unwrap_or_default()
                });
                let next_week_focus = opt_str_preserve_empty(args, "next_week_focus")?
                    .unwrap_or_else(|| {
                        existing
                            .as_ref()
                            .map(|r| r.next_week_focus.clone())
                            .unwrap_or_default()
                    });
                let energy_score =
                    opt_i32(args, "energy_score")?.or_else(|| existing.as_ref().map(|r| r.energy_score));
                let stats = existing.map(|r| r.stats);

                let review = self
                    .db
                    .upsert_weekly_review(UpsertWeeklyReviewInput {
                        week_start,
                        wins,
                        drainers,
                        next_week_focus,
                        energy_score,
                        stats,
                    })
                    .map_err(|e| e.to_string())?;

                self.emit_event("review.saved", None, Some(review.id.clone()))
                    .await;

                serde_json::to_value(review).map_err(|e| e.to_string())
            }
            "checkin_habit" => {
                let habit_id = req_str_any(args, &["habit_id", "id"])?;
                let date = match opt_str_nonempty(args, "date")? {
                    Some(d) => {
                        if NaiveDate::parse_from_str(&d, "%Y-%m-%d").is_err() {
                            return Err(format!(
                                "Invalid date '{}'. Expected YYYY-MM-DD",
                                d
                            ));
                        }
                        d
                    }
                    None => Utc::now().format("%Y-%m-%d").to_string(),
                };
                let checked = opt_bool(args, "checked")?.unwrap_or(true);

                let item = self
                    .db
                    .get_module_item(&habit_id)
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| format!("Habit not found: {}", habit_id))?;
                if item.module_id != "habits" {
                    return Err(format!(
                        "Module item '{}' belongs to '{}', expected 'habits'",
                        habit_id, item.module_id
                    ));
                }

                let mut data_map = match item.data {
                    Value::Object(map) => map,
                    _ => Map::new(),
                };
                let mut checkins: Vec<String> = match data_map.get("checkins") {
                    Some(Value::Array(arr)) => arr
                        .iter()
                        .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect(),
                    Some(Value::Object(obj)) => obj
                        .iter()
                        .filter_map(|(k, v)| {
                            if v.as_bool() == Some(true) && !k.trim().is_empty() {
                                Some(k.trim().to_string())
                            } else {
                                None
                            }
                        })
                        .collect(),
                    _ => Vec::new(),
                };

                if checked {
                    checkins.push(date);
                } else {
                    checkins.retain(|d| d != &date);
                }
                checkins.sort();
                checkins.dedup();
                data_map.insert(
                    "checkins".to_string(),
                    Value::Array(checkins.into_iter().map(Value::String).collect()),
                );

                let updated = self
                    .db
                    .upsert_module_item(UpsertModuleItemInput {
                        id: Some(item.id),
                        project_id: item.project_id,
                        module_id: item.module_id,
                        item_type: Some(item.item_type),
                        title: item.title,
                        status: Some(item.status),
                        data: Value::Object(data_map),
                        position: Some(item.position),
                    })
                    .map_err(|e| e.to_string())?;

                self.emit_event(
                    "module_item.upserted",
                    Some(updated.project_id.clone()),
                    Some(updated.id.clone()),
                )
                .await;

                serde_json::to_value(updated).map_err(|e| e.to_string())
            }
            other => Err(format!(
                "Invalid action '{}'. Expected: today, list_inbox, capture_inbox, update_inbox, delete_inbox, promote_inbox, get_review, save_review, checkin_habit",
                other
            )),
        }
    }

    async fn emit_event(
        &self,
        event_type: &str,
        project_id: Option<String>,
        entity_id: Option<String>,
    ) {
        let payload = EventPayload {
            event_type: event_type.to_string(),
            project_id,
            entity_id,
            source: "mcp".to_string(),
            timestamp: now_iso(),
        };

        if let Some(tx) = &self.events_tx {
            let _ = tx.send(payload);
            return;
        }

        if let Some(url) = &self.notify_url {
            let Some(addr) = parse_http_host_port(url) else {
                return;
            };
            let Ok(body) = serde_json::to_string(&payload) else {
                return;
            };
            let req = format!(
                "POST /api/internal/notify HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                addr,
                body.len(),
                body
            );

            let _ = tokio::time::timeout(Duration::from_millis(300), async move {
                if let Ok(mut stream) = TcpStream::connect(&addr).await {
                    if stream.write_all(req.as_bytes()).await.is_ok() {
                        let _ = stream.flush().await;
                        let _ = stream.shutdown().await;
                        let mut buf = [0u8; 64];
                        let _ = stream.read(&mut buf).await;
                    }
                }
            })
            .await;
        }
    }
}

pub async fn run_stdio(
    db: Arc<Database>,
    registry: Arc<ModuleRegistry>,
    notify_url: Option<String>,
) -> Result<()> {
    let server = McpServer::new(db, registry, None, notify_url);
    let stdin = tokio::io::stdin();
    let stdout = tokio::io::stdout();
    let mut lines = BufReader::new(stdin).lines();
    let mut writer = BufWriter::new(stdout);

    while let Some(line) = lines.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let response = match serde_json::from_str::<Value>(trimmed) {
            Ok(req) => server.handle_jsonrpc(req).await,
            Err(err) => Some(jsonrpc_error(
                Value::Null,
                -32700,
                format!("Parse error: {}", err),
            )),
        };

        if let Some(resp) = response {
            let encoded = serde_json::to_string(&resp)?;
            writer.write_all(encoded.as_bytes()).await?;
            writer.write_all(b"\n").await?;
            writer.flush().await?;
        }
    }

    Ok(())
}

fn normalize_remote_mcp_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.ends_with("/mcp") || trimmed.contains("/mcp?") {
        trimmed.to_string()
    } else {
        format!("{}/mcp", trimmed)
    }
}

pub async fn forward_remote_jsonrpc(
    client: &reqwest::Client,
    remote_url: &str,
    token: Option<&str>,
    req: &Value,
) -> Option<Value> {
    let req_id = req.get("id").cloned();
    let endpoint = normalize_remote_mcp_url(remote_url);
    let body = match serde_json::to_string(req) {
        Ok(b) => b,
        Err(err) => {
            return req_id.map(|id| jsonrpc_error(id, -32603, format!("Serialize error: {}", err)));
        }
    };

    let mut builder = client
        .post(&endpoint)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body);

    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        builder = builder.header("Authorization", format!("Bearer {}", tok));
    }

    let resp = match builder.send().await {
        Ok(r) => r,
        Err(err) => {
            let root = anyhow::Error::new(err);
            return req_id.map(|id| {
                jsonrpc_error(
                    id,
                    -32000,
                    format!("Remote MCP request failed ({}): {:#}", endpoint, root),
                )
            });
        }
    };

    let status = resp.status();
    let text = match resp.text().await {
        Ok(t) => t,
        Err(err) => {
            return req_id.map(|id| {
                jsonrpc_error(
                    id,
                    -32000,
                    format!("Failed to read remote MCP response: {}", err),
                )
            });
        }
    };

    if status == reqwest::StatusCode::ACCEPTED || status == reqwest::StatusCode::NO_CONTENT {
        return None;
    }

    if !status.is_success() {
        let detail = text.trim();
        return req_id.map(|id| {
            jsonrpc_error(
                id,
                -32000,
                format!(
                    "Remote MCP HTTP {}: {}",
                    status.as_u16(),
                    if detail.is_empty() {
                        status.canonical_reason().unwrap_or("Error")
                    } else {
                        detail
                    }
                ),
            )
        });
    }

    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    match serde_json::from_str::<Value>(trimmed) {
        Ok(val) => Some(val),
        Err(err) => req_id.map(|id| {
            jsonrpc_error(
                id,
                -32000,
                format!("Invalid JSON from remote MCP server: {}", err),
            )
        }),
    }
}

pub async fn run_stdio_remote(remote_url: String, token: Option<String>) -> Result<()> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()?;
    let endpoint = normalize_remote_mcp_url(&remote_url);
    let stdin = tokio::io::stdin();
    let stdout = tokio::io::stdout();
    let mut lines = BufReader::new(stdin).lines();
    let mut writer = BufWriter::new(stdout);

    while let Some(line) = lines.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let response = match serde_json::from_str::<Value>(trimmed) {
            Ok(req) => forward_remote_jsonrpc(&client, &endpoint, token.as_deref(), &req).await,
            Err(err) => Some(jsonrpc_error(
                Value::Null,
                -32700,
                format!("Parse error: {}", err),
            )),
        };

        if let Some(resp) = response {
            let encoded = serde_json::to_string(&resp)?;
            writer.write_all(encoded.as_bytes()).await?;
            writer.write_all(b"\n").await?;
            writer.flush().await?;
        }
    }

    Ok(())
}

fn parse_http_host_port(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_scheme = if let Some(rest) = trimmed.strip_prefix("http://") {
        rest
    } else if trimmed.contains("://") {
        return None;
    } else {
        trimmed
    };

    let authority = without_scheme.split('/').next()?.trim();
    if authority.is_empty() {
        return None;
    }

    if authority.starts_with('[') {
        if authority.contains("]:") {
            Some(authority.to_string())
        } else {
            Some(format!("{}:80", authority))
        }
    } else if authority.contains(':') {
        Some(authority.to_string())
    } else {
        Some(format!("{}:80", authority))
    }
}

fn jsonrpc_result(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn jsonrpc_error(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
}

fn args_obj(arguments: Value) -> std::result::Result<Map<String, Value>, String> {
    match arguments {
        Value::Null => Ok(Map::new()),
        Value::Object(map) => Ok(map),
        _ => Err("Invalid arguments: expected a JSON object".to_string()),
    }
}

fn req_str_any(obj: &Map<String, Value>, keys: &[&str]) -> std::result::Result<String, String> {
    for key in keys {
        if let Some(val) = opt_str_nonempty(obj, key)? {
            return Ok(val);
        }
    }
    Err(format!("Missing required parameter '{}'", keys[0]))
}

fn req_str(obj: &Map<String, Value>, key: &str) -> std::result::Result<String, String> {
    match obj.get(key) {
        Some(Value::String(s)) if !s.trim().is_empty() => Ok(s.trim().to_string()),
        Some(Value::String(_)) => Err(format!("Parameter '{}' must not be empty", key)),
        Some(_) => Err(format!("Parameter '{}' must be a string", key)),
        None => Err(format!("Missing required parameter '{}'", key)),
    }
}

fn opt_str_nonempty(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<String>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Some(_) => Err(format!("Parameter '{}' must be a string", key)),
    }
}

fn opt_str_preserve_empty(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<String>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(format!("Parameter '{}' must be a string", key)),
    }
}

fn opt_nullable_str(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<Option<String>>, String> {
    match obj.get(key) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(s)) => Ok(Some(Some(s.clone()))),
        Some(_) => Err(format!("Parameter '{}' must be a string or null", key)),
    }
}

fn opt_bool(obj: &Map<String, Value>, key: &str) -> std::result::Result<Option<bool>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(b)) => Ok(Some(*b)),
        Some(_) => Err(format!("Parameter '{}' must be a boolean", key)),
    }
}

fn opt_i32(obj: &Map<String, Value>, key: &str) -> std::result::Result<Option<i32>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => {
            let Some(v) = n.as_i64().and_then(|x| i32::try_from(x).ok()) else {
                return Err(format!("Parameter '{}' must be an integer", key));
            };
            Ok(Some(v))
        }
        Some(_) => Err(format!("Parameter '{}' must be an integer or null", key)),
    }
}

fn opt_nullable_i32(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<Option<i32>>, String> {
    match obj.get(key) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::Number(n)) => {
            let Some(v) = n.as_i64().and_then(|x| i32::try_from(x).ok()) else {
                return Err(format!("Parameter '{}' must be an integer", key));
            };
            Ok(Some(Some(v)))
        }
        Some(_) => Err(format!("Parameter '{}' must be an integer or null", key)),
    }
}

fn opt_checklist(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<Vec<ChecklistItem>>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(val @ Value::Array(_)) => serde_json::from_value::<Vec<ChecklistItem>>(val.clone())
            .map(Some)
            .map_err(|e| {
                format!(
                    "Parameter '{}' must be an array of {{id, text, done}}: {}",
                    key, e
                )
            }),
        Some(_) => Err(format!(
            "Parameter '{}' must be an array of {{id, text, done}}",
            key
        )),
    }
}

fn opt_str_vec(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<Vec<String>>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(arr)) => {
            let mut out = Vec::with_capacity(arr.len());
            for item in arr {
                match item {
                    Value::String(s) => out.push(s.clone()),
                    _ => {
                        return Err(format!(
                            "Parameter '{}' must be an array of strings",
                            key
                        ))
                    }
                }
            }
            Ok(Some(out))
        }
        Some(_) => Err(format!("Parameter '{}' must be an array of strings", key)),
    }
}

fn format_repo_error(err: RepoError) -> String {
    match err {
        RepoError::Conflict(msg) => format!("Conflict: {}", msg),
        RepoError::NotFound(msg) => msg,
        RepoError::Validation(msg) => format!("Validation error: {}", msg),
        RepoError::Internal(e) => e.to_string(),
    }
}

fn opt_object_value(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<Value>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(val @ Value::Object(_)) => Ok(Some(val.clone())),
        Some(_) => Err(format!("Parameter '{}' must be a JSON object", key)),
    }
}

fn opt_wip_limits(
    obj: &Map<String, Value>,
    key: &str,
) -> std::result::Result<Option<HashMap<String, usize>>, String> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(map)) => {
            let mut out = HashMap::with_capacity(map.len());
            for (col, val) in map {
                let col_name = col.trim();
                if col_name.is_empty() {
                    return Err(format!("Parameter '{}' contains an empty column name", key));
                }
                let Some(limit) = val
                    .as_u64()
                    .filter(|&n| n > 0)
                    .and_then(|n| usize::try_from(n).ok())
                else {
                    return Err(format!(
                        "Parameter '{}.{}' must be a positive integer",
                        key, col_name
                    ));
                };
                out.insert(col_name.to_string(), limit);
            }
            Ok(Some(out))
        }
        Some(_) => Err(format!(
            "Parameter '{}' must be an object mapping column name to positive integer",
            key
        )),
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "list_projects",
            "description": "List projects filtered optionally by lifecycle state and search query.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "lifecycle": {
                        "type": "string",
                        "enum": ["active", "sidelined", "completed", "archived", "all"],
                        "description": "Filter by lifecycle state (defaults to all)."
                    },
                    "search": {
                        "type": "string",
                        "description": "Case-insensitive search across project name, slug, description, and resume_summary."
                    }
                }
            }
        },
        {
            "name": "create_project",
            "description": "Create a new software engineering, thesis, research, or hybrid project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "Human-readable project name."
                    },
                    "domain": {
                        "type": "string",
                        "enum": ["dev", "academic", "life"],
                        "description": "Life-OS project domain (defaults based on template_id)."
                    },
                    "template_id": {
                        "type": "string",
                        "enum": ["dev", "thesis", "research", "hybrid"],
                        "description": "Project template preset determining default modules and columns."
                    },
                    "description": {
                        "type": "string",
                        "description": "Project overview and goals."
                    },
                    "repo_path": {
                        "type": "string",
                        "description": "Optional local filesystem path to the repository or workspace."
                    },
                    "enabled_modules": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Override enabled module IDs (e.g., kanban, sprints, timeline, git_links, literature, experiments, chapters, advisor_notes, habits, goals, notes)."
                    },
                    "columns": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Override Kanban column names."
                    },
                    "wip_limits": {
                        "type": "object",
                        "additionalProperties": { "type": "integer", "minimum": 1 },
                        "description": "Optional WIP limits mapping column name to a positive integer."
                    },
                    "resume_summary": {
                        "type": "string",
                        "description": "Short context summary for resuming work quickly."
                    },
                    "custom_fields": {
                        "type": "object",
                        "description": "Arbitrary project-level custom fields JSON object."
                    }
                },
                "required": ["name"]
            }
        },
        {
            "name": "update_project",
            "description": "Update project metadata, lifecycle state, enabled modules, Kanban columns, WIP limits, or resume summary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "name": {
                        "type": "string"
                    },
                    "description": {
                        "type": "string"
                    },
                    "lifecycle": {
                        "type": "string",
                        "enum": ["active", "sidelined", "completed", "archived"]
                    },
                    "domain": {
                        "type": "string",
                        "enum": ["dev", "academic", "life"],
                        "description": "Life-OS project domain."
                    },
                    "enabled_modules": {
                        "type": "array",
                        "items": { "type": "string" }
                    },
                    "columns": {
                        "type": "array",
                        "items": { "type": "string" }
                    },
                    "wip_limits": {
                        "type": "object",
                        "additionalProperties": { "type": "integer", "minimum": 1 },
                        "description": "Optional WIP limits mapping column name to a positive integer."
                    },
                    "repo_path": {
                        "type": ["string", "null"],
                        "description": "Local repository path (pass null to clear)."
                    },
                    "resume_summary": {
                        "type": "string"
                    },
                    "custom_fields": {
                        "type": "object",
                        "description": "Arbitrary project-level custom fields JSON object."
                    }
                },
                "required": ["project"]
            }
        },
        {
            "name": "get_project_context",
            "description": "Fetch full project context including active agents, open tasks, milestones, recent logs, blockers, and module item counts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    }
                },
                "required": ["project"]
            }
        },
        {
            "name": "list_tasks",
            "description": "List tasks optionally filtered by project (ID or slug), status, priority, or claiming agent.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "status": {
                        "type": "string",
                        "description": "Kanban column/status filter."
                    },
                    "priority": {
                        "type": "string",
                        "enum": ["low", "medium", "high", "urgent"]
                    },
                    "claimed_by": {
                        "type": "string",
                        "description": "Filter by claiming agent_id."
                    }
                }
            }
        },
        {
            "name": "create_task",
            "description": "Create a new task on a project's Kanban board.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "title": {
                        "type": "string"
                    },
                    "description": {
                        "type": "string"
                    },
                    "status": {
                        "type": "string",
                        "description": "Column/status (e.g., backlog, todo, in_progress, in_review, done)."
                    },
                    "priority": {
                        "type": "string",
                        "enum": ["low", "medium", "high", "urgent"]
                    },
                    "assignee": {
                        "type": "string"
                    },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" }
                    },
                    "due_date": {
                        "type": "string",
                        "description": "ISO date or timestamp."
                    },
                    "sprint_id": {
                        "type": ["string", "null"],
                        "description": "Optional sprint ID to assign the task to (null for backlog)."
                    },
                    "story_points": {
                        "type": ["integer", "null"],
                        "description": "Optional story points estimate."
                    },
                    "blocked_reason": {
                        "type": ["string", "null"],
                        "description": "Optional blocker reason if the task is blocked."
                    },
                    "checklist": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "text": { "type": "string" },
                                "done": { "type": "boolean" }
                            },
                            "required": ["id", "text", "done"]
                        },
                        "description": "Optional subtask checklist items."
                    },
                    "is_focus": {
                        "type": "boolean",
                        "description": "Mark task as part of Today's focus list."
                    },
                    "recurrence": {
                        "type": ["string", "null"],
                        "enum": ["daily", "weekdays", "weekly", "monthly", null],
                        "description": "Optional recurrence schedule (daily, weekdays, weekly, monthly, or null)."
                    }
                },
                "required": ["project", "title"]
            }
        },
        {
            "name": "update_task",
            "description": "Update task fields, move status/column, release an agent claim, or delete a task.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task_id": {
                        "type": "string"
                    },
                    "delete": {
                        "type": "boolean",
                        "description": "Set true to delete this task."
                    },
                    "title": {
                        "type": "string"
                    },
                    "description": {
                        "type": "string"
                    },
                    "status": {
                        "type": "string"
                    },
                    "priority": {
                        "type": "string",
                        "enum": ["low", "medium", "high", "urgent"]
                    },
                    "assignee": {
                        "type": ["string", "null"]
                    },
                    "release_claim": {
                        "type": "boolean",
                        "description": "Set true to clear claimed_by_agent and claimed_at."
                    },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" }
                    },
                    "due_date": {
                        "type": ["string", "null"]
                    },
                    "sprint_id": {
                        "type": ["string", "null"],
                        "description": "Sprint ID (pass null to move task back to backlog)."
                    },
                    "story_points": {
                        "type": ["integer", "null"],
                        "description": "Story points estimate (pass null to clear)."
                    },
                    "blocked_reason": {
                        "type": ["string", "null"],
                        "description": "Blocker reason (pass null to unblock)."
                    },
                    "checklist": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "text": { "type": "string" },
                                "done": { "type": "boolean" }
                            },
                            "required": ["id", "text", "done"]
                        },
                        "description": "Replace task subtask checklist items."
                    },
                    "is_focus": {
                        "type": "boolean",
                        "description": "Set or clear Today's focus flag on this task."
                    },
                    "recurrence": {
                        "type": ["string", "null"],
                        "enum": ["daily", "weekdays", "weekly", "monthly", null],
                        "description": "Recurrence schedule (daily, weekdays, weekly, monthly, or pass null to clear)."
                    }
                },
                "required": ["task_id"]
            }
        },
        {
            "name": "claim_task",
            "description": "Atomically claim a task for an agent to prevent multi-agent collisions. Fails with conflict if already claimed by another agent unless force=true.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task_id": {
                        "type": "string"
                    },
                    "agent_id": {
                        "type": "string"
                    },
                    "force": {
                        "type": "boolean",
                        "description": "Override an existing claim held by another agent."
                    }
                },
                "required": ["task_id", "agent_id"]
            }
        },
        {
            "name": "agent_heartbeat",
            "description": "Report live agent presence, state, active project/task, workspace, and git branch to the dashboard.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "agent_id": {
                        "type": "string"
                    },
                    "agent_name": {
                        "type": "string"
                    },
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "task_id": {
                        "type": "string"
                    },
                    "state": {
                        "type": "string",
                        "enum": ["working", "in_review", "blocked", "idle"]
                    },
                    "current_action": {
                        "type": "string"
                    },
                    "workspace": {
                        "type": "string"
                    },
                    "branch": {
                        "type": "string"
                    }
                },
                "required": ["agent_id", "agent_name", "state"]
            }
        },
        {
            "name": "add_log",
            "description": "Append a structured decision, handoff, progress update, blocker, advisor note, or git event log entry to a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "kind": {
                        "type": "string",
                        "enum": ["decision", "handoff", "progress", "blocker", "advisor_note", "git_event"]
                    },
                    "author": {
                        "type": "string"
                    },
                    "title": {
                        "type": "string"
                    },
                    "body": {
                        "type": "string"
                    },
                    "task_id": {
                        "type": "string"
                    },
                    "links": {
                        "type": "array",
                        "items": { "type": "string" }
                    }
                },
                "required": ["project", "kind", "author", "title"]
            }
        },
        {
            "name": "list_module_items",
            "description": "List typed pluggable module items (git_links, literature, experiments, chapters, advisor_notes, habits, goals, notes, or custom modules) for a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug."
                    },
                    "module_id": {
                        "type": "string",
                        "description": "Optional module filter (git_links, literature, experiments, chapters, advisor_notes, habits, goals, notes, or custom module ID)."
                    },
                    "status": {
                        "type": "string",
                        "description": "Optional module-specific status filter."
                    }
                },
                "required": ["project"]
            }
        },
        {
            "name": "upsert_module_item",
            "description": "Create, update, or delete a pluggable module item for built-in modules (git_links, literature, experiments, chapters, advisor_notes, habits, goals, notes) or custom module IDs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug (required unless delete=true)."
                    },
                    "module_id": {
                        "type": "string",
                        "description": "Built-in module ID (git_links, literature, experiments, chapters, advisor_notes, habits, goals, notes) or a custom module ID (required unless delete=true)."
                    },
                    "title": {
                        "type": "string",
                        "description": "Item title (required unless delete=true)."
                    },
                    "id": {
                        "type": "string",
                        "description": "Existing module item ID to update or delete; omit when creating a new item."
                    },
                    "delete": {
                        "type": "boolean",
                        "description": "Set true (with id) to delete the module item."
                    },
                    "item_type": {
                        "type": "string"
                    },
                    "status": {
                        "type": "string"
                    },
                    "data": {
                        "type": "object",
                        "description": "Module-specific structured fields JSON object."
                    }
                }
            }
        },
        {
            "name": "manage_milestones",
            "description": "List, create, update, or delete project milestones and deadlines (release, academic, defense, submission, custom).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": ["list", "create", "update", "delete"],
                        "description": "Operation to perform."
                    },
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug (required for create; optional filter for list)."
                    },
                    "id": {
                        "type": "string",
                        "description": "Milestone ID (required for update and delete)."
                    },
                    "title": {
                        "type": "string",
                        "description": "Milestone title (required for create)."
                    },
                    "description": {
                        "type": "string"
                    },
                    "kind": {
                        "type": "string",
                        "enum": ["release", "academic", "defense", "submission", "custom"]
                    },
                    "due_date": {
                        "type": ["string", "null"],
                        "description": "ISO date or timestamp (pass null on update to clear)."
                    },
                    "status": {
                        "type": "string",
                        "enum": ["upcoming", "in_progress", "completed", "missed"]
                    },
                    "depends_on": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "List of prerequisite milestone IDs."
                    }
                },
                "required": ["action"]
            }
        },
        {
            "name": "manage_sprints",
            "description": "Manage Agile sprints (list, create, update, delete, start, complete) and fetch project agile metrics (burndown, velocity, cycle/lead time, WIP).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": ["list", "create", "update", "delete", "start", "complete", "metrics"],
                        "description": "Operation to perform."
                    },
                    "project": {
                        "type": "string",
                        "description": "Project ID or slug (required for create and metrics; optional filter for list)."
                    },
                    "id": {
                        "type": "string",
                        "description": "Sprint ID (required for update, delete, start, complete)."
                    },
                    "name": {
                        "type": "string",
                        "description": "Sprint name (required for create)."
                    },
                    "goal": {
                        "type": "string"
                    },
                    "start_date": {
                        "type": ["string", "null"],
                        "description": "YYYY-MM-DD start date (pass null on update to clear)."
                    },
                    "end_date": {
                        "type": ["string", "null"],
                        "description": "YYYY-MM-DD end date (pass null on update to clear)."
                    },
                    "status": {
                        "type": "string",
                        "enum": ["planned", "active", "completed", "all"],
                        "description": "Optional status filter for list."
                    },
                    "move_unfinished_to_sprint_id": {
                        "type": "string",
                        "description": "Optional target sprint ID when completing a sprint (omit to move unfinished tasks to backlog)."
                    },
                    "retro_went_well": {
                        "type": "string"
                    },
                    "retro_to_improve": {
                        "type": "string"
                    },
                    "retro_actions": {
                        "type": "string"
                    }
                },
                "required": ["action"]
            }
        },
        {
            "name": "manage_life",
            "description": "Read and update Today view, Quick-Capture Inbox, habit check-ins, and Weekly Life Reviews.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": [
                            "today",
                            "list_inbox",
                            "capture_inbox",
                            "update_inbox",
                            "delete_inbox",
                            "promote_inbox",
                            "get_review",
                            "save_review",
                            "checkin_habit"
                        ],
                        "description": "Operation to perform."
                    },
                    "id": {
                        "type": "string",
                        "description": "Inbox item ID (for update_inbox, delete_inbox, promote_inbox)."
                    },
                    "status": {
                        "type": "string",
                        "enum": ["open", "promoted", "archived", "all"],
                        "description": "Inbox status (filter for list_inbox, or new status for update_inbox)."
                    },
                    "title": {
                        "type": "string",
                        "description": "Inbox item title (required for capture_inbox)."
                    },
                    "notes": {
                        "type": "string",
                        "description": "Inbox item notes."
                    },
                    "domain": {
                        "type": "string",
                        "enum": ["dev", "academic", "life"],
                        "description": "Inbox domain."
                    },
                    "project": {
                        "type": "string",
                        "description": "Target project ID or slug (required for promote_inbox)."
                    },
                    "priority": {
                        "type": "string",
                        "enum": ["low", "medium", "high", "urgent"],
                        "description": "Promoted task priority."
                    },
                    "due_date": {
                        "type": "string",
                        "description": "Promoted task due date (ISO date or timestamp)."
                    },
                    "is_focus": {
                        "type": "boolean",
                        "description": "Mark promoted task as Today focus."
                    },
                    "week_start": {
                        "type": "string",
                        "description": "Monday YYYY-MM-DD for save_review (defaults to current week)."
                    },
                    "wins": {
                        "type": "string",
                        "description": "Weekly review wins."
                    },
                    "drainers": {
                        "type": "string",
                        "description": "Weekly review drainers/frictions."
                    },
                    "next_week_focus": {
                        "type": "string",
                        "description": "Weekly review next-week focus."
                    },
                    "energy_score": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 5,
                        "description": "Weekly energy rating (1-5)."
                    },
                    "habit_id": {
                        "type": "string",
                        "description": "Habit module_item ID (required for checkin_habit)."
                    },
                    "date": {
                        "type": "string",
                        "description": "Check-in date YYYY-MM-DD (defaults to today UTC)."
                    },
                    "checked": {
                        "type": "boolean",
                        "description": "Whether the habit is checked for the date (defaults to true)."
                    }
                },
                "required": ["action"]
            }
        }
    ])
}
