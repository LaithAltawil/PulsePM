# Drop-In Local Plugins Guide

PulsePM (`pms`) supports **zero-compile drop-in local plugins**. You can add your own custom project view, specialized tracker, or theme stylesheet using just two files (`manifest.json` + `module.js`, plus an optional `theme.css`)—no Rust toolchain or rebuild required.

---

## 1. Where Plugins Live

By default, `pms` scans:

- **Windows:** `%USERPROFILE%\.pms\plugins\<plugin-id>\`
- **Linux / macOS:** `~/.pms/plugins/<plugin-id>/`

Each subfolder inside the plugins directory represents one plugin (`id` up to 48 lowercase alphanumeric, `_`, or `-` characters) and must contain a `manifest.json` file.

---

## 2. Manifest Format (`manifest.json`)

```json
{
  "id": "reading-tracker",
  "name": "Reading Tracker",
  "version": "0.1.0",
  "description": "Custom reading progress card view with ratings.",
  "entry": "module.js",
  "css": "theme.css",
  "module_id": "books"
}
```

| Field | Required | Description |
| --- | --- | --- |
| `id` | Yes | Unique plugin identifier (lowercase letters, digits, `-`, `_`). |
| `name` | Yes | Human-readable display name shown in PulsePM. |
| `version` | No | Semver string (defaults to `"0.1.0"`). |
| `description` | No | Short summary of what the plugin adds. |
| `entry` | No | Relative path to an ES module inside the plugin folder (e.g., `"module.js"`). |
| `css` | No | Optional relative path to a CSS file inside the plugin folder (e.g., `"theme.css"`). |
| `module_id` | No | Optional module ID (built-in or custom) that this plugin renders when opened in a project workspace. |

> **Security note:** Plugin files are served from `GET /plugins/<id>/<file>` with strict relative path validation (no `..`, backslashes, or null bytes). PulsePM's Content-Security-Policy (`script-src 'self'`) allows scripts loaded from `/plugins/...` on the same origin without opening external script execution.

---

## 3. Copy-Paste Working Example

Create a `books` custom module in **Customize Studio** (or via `POST /api/modules`), then drop these files into `~/.pms/plugins/reading-tracker/`:

### `~/.pms/plugins/reading-tracker/manifest.json`
```json
{
  "id": "reading-tracker",
  "name": "Reading Tracker",
  "version": "0.1.0",
  "description": "Custom card grid for the 'books' module.",
  "entry": "module.js",
  "css": "theme.css",
  "module_id": "books"
}
```

### `~/.pms/plugins/reading-tracker/theme.css`
```css
.rt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
  margin-top: 12px;
}

.rt-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 14px;
}

.rt-title {
  font-weight: 600;
  color: var(--text);
  margin-bottom: 4px;
}

.rt-meta {
  font-size: 0.85rem;
  color: var(--text-muted);
}
```

### `~/.pms/plugins/reading-tracker/module.js`
```js
export async function render(container, ctx) {
  const { project, api, moduleId } = ctx;
  const targetModule = moduleId || "books";

  const wrapper = document.createElement("div");
  const header = document.createElement("div");
  header.style.display = "flex";
  header.style.justifyContent = "space-between";
  header.style.alignItems = "center";

  const title = document.createElement("h3");
  title.textContent = "Reading Tracker";

  const addBtn = document.createElement("button");
  addBtn.className = "btn btn-primary btn-sm";
  addBtn.textContent = "+ Add Book";

  header.append(title, addBtn);
  wrapper.append(header);

  const grid = document.createElement("div");
  grid.className = "rt-grid";
  wrapper.append(grid);

  container.replaceChildren(wrapper);

  async function load() {
    const items = await api.listModuleItems(project.id, targetModule);
    grid.replaceChildren();

    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "rt-meta";
      empty.textContent = "No books logged yet. Click + Add Book to start.";
      grid.append(empty);
      return;
    }

    for (const item of items) {
      const card = document.createElement("div");
      card.className = "rt-card";

      const t = document.createElement("div");
      t.className = "rt-title";
      t.textContent = item.title;

      const meta = document.createElement("div");
      meta.className = "rt-meta";
      const author = item.data?.author || "Unknown author";
      meta.textContent = `${author} · ${item.status}`;

      card.append(t, meta);
      grid.append(card);
    }
  }

  addBtn.addEventListener("click", async () => {
    const bookTitle = window.prompt("Book title:");
    if (!bookTitle || !bookTitle.trim()) return;
    const author = window.prompt("Author:") || "";
    await api.upsertModuleItem({
      project_id: project.id,
      module_id: targetModule,
      item_type: "book",
      title: bookTitle.trim(),
      status: "reading",
      data: { author: author.trim() },
    });
    await load();
  });

  await load();
}
```

---

## 4. Verify Plugin Discovery

1. Start PulsePM:
   ```powershell
   pms serve --port 4310
   ```
2. Check discovered plugins via REST:
   ```powershell
   curl http://127.0.0.1:4310/api/plugins
   ```
3. Open a project that has the `books` module enabled—PulsePM loads `/plugins/reading-tracker/theme.css` and `/plugins/reading-tracker/module.js` automatically!

---

## 5. Tips for Clean Plugins

- **Reuse CSS tokens** (`--bg`, `--surface`, `--border`, `--text`, `--text-muted`, `--accent`, `--radius-md`) so your plugin adapts automatically to all 5 built-in themes (`minimal-dark`, `paper-light`, `sand-light`, `nord`, `high-contrast`) and both density modes.
- **Avoid `innerHTML` with untrusted text** — prefer `document.createElement` + `textContent` to prevent XSS.
- **Store items in `module_items`** via `ctx.api.upsertModuleItem(...)` so your plugin's data is automatically backed up by `VACUUM INTO`, exported in project Markdown/JSON bundles, and readable by MCP agents (`list_module_items` / `upsert_module_item`).
