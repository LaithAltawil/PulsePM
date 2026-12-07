import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const DEFAULT_STATUSES = ['open', 'in_progress', 'done'];
const LENSES = ['table', 'cards', 'board', 'checklist'];
const LENS_LABELS = {
  table: 'Table',
  cards: 'Cards',
  board: 'Board',
  checklist: 'Checklist',
};

const lensByKey = new Map();
const defaultRendererByKey = new Map();

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isSafeHttpUrl(raw) {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim());
}

function normalizeLens(renderer) {
  const val = String(renderer || '').trim().toLowerCase();
  return LENSES.includes(val) ? val : 'table';
}

function normalizeFieldType(type) {
  const t = String(type || 'text').trim().toLowerCase();
  if (t === 'boolean') return 'checkbox';
  return t;
}

function notify(store, message, kind = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, kind);
    return;
  }
  const host = document.getElementById('toast-container') || document.body;
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function closeActiveModal() {
  document.querySelectorAll('[data-pms-modal="custom_renderer"]').forEach((el) => el.remove());
}

function injectCustomRendererStyles() {
  if (document.getElementById('pms-custom-renderer-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-custom-renderer-styles';
  style.textContent = `
    :where(.custom-module-shell) { display: flex; flex-direction: column; gap: 0.85rem; }
    :where(.custom-lens-toolbar) {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
      padding: 0.85rem 1rem;
      border-radius: var(--radius-md, 10px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--surface, #161c2a);
    }
    :where(.custom-toolbar-top) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
    }
    :where(.custom-toolbar-left) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.55rem;
      flex: 1;
      min-width: 220px;
    }
    :where(.custom-toolbar-right) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    :where(.custom-search-input) {
      width: min(260px, 100%);
      min-width: 170px;
    }
    :where(.lens-switcher) {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: var(--radius-sm, 6px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--bg-subtle, #151b28);
      gap: 2px;
    }
    :where(.lens-btn) {
      border: none;
      background: transparent;
      color: var(--text-muted, #98a4b8);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      padding: 4px 9px;
      border-radius: 4px;
      cursor: pointer;
      transition: background 0.12s, color 0.12s;
    }
    :where(.lens-btn:hover) { color: var(--text, #eef2f8); }
    :where(.lens-btn.active) {
      background: var(--surface, #161c2a);
      color: var(--text, #eef2f8);
      box-shadow: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.35));
    }
    :where(.custom-toolbar-filters) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    :where(.row-actions) {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      opacity: 0;
      transition: opacity 0.14s ease;
    }
    :where(tr:hover .row-actions, tr:focus-within .row-actions,
      .custom-card:hover .row-actions, .custom-card:focus-within .row-actions,
      .custom-board-card:hover .row-actions, .custom-board-card:focus-within .row-actions,
      .custom-checklist-row:hover .row-actions, .custom-checklist-row:focus-within .row-actions) {
      opacity: 1;
    }
    @media (hover: none) {
      :where(.row-actions) { opacity: 1; }
    }
    :where(.custom-link) {
      color: var(--accent-hover, #818cf8);
      text-decoration: underline;
      text-underline-offset: 2px;
      word-break: break-all;
    }
    :where(.custom-stars) {
      color: var(--warning, #f59e0b);
      letter-spacing: 1px;
      font-size: 13px;
      white-space: nowrap;
    }
    :where(.custom-stars-dim) {
      color: var(--text-faint, #67748b);
    }
    :where(.custom-check-yes) {
      color: var(--success, #22c55e);
      font-weight: 700;
    }
    :where(.custom-cards-grid) {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 0.75rem;
    }
    :where(.custom-card) {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      padding: 0.9rem 1rem;
      border-radius: var(--radius-md, 10px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--surface, #161c2a);
      transition: border-color 0.14s, background 0.14s;
    }
    :where(.custom-card:hover) {
      border-color: var(--border-strong, rgba(148, 163, 184, 0.26));
      background: var(--surface-hover, #1d2536);
    }
    :where(.custom-card-head) {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
    }
    :where(.custom-card-title) {
      font-weight: 600;
      font-size: 14px;
      line-height: 1.35;
      word-break: break-word;
    }
    :where(.custom-card-fields) {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 12.5px;
    }
    :where(.custom-card-kv) {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.75rem;
    }
    :where(.custom-card-k) {
      color: var(--text-faint, #67748b);
      flex-shrink: 0;
    }
    :where(.custom-card-v) {
      color: var(--text, #eef2f8);
      text-align: right;
      word-break: break-word;
    }
    :where(.custom-card-foot) {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-top: auto;
      padding-top: 0.35rem;
      border-top: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      font-size: 11.5px;
      color: var(--text-faint, #67748b);
    }
    :where(.custom-board) {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(250px, 1fr);
      gap: 0.75rem;
      overflow-x: auto;
      padding-bottom: 0.25rem;
      align-items: start;
    }
    :where(.custom-board-col) {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      min-height: 200px;
      padding: 0.65rem;
      border-radius: var(--radius-md, 10px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--bg-subtle, #151b28);
      transition: border-color 0.14s, background 0.14s;
    }
    :where(.custom-board-col.drag-over) {
      border-color: var(--accent, #6366f1);
      background: var(--accent-subtle, rgba(99, 102, 241, 0.15));
    }
    :where(.custom-board-col-head) {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.15rem 0.25rem 0.35rem;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #98a4b8);
    }
    :where(.custom-board-card) {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      padding: 0.7rem 0.75rem;
      border-radius: var(--radius-sm, 6px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--surface, #161c2a);
      cursor: grab;
      transition: border-color 0.12s, transform 0.12s, opacity 0.12s;
    }
    :where(.custom-board-card:hover) {
      border-color: var(--border-strong, rgba(148, 163, 184, 0.26));
    }
    :where(.custom-board-card.is-dragging) {
      opacity: 0.45;
      cursor: grabbing;
    }
    :where(.custom-board-card-head) {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.4rem;
    }
    :where(.custom-board-card-title) {
      font-weight: 600;
      font-size: 13px;
      line-height: 1.35;
      word-break: break-word;
    }
    :where(.custom-board-card-meta) {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      font-size: 12px;
      color: var(--text-muted, #98a4b8);
    }
    :where(.custom-checklist) {
      display: flex;
      flex-direction: column;
      border-radius: var(--radius-md, 10px);
      border: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      background: var(--surface, #161c2a);
      overflow: hidden;
    }
    :where(.custom-checklist-row) {
      display: flex;
      align-items: center;
      gap: 0.7rem;
      padding: 0.65rem 0.9rem;
      border-bottom: 1px solid var(--border, rgba(148, 163, 184, 0.14));
      transition: background 0.12s;
    }
    :where(.custom-checklist-row:last-child) { border-bottom: none; }
    :where(.custom-checklist-row:hover) { background: var(--surface-hover, #1d2536); }
    :where(.custom-checklist-toggle) {
      width: 19px;
      height: 19px;
      border-radius: 999px;
      border: 1.75px solid var(--border-strong, rgba(148, 163, 184, 0.35));
      background: transparent;
      color: var(--accent-contrast, #ffffff);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      font-size: 11px;
      line-height: 1;
      padding: 0;
      transition: border-color 0.12s, background 0.12s;
    }
    :where(.custom-checklist-toggle:hover) {
      border-color: var(--accent, #6366f1);
    }
    :where(.custom-checklist-row.is-done .custom-checklist-toggle) {
      background: var(--accent, #6366f1);
      border-color: var(--accent, #6366f1);
    }
    :where(.custom-checklist-main) {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.35rem 0.65rem;
    }
    :where(.custom-checklist-title) {
      font-weight: 500;
      font-size: 13.5px;
      word-break: break-word;
    }
    :where(.custom-checklist-row.is-done .custom-checklist-title) {
      text-decoration: line-through;
      color: var(--text-faint, #67748b);
    }
    :where(.custom-checklist-meta) {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.45rem;
      font-size: 12px;
      color: var(--text-muted, #98a4b8);
    }
    :where(.star-rating-input) {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    :where(.star-btn) {
      border: none;
      background: transparent;
      color: var(--text-faint, #67748b);
      font-size: 20px;
      line-height: 1;
      padding: 2px;
      cursor: pointer;
      transition: color 0.1s, transform 0.1s;
    }
    :where(.star-btn.is-filled),
    :where(.star-btn:hover) {
      color: var(--warning, #f59e0b);
    }
    :where(.custom-checkbox-field) {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.45rem 0;
      cursor: pointer;
      font-size: 13.5px;
    }
  `;
  document.head.appendChild(style);
}

function isEmptyFieldValue(val, type) {
  const normType = normalizeFieldType(type);
  if (normType === 'checkbox') {
    return !(val === true || val === 'true' || val === 1 || val === '1');
  }
  if (normType === 'rating') {
    const num = Number(val);
    return !Number.isFinite(num) || num <= 0;
  }
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') return val.trim() === '';
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function formatFieldValueHtml(val, field, { compact = false } = {}) {
  const type = normalizeFieldType(field?.type);

  if (type === 'checkbox') {
    const checked = val === true || val === 'true' || val === 1 || val === '1';
    return checked
      ? '<span class="custom-check-yes" aria-label="Yes">&#10003;</span>'
      : '<span class="text-faint">&mdash;</span>';
  }

  if (type === 'rating') {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) {
      return '<span class="text-faint">&mdash;</span>';
    }
    const stars = Math.max(0, Math.min(5, Math.round(num)));
    return `<span class="custom-stars" title="${stars}/5" aria-label="${stars} out of 5 stars">${'&#9733;'.repeat(stars)}<span class="custom-stars-dim">${'&#9734;'.repeat(5 - stars)}</span></span>`;
  }

  if (val === null || val === undefined || String(val).trim() === '') {
    return '<span class="text-faint">&mdash;</span>';
  }

  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  const trimmed = str.trim();

  if (type === 'url') {
    if (isSafeHttpUrl(trimmed)) {
      const label = compact && trimmed.length > 36 ? `${trimmed.slice(0, 34)}...` : trimmed;
      return `<a class="custom-link" href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(trimmed)}">${escapeHtml(label)}</a>`;
    }
    return `<code>${escapeHtml(trimmed)}</code>`;
  }

  if (type === 'date') {
    return escapeHtml(formatDate(trimmed));
  }

  if (compact && trimmed.length > 72) {
    return `<span title="${escapeHtml(trimmed)}">${escapeHtml(trimmed.slice(0, 69))}...</span>`;
  }

  return escapeHtml(trimmed);
}

function getNonEmptyFieldEntries(item, fields) {
  const data = item?.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {};
  const entries = [];
  const seenKeys = new Set();

  for (const f of fields) {
    seenKeys.add(f.key);
    const val = data[f.key];
    if (!isEmptyFieldValue(val, f.type)) {
      entries.push({ key: f.key, label: f.label || f.key, field: f, value: val });
    }
  }

  for (const [k, v] of Object.entries(data)) {
    if (seenKeys.has(k)) continue;
    if (!isEmptyFieldValue(v, 'text')) {
      entries.push({ key: k, label: formatLabel(k), field: { key: k, label: formatLabel(k), type: 'text' }, value: v });
    }
  }

  return entries;
}

function statusBadgeClass(status, statuses) {
  const s = String(status || '').toLowerCase();
  const last = String(statuses[statuses.length - 1] || '').toLowerCase();
  if (s === last || s === 'done' || s === 'completed' || s === 'pass' || s === 'achieved' || s === 'cited' || s === 'final' || s === 'signed_off') {
    return 'badge-completed';
  }
  if (s === 'in_progress' || s === 'active' || s === 'running') {
    return 'badge-working';
  }
  if (s === 'blocked' || s === 'fail' || s === 'missed') {
    return 'badge-blocked';
  }
  return '';
}

export async function render(container, ctx) {
  injectCustomRendererStyles();
  closeActiveModal();

  const { project, api, store, moduleDef } = ctx || {};
  const moduleId = moduleDef?.id || 'custom';
  const moduleName = moduleDef?.name || formatLabel(moduleId);
  const statuses = Array.isArray(moduleDef?.statuses) && moduleDef.statuses.length
    ? moduleDef.statuses.map((s) => String(s))
    : [...DEFAULT_STATUSES];
  const fields = Array.isArray(moduleDef?.fields) ? moduleDef.fields : [];

  const cacheKey = `${project?.id || ''}:${moduleId}`;
  const defaultLens = normalizeLens(moduleDef?.renderer);
  if (defaultRendererByKey.get(cacheKey) !== defaultLens) {
    defaultRendererByKey.set(cacheKey, defaultLens);
    lensByKey.set(cacheKey, defaultLens);
  } else if (!lensByKey.has(cacheKey)) {
    lensByKey.set(cacheKey, defaultLens);
  }

  const state = {
    items: [],
    search: '',
    statusFilter: 'all',
    lens: lensByKey.get(cacheKey) || defaultLens,
  };

  container.innerHTML = `<div class="loading muted">Loading ${escapeHtml(moduleName)}...</div>`;

  try {
    state.items = (await api.listModuleItems(project.id, moduleId)) || [];
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Failed to load ${escapeHtml(moduleName)}: ${escapeHtml(err.message)}</div>`;
    return;
  }

  container.innerHTML = `
    <div class="custom-module-shell">
      <div class="custom-lens-toolbar">
        <div class="custom-toolbar-top">
          <div class="custom-toolbar-left">
            <input
              type="search"
              class="input custom-search-input"
              data-search="true"
              data-role="custom-search"
              placeholder="Search ${escapeHtml(moduleName)}..."
              aria-label="Search ${escapeHtml(moduleName)}"
            />
            <div class="lens-switcher" role="group" aria-label="View lens" data-role="lens-switcher">
              ${LENSES.map(
                (l) => `
                  <button
                    type="button"
                    class="lens-btn ${state.lens === l ? 'active' : ''}"
                    data-lens="${l}"
                    aria-pressed="${state.lens === l ? 'true' : 'false'}"
                  >${LENS_LABELS[l]}</button>
                `
              ).join('')}
            </div>
          </div>
          <div class="custom-toolbar-right">
            <button type="button" class="btn btn-primary btn-sm" data-action="add-item">+ Add Item</button>
          </div>
        </div>
        <div class="custom-toolbar-filters">
          <div class="pill-bar" data-role="status-pills"></div>
          <span class="text-faint" style="font-size:12px;" data-role="item-count"></span>
        </div>
      </div>
      <div data-role="custom-content"></div>
    </div>
  `;

  const searchInput = container.querySelector('[data-role="custom-search"]');
  const lensSwitcherEl = container.querySelector('[data-role="lens-switcher"]');
  const pillsEl = container.querySelector('[data-role="status-pills"]');
  const countEl = container.querySelector('[data-role="item-count"]');
  const contentEl = container.querySelector('[data-role="custom-content"]');

  function getAllStatuses() {
    const set = new Set(statuses);
    for (const item of state.items) {
      if (item?.status) set.add(String(item.status));
    }
    return Array.from(set);
  }

  function getFilteredItems() {
    const q = state.search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (state.statusFilter !== 'all' && item.status !== state.statusFilter) {
        return false;
      }
      if (!q) return true;
      if (String(item.title || '').toLowerCase().includes(q)) return true;
      if (String(item.status || '').toLowerCase().includes(q)) return true;
      const data = item.data && typeof item.data === 'object' ? item.data : {};
      for (const val of Object.values(data)) {
        if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
          return true;
        }
      }
      return false;
    });
  }

  function renderFilterPills(allStatuses) {
    if (state.statusFilter !== 'all' && !allStatuses.includes(state.statusFilter)) {
      state.statusFilter = 'all';
    }
    pillsEl.innerHTML = `
      <button type="button" class="pill ${state.statusFilter === 'all' ? 'active' : ''}" data-status="all">All</button>
      ${allStatuses
        .map(
          (st) => `
            <button
              type="button"
              class="pill ${state.statusFilter === st ? 'active' : ''}"
              data-status="${escapeHtml(st)}"
            >${escapeHtml(formatLabel(st))}</button>
          `
        )
        .join('')}
    `;
  }

  function renderLensSwitcher() {
    lensSwitcherEl.querySelectorAll('.lens-btn').forEach((btn) => {
      const active = btn.dataset.lens === state.lens;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  async function reloadItems() {
    try {
      state.items = (await api.listModuleItems(project.id, moduleId)) || [];
      renderContent();
    } catch (err) {
      notify(store, `Failed to refresh items: ${err.message}`, 'error');
    }
  }

  async function persistItemStatus(item, nextStatus) {
    const prevStatus = item.status;
    item.status = nextStatus;
    renderContent();
    try {
      const saved = await api.upsertModuleItem({
        id: item.id,
        project_id: project.id,
        module_id: moduleId,
        item_type: item.item_type || moduleId,
        title: item.title,
        status: nextStatus,
        data: item.data || {},
        position: item.position,
      });
      if (saved && saved.id) {
        const idx = state.items.findIndex((x) => x.id === item.id);
        if (idx >= 0) state.items[idx] = saved;
      }
      renderContent();
      notify(store, `Moved to ${formatLabel(nextStatus)}`, 'success');
    } catch (err) {
      item.status = prevStatus;
      renderContent();
      notify(store, `Update failed: ${err.message}`, 'error');
    }
  }

  async function deleteItem(item) {
    if (!item || !window.confirm(`Delete "${item.title}"?`)) return;
    try {
      await api.deleteModuleItem(item.id);
      state.items = state.items.filter((x) => x.id !== item.id);
      renderContent();
      notify(store, 'Item deleted', 'success');
    } catch (err) {
      notify(store, `Delete failed: ${err.message}`, 'error');
    }
  }

  function renderTableLens(filtered, allStatuses) {
    const schemaCols = fields.slice(0, 4);
    const hasSchema = schemaCols.length > 0;

    const rowsHtml = filtered
      .map((item) => {
        const data = item.data && typeof item.data === 'object' ? item.data : {};
        const rowStatuses = allStatuses.includes(item.status) ? allStatuses : [item.status, ...allStatuses];

        const fieldCells = hasSchema
          ? schemaCols
              .map((f) => `<td>${formatFieldValueHtml(data[f.key], f, { compact: true })}</td>`)
              .join('')
          : (() => {
              const entries = getNonEmptyFieldEntries(item, []);
              if (!entries.length) return '<td><span class="text-faint">&mdash;</span></td>';
              const summary = entries
                .slice(0, 3)
                .map((e) => `<span class="badge">${escapeHtml(e.label)}: ${formatFieldValueHtml(e.value, e.field, { compact: true })}</span>`)
                .join(' ');
              return `<td>${summary}</td>`;
            })();

        return `
          <tr data-item-id="${escapeHtml(item.id)}">
            <td>
              <div style="font-weight:600;">${escapeHtml(item.title)}</div>
              <div class="text-faint" style="font-size:11.5px;">${escapeHtml(formatRelative(item.updated_at) || '')}</div>
            </td>
            <td>
              <select class="select select-sm custom-status-select" data-action="status-select" data-id="${escapeHtml(item.id)}" aria-label="Item status" style="width:auto;min-width:110px;">
                ${rowStatuses
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(formatLabel(s))}</option>`
                  )
                  .join('')}
              </select>
            </td>
            ${fieldCells}
            <td style="text-align:right;white-space:nowrap;">
              <div class="row-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-action="edit-item" data-id="${escapeHtml(item.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-action="delete-item" data-id="${escapeHtml(item.id)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Status</th>
              ${
                hasSchema
                  ? schemaCols.map((f) => `<th>${escapeHtml(f.label || f.key)}</th>`).join('')
                  : '<th>Notes / Fields</th>'
              }
              <th style="text-align:right;">Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderCardsLens(filtered, allStatuses) {
    return `
      <div class="custom-cards-grid">
        ${filtered
          .map((item) => {
            const entries = getNonEmptyFieldEntries(item, fields);
            const badgeCls = statusBadgeClass(item.status, allStatuses);
            return `
              <article class="custom-card" data-item-id="${escapeHtml(item.id)}">
                <div class="custom-card-head">
                  <div class="custom-card-title">${escapeHtml(item.title)}</div>
                  <span class="badge ${badgeCls}">${escapeHtml(formatLabel(item.status))}</span>
                </div>
                ${
                  entries.length
                    ? `<div class="custom-card-fields">
                        ${entries
                          .map(
                            (e) => `
                              <div class="custom-card-kv">
                                <span class="custom-card-k">${escapeHtml(e.label)}</span>
                                <span class="custom-card-v">${formatFieldValueHtml(e.value, e.field, { compact: true })}</span>
                              </div>
                            `
                          )
                          .join('')}
                      </div>`
                    : ''
                }
                <div class="custom-card-foot">
                  <span>${escapeHtml(formatRelative(item.updated_at) || '')}</span>
                  <div class="row-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-action="edit-item" data-id="${escapeHtml(item.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-action="delete-item" data-id="${escapeHtml(item.id)}">Delete</button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderBoardLens(filtered, allStatuses) {
    const byStatus = new Map(allStatuses.map((s) => [s, []]));
    for (const item of filtered) {
      const st = item.status || allStatuses[0] || 'open';
      if (!byStatus.has(st)) byStatus.set(st, []);
      byStatus.get(st).push(item);
    }

    return `
      <div class="custom-board">
        ${Array.from(byStatus.entries())
          .map(([status, colItems]) => {
            return `
              <div class="custom-board-col" data-status="${escapeHtml(status)}">
                <div class="custom-board-col-head">
                  <span>${escapeHtml(formatLabel(status))}</span>
                  <span class="count-pill">${colItems.length}</span>
                </div>
                ${
                  colItems.length
                    ? colItems
                        .map((item) => {
                          const entries = getNonEmptyFieldEntries(item, fields).slice(0, 3);
                          return `
                            <div class="custom-board-card" draggable="true" data-item-id="${escapeHtml(item.id)}">
                              <div class="custom-board-card-head">
                                <div class="custom-board-card-title">${escapeHtml(item.title)}</div>
                                <div class="row-actions">
                                  <button type="button" class="btn btn-ghost btn-sm" data-action="edit-item" data-id="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.title)}">Edit</button>
                                  <button type="button" class="btn btn-danger btn-sm" data-action="delete-item" data-id="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}">&times;</button>
                                </div>
                              </div>
                              ${
                                entries.length
                                  ? `<div class="custom-board-card-meta">
                                      ${entries
                                        .map(
                                          (e) =>
                                            `<div><span class="text-faint">${escapeHtml(e.label)}:</span> ${formatFieldValueHtml(e.value, e.field, { compact: true })}</div>`
                                        )
                                        .join('')}
                                    </div>`
                                  : ''
                              }
                            </div>
                          `;
                        })
                        .join('')
                    : `<div class="text-faint" style="font-size:12px;padding:0.5rem 0.25rem;">Drop items here</div>`
                }
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderChecklistLens(filtered, allStatuses) {
    const firstStatus = statuses[0] || allStatuses[0] || 'open';
    const doneStatus = statuses.length > 1 ? statuses[statuses.length - 1] : 'done';

    return `
      <div class="custom-checklist">
        ${filtered
          .map((item) => {
            const isDone = item.status === doneStatus;
            const entries = getNonEmptyFieldEntries(item, fields).slice(0, 3);
            const showIntermediateBadge = !isDone && item.status !== firstStatus;
            return `
              <div class="custom-checklist-row ${isDone ? 'is-done' : ''}" data-item-id="${escapeHtml(item.id)}">
                <button
                  type="button"
                  class="custom-checklist-toggle"
                  role="checkbox"
                  aria-checked="${isDone ? 'true' : 'false'}"
                  aria-label="Toggle ${escapeHtml(item.title)}"
                  data-action="toggle-check"
                  data-id="${escapeHtml(item.id)}"
                >${isDone ? '&#10003;' : ''}</button>
                <div class="custom-checklist-main">
                  <span class="custom-checklist-title">${escapeHtml(item.title)}</span>
                  <span class="custom-checklist-meta">
                    ${showIntermediateBadge ? `<span class="badge ${statusBadgeClass(item.status, allStatuses)}">${escapeHtml(formatLabel(item.status))}</span>` : ''}
                    ${entries
                      .map((e) => `<span>${escapeHtml(e.label)}: ${formatFieldValueHtml(e.value, e.field, { compact: true })}</span>`)
                      .join(' &middot; ')}
                  </span>
                </div>
                <div class="row-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="edit-item" data-id="${escapeHtml(item.id)}">Edit</button>
                  <button type="button" class="btn btn-danger btn-sm" data-action="delete-item" data-id="${escapeHtml(item.id)}">Delete</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function wireBoardDragDrop() {
    let draggedId = null;

    contentEl.querySelectorAll('.custom-board-card[draggable="true"]').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        draggedId = card.dataset.itemId || null;
        if (e.dataTransfer && draggedId) {
          e.dataTransfer.setData('text/plain', draggedId);
          e.dataTransfer.effectAllowed = 'move';
        }
        card.classList.add('is-dragging');
      });

      card.addEventListener('dragend', () => {
        draggedId = null;
        card.classList.remove('is-dragging');
        contentEl.querySelectorAll('.custom-board-col.drag-over').forEach((col) => {
          col.classList.remove('drag-over');
        });
      });
    });

    contentEl.querySelectorAll('.custom-board-col').forEach((col) => {
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        col.classList.add('drag-over');
      });

      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('drag-over');
        }
      });

      col.addEventListener('drop', async (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const targetStatus = col.dataset.status;
        const itemId = e.dataTransfer?.getData('text/plain') || draggedId;
        if (!itemId || !targetStatus) return;
        const item = state.items.find((x) => x.id === itemId);
        if (!item || item.status === targetStatus) return;
        await persistItemStatus(item, targetStatus);
      });
    });
  }

  function renderContent() {
    const allStatuses = getAllStatuses();
    renderFilterPills(allStatuses);
    renderLensSwitcher();

    const filtered = getFilteredItems();
    countEl.textContent =
      filtered.length === state.items.length
        ? `${state.items.length} ${state.items.length === 1 ? 'item' : 'items'}`
        : `${filtered.length} of ${state.items.length} items`;

    if (filtered.length === 0) {
      contentEl.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 0.75rem 0;">
            ${
              state.items.length === 0
                ? `No items in ${escapeHtml(moduleName)} yet.`
                : 'No items match the current filter.'
            }
          </p>
          ${
            state.items.length === 0
              ? `<button type="button" class="btn btn-primary btn-sm" data-action="add-item">+ Add Item</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-action="clear-filters">Clear Filters</button>`
          }
        </div>
      `;
      return;
    }

    if (state.lens === 'cards') {
      contentEl.innerHTML = renderCardsLens(filtered, allStatuses);
    } else if (state.lens === 'board') {
      contentEl.innerHTML = renderBoardLens(filtered, allStatuses);
      wireBoardDragDrop();
    } else if (state.lens === 'checklist') {
      contentEl.innerHTML = renderChecklistLens(filtered, allStatuses);
    } else {
      contentEl.innerHTML = renderTableLens(filtered, allStatuses);
    }
  }

  function buildDynamicFieldControl(field, existingData) {
    const key = String(field.key || '');
    const label = field.label || formatLabel(key);
    const type = normalizeFieldType(field.type);
    const val = existingData?.[key];

    if (type === 'textarea') {
      return `
        <div class="field" style="grid-column:1 / -1;">
          <label class="field-label" for="cf-${escapeHtml(key)}">${escapeHtml(label)}</label>
          <textarea id="cf-${escapeHtml(key)}" class="textarea" rows="3" data-field-key="${escapeHtml(key)}" data-field-type="textarea">${escapeHtml(val ?? '')}</textarea>
        </div>
      `;
    }

    if (type === 'select') {
      const opts = Array.isArray(field.options) ? field.options.map((o) => String(o)) : [];
      const currentVal = val !== undefined && val !== null ? String(val) : '';
      const mergedOpts = currentVal && !opts.includes(currentVal) ? [currentVal, ...opts] : opts;
      return `
        <div class="field">
          <label class="field-label" for="cf-${escapeHtml(key)}">${escapeHtml(label)}</label>
          <select id="cf-${escapeHtml(key)}" class="select" data-field-key="${escapeHtml(key)}" data-field-type="select">
            <option value="">&mdash; Select &mdash;</option>
            ${mergedOpts
              .map(
                (o) =>
                  `<option value="${escapeHtml(o)}" ${o === currentVal ? 'selected' : ''}>${escapeHtml(o)}</option>`
              )
              .join('')}
          </select>
        </div>
      `;
    }

    if (type === 'checkbox') {
      const checked = val === true || val === 'true' || val === 1 || val === '1';
      return `
        <div class="field">
          <span class="field-label">${escapeHtml(label)}</span>
          <label class="custom-checkbox-field" for="cf-${escapeHtml(key)}">
            <input id="cf-${escapeHtml(key)}" type="checkbox" data-field-key="${escapeHtml(key)}" data-field-type="checkbox" ${checked ? 'checked' : ''} />
            <span>Enabled</span>
          </label>
        </div>
      `;
    }

    if (type === 'rating') {
      const parsed = Number(val);
      const currentRating = Number.isFinite(parsed) ? Math.max(0, Math.min(5, Math.round(parsed))) : 0;
      return `
        <div class="field">
          <span class="field-label">${escapeHtml(label)}</span>
          <div class="star-rating-input" data-rating-group="${escapeHtml(key)}">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) => `
                  <button
                    type="button"
                    class="star-btn ${n <= currentRating ? 'is-filled' : ''}"
                    data-star-value="${n}"
                    aria-label="Rate ${n} out of 5"
                    aria-pressed="${n <= currentRating ? 'true' : 'false'}"
                  >&#9733;</button>
                `
              )
              .join('')}
            <input type="hidden" data-field-key="${escapeHtml(key)}" data-field-type="rating" value="${currentRating}" />
          </div>
        </div>
      `;
    }

    const inputType = type === 'number' || type === 'date' || type === 'url' ? type : 'text';
    const stepAttr = inputType === 'number' ? ' step="any"' : '';
    const placeholderAttr = inputType === 'url' ? ' placeholder="https://..."' : '';
    return `
      <div class="field">
        <label class="field-label" for="cf-${escapeHtml(key)}">${escapeHtml(label)}</label>
        <input
          id="cf-${escapeHtml(key)}"
          class="input"
          type="${inputType}"${stepAttr}${placeholderAttr}
          data-field-key="${escapeHtml(key)}"
          data-field-type="${inputType}"
          value="${escapeHtml(val ?? '')}"
        />
      </div>
    `;
  }

  function openItemModal(existing = null) {
    closeActiveModal();
    const isEdit = Boolean(existing);
    const currentStatus = existing?.status || statuses[0] || 'open';
    const allStatuses = getAllStatuses();
    const statusOpts = allStatuses.includes(currentStatus) ? allStatuses : [currentStatus, ...allStatuses];
    const existingData =
      existing?.data && typeof existing.data === 'object' && !Array.isArray(existing.data)
        ? existing.data
        : {};

    let freeformInitial = '';
    if (fields.length === 0 && Object.keys(existingData).length > 0) {
      const keys = Object.keys(existingData);
      if (keys.length === 1 && keys[0] === 'notes' && typeof existingData.notes === 'string') {
        freeformInitial = existingData.notes;
      } else {
        freeformInitial = JSON.stringify(existingData, null, 2);
      }
    }

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', 'custom_renderer');
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="custom-item-modal-title">
        <div class="modal-header">
          <h3 id="custom-item-modal-title">${isEdit ? 'Edit Item' : `Add ${escapeHtml(moduleName)} Item`}</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-modal-close aria-label="Close">&times;</button>
        </div>
        <form data-role="custom-item-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label class="field-label" for="ci-title">Title *</label>
                <input id="ci-title" class="input" name="title" type="text" required value="${escapeHtml(existing?.title || '')}" />
              </div>
              <div class="field">
                <label class="field-label" for="ci-status">Status</label>
                <select id="ci-status" class="select" name="status">
                  ${statusOpts
                    .map(
                      (s) =>
                        `<option value="${escapeHtml(s)}" ${s === currentStatus ? 'selected' : ''}>${escapeHtml(formatLabel(s))}</option>`
                    )
                    .join('')}
                </select>
              </div>
              ${
                fields.length > 0
                  ? fields.map((f) => buildDynamicFieldControl(f, existingData)).join('')
                  : `
                    <div class="field" style="grid-column:1 / -1;">
                      <label class="field-label" for="ci-freeform">Notes or JSON Object</label>
                      <textarea id="ci-freeform" class="textarea" name="freeform_data" rows="5" placeholder="Free-form notes or { &quot;key&quot;: &quot;value&quot; }">${escapeHtml(freeformInitial)}</textarea>
                      <small class="text-faint" data-role="freeform-error" style="color:var(--danger, #ef4444);display:none;"></small>
                    </div>
                  `
              }
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary" data-role="save-btn">Save</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(backdrop);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };

    const close = () => {
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    };

    window.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
        close();
      }
    });

    backdrop.querySelectorAll('[data-rating-group]').forEach((group) => {
      const hidden = group.querySelector('input[type="hidden"]');
      const stars = Array.from(group.querySelectorAll('.star-btn'));
      const paint = (rating) => {
        stars.forEach((btn) => {
          const val = Number(btn.dataset.starValue);
          const filled = val <= rating;
          btn.classList.toggle('is-filled', filled);
          btn.setAttribute('aria-pressed', filled ? 'true' : 'false');
        });
      };

      stars.forEach((btn) => {
        btn.addEventListener('click', () => {
          const clicked = Number(btn.dataset.starValue);
          const current = Number(hidden.value || 0);
          const next = current === clicked ? 0 : clicked;
          hidden.value = String(next);
          paint(next);
        });
      });
    });

    const form = backdrop.querySelector('[data-role="custom-item-form"]');
    const saveBtn = backdrop.querySelector('[data-role="save-btn"]');
    const freeformErrEl = backdrop.querySelector('[data-role="freeform-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (freeformErrEl) freeformErrEl.style.display = 'none';

      const title = form.elements.title.value.trim();
      if (!title) return;
      const status = form.elements.status.value;

      let data = {};
      if (fields.length > 0) {
        data = { ...existingData };
        form.querySelectorAll('[data-field-key]').forEach((el) => {
          const key = el.dataset.fieldKey;
          const type = el.dataset.fieldType;
          if (!key) return;
          if (type === 'checkbox') {
            data[key] = Boolean(el.checked);
          } else if (type === 'number') {
            const raw = el.value.trim();
            if (raw === '') {
              delete data[key];
            } else {
              const num = Number(raw);
              if (Number.isFinite(num)) data[key] = num;
            }
          } else if (type === 'rating') {
            const num = Number(el.value || 0);
            if (num > 0) data[key] = num;
            else delete data[key];
          } else {
            const raw = el.value.trim();
            if (raw === '') delete data[key];
            else data[key] = raw;
          }
        });
      } else {
        const raw = (form.elements.freeform_data?.value || '').trim();
        if (raw.startsWith('{')) {
          try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new Error('JSON must be an object ({ ... })');
            }
            data = parsed;
          } catch (err) {
            if (freeformErrEl) {
              freeformErrEl.textContent = err.message;
              freeformErrEl.style.display = 'block';
            }
            return;
          }
        } else if (raw) {
          data = { notes: raw };
        }
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      try {
        await api.upsertModuleItem({
          id: existing?.id,
          project_id: project.id,
          module_id: moduleId,
          item_type: moduleId,
          title,
          status,
          data,
          position: existing?.position,
        });
        notify(store, isEdit ? 'Item updated' : 'Item added', 'success');
        close();
        await reloadItems();
      } catch (err) {
        notify(store, `Save failed: ${err.message}`, 'error');
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    });

    backdrop.querySelector('#ci-title')?.focus();
  }

  searchInput.addEventListener('input', () => {
    state.search = searchInput.value;
    renderContent();
  });

  lensSwitcherEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lens]');
    if (!btn) return;
    const nextLens = normalizeLens(btn.dataset.lens);
    if (nextLens === state.lens) return;
    state.lens = nextLens;
    lensByKey.set(cacheKey, nextLens);
    renderContent();
  });

  pillsEl.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-status]');
    if (!pill) return;
    state.statusFilter = pill.dataset.status || 'all';
    renderContent();
  });

  container.addEventListener('click', async (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'add-item') {
      openItemModal(null);
      return;
    }

    if (action === 'clear-filters') {
      state.search = '';
      state.statusFilter = 'all';
      searchInput.value = '';
      renderContent();
      return;
    }

    const itemId = actionEl.dataset.id;
    const item = state.items.find((x) => x.id === itemId);
    if (!item) return;

    if (action === 'edit-item') {
      openItemModal(item);
    } else if (action === 'delete-item') {
      await deleteItem(item);
    } else if (action === 'toggle-check') {
      const firstStatus = statuses[0] || 'open';
      const doneStatus = statuses.length > 1 ? statuses[statuses.length - 1] : 'done';
      const nextStatus = item.status === doneStatus ? firstStatus : doneStatus;
      await persistItemStatus(item, nextStatus);
    }
  });

  container.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-action="status-select"]');
    if (!sel) return;
    const item = state.items.find((x) => x.id === sel.dataset.id);
    if (!item || sel.value === item.status) return;
    await persistItemStatus(item, sel.value);
  });

  renderContent();
}
