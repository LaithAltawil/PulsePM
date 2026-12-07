import { escapeHtml, formatRelative, formatDate } from '../core/store.js';
import { openTaskDrawer } from '../core/drawer.js';

const DEFAULT_TODAY_WIDGETS = ['kpis', 'focus', 'habits', 'inbox', 'queue'];

const DEFAULT_SPACES = [
  { id: 'dev', name: 'Engineering', icon: '⌘', color: '#6366f1' },
  { id: 'academic', name: 'Academic', icon: '◎', color: '#0ea5e9' },
  { id: 'life', name: 'Life', icon: '✦', color: '#10b981' },
];

const PRIORITY_SET = new Set(['urgent', 'high', 'medium', 'low']);

const uiState = {
  inboxTitle: '',
  inboxDomain: 'life',
  promotingInboxId: null,
  promoteProjectId: '',
  promoteIsFocus: false,
  busyKey: null,
};

function injectTodayFallbackStyles() {
  if (document.getElementById('pms-today-fallback-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-today-fallback-styles';
  style.textContent = `
    :where(.today-page) { display: flex; flex-direction: column; gap: 24px; max-width: 960px; margin: 0 auto; }
    :where(.today-header) { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    :where(.today-greeting) { margin: 0; font-size: 1.45rem; font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; }
    :where(.today-subtitle) { margin: 4px 0 0; font-size: 0.875rem; color: var(--text-muted); }
    :where(.today-header-actions) { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    :where(.today-customize-btn) { color: var(--text-muted); font-weight: 500; text-decoration: none; }
    :where(.today-customize-btn:hover) { color: var(--text); }
    :where(.today-widgets) { display: flex; flex-direction: column; gap: 20px; }
    :where(.today-widget-card) { padding: 20px 22px; }
    :where(.section-head) { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
    :where(.section-title) { margin: 0; font-size: 0.96rem; font-weight: 600; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
    :where(.today-task-list) { display: flex; flex-direction: column; gap: 10px; }
    :where(.today-task-row) { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle); transition: border-color 0.14s, background 0.14s; }
    :where(.today-task-row:hover) { border-color: var(--border-strong); background: var(--surface-hover); }
    :where(.today-task-row.task-row-overdue) { border-color: rgba(239, 68, 68, 0.36); background: linear-gradient(90deg, var(--danger-bg) 0%, var(--bg-subtle) 28%); }
    :where(.today-check-btn) { width: 32px; height: 32px; min-width: 32px; border-radius: var(--radius-sm); border: 1.5px solid var(--border-strong); background: var(--surface); color: transparent; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 14px; font-weight: 600; transition: border-color 0.14s, background 0.14s, color 0.14s; }
    :where(.today-check-btn:hover) { border-color: var(--success); background: var(--success-bg); color: var(--success); }
    :where(.today-check-btn.checked) { border-color: var(--success); background: var(--success); color: #fff; }
    :where(.today-star-btn) { width: 32px; height: 32px; min-width: 32px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: transparent; color: var(--text-faint); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 15px; transition: color 0.14s, border-color 0.14s, background 0.14s; }
    :where(.today-star-btn:hover) { color: var(--warning); border-color: rgba(245, 158, 11, 0.4); background: var(--warning-bg); }
    :where(.today-star-btn.active) { color: var(--warning); border-color: rgba(245, 158, 11, 0.45); background: var(--warning-bg); }
    :where(.today-task-main) { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
    :where(.today-task-title-btn) { background: none; border: none; padding: 0; margin: 0; color: var(--text); font: inherit; font-weight: 500; font-size: 0.94rem; text-align: left; cursor: pointer; line-height: 1.4; word-break: break-word; }
    :where(.today-task-title-btn:hover) { color: var(--accent-hover); text-decoration: underline; text-underline-offset: 2px; }
    :where(.today-task-meta) { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; color: var(--text-muted); }
    :where(.domain-pill), :where(.space-pill) { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 500; text-decoration: none; border: 1px solid var(--border); background: var(--neutral-bg); color: var(--text-muted); transition: filter 0.12s, border-color 0.12s; }
    :where(.domain-pill:hover), :where(.space-pill:hover) { filter: brightness(1.08); border-color: var(--border-strong); color: var(--text); }
    :where(.space-dot) { display: inline-block; width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0; background: var(--text-faint); }
    :where(.space-icon) { font-size: 11px; line-height: 1; opacity: 0.9; }
    :where(.recurrence-badge) { display: inline-flex; align-items: center; gap: 3px; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 500; color: var(--text-muted); border: 1px solid var(--border); background: transparent; white-space: nowrap; }
    :where(.row-actions) { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0; transition: opacity 0.15s ease; }
    @media (hover: hover) and (pointer: fine) {
      :where(.today-task-row .row-actions),
      :where(.inbox-row .row-actions) { opacity: 0; }
      :where(.today-task-row:hover .row-actions),
      :where(.today-task-row:focus-within .row-actions),
      :where(.inbox-row:hover .row-actions),
      :where(.inbox-row:focus-within .row-actions) { opacity: 1; }
    }
    @media (hover: none), (pointer: coarse), (max-width: 768px) {
      :where(.row-actions) { opacity: 1; }
    }
    :where(.habits-grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
    :where(.habit-checkin-card) { display: flex; align-items: center; gap: 10px; padding: 12px 13px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle); cursor: pointer; text-align: left; width: 100%; font-family: inherit; color: var(--text); transition: border-color 0.14s, background 0.14s, transform 0.08s; }
    :where(.habit-checkin-card:hover) { border-color: var(--border-strong); background: var(--surface-hover); }
    :where(.habit-checkin-card.checked) { border-color: rgba(34, 197, 94, 0.45); background: linear-gradient(135deg, var(--success-bg) 0%, var(--bg-subtle) 65%); }
    :where(.habit-check-indicator) { width: 28px; height: 28px; min-width: 28px; border-radius: 999px; border: 2px solid var(--border-strong); display: inline-flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: transparent; background: var(--surface); transition: all 0.14s; }
    :where(.habit-checkin-card.checked .habit-check-indicator) { border-color: var(--success); background: var(--success); color: #fff; }
    :where(.habit-info) { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    :where(.habit-title) { font-size: 13.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    :where(.habit-sub) { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--text-muted); }
    :where(.streak-badge) { display: inline-flex; align-items: center; gap: 3px; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; background: var(--warning-bg); color: var(--warning); border: 1px solid rgba(245, 158, 11, 0.28); }
    :where(.inbox-capture-bar) { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
    :where(.inbox-capture-bar .input) { flex: 1 1 200px; min-height: 38px; }
    :where(.inbox-capture-bar .select) { width: auto; min-width: 124px; min-height: 38px; }
    :where(.inbox-list) { display: flex; flex-direction: column; gap: 10px; }
    :where(.inbox-row) { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle); transition: border-color 0.14s, background 0.14s; }
    :where(.inbox-row:hover) { border-color: var(--border-strong); background: var(--surface-hover); }
    :where(.inbox-row-main) { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    :where(.inbox-row-actions) { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    :where(.inbox-promote-box) { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--accent); background: var(--accent-subtle); }
    :where(.inbox-promote-box .select) { flex: 1 1 170px; min-height: 34px; }
    :where(.kpi-card.kpi-danger) { border-color: rgba(239, 68, 68, 0.45); background: linear-gradient(180deg, var(--danger-bg) 0%, var(--surface) 100%); }
    :where(.kpi-card.kpi-danger .kpi-value) { color: var(--danger); }
    @media (max-width: 560px) {
      :where(.today-check-btn), :where(.today-star-btn) { width: 38px; height: 38px; min-width: 38px; }
      :where(.habits-grid) { grid-template-columns: 1fr; }
      :where(.today-widget-card) { padding: 16px; }
    }
  `;
  document.head.appendChild(style);
}

function sanitizeColor(color) {
  const raw = String(color || '').trim();
  if (!raw) return '';
  if (/^#[0-9a-fA-F]{3,8}$/.test(raw)) return raw;
  if (/^(rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s+-]+\)$/i.test(raw)) return raw;
  if (/^[a-zA-Z]{2,24}$/.test(raw)) return raw;
  return '';
}

function getSpaces(store) {
  const list = store?.state?.spaces;
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }
  return DEFAULT_SPACES;
}

function normalizeDomain(domain, fallback = 'dev') {
  const d = String(domain || '').trim().toLowerCase();
  return d || fallback;
}

function resolveSpace(domainOrId, store, fallback = 'dev') {
  const key = normalizeDomain(domainOrId, fallback);
  const spaces = getSpaces(store);
  const match = spaces.find(
    (s) => String(s?.id || '').trim().toLowerCase() === key
  );
  if (match) {
    return {
      id: match.id,
      name: match.name || match.id,
      icon: match.icon || '',
      color: sanitizeColor(match.color),
    };
  }
  return {
    id: key,
    name: key,
    icon: '',
    color: '',
  };
}

function getOrderedTodayWidgets(store) {
  const configured = store?.state?.preferences?.today_widgets;
  if (!Array.isArray(configured) || configured.length === 0) {
    return [...DEFAULT_TODAY_WIDGETS];
  }
  const validIds = new Set(DEFAULT_TODAY_WIDGETS);
  const seen = new Set();
  const ordered = [];
  for (const item of configured) {
    const id = typeof item === 'string' ? item : item?.id;
    const enabled = typeof item === 'string' ? true : item?.enabled !== false;
    if (!id || !validIds.has(id) || !enabled || seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

function normalizePriority(priority) {
  const p = String(priority || '').trim().toLowerCase();
  return PRIORITY_SET.has(p) ? p : 'medium';
}

function getGreetingPrefix() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatTodayHeadingDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  const d = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  if (Number.isNaN(d.getTime())) return String(isoDate || '');
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function shiftIsoDate(isoDate, deltaDays) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!match) return null;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  return d.toISOString().slice(0, 10);
}

function computeHabitStreak(checkins, todayStr) {
  if (!Array.isArray(checkins) || checkins.length === 0 || !todayStr) return 0;
  const set = new Set(checkins.map((v) => String(v).trim()));
  let cursor = set.has(todayStr) ? todayStr : shiftIsoDate(todayStr, -1);
  if (!cursor || !set.has(cursor)) return 0;

  let streak = 0;
  while (cursor && set.has(cursor)) {
    streak += 1;
    cursor = shiftIsoDate(cursor, -1);
  }
  return streak;
}

function renderSpaceBadge(domainOrId, store) {
  const space = resolveSpace(domainOrId, store);
  const dotHtml = space.color
    ? `<span class="space-dot" style="background:${escapeHtml(space.color)};"></span>`
    : '';
  const iconHtml = space.icon
    ? `<span class="space-icon" aria-hidden="true">${escapeHtml(space.icon)}</span>`
    : '';
  return `<span class="domain-pill space-pill">${dotHtml}${iconHtml}${escapeHtml(space.name)}</span>`;
}

function renderProjectPill(project, store, fallbackDomain = 'dev') {
  if (!project) return '';
  const space = resolveSpace(project.domain || fallbackDomain, store);
  const slugOrId = project.slug || project.id;
  const dotHtml = space.color
    ? `<span class="space-dot" style="background:${escapeHtml(space.color)};"></span>`
    : '';
  return `
    <a
      href="#/project/${encodeURIComponent(slugOrId)}"
      class="domain-pill space-pill"
      data-project-link="${escapeHtml(slugOrId)}"
      title="${escapeHtml(space.name)} project"
    >
      ${dotHtml}${escapeHtml(project.name)}
    </a>
  `;
}

function renderRecurrenceBadge(recurrence) {
  const rec = String(recurrence || '').trim();
  if (!rec) return '';
  return `<span class="recurrence-badge" title="Recurring task">&#8635; ${escapeHtml(rec.toLowerCase())}</span>`;
}

function renderTaskRow(task, projectsById, store, options = {}) {
  const { tagLabel = '', tagClass = '', isOverdue = false } = options;
  const project = projectsById.get(task.project_id) || null;
  const priority = normalizePriority(task.priority);
  const isDone = task.status === 'done';
  const isFocus = Boolean(task.is_focus);

  return `
    <div class="today-task-row${isOverdue ? ' task-row-overdue' : ''}" data-task-id="${escapeHtml(task.id)}">
      <button
        type="button"
        class="today-check-btn${isDone ? ' checked' : ''}"
        data-action="toggle-task-done"
        data-task-id="${escapeHtml(task.id)}"
        data-next-status="${isDone ? 'todo' : 'done'}"
        aria-label="${isDone ? 'Mark task not done' : 'Mark task done'}"
        title="${isDone ? 'Reopen task' : 'Complete task'}"
      >
        &#10003;
      </button>

      <div class="today-task-main">
        <button
          type="button"
          class="today-task-title-btn"
          data-action="open-task"
          data-task-id="${escapeHtml(task.id)}"
        >
          ${escapeHtml(task.title)}
        </button>
        <div class="today-task-meta">
          <span class="badge priority-${escapeHtml(priority)}">${escapeHtml(priority)}</span>
          ${renderProjectPill(project, store)}
          ${renderRecurrenceBadge(task.recurrence)}
          ${tagLabel ? `<span class="badge ${escapeHtml(tagClass)}">${escapeHtml(tagLabel)}</span>` : ''}
          ${task.due_date ? `<span>Due ${escapeHtml(formatDate(task.due_date))}</span>` : ''}
          ${task.story_points ? `<span class="points-pill">${escapeHtml(task.story_points)} pt</span>` : ''}
        </div>
      </div>

      <div class="row-actions">
        <button
          type="button"
          class="today-star-btn${isFocus ? ' active' : ''}"
          data-action="toggle-task-focus"
          data-task-id="${escapeHtml(task.id)}"
          data-next-focus="${isFocus ? 'false' : 'true'}"
          aria-label="${isFocus ? 'Remove from Daily Focus' : 'Pin to Daily Focus'}"
          title="${isFocus ? 'Remove from Today Top 3' : 'Pin to Today Top 3'}"
        >
          ${isFocus ? '&#9733;' : '&#9734;'}
        </button>
      </div>
    </div>
  `;
}

export async function renderToday(container, ctx = {}) {
  injectTodayFallbackStyles();
  const { api, store, navigate, openQuickCaptureModal } = ctx;

  let today;
  try {
    today = await api.getToday();
  } catch (err) {
    container.innerHTML = `
      <div class="today-page">
        <div class="card">
          <h2 style="margin-top:0;">Unable to load Today view</h2>
          <p style="color:var(--text-muted);">${escapeHtml(err?.message || 'Unexpected error')}</p>
          <button type="button" class="btn btn-primary" data-action="retry-today">Retry</button>
        </div>
      </div>
    `;
    container.querySelector('[data-action="retry-today"]')?.addEventListener('click', () => {
      renderToday(container, ctx);
    });
    return;
  }

  let projects = Array.isArray(store?.state?.dashboard?.projects)
    ? store.state.dashboard.projects
    : [];
  if (projects.length === 0 && typeof api.getDashboard === 'function') {
    try {
      const dash = await api.getDashboard();
      projects = Array.isArray(dash?.projects) ? dash.projects : [];
    } catch {
      projects = [];
    }
  }

  const spaces = getSpaces(store);
  if (!spaces.some((s) => s.id === uiState.inboxDomain)) {
    const lifeSpace = spaces.find((s) => s.id === 'life');
    uiState.inboxDomain = lifeSpace ? lifeSpace.id : spaces[0]?.id || 'life';
  }

  const projectsById = new Map(projects.map((p) => [p.id, p]));
  const activeProjects = projects.filter((p) => p.lifecycle === 'active');

  const todayDate = today?.date || new Date().toISOString().slice(0, 10);
  const focusTasks = Array.isArray(today?.focus_tasks) ? today.focus_tasks : [];
  const overdueTasks = Array.isArray(today?.overdue_tasks) ? today.overdue_tasks : [];
  const dueTodayTasks = Array.isArray(today?.due_today_tasks) ? today.due_today_tasks : [];
  const activeSprintTasks = Array.isArray(today?.active_sprint_tasks) ? today.active_sprint_tasks : [];
  const habits = Array.isArray(today?.habits) ? today.habits : [];
  const inbox = Array.isArray(today?.inbox) ? today.inbox : [];

  const checkedHabitsCount = habits.filter((h) => {
    const checkins = Array.isArray(h?.item?.data?.checkins) ? h.item.data.checkins : [];
    return checkins.includes(todayDate);
  }).length;

  const dueOrOverdueCount = overdueTasks.length + dueTodayTasks.length;

  // Deduplicate tasks across focus, overdue, due_today, and active_sprint
  const focusIds = new Set(focusTasks.map((t) => t.id));
  const seenQueueIds = new Set(focusIds);
  const taskQueueEntries = [];

  for (const t of overdueTasks) {
    if (seenQueueIds.has(t.id)) continue;
    seenQueueIds.add(t.id);
    taskQueueEntries.push({ task: t, tagLabel: 'Overdue', tagClass: 'badge-blocked', isOverdue: true });
  }
  for (const t of dueTodayTasks) {
    if (seenQueueIds.has(t.id)) continue;
    seenQueueIds.add(t.id);
    taskQueueEntries.push({ task: t, tagLabel: 'Due today', tagClass: 'badge-in_review', isOverdue: false });
  }
  for (const t of activeSprintTasks) {
    if (seenQueueIds.has(t.id)) continue;
    seenQueueIds.add(t.id);
    taskQueueEntries.push({ task: t, tagLabel: 'Sprint', tagClass: 'badge-working', isOverdue: false });
  }

  const allTasksById = new Map();
  for (const t of [...focusTasks, ...overdueTasks, ...dueTodayTasks, ...activeSprintTasks]) {
    allTasksById.set(t.id, t);
  }
  const habitsById = new Map(habits.map((h) => [h.item.id, h]));
  const inboxById = new Map(inbox.map((item) => [item.id, item]));

  const greetingHeading = `${getGreetingPrefix()} — ${formatTodayHeadingDate(todayDate)}`;

  const focusHtml =
    focusTasks.length === 0
      ? `
        <div class="empty-state" style="padding:24px 18px;">
          <h4>No Daily Focus tasks pinned yet</h4>
          <p>Click <strong>&#9734;</strong> on any task below or on any Kanban board to pin it to Today's Top 3!</p>
        </div>
      `
      : `
        <div class="today-task-list">
          ${focusTasks
            .map((t) =>
              renderTaskRow(t, projectsById, store, {
                tagLabel: overdueTasks.some((o) => o.id === t.id)
                  ? 'Overdue'
                  : dueTodayTasks.some((d) => d.id === t.id)
                    ? 'Due today'
                    : '',
                tagClass: overdueTasks.some((o) => o.id === t.id) ? 'badge-blocked' : 'badge-in_review',
                isOverdue: overdueTasks.some((o) => o.id === t.id),
              })
            )
            .join('')}
        </div>
      `;

  const habitsHtml =
    habits.length === 0
      ? `
        <div class="empty-state" style="padding:20px 16px;">
          <p>No active habits yet. Add habits inside any project's <strong>Habits &amp; Routines</strong> tab.</p>
        </div>
      `
      : `
        <div class="habits-grid">
          ${habits
            .map((h) => {
              const item = h.item;
              const checkins = Array.isArray(item?.data?.checkins) ? item.data.checkins : [];
              const isChecked = checkins.includes(todayDate);
              const streak = computeHabitStreak(checkins, todayDate);
              const space = resolveSpace(h.project_domain, store);
              const dotHtml = space.color
                ? `<span class="space-dot" style="background:${escapeHtml(space.color)};"></span>`
                : '';
              return `
                <button
                  type="button"
                  class="habit-checkin-card${isChecked ? ' checked' : ''}"
                  data-action="toggle-habit"
                  data-habit-id="${escapeHtml(item.id)}"
                  aria-pressed="${isChecked ? 'true' : 'false'}"
                >
                  <span class="habit-check-indicator" aria-hidden="true">&#10003;</span>
                  <span class="habit-info">
                    <span class="habit-title">${escapeHtml(item.title)}</span>
                    <span class="habit-sub">
                      <span class="streak-badge">&#128293; ${streak}d</span>
                      <span class="domain-pill space-pill" title="${escapeHtml(space.name)}">${dotHtml}${escapeHtml(h.project_name)}</span>
                    </span>
                  </span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;

  const inboxSpaceOptionsHtml = spaces
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}"${uiState.inboxDomain === s.id ? ' selected' : ''}>${
          s.icon ? `${escapeHtml(s.icon)} ` : ''
        }${escapeHtml(s.name || s.id)}</option>`
    )
    .join('');

  const inboxHtml =
    inbox.length === 0
      ? `
        <div class="empty-state" style="padding:18px 14px;">
          <p>Inbox is clear! Capture quick thoughts above without breaking flow.</p>
        </div>
      `
      : `
        <div class="inbox-list">
          ${inbox
            .map((item) => {
              const domain = normalizeDomain(item.domain);
              const isPromoting = uiState.promotingInboxId === item.id;
              const defaultProj =
                activeProjects.find((p) => p.id === uiState.promoteProjectId) ||
                activeProjects.find((p) => normalizeDomain(p.domain) === domain) ||
                activeProjects[0] ||
                null;

              const projectOptionsHtml =
                activeProjects.length === 0
                  ? '<option value="">No active projects</option>'
                  : activeProjects
                      .map((p) => {
                        const pSpace = resolveSpace(p.domain, store);
                        return `<option value="${escapeHtml(p.id)}"${
                          defaultProj && p.id === defaultProj.id ? ' selected' : ''
                        }>${escapeHtml(p.name)} (${escapeHtml(pSpace.name)})</option>`;
                      })
                      .join('');

              return `
                <div class="inbox-row" data-inbox-id="${escapeHtml(item.id)}">
                  <div class="inbox-row-main">
                    <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        ${renderSpaceBadge(domain, store)}
                        <strong style="font-size:0.93rem;font-weight:500;word-break:break-word;">${escapeHtml(item.title)}</strong>
                      </div>
                      ${
                        item.notes
                          ? `<div style="font-size:12.5px;color:var(--text-muted);word-break:break-word;">${escapeHtml(
                              item.notes
                            )}</div>`
                          : ''
                      }
                      <div style="font-size:11.5px;color:var(--text-faint);">Captured ${escapeHtml(
                        formatRelative(item.created_at)
                      )}</div>
                    </div>
                    <div class="inbox-row-actions row-actions">
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        data-action="toggle-promote-inbox"
                        data-inbox-id="${escapeHtml(item.id)}"
                      >
                        ${isPromoting ? 'Cancel' : 'Promote &rarr; Task'}
                      </button>
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        data-action="archive-inbox"
                        data-inbox-id="${escapeHtml(item.id)}"
                        title="Archive inbox item"
                      >
                        Archive
                      </button>
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        data-action="delete-inbox"
                        data-inbox-id="${escapeHtml(item.id)}"
                        style="color:var(--danger);"
                        title="Delete inbox item"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  ${
                    isPromoting
                      ? `
                        <form class="inbox-promote-box" data-promote-form="${escapeHtml(item.id)}">
                          <select class="select" name="project_id" aria-label="Target project" required>
                            ${projectOptionsHtml}
                          </select>
                          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:500;cursor:pointer;">
                            <input type="checkbox" name="is_focus" ${uiState.promoteIsFocus ? 'checked' : ''} />
                            <span>&#9733; Focus</span>
                          </label>
                          <button type="submit" class="btn btn-primary btn-sm" ${
                            activeProjects.length === 0 ? 'disabled' : ''
                          }>Create Task</button>
                        </form>
                      `
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const queueHtml =
    taskQueueEntries.length === 0
      ? `
        <div class="empty-state" style="padding:20px 16px;">
          <p>No overdue, due-today, or active sprint tasks outside your Daily Focus.</p>
        </div>
      `
      : `
        <div class="today-task-list">
          ${taskQueueEntries.map((entry) => renderTaskRow(entry.task, projectsById, store, entry)).join('')}
        </div>
      `;

  const widgetRenderers = {
    kpis: () => `
      <section class="kpi-strip" aria-label="Daily Summary">
        <div class="kpi-card">
          <div class="kpi-label">Daily Focus</div>
          <div class="kpi-value">${focusTasks.length} / 3</div>
          <div class="kpi-sub">${focusTasks.length >= 3 ? 'Top 3 locked in' : `${3 - focusTasks.length} focus slot(s) open`}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Today's Habits</div>
          <div class="kpi-value">${checkedHabitsCount} / ${habits.length}</div>
          <div class="kpi-sub">${habits.length > 0 && checkedHabitsCount === habits.length ? 'All habits checked in!' : 'Daily consistency'}</div>
        </div>
        <div class="kpi-card${overdueTasks.length > 0 ? ' kpi-danger' : ''}">
          <div class="kpi-label">Due / Overdue</div>
          <div class="kpi-value">${dueOrOverdueCount}</div>
          <div class="kpi-sub">${overdueTasks.length} overdue &middot; ${dueTodayTasks.length} due today</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Inbox to Triage</div>
          <div class="kpi-value">${inbox.length}</div>
          <div class="kpi-sub">${inbox.length === 0 ? 'Inbox zero' : 'Ready to promote or archive'}</div>
        </div>
      </section>
    `,
    focus: () => `
      <section class="card today-widget-card" aria-label="Top 3 Daily Focus">
        <div class="section-head">
          <h2 class="section-title">&#9733; Top 3 Daily Focus (MITs)</h2>
          <span class="badge">${focusTasks.length} / 3</span>
        </div>
        ${focusHtml}
      </section>
    `,
    habits: () => `
      <section class="card today-widget-card" aria-label="Today's Habits Check-In">
        <div class="section-head">
          <h2 class="section-title">Today's Habits Check-In</h2>
          <span class="badge badge-working">${checkedHabitsCount} / ${habits.length}</span>
        </div>
        ${habitsHtml}
      </section>
    `,
    inbox: () => `
      <section class="card today-widget-card" aria-label="Quick-Capture Brain-Dump Inbox">
        <div class="section-head">
          <h2 class="section-title">Quick-Capture Inbox</h2>
          <span class="badge">${inbox.length} open</span>
        </div>
        <form class="inbox-capture-bar" id="today-inbox-form">
          <input
            type="text"
            class="input"
            id="today-inbox-input"
            placeholder="Capture a thought, errand, or idea..."
            value="${escapeHtml(uiState.inboxTitle)}"
            autocomplete="off"
          />
          <select class="select" id="today-inbox-domain" aria-label="Inbox space">
            ${inboxSpaceOptionsHtml}
          </select>
          <button type="submit" class="btn btn-primary btn-sm">Add</button>
        </form>
        ${inboxHtml}
      </section>
    `,
    queue: () => `
      <section class="card today-widget-card" aria-label="Due Today, Overdue and Active Sprint Tasks">
        <div class="section-head">
          <h2 class="section-title">Due Today, Overdue &amp; Sprint Queue</h2>
          <span class="badge">${taskQueueEntries.length}</span>
        </div>
        ${queueHtml}
      </section>
    `,
  };

  const orderedWidgetIds = getOrderedTodayWidgets(store);
  const widgetsHtml =
    orderedWidgetIds.length > 0
      ? `<div class="today-widgets">${orderedWidgetIds
          .map((id) => (typeof widgetRenderers[id] === 'function' ? widgetRenderers[id]() : ''))
          .join('')}</div>`
      : `
        <div class="card today-widget-card empty-state">
          <p style="margin:0 0 10px;">All Today widgets are currently hidden.</p>
          <a href="#/customize" class="btn btn-ghost btn-sm" data-nav-customize>Customize Today View</a>
        </div>
      `;

  container.innerHTML = `
    <div class="today-page">
      <header class="today-header">
        <div>
          <h1 class="today-greeting">${escapeHtml(greetingHeading)}</h1>
          <p class="today-subtitle">Calm daily command center across your spaces.</p>
        </div>
        <div class="today-header-actions">
          ${
            typeof openQuickCaptureModal === 'function'
              ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-quick-capture">+ Quick Capture</button>'
              : ''
          }
          <a href="#/review" class="btn btn-ghost btn-sm" data-nav-review>Weekly Review &rarr;</a>
          <a href="#/customize" class="btn btn-ghost btn-sm today-customize-btn" data-nav-customize>Customize</a>
        </div>
      </header>

      ${widgetsHtml}
    </div>
  `;

  // Header actions
  container.querySelector('[data-action="open-quick-capture"]')?.addEventListener('click', () => {
    openQuickCaptureModal?.();
  });

  container.querySelector('[data-nav-review]')?.addEventListener('click', (e) => {
    if (typeof navigate === 'function') {
      e.preventDefault();
      navigate('#/review');
    }
  });

  container.querySelectorAll('[data-nav-customize]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (typeof navigate === 'function') {
        e.preventDefault();
        navigate('/customize');
      }
    });
  });

  // Project link pills
  container.querySelectorAll('[data-project-link]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (typeof navigate === 'function') {
        e.preventDefault();
        navigate(`#/project/${encodeURIComponent(link.dataset.projectLink)}`);
      }
    });
  });

  // Open task drawer
  container.querySelectorAll('[data-action="open-task"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const task = allTasksById.get(btn.dataset.taskId);
      if (!task) return;
      openTaskDrawer(task, {
        api,
        store,
        project: projectsById.get(task.project_id) || null,
        onChanged: () => renderToday(container, ctx),
      });
    });
  });

  // Toggle task done
  container.querySelectorAll('[data-action="toggle-task-done"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const taskId = btn.dataset.taskId;
      const nextStatus = btn.dataset.nextStatus || 'done';
      if (!taskId || uiState.busyKey) return;
      uiState.busyKey = `done:${taskId}`;
      btn.disabled = true;
      try {
        await api.updateTask(taskId, { status: nextStatus });
        store?.toast?.(nextStatus === 'done' ? 'Task completed' : 'Task reopened', 'success');
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to update task', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });

  // Toggle task focus star
  container.querySelectorAll('[data-action="toggle-task-focus"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const taskId = btn.dataset.taskId;
      const nextFocus = btn.dataset.nextFocus === 'true';
      if (!taskId || uiState.busyKey) return;
      uiState.busyKey = `focus:${taskId}`;
      btn.disabled = true;
      try {
        await api.updateTask(taskId, { is_focus: nextFocus });
        store?.toast?.(nextFocus ? 'Pinned to Daily Focus' : 'Removed from Daily Focus', 'info');
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to update focus', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });

  // Toggle habit check-in
  container.querySelectorAll('[data-action="toggle-habit"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const habitId = btn.dataset.habitId;
      const habitEntry = habitsById.get(habitId);
      if (!habitEntry || uiState.busyKey) return;

      const item = habitEntry.item;
      const existingData = item.data && typeof item.data === 'object' ? { ...item.data } : {};
      const existingCheckins = Array.isArray(existingData.checkins) ? [...existingData.checkins] : [];
      const set = new Set(existingCheckins.map((d) => String(d).trim()).filter(Boolean));
      const wasChecked = set.has(todayDate);

      if (wasChecked) {
        set.delete(todayDate);
      } else {
        set.add(todayDate);
      }

      const updatedData = {
        ...existingData,
        checkins: Array.from(set).sort(),
      };

      uiState.busyKey = `habit:${habitId}`;
      btn.disabled = true;
      try {
        await api.upsertModuleItem({
          id: item.id,
          project_id: item.project_id,
          module_id: 'habits',
          title: item.title,
          status: item.status,
          data: updatedData,
        });
        store?.toast?.(wasChecked ? 'Habit check-in removed' : 'Habit checked in!', 'success');
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to update habit', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });

  // Inline inbox quick capture
  const inboxForm = container.querySelector('#today-inbox-form');
  const inboxInput = container.querySelector('#today-inbox-input');
  const inboxDomainSelect = container.querySelector('#today-inbox-domain');

  inboxInput?.addEventListener('input', () => {
    uiState.inboxTitle = inboxInput.value;
  });
  inboxDomainSelect?.addEventListener('change', () => {
    uiState.inboxDomain = normalizeDomain(inboxDomainSelect.value);
  });

  inboxForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = (inboxInput?.value || '').trim();
    const domain = normalizeDomain(inboxDomainSelect?.value || uiState.inboxDomain);
    if (!title || uiState.busyKey) return;

    uiState.busyKey = 'inbox:create';
    const submitBtn = inboxForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      await api.createInboxItem({ title, domain });
      uiState.inboxTitle = '';
      uiState.inboxDomain = domain;
      store?.toast?.('Captured to Inbox', 'success');
      await renderToday(container, ctx);
      container.querySelector('#today-inbox-input')?.focus();
    } catch (err) {
      store?.toast?.(err?.message || 'Failed to capture inbox item', 'error');
    } finally {
      uiState.busyKey = null;
    }
  });

  // Inbox promote toggle
  container.querySelectorAll('[data-action="toggle-promote-inbox"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.inboxId;
      if (uiState.promotingInboxId === id) {
        uiState.promotingInboxId = null;
      } else {
        uiState.promotingInboxId = id;
        const item = inboxById.get(id);
        const domain = normalizeDomain(item?.domain);
        const preferred =
          activeProjects.find((p) => normalizeDomain(p.domain) === domain) || activeProjects[0] || null;
        uiState.promoteProjectId = preferred ? preferred.id : '';
        uiState.promoteIsFocus = false;
      }
      renderToday(container, ctx);
    });
  });

  // Inbox promote submit
  container.querySelectorAll('[data-promote-form]').forEach((form) => {
    const id = form.dataset.promoteForm;
    const selectEl = form.querySelector('select[name="project_id"]');
    const focusEl = form.querySelector('input[name="is_focus"]');

    selectEl?.addEventListener('change', () => {
      uiState.promoteProjectId = selectEl.value;
    });
    focusEl?.addEventListener('change', () => {
      uiState.promoteIsFocus = Boolean(focusEl.checked);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const projectId = selectEl?.value || '';
      const isFocus = Boolean(focusEl?.checked);
      if (!projectId || uiState.busyKey) return;

      uiState.busyKey = `promote:${id}`;
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await api.promoteInboxItem(id, { project_id: projectId, is_focus: isFocus });
        uiState.promotingInboxId = null;
        uiState.promoteIsFocus = false;
        store?.toast?.('Promoted to project task', 'success');
        if (typeof store?.refresh === 'function') {
          store.refresh().catch(() => {});
        }
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to promote inbox item', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });

  // Inbox archive
  container.querySelectorAll('[data-action="archive-inbox"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.inboxId;
      if (!id || uiState.busyKey) return;
      uiState.busyKey = `archive:${id}`;
      btn.disabled = true;
      try {
        await api.updateInboxItem(id, { status: 'archived' });
        if (uiState.promotingInboxId === id) uiState.promotingInboxId = null;
        store?.toast?.('Inbox item archived', 'info');
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to archive inbox item', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });

  // Inbox delete
  container.querySelectorAll('[data-action="delete-inbox"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.inboxId;
      if (!id || uiState.busyKey) return;
      uiState.busyKey = `delete:${id}`;
      btn.disabled = true;
      try {
        await api.deleteInboxItem(id);
        if (uiState.promotingInboxId === id) uiState.promotingInboxId = null;
        store?.toast?.('Inbox item deleted', 'info');
        await renderToday(container, ctx);
      } catch (err) {
        store?.toast?.(err?.message || 'Failed to delete inbox item', 'error');
      } finally {
        uiState.busyKey = null;
      }
    });
  });
}
