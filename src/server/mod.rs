pub mod api;
pub mod auth;
pub mod plugins;

use anyhow::Result;
use axum::{
    body::Body,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode, Uri},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::borrow::Cow;
use std::net::SocketAddr;
use std::path::{Path as FsPath, PathBuf};
use std::sync::Arc;
use tokio::sync::broadcast;

use crate::db::Database;
use crate::mcp::McpServer;
use crate::models::EventPayload;
use crate::modules::ModuleRegistry;

#[derive(rust_embed::RustEmbed)]
#[folder = "web/"]
struct WebAssets;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Database>,
    pub registry: Arc<ModuleRegistry>,
    pub events_tx: broadcast::Sender<EventPayload>,
    pub mcp_token: Option<String>,
    pub app_password: Option<String>,
    pub trust_proxy: bool,
    pub login_limiter: Arc<auth::LoginRateLimiter>,
    pub plugins_dir: PathBuf,
}

impl AppState {
    pub fn new(db: Arc<Database>, registry: Arc<ModuleRegistry>) -> Self {
        Self::with_security(db, registry, None, None)
    }

    pub fn with_mcp_token(
        db: Arc<Database>,
        registry: Arc<ModuleRegistry>,
        mcp_token: Option<String>,
    ) -> Self {
        Self::with_security(db, registry, mcp_token, None)
    }

    pub fn with_security(
        db: Arc<Database>,
        registry: Arc<ModuleRegistry>,
        mcp_token: Option<String>,
        app_password: Option<String>,
    ) -> Self {
        Self::with_config(db, registry, mcp_token, app_password, false)
    }

    pub fn with_config(
        db: Arc<Database>,
        registry: Arc<ModuleRegistry>,
        mcp_token: Option<String>,
        app_password: Option<String>,
        trust_proxy: bool,
    ) -> Self {
        let (events_tx, _) = broadcast::channel(256);
        let cleaned_mcp = mcp_token.filter(|t| !t.trim().is_empty());
        let cleaned_pass = app_password.filter(|p| !p.trim().is_empty());
        Self {
            db,
            registry,
            events_tx,
            mcp_token: cleaned_mcp,
            app_password: cleaned_pass,
            trust_proxy,
            login_limiter: Arc::new(auth::LoginRateLimiter::new()),
            plugins_dir: plugins::default_plugins_dir(),
        }
    }

    pub fn with_plugins_dir(mut self, dir: PathBuf) -> Self {
        if !dir.as_os_str().is_empty() {
            self.plugins_dir = dir;
        }
        self
    }

    pub fn emit(
        &self,
        event_type: &str,
        project_id: Option<String>,
        entity_id: Option<String>,
        source: &str,
    ) {
        let _ = self.events_tx.send(EventPayload {
            event_type: event_type.to_string(),
            project_id,
            entity_id,
            source: source.to_string(),
            timestamp: crate::db::now_iso(),
        });
    }
}

pub fn build_router(state: AppState) -> Router {
    let local_routes = Router::new()
        .nest("/api", api::router())
        .route("/plugins/{id}/{file}", get(serve_plugin_asset))
        .fallback(static_handler)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security_guard,
        ));

    Router::new()
        .route(
            "/mcp",
            post(mcp_http_handler)
                .get(mcp_get_handler)
                .delete(mcp_delete_handler),
        )
        .merge(local_routes)
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024))
        .layer(middleware::from_fn(security_headers))
        .with_state(state)
}

pub async fn run_server(
    db: Arc<Database>,
    registry: Arc<ModuleRegistry>,
    host: &str,
    port: u16,
    mcp_token: Option<String>,
    app_password: Option<String>,
    trust_proxy: bool,
    plugins_dir: Option<PathBuf>,
) -> Result<()> {
    let addr = format!("{}:{}", host, port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    let has_mcp_token = mcp_token.as_deref().is_some_and(|t| !t.trim().is_empty());
    let has_app_password = app_password.as_deref().is_some_and(|p| !p.trim().is_empty());

    tracing::info!("Dashboard running at http://{}:{}", host, port);
    if has_app_password {
        tracing::info!("Dashboard password authentication enabled (--app-password / PMS_APP_PASSWORD)");
    } else {
        tracing::info!("Dashboard password authentication disabled (local-only mode)");
    }
    if trust_proxy {
        tracing::info!("Reverse-proxy IP headers trusted (--trust-proxy / PMS_TRUST_PROXY)");
    }

    if has_mcp_token {
        if has_app_password {
            tracing::info!(
                "MCP HTTP endpoint at http://{}:{}/mcp (token-protected)",
                host,
                port
            );
        } else {
            tracing::info!(
                "MCP HTTP endpoint at http://{}:{}/mcp (token-protected; proxied dashboard blocked)",
                host,
                port
            );
        }
    } else {
        tracing::info!("MCP HTTP endpoint at http://{}:{}/mcp", host, port);
    }

    spawn_daily_backup_task(db.clone());
    let mut state = AppState::with_config(
        db.clone(),
        registry,
        mcp_token,
        app_password,
        trust_proxy,
    );
    if let Some(dir) = plugins_dir {
        state = state.with_plugins_dir(dir);
    }
    tracing::info!("Plugins directory: {}", state.plugins_dir.display());
    let app = build_router(state);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;

    let _ = db.checkpoint_wal();
    tracing::info!("SQLite WAL checkpointed; shutdown complete.");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        } else {
            std::future::pending::<()>().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("Shutdown signal received; draining connections...");
}

async fn run_backup_once(db: Arc<Database>, label: &str) {
    match tokio::task::spawn_blocking(move || db.create_backup(14)).await {
        Ok(Ok(info)) => {
            tracing::info!(
                "Created {} SQLite backup {} ({} bytes)",
                label,
                info.filename,
                info.size_bytes
            );
        }
        Ok(Err(err)) => {
            tracing::warn!("{} SQLite backup failed: {}", label, err);
        }
        Err(err) => {
            tracing::warn!("{} SQLite backup task failed: {}", label, err);
        }
    }
}

fn spawn_daily_backup_task(db: Arc<Database>) {
    if db.backup_dir().is_none() {
        return;
    }
    tokio::spawn(async move {
        let today_prefix = format!("pms-{}-", chrono::Utc::now().format("%Y-%m-%d"));
        let has_today_backup = match db.list_backups() {
            Ok(backups) => backups.iter().any(|b| b.filename.starts_with(&today_prefix)),
            Err(err) => {
                tracing::warn!("Failed to list SQLite backups on startup: {}", err);
                false
            }
        };
        if !has_today_backup {
            run_backup_once(Arc::clone(&db), "Startup").await;
        }

        let mut interval = tokio::time::interval(std::time::Duration::from_secs(24 * 3600));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        interval.tick().await;
        loop {
            interval.tick().await;
            run_backup_once(Arc::clone(&db), "Daily").await;
        }
    });
}

#[derive(Debug, Deserialize, Default)]
struct McpQuery {
    token: Option<String>,
}

fn verify_mcp_token(
    state: &AppState,
    peer: Option<SocketAddr>,
    headers: &HeaderMap,
    query: &McpQuery,
) -> bool {
    let Some(expected) = state.mcp_token.as_deref() else {
        let is_non_loopback = peer.map(|p| !p.ip().is_loopback()).unwrap_or(false);
        return !auth::is_proxied(headers) && !is_non_loopback;
    };
    if let Some(q_tok) = query.token.as_deref() {
        if auth::ct_eq(q_tok.as_bytes(), expected.as_bytes()) {
            return true;
        }
    }
    if let Some(auth_hdr) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(bearer) = auth_hdr
            .strip_prefix("Bearer ")
            .or_else(|| auth_hdr.strip_prefix("bearer "))
        {
            if auth::ct_eq(bearer.trim().as_bytes(), expected.as_bytes()) {
                return true;
            }
        }
    }
    false
}

fn is_protected_api_path(path: &str) -> bool {
    if matches!(
        path,
        "/api/health"
            | "/api/auth/status"
            | "/api/auth/login"
            | "/api/auth/logout"
            | "/api/internal/notify"
    ) {
        return false;
    }
    path == "/api"
        || path.starts_with("/api/")
        || path == "/plugins"
        || path.starts_with("/plugins/")
}

async fn security_headers(req: Request, next: Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'",
        ),
    );
    resp
}

async fn security_guard(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    let peer = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0);

    if path == "/api/internal/notify" {
        let is_non_loopback = peer.map(|p| !p.ip().is_loopback()).unwrap_or(false);
        if (auth::is_proxied(req.headers()) || is_non_loopback)
            && !verify_mcp_token(&state, peer, req.headers(), &McpQuery::default())
        {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Forbidden" })),
            )
                .into_response();
        }
        return next.run(req).await;
    }

    if state.app_password.is_some() {
        if is_protected_api_path(path) {
            if !auth::is_authenticated(state.app_password.as_deref(), req.headers()) {
                return (
                    StatusCode::UNAUTHORIZED,
                    Json(json!({ "error": "Authentication required" })),
                )
                    .into_response();
            }
            let is_mutating = matches!(
                *req.method(),
                Method::POST | Method::PUT | Method::PATCH | Method::DELETE
            );
            let via_bearer =
                auth::is_bearer_authenticated(state.app_password.as_deref(), req.headers());
            if is_mutating && !via_bearer && !auth::verify_csrf_origin(req.headers()) {
                return (
                    StatusCode::FORBIDDEN,
                    Json(json!({ "error": "CSRF origin check failed" })),
                )
                    .into_response();
            }
        }
    } else if auth::is_proxied(req.headers()) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": "Remote/proxied access requires --app-password (PMS_APP_PASSWORD)."
            })),
        )
            .into_response();
    }
    next.run(req).await
}

async fn mcp_get_handler(
    State(state): State<AppState>,
    extensions: axum::http::Extensions,
    headers: HeaderMap,
    Query(query): Query<McpQuery>,
) -> Response {
    let peer = extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
    if !verify_mcp_token(&state, peer, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized MCP token" })),
        )
            .into_response();
    }
    (StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "POST, DELETE")]).into_response()
}

async fn mcp_delete_handler(
    State(state): State<AppState>,
    extensions: axum::http::Extensions,
    headers: HeaderMap,
    Query(query): Query<McpQuery>,
) -> Response {
    let peer = extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
    if !verify_mcp_token(&state, peer, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized MCP token" })),
        )
            .into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn mcp_http_handler(
    State(state): State<AppState>,
    extensions: axum::http::Extensions,
    headers: HeaderMap,
    Query(query): Query<McpQuery>,
    Json(payload): Json<Value>,
) -> Response {
    let peer = extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
    if !verify_mcp_token(&state, peer, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized MCP token" })),
        )
            .into_response();
    }
    let mcp = McpServer::new(
        state.db.clone(),
        state.registry.clone(),
        Some(state.events_tx.clone()),
        None,
    );
    match mcp.handle_jsonrpc(payload).await {
        Some(resp) => (StatusCode::OK, Json(resp)).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    }
}

fn use_disk_web() -> bool {
    std::env::var("PMS_DEV_WEB").ok().as_deref() == Some("1") || FsPath::new("web").is_dir()
}

fn is_safe_rel_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.starts_with('\\')
        && !path.contains("..")
        && !path.contains('\\')
        && !path.contains('\0')
}

fn load_static_asset(rel_path: &str) -> Option<Cow<'static, [u8]>> {
    if !is_safe_rel_path(rel_path) {
        return None;
    }
    if use_disk_web() {
        let disk_path = FsPath::new("web").join(rel_path);
        if disk_path.is_file() {
            if let Ok(bytes) = std::fs::read(&disk_path) {
                return Some(Cow::Owned(bytes));
            }
        }
    }
    WebAssets::get(rel_path).map(|file| file.data)
}

fn bytes_response(status: StatusCode, content_type: &str, data: Cow<'static, [u8]>) -> Response {
    let body = match data {
        Cow::Borrowed(slice) => Body::from(slice),
        Cow::Owned(vec) => Body::from(vec),
    };
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn serve_plugin_asset(
    State(state): State<AppState>,
    Path((id, file)): Path<(String, String)>,
) -> Response {
    if !plugins::is_safe_plugin_id(&id) || !plugins::is_safe_plugin_file(&file) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid plugin asset path" })),
        )
            .into_response();
    }

    let Some(asset_path) = plugins::resolve_plugin_asset(&state.plugins_dir, &id, &file) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Plugin asset not found" })),
        )
            .into_response();
    };

    let Ok(bytes) = tokio::fs::read(&asset_path).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Plugin asset not found" })),
        )
            .into_response();
    };

    let content_type = if file.ends_with(".js") {
        "application/javascript; charset=utf-8"
    } else if file.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if file.ends_with(".json") {
        "application/json"
    } else {
        "application/octet-stream"
    };

    bytes_response(StatusCode::OK, content_type, Cow::Owned(bytes))
}

async fn static_handler(uri: Uri) -> Response {
    let raw_path = uri.path();
    if raw_path == "/api"
        || raw_path.starts_with("/api/")
        || raw_path == "/mcp"
        || raw_path.starts_with("/mcp/")
        || raw_path == "/plugins"
        || raw_path.starts_with("/plugins/")
    {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Not found" })),
        )
            .into_response();
    }

    let trimmed = raw_path.strip_prefix('/').unwrap_or(raw_path);
    let target = if trimmed.is_empty() {
        "index.html"
    } else {
        trimmed
    };

    if !is_safe_rel_path(target) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Invalid path" })),
        )
            .into_response();
    }

    if let Some(data) = load_static_asset(target) {
        let content_type = if target == "index.html" {
            "text/html; charset=utf-8".to_string()
        } else {
            mime_guess::from_path(target)
                .first_or_octet_stream()
                .to_string()
        };
        return bytes_response(StatusCode::OK, &content_type, data);
    }

    // SPA client-side route fallback to index.html
    if let Some(index_data) = load_static_asset("index.html") {
        return bytes_response(StatusCode::OK, "text/html; charset=utf-8", index_data);
    }

    StatusCode::NOT_FOUND.into_response()
}
