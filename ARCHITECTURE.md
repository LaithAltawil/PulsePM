# ARCHITECTURE.md — Repo Map

Quick navigation map for orchestrators and worker agents (keep updated when adding modules).

## Entry Points & Runtime
- `src/main.rs` — CLI (`serve`, `mcp`, `export`, `init-db`), config loading (`PMS_DB_PATH`, `PMS_PORT`, `PMS_URL`).
- `src/lib.rs` — Module re-exports for integration tests.

## Core Data & Domain Contracts
- `src/models/mod.rs` — Locked Rust structs (`Project`, `Task`, `Milestone`, `AgentPresence`, `LogEntry`, `ModuleItem`, `Template`, `EventPayload`, and create/update DTOs).
- `src/db/schema.sql` — SQLite WAL schema + indexes.
- `src/db/mod.rs` — Connection pool/manager (`Database`), migration runner, default template seeding.
- `src/db/repo.rs` — CRUD + atomic `claim_task` + `get_project_context` + full-text search across projects/tasks/logs/module_items.

## Pluggable Modules & Export
- `config/modules/modules.json` — Declarative definitions of built-in modules (fields, statuses, icons, categories).
- `config/templates/templates.json` — Starter project templates (`dev`, `thesis`, `research`, `hybrid`).
- `src/modules/mod.rs` — `ModuleRegistry` loading manifests, validating `module_items.data_json`, and exporting projects to Markdown / JSON / BibTeX.

## Servers & Real-Time Events
- `src/server/mod.rs` — Axum router, `AppState`, SSE event channel (`broadcast::Sender<EventPayload>`), static asset serving (`rust-embed` + dev disk fallback).
- `src/server/api.rs` — REST endpoints (`/api/projects`, `/api/tasks`, `/api/milestones`, `/api/agents`, `/api/logs`, `/api/modules`, `/api/templates`, `/api/export`, `/api/events`, `/api/internal/notify`).
- `src/mcp/mod.rs` — JSON-RPC 2.0 MCP server implementing the 12 MCP tools (`stdio` + Streamable HTTP `/mcp`) and notifying the local HTTP server on write.

## Frontend (Zero-Build ES-Module PWA)
- `web/index.html`, `web/manifest.json`, `web/sw.js` — PWA shell.
- `web/styles/main.css` — Token-based dark/light theme, layout, Kanban & academic table styles.
- `web/core/api.js` — Typed fetch wrapper for all REST routes.
- `web/core/store.js` — Reactive client store + `EventSource('/api/events')` live sync.
- `web/core/palette.js` — `Ctrl+K` command palette & quick project/task creation.
- `web/app.js` — Router, sidebar, top live-agent strip, view switcher.
- `web/views/home.js` — Mission Control (live agents, unified Review/Blockers inbox, lifecycle-filtered project cards).
- `web/views/project.js` — Project workspace shell with toggleable module tabs, settings/template editor, and export buttons.
- `web/modules/*.js` — Independent UI modules: `kanban.js`, `timeline.js`, `git_links.js`, `literature.js`, `experiments.js`, `chapters.js`, `advisor_notes.js`, `logs.js`.

## Docs & Tests
- `docs/mcp-setup.md` — MCP connection configs for Claude Code, Codex, and Antigravity.
- `tests/integration_tests.rs` — End-to-end DB, atomic claim, REST API, export, and MCP tests.
