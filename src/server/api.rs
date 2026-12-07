use axum::{
    extract::{ConnectInfo, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{delete, get, patch, post},
    Json, Router,
};
use futures_util::stream::{Stream, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::net::SocketAddr;
use tokio_stream::wrappers::BroadcastStream;

use crate::db::repo::RepoError;
use crate::db::Database;
use crate::models::{
    AgentHeartbeatInput, ClaimTaskInput, CompleteSprintInput, CreateInboxItemInput, CreateLogInput,
    CreateMilestoneInput, CreateProjectInput, CreateSprintInput, CreateTaskInput, EventPayload,
    ProjectTemplate, PromoteInboxInput, SetupPack, UpdateInboxItemInput, UpdateMilestoneInput,
    UpdateProjectInput, UpdateSprintInput, UpdateTaskInput, UpsertModuleInput,
    UpsertModuleItemInput, UpsertSpaceInput, UpsertWeeklyReviewInput, UserPreferences,
};
use crate::server::{auth, AppState};

#[derive(Debug)]
pub enum ApiError {
    NotFound(String),
    Conflict(String),
    Validation(String),
    Internal(String),
}

impl From<RepoError> for ApiError {
    fn from(err: RepoError) -> Self {
        match err {
            RepoError::NotFound(msg) => Self::NotFound(msg),
            RepoError::Conflict(msg) => Self::Conflict(msg),
            RepoError::Validation(msg) => Self::Validation(msg),
            RepoError::Internal(e) => Self::from(e),
        }
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(err: anyhow::Error) -> Self {
        if let Some(repo_err) = err.downcast_ref::<RepoError>() {
            return match repo_err {
                RepoError::NotFound(msg) => Self::NotFound(msg.clone()),
                RepoError::Conflict(msg) => Self::Conflict(msg.clone()),
                RepoError::Validation(msg) => Self::Validation(msg.clone()),
                RepoError::Internal(e) => Self::Internal(e.to_string()),
            };
        }
        Self::Internal(err.to_string())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            Self::NotFound(msg) => (StatusCode::NOT_FOUND, msg),
            Self::Conflict(msg) => (StatusCode::CONFLICT, msg),
            Self::Validation(msg) => (StatusCode::BAD_REQUEST, msg),
            Self::Internal(msg) => (StatusCode::INTERNAL_SERVER_ERROR, msg),
        };
        (status, Json(json!({ "error": msg }))).into_response()
    }
}

type ApiResult<T> = std::result::Result<T, ApiError>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .route("/auth/status", get(auth_status))
        .route("/auth/login", post(auth_login))
        .route("/auth/logout", post(auth_logout))
        .route("/backups", get(list_backups).post(create_backup))
        .route("/backups/{filename}", get(download_backup))
        .route("/today", get(get_today))
        .route("/inbox", get(list_inbox).post(create_inbox_item))
        .route(
            "/inbox/{id}",
            patch(update_inbox_item).delete(delete_inbox_item),
        )
        .route("/inbox/{id}/promote", post(promote_inbox_item))
        .route(
            "/reviews",
            get(list_weekly_reviews).post(upsert_weekly_review),
        )
        .route("/reviews/current", get(get_current_weekly_review))
        .route("/dashboard", get(get_dashboard))
        .route("/spaces", get(list_spaces).post(upsert_space))
        .route("/spaces/{id}", delete(delete_space))
        .route("/modules", get(list_modules).post(upsert_module))
        .route("/modules/{id}", delete(delete_module))
        .route("/settings", get(get_settings).put(save_settings))
        .route("/setup/export", get(export_setup))
        .route("/setup/import", post(import_setup))
        .route("/plugins", get(list_plugins))
        .route("/templates", get(list_templates).post(upsert_template))
        .route("/projects", get(list_projects).post(create_project))
        .route("/projects/import", post(import_project))
        .route("/projects/{id}", get(get_project).patch(update_project))
        .route("/projects/{id}/context", get(get_project_context))
        .route("/projects/{id}/metrics", get(get_project_metrics))
        .route("/projects/{id}/export", get(export_project))
        .route("/projects/{id}/module-items", get(list_project_module_items))
        .route("/sprints", get(list_sprints).post(create_sprint))
        .route("/sprints/{id}", patch(update_sprint).delete(delete_sprint))
        .route("/sprints/{id}/start", post(start_sprint))
        .route("/sprints/{id}/complete", post(complete_sprint))
        .route("/tasks", get(list_tasks).post(create_task))
        .route("/tasks/{id}", patch(update_task).delete(delete_task))
        .route("/tasks/{id}/claim", post(claim_task))
        .route("/milestones", get(list_milestones).post(create_milestone))
        .route(
            "/milestones/{id}",
            patch(update_milestone).delete(delete_milestone),
        )
        .route("/agents", get(list_agents))
        .route("/agents/heartbeat", post(agent_heartbeat))
        .route("/logs", get(list_logs).post(add_log))
        .route("/module-items", post(upsert_module_item))
        .route("/module-items/{id}", delete(delete_module_item))
        .route("/events", get(sse_events))
        .route("/internal/notify", post(internal_notify))
}

async fn health() -> Json<Value> {
    Json(json!({
        "ok": true,
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn auth_status(State(state): State<AppState>, headers: HeaderMap) -> Json<Value> {
    Json(json!({
        "auth_enabled": state.app_password.is_some(),
        "authenticated": auth::is_authenticated(state.app_password.as_deref(), &headers),
    }))
}

#[derive(Deserialize)]
struct AuthLoginBody {
    password: String,
}

async fn auth_login(
    State(state): State<AppState>,
    extensions: axum::http::Extensions,
    headers: HeaderMap,
    Json(body): Json<AuthLoginBody>,
) -> Response {
    let Some(expected) = state.app_password.as_deref() else {
        return (
            StatusCode::OK,
            Json(json!({ "ok": true, "auth_enabled": false })),
        )
            .into_response();
    };

    let peer = extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
    let key = auth::effective_client_key(peer, &headers, state.trust_proxy);
    if let Err(retry_after) = state.login_limiter.check_allowed(&key) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, retry_after.to_string())],
            Json(json!({
                "error": format!("Too many failed login attempts. Try again in {}s.", retry_after)
            })),
        )
            .into_response();
    }

    if !auth::verify_password(expected, &body.password) {
        state.login_limiter.record_failure(&key);
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid password" })),
        )
            .into_response();
    }

    state.login_limiter.record_success(&key);
    let token = auth::create_session_token(expected);
    let is_https = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|s| {
            s.split(',')
                .next()
                .map(|p| p.trim().eq_ignore_ascii_case("https"))
                .unwrap_or(false)
        })
        .unwrap_or(false);
    let cookie = auth::build_session_cookie_header(&token, is_https);
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(json!({ "ok": true, "auth_enabled": true })),
    )
        .into_response()
}

async fn auth_logout() -> impl IntoResponse {
    (
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, auth::build_clear_cookie_header())],
    )
}

async fn list_backups(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let backups = state.db.list_backups()?;
    Ok(Json(backups))
}

async fn create_backup(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let backup = state.db.create_backup(14)?;
    state.emit("backup.created", None, Some(backup.filename.clone()), "web");
    Ok((StatusCode::CREATED, Json(backup)))
}

async fn download_backup(
    State(state): State<AppState>,
    Path(filename): Path<String>,
) -> ApiResult<Response> {
    if !Database::is_valid_backup_filename(&filename) {
        return Err(ApiError::Validation(format!(
            "Invalid backup filename: {}",
            filename
        )));
    }
    let path = state
        .db
        .get_backup_path(&filename)
        .ok_or_else(|| ApiError::NotFound(format!("Backup not found: {}", filename)))?;
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|e| ApiError::Internal(format!("Failed to read backup file: {}", e)))?;
    let disposition = format!("attachment; filename=\"{}\"", filename);
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (header::CONTENT_DISPOSITION, disposition),
        ],
        bytes,
    )
        .into_response())
}

async fn get_today(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let summary = state.db.get_today_summary()?;
    Ok(Json(summary))
}

#[derive(Deserialize)]
struct ListInboxQuery {
    status: Option<String>,
}

async fn list_inbox(
    State(state): State<AppState>,
    Query(query): Query<ListInboxQuery>,
) -> ApiResult<impl IntoResponse> {
    let items = state.db.list_inbox(query.status.as_deref())?;
    Ok(Json(items))
}

async fn create_inbox_item(
    State(state): State<AppState>,
    Json(body): Json<CreateInboxItemInput>,
) -> ApiResult<impl IntoResponse> {
    let item = state.db.create_inbox_item(body)?;
    state.emit("inbox.created", None, Some(item.id.clone()), "web");
    Ok((StatusCode::CREATED, Json(item)))
}

async fn update_inbox_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateInboxItemInput>,
) -> ApiResult<impl IntoResponse> {
    let item = state.db.update_inbox_item(&id, body)?;
    state.emit("inbox.updated", None, Some(item.id.clone()), "web");
    Ok(Json(item))
}

async fn delete_inbox_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let deleted = state.db.delete_inbox_item(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Inbox item not found: {}", id)));
    }
    state.emit("inbox.deleted", None, Some(id.clone()), "web");
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn promote_inbox_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<PromoteInboxInput>,
) -> ApiResult<impl IntoResponse> {
    let (inbox_item, task) = state.db.promote_inbox_item(&id, body)?;
    state.emit(
        "inbox.promoted",
        Some(task.project_id.clone()),
        Some(task.id.clone()),
        "web",
    );
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "inbox": inbox_item,
            "task": task,
        })),
    ))
}

async fn list_weekly_reviews(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let reviews = state.db.list_weekly_reviews(26)?;
    Ok(Json(reviews))
}

async fn get_current_weekly_review(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let current = state.db.get_current_weekly_review()?;
    Ok(Json(current))
}

async fn upsert_weekly_review(
    State(state): State<AppState>,
    Json(body): Json<UpsertWeeklyReviewInput>,
) -> ApiResult<impl IntoResponse> {
    let review = state.db.upsert_weekly_review(body)?;
    state.emit("review.saved", None, Some(review.id.clone()), "web");
    Ok(Json(review))
}

async fn get_dashboard(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let summary = state.db.get_dashboard_summary()?;
    Ok(Json(summary))
}

async fn list_spaces(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let spaces = state.db.list_spaces()?;
    Ok(Json(spaces))
}

async fn upsert_space(
    State(state): State<AppState>,
    Json(body): Json<UpsertSpaceInput>,
) -> ApiResult<impl IntoResponse> {
    let space = state.db.upsert_space(body)?;
    state.emit("space.updated", None, Some(space.id.clone()), "web");
    Ok((StatusCode::CREATED, Json(space)))
}

async fn delete_space(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let deleted = state.db.delete_space(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Space not found: {}", id)));
    }
    state.emit("space.deleted", None, Some(id.clone()), "web");
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn list_modules(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let modules = state.db.list_modules()?;
    Ok(Json(modules))
}

async fn upsert_module(
    State(state): State<AppState>,
    Json(body): Json<UpsertModuleInput>,
) -> ApiResult<impl IntoResponse> {
    let module = state.db.upsert_module(body)?;
    state.emit("module.updated", None, Some(module.id.clone()), "web");
    Ok((StatusCode::CREATED, Json(module)))
}

async fn delete_module(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let deleted = state.db.delete_module(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Module not found: {}", id)));
    }
    state.emit("module.deleted", None, Some(id.clone()), "web");
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn get_settings(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let prefs = state.db.get_preferences()?;
    Ok(Json(prefs))
}

async fn save_settings(
    State(state): State<AppState>,
    Json(body): Json<UserPreferences>,
) -> ApiResult<impl IntoResponse> {
    let prefs = state.db.save_preferences(body)?;
    state.emit("settings.updated", None, None, "web");
    Ok(Json(prefs))
}

async fn export_setup(State(state): State<AppState>) -> ApiResult<Response> {
    let pack = state.db.export_setup_pack()?;
    let body = serde_json::to_string_pretty(&pack)
        .map_err(|e| ApiError::Internal(format!("Failed to serialize setup pack: {}", e)))?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/json".to_string()),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"pulsepm-setup.json\"".to_string(),
            ),
        ],
        body,
    )
        .into_response())
}

async fn import_setup(
    State(state): State<AppState>,
    Json(body): Json<SetupPack>,
) -> ApiResult<impl IntoResponse> {
    let imported = state.db.import_setup_pack(body)?;
    state.emit("setup.imported", None, None, "web");
    Ok(Json(imported))
}

async fn list_plugins(State(state): State<AppState>) -> impl IntoResponse {
    Json(crate::server::plugins::discover_plugins(&state.plugins_dir))
}

async fn list_templates(State(state): State<AppState>) -> ApiResult<impl IntoResponse> {
    let templates = state.db.list_templates()?;
    Ok(Json(templates))
}

async fn upsert_template(
    State(state): State<AppState>,
    Json(body): Json<ProjectTemplate>,
) -> ApiResult<impl IntoResponse> {
    let template = state.db.upsert_template(body)?;
    state.emit("template.updated", None, Some(template.id.clone()), "web");
    Ok(Json(template))
}

#[derive(Deserialize)]
struct ListProjectsQuery {
    lifecycle: Option<String>,
    domain: Option<String>,
    q: Option<String>,
}

async fn list_projects(
    State(state): State<AppState>,
    Query(query): Query<ListProjectsQuery>,
) -> ApiResult<impl IntoResponse> {
    let projects = state.db.list_projects_filtered(
        query.lifecycle.as_deref(),
        query.domain.as_deref(),
        query.q.as_deref(),
    )?;
    Ok(Json(projects))
}

async fn create_project(
    State(state): State<AppState>,
    Json(body): Json<CreateProjectInput>,
) -> ApiResult<impl IntoResponse> {
    let project = state.db.create_project(body)?;
    state.emit(
        "project.created",
        Some(project.id.clone()),
        Some(project.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(project)))
}

async fn get_project(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let project = state
        .db
        .get_project_by_id_or_slug(&id)?
        .ok_or_else(|| ApiError::NotFound(format!("Project not found: {}", id)))?;
    Ok(Json(project))
}

async fn update_project(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateProjectInput>,
) -> ApiResult<impl IntoResponse> {
    let project = state.db.update_project(&id, body)?;
    state.emit(
        "project.updated",
        Some(project.id.clone()),
        Some(project.id.clone()),
        "web",
    );
    Ok(Json(project))
}

async fn get_project_context(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let ctx = state
        .db
        .get_project_context(&id)?
        .ok_or_else(|| ApiError::NotFound(format!("Project not found: {}", id)))?;
    Ok(Json(ctx))
}

async fn get_project_metrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let metrics = state
        .db
        .get_agile_metrics(&id)?
        .ok_or_else(|| ApiError::NotFound(format!("Project not found: {}", id)))?;
    Ok(Json(metrics))
}

#[derive(Deserialize)]
struct ListSprintsQuery {
    project_id: Option<String>,
    status: Option<String>,
}

async fn list_sprints(
    State(state): State<AppState>,
    Query(query): Query<ListSprintsQuery>,
) -> ApiResult<impl IntoResponse> {
    let sprints = state
        .db
        .list_sprints(query.project_id.as_deref(), query.status.as_deref())?;
    Ok(Json(sprints))
}

async fn create_sprint(
    State(state): State<AppState>,
    Json(body): Json<CreateSprintInput>,
) -> ApiResult<impl IntoResponse> {
    let sprint = state.db.create_sprint(body)?;
    state.emit(
        "sprint.created",
        Some(sprint.project_id.clone()),
        Some(sprint.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(sprint)))
}

async fn update_sprint(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateSprintInput>,
) -> ApiResult<impl IntoResponse> {
    let sprint = state.db.update_sprint(&id, body)?;
    state.emit(
        "sprint.updated",
        Some(sprint.project_id.clone()),
        Some(sprint.id.clone()),
        "web",
    );
    Ok(Json(sprint))
}

async fn delete_sprint(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let deleted = state.db.delete_sprint(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Sprint not found: {}", id)));
    }
    state.emit("sprint.deleted", None, Some(id.clone()), "web");
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn start_sprint(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let sprint = state.db.start_sprint(&id)?;
    state.emit(
        "sprint.started",
        Some(sprint.project_id.clone()),
        Some(sprint.id.clone()),
        "web",
    );
    Ok(Json(sprint))
}

async fn complete_sprint(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<CompleteSprintInput>>,
) -> ApiResult<impl IntoResponse> {
    let input = body.map(|Json(b)| b).unwrap_or_default();
    let sprint = state.db.complete_sprint(&id, input)?;
    state.emit(
        "sprint.completed",
        Some(sprint.project_id.clone()),
        Some(sprint.id.clone()),
        "web",
    );
    Ok(Json(sprint))
}

#[derive(Deserialize)]
struct ExportQuery {
    format: Option<String>,
}

async fn export_project(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> ApiResult<Response> {
    let project = state
        .db
        .get_project_by_id_or_slug(&id)?
        .ok_or_else(|| ApiError::NotFound(format!("Project not found: {}", id)))?;

    let format = query.format.as_deref().unwrap_or("markdown");
    let (content_type, ext, body) = match format {
        "json" => (
            "application/json",
            "json",
            crate::modules::export_project_json(&state.db, &project)?,
        ),
        "bibtex" => (
            "application/x-bibtex",
            "bib",
            crate::modules::export_project_bibtex(&state.db, &project)?,
        ),
        "markdown" | "md" => (
            "text/markdown",
            "md",
            crate::modules::export_project_markdown(&state.db, &state.registry, &project)?,
        ),
        other => {
            return Err(ApiError::Validation(format!(
                "Unsupported export format: {}",
                other
            )));
        }
    };

    let disposition = format!("attachment; filename=\"{}.{}\"", project.slug, ext);
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type.to_string()),
            (header::CONTENT_DISPOSITION, disposition),
        ],
        body,
    )
        .into_response())
}

async fn import_project(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> ApiResult<impl IntoResponse> {
    let project = state.db.import_project_json(body)?;
    state.emit(
        "project.imported",
        Some(project.id.clone()),
        Some(project.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(project)))
}

#[derive(Deserialize)]
struct ListTasksQuery {
    project_id: Option<String>,
    status: Option<String>,
    priority: Option<String>,
    claimed_by: Option<String>,
    sprint_id: Option<String>,
}

async fn list_tasks(
    State(state): State<AppState>,
    Query(query): Query<ListTasksQuery>,
) -> ApiResult<impl IntoResponse> {
    let tasks = state.db.list_tasks_filtered(
        query.project_id.as_deref(),
        query.status.as_deref(),
        query.priority.as_deref(),
        query.claimed_by.as_deref(),
        query.sprint_id.as_deref(),
    )?;
    Ok(Json(tasks))
}

async fn create_task(
    State(state): State<AppState>,
    Json(body): Json<CreateTaskInput>,
) -> ApiResult<impl IntoResponse> {
    let task = state.db.create_task(body)?;
    state.emit(
        "task.created",
        Some(task.project_id.clone()),
        Some(task.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(task)))
}

async fn update_task(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateTaskInput>,
) -> ApiResult<impl IntoResponse> {
    let task = state.db.update_task(&id, body)?;
    state.emit(
        "task.updated",
        Some(task.project_id.clone()),
        Some(task.id.clone()),
        "web",
    );
    Ok(Json(task))
}

async fn delete_task(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let existing = state.db.get_task(&id)?;
    let deleted = state.db.delete_task(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Task not found: {}", id)));
    }
    state.emit(
        "task.deleted",
        existing.map(|t| t.project_id),
        Some(id.clone()),
        "web",
    );
    Ok(Json(json!({ "deleted": true, "id": id })))
}

#[derive(Deserialize)]
struct ClaimTaskBody {
    agent_id: String,
    #[serde(default)]
    force: bool,
}

async fn claim_task(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<ClaimTaskBody>,
) -> ApiResult<impl IntoResponse> {
    let task = state.db.claim_task(ClaimTaskInput {
        task_id: id,
        agent_id: body.agent_id,
        force: body.force,
    })?;
    state.emit(
        "task.claimed",
        Some(task.project_id.clone()),
        Some(task.id.clone()),
        "web",
    );
    Ok(Json(task))
}

#[derive(Deserialize)]
struct ProjectIdQuery {
    project_id: Option<String>,
}

async fn list_milestones(
    State(state): State<AppState>,
    Query(query): Query<ProjectIdQuery>,
) -> ApiResult<impl IntoResponse> {
    let milestones = state.db.list_milestones(query.project_id.as_deref())?;
    Ok(Json(milestones))
}

async fn create_milestone(
    State(state): State<AppState>,
    Json(body): Json<CreateMilestoneInput>,
) -> ApiResult<impl IntoResponse> {
    let milestone = state.db.create_milestone(body)?;
    state.emit(
        "milestone.created",
        Some(milestone.project_id.clone()),
        Some(milestone.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(milestone)))
}

async fn update_milestone(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateMilestoneInput>,
) -> ApiResult<impl IntoResponse> {
    let milestone = state.db.update_milestone(&id, body)?;
    state.emit(
        "milestone.updated",
        Some(milestone.project_id.clone()),
        Some(milestone.id.clone()),
        "web",
    );
    Ok(Json(milestone))
}

async fn delete_milestone(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let deleted = state.db.delete_milestone(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Milestone not found: {}", id)));
    }
    state.emit("milestone.deleted", None, Some(id.clone()), "web");
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn list_agents(
    State(state): State<AppState>,
    Query(query): Query<ProjectIdQuery>,
) -> ApiResult<impl IntoResponse> {
    let agents = state.db.list_agents(query.project_id.as_deref())?;
    Ok(Json(agents))
}

async fn agent_heartbeat(
    State(state): State<AppState>,
    Json(body): Json<AgentHeartbeatInput>,
) -> ApiResult<impl IntoResponse> {
    let agent = state.db.upsert_agent_heartbeat(body)?;
    state.emit(
        "agent.heartbeat",
        agent.project_id.clone(),
        Some(agent.agent_id.clone()),
        "web",
    );
    Ok(Json(agent))
}

#[derive(Deserialize)]
struct ListLogsQuery {
    project_id: Option<String>,
    kind: Option<String>,
    limit: Option<usize>,
}

async fn list_logs(
    State(state): State<AppState>,
    Query(query): Query<ListLogsQuery>,
) -> ApiResult<impl IntoResponse> {
    let limit = query.limit.unwrap_or(50);
    let logs = state
        .db
        .list_logs(query.project_id.as_deref(), query.kind.as_deref(), limit)?;
    Ok(Json(logs))
}

async fn add_log(
    State(state): State<AppState>,
    Json(body): Json<CreateLogInput>,
) -> ApiResult<impl IntoResponse> {
    let log = state.db.add_log(body)?;
    state.emit(
        "log.created",
        Some(log.project_id.clone()),
        Some(log.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(log)))
}

#[derive(Deserialize)]
struct ListModuleItemsQuery {
    module_id: Option<String>,
    status: Option<String>,
}

async fn list_project_module_items(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ListModuleItemsQuery>,
) -> ApiResult<impl IntoResponse> {
    let project_id = state
        .db
        .get_project_by_id_or_slug(&id)?
        .map(|p| p.id)
        .unwrap_or(id);
    let items = state.db.list_module_items(
        &project_id,
        query.module_id.as_deref(),
        query.status.as_deref(),
    )?;
    Ok(Json(items))
}

async fn upsert_module_item(
    State(state): State<AppState>,
    Json(mut body): Json<UpsertModuleItemInput>,
) -> ApiResult<impl IntoResponse> {
    let effective_status = match body.status.take().filter(|s| !s.trim().is_empty()) {
        Some(s) => Some(s),
        None => state
            .db
            .get_module(&body.module_id)?
            .and_then(|m| m.statuses.into_iter().next()),
    };
    let (norm_status, norm_data) =
        state
            .registry
            .normalize_item(&body.module_id, effective_status, body.data);
    body.status = Some(norm_status);
    body.data = norm_data;

    let item = state.db.upsert_module_item(body)?;
    state.emit(
        "module_item.upserted",
        Some(item.project_id.clone()),
        Some(item.id.clone()),
        "web",
    );
    Ok((StatusCode::CREATED, Json(item)))
}

async fn delete_module_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let existing = state.db.get_module_item(&id)?;
    let deleted = state.db.delete_module_item(&id)?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Module item not found: {}", id)));
    }
    state.emit(
        "module_item.deleted",
        existing.map(|i| i.project_id),
        Some(id.clone()),
        "web",
    );
    Ok(Json(json!({ "deleted": true, "id": id })))
}

async fn sse_events(
    State(state): State<AppState>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.events_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| {
        let item = match msg {
            Ok(payload) => Event::default().json_data(&payload).ok().map(Ok),
            Err(_) => None,
        };
        std::future::ready(item)
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

async fn internal_notify(
    State(state): State<AppState>,
    Json(payload): Json<EventPayload>,
) -> StatusCode {
    let _ = state.events_tx.send(payload);
    StatusCode::NO_CONTENT
}
