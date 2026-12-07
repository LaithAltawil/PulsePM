# PulsePM (`pms`) — `v0.2.0`

**A lightweight, local-first Personal Life Organizer, Hybrid Agile/Kanban Workspace, Master's Thesis Hub, Customize Studio, and Multi-Agent MCP Server — compiled into a single ~4.8 MB native binary.**

[![CI](https://github.com/LaithAltawil/PulsePM/actions/workflows/ci.yml/badge.svg)](https://github.com/LaithAltawil/PulsePM/actions/workflows/ci.yml)
[![Rust](https://img.shields.io/badge/Rust-Axum_%2B_Tokio-orange?logo=rust)](https://www.rust-lang.org/)
[![SQLite WAL](https://img.shields.io/badge/SQLite-Bundled_WAL-003B57?logo=sqlite)](https://www.sqlite.org/)
[![Zero-Build PWA](https://img.shields.io/badge/Frontend-Zero--Build_PWA-5A0FC8)](web/manifest.json)
[![MCP 15 Tools](https://img.shields.io/badge/MCP-15_Tools_(stdio_%2B_HTTP)-10a37f)](docs/mcp-setup.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Built for solo engineers, graduate researchers, and home-PC self-hosters who work alongside **Claude Code**, **OpenAI Codex**, and **Google Antigravity**—with zero Node.js, zero Docker, and zero cloud lock-in.

---

## Measured Footprint

Measured on Windows x64 (`pms.exe serve --port 4310`, release build with embedded PWA assets and bundled SQLite WAL):

| Metric | Measured Value |
| --- | --- |
| **Private RAM (idle)** | **3.27 MB** |
| **Working Set RAM** | **13.94 MB** |
| **Single Release Binary** | **~4.8 MB** (includes full PWA frontend + SQLite) |
| **Runtime Dependencies** | **Zero** (no Node.js, no Python, no Docker, no external DB) |

---

## Features

### Customize Studio & Calm Minimalist UI (`v0.2.0`)
- **Calm Minimalist UI (5 Themes + Density)**: Switch cleanly between `minimal-dark`, `paper-light`, `sand-light`, `nord`, and `high-contrast` with a custom accent color picker and `comfortable` / `compact` density modes.
- **No-Code Module Builder (4 Lenses)**: Create custom modules with typed fields (`text`, `number`, `url`, `date`, `select`, `textarea`), custom status workflows, and 4 built-in visual lenses (**Table**, **Cards**, **Board**, **Checklist**).
- **Custom Spaces**: Organize beyond `Dev`, `Academic`, and `Life`—create, reorder, recolor, and safely delete custom Spaces (projects are reassigned cleanly, never lost).
- **Composable Widgets & Setup Packs**: Toggle and reorder Today & Home dashboard widgets, and export/import portable JSON Setup Packs across machines.
- **Drop-In Local Plugins**: Extend PulsePM with zero Rust recompilation by dropping `manifest.json` + `module.js` (and optional `theme.css`) into `~/.pms/plugins/<id>/`.

### Personal Life Organizer
- **Today Focus & Top-3 MITs**: Daily cockpit highlighting Most Important Tasks, overdue/due-today items, active sprints, and habit check-ins.
- **Recurring Tasks**: Schedule `daily`, `weekdays`, `weekly`, or `monthly` tasks—completing one automatically spawns the next occurrence with an updated due date and reset checklist.
- **Quick-Capture Inbox**: Instant capture from desktop, mobile, or MCP agents with 1-click triage and promotion into project tasks.
- **Weekly Review**: Automated 7-day digest summarizing completed tasks, logged experiments, habit consistency, and upcoming deadlines.
- **Habits (14-Day Streak Grid)**: Track daily/weekly routines with streak counters and visual heatmaps.
- **Goals & OKRs + Markdown Notes**: Hierarchical objectives, key results, and rich project/personal Markdown notes.
- **Custom & Default Spaces (`Dev` / `Academic` / `Life` + Custom)**: Separate engineering work, university research, personal life, and custom domains cleanly in one workspace.
- **Mobile-Ready PWA**: Installable on iOS/Android with a responsive mobile bottom navigation bar and live SSE sync.

### Hybrid Agile Scrum + Lean Kanban
- **Sprints & Backlog Grooming**: Plan active/upcoming sprints alongside a prioritized backlog with Fibonacci story points (`1, 2, 3, 5, 8, 13, 21`).
- **Kanban with WIP Limits & Inline Quick-Add**: Enforce work-in-progress limits per column and add tasks inline without modal friction.
- **Slide-Over Task Detail Drawer**: Edit descriptions, **Acceptance Criteria checklists**, tags, assignees, blockers, and inspect **Cycle Time & Lead Time**.
- **Zero-Dependency SVG Charts**: Built-in Sprint **Burndown** and **Velocity** charts rendered in crisp inline SVG.
- **Retrospectives & Keyboard Shortcuts**: Capture sprint retros (`went well`, `improve`, `action items`) and navigate via `Ctrl+K` command palette and board shortcuts.

### Master's Thesis & Research
- **Literature Review + BibTeX Export**: Store papers, DOIs, BibTeX keys, key findings, and research gaps; export `.bib` or Markdown anytime.
- **Experiment Run Log**: Track hypotheses, model/dataset configs, evaluation metrics, and outcomes across ablation runs.
- **Chapter Word-Count Tracker**: Monitor thesis chapter targets, current word counts, draft stages, and revision status.
- **Advisor Meeting Notes & Academic Deadlines**: Structure agendas, advisor feedback, action items, and defense/submission milestones.

### Multi-Agent MCP Hub
- **15 Compact MCP Tools**: Unified surface for projects, tasks, atomic locks, sprints/retros, milestones, agent presence, logs, all 8 pluggable modules, and daily life planning.
- **Dual Transport (`stdio` + Streamable HTTP `/mcp`)**: Works natively with **Claude Code**, **OpenAI Codex**, **Google Antigravity**, and remote HTTPS connectors (e.g. ChatGPT Developer Mode).
- **Atomic `claim_task` Locking**: SQLite-transactional task claims prevent multiple agents from editing the same task simultaneously.
- **Live SSE Mission Control**: `pms mcp` pings `pms serve` on writes so every agent status change (`working`, `in_review`, `blocked`, `idle`) appears live in the dashboard.

### Defense-in-Depth Security & Reliability
- **Signed `HttpOnly` Sessions**: RFC-2104 HMAC-SHA256 cookies (`HttpOnly; SameSite=Lax`, plus `Secure` behind HTTPS) with a 14-day TTL.
- **Per-IP Brute-Force Rate Limiter**: 5-attempt / 15-minute lockout keyed on real TCP `SocketAddr` (with explicit opt-in `--trust-proxy` behind reverse proxies).
- **CSP, CSRF & Same-Origin Guards**: Strict Content-Security-Policy, zero permissive CORS, 2 MB body cap, and `X-PMS-Requested-With` validation.
- **Fail-Closed Exposure Guards**: Refuses non-loopback binds without authentication and blocks proxied dashboard access (`403`) when `--app-password` is unset.
- **Zero-CLI-Leakage `~/.pms/secrets.env`**: Auto-loads `PMS_APP_PASSWORD`, `PMS_MCP_TOKEN`, and `PMS_BACKUP_DIR` from disk with user-only NTFS ACLs.
- **WAL-Safe `VACUUM INTO` Backups & Safe Restore**: Automatic daily + on-demand hot snapshots, cloud-sync `--backup-dir`, 1-click UI downloads, and integrity-checked `pms restore`.

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients & AI Agents"]
        PWA["Browser / Phone PWA<br/>(Zero-Build ES Modules + SSE)"]
        Agents["Claude Code / Codex / Antigravity<br/>(stdio: pms mcp)"]
        Remote["Remote MCP Client<br/>(HTTPS /mcp + Bearer Token)"]
    end

    subgraph Binary["Single Native Binary (~4.8 MB): pms.exe"]
        HTTP["Axum HTTP Server<br/>(Auth, Rate Limit, CSP, REST, SSE)"]
        MCP["MCP JSON-RPC 2.0 Hub<br/>(15 Locked Tools)"]
        Mod["Module Registry & Exporters<br/>(Markdown / JSON / BibTeX)"]
        DB["SQLite WAL Engine<br/>(VACUUM INTO Backups + Atomic Claims)"]
    end

    Storage[("~/.pms/pms.db<br/>~/.pms/secrets.env<br/>Backups / Cloud Sync")]

    PWA <-->|"REST + EventSource SSE"| HTTP
    Remote <-->|"Streamable HTTP /mcp"| HTTP
    HTTP --> MCP
    HTTP --> Mod
    Agents <-->|"JSON-RPC stdio"| MCP
    Agents -.->|"POST /api/internal/notify"| HTTP
    MCP --> DB
    Mod --> DB
    HTTP --> DB
    DB <--> Storage
```

---

## Quick Start

```powershell
# 1. Run tests & build the single release binary
cargo test
cargo build --release

# 2. Generate high-entropy secrets (optional for localhost; required for remote access)
.\target\release\pms.exe gen-secrets

# 3. Start the web dashboard + REST API + SSE + /mcp HTTP endpoint
.\target\release\pms.exe serve --port 4310

# 4. Or run as a stdio MCP server for Claude Code / Codex / Antigravity
.\target\release\pms.exe mcp

# 5. Back up or restore your SQLite WAL database safely
.\target\release\pms.exe backup
.\target\release\pms.exe restore path\to\backup.db
```

### Home-PC 24/7 Auto-Start (Windows)

Install `pms.exe` to `~/.pms/bin/`, generate locked `~/.pms/secrets.env`, and register a Windows Scheduled Task that starts on login:

```powershell
.\scripts\install-home-pc.ps1
```

---

## What's Next (Road to v1.0)

PulsePM is actively evolving toward a **v1.0** release while keeping its core promise—a single lightweight binary, ultra-low RAM, zero runtime bloat, and full local ownership:

- **Universal Views & Linking** — Calendar and Gantt/Timeline lenses across any module, Kanban swimlanes, saved cross-space views, and bidirectional links/backlinks between tasks, goals, notes, and research items.
- **Local Automations & Deep Focus** — Lightweight built-in rules, recurring workflows, a built-in deep-work focus timer, and optional local Git / BibTeX / notification integrations.
- **Unified Search & Markdown Sync** — Instant full-text search across all spaces, recoverable trash/undo, and optional two-way sync with local Markdown folders (e.g., Obsidian / Git).
- **Multi-Platform & Desktop Distribution** — Prebuilt cross-platform binaries (Windows, Linux, macOS, ARM64/Raspberry Pi), a minimal Docker image, and an optional native desktop tray wrapper.
- **Ecosystem & AI-Native MCP 2.0** — First-run setup Blueprints, community drop-in plugins, self-describing MCP schemas for custom modules, encrypted cloud backups, and passkey/2FA authentication.

---

## Documentation

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — Repository map, data contracts, REST routes, and frontend module architecture.
- **[docs/plugins.md](docs/plugins.md)** — Drop-in local plugins guide (`manifest.json` + `module.js` + optional `theme.css`) with a copy-paste working example.
- **[docs/mcp-setup.md](docs/mcp-setup.md)** — Copy-paste MCP configs for Claude Code, OpenAI Codex, Antigravity, remote HTTPS `/mcp`, and all 15 tools.
- **[docs/home-pc-hosting.md](docs/home-pc-hosting.md)** — 24/7 Home-PC hosting, `install-home-pc.ps1`, WireGuard/Tailscale/Caddy/`cloudflared`, `secrets.env`, and backup/restore guide.
- **[CHANGELOG.md](CHANGELOG.md)** — Release history (`v0.1.0`, `v0.2.0`).
- **[CONTRIBUTING.md](CONTRIBUTING.md)** — Local development (`PMS_DEV_WEB=1`), testing, built-in vs. drop-in plugins, and PR guidelines.

## License

Licensed under the [MIT License](LICENSE).
