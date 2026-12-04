import { escapeHtml, formatRelative, formatDate } from '../core/store.js';
import { openTaskDrawer } from '../core/drawer.js';

const FIBONACCI_POINTS = [1, 2, 3, 5, 8, 13];
const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
const DEFAULT_COLUMNS = ['backlog', 'todo', 'in_progress', 'in_review', 'done'];
const MODAL_ATTR = 'sprints';

function injectSprintsStyles() {
  if (document.getElementById('pms-sprints-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-sprints-styles';
  style.textContent = `
    :where(.module-sprints) { display: flex; flex-direction: column; gap: 16px; }
    :where(.kpi-strip) {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 1120px) {
      :where(.kpi-strip) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 720px) {
      :where(.kpi-strip) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 480px) {
      :where(.kpi-strip) { grid-template-columns: 1fr; }
    }
    :where(.kpi-card) {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 13px 15px;
      box-shadow: var(--shadow-sm);
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    :where(.kpi-card.kpi-danger) {
      border-color: rgba(239, 68, 68, 0.45);
      background: color-mix(in srgb, var(--danger, #ef4444) 7%, var(--surface));
    }
    :where(.kpi-label) {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-faint);
    }
    :where(.kpi-value) {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--text);
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    :where(.kpi-card.kpi-danger .kpi-value) { color: var(--danger); }
    :where(.kpi-sub) {
      font-size: 12px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    :where(.chart-legend) {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    :where(.chart-legend-item) {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    :where(.chart-swatch) {
      width: 12px;
      height: 3px;
      border-radius: 2px;
      display: inline-block;
    }
    :where(.sprint-task-list) {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    :where(.sprint-task-row) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      transition: border-color 0.14s, background 0.14s;
    }
    :where(.sprint-task-row:hover) {
      border-color: var(--border-strong);
      background: var(--surface-hover);
    }
    :where(.sprint-task-main) {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 180px;
      flex: 1;
    }
    :where(.sprint-task-title) {
      background: none;
      border: none;
      padding: 0;
      margin: 0;
      color: var(--text);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }
    :where(.sprint-task-title:hover) {
      color: var(--accent-hover);
      text-decoration: underline;
    }
    :where(.sprint-task-title.is-done) {
      text-decoration: line-through;
      color: var(--text-muted);
    }
    :where(.sprint-task-actions) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    :where(.fib-group) {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg-elevated);
    }
    :where(.fib-btn) {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      padding: 2px 5px;
      border-radius: 4px;
      cursor: pointer;
      line-height: 1.3;
      transition: background 0.12s, color 0.12s;
    }
    :where(.fib-btn:hover) {
      background: var(--surface-hover);
      color: var(--text);
    }
    :where(.fib-btn.active) {
      background: var(--accent);
      color: var(--accent-contrast);
    }
    :where(.retro-grid) {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 820px) {
      :where(.retro-grid) { grid-template-columns: 1fr; }
    }
    :where(.retro-col) {
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    :where(.retro-col-title) {
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    :where(.retro-col-body) {
      font-size: 13px;
      white-space: pre-wrap;
      color: var(--text);
      line-height: 1.45;
    }
    :where(.sprint-collapse-card) {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      overflow: hidden;
    }
    :where(.sprint-collapse-header) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 16px;
      cursor: pointer;
      user-select: none;
      background: var(--surface);
    }
    :where(.sprint-collapse-header:hover) {
      background: var(--surface-hover);
    }
    :where(.sprint-collapse-body) {
      padding: 14px 16px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
  `;
  document.head.appendChild(style);
}

function notify(store, message, kind = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, kind);
  }
}

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatHours(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) {
    return '—';
  }
  const h = Number(hours);
  if (h < 24) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

function formatShortDate(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso).trim());
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
  }
  return formatDate(iso);
}

function formatDateRange(startDate, endDate) {
  if (!startDate && !endDate) return 'No dates set';
  if (startDate && endDate) return `${formatDate(startDate)} → ${formatDate(endDate)}`;
  if (startDate) return `Starts ${formatDate(startDate)}`;
  return `Ends ${formatDate(endDate)}`;
}

function getDaysRemainingLabel(endDate) {
  if (!endDate) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(endDate).trim());
  if (!m) return null;
  const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((end.getTime() - today.getTime()) / 86400000);
  if (diff < 0) return { text: `${Math.abs(diff)}d overdue`, overdue: true };
  if (diff === 0) return { text: 'Ends today', overdue: false };
  if (diff === 1) return { text: '1d left', overdue: false };
  return { text: `${diff}d left`, overdue: false };
}

function sumPoints(taskList) {
  return taskList.reduce((acc, t) => acc + (Number.isFinite(Number(t.story_points)) ? Number(t.story_points) : 0), 0);
}

function getChecklistStats(task) {
  const list = Array.isArray(task?.checklist) ? task.checklist : [];
  if (list.length === 0) return null;
  const done = list.filter((c) => Boolean(c?.done)).length;
  return { done, total: list.length };
}

function truncateLabel(text, maxLen = 11) {
  const s = String(text || '');
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function closeActiveModal() {
  const existing = document.querySelector(`[data-pms-modal="${MODAL_ATTR}"]`);
  if (existing) existing.remove();
}

function renderBurndownSvg(burndown, activeSprint) {
  if (!activeSprint) {
    return `
      <div class="empty-state" style="padding:24px 16px;">
        <p style="margin:0;">Start a sprint to track daily ideal vs. actual burndown.</p>
      </div>
    `;
  }

  const points = Array.isArray(burndown) ? burndown : [];
  if (points.length === 0) {
    return `
      <div class="empty-state" style="padding:24px 16px;">
        <p style="margin:0;">Add start/end dates and estimated tasks to view the burndown chart.</p>
      </div>
    `;
  }

  const W = 460;
  const H = 190;
  const left = 40;
  const right = 16;
  const top = 14;
  const bottom = 28;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  let rawMax = 0;
  for (const pt of points) {
    const ideal = Number(pt.ideal_remaining) || 0;
    const actual = Number(pt.actual_remaining);
    if (ideal > rawMax) rawMax = ideal;
    if (Number.isFinite(actual) && actual >= 0 && actual > rawMax) rawMax = actual;
  }
  const yMax = Math.max(5, Math.ceil(rawMax / 5) * 5);

  const xFor = (idx) => {
    if (points.length <= 1) return left + plotW / 2;
    return left + (idx / (points.length - 1)) * plotW;
  };
  const yFor = (val) => top + plotH - (Math.max(0, val) / yMax) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = Math.round(yMax * frac);
    const y = yFor(val);
    return `
      <line x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />
      <text x="${left - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-faint)" font-size="10" font-family="var(--font-mono)">${val}</text>
    `;
  }).join('');

  const idealCoords = points.map((pt, idx) => `${xFor(idx).toFixed(1)},${yFor(Number(pt.ideal_remaining) || 0).toFixed(1)}`);
  const idealLine = `<polyline points="${idealCoords.join(' ')}" fill="none" stroke="var(--text-faint)" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.85" />`;

  const actualPts = [];
  for (let i = 0; i < points.length; i += 1) {
    const rawActual = points[i].actual_remaining;
    if (rawActual === null || rawActual === undefined) break;
    const val = Number(rawActual);
    if (!Number.isFinite(val) || val < 0) break;
    actualPts.push({
      x: xFor(i),
      y: yFor(val),
      val,
      ideal: Number(points[i].ideal_remaining) || 0,
      date: points[i].date,
    });
  }

  let actualSvg = '';
  if (actualPts.length > 0) {
    const lineCoords = actualPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const first = actualPts[0];
    const last = actualPts[actualPts.length - 1];
    const baseY = yFor(0).toFixed(1);
    const areaPath = `M ${first.x.toFixed(1)},${baseY} L ${actualPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')} L ${last.x.toFixed(1)},${baseY} Z`;

    actualSvg = `
      <path d="${areaPath}" fill="var(--accent)" opacity="0.10" />
      ${actualPts.length > 1 ? `<polyline points="${lineCoords}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />` : ''}
      ${actualPts
        .map(
          (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5">
            <title>${escapeHtml(formatShortDate(p.date) || p.date)}: ${escapeHtml(String(p.val))} pts remaining (Ideal: ${escapeHtml(p.ideal.toFixed(1))} pts)</title>
          </circle>
        `
        )
        .join('')}
    `;
  }

  const labelIndices = points.length <= 2
    ? points.map((_, i) => i)
    : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  const uniqueLabelIndices = Array.from(new Set(labelIndices));

  const xLabels = uniqueLabelIndices.map((idx) => {
    const x = xFor(idx);
    const anchor = idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle';
    const label = formatShortDate(points[idx].date) || points[idx].date;
    return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--text-faint)" font-size="10">${escapeHtml(label)}</text>`;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Sprint burndown chart">
      ${yTicks}
      <line x1="${left}" y1="${top}" x2="${left}" y2="${top + plotH}" stroke="var(--border-strong)" stroke-width="1" />
      <line x1="${left}" y1="${top + plotH}" x2="${W - right}" y2="${top + plotH}" stroke="var(--border-strong)" stroke-width="1" />
      ${idealLine}
      ${actualSvg}
      ${xLabels}
      <text x="10" y="${top + plotH / 2}" text-anchor="middle" transform="rotate(-90 10 ${top + plotH / 2})" fill="var(--text-faint)" font-size="9.5">pts</text>
    </svg>
  `;
}

function renderVelocitySvg(velocity) {
  const entries = Array.isArray(velocity) ? velocity.slice(-8) : [];
  if (entries.length === 0) {
    return `
      <div class="empty-state" style="padding:24px 16px;">
        <p style="margin:0;">Complete sprints to build your team velocity history.</p>
      </div>
    `;
  }

  const W = 460;
  const H = 190;
  const left = 38;
  const right = 14;
  const top = 18;
  const bottom = 30;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  let rawMax = 0;
  for (const e of entries) {
    rawMax = Math.max(rawMax, Number(e.committed_points) || 0, Number(e.completed_points) || 0);
  }
  const yMax = Math.max(5, Math.ceil(rawMax / 5) * 5);
  const yFor = (val) => top + plotH - (Math.max(0, val) / yMax) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = Math.round(yMax * frac);
    const y = yFor(val);
    return `
      <line x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />
      <text x="${left - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-faint)" font-size="10" font-family="var(--font-mono)">${val}</text>
    `;
  }).join('');

  const slotW = plotW / entries.length;
  const barW = Math.min(24, Math.max(8, (slotW * 0.64) / 2));
  const barGap = Math.max(3, Math.min(6, barW * 0.25));

  const barsSvg = entries.map((entry, idx) => {
    const committed = Math.max(0, Number(entry.committed_points) || 0);
    const completed = Math.max(0, Number(entry.completed_points) || 0);
    const tasksDone = Number(entry.completed_tasks) || 0;
    const cx = left + slotW * idx + slotW / 2;

    const x1 = cx - barW - barGap / 2;
    const x2 = cx + barGap / 2;
    const y1 = yFor(committed);
    const h1 = Math.max(committed > 0 ? 2 : 0, top + plotH - y1);
    const y2 = yFor(completed);
    const h2 = Math.max(completed > 0 ? 2 : 0, top + plotH - y2);

    const tooltip = `${entry.sprint_name}: ${completed} completed / ${committed} committed pts (${tasksDone} tasks)`;

    return `
      <g>
        <title>${escapeHtml(tooltip)}</title>
        <rect x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${h1.toFixed(1)}" rx="3" fill="var(--border-strong)" opacity="0.7" />
        ${committed > 0 ? `<text x="${(x1 + barW / 2).toFixed(1)}" y="${Math.max(10, y1 - 3).toFixed(1)}" text-anchor="middle" fill="var(--text-faint)" font-size="9.5" font-family="var(--font-mono)">${committed}</text>` : ''}
        <rect x="${x2.toFixed(1)}" y="${y2.toFixed(1)}" width="${barW.toFixed(1)}" height="${h2.toFixed(1)}" rx="3" fill="var(--accent)" />
        ${completed > 0 ? `<text x="${(x2 + barW / 2).toFixed(1)}" y="${Math.max(10, y2 - 3).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="9.5" font-weight="600" font-family="var(--font-mono)">${completed}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="10">${escapeHtml(truncateLabel(entry.sprint_name, entries.length > 5 ? 8 : 12))}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Sprint velocity chart">
      ${yTicks}
      <line x1="${left}" y1="${top}" x2="${left}" y2="${top + plotH}" stroke="var(--border-strong)" stroke-width="1" />
      <line x1="${left}" y1="${top + plotH}" x2="${W - right}" y2="${top + plotH}" stroke="var(--border-strong)" stroke-width="1" />
      ${barsSvg}
    </svg>
  `;
}

export async function render(container, ctx) {
  injectSprintsStyles();
  closeActiveModal();

  const { project, api, store } = ctx;
  const projectColumns = Array.isArray(project?.columns) && project.columns.length > 0
    ? project.columns
    : DEFAULT_COLUMNS;

  let sprints = [];
  let tasks = [];
  let metrics = null;
  let editingActiveGoal = false;
  let editingRetroId = null;
  const expandedCompletedIds = new Set();

  container.innerHTML = `
    <div class="module-sprints">
      <div data-role="sprints-error"></div>
      <div data-role="sprints-content">
        <div class="boot-screen" style="min-height:220px;">
          <div class="boot-spinner"></div>
          <span>Loading sprints &amp; metrics…</span>
        </div>
      </div>
    </div>
  `;

  const rootEl = container.querySelector('.module-sprints');
  const errorEl = rootEl.querySelector('[data-role="sprints-error"]');
  const contentEl = rootEl.querySelector('[data-role="sprints-content"]');

  function showError(err) {
    const msg = err?.message || String(err || 'Request failed');
    errorEl.innerHTML = `
      <div class="card" style="border-color:var(--danger);color:var(--danger);display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span>${escapeHtml(msg)}</span>
        <button type="button" class="btn btn-sm btn-ghost" data-action="dismiss-error">&times;</button>
      </div>
    `;
    notify(store, msg, 'error');
  }

  function clearError() {
    errorEl.innerHTML = '';
  }

  function openTaskInDrawer(taskId) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (typeof openTaskDrawer === 'function') {
      openTaskDrawer(task, {
        ...ctx,
        onSave: reloadAll,
        onSaved: reloadAll,
        onUpdate: reloadAll,
        onUpdated: reloadAll,
        onDelete: reloadAll,
        onChange: reloadAll,
      });
    }
  }

  async function reloadAll() {
    if (!container.isConnected) return;
    clearError();
    const [sprintList, projectMetrics, taskList] = await Promise.all([
      api.listSprints(project.id),
      api.getProjectMetrics(project.id),
      api.listTasks({ project_id: project.id }),
    ]);
    if (!container.isConnected) return;
    sprints = Array.isArray(sprintList) ? sprintList : [];
    metrics = projectMetrics || {};
    tasks = Array.isArray(taskList) ? taskList : [];
    renderView();
  }

  function getPartitionedData() {
    const activeSprint = sprints.find((s) => s.status === 'active') || metrics?.active_sprint || null;
    const plannedSprints = sprints
      .filter((s) => s.status === 'planned')
      .sort((a, b) => String(a.start_date || a.created_at || '').localeCompare(String(b.start_date || b.created_at || '')));
    const completedSprints = sprints
      .filter((s) => s.status === 'completed')
      .sort((a, b) => String(b.end_date || b.updated_at || b.created_at || '').localeCompare(String(a.end_date || a.updated_at || a.created_at || '')));

    const tasksBySprint = new Map();
    for (const t of tasks) {
      if (t.sprint_id) {
        if (!tasksBySprint.has(t.sprint_id)) tasksBySprint.set(t.sprint_id, []);
        tasksBySprint.get(t.sprint_id).push(t);
      }
    }

    const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };
    const backlogTasks = tasks
      .filter((t) => !t.sprint_id && t.status !== 'done')
      .sort((a, b) => {
        const pa = priorityRank[a.priority] ?? 9;
        const pb = priorityRank[b.priority] ?? 9;
        if (pa !== pb) return pa - pb;
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });

    return { activeSprint, plannedSprints, completedSprints, tasksBySprint, backlogTasks };
  }

  function renderKpiStrip(activeSprint, tasksBySprint, backlogTasks) {
    const activeTasks = activeSprint ? (tasksBySprint.get(activeSprint.id) || []) : [];
    const totalTasks = metrics?.active_sprint_total_tasks ?? activeTasks.length;
    const doneTasks = metrics?.active_sprint_done_tasks ?? activeTasks.filter((t) => t.status === 'done').length;
    const totalPts = metrics?.active_sprint_total_points ?? sumPoints(activeTasks);
    const donePts = metrics?.active_sprint_done_points ?? sumPoints(activeTasks.filter((t) => t.status === 'done'));
    const pct = totalPts > 0
      ? Math.round((donePts / totalPts) * 100)
      : totalTasks > 0
        ? Math.round((doneTasks / totalTasks) * 100)
        : 0;

    const backlogCount = metrics?.backlog_tasks ?? backlogTasks.length;
    const backlogPts = metrics?.backlog_points ?? sumPoints(backlogTasks);

    const cycleStr = formatHours(metrics?.avg_cycle_time_hours);
    const leadStr = formatHours(metrics?.avg_lead_time_hours);

    const weeklyTasks = metrics?.weekly_completed_tasks ?? 0;
    const weeklyPts = metrics?.weekly_completed_points ?? 0;

    const blockedCount = metrics?.blocked_tasks ?? tasks.filter((t) => Boolean(t.blocked_reason) && t.status !== 'done').length;
    const wipCounts = metrics?.wip_counts || {};
    const wipLimits = metrics?.wip_limits || project?.wip_limits || {};
    const breaches = [];
    for (const [col, limit] of Object.entries(wipLimits)) {
      const lim = Number(limit);
      const cur = Number(wipCounts[col] || 0);
      if (lim > 0 && cur > lim) {
        breaches.push(`${formatLabel(col)} ${cur}/${lim}`);
      }
    }
    const hasImpediment = blockedCount > 0 || breaches.length > 0;

    return `
      <section class="kpi-strip" aria-label="Agile flow metrics">
        <div class="kpi-card">
          <span class="kpi-label">Active Sprint</span>
          <span class="kpi-value">${activeSprint ? `${escapeHtml(String(donePts))} / ${escapeHtml(String(totalPts))} pts` : 'No active sprint'}</span>
          <span class="kpi-sub">${activeSprint
            ? `${escapeHtml(String(doneTasks))} / ${escapeHtml(String(totalTasks))} tasks (${pct}%)`
            : `${escapeHtml(String(backlogCount))} backlog · ${escapeHtml(String(backlogPts))} pts`}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Avg Cycle Time</span>
          <span class="kpi-value">${escapeHtml(cycleStr)}</span>
          <span class="kpi-sub">In Progress → Done</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Avg Lead Time</span>
          <span class="kpi-value">${escapeHtml(leadStr)}</span>
          <span class="kpi-sub">Created → Done</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Weekly Throughput</span>
          <span class="kpi-value">${escapeHtml(String(weeklyTasks))} tasks · ${escapeHtml(String(weeklyPts))} pts</span>
          <span class="kpi-sub">Completed in last 7 days</span>
        </div>
        <div class="kpi-card ${hasImpediment ? 'kpi-danger' : ''}">
          <span class="kpi-label">Impediments / WIP</span>
          <span class="kpi-value">${escapeHtml(String(blockedCount))} blocked · ${escapeHtml(String(breaches.length))} WIP</span>
          <span class="kpi-sub">${breaches.length > 0
            ? `Breach: ${escapeHtml(breaches.join(', '))}`
            : blockedCount > 0
              ? 'Blocked tasks need attention'
              : 'Within WIP limits'}</span>
        </div>
      </section>
    `;
  }

  function renderCharts(activeSprint) {
    return `
      <section class="grid grid-2" aria-label="Sprint charts">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Sprint Burndown</h3>
            <div class="chart-legend">
              <span class="chart-legend-item"><span class="chart-swatch" style="border-top:2px dashed var(--text-faint);height:0;"></span>Ideal</span>
              <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent);"></span>Actual</span>
            </div>
          </div>
          ${renderBurndownSvg(metrics?.burndown, activeSprint)}
        </div>
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Team Velocity</h3>
            <div class="chart-legend">
              <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--border-strong);"></span>Committed</span>
              <span class="chart-legend-item"><span class="chart-swatch" style="background:var(--accent);"></span>Completed</span>
            </div>
          </div>
          ${renderVelocitySvg(metrics?.velocity)}
        </div>
      </section>
    `;
  }

  function renderSprintTaskRow(task, options = {}) {
    const checklist = getChecklistStats(task);
    const pts = task.story_points;
    const isDone = task.status === 'done';
    const showStatusSelect = options.showStatusSelect === true;

    return `
      <div class="sprint-task-row" data-task-id="${escapeHtml(task.id)}">
        <div class="sprint-task-main">
          <span class="badge priority-${escapeHtml(task.priority || 'medium')}">${escapeHtml(formatLabel(task.priority || 'medium'))}</span>
          <button
            type="button"
            class="sprint-task-title ${isDone ? 'is-done' : ''}"
            data-action="open-task"
            data-id="${escapeHtml(task.id)}"
            title="${escapeHtml(task.title)}"
          >${escapeHtml(task.title)}</button>
          ${task.blocked_reason ? `<span class="badge badge-blocked" title="${escapeHtml(task.blocked_reason)}">Blocked</span>` : ''}
          ${checklist ? `<span class="badge" title="Checklist progress">&#10003; ${checklist.done}/${checklist.total}</span>` : ''}
          ${task.claimed_by_agent ? `<span class="badge badge-working" title="Claimed by agent">${escapeHtml(task.claimed_by_agent)}</span>` : ''}
        </div>
        <div class="sprint-task-actions">
          ${showStatusSelect
            ? `<select class="select" data-action="task-status" data-id="${escapeHtml(task.id)}" aria-label="Task status" style="width:auto;padding:3px 7px;font-size:11.5px;">
                ${projectColumns.map((col) => `<option value="${escapeHtml(col)}" ${col === task.status ? 'selected' : ''}>${escapeHtml(formatLabel(col))}</option>`).join('')}
               </select>`
            : `<span class="badge">${escapeHtml(formatLabel(task.status || 'todo'))}</span>`
          }
          <span class="badge mono" title="Story points">${pts !== null && pts !== undefined ? `${escapeHtml(String(pts))} pts` : '— pts'}</span>
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            data-action="remove-from-sprint"
            data-id="${escapeHtml(task.id)}"
            title="Move back to Product Backlog"
          >Remove to Backlog</button>
        </div>
      </div>
    `;
  }

  function renderActiveSprintPanel(activeSprint, plannedSprints, tasksBySprint) {
    if (!activeSprint) {
      return `
        <section class="card" aria-label="Active sprint">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
            <div>
              <h3 class="card-title" style="margin-bottom:3px;">No Active Sprint</h3>
              <p class="text-muted" style="margin:0;font-size:13px;">
                ${plannedSprints.length > 0
                  ? 'Start a planned sprint below or groom your backlog to kick off your next iteration.'
                  : 'Plan a sprint and assign backlog items to begin tracking burndown and velocity.'}
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${plannedSprints.length > 0
                ? `<button type="button" class="btn btn-primary" data-action="start-sprint" data-id="${escapeHtml(plannedSprints[0].id)}">Start "${escapeHtml(plannedSprints[0].name)}"</button>`
                : ''
              }
              <button type="button" class="btn ${plannedSprints.length > 0 ? 'btn-secondary' : 'btn-primary'}" data-action="open-plan-sprint">+ Plan Sprint</button>
            </div>
          </div>
        </section>
      `;
    }

    const sprintTasks = (tasksBySprint.get(activeSprint.id) || []).slice().sort((a, b) => {
      if ((a.status === 'done') !== (b.status === 'done')) return a.status === 'done' ? 1 : -1;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    const totalTasks = sprintTasks.length;
    const doneTasks = sprintTasks.filter((t) => t.status === 'done').length;
    const totalPts = sumPoints(sprintTasks);
    const donePts = sumPoints(sprintTasks.filter((t) => t.status === 'done'));
    const pct = totalPts > 0
      ? Math.round((donePts / totalPts) * 100)
      : totalTasks > 0
        ? Math.round((doneTasks / totalTasks) * 100)
        : 0;
    const countdown = getDaysRemainingLabel(activeSprint.end_date);

    return `
      <section class="card" aria-label="Active sprint control panel">
        <div class="card-header" style="flex-wrap:wrap;align-items:flex-start;">
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px;">
              <span class="badge badge-active">Active Sprint</span>
              <h3 class="card-title" style="font-size:17px;">${escapeHtml(activeSprint.name)}</h3>
              <span class="text-muted" style="font-size:12px;">${escapeHtml(formatDateRange(activeSprint.start_date, activeSprint.end_date))}</span>
              ${countdown ? `<span class="badge ${countdown.overdue ? 'badge-blocked' : ''}">${escapeHtml(countdown.text)}</span>` : ''}
            </div>

            ${editingActiveGoal
              ? `
                <form data-role="active-goal-form" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:680px;margin-top:4px;">
                  <input class="input" name="goal" value="${escapeHtml(activeSprint.goal || '')}" placeholder="Sprint goal…" style="flex:1;min-width:220px;" />
                  <button type="submit" class="btn btn-sm btn-primary">Save Goal</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="cancel-active-goal">Cancel</button>
                </form>
              `
              : `
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                  <span class="${activeSprint.goal ? '' : 'text-muted'}" style="font-size:13px;">
                    ${activeSprint.goal ? escapeHtml(activeSprint.goal) : 'No sprint goal set'}
                  </span>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="edit-active-goal">Edit Goal</button>
                </div>
              `
            }
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-secondary" data-action="edit-sprint" data-id="${escapeHtml(activeSprint.id)}">Edit Dates</button>
            <button type="button" class="btn btn-primary" data-action="open-complete-sprint" data-id="${escapeHtml(activeSprint.id)}">Complete Sprint &amp; Retro</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;">
            <span class="text-muted">Sprint Progress: <strong style="color:var(--text);">${donePts} / ${totalPts} pts</strong> (${doneTasks} / ${totalTasks} tasks)</span>
            <span class="mono" style="font-weight:600;">${pct}%</span>
          </div>
          <div class="progress-bar">
            <div class="progress-fill" style="width:${pct}%;"></div>
          </div>
        </div>

        ${sprintTasks.length > 0
          ? `<div class="sprint-task-list">${sprintTasks.map((t) => renderSprintTaskRow(t, { showStatusSelect: true })).join('')}</div>`
          : `<div class="empty-state" style="padding:20px;"><p style="margin:0;">No tasks assigned to this sprint yet. Add tasks from the Product Backlog below.</p></div>`
        }
      </section>
    `;
  }

  function renderBacklogColumn(activeSprint, plannedSprints, backlogTasks) {
    const totalPts = sumPoints(backlogTasks);

    return `
      <section class="card" aria-label="Product backlog grooming">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:8px;">
            <h3 class="card-title">Product Backlog</h3>
            <span class="badge">${backlogTasks.length} tasks · ${totalPts} pts</span>
          </div>
        </div>

        <form data-role="quick-backlog-form" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
          <input
            type="text"
            class="input"
            name="title"
            placeholder="+ Add backlog item..."
            style="flex:1;min-width:180px;"
          />
          <select class="select" name="story_points" aria-label="Story points" style="width:auto;min-width:74px;">
            <option value="">Pts —</option>
            ${FIBONACCI_POINTS.map((p) => `<option value="${p}">${p} pts</option>`).join('')}
          </select>
          <select class="select" name="priority" aria-label="Priority" style="width:auto;min-width:96px;">
            ${PRIORITIES.map((pr) => `<option value="${pr}" ${pr === 'medium' ? 'selected' : ''}>${formatLabel(pr)}</option>`).join('')}
          </select>
          <button type="submit" class="btn btn-primary btn-sm">Add</button>
        </form>

        ${backlogTasks.length > 0
          ? `<div class="sprint-task-list">
              ${backlogTasks.map((task) => {
                const checklist = getChecklistStats(task);
                const curPts = task.story_points;
                return `
                  <div class="sprint-task-row" data-task-id="${escapeHtml(task.id)}">
                    <div class="sprint-task-main">
                      <span class="badge priority-${escapeHtml(task.priority || 'medium')}">${escapeHtml(formatLabel(task.priority || 'medium'))}</span>
                      <button
                        type="button"
                        class="sprint-task-title"
                        data-action="open-task"
                        data-id="${escapeHtml(task.id)}"
                        title="${escapeHtml(task.title)}"
                      >${escapeHtml(task.title)}</button>
                      ${task.blocked_reason ? `<span class="badge badge-blocked" title="${escapeHtml(task.blocked_reason)}">Blocked</span>` : ''}
                      ${checklist ? `<span class="badge" title="Checklist">&#10003; ${checklist.done}/${checklist.total}</span>` : ''}
                    </div>
                    <div class="sprint-task-actions">
                      <div class="fib-group" role="group" aria-label="Story points">
                        ${FIBONACCI_POINTS.map((pt) => `
                          <button
                            type="button"
                            class="fib-btn ${Number(curPts) === pt ? 'active' : ''}"
                            data-action="set-points"
                            data-id="${escapeHtml(task.id)}"
                            data-points="${pt}"
                            title="${Number(curPts) === pt ? 'Clear story points' : `Set ${pt} story points`}"
                          >${pt}</button>
                        `).join('')}
                      </div>
                      ${activeSprint
                        ? `<button
                            type="button"
                            class="btn btn-sm btn-secondary"
                            data-action="assign-active-sprint"
                            data-id="${escapeHtml(task.id)}"
                            title="Add to ${escapeHtml(activeSprint.name)}"
                          >+ Active Sprint</button>`
                        : ''
                      }
                      ${plannedSprints.length > 0
                        ? `<select
                            class="select"
                            data-action="assign-sprint-select"
                            data-id="${escapeHtml(task.id)}"
                            aria-label="Move to sprint"
                            style="width:auto;max-width:150px;padding:3px 7px;font-size:11.5px;"
                          >
                            <option value="">Move to sprint…</option>
                            ${activeSprint ? `<option value="${escapeHtml(activeSprint.id)}">${escapeHtml(activeSprint.name)} (Active)</option>` : ''}
                            ${plannedSprints.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
                          </select>`
                        : ''
                      }
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`
          : `<div class="empty-state" style="padding:24px 16px;"><p style="margin:0;">Product backlog is empty. Add items above to groom your upcoming work.</p></div>`
        }
      </section>
    `;
  }

  function renderPlannedSprintsColumn(activeSprint, plannedSprints, tasksBySprint) {
    return `
      <section class="card" aria-label="Planned sprints">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:8px;">
            <h3 class="card-title">Planned Sprints</h3>
            <span class="badge">${plannedSprints.length}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-plan-sprint">+ Plan Sprint</button>
        </div>

        ${plannedSprints.length > 0
          ? `<div style="display:flex;flex-direction:column;gap:12px;">
              ${plannedSprints.map((sprint) => {
                const sTasks = tasksBySprint.get(sprint.id) || [];
                const sPts = sumPoints(sTasks);
                return `
                  <article style="border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;background:var(--bg-subtle);display:flex;flex-direction:column;gap:10px;">
                    <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px;">
                      <div>
                        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
                          <strong style="font-size:14px;">${escapeHtml(sprint.name)}</strong>
                          <span class="badge">${sTasks.length} tasks · ${sPts} pts</span>
                        </div>
                        <div class="text-muted" style="font-size:12px;margin-top:2px;">${escapeHtml(formatDateRange(sprint.start_date, sprint.end_date))}</div>
                        ${sprint.goal ? `<div style="font-size:12.5px;margin-top:4px;color:var(--text-muted);">${escapeHtml(sprint.goal)}</div>` : ''}
                      </div>
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <button
                          type="button"
                          class="btn btn-sm btn-primary"
                          data-action="start-sprint"
                          data-id="${escapeHtml(sprint.id)}"
                          ${activeSprint ? 'disabled title="Complete the active sprint before starting another"' : ''}
                        >Start Sprint</button>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="edit-sprint" data-id="${escapeHtml(sprint.id)}">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger" data-action="delete-sprint" data-id="${escapeHtml(sprint.id)}">Delete</button>
                      </div>
                    </div>

                    ${sTasks.length > 0
                      ? `<div class="sprint-task-list">
                          ${sTasks.map((t) => renderSprintTaskRow(t, { showStatusSelect: false })).join('')}
                        </div>`
                      : `<div class="text-faint" style="font-size:12px;padding:6px 0;">No tasks queued. Assign items from the Product Backlog.</div>`
                    }
                  </article>
                `;
              }).join('')}
            </div>`
          : `<div class="empty-state" style="padding:24px 16px;">
              <p style="margin:0;">No planned sprints yet. Plan upcoming iterations to organize your backlog.</p>
              <button type="button" class="btn btn-primary btn-sm" data-action="open-plan-sprint">+ Plan Sprint</button>
            </div>`
        }
      </section>
    `;
  }

  function renderCompletedArchive(completedSprints) {
    if (completedSprints.length === 0) {
      return `
        <section class="card" aria-label="Completed sprints and retrospectives">
          <div class="card-header">
            <h3 class="card-title">Completed Sprints &amp; Retrospectives</h3>
            <span class="badge">0</span>
          </div>
          <div class="empty-state" style="padding:20px 16px;">
            <p style="margin:0;">Completed sprints and retrospective notes will appear here after you finish your first sprint.</p>
          </div>
        </section>
      `;
    }

    return `
      <section class="card" aria-label="Completed sprints and retrospectives">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:8px;">
            <h3 class="card-title">Completed Sprints &amp; Retrospectives</h3>
            <span class="badge">${completedSprints.length}</span>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          ${completedSprints.map((sprint) => {
            const isOpen = expandedCompletedIds.has(sprint.id);
            const isEditingRetro = editingRetroId === sprint.id;
            const committed = Number(sprint.committed_points) || 0;
            const completed = Number(sprint.completed_points) || 0;
            const hasRetro = Boolean(sprint.retro_went_well || sprint.retro_to_improve || sprint.retro_actions);

            return `
              <article class="sprint-collapse-card" data-sprint-id="${escapeHtml(sprint.id)}">
                <div
                  class="sprint-collapse-header"
                  role="button"
                  tabindex="0"
                  aria-expanded="${isOpen ? 'true' : 'false'}"
                  data-action="toggle-completed"
                  data-id="${escapeHtml(sprint.id)}"
                >
                  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                    <span class="mono" style="font-size:12px;color:var(--text-faint);">${isOpen ? '▾' : '▸'}</span>
                    <strong>${escapeHtml(sprint.name)}</strong>
                    <span class="badge badge-completed">${completed} / ${committed} pts</span>
                    <span class="text-muted" style="font-size:12px;">${escapeHtml(formatDateRange(sprint.start_date, sprint.end_date))}</span>
                    ${hasRetro ? '<span class="badge">Retro saved</span>' : ''}
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      data-action="edit-retro"
                      data-id="${escapeHtml(sprint.id)}"
                    >${isEditingRetro ? 'Editing…' : 'Edit Retro'}</button>
                  </div>
                </div>

                ${isOpen
                  ? `<div class="sprint-collapse-body">
                      ${sprint.goal ? `<div class="text-muted" style="font-size:12.5px;"><strong>Goal:</strong> ${escapeHtml(sprint.goal)}</div>` : ''}
                      ${isEditingRetro
                        ? `
                          <form data-role="retro-edit-form" data-id="${escapeHtml(sprint.id)}" style="display:flex;flex-direction:column;gap:10px;">
                            <div class="retro-grid">
                              <div class="retro-col">
                                <label class="retro-col-title" for="retro-well-${escapeHtml(sprint.id)}">What went well</label>
                                <textarea id="retro-well-${escapeHtml(sprint.id)}" class="textarea" name="retro_went_well" rows="4" placeholder="Wins, smooth handoffs, shipped scope…">${escapeHtml(sprint.retro_went_well || '')}</textarea>
                              </div>
                              <div class="retro-col">
                                <label class="retro-col-title" for="retro-improve-${escapeHtml(sprint.id)}">What to improve</label>
                                <textarea id="retro-improve-${escapeHtml(sprint.id)}" class="textarea" name="retro_to_improve" rows="4" placeholder="Bottlenecks, unclear specs, scope creep…">${escapeHtml(sprint.retro_to_improve || '')}</textarea>
                              </div>
                              <div class="retro-col">
                                <label class="retro-col-title" for="retro-actions-${escapeHtml(sprint.id)}">Action items</label>
                                <textarea id="retro-actions-${escapeHtml(sprint.id)}" class="textarea" name="retro_actions" rows="4" placeholder="Concrete process tweaks for next sprint…">${escapeHtml(sprint.retro_actions || '')}</textarea>
                              </div>
                            </div>
                            <div style="display:flex;justify-content:flex-end;gap:8px;">
                              <button type="button" class="btn btn-sm btn-ghost" data-action="cancel-retro">Cancel</button>
                              <button type="submit" class="btn btn-sm btn-primary">Save Retro</button>
                            </div>
                          </form>
                        `
                        : `
                          <div class="retro-grid">
                            <div class="retro-col">
                              <div class="retro-col-title" style="color:var(--success);">What went well</div>
                              <div class="retro-col-body ${sprint.retro_went_well ? '' : 'text-faint'}">${sprint.retro_went_well ? escapeHtml(sprint.retro_went_well) : 'No notes recorded.'}</div>
                            </div>
                            <div class="retro-col">
                              <div class="retro-col-title" style="color:var(--warning);">What to improve</div>
                              <div class="retro-col-body ${sprint.retro_to_improve ? '' : 'text-faint'}">${sprint.retro_to_improve ? escapeHtml(sprint.retro_to_improve) : 'No notes recorded.'}</div>
                            </div>
                            <div class="retro-col">
                              <div class="retro-col-title" style="color:var(--info);">Action items</div>
                              <div class="retro-col-body ${sprint.retro_actions ? '' : 'text-faint'}">${sprint.retro_actions ? escapeHtml(sprint.retro_actions) : 'No action items recorded.'}</div>
                            </div>
                          </div>
                        `
                      }
                    </div>`
                  : ''
                }
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderView() {
    const { activeSprint, plannedSprints, completedSprints, tasksBySprint, backlogTasks } = getPartitionedData();
    contentEl.innerHTML = `
      ${renderKpiStrip(activeSprint, tasksBySprint, backlogTasks)}
      ${renderCharts(activeSprint)}
      ${renderActiveSprintPanel(activeSprint, plannedSprints, tasksBySprint)}
      <div class="grid grid-2">
        ${renderBacklogColumn(activeSprint, plannedSprints, backlogTasks)}
        ${renderPlannedSprintsColumn(activeSprint, plannedSprints, tasksBySprint)}
      </div>
      ${renderCompletedArchive(completedSprints)}
    `;
  }

  function openSprintModal(existing = null) {
    closeActiveModal();
    const isEdit = Boolean(existing);
    const startVal = existing?.start_date ? String(existing.start_date).slice(0, 10) : '';
    const endVal = existing?.end_date ? String(existing.end_date).slice(0, 10) : '';

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', MODAL_ATTR);
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="sprint-modal-title">
        <div class="modal-header">
          <div>
            <h3 id="sprint-modal-title">${isEdit ? 'Edit Sprint' : 'Plan New Sprint'}</h3>
            <p class="modal-subtitle">${isEdit ? 'Update sprint details and schedule.' : 'Define the sprint name, goal, and timebox.'}</p>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" data-modal-close>&times;</button>
        </div>
        <form data-role="sprint-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Sprint Name *</label>
                <input class="input" name="name" required value="${escapeHtml(existing?.name || '')}" placeholder="Sprint ${sprints.length + 1}" />
              </div>
              <div class="field">
                <label class="field-label">Start Date</label>
                <input class="input" type="date" name="start_date" value="${escapeHtml(startVal)}" />
              </div>
              <div class="field">
                <label class="field-label">End Date</label>
                <input class="input" type="date" name="end_date" value="${escapeHtml(endVal)}" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Sprint Goal</label>
                <textarea class="textarea" name="goal" rows="3" placeholder="Key outcome or deliverable for this iteration…">${escapeHtml(existing?.goal || '')}</textarea>
              </div>
            </div>
            <div data-role="modal-error"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Sprint'}</button>
          </div>
        </form>
      </div>
    `;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup();
    };
    function cleanup() {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    }

    document.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
        cleanup();
      }
    });

    const form = backdrop.querySelector('[data-role="sprint-form"]');
    const modalError = backdrop.querySelector('[data-role="modal-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      modalError.innerHTML = '';
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;

      const goal = String(fd.get('goal') || '').trim();
      const startDate = String(fd.get('start_date') || '').trim() || null;
      const endDate = String(fd.get('end_date') || '').trim() || null;

      if (startDate && endDate && endDate < startDate) {
        modalError.innerHTML = `<div style="color:var(--danger);font-size:12.5px;">End date must be on or after start date.</div>`;
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        if (isEdit) {
          await api.updateSprint(existing.id, {
            name,
            goal,
            start_date: startDate,
            end_date: endDate,
          });
          notify(store, 'Sprint updated', 'success');
        } else {
          await api.createSprint({
            project_id: project.id,
            name,
            goal,
            start_date: startDate,
            end_date: endDate,
          });
          notify(store, `Planned "${name}"`, 'success');
        }
        cleanup();
        await reloadAll();
      } catch (err) {
        submitBtn.disabled = false;
        modalError.innerHTML = `<div style="color:var(--danger);font-size:12.5px;">${escapeHtml(err?.message || String(err))}</div>`;
      }
    });

    document.body.appendChild(backdrop);
    form.querySelector('input[name="name"]')?.focus();
  }

  function openCompleteSprintModal(sprint) {
    closeActiveModal();
    const { plannedSprints, tasksBySprint } = getPartitionedData();
    const sprintTasks = tasksBySprint.get(sprint.id) || [];
    const unfinishedTasks = sprintTasks.filter((t) => t.status !== 'done');
    const unfinishedPts = sumPoints(unfinishedTasks);

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', MODAL_ATTR);
    backdrop.innerHTML = `
      <div class="modal modal-lg" role="dialog" aria-modal="true" aria-labelledby="complete-sprint-title">
        <div class="modal-header">
          <div>
            <h3 id="complete-sprint-title">Complete "${escapeHtml(sprint.name)}" &amp; Retrospective</h3>
            <p class="modal-subtitle">Wrap up the sprint, carry over unfinished work, and capture team learnings.</p>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" data-modal-close>&times;</button>
        </div>
        <form data-role="complete-sprint-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="field-group-box" style="margin-top:0;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:${unfinishedTasks.length > 0 ? '8px' : '0'};">
                <span style="font-weight:600;font-size:13px;">
                  ${unfinishedTasks.length > 0
                    ? `${unfinishedTasks.length} unfinished ${unfinishedTasks.length === 1 ? 'task' : 'tasks'} (${unfinishedPts} pts)`
                    : 'All sprint tasks are Done!'}
                </span>
                <span class="badge badge-completed">${sprintTasks.length - unfinishedTasks.length} / ${sprintTasks.length} done</span>
              </div>
              ${unfinishedTasks.length > 0
                ? `
                  <div class="field" style="margin-bottom:0;">
                    <label class="field-label" for="move-unfinished-select">Move unfinished tasks to</label>
                    <select id="move-unfinished-select" class="select" name="move_unfinished_to_sprint_id">
                      <option value="">Product Backlog</option>
                      ${plannedSprints.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (Planned)</option>`).join('')}
                    </select>
                  </div>
                `
                : ''
              }
            </div>

            <div class="field">
              <label class="field-label" for="complete-retro-well">What went well</label>
              <textarea id="complete-retro-well" class="textarea" name="retro_went_well" rows="3" placeholder="Highlights, smooth execution, wins…">${escapeHtml(sprint.retro_went_well || '')}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="complete-retro-improve">What to improve</label>
              <textarea id="complete-retro-improve" class="textarea" name="retro_to_improve" rows="3" placeholder="Blockers, estimation gaps, friction…">${escapeHtml(sprint.retro_to_improve || '')}</textarea>
            </div>
            <div class="field" style="margin-bottom:0;">
              <label class="field-label" for="complete-retro-actions">Action items</label>
              <textarea id="complete-retro-actions" class="textarea" name="retro_actions" rows="3" placeholder="Concrete next steps for future sprints…">${escapeHtml(sprint.retro_actions || '')}</textarea>
            </div>
            <div data-role="modal-error"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary">Complete Sprint</button>
          </div>
        </form>
      </div>
    `;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup();
    };
    function cleanup() {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    }

    document.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
        cleanup();
      }
    });

    const form = backdrop.querySelector('[data-role="complete-sprint-form"]');
    const modalError = backdrop.querySelector('[data-role="modal-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      modalError.innerHTML = '';
      const fd = new FormData(form);
      const targetSprintRaw = String(fd.get('move_unfinished_to_sprint_id') || '').trim();
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        await api.completeSprint(sprint.id, {
          move_unfinished_to_sprint_id: targetSprintRaw || null,
          retro_went_well: String(fd.get('retro_went_well') || '').trim(),
          retro_to_improve: String(fd.get('retro_to_improve') || '').trim(),
          retro_actions: String(fd.get('retro_actions') || '').trim(),
        });
        expandedCompletedIds.add(sprint.id);
        cleanup();
        notify(store, `Completed "${sprint.name}"`, 'success');
        await reloadAll();
      } catch (err) {
        submitBtn.disabled = false;
        modalError.innerHTML = `<div style="color:var(--danger);font-size:12.5px;">${escapeHtml(err?.message || String(err))}</div>`;
      }
    });

    document.body.appendChild(backdrop);
    form.querySelector('textarea[name="retro_went_well"]')?.focus();
  }

  rootEl.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="dismiss-error"]')) {
      clearError();
      return;
    }

    const openTaskBtn = e.target.closest('[data-action="open-task"]');
    if (openTaskBtn) {
      openTaskInDrawer(openTaskBtn.getAttribute('data-id'));
      return;
    }

    if (e.target.closest('[data-action="open-plan-sprint"]')) {
      openSprintModal(null);
      return;
    }

    const editSprintBtn = e.target.closest('[data-action="edit-sprint"]');
    if (editSprintBtn) {
      const id = editSprintBtn.getAttribute('data-id');
      const sprint = sprints.find((s) => s.id === id);
      if (sprint) openSprintModal(sprint);
      return;
    }

    const completeBtn = e.target.closest('[data-action="open-complete-sprint"]');
    if (completeBtn) {
      const id = completeBtn.getAttribute('data-id');
      const sprint = sprints.find((s) => s.id === id);
      if (sprint) openCompleteSprintModal(sprint);
      return;
    }

    if (e.target.closest('[data-action="edit-active-goal"]')) {
      editingActiveGoal = true;
      renderView();
      container.querySelector('[data-role="active-goal-form"] input[name="goal"]')?.focus();
      return;
    }

    if (e.target.closest('[data-action="cancel-active-goal"]')) {
      editingActiveGoal = false;
      renderView();
      return;
    }

    const startBtn = e.target.closest('[data-action="start-sprint"]');
    if (startBtn && !startBtn.disabled) {
      const id = startBtn.getAttribute('data-id');
      startBtn.disabled = true;
      try {
        await api.startSprint(id);
        notify(store, 'Sprint started', 'success');
        await reloadAll();
      } catch (err) {
        startBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const delBtn = e.target.closest('[data-action="delete-sprint"]');
    if (delBtn) {
      const id = delBtn.getAttribute('data-id');
      const sprint = sprints.find((s) => s.id === id);
      if (!confirm(`Delete planned sprint "${sprint?.name || id}"? Assigned tasks will return to the backlog.`)) {
        return;
      }
      delBtn.disabled = true;
      try {
        await api.deleteSprint(id);
        notify(store, 'Sprint deleted', 'info');
        await reloadAll();
      } catch (err) {
        delBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const removeTaskBtn = e.target.closest('[data-action="remove-from-sprint"]');
    if (removeTaskBtn) {
      const id = removeTaskBtn.getAttribute('data-id');
      removeTaskBtn.disabled = true;
      try {
        await api.updateTask(id, { sprint_id: null });
        await reloadAll();
      } catch (err) {
        removeTaskBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const fibBtn = e.target.closest('[data-action="set-points"]');
    if (fibBtn) {
      const id = fibBtn.getAttribute('data-id');
      const clickedPts = Number(fibBtn.getAttribute('data-points'));
      const task = tasks.find((t) => t.id === id);
      const nextPts = Number(task?.story_points) === clickedPts ? null : clickedPts;
      try {
        await api.updateTask(id, { story_points: nextPts });
        await reloadAll();
      } catch (err) {
        showError(err);
      }
      return;
    }

    const assignActiveBtn = e.target.closest('[data-action="assign-active-sprint"]');
    if (assignActiveBtn) {
      const id = assignActiveBtn.getAttribute('data-id');
      const { activeSprint } = getPartitionedData();
      if (!activeSprint) return;
      assignActiveBtn.disabled = true;
      try {
        await api.updateTask(id, { sprint_id: activeSprint.id });
        await reloadAll();
      } catch (err) {
        assignActiveBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const editRetroBtn = e.target.closest('[data-action="edit-retro"]');
    if (editRetroBtn) {
      e.stopPropagation();
      const id = editRetroBtn.getAttribute('data-id');
      expandedCompletedIds.add(id);
      editingRetroId = id;
      renderView();
      return;
    }

    if (e.target.closest('[data-action="cancel-retro"]')) {
      editingRetroId = null;
      renderView();
      return;
    }

    const toggleHeader = e.target.closest('[data-action="toggle-completed"]');
    if (toggleHeader) {
      const id = toggleHeader.getAttribute('data-id');
      if (expandedCompletedIds.has(id)) {
        expandedCompletedIds.delete(id);
        if (editingRetroId === id) editingRetroId = null;
      } else {
        expandedCompletedIds.add(id);
      }
      renderView();
    }
  });

  rootEl.addEventListener('keydown', (e) => {
    const toggleHeader = e.target.closest('[data-action="toggle-completed"]');
    if (toggleHeader && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      toggleHeader.click();
    }
  });

  rootEl.addEventListener('change', async (e) => {
    const statusSel = e.target.closest('[data-action="task-status"]');
    if (statusSel) {
      const id = statusSel.getAttribute('data-id');
      const nextStatus = statusSel.value;
      try {
        await api.updateTask(id, { status: nextStatus });
        await reloadAll();
      } catch (err) {
        showError(err);
        renderView();
      }
      return;
    }

    const assignSel = e.target.closest('[data-action="assign-sprint-select"]');
    if (assignSel) {
      const id = assignSel.getAttribute('data-id');
      const targetSprintId = assignSel.value;
      if (!targetSprintId) return;
      try {
        await api.updateTask(id, { sprint_id: targetSprintId });
        await reloadAll();
      } catch (err) {
        showError(err);
        renderView();
      }
    }
  });

  rootEl.addEventListener('submit', async (e) => {
    const quickForm = e.target.closest('[data-role="quick-backlog-form"]');
    if (quickForm) {
      e.preventDefault();
      const fd = new FormData(quickForm);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;
      const ptsRaw = String(fd.get('story_points') || '').trim();
      const storyPoints = ptsRaw ? Number(ptsRaw) : null;
      const priority = String(fd.get('priority') || 'medium');

      const submitBtn = quickForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api.createTask({
          project_id: project.id,
          title,
          status: 'backlog',
          priority,
          story_points: Number.isFinite(storyPoints) ? storyPoints : null,
          sprint_id: null,
        });
        await reloadAll();
        container.querySelector('[data-role="quick-backlog-form"] input[name="title"]')?.focus();
      } catch (err) {
        submitBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const goalForm = e.target.closest('[data-role="active-goal-form"]');
    if (goalForm) {
      e.preventDefault();
      const { activeSprint } = getPartitionedData();
      if (!activeSprint) return;
      const fd = new FormData(goalForm);
      const goal = String(fd.get('goal') || '').trim();
      const submitBtn = goalForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api.updateSprint(activeSprint.id, { goal });
        editingActiveGoal = false;
        notify(store, 'Sprint goal updated', 'success');
        await reloadAll();
      } catch (err) {
        submitBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const retroForm = e.target.closest('[data-role="retro-edit-form"]');
    if (retroForm) {
      e.preventDefault();
      const id = retroForm.getAttribute('data-id');
      const fd = new FormData(retroForm);
      const submitBtn = retroForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api.updateSprint(id, {
          retro_went_well: String(fd.get('retro_went_well') || '').trim(),
          retro_to_improve: String(fd.get('retro_to_improve') || '').trim(),
          retro_actions: String(fd.get('retro_actions') || '').trim(),
        });
        editingRetroId = null;
        notify(store, 'Retrospective updated', 'success');
        await reloadAll();
      } catch (err) {
        submitBtn.disabled = false;
        showError(err);
      }
    }
  });

  try {
    await reloadAll();
  } catch (err) {
    contentEl.innerHTML = '';
    showError(err);
  }
}
