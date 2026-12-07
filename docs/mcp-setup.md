# Connecting Claude Code, Codex & Antigravity to `pms` (MCP)

`pms` exposes the same **15-tool** Model Context Protocol (MCP) server over **both**:
1. **`stdio` (`pms mcp`)** — works anytime (even when the dashboard isn't open) and automatically pings a running `pms serve` instance so updates appear live via SSE.
2. **Streamable HTTP (`http://127.0.0.1:4310/mcp`)** — served directly by `pms serve`.

All agents share the same SQLite WAL database (`~/.pms/pms.db` by default, or set `PMS_DB_PATH`).

---

## 1. Build the Single Binary

```powershell
cargo build --release
# Binary output: target\release\pms.exe
```

Start the dashboard whenever you want to watch live status:
```powershell
.\target\release\pms.exe serve --port 4310
# Open http://127.0.0.1:4310 (or install as PWA from your browser bar)
```

---

## 2. Claude Code (`.mcp.json` or `~/.claude.json`)

```json
{
  "mcpServers": {
    "pms": {
      "command": "C:/path/to/pms.exe",
      "args": ["mcp"],
      "env": {
        "PMS_DB_PATH": "C:/Users/<YOU>/.pms/pms.db",
        "PMS_NOTIFY_URL": "http://127.0.0.1:4310"
      }
    }
  }
}
```

---

## 3. OpenAI Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.pms]
command = "C:/path/to/pms.exe"
args = ["mcp"]

[mcp_servers.pms.env]
PMS_DB_PATH = "C:/Users/<YOU>/.pms/pms.db"
PMS_NOTIFY_URL = "http://127.0.0.1:4310"
```

---

## 4. Google Antigravity (`~/.gemini/config/mcp_config.json` or `.agents/mcp_config.json`)

```json
{
  "mcpServers": {
    "pms": {
      "command": "C:/path/to/pms.exe",
      "args": ["mcp"],
      "env": {
        "PMS_DB_PATH": "C:/Users/<YOU>/.pms/pms.db",
        "PMS_NOTIFY_URL": "http://127.0.0.1:4310"
      }
    }
  }
}
```

---

## 5. Connecting From Other Laptops to Your Home PC (`pms mcp --remote`)

When you host PulsePM on your Home PC (for example over private HTTPS with `tailscale serve --bg 4310`, see [docs/home-pc-hosting.md](home-pc-hosting.md)), any other laptop can connect its local stdio MCP clients (Claude Code, Codex, Antigravity, Cursor) to your Home PC's single SQLite database using the built-in stdio-to-HTTPS bridge:

```json
{
  "mcpServers": {
    "pms": {
      "command": "C:/path/to/pms.exe",
      "args": ["mcp", "--remote", "https://home-pc.<tailnet>.ts.net/mcp"],
      "env": {
        "PMS_MCP_TOKEN": "<paste PMS_MCP_TOKEN from your Home PC secrets.env>"
      }
    }
  }
}
```

- **Zero local database required:** When `--remote` (or `PMS_REMOTE_URL`) is set, `pms mcp` never creates or touches a local SQLite file — it forwards JSON-RPC 2.0 requests directly over HTTPS with `Authorization: Bearer <PMS_MCP_TOKEN>` to your Home PC, where mutations also broadcast live SSE updates to every open browser and phone PWA.
- **Optional secrets file on client laptops:** Instead of putting `PMS_MCP_TOKEN` or `--remote` in each IDE config, you can save `PMS_REMOTE_URL=https://home-pc.<tailnet>.ts.net/mcp` and `PMS_MCP_TOKEN=<secret>` in `$env:USERPROFILE\.pms\secrets.env` on the laptop, then run `pms.exe mcp` with no extra arguments.
- **Direct HTTP/HTTPS MCP clients:** Clients that natively support Streamable HTTP MCP can connect directly to `https://home-pc.<tailnet>.ts.net/mcp` with `Authorization: Bearer <PMS_MCP_TOKEN>` (no bridge needed).

---

## 6. Public Remote `/mcp` over HTTPS (`cloudflared` / Caddy + Token Guard)

Install `cloudflared` (e.g., `winget install Cloudflare.cloudflared`, or place `cloudflared.exe` at `C:\Users\<YOU>\.pms\bin\cloudflared.exe`). Generate a token with `pms.exe gen-secrets` (or save it in `~/.pms/secrets.env`) and run `pms serve` with `--mcp-token`:
- `/mcp` requires `?token=<secret>` (or `Authorization: Bearer <secret>`).
- Any proxied request to `/` or `/api/*` is blocked with `403 Forbidden` unless `--app-password` is also configured, keeping your web dashboard strictly private to `http://127.0.0.1:4310`.

Run the launcher script:
```powershell
.\scripts\start-cloudflare-mcp.ps1
```

Then open `https://chatgpt.com/#settings/Connectors` (with **Developer Mode** enabled) → **Add custom MCP server**:
- **Name:** `PulsePM`
- **MCP Server URL:** `https://<subdomain>.trycloudflare.com/mcp?token=<your-token>` (or `Authorization: Bearer <your-token>`)
- **Authentication:** `No authentication` (when embedding `?token=<your-token>` in the URL)

---

## 7. Complete 15-Tool MCP Surface (100% PulsePM Coverage)

### Projects (4)
- `list_projects` — List or filter projects by lifecycle (`active`, `sidelined`, `completed`, `archived`), domain, or search query.
- `create_project` — Create a project (supports templates and enabled pluggable modules).
- `update_project` — Update metadata, active modules, or lifecycle state.
- `get_project_context` — Fetch full project state (tasks, milestones, sprints, module items, active agents, recent logs).

### Tasks & Locking (4)
- `list_tasks` — Filter tasks by project, status, priority, sprint, or `claimed_by`.
- `create_task` — Create a task with priority, story points, sprint assignment, due date, and tags.
- `update_task` — Update task status, assignee, blocked state, sprint, or details.
- `claim_task` — Atomically claim/lock or release a task for an agent to prevent multi-agent collisions.

### Milestones (1)
- `manage_milestones` — List, create, update, or delete project milestones, releases, and academic deadlines.

### Sprints, Metrics & Retros (1)
- `manage_sprints` — List, create, update, delete, start, and complete sprints, inspect burndown/velocity metrics, and record sprint retrospectives.

### Agent Presence & Logs (2)
- `agent_heartbeat` — Report live agent status (`working`, `idle`, `blocked`), current file/branch, and active task.
- `add_log` — Append progress updates, architecture decisions, and handoff notes.

### Pluggable Modules — All 8 Modules (2)
- `list_module_items` — Query typed items for any module in a project.
- `upsert_module_item` — Create or update typed items across all **8 pluggable modules**:
  - Dev: `git_links` (branches, PRs, commits, worktrees, CI checks)
  - Academic / Thesis: `literature` (papers, BibTeX, findings, gaps), `experiments` (hypotheses, configs, metrics), `chapters` (word counts, drafts), `advisor_notes` (meeting agendas, feedback, action items)
  - Life & Personal: `habits` (daily/weekly routines & streaks), `goals` (OKRs & horizons), `notes` (Markdown notes & checklists)

### Life & Daily Planning (1)
- `manage_life` — Manage your **Today** daily focus summary, **Inbox** quick-capture/triage/promotion into tasks, **Habit check-ins**, and **Weekly Reviews**.

---

## 7. Quick Example Prompts & Agent Habit

Add this short instruction to your global or project `GEMINI.md` / `CLAUDE.md` / `AGENTS.md`:

> When starting work on a project, call `pms.get_project_context` (or `pms.create_project` if starting a new project), call `pms.claim_task` before editing, report progress via `pms.agent_heartbeat`, and record decisions/handoffs via `pms.add_log`.

### Example Prompts
- **Engineering / Sprint workflow:** *"Check `pms.get_project_context` for PulsePM, inspect the active sprint via `pms.manage_sprints`, claim the highest-priority `todo` task with `pms.claim_task`, and log our architectural decision with `pms.add_log`."*
- **Thesis / Research workflow:** *"Add these 3 papers to the `literature` module using `pms.upsert_module_item`, log today's ablation run in `experiments`, and add an upcoming defense deadline with `pms.manage_milestones`."*
- **Daily Life & Weekly Review:** *"Use `pms.manage_life` to fetch my Today view, triage open Inbox items into project tasks, check off my daily reading habit, and draft this week's review."*
