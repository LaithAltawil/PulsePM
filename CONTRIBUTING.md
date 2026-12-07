# Contributing to PulsePM (`pms`)

Thank you for contributing to PulsePM! `pms` is designed to stay small, fast, local-first, and dependency-light—a single native Rust binary with an embedded zero-build PWA frontend.

## Prerequisites

- **Rust** (stable toolchain via [rustup](https://rustup.rs/))
- **Git**

No Node.js, npm, bundler, or Docker setup is required.

---

## Local Development

### 1. Run the Backend + Live Frontend from Disk
In release builds, `web/` is embedded into the binary via `rust-embed`. During local development, `pms` automatically serves `web/` directly from disk when `PMS_DEV_WEB=1` is set (or when `./web` exists in your working directory), so browser refreshes pick up JS and CSS edits immediately without recompiling Rust.

**Windows (PowerShell):**
```powershell
$env:PMS_DEV_WEB = "1"
$env:PMS_DB_PATH = ".\dev-pms.db"
cargo run -- serve --port 4310
```

**Linux / macOS:**
```bash
PMS_DEV_WEB=1 PMS_DB_PATH=./dev-pms.db cargo run -- serve --port 4310
```

Open `http://127.0.0.1:4310` in your browser.

### 2. Run Typechecks & Tests
Always run both checks before opening a pull request:

```powershell
cargo check --all-targets
cargo test
```

---

## Extending PulsePM: Built-In Modules vs. Drop-In Plugins

PulsePM supports two extension layers depending on whether your feature belongs in core or is specific to your own workflow:

### Option A: Drop-In Local Plugins (Recommended for Custom Extensions)
Drop-in plugins live in `~/.pms/plugins/<plugin-id>/` and require zero Rust compilation. You only need a `manifest.json` and a `module.js` exporting `render(container, ctx)` (plus an optional `theme.css`).
See **[docs/plugins.md](docs/plugins.md)** for the full guide and copy-paste example.

### Option B: Built-In Modules (Core Contributions)
Built-in modules ship inside the `pms` binary and are shared by all users:
1. Register the module schema in `config/modules/modules.json` (`id`, `name`, `category`, `description`, `storage`, `renderer`, `statuses`, `fields`).
2. Add the frontend ES module at `web/modules/<module_id>.js` exporting `render(container, ctx)`.
3. Ensure any persistent data uses `module_items` (or a documented core table) and emits `EventPayload` updates to the SSE broadcaster on writes.
4. Add integration test coverage in `tests/integration_tests.rs` and update `ARCHITECTURE.md`.

*(Note: Users can also create no-code custom modules at runtime via **Customize Studio** → `POST /api/modules`, rendered by `web/modules/custom_renderer.js`.)*

---

## Architectural Guardrails

1. **Non-destructive project lifecycles**: Never hard-delete projects silently; use `lifecycle` states (`active`, `sidelined`, `completed`, `archived`).
2. **Live SSE sync**: Any state mutation (REST or MCP) must emit an `EventPayload` event so open dashboards update immediately.
3. **Compact MCP surface**: Keep the MCP server focused on the locked 15-tool contract in `src/mcp/mod.rs`.
4. **Security first**: Follow existing path-traversal validation, CSP (`script-src 'self'`), CSRF origin checks, and fail-closed auth defaults.
5. **Zero-build frontend**: Keep `web/` in clean Vanilla ES Modules and Web-standard CSS with no external CDN dependencies.

---

## Pull Request Guidelines

- Keep PRs focused on a single bug fix, feature, or documentation improvement.
- Add or update tests in `tests/integration_tests.rs` for any new backend, DB migration, REST, or MCP behavior.
- Verify `cargo check --all-targets` and `cargo test` both pass cleanly.
- Never commit `.db` files, `~/.pms/secrets.env`, tokens, or machine-specific paths.
