# Changelog

All notable changes to PulsePM (`pms`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-07 — "Make It Yours"

### Added
- **Calm Minimalist UI & 5 Curated Themes**: Refined, low-noise workspace styling with `minimal-dark`, `paper-light`, `sand-light`, `nord`, and `high-contrast` themes, custom accent color picker, and `comfortable` / `compact` density modes.
- **Customize Studio (`web/views/customize.js`)**:
  - **Custom Spaces (`spaces` table & `/api/spaces`)**: Create, reorder, recolor, and delete workspace spaces beyond the default `dev`, `academic`, and `life` pillars; deleting a space safely reassigns existing projects without data loss.
  - **No-Code Module Builder (`custom_modules` table & `/api/modules`)**: Define custom modules with custom fields (`text`, `number`, `url`, `date`, `select`, `textarea`), custom status workflows, and 4 built-in visual lenses (`table`, `cards`, `board`, `checklist`) rendered by `web/modules/custom_renderer.js`. Built-in modules are protected from deletion (`400 Bad Request`).
  - **Composable Widgets & Preferences (`user_settings` & `/api/settings`)**: Toggle and reorder Today & Home dashboard widgets, theme, density, and default landing view.
  - **Shareable Setup Packs (`/api/setup/export`, `/api/setup/import`)**: Export and import spaces, custom modules, templates, and user preferences as portable JSON packs.
- **Drop-In Local Plugins (`src/server/plugins.rs`)**: Discover local ES-module plugins from `~/.pms/plugins/<id>/` via `GET /api/plugins` and serve assets safely via `GET /plugins/{id}/{*path}` with strict path-traversal guards.
- **Recurring Tasks**: Tasks support `recurrence` (`daily`, `weekdays`, `weekly`, `monthly`); completing a recurring task automatically spawns the next scheduled `"todo"` occurrence with an updated `due_date` and reset checklist items.
- **Documentation & CI**: Added GitHub Actions CI workflow (`.github/workflows/ci.yml`), issue/PR templates, `CONTRIBUTING.md`, `CHANGELOG.md`, and `docs/plugins.md`.

### Changed
- **Legacy v0.1 Domain Migration**: `Database::open` automatically migrates legacy `projects` and `inbox_items` tables to remove hardcoded `CHECK (domain IN ('dev', 'academic', 'life'))` constraints so custom spaces work seamlessly on upgraded databases.
- **Workspace & MCP Parity**: Custom module IDs are supported directly by `upsert_module_item` / `list_module_items` and custom spaces work across REST, UI, and MCP tools.

## [0.1.0] - 2026-12-06

### Added
- **Single-Binary Core**: Rust (`axum`, `tokio`, `rusqlite` bundled WAL, `rust-embed`) backend + zero-build Vanilla ES-Module PWA frontend.
- **Personal Life Organizer**: Today Focus & Top-3 MITs, Quick-Capture Inbox with 1-click promotion, 14-day Habit Streak Grid, Goals & OKRs, Markdown Notes, and 7-day Weekly Review digest.
- **Hybrid Agile Scrum + Lean Kanban**: Sprints, backlog grooming, Fibonacci story points, WIP limits, slide-over Task Detail Drawer, acceptance-criteria checklists, inline SVG Burndown/Velocity charts, and cycle/lead time metrics.
- **Master's Thesis & Research Modules**: Literature Review with `.bib` BibTeX export, Experiment Run Log, Chapter Word-Count Tracker, Advisor Meeting Notes, and Milestone timeline.
- **15-Tool Multi-Agent MCP Hub**: JSON-RPC 2.0 over `stdio` (`pms mcp`) and Streamable HTTP (`/mcp`), atomic `claim_task` locking, live agent presence strip, and SSE updates.
- **Security & Backups**: HMAC-SHA256 `HttpOnly` sessions, per-IP login rate limiting, CSP/CSRF/fail-closed proxy guards, `~/.pms/secrets.env` loader, `VACUUM INTO` hot backups, and `pms restore`.
