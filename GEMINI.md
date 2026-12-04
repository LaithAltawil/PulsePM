# PMSystemProj (`pms`) — Project Conventions

## Overview
`pms` is a lightweight, local-first Rust project management dashboard (PWA) and multi-agent MCP hub (Claude Code, Codex, Antigravity) supporting software engineering and Master's thesis/research projects.

## Tech Stack
- **Backend**: Rust (`axum`, `tokio`, `rusqlite` with `bundled` SQLite in `WAL` mode, spec-compliant JSON-RPC 2.0 MCP over `stdio` + Streamable HTTP `/mcp`, `rust-embed` for static assets).
- **Frontend**: Zero-build modular Vanilla ES Modules + Web-standard CSS in `web/` (embedded in release binary, served live from disk when `PMS_DEV_WEB=1` or when `web/` exists in CWD).
- **Storage**: Single SQLite file (`~/.pms/pms.db` or `PMS_DB_PATH`) with `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`.

## Commands
- `cargo check` — Fast typecheck
- `cargo test` — Run unit + integration tests
- `cargo run -- serve --port 4310` — Start dashboard + REST API + SSE + `/mcp`
- `cargo run -- mcp` — Start stdio MCP server
- `cargo build --release` — Build single optimized binary

## Architectural Rules
1. **Never hard-delete projects silently**: Use `lifecycle` states (`active`, `sidelined`, `completed`, `archived`). Archived projects stay fully preserved, searchable, and restorable.
2. **Modular boundary**:
   - Core entities live in `projects`, `tasks`, `milestones`, `agent_presence`, `logs`.
   - Pluggable project modules (`git_links`, `literature`, `experiments`, `chapters`, `advisor_notes`, custom) store typed records in `module_items` and register metadata in `config/modules/modules.json`.
   - Each UI module lives in its own file under `web/modules/<module_id>.js` and exposes a standard `render(container, ctx)` interface.
3. **Live updates**: Any state mutation (REST or MCP) must emit an event (`EventPayload`) to the SSE broadcaster (or `POST /api/internal/notify` from stdio `pms mcp`).
4. **Error handling**: Use `anyhow::Result` internally; convert to clean JSON `{ "error": "..." }` with proper HTTP status codes in `src/server/` and `McpError` in `src/mcp/`.
5. **Keep MCP compact**: Expose only the 15 locked tools in `src/mcp/`.
