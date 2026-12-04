import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STYLE_ID = 'pms-goals-styles';
const HORIZONS = ['quarter', 'semester', 'year', 'life'];
const HORIZON_LABELS = {
  all: 'All',
  quarter: 'Quarter',
  semester: 'Semester',
  year: 'Year',
  life: 'Life',
};
const STATUSES = ['active', 'achieved', 'paused'];
const STATUS_LABELS = {
  all: 'All Statuses',
  active: 'Active',
  achieved: 'Achieved',
  paused: 'Paused',
};

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .goals-shell {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .goals-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .goals-filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .goals-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr));
      gap: 14px;
    }
    .goal-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      transition: border-color 0.15s ease;
    }
    .goal-card:hover {
      border-color: var(--border-strong);
    }
    .goal-card.is-achieved {
      border-color: rgba(34, 197, 94, 0.35);
    }
    .goal-card.is-paused {
      opacity: 0.78;
    }
    .goal-card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .goal-title {
      margin: 0;
      font-size: 15.5px;
      line-height: 1.35;
      word-break: break-word;
    }
    .goal-meta-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
    }
    .goal-why {
      margin: 0;
      padding: 8px 10px;
      border-left: 3px solid var(--accent);
      border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
      background: var(--surface);
      color: var(--text-muted);
      font-size: 12.5px;
      font-style: italic;
      white-space: pre-wrap;
    }
    .goal-progress-wrap {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .goal-progress-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
    .goal-kr-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 8px;
      border-top: 1px solid var(--border);
    }
    .goal-kr-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .goal-kr-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      background: var(--surface);
      border: 1px solid var(--border);
      min-height: 36px;
    }
    .goal-kr-item label {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      cursor: pointer;
      font-size: 13px;
      min-width: 0;
    }
    .goal-kr-item input[type="checkbox"] {
      width: 17px;
      height: 17px;
      accent-color: var(--accent);
      flex-shrink: 0;
      cursor: pointer;
    }
    .goal-kr-text.done {
      text-decoration: line-through;
      color: var(--text-muted);
    }
    .goal-kr-remove {
      background: transparent;
      border: none;
      color: var(--text-faint);
      cursor: pointer;
      padding: 4px 6px;
      border-radius: 4px;
      font-size: 14px;
      line-height: 1;
    }
    .goal-kr-remove:hover {
      color: var(--danger);
      background: var(--danger-bg);
    }
    .goal-kr-add-row {
      display: flex;
      gap: 6px;
      align-items: center;
      margin-top: 2px;
    }
    .goal-card-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: auto;
      padding-top: 8px;
      border-top: 1px solid var(--border);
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

function makeKrId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampProgress(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeKeyResults(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((kr) => kr && typeof kr === 'object' && String(kr.text || '').trim())
    .map((kr) => ({
      id: String(kr.id || makeKrId()),
      text: String(kr.text).trim(),
      done: Boolean(kr.done),
    }));
}

function computeGoalProgress(data) {
  const krs = normalizeKeyResults(data?.key_results);
  if (krs.length > 0) {
    const done = krs.filter((k) => k.done).length;
    return Math.round((done / krs.length) * 100);
  }
  return clampProgress(data?.progress);
}

function formatCountdown(targetDate) {
  if (!targetDate) return { label: 'No target date', badgeClass: 'badge-idle' };
  const raw = String(targetDate).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  let target;
  if (match) {
    target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  } else {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return { label: raw, badgeClass: 'badge-idle' };
    target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target.getTime() - today.getTime()) / 86400000);

  if (days < 0) return { label: `${Math.abs(days)}d overdue`, badgeClass: 'badge-blocked' };
  if (days === 0) return { label: 'Due today', badgeClass: 'badge-in_review' };
  if (days === 1) return { label: '1d left', badgeClass: 'badge-in_review' };
  if (days <= 14) return { label: `${days}d left`, badgeClass: 'badge-working' };
  return { label: `${days}d left`, badgeClass: 'badge-idle' };
}

function openGoalModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const horizon = HORIZONS.includes(data.horizon) ? data.horizon : 'quarter';
  const status = STATUSES.includes(existing?.status) ? existing.status : 'active';
  const krs = normalizeKeyResults(data.key_results);
  const progress = computeGoalProgress(data);

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Goal' : 'Add Goal'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Goal' : 'Add Goal'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close" aria-label="Close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="goal-form">
        <div class="form-grid pms-form-grid">
          <div class="field pms-form-group" style="grid-column: 1 / -1;">
            <label class="field-label" for="goal-title">Goal Title</label>
            <input id="goal-title" class="input" name="title" type="text" required placeholder="Defend Master's Thesis with Distinction" value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="goal-horizon">Horizon</label>
            <select id="goal-horizon" class="select" name="horizon">
              ${HORIZONS.map((h) => `<option value="${escapeHtml(h)}" ${h === horizon ? 'selected' : ''}>${escapeHtml(HORIZON_LABELS[h])}</option>`).join('')}
            </select>
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="goal-status">Status</label>
            <select id="goal-status" class="select" name="status">
              ${STATUSES.map((s) => `<option value="${escapeHtml(s)}" ${s === status ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s])}</option>`).join('')}
            </select>
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="goal-date">Target Date</label>
            <input id="goal-date" class="input" name="target_date" type="date" value="${escapeHtml(data.target_date || '')}" />
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="goal-progress">Progress %</label>
            <input id="goal-progress" class="input" name="progress" type="number" min="0" max="100" value="${escapeHtml(String(progress))}" ${krs.length ? 'disabled' : ''} />
            ${krs.length ? '<small class="muted">Auto-calculated from key results</small>' : ''}
          </div>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="goal-why">Why It Matters</label>
          <textarea id="goal-why" class="textarea" name="why" rows="3" placeholder="Motivation, impact, or personal anchor...">${escapeHtml(data.why || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="goal-save-btn">${existing ? 'Save Goal' : 'Add Goal'}</button>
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

  const form = root.querySelector('#goal-form');
  const saveBtn = root.querySelector('#goal-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const chosenHorizon = HORIZONS.includes(form.elements.horizon.value) ? form.elements.horizon.value : 'quarter';
    const chosenStatus = STATUSES.includes(form.elements.status.value) ? form.elements.status.value : 'active';
    const manualProgress = krs.length ? progress : clampProgress(form.elements.progress.value);

    const nextData = {
      ...(existing?.data || {}),
      horizon: chosenHorizon,
      target_date: form.elements.target_date.value.trim(),
      progress: manualProgress,
      why: form.elements.why.value.trim(),
      key_results: krs,
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'goals',
        item_type: existing?.item_type || 'goal',
        title,
        status: chosenStatus,
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Goal updated' : 'Goal added', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save goal: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });

  root.querySelector('#goal-title')?.focus();
}

export async function render(container, ctx) {
  ensureStyles();
  const { project, api, store } = ctx;
  let items = [];
  let horizonFilter = 'all';
  let statusFilter = 'all';

  const load = async () => {
    items = await api.listModuleItems(project.id, 'goals');
    draw();
  };

  const persistGoal = async (item, nextStatus, nextData) => {
    const updated = await api.upsertModuleItem({
      id: item.id,
      project_id: project.id,
      module_id: 'goals',
      item_type: item.item_type || 'goal',
      title: item.title,
      status: nextStatus,
      data: nextData,
      position: item.position,
    });
    if (updated) {
      item.status = updated.status || nextStatus;
      item.data = updated.data || nextData;
      item.updated_at = updated.updated_at || item.updated_at;
    } else {
      item.status = nextStatus;
      item.data = nextData;
    }
  };

  const draw = () => {
    const horizonCounts = { all: items.length };
    for (const h of HORIZONS) horizonCounts[h] = 0;
    for (const item of items) {
      const h = HORIZONS.includes(item.data?.horizon) ? item.data.horizon : 'quarter';
      horizonCounts[h] = (horizonCounts[h] || 0) + 1;
    }

    const filtered = items.filter((item) => {
      const h = HORIZONS.includes(item.data?.horizon) ? item.data.horizon : 'quarter';
      const st = STATUSES.includes(item.status) ? item.status : 'active';
      const matchHorizon = horizonFilter === 'all' || h === horizonFilter;
      const matchStatus = statusFilter === 'all' || st === statusFilter;
      return matchHorizon && matchStatus;
    });

    const horizonPillsHtml = ['all', ...HORIZONS]
      .map(
        (h) => `
          <button type="button" class="pill ${horizonFilter === h ? 'active' : ''}" data-horizon="${escapeHtml(h)}">
            ${escapeHtml(HORIZON_LABELS[h])} (${horizonCounts[h] || 0})
          </button>
        `
      )
      .join('');

    const cardsHtml = filtered
      .map((item) => {
        const d = item.data || {};
        const horizon = HORIZONS.includes(d.horizon) ? d.horizon : 'quarter';
        const status = STATUSES.includes(item.status) ? item.status : 'active';
        const krs = normalizeKeyResults(d.key_results);
        const progress = computeGoalProgress(d);
        const countdown = formatCountdown(d.target_date);
        const doneCount = krs.filter((k) => k.done).length;

        const krHtml = krs.length
          ? `<div class="goal-kr-list">
              ${krs
                .map(
                  (kr) => `
                    <div class="goal-kr-item">
                      <label>
                        <input
                          type="checkbox"
                          class="goal-kr-check"
                          data-goal-id="${escapeHtml(item.id)}"
                          data-kr-id="${escapeHtml(kr.id)}"
                          ${kr.done ? 'checked' : ''}
                        />
                        <span class="goal-kr-text ${kr.done ? 'done' : ''}">${escapeHtml(kr.text)}</span>
                      </label>
                      <button
                        type="button"
                        class="goal-kr-remove"
                        data-goal-id="${escapeHtml(item.id)}"
                        data-kr-id="${escapeHtml(kr.id)}"
                        aria-label="Remove key result"
                        title="Remove key result"
                      >&times;</button>
                    </div>
                  `
                )
                .join('')}
            </div>`
          : `<div class="muted" style="font-size:12px;">No key results yet. Add measurable steps below.</div>`;

        return `
          <article class="goal-card ${status === 'achieved' ? 'is-achieved' : ''} ${status === 'paused' ? 'is-paused' : ''}" data-id="${escapeHtml(item.id)}">
            <div class="goal-card-head">
              <div style="min-width:0;flex:1;">
                <h4 class="goal-title">${escapeHtml(item.title)}</h4>
                <div class="goal-meta-row">
                  <span class="badge">${escapeHtml(HORIZON_LABELS[horizon])}</span>
                  <span class="badge ${escapeHtml(countdown.badgeClass)}" title="${escapeHtml(d.target_date ? formatDate(d.target_date) : 'No target date')}">
                    ${escapeHtml(countdown.label)}
                  </span>
                  ${d.target_date ? `<small class="muted">${escapeHtml(formatDate(d.target_date))}</small>` : ''}
                </div>
              </div>
              <select class="select goal-status-select" data-id="${escapeHtml(item.id)}" aria-label="Goal status" style="width:auto;min-width:108px;padding:5px 8px;font-size:12.5px;">
                ${STATUSES.map((s) => `<option value="${escapeHtml(s)}" ${s === status ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s])}</option>`).join('')}
              </select>
            </div>

            ${d.why ? `<blockquote class="goal-why">${escapeHtml(d.why)}</blockquote>` : ''}

            <div class="goal-progress-wrap">
              <div class="goal-progress-head">
                <span class="muted">${krs.length ? `Key Results (${doneCount}/${krs.length})` : 'Progress'}</span>
                <strong>${progress}%</strong>
              </div>
              <div class="progress-bar">
                <div class="progress-fill" style="width:${progress}%;"></div>
              </div>
            </div>

            <div class="goal-kr-section">
              ${krHtml}
              <div class="goal-kr-add-row">
                <input
                  type="text"
                  class="input goal-kr-input"
                  data-goal-id="${escapeHtml(item.id)}"
                  placeholder="+ Add key result..."
                  aria-label="Add key result"
                  style="min-height:34px;font-size:12.5px;"
                />
                <button type="button" class="btn btn-secondary btn-sm goal-kr-add-btn" data-goal-id="${escapeHtml(item.id)}" style="min-height:34px;">Add</button>
              </div>
            </div>

            <div class="goal-card-footer">
              <small class="muted" title="${escapeHtml(formatDate(item.updated_at) || '')}">Updated ${escapeHtml(formatRelative(item.updated_at) || '')}</small>
              <div class="pms-inline-row">
                <button type="button" class="btn btn-secondary btn-sm goal-edit-btn" data-id="${escapeHtml(item.id)}" style="min-height:32px;">Edit</button>
                <button type="button" class="btn btn-danger btn-sm goal-del-btn" data-id="${escapeHtml(item.id)}" style="min-height:32px;">Delete</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card goals-shell">
        <div class="goals-topbar">
          <div class="goals-filters">
            <div class="pill-bar" role="group" aria-label="Filter goals by horizon">
              ${horizonPillsHtml}
            </div>
            <select class="select" id="goal-status-filter" aria-label="Filter goals by status" style="width:auto;min-width:130px;padding:6px 10px;">
              ${['all', ...STATUSES].map((s) => `<option value="${escapeHtml(s)}" ${s === statusFilter ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s])}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="goal-add-btn" style="min-height:34px;">+ Add Goal</button>
        </div>

        ${
          filtered.length
            ? `<div class="goals-grid">${cardsHtml}</div>`
            : `<div class="empty-state">
                <h4>${items.length ? 'No goals match these filters' : 'No goals defined yet'}</h4>
                <p>${
                  items.length
                    ? 'Try choosing another horizon or status filter.'
                    : 'Set Quarter, Semester, Year, or Life goals with interactive key results. Click + Add Goal to begin.'
                }</p>
              </div>`
        }
      </div>
    `;

    container.querySelector('#goal-add-btn')?.addEventListener('click', () => {
      openGoalModal(null, { project, api, store, onSaved: load });
    });

    container.querySelectorAll('.pill[data-horizon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        horizonFilter = btn.dataset.horizon || 'all';
        draw();
      });
    });

    container.querySelector('#goal-status-filter')?.addEventListener('change', (e) => {
      statusFilter = e.target.value || 'all';
      draw();
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.goal-status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = itemById.get(sel.dataset.id);
        if (!item) return;
        const prev = item.status;
        try {
          await persistGoal(item, sel.value, item.data || {});
          notify(store, `Goal marked ${STATUS_LABELS[item.status] || item.status}`, 'success');
          draw();
        } catch (err) {
          sel.value = prev;
          notify(store, `Status update failed: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.goal-kr-check').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const item = itemById.get(cb.dataset.goalId);
        const krId = cb.dataset.krId;
        if (!item || !krId) return;

        const prevData = item.data || {};
        const prevKrs = normalizeKeyResults(prevData.key_results);
        const nextKrs = prevKrs.map((kr) => (kr.id === krId ? { ...kr, done: cb.checked } : kr));
        const nextProgress = Math.round((nextKrs.filter((k) => k.done).length / nextKrs.length) * 100);
        const nextData = { ...prevData, key_results: nextKrs, progress: nextProgress };

        cb.disabled = true;
        try {
          await persistGoal(item, item.status || 'active', nextData);
          draw();
        } catch (err) {
          item.data = prevData;
          cb.checked = !cb.checked;
          cb.disabled = false;
          notify(store, `Failed to update key result: ${err.message}`, 'error');
        }
      });
    });

    const addKeyResult = async (goalId, inputEl) => {
      const item = itemById.get(goalId);
      const text = inputEl?.value.trim();
      if (!item || !text) return;

      const prevData = item.data || {};
      const prevKrs = normalizeKeyResults(prevData.key_results);
      const nextKrs = [...prevKrs, { id: makeKrId(), text, done: false }];
      const nextProgress = Math.round((nextKrs.filter((k) => k.done).length / nextKrs.length) * 100);
      const nextData = { ...prevData, key_results: nextKrs, progress: nextProgress };

      inputEl.disabled = true;
      try {
        await persistGoal(item, item.status || 'active', nextData);
        draw();
        const nextInput = container.querySelector(`.goal-kr-input[data-goal-id="${CSS.escape(goalId)}"]`);
        nextInput?.focus();
      } catch (err) {
        item.data = prevData;
        inputEl.disabled = false;
        notify(store, `Failed to add key result: ${err.message}`, 'error');
      }
    };

    container.querySelectorAll('.goal-kr-input').forEach((input) => {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addKeyResult(input.dataset.goalId, input);
        }
      });
    });

    container.querySelectorAll('.goal-kr-add-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const goalId = btn.dataset.goalId;
        const input = container.querySelector(`.goal-kr-input[data-goal-id="${CSS.escape(goalId)}"]`);
        addKeyResult(goalId, input);
      });
    });

    container.querySelectorAll('.goal-kr-remove').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.goalId);
        const krId = btn.dataset.krId;
        if (!item || !krId) return;

        const prevData = item.data || {};
        const prevKrs = normalizeKeyResults(prevData.key_results);
        const nextKrs = prevKrs.filter((kr) => kr.id !== krId);
        const nextProgress =
          nextKrs.length > 0
            ? Math.round((nextKrs.filter((k) => k.done).length / nextKrs.length) * 100)
            : clampProgress(prevData.progress);
        const nextData = { ...prevData, key_results: nextKrs, progress: nextProgress };

        btn.disabled = true;
        try {
          await persistGoal(item, item.status || 'active', nextData);
          draw();
        } catch (err) {
          item.data = prevData;
          btn.disabled = false;
          notify(store, `Failed to remove key result: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.goal-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openGoalModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.goal-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete goal "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Goal deleted', 'success');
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
    container.innerHTML = `<div class="card empty-state">Failed to load goals: ${escapeHtml(err.message)}</div>`;
  }
}
