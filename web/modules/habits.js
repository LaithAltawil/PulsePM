import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STYLE_ID = 'pms-habits-styles';
const FREQUENCIES = ['daily', 'weekly'];
const STATUS_FILTERS = ['all', 'active', 'paused'];
const COLOR_PRESETS = ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#38bdf8', '#a855f7'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .habits-shell {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .habits-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .habits-summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .habits-stat-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      font-size: 12.5px;
      font-weight: 600;
    }
    .habit-grid-wrap {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
    }
    .habit-grid {
      width: 100%;
      min-width: 820px;
      border-collapse: collapse;
    }
    .habit-grid th,
    .habit-grid td {
      padding: 10px 8px;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
    .habit-grid tbody tr:last-child td {
      border-bottom: none;
    }
    .habit-grid thead th {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
      text-align: center;
      background: var(--bg-elevated);
      white-space: nowrap;
    }
    .habit-grid thead th.habit-col-info,
    .habit-grid td.habit-col-info {
      text-align: left;
      padding-left: 14px;
      min-width: 230px;
      max-width: 280px;
    }
    .habit-grid thead th.habit-col-actions,
    .habit-grid td.habit-col-actions {
      text-align: right;
      padding-right: 14px;
      white-space: nowrap;
    }
    .habit-day-head {
      display: flex;
      flex-direction: column;
      align-items: center;
      line-height: 1.2;
      gap: 2px;
    }
    .habit-day-head.is-today {
      color: var(--accent);
      font-weight: 700;
    }
    .habit-row.is-paused {
      opacity: 0.65;
    }
    .habit-title-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .habit-color-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .habit-metrics-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
      font-size: 12px;
      color: var(--text-muted);
    }
    .habit-day-cell {
      text-align: center;
      padding: 6px 3px !important;
    }
    .habit-day-btn {
      width: 34px;
      height: 36px;
      min-width: 34px;
      min-height: 36px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-faint);
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.1s ease, background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .habit-day-btn:hover:not(:disabled) {
      border-color: var(--habit-accent, var(--accent));
      transform: translateY(-1px);
    }
    .habit-day-btn.is-today:not(.checked) {
      border-color: var(--habit-accent, var(--accent));
      box-shadow: inset 0 0 0 1px var(--habit-accent, var(--accent));
    }
    .habit-day-btn.checked {
      background: var(--habit-accent, var(--success));
      border-color: var(--habit-accent, var(--success));
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
    }
    .habit-day-btn:disabled {
      opacity: 0.6;
      cursor: wait;
    }
    .habit-swatches {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .habit-swatch {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      border: 2px solid transparent;
      cursor: pointer;
      padding: 0;
    }
    .habit-swatch.selected {
      border-color: var(--text);
      transform: scale(1.1);
    }
    @media (max-width: 640px) {
      .habit-day-btn {
        width: 38px;
        height: 40px;
        min-width: 38px;
        min-height: 40px;
      }
    }
  `;
  document.head.appendChild(style);
}

function notify(store, message, type = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, type);
    return;
  }
  const host = document.getElementById('toast-container') || document.body;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function toLocalDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return toLocalDateStr(dt);
}

function getLast14Days() {
  const days = [];
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let offset = -13; offset <= 0; offset += 1) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    days.push({
      iso: toLocalDateStr(dt),
      weekday: dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
      dayNum: dt.getDate(),
      isToday: offset === 0,
    });
  }
  return days;
}

function getCurrentWeekDates() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const jsDay = today.getDay(); // 0=Sun..6=Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const set = new Set();
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday + i);
    set.add(toLocalDateStr(dt));
  }
  return set;
}

function sanitizeColor(raw) {
  const s = String(raw || '').trim();
  return HEX_COLOR_RE.test(s) ? s : COLOR_PRESETS[0];
}

function normalizeCheckins(raw) {
  if (!Array.isArray(raw)) return [];
  const unique = new Set();
  for (const entry of raw) {
    const s = String(entry || '').trim();
    if (DATE_RE.test(s)) unique.add(s);
  }
  return Array.from(unique).sort();
}

function computeStreaks(checkins, todayIso) {
  const set = new Set(checkins);
  let current = 0;
  let cursor = set.has(todayIso) ? todayIso : addDays(todayIso, -1);
  while (set.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of checkins) {
    if (prev && addDays(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > best) best = run;
    prev = d;
  }

  return { current, best };
}

function toTargetPerWeek(raw, freq) {
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 1) return Math.min(7, Math.round(n));
  return freq === 'weekly' ? 3 : 7;
}

function openHabitModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const freq = FREQUENCIES.includes(data.frequency) ? data.frequency : 'daily';
  const target = toTargetPerWeek(data.target_per_week, freq);
  const currentColor = sanitizeColor(data.color);

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Habit' : 'New Habit'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Habit' : 'New Habit'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close" aria-label="Close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="habit-form">
        <div class="form-grid pms-form-grid">
          <div class="field pms-form-group" style="grid-column: 1 / -1;">
            <label class="field-label" for="habit-title">Habit Name</label>
            <input id="habit-title" class="input" name="title" type="text" required placeholder="Read 20 pages / 30m Deep Work" value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="habit-frequency">Frequency</label>
            <select id="habit-frequency" class="select" name="frequency">
              <option value="daily" ${freq === 'daily' ? 'selected' : ''}>Daily</option>
              <option value="weekly" ${freq === 'weekly' ? 'selected' : ''}>Weekly</option>
            </select>
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="habit-target">Target / Week (1–7)</label>
            <input id="habit-target" class="input" name="target_per_week" type="number" min="1" max="7" value="${escapeHtml(String(target))}" />
          </div>
          <div class="field pms-form-group" style="grid-column: 1 / -1;">
            <label class="field-label" for="habit-color">Accent Color</label>
            <div class="habit-swatches" role="group" aria-label="Preset habit colors">
              ${COLOR_PRESETS.map(
                (c) => `
                  <button type="button" class="habit-swatch ${c.toLowerCase() === currentColor.toLowerCase() ? 'selected' : ''}" data-color="${escapeHtml(c)}" style="background:${escapeHtml(c)};" aria-label="Select color ${escapeHtml(c)}"></button>
                `
              ).join('')}
            </div>
            <input id="habit-color" class="input mono" name="color" type="text" placeholder="#6366f1" value="${escapeHtml(currentColor)}" />
          </div>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="habit-notes">Cue / Notes</label>
          <textarea id="habit-notes" class="textarea" name="notes" rows="3" placeholder="Trigger, environment cue, or why this matters...">${escapeHtml(data.notes || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="habit-save-btn">${existing ? 'Save Habit' : 'Create Habit'}</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(root);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    root.remove();
  };
  document.addEventListener('keydown', onKeyDown);
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) close();
  });

  const form = root.querySelector('#habit-form');
  const freqSel = form.elements.frequency;
  const targetInput = form.elements.target_per_week;
  const colorInput = form.elements.color;
  let targetEdited = Boolean(existing);

  targetInput.addEventListener('input', () => {
    targetEdited = true;
  });
  freqSel.addEventListener('change', () => {
    if (!targetEdited) {
      targetInput.value = freqSel.value === 'weekly' ? '3' : '7';
    }
  });

  root.querySelectorAll('.habit-swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.color || COLOR_PRESETS[0];
      colorInput.value = c;
      root.querySelectorAll('.habit-swatch').forEach((b) => b.classList.toggle('selected', b === btn));
    });
  });

  colorInput.addEventListener('input', () => {
    const val = colorInput.value.trim().toLowerCase();
    root.querySelectorAll('.habit-swatch').forEach((b) => {
      b.classList.toggle('selected', (b.dataset.color || '').toLowerCase() === val);
    });
  });

  const saveBtn = root.querySelector('#habit-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const chosenFreq = FREQUENCIES.includes(freqSel.value) ? freqSel.value : 'daily';
    const nextData = {
      ...(existing?.data || {}),
      frequency: chosenFreq,
      target_per_week: toTargetPerWeek(targetInput.value, chosenFreq),
      color: sanitizeColor(colorInput.value),
      notes: form.elements.notes.value.trim(),
      checkins: normalizeCheckins(existing?.data?.checkins),
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'habits',
        item_type: existing?.item_type || 'habit',
        title,
        status: existing?.status || 'active',
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Habit updated' : 'Habit created', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save habit: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });

  root.querySelector('#habit-title')?.focus();
}

export async function render(container, ctx) {
  ensureStyles();
  const { project, api, store } = ctx;
  let items = [];
  let statusFilter = 'all';

  const load = async () => {
    items = await api.listModuleItems(project.id, 'habits');
    draw();
  };

  const draw = () => {
    const days = getLast14Days();
    const todayIso = days[days.length - 1].iso;
    const weekSet = getCurrentWeekDates();

    const activeItems = items.filter((i) => (i.status || 'active') === 'active');
    const pausedItems = items.filter((i) => i.status === 'paused');
    const doneTodayCount = activeItems.filter((i) => normalizeCheckins(i.data?.checkins).includes(todayIso)).length;
    const todayPct = activeItems.length > 0 ? Math.round((doneTodayCount / activeItems.length) * 100) : 0;

    const sorted = [...items].sort((a, b) => {
      const aPaused = a.status === 'paused' ? 1 : 0;
      const bPaused = b.status === 'paused' ? 1 : 0;
      if (aPaused !== bPaused) return aPaused - bPaused;
      return (a.position ?? 0) - (b.position ?? 0) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    const filtered = sorted.filter((i) => {
      if (statusFilter === 'all') return true;
      return (i.status || 'active') === statusFilter;
    });

    const dayHeadersHtml = days
      .map(
        (d) => `
          <th title="${escapeHtml(formatDate(d.iso) || d.iso)}">
            <div class="habit-day-head ${d.isToday ? 'is-today' : ''}">
              <span>${escapeHtml(d.weekday)}</span>
              <span>${escapeHtml(String(d.dayNum))}</span>
            </div>
          </th>
        `
      )
      .join('');

    const rowsHtml = filtered
      .map((item) => {
        const d = item.data || {};
        const checkins = normalizeCheckins(d.checkins);
        const checkinSet = new Set(checkins);
        const freq = FREQUENCIES.includes(d.frequency) ? d.frequency : 'daily';
        const target = toTargetPerWeek(d.target_per_week, freq);
        const color = sanitizeColor(d.color);
        const isPaused = item.status === 'paused';
        const { current, best } = computeStreaks(checkins, todayIso);
        const weekCount = checkins.filter((dt) => weekSet.has(dt)).length;

        const cellsHtml = days
          .map((day) => {
            const checked = checkinSet.has(day.iso);
            return `
              <td class="habit-day-cell">
                <button
                  type="button"
                  class="habit-day-btn ${checked ? 'checked' : ''} ${day.isToday ? 'is-today' : ''}"
                  style="--habit-accent:${escapeHtml(color)};"
                  data-id="${escapeHtml(item.id)}"
                  data-date="${escapeHtml(day.iso)}"
                  aria-pressed="${checked ? 'true' : 'false'}"
                  aria-label="${escapeHtml(item.title)} on ${escapeHtml(day.iso)}"
                  title="${escapeHtml(day.iso)}"
                >${checked ? '✓' : '·'}</button>
              </td>
            `;
          })
          .join('');

        return `
          <tr class="habit-row ${isPaused ? 'is-paused' : ''}" data-id="${escapeHtml(item.id)}">
            <td class="habit-col-info">
              <div class="habit-title-row">
                <span class="habit-color-dot" style="background:${escapeHtml(color)};"></span>
                <strong>${escapeHtml(item.title)}</strong>
                <span class="badge">${escapeHtml(freq)}</span>
                ${isPaused ? '<span class="badge badge-sidelined">paused</span>' : ''}
              </div>
              ${
                d.notes
                  ? `<div class="muted" style="font-size:12px;margin-top:3px;white-space:pre-wrap;">${escapeHtml(d.notes)}</div>`
                  : ''
              }
              <div class="habit-metrics-row">
                <span title="Current streak">🔥 ${current}d</span>
                <span title="Best streak">Best ${best}d</span>
                <span title="Check-ins this week (${weekCount} of ${target})">${weekCount} / ${target} wk</span>
              </div>
            </td>
            ${cellsHtml}
            <td class="habit-col-actions">
              <div class="pms-inline-row" style="justify-content:flex-end;">
                <button type="button" class="btn btn-secondary btn-sm habit-toggle-status" data-id="${escapeHtml(item.id)}" style="min-height:32px;">
                  ${isPaused ? 'Resume' : 'Pause'}
                </button>
                <button type="button" class="btn btn-secondary btn-sm habit-edit-btn" data-id="${escapeHtml(item.id)}" style="min-height:32px;">Edit</button>
                <button type="button" class="btn btn-danger btn-sm habit-del-btn" data-id="${escapeHtml(item.id)}" style="min-height:32px;">Delete</button>
              </div>
              <small class="muted" style="display:block;margin-top:4px;">${escapeHtml(formatRelative(item.updated_at) || '')}</small>
            </td>
          </tr>
        `;
      })
      .join('');

    const filterCounts = {
      all: items.length,
      active: activeItems.length,
      paused: pausedItems.length,
    };

    const filterPills = STATUS_FILTERS.map(
      (st) => `
        <button type="button" class="pill ${statusFilter === st ? 'active' : ''}" data-filter="${escapeHtml(st)}">
          ${escapeHtml(st.charAt(0).toUpperCase() + st.slice(1))} (${filterCounts[st] || 0})
        </button>
      `
    ).join('');

    container.innerHTML = `
      <div class="card habits-shell">
        <div class="habits-topbar">
          <div class="habits-summary">
            <span class="habits-stat-chip">
              <span>Active</span>
              <strong>${activeItems.length}</strong>
            </span>
            <span class="habits-stat-chip">
              <span>Today</span>
              <strong>${doneTodayCount} / ${activeItems.length}</strong>
              <span class="muted">(${todayPct}%)</span>
            </span>
            <div class="pill-bar" role="group" aria-label="Filter habits by status">
              ${filterPills}
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="habit-add-btn" style="min-height:34px;">+ New Habit</button>
        </div>

        ${
          filtered.length
            ? `<div class="habit-grid-wrap">
                <table class="habit-grid">
                  <thead>
                    <tr>
                      <th class="habit-col-info">Habit &amp; Streaks</th>
                      ${dayHeadersHtml}
                      <th class="habit-col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>`
            : `<div class="empty-state">
                <h4>${items.length ? 'No habits match this filter' : 'No habits tracked yet'}</h4>
                <p>${
                  items.length
                    ? 'Try switching the status filter above.'
                    : 'Build daily or weekly momentum with a 14-day streak grid. Click + New Habit to start.'
                }</p>
              </div>`
        }
      </div>
    `;

    container.querySelector('#habit-add-btn')?.addEventListener('click', () => {
      openHabitModal(null, { project, api, store, onSaved: load });
    });

    container.querySelectorAll('.pill[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.filter || 'all';
        draw();
      });
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.habit-day-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        const dateStr = btn.dataset.date;
        if (!item || !dateStr || !DATE_RE.test(dateStr)) return;

        const prevCheckins = normalizeCheckins(item.data?.checkins);
        const exists = prevCheckins.includes(dateStr);
        const nextCheckins = exists
          ? prevCheckins.filter((d) => d !== dateStr)
          : normalizeCheckins([...prevCheckins, dateStr]);

        const prevData = item.data || {};
        const nextData = { ...prevData, checkins: nextCheckins };
        item.data = nextData;
        btn.disabled = true;

        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'habits',
            item_type: item.item_type || 'habit',
            title: item.title,
            status: item.status || 'active',
            data: nextData,
            position: item.position,
          });
          if (updated) {
            item.data = updated.data || nextData;
            item.updated_at = updated.updated_at || item.updated_at;
          }
          draw();
        } catch (err) {
          item.data = prevData;
          btn.disabled = false;
          notify(store, `Failed to update check-in: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.habit-toggle-status').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item) return;
        const nextStatus = item.status === 'paused' ? 'active' : 'paused';
        btn.disabled = true;
        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'habits',
            item_type: item.item_type || 'habit',
            title: item.title,
            status: nextStatus,
            data: item.data || {},
            position: item.position,
          });
          item.status = updated?.status || nextStatus;
          notify(store, nextStatus === 'paused' ? 'Habit paused' : 'Habit resumed', 'success');
          draw();
        } catch (err) {
          btn.disabled = false;
          notify(store, `Failed to update status: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.habit-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openHabitModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.habit-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete habit "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Habit deleted', 'success');
          await load();
        } catch (err) {
          notify(store, `Delete failed: ${err.message}`, 'error');
        }
      });
    });
  };

  try {
    await load();
  } catch (err) {
    container.innerHTML = `<div class="card empty-state">Failed to load habits: ${escapeHtml(err.message)}</div>`;
  }
}
