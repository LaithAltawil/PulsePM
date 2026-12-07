# ARCHITECTURE.md — Repo Map

Quick navigation map for orchestrators and worker agents (keep updated when adding modules).

## Entry Points & Runtime
- `src/main.rs` — CLI (`serve`, `mcp`, `export`, `backup`, `restore`, `gen-secrets`), config loading (`PMS_DB_PATH`, `PMS_PORT`, `PMS_HOST`, `PMS_BACKUP_DIR`, `PMS_ENV_FILE`).
- `src/lib.rs` — Module re-exports for integration tests.

## Core Data & Domain Contracts
- `src/models/mod.rs` — Locked Rust structs (`Project`, `Task`, `Sprint`, `Milestone`, `AgentPresence`, `LogEntry`, `ModuleItem`, `ModuleDefinition`, `Space`, `UserPreferences`, `PluginManifest`, `SetupPack`, `ProjectTemplate`, `EventPayload`, and create/update DTOs).
- `src/db/schema.sql` — SQLite WAL schema + indexes (`spaces`, `custom_modules`, `user_settings`, `templates`, `projects`, `sprints`, `tasks`, `milestones`, `agent_presence`, `logs`, `module_items`, `inbox_items`, `weekly_reviews`).
- `src/db/mod.rs` — Connection pool/manager (`Database`), migration runner (including v0.1 domain CHECK constraint relaxation), default `spaces`, `custom_modules`, and `templates` seeding, and `VACUUM INTO` hot backups.
- `src/db/repo.rs` — CRUD for `spaces`, `custom_modules`, `user_settings`, projects, tasks (with recurring task spawning), sprints, milestones, inbox, weekly reviews, atomic `claim_task`, `get_project_context`, setup pack export/import, and search.

## Pluggable Modules & Export
- `config/modules/modules.json` — Declarative definitions of built-in modules (fields, statuses, renderers, categories).
- `config/templates/templates.json` — Starter project templates (`dev`, `thesis`, `research`, `hybrid`, `life_area`, `personal_sprint`).
- `src/modules/mod.rs` — `ModuleRegistry` loading manifests, normalizing `module_items.data_json`, and exporting projects to Markdown / JSON / BibTeX.

## Servers & Real-Time Events
- `src/server/mod.rs` — Axum router, `AppState` (with `plugins_dir` support), security headers/CSP/CSRF/proxy guards, SSE event channel (`broadcast::Sender<EventPayload>`), and static asset serving (`rust-embed` + dev disk fallback).
- `src/server/auth.rs` — HMAC-SHA256 `HttpOnly` session cookies, per-IP brute-force rate limiter, CSRF origin validation, and `secrets.env` loader.
- `src/server/api.rs` — REST endpoints (`/api/projects`, `/api/tasks`, `/api/sprints`, `/api/milestones`, `/api/agents`, `/api/logs`, `/api/spaces`, `/api/modules`, `/api/settings`, `/api/setup/export`, `/api/setup/import`, `/api/plugins`, `/api/templates`, `/api/today`, `/api/inbox`, `/api/reviews`, `/api/backups`, `/api/events`, `/api/internal/notify`).
- `src/server/plugins.rs` — Drop-in local plugin discovery (`~/.pms/plugins/<id>/manifest.json`) and safe `/plugins/{id}/{*path}` asset serving with path-traversal protection.
- `src/mcp/mod.rs` — JSON-RPC 2.0 MCP server implementing the 15 locked MCP tools (`stdio` + Streamable HTTP `/mcp`) and notifying the local HTTP server on write.

## Frontend (Zero-Build ES-Module PWA)
- `web/index.html`, `web/manifest.json`, `web/sw.js` — PWA shell.
- `web/styles/main.css` — Token-based Calm Minimalist design system (`minimal-dark`, `paper-light`, `sand-light`, `nord`, `high-contrast`), comfortable/compact density tokens, layout, Kanban & academic table styles.
- `web/core/api.js` — Typed fetch wrapper for all REST routes.
- `web/core/store.js` — Reactive client store + `EventSource('/api/events')` live sync.
- `web/core/palette.js`, `web/core/drawer.js`, `web/core/shortcuts.js` — `Ctrl+K` command palette, slide-over task drawer, and keyboard shortcuts.
- `web/app.js` — Router, sidebar, theme/density switcher, top live-agent strip, view switcher.
- `web/views/today.js`, `web/views/home.js`, `web/views/review.js`, `web/views/project.js`, `web/views/customize.js` — Today cockpit, composable Mission Control, Weekly Review, Project workspace, and Customize Studio (Spaces, No-Code Module Builder, Widget layout, Setup Packs, Plugins).
- `web/modules/*.js` — Independent UI modules (`kanban.js`, `sprints.js`, `timeline.js`, `git_links.js`, `literature.js`, `experiments.js`, `chapters.js`, `advisor_notes.js`, `habits.js`, `goals.js`, `notes.js`, `logs.js`) plus `custom_renderer.js` (4 lenses: `table`, `cards`, `board`, `checklist`).

## Docs & Tests
- `docs/plugins.md` — Drop-in local plugin authoring guide and copy-paste example.
- `docs/mcp-setup.md` — MCP connection configs for Claude Code, Codex, and Antigravity.
- `docs/home-pc-hosting.md` — 24/7 Home-PC hosting, `secrets.env`, reverse proxy, and backup/restore guide.
- `tests/integration_tests.rs` — End-to-end DB, migrations, atomic claim, recurring tasks, Spaces, custom modules, Setup Packs, drop-in plugins, REST API, export, and MCP tests.
