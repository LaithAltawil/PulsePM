use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;

use pms::db::repo::RepoError;
use pms::db::Database;
use pms::mcp::McpServer;
use pms::models::*;
use pms::modules::{
    export_project_bibtex, export_project_json, export_project_markdown, ModuleRegistry,
};
use pms::server::{build_router, AppState};

fn setup() -> (Arc<Database>, Arc<ModuleRegistry>) {
    let db = Arc::new(Database::open_in_memory().expect("in-memory db"));
    let registry = Arc::new(ModuleRegistry::load_default().expect("default modules"));
    (db, registry)
}

#[test]
fn project_lifecycle_preserves_data_and_restores() {
    let (db, _reg) = setup();
    let p = db
        .create_project(CreateProjectInput {
            name: "Master's Thesis".into(),
            slug: None,
            description: "Distributed Systems Research".into(),
            domain: None,
            template_id: Some("thesis".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: Some("C:/Thesis".into()),
            resume_summary: "Finished Ch. 1 draft".into(),
            custom_fields: None,
        })
        .unwrap();

    assert_eq!(p.lifecycle, "active");
    assert!(p.enabled_modules.contains(&"literature".to_string()));
    assert!(p.enabled_modules.contains(&"chapters".to_string()));

    // Duplicate name produces unique slug rather than failing
    let p2 = db
        .create_project(CreateProjectInput {
            name: "Master's Thesis".into(),
            slug: None,
            description: "Second draft".into(),
            domain: None,
            template_id: Some("dev".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: String::new(),
            custom_fields: None,
        })
        .unwrap();
    assert_ne!(p.slug, p2.slug);

    // Sideline -> Archive -> Restore
    let sidelined = db
        .update_project(
            &p.slug,
            UpdateProjectInput {
                lifecycle: Some("sidelined".into()),
                resume_summary: Some("Paused during midterms".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(sidelined.lifecycle, "sidelined");

    let archived = db
        .update_project(
            &p.id,
            UpdateProjectInput {
                lifecycle: Some("archived".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(archived.lifecycle, "archived");

    // Still searchable when archived
    let archived_list = db.list_projects(Some("archived"), Some("midterms")).unwrap();
    assert_eq!(archived_list.len(), 1);
    assert_eq!(archived_list[0].id, p.id);

    // Restore back to active
    let restored = db
        .update_project(
            &p.id,
            UpdateProjectInput {
                lifecycle: Some("active".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(restored.lifecycle, "active");
}

#[test]
fn atomic_claim_task_prevents_multi_agent_collisions() {
    let (db, _reg) = setup();
    let p = db
        .create_project(CreateProjectInput {
            name: "API Service".into(),
            slug: None,
            description: String::new(),
            domain: None,
            template_id: Some("dev".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: String::new(),
            custom_fields: None,
        })
        .unwrap();

    let task = db
        .create_task(CreateTaskInput {
            project_id: p.slug.clone(),
            title: "Implement auth middleware".into(),
            description: String::new(),
            status: Some("todo".into()),
            priority: Some("high".into()),
            assignee: None,
            tags: Some(vec!["backend".into()]),
            due_date: None,
            custom_fields: None,
            position: None,
            sprint_id: None,
            story_points: None,
            blocked_reason: None,
            checklist: None,
            is_focus: None,
            recurrence: None,
        })
        .unwrap();

    // Claude claims the task -> auto-advances to in_progress
    let claimed = db
        .claim_task(ClaimTaskInput {
            task_id: task.id.clone(),
            agent_id: "claude-code-1".into(),
            force: false,
        })
        .unwrap();
    assert_eq!(claimed.claimed_by_agent.as_deref(), Some("claude-code-1"));
    assert_eq!(claimed.status, "in_progress");

    // Codex trying to claim without force fails with Conflict
    let err = db
        .claim_task(ClaimTaskInput {
            task_id: task.id.clone(),
            agent_id: "codex-1".into(),
            force: false,
        })
        .unwrap_err();
    assert!(matches!(err, RepoError::Conflict(_)));

    // Codex with force=true takes over cleanly
    let forced = db
        .claim_task(ClaimTaskInput {
            task_id: task.id.clone(),
            agent_id: "codex-1".into(),
            force: true,
        })
        .unwrap();
    assert_eq!(forced.claimed_by_agent.as_deref(), Some("codex-1"));

    // Releasing claim clears claimed_by_agent
    let released = db
        .update_task(
            &task.id,
            UpdateTaskInput {
                status: Some("in_review".into()),
                release_claim: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(released.claimed_by_agent.is_none());
    assert_eq!(released.status, "in_review");
}

#[test]
fn thesis_modules_export_and_import_roundtrip() {
    let (db, reg) = setup();
    let p = db
        .create_project(CreateProjectInput {
            name: "ML Thesis".into(),
            slug: None,
            description: "Efficient Transformers".into(),
            domain: None,
            template_id: Some("hybrid".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: "Running ablation #3".into(),
            custom_fields: None,
        })
        .unwrap();

    // Add literature, experiment, chapter, custom module item
    let (lit_status, lit_data) = reg.normalize_item(
        "literature",
        Some("synthesized".into()),
        json!({
            "authors": "Vaswani et al.",
            "year": 2017,
            "venue": "NeurIPS",
            "cite_key": "vaswani2017",
            "key_findings": "Self-attention replaces recurrence"
        }),
    );
    db.upsert_module_item(UpsertModuleItemInput {
        id: None,
        project_id: p.id.clone(),
        module_id: "literature".into(),
        item_type: Some("paper".into()),
        title: "Attention Is All You Need".into(),
        status: Some(lit_status),
        data: lit_data,
        position: None,
    })
    .unwrap();

    db.upsert_module_item(UpsertModuleItemInput {
        id: None,
        project_id: p.id.clone(),
        module_id: "chapters".into(),
        item_type: Some("chapter".into()),
        title: "Chapter 2: Related Work".into(),
        status: Some("draft".into()),
        data: json!({ "section_code": "Ch. 2", "word_count": 2400, "word_target": 4000 }),
        position: None,
    })
    .unwrap();

    let md = export_project_markdown(&db, &reg, &p).unwrap();
    assert!(md.contains("# ML Thesis"));
    assert!(md.contains("Attention Is All You Need"));
    assert!(md.contains("2400"));

    let bib = export_project_bibtex(&db, &p).unwrap();
    assert!(bib.contains("@misc{vaswani2017"));
    assert!(bib.contains("Attention Is All You Need"));

    let json_bundle = export_project_json(&db, &p).unwrap();
    let parsed: Value = serde_json::from_str(&json_bundle).unwrap();
    let imported = db.import_project_json(parsed).unwrap();
    assert_ne!(imported.id, p.id);
    let imported_items = db.list_module_items(&imported.id, None, None).unwrap();
    assert_eq!(imported_items.len(), 2);
}

#[tokio::test]
async fn mcp_jsonrpc_and_http_api_end_to_end() {
    let (db, reg) = setup();
    let state = AppState::new(db.clone(), reg.clone());
    let mcp = McpServer::new(db.clone(), reg.clone(), Some(state.events_tx.clone()), None);

    // 1. MCP initialize & tools/list
    let init = mcp
        .handle_jsonrpc(json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}))
        .await
        .unwrap();
    assert_eq!(init["result"]["serverInfo"]["name"], "pms-mcp");

    let tools = mcp
        .handle_jsonrpc(json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}))
        .await
        .unwrap();
    let tool_arr = tools["result"]["tools"].as_array().unwrap();
    assert_eq!(tool_arr.len(), 15);

    // 2. MCP create_project + agent_heartbeat + create_task + claim_task
    let created = mcp
        .handle_jsonrpc(json!({
            "jsonrpc":"2.0","id":3,"method":"tools/call",
            "params":{
                "name":"create_project",
                "arguments":{"name":"PulsePM Test","template_id":"hybrid"}
            }
        }))
        .await
        .unwrap();
    assert_eq!(created["result"]["isError"], false);

    let hb = mcp
        .handle_jsonrpc(json!({
            "jsonrpc":"2.0","id":4,"method":"tools/call",
            "params":{
                "name":"agent_heartbeat",
                "arguments":{
                    "agent_id":"antigravity-1",
                    "agent_name":"Antigravity",
                    "project":"pulsepm-test",
                    "state":"working",
                    "current_action":"Running integration tests"
                }
            }
        }))
        .await
        .unwrap();
    assert_eq!(hb["result"]["isError"], false);

    // 3. Axum HTTP API + Streamable HTTP /mcp
    let app = build_router(state);

    let health_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(health_res.status(), StatusCode::OK);

    let mcp_http_res = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "jsonrpc":"2.0","id":99,"method":"tools/call",
                        "params":{"name":"get_project_context","arguments":{"project":"pulsepm-test"}}
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(mcp_http_res.status(), StatusCode::OK);

    let dash_res = app
        .oneshot(
            Request::builder()
                .uri("/api/dashboard")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dash_res.status(), StatusCode::OK);
}

#[tokio::test]
async fn mcp_token_and_cloudflare_dashboard_guard() {
    let (db, reg) = setup();
    let state = AppState::with_mcp_token(db, reg, Some("secret-tok".into()));
    let app = build_router(state);

    // 1. /mcp without token -> 401
    let unauth = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. /mcp with ?token=secret-tok -> 200
    let ok_query = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp?token=secret-tok")
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_query.status(), StatusCode::OK);

    // 3. Proxied Cloudflare request to /api/dashboard -> 403
    let proxied = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/dashboard")
                .header("cf-connecting-ip", "203.0.113.10")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(proxied.status(), StatusCode::FORBIDDEN);

    // 4. Local request to /api/dashboard (no cf-connecting-ip) -> 200
    let local = app
        .oneshot(
            Request::builder()
                .uri("/api/dashboard")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(local.status(), StatusCode::OK);
}

#[test]
fn migrates_legacy_pre_agile_database_cleanly() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    {
        let conn = rusqlite::Connection::open(tmp.path()).unwrap();
        conn.execute_batch(
            "CREATE TABLE projects (
                id TEXT PRIMARY KEY,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                lifecycle TEXT NOT NULL DEFAULT 'active',
                template_id TEXT NOT NULL DEFAULT 'dev',
                enabled_modules TEXT NOT NULL DEFAULT '[\"kanban\"]',
                columns_json TEXT NOT NULL DEFAULT '[\"todo\",\"done\"]',
                repo_path TEXT,
                resume_summary TEXT NOT NULL DEFAULT '',
                custom_fields TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE tasks (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'todo',
                priority TEXT NOT NULL DEFAULT 'medium',
                assignee TEXT,
                claimed_by_agent TEXT,
                claimed_at TEXT,
                tags TEXT NOT NULL DEFAULT '[]',
                due_date TEXT,
                custom_fields TEXT NOT NULL DEFAULT '{}',
                position REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )
        .unwrap();
    }
    let db = Database::open(tmp.path()).expect("should migrate legacy DB cleanly");
    let proj = db
        .create_project(CreateProjectInput {
            name: "Migrated Project".into(),
            slug: None,
            description: String::new(),
            domain: None,
            template_id: Some("dev".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: String::new(),
            custom_fields: None,
        })
        .unwrap();
    assert_eq!(proj.wip_limits.get("in_progress"), Some(&3));
}

async fn send_json(
    app: &axum::Router,
    method: &str,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    let req_body = match body {
        Some(val) => {
            builder = builder.header("content-type", "application/json");
            Body::from(serde_json::to_vec(&val).unwrap())
        }
        None => Body::empty(),
    };
    let res = app.clone().oneshot(builder.body(req_body).unwrap()).await.unwrap();
    let status = res.status();
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap()
    };
    (status, json)
}

#[tokio::test]
async fn agile_sprints_checklists_and_metrics_end_to_end() {
    let (db, reg) = setup();
    let state = AppState::new(db, reg);
    let app = build_router(state);

    // 1. Create a project with custom wip_limits (in_progress: 2)
    let (status, proj_val) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(json!({
            "name": "Agile Metrics Project",
            "template_id": "dev",
            "wip_limits": { "in_progress": 2 }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let project: Project = serde_json::from_value(proj_val).unwrap();
    assert_eq!(project.wip_limits.get("in_progress"), Some(&2));

    // 2. Create Sprint 1 & Sprint 2 via POST /api/sprints
    let (status, s1_val) = send_json(
        &app,
        "POST",
        "/api/sprints",
        Some(json!({
            "project_id": project.id,
            "name": "Sprint 1",
            "goal": "Ship core metrics"
        })),
    )
    .await;
    assert!(status.is_success());
    let sprint1: Sprint = serde_json::from_value(s1_val).unwrap();

    let (status, s2_val) = send_json(
        &app,
        "POST",
        "/api/sprints",
        Some(json!({
            "project_id": project.id,
            "name": "Sprint 2",
            "goal": "Follow-up polish"
        })),
    )
    .await;
    assert!(status.is_success());
    let sprint2: Sprint = serde_json::from_value(s2_val).unwrap();

    // 3. Create 2 tasks assigned to Sprint 1 with story_points (3 and 5),
    //    a checklist of 2 items, and 1 task with blocked_reason ("Waiting on dataset")
    let (status, t1_val) = send_json(
        &app,
        "POST",
        "/api/tasks",
        Some(json!({
            "project_id": project.id,
            "title": "Implement burndown calculation",
            "status": "todo",
            "priority": "high",
            "sprint_id": sprint1.id,
            "story_points": 3,
            "checklist": [
                { "id": "chk-1", "text": "Compute ideal line", "done": true },
                { "id": "chk-2", "text": "Compute actual remaining", "done": false }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let task1: Task = serde_json::from_value(t1_val).unwrap();
    assert_eq!(task1.story_points, Some(3));
    assert_eq!(task1.checklist.len(), 2);

    let (status, t2_val) = send_json(
        &app,
        "POST",
        "/api/tasks",
        Some(json!({
            "project_id": project.id,
            "title": "Train evaluation baseline",
            "status": "todo",
            "priority": "medium",
            "sprint_id": sprint1.id,
            "story_points": 5,
            "blocked_reason": "Waiting on dataset"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let task2: Task = serde_json::from_value(t2_val).unwrap();
    assert_eq!(task2.story_points, Some(5));
    assert_eq!(task2.blocked_reason.as_deref(), Some("Waiting on dataset"));

    // 4. Start Sprint 1 -> 200 OK, status == "active", committed_points == 8
    let (status, started_val) = send_json(
        &app,
        "POST",
        &format!("/api/sprints/{}/start", sprint1.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let started_sprint: Sprint = serde_json::from_value(started_val).unwrap();
    assert_eq!(started_sprint.status, "active");
    assert_eq!(started_sprint.committed_points, 8);

    // 5. Starting Sprint 2 while Sprint 1 is active returns 409 Conflict
    let (status, _err) = send_json(
        &app,
        "POST",
        &format!("/api/sprints/{}/start", sprint2.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // 6. Move Task 1 to in_progress -> started_at populated; move to done -> completed_at populated
    let (status, t1_prog_val) = send_json(
        &app,
        "PATCH",
        &format!("/api/tasks/{}", task1.id),
        Some(json!({ "status": "in_progress" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let t1_prog: Task = serde_json::from_value(t1_prog_val).unwrap();
    assert_eq!(t1_prog.status, "in_progress");
    assert!(t1_prog.started_at.is_some());

    let (status, t1_done_val) = send_json(
        &app,
        "PATCH",
        &format!("/api/tasks/{}", task1.id),
        Some(json!({ "status": "done" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let t1_done: Task = serde_json::from_value(t1_done_val).unwrap();
    assert_eq!(t1_done.status, "done");
    assert!(t1_done.completed_at.is_some());

    // 7. Query GET /api/projects/{id}/metrics
    let (status, metrics_val) = send_json(
        &app,
        "GET",
        &format!("/api/projects/{}/metrics", project.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let metrics: AgileMetrics = serde_json::from_value(metrics_val).unwrap();
    assert_eq!(metrics.active_sprint_done_points, 3);
    assert_eq!(metrics.active_sprint_total_points, 8);
    assert_eq!(metrics.blocked_tasks, 1);
    assert!(metrics.weekly_completed_tasks >= 1);
    assert!(!metrics.burndown.is_empty());
    assert_eq!(metrics.wip_limits.get("in_progress"), Some(&2));

    // 8. Complete Sprint 1 moving unfinished tasks to sprint2.id with retro notes
    let (status, comp_val) = send_json(
        &app,
        "POST",
        &format!("/api/sprints/{}/complete", sprint1.id),
        Some(json!({
            "move_unfinished_to_sprint_id": sprint2.id,
            "retro_went_well": "Metrics API shipped smoothly",
            "retro_to_improve": "Unblock dataset earlier",
            "retro_actions": "Automate dataset fixture setup"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let completed_sprint: Sprint = serde_json::from_value(comp_val).unwrap();
    assert_eq!(completed_sprint.status, "completed");
    assert_eq!(completed_sprint.completed_points, 3);
    assert_eq!(completed_sprint.retro_went_well, "Metrics API shipped smoothly");
    assert_eq!(completed_sprint.retro_to_improve, "Unblock dataset earlier");
    assert_eq!(completed_sprint.retro_actions, "Automate dataset fixture setup");

    // Verify unfinished Task 2 automatically moved to sprint2.id
    let (status, tasks_val) = send_json(
        &app,
        "GET",
        &format!("/api/tasks?project_id={}", project.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let tasks: Vec<Task> = serde_json::from_value(tasks_val).unwrap();
    let moved_task2 = tasks.iter().find(|t| t.id == task2.id).unwrap();
    assert_eq!(moved_task2.sprint_id.as_deref(), Some(sprint2.id.as_str()));

    // 9. Query GET /api/dashboard -> verify project_health and blocked_tasks
    let (status, dash_val) = send_json(&app, "GET", "/api/dashboard", None).await;
    assert_eq!(status, StatusCode::OK);
    let dashboard: DashboardSummary = serde_json::from_value(dash_val).unwrap();
    let health = dashboard
        .project_health
        .iter()
        .find(|h| h.project_id == project.id)
        .expect("project_health entry for project");
    assert_eq!(health.open_tasks, 1);
    assert_eq!(health.done_tasks, 1);
    assert_eq!(health.blocked_tasks, 1);
    assert!(health.weekly_completed_tasks >= 1);
    assert!(dashboard
        .blocked_tasks
        .iter()
        .any(|t| t.id == task2.id && t.blocked_reason.as_deref() == Some("Waiting on dataset")));
}

#[tokio::test]
async fn app_password_auth_cookie_and_proxy_guard() {
    let (db, reg) = setup();
    let state = AppState::with_security(
        db,
        reg,
        Some("mcp-tok".into()),
        Some("my-pass".into()),
    );
    let app = build_router(state);

    // 1. Protected API endpoint without session cookie -> 401 Unauthorized
    let unauth = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/today")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. Public /api/health and /api/auth/status -> 200 OK
    let health = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(health.status(), StatusCode::OK);

    let (status_code, auth_status) = send_json(&app, "GET", "/api/auth/status", None).await;
    assert_eq!(status_code, StatusCode::OK);
    assert_eq!(auth_status["auth_enabled"], json!(true));
    assert_eq!(auth_status["authenticated"], json!(false));

    // 3. Login with wrong password -> 401 Unauthorized
    let (bad_login_status, _) = send_json(
        &app,
        "POST",
        "/api/auth/login",
        Some(json!({ "password": "wrong-password" })),
    )
    .await;
    assert_eq!(bad_login_status, StatusCode::UNAUTHORIZED);

    // 4. Login with valid password -> 200 OK + Set-Cookie: pms_session=...
    let login_res = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::to_vec(&json!({ "password": "my-pass" })).unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login_res.status(), StatusCode::OK);

    let set_cookie = login_res
        .headers()
        .get(header::SET_COOKIE)
        .expect("Set-Cookie header should be present")
        .to_str()
        .unwrap()
        .to_string();
    assert!(set_cookie.contains("pms_session="));
    let session_cookie = set_cookie.split(';').next().unwrap().to_string();

    // 5. GET /api/today with the session cookie -> 200 OK
    let authed_today = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/today")
                .header(header::COOKIE, &session_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(authed_today.status(), StatusCode::OK);

    // 6. Without app_password, proxied requests with x-forwarded-for are blocked (403 Forbidden)
    let (db2, reg2) = setup();
    let state2 = AppState::with_mcp_token(db2, reg2, Some("mcp-tok".into()));
    let app2 = build_router(state2);

    let proxied = app2
        .oneshot(
            Request::builder()
                .uri("/api/today")
                .header("x-forwarded-for", "1.2.3.4")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(proxied.status(), StatusCode::FORBIDDEN);
}

#[test]
fn wal_hot_backup_creates_and_prunes_snapshots() {
    let tmp = tempfile::TempDir::new().unwrap();
    let db_path = tmp.path().join("pms.db");
    let db = Database::open(&db_path).unwrap();

    let proj = db
        .create_project(CreateProjectInput {
            name: "Backup Test Project".into(),
            slug: None,
            description: "Verify WAL hot backup".into(),
            domain: None,
            template_id: Some("dev".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: String::new(),
            custom_fields: None,
        })
        .unwrap();

    // Sleep >1s between backups so second-granularity filenames do not collide in VACUUM INTO
    db.create_backup(2).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    db.create_backup(2).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    let latest = db.create_backup(2).unwrap();

    let backups = db.list_backups().unwrap();
    assert_eq!(backups.len(), 2);
    assert_eq!(backups[0].filename, latest.filename);
    assert!(latest.size_bytes > 0);

    let backup_path = db.backup_dir().unwrap().join(&latest.filename);
    assert!(backup_path.exists());

    let conn = rusqlite::Connection::open(&backup_path).unwrap();
    let (name, slug): (String, String) = conn
        .query_row(
            "SELECT name, slug FROM projects WHERE id = ?1",
            rusqlite::params![proj.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(name, "Backup Test Project");
    assert_eq!(slug, proj.slug);
}

#[tokio::test]
async fn life_organizer_today_inbox_habits_and_weekly_review() {
    let (db, reg) = setup();
    let state = AppState::new(db, reg);
    let app = build_router(state);

    // 1. Create a life_area project -> domain == "life"
    let (status, proj_val) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(json!({
            "name": "Health & Vitality",
            "template_id": "life_area"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let project: Project = serde_json::from_value(proj_val).unwrap();
    assert_eq!(project.domain, "life");

    // 2. Create an active habit via POST /api/module-items
    let (status, habit_val) = send_json(
        &app,
        "POST",
        "/api/module-items",
        Some(json!({
            "project_id": project.id,
            "module_id": "habits",
            "item_type": "habit",
            "title": "Morning Run",
            "status": "active",
            "data": {
                "frequency": "daily",
                "target_per_week": 7,
                "checkins": ["2026-12-04"]
            }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let habit_item: ModuleItem = serde_json::from_value(habit_val).unwrap();
    assert_eq!(habit_item.status, "active");

    // 3. Capture an inbox item and promote it to a focus task
    let (status, inbox_val) = send_json(
        &app,
        "POST",
        "/api/inbox",
        Some(json!({
            "title": "Schedule annual checkup",
            "notes": "Call clinic at 9am",
            "domain": "life"
        })),
    )
    .await;
    assert!(status.is_success());
    let inbox_item: InboxItem = serde_json::from_value(inbox_val).unwrap();

    let (status, _promoted_val) = send_json(
        &app,
        "POST",
        &format!("/api/inbox/{}/promote", inbox_item.id),
        Some(json!({
            "project_id": project.id,
            "priority": "high",
            "is_focus": true
        })),
    )
    .await;
    assert!(status.is_success());

    // 4. Query GET /api/today -> 1 focus task, 1 habit, 0 open inbox items
    let (status, today_val) = send_json(&app, "GET", "/api/today", None).await;
    assert_eq!(status, StatusCode::OK);
    let today: TodaySummary = serde_json::from_value(today_val).unwrap();
    assert_eq!(today.focus_tasks.len(), 1);
    assert_eq!(today.focus_tasks[0].title, "Schedule annual checkup");
    assert!(today.focus_tasks[0].is_focus);
    assert_eq!(today.habits.len(), 1);
    assert_eq!(today.habits[0].item.title, "Morning Run");
    assert_eq!(today.inbox.len(), 0);

    // 5. Query GET /api/reviews/current -> 200 OK, save review, verify persistence in history
    let (status, current_val) = send_json(&app, "GET", "/api/reviews/current", None).await;
    assert_eq!(status, StatusCode::OK);
    let current: CurrentWeeklyReviewResponse = serde_json::from_value(current_val).unwrap();

    let (status, saved_val) = send_json(
        &app,
        "POST",
        "/api/reviews",
        Some(json!({
            "week_start": current.week_start,
            "wins": "Established morning run habit",
            "drainers": "Too many context switches",
            "next_week_focus": "Protect deep work mornings",
            "energy_score": 4
        })),
    )
    .await;
    assert!(status.is_success());
    let saved_review: WeeklyReview = serde_json::from_value(saved_val).unwrap();
    assert_eq!(saved_review.energy_score, 4);

    let (status, after_val) = send_json(&app, "GET", "/api/reviews/current", None).await;
    assert_eq!(status, StatusCode::OK);
    let after: CurrentWeeklyReviewResponse = serde_json::from_value(after_val).unwrap();
    assert!(after.review.is_some());
    assert!(after
        .history
        .iter()
        .any(|r| r.id == saved_review.id && r.week_start == current.week_start));
}

#[tokio::test]
async fn security_hardening_rate_limit_csrf_headers_and_fail_closed() {
    // 1. Fail-closed proxy guard when neither app_password nor mcp_token is set + security headers
    let (db, reg) = setup();
    let app = build_router(AppState::new(db, reg));

    let health_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(health_res.status(), StatusCode::OK);
    assert_eq!(
        health_res
            .headers()
            .get("x-content-type-options")
            .and_then(|v| v.to_str().ok()),
        Some("nosniff")
    );
    assert_eq!(
        health_res
            .headers()
            .get("x-frame-options")
            .and_then(|v| v.to_str().ok()),
        Some("DENY")
    );
    assert!(health_res.headers().contains_key("content-security-policy"));

    let proxied_api = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/today")
                .header("x-forwarded-for", "203.0.113.5")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(proxied_api.status(), StatusCode::FORBIDDEN);

    let proxied_mcp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "203.0.113.5")
                .body(Body::from(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(proxied_mcp.status(), StatusCode::UNAUTHORIZED);

    // 2. Login brute-force rate limit + CSRF guard with app_password & mcp_token
    let (db2, reg2) = setup();
    let state2 = AppState::with_config(
        db2,
        reg2,
        Some("tok".into()),
        Some("strongpass".into()),
        true,
    );
    let app2 = build_router(state2);

    for _ in 0..5 {
        let failed = app2
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header("x-forwarded-for", "198.51.100.7")
                    .body(Body::from(
                        serde_json::to_vec(&json!({ "password": "wrong" })).unwrap(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(failed.status(), StatusCode::UNAUTHORIZED);
    }

    let rate_limited = app2
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "198.51.100.7")
                .body(Body::from(
                    serde_json::to_vec(&json!({ "password": "wrong" })).unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(rate_limited.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(rate_limited.headers().contains_key(header::RETRY_AFTER));

    // Clean login from a fresh IP
    let login_res = app2
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "198.51.100.8")
                .body(Body::from(
                    serde_json::to_vec(&json!({ "password": "strongpass" })).unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login_res.status(), StatusCode::OK);
    let set_cookie = login_res
        .headers()
        .get(header::SET_COOKIE)
        .expect("Set-Cookie header should be present")
        .to_str()
        .unwrap()
        .to_string();
    let session_cookie = set_cookie.split(';').next().unwrap().to_string();

    // Cross-origin cookie-authenticated POST without x-pms-requested-with -> 403 Forbidden
    let csrf_blocked = app2
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/inbox")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &session_cookie)
                .header(header::ORIGIN, "https://evil.example")
                .header(header::HOST, "127.0.0.1:4310")
                .header("x-forwarded-for", "198.51.100.8")
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "title": "Blocked CSRF capture",
                        "domain": "life"
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(csrf_blocked.status(), StatusCode::FORBIDDEN);

    // Same-origin / requested-with header present -> 201 Created
    let csrf_allowed = app2
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/inbox")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &session_cookie)
                .header(header::HOST, "127.0.0.1:4310")
                .header("x-pms-requested-with", "1")
                .header("x-forwarded-for", "198.51.100.8")
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "title": "Legit inbox capture",
                        "domain": "life"
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(csrf_allowed.status(), StatusCode::CREATED);
}

async fn call_mcp_tool(mcp: &McpServer, id: i64, name: &str, arguments: Value) -> Value {
    let resp = mcp
        .handle_jsonrpc(json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "tools/call",
            "params": {
                "name": name,
                "arguments": arguments
            }
        }))
        .await
        .expect("MCP JSON-RPC response");
    assert_eq!(
        resp["result"]["isError"],
        json!(false),
        "MCP tool {} returned error: {}",
        name,
        resp
    );
    let text = resp["result"]["content"][0]["text"]
        .as_str()
        .expect("MCP tool response text");
    serde_json::from_str(text).expect("MCP tool text should be valid JSON")
}

#[tokio::test]
async fn mcp_full_coverage_milestones_sprints_and_life() {
    let (db, reg) = setup();
    let mcp = McpServer::new(db, reg, None, None);

    // 1. Create a life_area project with domain: "life" and wip_limits
    let proj_val = call_mcp_tool(
        &mcp,
        1,
        "create_project",
        json!({
            "name": "Life Coverage Project",
            "template_id": "life_area",
            "domain": "life",
            "wip_limits": { "in_progress": 2 }
        }),
    )
    .await;
    let project: Project = serde_json::from_value(proj_val).unwrap();
    assert_eq!(project.domain, "life");
    assert_eq!(project.wip_limits.get("in_progress"), Some(&2));

    // 2. manage_milestones: create -> list -> update -> delete
    let ms_created_val = call_mcp_tool(
        &mcp,
        2,
        "manage_milestones",
        json!({
            "action": "create",
            "project": project.id,
            "title": "Complete 10k Training",
            "description": "Build endurance base",
            "kind": "custom",
            "due_date": "2026-12-31",
            "status": "upcoming"
        }),
    )
    .await;
    let ms_created: Milestone = serde_json::from_value(ms_created_val).unwrap();
    assert_eq!(ms_created.title, "Complete 10k Training");

    let ms_list_val = call_mcp_tool(
        &mcp,
        3,
        "manage_milestones",
        json!({
            "action": "list",
            "project": project.id
        }),
    )
    .await;
    let ms_list: Vec<Milestone> = serde_json::from_value(ms_list_val).unwrap();
    assert!(ms_list.iter().any(|m| m.id == ms_created.id));

    let ms_updated_val = call_mcp_tool(
        &mcp,
        4,
        "manage_milestones",
        json!({
            "action": "update",
            "milestone_id": ms_created.id,
            "title": "Complete Half Marathon",
            "status": "in_progress"
        }),
    )
    .await;
    let ms_updated: Milestone = serde_json::from_value(ms_updated_val).unwrap();
    assert_eq!(ms_updated.title, "Complete Half Marathon");
    assert_eq!(ms_updated.status, "in_progress");

    call_mcp_tool(
        &mcp,
        5,
        "manage_milestones",
        json!({
            "action": "delete",
            "milestone_id": ms_created.id
        }),
    )
    .await;

    let ms_after_del_val = call_mcp_tool(
        &mcp,
        6,
        "manage_milestones",
        json!({
            "action": "list",
            "project": project.id
        }),
    )
    .await;
    let ms_after_del: Vec<Milestone> = serde_json::from_value(ms_after_del_val).unwrap();
    assert!(ms_after_del.is_empty());

    // 3. manage_sprints: create -> create_task -> start -> metrics -> complete with retro notes
    let sprint_val = call_mcp_tool(
        &mcp,
        7,
        "manage_sprints",
        json!({
            "action": "create",
            "project": project.id,
            "name": "Life Sprint 1",
            "goal": "Dial in morning routine"
        }),
    )
    .await;
    let sprint: Sprint = serde_json::from_value(sprint_val).unwrap();

    let task_val = call_mcp_tool(
        &mcp,
        8,
        "create_task",
        json!({
            "project": project.id,
            "title": "Prep running gear",
            "sprint_id": sprint.id,
            "story_points": 3,
            "status": "todo"
        }),
    )
    .await;
    let sprint_task: Task = serde_json::from_value(task_val).unwrap();
    assert_eq!(sprint_task.sprint_id.as_deref(), Some(sprint.id.as_str()));

    let started_val = call_mcp_tool(
        &mcp,
        9,
        "manage_sprints",
        json!({
            "action": "start",
            "sprint_id": sprint.id
        }),
    )
    .await;
    let started_sprint: Sprint = serde_json::from_value(started_val).unwrap();
    assert_eq!(started_sprint.status, "active");
    assert_eq!(started_sprint.committed_points, 3);

    let metrics_val = call_mcp_tool(
        &mcp,
        10,
        "manage_sprints",
        json!({
            "action": "metrics",
            "project": project.id
        }),
    )
    .await;
    let metrics: AgileMetrics = serde_json::from_value(metrics_val).unwrap();
    assert_eq!(
        metrics.active_sprint.as_ref().map(|s| s.id.as_str()),
        Some(sprint.id.as_str())
    );
    assert_eq!(metrics.active_sprint_total_points, 3);
    assert_eq!(metrics.wip_limits.get("in_progress"), Some(&2));

    let completed_val = call_mcp_tool(
        &mcp,
        11,
        "manage_sprints",
        json!({
            "action": "complete",
            "sprint_id": sprint.id,
            "retro_went_well": "Consistent morning wake-up",
            "retro_to_improve": "Stretch after runs",
            "retro_actions": "Keep foam roller visible"
        }),
    )
    .await;
    let completed_sprint: Sprint = serde_json::from_value(completed_val).unwrap();
    assert_eq!(completed_sprint.status, "completed");
    assert_eq!(
        completed_sprint.retro_went_well,
        "Consistent morning wake-up"
    );
    assert_eq!(completed_sprint.retro_to_improve, "Stretch after runs");
    assert_eq!(completed_sprint.retro_actions, "Keep foam roller visible");

    // 4. Habits, inbox, today, and weekly review via upsert_module_item + manage_life
    let habit_val = call_mcp_tool(
        &mcp,
        12,
        "upsert_module_item",
        json!({
            "project": project.id,
            "module_id": "habits",
            "item_type": "habit",
            "title": "Daily Meditation",
            "status": "active",
            "data": {
                "frequency": "daily",
                "target_per_week": 7,
                "checkins": []
            }
        }),
    )
    .await;
    let habit: ModuleItem = serde_json::from_value(habit_val).unwrap();

    let today_iso = chrono::Utc::now().format("%Y-%m-%d").to_string();
    call_mcp_tool(
        &mcp,
        13,
        "manage_life",
        json!({
            "action": "checkin_habit",
            "habit_id": habit.id,
            "date": today_iso
        }),
    )
    .await;

    let inbox_val = call_mcp_tool(
        &mcp,
        14,
        "manage_life",
        json!({
            "action": "capture_inbox",
            "title": "Book dental checkup",
            "notes": "Prefer morning slot",
            "domain": "life"
        }),
    )
    .await;
    let inbox_item: InboxItem = serde_json::from_value(inbox_val).unwrap();

    call_mcp_tool(
        &mcp,
        15,
        "manage_life",
        json!({
            "action": "promote_inbox",
            "inbox_id": inbox_item.id,
            "project": project.id,
            "priority": "high",
            "is_focus": true
        }),
    )
    .await;

    let today_val = call_mcp_tool(
        &mcp,
        16,
        "manage_life",
        json!({
            "action": "today"
        }),
    )
    .await;
    let today: TodaySummary = serde_json::from_value(today_val).unwrap();
    assert_eq!(today.focus_tasks.len(), 1);
    assert_eq!(today.focus_tasks[0].title, "Book dental checkup");
    assert!(today.focus_tasks[0].is_focus);
    assert_eq!(today.habits.len(), 1);
    let checkins = today.habits[0]
        .item
        .data
        .get("checkins")
        .and_then(|v| v.as_array())
        .expect("habit checkins array");
    assert!(
        checkins.iter().any(|d| d.as_str() == Some(today.date.as_str())),
        "expected today's check-in {} in {:?}",
        today.date,
        checkins
    );

    let week_start = pms::db::repo::current_week_start();
    call_mcp_tool(
        &mcp,
        17,
        "manage_life",
        json!({
            "action": "save_review",
            "week_start": week_start,
            "wins": "Completed daily meditation streak",
            "drainers": "Late-night context switching",
            "next_week_focus": "Protect morning deep work",
            "energy_score": 5
        }),
    )
    .await;

    let review_val = call_mcp_tool(
        &mcp,
        18,
        "manage_life",
        json!({
            "action": "get_review"
        }),
    )
    .await;
    let review_resp: CurrentWeeklyReviewResponse = serde_json::from_value(review_val).unwrap();
    let saved = review_resp.review.expect("saved weekly review should exist");
    assert_eq!(saved.wins, "Completed daily meditation streak");
    assert_eq!(saved.energy_score, 5);
}

#[tokio::test]
async fn deployment_trust_proxy_secrets_env_and_backup_download() {
    // 1. effective_client_key ignores spoofed proxy headers unless trust_proxy == true
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        "x-forwarded-for",
        axum::http::HeaderValue::from_static("1.2.3.4"),
    );
    let peer: Option<std::net::SocketAddr> = Some("10.0.0.5:12345".parse().unwrap());
    assert_eq!(
        pms::server::auth::effective_client_key(peer, &headers, false),
        "10.0.0.5"
    );
    assert_eq!(
        pms::server::auth::effective_client_key(peer, &headers, true),
        "1.2.3.4"
    );

    // 2. load_env_file parses comments, blank lines, and quoted/unquoted values
    let env_dir = tempfile::TempDir::new().unwrap();
    let env_path = env_dir.path().join("secrets.env");
    std::fs::write(
        &env_path,
        "# PMS deployment secrets\n\
         \n\
         PMS_APP_PASSWORD=\"quoted-pass-123\"\n\
         # Inline comment section\n\
         PMS_MCP_TOKEN=unquoted-token-456\n\
         \n",
    )
    .unwrap();
    let env_vars = pms::server::auth::load_env_file(&env_path);
    assert_eq!(
        env_vars.get("PMS_APP_PASSWORD").map(String::as_str),
        Some("quoted-pass-123")
    );
    assert_eq!(
        env_vars.get("PMS_MCP_TOKEN").map(String::as_str),
        Some("unquoted-token-456")
    );

    // 3. Database::open_with_backup_dir + authenticated GET /api/backups/{filename}
    let db_dir = tempfile::TempDir::new().unwrap();
    let backup_dir = tempfile::TempDir::new().unwrap();
    let db_path = db_dir.path().join("pms.db");
    let db = Arc::new(
        Database::open_with_backup_dir(&db_path, Some(backup_dir.path().to_path_buf())).unwrap(),
    );
    assert_eq!(db.backup_dir().as_deref(), Some(backup_dir.path()));

    let backup = db.create_backup(5).unwrap();
    assert!(backup_dir.path().join(&backup.filename).exists());
    assert!(!db_dir.path().join("backups").exists());

    let reg = Arc::new(ModuleRegistry::load_default().unwrap());
    let app = build_router(AppState::with_config(
        db,
        reg,
        None,
        Some("strongpass".into()),
        false,
    ));

    // Unauthenticated download -> 401 Unauthorized
    let unauth_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/backups/{}", backup.filename))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth_res.status(), StatusCode::UNAUTHORIZED);

    // Authenticate to obtain session cookie
    let login_res = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::to_vec(&json!({ "password": "strongpass" })).unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login_res.status(), StatusCode::OK);
    let set_cookie = login_res
        .headers()
        .get(header::SET_COOKIE)
        .expect("Set-Cookie header should be present")
        .to_str()
        .unwrap()
        .to_string();
    let session_cookie = set_cookie.split(';').next().unwrap().to_string();

    // Authenticated backup download -> 200 OK with SQLite file header
    let dl_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/backups/{}", backup.filename))
                .header(header::COOKIE, &session_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dl_res.status(), StatusCode::OK);
    let dl_bytes = to_bytes(dl_res.into_body(), usize::MAX).await.unwrap();
    assert!(
        dl_bytes.starts_with(b"SQLite format 3\0"),
        "expected SQLite header in downloaded backup"
    );

    // Authenticated path traversal attempt -> 400 or 404 (never 200)
    let traversal_res = app
        .oneshot(
            Request::builder()
                .uri("/api/backups/..%2Fpms.db")
                .header(header::COOKIE, &session_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        matches!(
            traversal_res.status(),
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND
        ),
        "expected 400 or 404 for path traversal, got {}",
        traversal_res.status()
    );
}

#[tokio::test]
async fn v02_spaces_custom_modules_settings_and_setup_pack() {
    let (db, reg) = setup();
    let state = AppState::new(db.clone(), reg.clone());
    let mcp = McpServer::new(db, reg, Some(state.events_tx.clone()), None);
    let app = build_router(state);

    // 1. Default spaces include dev, academic, and life
    let (status, spaces_val) = send_json(&app, "GET", "/api/spaces", None).await;
    assert_eq!(status, StatusCode::OK);
    let spaces: Vec<Space> = serde_json::from_value(spaces_val).unwrap();
    assert_eq!(spaces.len(), 3);
    for expected in ["dev", "academic", "life"] {
        assert!(
            spaces.iter().any(|s| s.id == expected),
            "expected default space '{}' in {:?}",
            expected,
            spaces
        );
    }

    // 2. Create custom space "fitness"
    let (status, space_val) = send_json(
        &app,
        "POST",
        "/api/spaces",
        Some(json!({
            "id": "fitness",
            "name": "Fitness",
            "icon": "⚡",
            "color": "#f59e0b"
        })),
    )
    .await;
    assert!(status.is_success());
    let fitness: Space = serde_json::from_value(space_val).unwrap();
    assert_eq!(fitness.id, "fitness");
    assert_eq!(fitness.name, "Fitness");

    // 3. Create project in custom space "fitness" -> 201 Created, domain == "fitness"
    let (status, proj_val) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(json!({
            "name": "Marathon Prep",
            "domain": "fitness",
            "template_id": "life_area"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let project: Project = serde_json::from_value(proj_val).unwrap();
    assert_eq!(project.domain, "fitness");

    // 4. Delete space "fitness" -> 200 OK, project safely reassigned (not lost)
    let (status, _) = send_json(&app, "DELETE", "/api/spaces/fitness", None).await;
    assert_eq!(status, StatusCode::OK);

    let (status, proj_after_val) = send_json(
        &app,
        "GET",
        &format!("/api/projects/{}", project.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let proj_after: Project = serde_json::from_value(proj_after_val).unwrap();
    assert_eq!(proj_after.id, project.id);
    assert_eq!(proj_after.name, "Marathon Prep");
    assert_ne!(proj_after.domain, "fitness");
    assert!(!proj_after.domain.is_empty());

    // 5. Create custom module "books" with cards renderer
    let (status, mod_val) = send_json(
        &app,
        "POST",
        "/api/modules",
        Some(json!({
            "id": "books",
            "name": "Books",
            "category": "custom",
            "description": "Personal reading library",
            "renderer": "cards",
            "statuses": ["wishlist", "reading", "finished"],
            "fields": [
                { "key": "author", "label": "Author", "type": "text", "options": [] }
            ]
        })),
    )
    .await;
    assert!(status.is_success());
    let books_mod: ModuleDefinition = serde_json::from_value(mod_val).unwrap();
    assert_eq!(books_mod.id, "books");
    assert_eq!(books_mod.renderer, "cards");
    assert!(!books_mod.is_builtin);

    // 6. Built-in module deletion is rejected (400), MCP upsert into "books" works, custom deletion succeeds (200)
    let (status, _) = send_json(&app, "DELETE", "/api/modules/kanban", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let item_val = call_mcp_tool(
        &mcp,
        101,
        "upsert_module_item",
        json!({
            "project": project.id,
            "module_id": "books",
            "title": "Designing Data-Intensive Applications",
            "status": "reading",
            "data": { "author": "Martin Kleppmann" }
        }),
    )
    .await;
    let book_item: ModuleItem = serde_json::from_value(item_val).unwrap();
    assert_eq!(book_item.module_id, "books");
    assert_eq!(book_item.status, "reading");

    let (status, _) = send_json(&app, "DELETE", "/api/modules/books", None).await;
    assert_eq!(status, StatusCode::OK);

    // 7. Save & retrieve user settings (theme, density, custom home_widgets)
    let custom_home_widgets = json!([
        { "id": "kpis", "enabled": true },
        { "id": "projects", "enabled": true },
        { "id": "agents", "enabled": false },
        { "id": "attention", "enabled": false }
    ]);
    let (status, _) = send_json(
        &app,
        "PUT",
        "/api/settings",
        Some(json!({
            "theme": "sand-light",
            "accent": "#6366f1",
            "density": "compact",
            "default_view": "today",
            "today_widgets": [
                { "id": "kpis", "enabled": true },
                { "id": "focus", "enabled": true },
                { "id": "habits", "enabled": true },
                { "id": "inbox", "enabled": true },
                { "id": "queue", "enabled": true }
            ],
            "home_widgets": custom_home_widgets
        })),
    )
    .await;
    assert!(status.is_success());

    let (status, settings_val) = send_json(&app, "GET", "/api/settings", None).await;
    assert_eq!(status, StatusCode::OK);
    let prefs: UserPreferences = serde_json::from_value(settings_val).unwrap();
    assert_eq!(prefs.theme, "sand-light");
    assert_eq!(prefs.density, "compact");
    assert!(prefs
        .home_widgets
        .iter()
        .any(|w| w.id == "agents" && !w.enabled));

    // 8. Re-create custom space and round-trip Setup Pack export/import into a fresh DB
    let (status, _) = send_json(
        &app,
        "POST",
        "/api/spaces",
        Some(json!({
            "id": "studio",
            "name": "Studio",
            "icon": "🎨",
            "color": "#ec4899"
        })),
    )
    .await;
    assert!(status.is_success());

    let (status, pack_val) = send_json(&app, "GET", "/api/setup/export", None).await;
    assert_eq!(status, StatusCode::OK);
    let pack: SetupPack = serde_json::from_value(pack_val.clone()).unwrap();
    assert_eq!(pack.preferences.theme, "sand-light");
    assert!(pack.spaces.iter().any(|s| s.id == "studio"));

    let (fresh_db, fresh_reg) = setup();
    let fresh_app = build_router(AppState::new(fresh_db, fresh_reg));

    let (status, _) = send_json(&fresh_app, "POST", "/api/setup/import", Some(pack_val)).await;
    assert!(status.is_success());

    let (status, imported_settings_val) = send_json(&fresh_app, "GET", "/api/settings", None).await;
    assert_eq!(status, StatusCode::OK);
    let imported_prefs: UserPreferences = serde_json::from_value(imported_settings_val).unwrap();
    assert_eq!(imported_prefs.theme, "sand-light");
    assert_eq!(imported_prefs.density, "compact");

    let (status, imported_spaces_val) = send_json(&fresh_app, "GET", "/api/spaces", None).await;
    assert_eq!(status, StatusCode::OK);
    let imported_spaces: Vec<Space> = serde_json::from_value(imported_spaces_val).unwrap();
    assert!(imported_spaces.iter().any(|s| s.id == "studio"));
}

#[tokio::test]
async fn v02_recurring_tasks_and_legacy_domain_migration() {
    let (db, reg) = setup();
    let app = build_router(AppState::new(db, reg));

    // 1. Create a project and a weekly recurring task with 2 completed checklist items
    let (status, proj_val) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(json!({
            "name": "Recurring Ops",
            "template_id": "dev"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let project: Project = serde_json::from_value(proj_val).unwrap();

    let (status, task_val) = send_json(
        &app,
        "POST",
        "/api/tasks",
        Some(json!({
            "project_id": project.id,
            "title": "Weekly dependency audit",
            "status": "todo",
            "priority": "medium",
            "due_date": "2026-12-07",
            "recurrence": "weekly",
            "checklist": [
                { "id": "chk-1", "text": "Run cargo audit", "done": true },
                { "id": "chk-2", "text": "Review Dependabot PRs", "done": true }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let task: Task = serde_json::from_value(task_val).unwrap();
    assert_eq!(task.recurrence.as_deref(), Some("weekly"));

    // 2. Completing the recurring task spawns the next weekly occurrence with reset checklist
    let (status, done_val) = send_json(
        &app,
        "PATCH",
        &format!("/api/tasks/{}", task.id),
        Some(json!({ "status": "done" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let done_task: Task = serde_json::from_value(done_val).unwrap();
    assert_eq!(done_task.status, "done");

    let (status, tasks_val) = send_json(
        &app,
        "GET",
        &format!("/api/tasks?project_id={}", project.id),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let tasks: Vec<Task> = serde_json::from_value(tasks_val).unwrap();
    assert_eq!(tasks.len(), 2);

    let completed = tasks.iter().find(|t| t.id == task.id).unwrap();
    assert_eq!(completed.status, "done");

    let spawned = tasks.iter().find(|t| t.id != task.id).unwrap();
    assert_eq!(spawned.status, "todo");
    assert_eq!(spawned.due_date.as_deref(), Some("2026-12-14"));
    assert_eq!(spawned.recurrence.as_deref(), Some("weekly"));
    assert_eq!(spawned.checklist.len(), 2);
    assert!(
        spawned.checklist.iter().all(|item| !item.done),
        "expected spawned checklist items to reset to done=false: {:?}",
        spawned.checklist
    );

    // 3. Migrate a legacy v0.1 database with hardcoded CHECK (domain IN ('dev', 'academic', 'life'))
    let tmp = tempfile::NamedTempFile::new().unwrap();
    {
        let conn = rusqlite::Connection::open(tmp.path()).unwrap();
        conn.execute_batch(
            "CREATE TABLE projects (
                id TEXT PRIMARY KEY,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                lifecycle TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'sidelined', 'completed', 'archived')),
                domain TEXT NOT NULL DEFAULT 'dev' CHECK (domain IN ('dev', 'academic', 'life')),
                template_id TEXT NOT NULL DEFAULT 'dev',
                enabled_modules TEXT NOT NULL DEFAULT '[\"kanban\"]',
                columns_json TEXT NOT NULL DEFAULT '[\"todo\",\"done\"]',
                wip_limits_json TEXT NOT NULL DEFAULT '{\"in_progress\":3}',
                repo_path TEXT,
                resume_summary TEXT NOT NULL DEFAULT '',
                custom_fields TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE inbox_items (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                domain TEXT NOT NULL DEFAULT 'life' CHECK (domain IN ('dev', 'academic', 'life')),
                status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'promoted', 'archived')),
                promoted_task_id TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            INSERT INTO projects (id, slug, name, domain, created_at, updated_at)
            VALUES ('legacy-1', 'legacy-1', 'Legacy Project', 'dev', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');",
        )
        .unwrap();
    }

    let migrated_db = Database::open(tmp.path()).expect("legacy v0.1 DB should migrate cleanly");
    let custom_proj = migrated_db
        .create_project(CreateProjectInput {
            name: "Startup Launch".into(),
            slug: None,
            description: "Custom space after v0.1 migration".into(),
            domain: Some("startup".into()),
            template_id: Some("dev".into()),
            enabled_modules: None,
            columns: None,
            wip_limits: None,
            repo_path: None,
            resume_summary: String::new(),
            custom_fields: None,
        })
        .expect("creating project with custom domain 'startup' should succeed after migration");
    assert_eq!(custom_proj.domain, "startup");
    assert!(migrated_db.get_project("legacy-1").unwrap().is_some());
}

#[tokio::test]
async fn v02_dropin_plugins_discovery_and_traversal_guard() {
    let tmp = tempfile::TempDir::new().unwrap();
    let plugins_dir = tmp.path().to_path_buf();
    let demo_dir = plugins_dir.join("demo-plugin");
    std::fs::create_dir_all(&demo_dir).unwrap();

    std::fs::write(
        demo_dir.join("manifest.json"),
        serde_json::to_string_pretty(&json!({
            "id": "demo-plugin",
            "name": "Demo Plugin",
            "version": "0.1.0",
            "description": "Drop-in plugin test",
            "entry": "module.js",
            "css": "theme.css",
            "module_id": "demo"
        }))
        .unwrap(),
    )
    .unwrap();
    std::fs::write(demo_dir.join("module.js"), "export function render() {}\n").unwrap();
    std::fs::write(demo_dir.join("theme.css"), ".demo-plugin { color: inherit; }\n").unwrap();
    std::fs::write(plugins_dir.join("secret.txt"), "top-secret\n").unwrap();

    let (db, reg) = setup();
    let state = AppState::new(db, reg).with_plugins_dir(plugins_dir);
    let app = build_router(state);

    // 1. Discover drop-in plugins via GET /api/plugins
    let (status, plugins_val) = send_json(&app, "GET", "/api/plugins", None).await;
    assert_eq!(status, StatusCode::OK);
    let plugins: Vec<PluginManifest> = serde_json::from_value(plugins_val).unwrap();
    assert_eq!(plugins.len(), 1);
    assert_eq!(plugins[0].id, "demo-plugin");
    assert_eq!(plugins[0].entry.as_deref(), Some("module.js"));
    assert_eq!(plugins[0].css.as_deref(), Some("theme.css"));
    assert_eq!(plugins[0].module_id.as_deref(), Some("demo"));

    // 2. Serve plugin JS asset with JavaScript Content-Type
    let js_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/plugins/demo-plugin/module.js")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(js_res.status(), StatusCode::OK);
    let content_type = js_res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(
        content_type.contains("application/javascript"),
        "expected application/javascript content-type, got '{}'",
        content_type
    );
    let js_bytes = to_bytes(js_res.into_body(), usize::MAX).await.unwrap();
    assert!(String::from_utf8_lossy(&js_bytes).contains("export function render"));

    // 3. Reject path traversal attempts -> 400 or 404
    let traversal_res = app
        .oneshot(
            Request::builder()
                .uri("/plugins/demo-plugin/..%2Fsecret.txt")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        matches!(
            traversal_res.status(),
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND
        ),
        "expected 400 or 404 for plugin path traversal, got {}",
        traversal_res.status()
    );
}

#[tokio::test]
async fn remote_mcp_stdio_bridge_forwards_auth_and_rejects_bad_token() {
    let (db, reg) = setup();
    let secret = "bridge-secret-tok";
    let state = AppState::with_mcp_token(db.clone(), reg, Some(secret.into()));
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral port");
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await;
    });

    let client = reqwest::Client::new();
    // Base URL without `/mcp` verifies automatic `/mcp` normalization
    let base_url = format!("http://{}", addr);

    // 1. initialize succeeds with valid bearer token
    let init_resp = pms::mcp::forward_remote_jsonrpc(
        &client,
        &base_url,
        Some(secret),
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "protocolVersion": "2025-03-26" }
        }),
    )
    .await
    .expect("initialize response");
    assert_eq!(
        init_resp["result"]["serverInfo"]["version"],
        "0.2.0",
        "unexpected initialize response: {}",
        init_resp
    );

    // 2. notifications/initialized returns None (HTTP 202 Accepted)
    let notif_resp = pms::mcp::forward_remote_jsonrpc(
        &client,
        &base_url,
        Some(secret),
        &json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized"
        }),
    )
    .await;
    assert!(notif_resp.is_none());

    // 3. tools/list returns all 15 locked tools
    let list_resp = pms::mcp::forward_remote_jsonrpc(
        &client,
        &format!("{}/mcp", base_url),
        Some(secret),
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/list",
            "params": {}
        }),
    )
    .await
    .expect("tools/list response");
    let tools = list_resp["result"]["tools"].as_array().expect("tools array");
    assert_eq!(tools.len(), 15);

    // 4. tools/call create_project persists into the remote server's SQLite DB
    let create_resp = pms::mcp::forward_remote_jsonrpc(
        &client,
        &base_url,
        Some(secret),
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "create_project",
                "arguments": {
                    "name": "Remote Bridge Project",
                    "domain": "dev"
                }
            }
        }),
    )
    .await
    .expect("create_project response");
    assert_eq!(create_resp["result"]["isError"], false);
    let projects = db.list_projects(None, None).unwrap();
    assert!(
        projects.iter().any(|p| p.name == "Remote Bridge Project"),
        "expected created project in remote DB"
    );

    // 5. Wrong bearer token returns JSON-RPC -32000 containing HTTP 401
    let bad_resp = pms::mcp::forward_remote_jsonrpc(
        &client,
        &base_url,
        Some("wrong-token"),
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/list",
            "params": {}
        }),
    )
    .await
    .expect("unauthorized error response");
    assert_eq!(bad_resp["error"]["code"], -32000);
    let err_msg = bad_resp["error"]["message"].as_str().unwrap_or("");
    assert!(
        err_msg.contains("401"),
        "expected HTTP 401 in error message, got '{}'",
        err_msg
    );

    server_handle.abort();
}
