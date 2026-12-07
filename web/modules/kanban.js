import { escapeHtml, formatRelative, formatDate } from '../core/store.js';
import { openTaskDrawer } from '../core/drawer.js';

const DEFAULT_COLUMNS = ['backlog', 'todo', 'in_progress', 'in_review', 'done'];
const PRIORITIES = ['urgent', 'high', 'medium', 'low'];

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseDateLocal(dateStr) {
  if (!dateStr) return null;
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function isTaskOverdue(task) {
  if (!task.due_date || task.status === 'done') return false;
  const due = parseDateLocal(task.due_date);
  if (!due) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return due.getTime() < today.getTime();
}

function getDaysLeftBadge(endDateStr) {
  const end = parseDateLocal(endDateStr);
  if (!end) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.ceil((end.getTime() - today.getTime()) / 86400000);
  if (diffDays > 1) return { label: `${diffDays}d left`, overdue: false };
  if (diffDays === 1) return { label: '1d left', overdue: false };
  if (diffDays === 0) return { label: 'Ends today', overdue: false };
  return { label: `${Math.abs(diffDays)}d overdue`, overdue: true };
}

function hasBlockedReason(task) {
  return Boolean(String(task?.blocked_reason || '').trim());
}

function closeActiveModal() {
  const existing = document.querySelector('[data-pms-modal="kanban"]');
  if (existing) existing.remove();
}

function injectKanbanFallbackStyles() {
  if (document.getElementById('pms-kanban-agile-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-kanban-agile-styles';
  style.textContent = `
    :where(.module-kanban) { display: flex; flex-direction: column; gap: 0.85rem; }
    :where(.sprint-banner) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem 1.25rem;
      padding: 0.9rem 1.1rem;
      border-radius: var(--radius-md, 10px);
      border: 1px solid color-mix(in srgb, var(--accent, #6366f1) 40%, var(--border, #2d333b));
      background: linear-gradient(135deg, color-mix(in srgb, var(--accent, #6366f1) 12%, var(--surface, #161b22)), var(--surface, #161b22));
    }
    :where(.sprint-banner-main) { display: flex; flex-direction: column; gap: 0.25rem; min-width: 220px; flex: 1; }
    :where(.sprint-banner-title-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
    :where(.sprint-banner-title) { font-size: 0.98rem; font-weight: 700; color: var(--text, #e6edf3); }
    :where(.sprint-banner-goal) { font-size: 0.83rem; color: var(--text-muted, #8b949e); }
    :where(.sprint-banner-progress) { display: flex; flex-direction: column; gap: 0.35rem; min-width: 220px; flex: 0 1 320px; }
    :where(.sprint-banner-stats) { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; font-size: 0.78rem; color: var(--text-muted, #8b949e); }
    :where(.kanban-toolbar) {
      display: flex;
      flex-wrap: wrap;
      gap: 0.65rem;
      align-items: center;
      justify-content: space-between;
      padding: 0.75rem 0.9rem;
    }
    :where(.kanban-toolbar-left) { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; flex: 1; min-width: 240px; }
    :where(.kanban-toolbar-right) { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
    :where(.kanban-col-header-meta) { display: inline-flex; align-items: center; gap: 0.35rem; }
    :where(.kanban-col.wip-exceeded) {
      border-color: var(--danger, #ef4444);
      background: color-mix(in srgb, var(--danger, #ef4444) 7%, var(--bg-subtle, #0d1117));
    }
    :where(.wip-badge.wip-exceeded) {
      background: color-mix(in srgb, var(--danger, #ef4444) 18%, transparent);
      border-color: var(--danger, #ef4444);
      color: var(--danger, #ef4444);
      font-weight: 700;
    }
    :where(.wip-warning-note) {
      font-size: 0.72rem;
      font-weight: 600;
      color: var(--danger, #ef4444);
      padding: 0.15rem 0.45rem;
      border-radius: 6px;
      background: color-mix(in srgb, var(--danger, #ef4444) 10%, transparent);
    }
    :where(.kanban-card) { cursor: pointer; }
    :where(.kanban-card-title) { font-weight: 600; font-size: 0.92rem; line-height: 1.4; color: var(--text, #e6edf3); }
    :where(.recurrence-badge) {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 500;
      color: var(--text-muted, #8b949e);
      border: 1px solid var(--border, #2d333b);
      background: transparent;
      white-space: nowrap;
      cursor: default;
    }
    :where(.task-card-actions) {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      transition: opacity 0.15s ease;
    }
    :where(.kanban-delete-btn) {
      color: var(--text-faint, #67748b);
      padding: 2px 6px;
      min-height: 26px;
      line-height: 1;
    }
    :where(.kanban-delete-btn:hover) {
      color: var(--danger, #ef4444);
      background: var(--danger-bg, rgba(239, 68, 68, 0.12));
    }
    :where(.kanban-move-select) {
      width: auto;
      padding: 0.18rem 0.4rem;
      font-size: 0.74rem;
      color: var(--text-muted, #8b949e);
    }
    @media (hover: hover) and (pointer: fine) {
      :where(.kanban-card .task-card-actions) { opacity: 0; }
      :where(.kanban-card:hover .task-card-actions),
      :where(.kanban-card:focus-within .task-card-actions) { opacity: 1; }
    }
    @media (hover: none), (pointer: coarse), (max-width: 768px) {
      :where(.kanban-card .task-card-actions) { opacity: 1; }
    }
    :where(.kanban-card.blocked-card) {
      border-color: color-mix(in srgb, var(--danger, #ef4444) 65%, var(--border, #2d333b));
      background: color-mix(in srgb, var(--danger, #ef4444) 5%, var(--surface, #161b22));
    }
    :where(.blocked-banner) {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.22rem 0.55rem;
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--danger, #ef4444);
      background: color-mix(in srgb, var(--danger, #ef4444) 14%, transparent);
      border: 1px solid color-mix(in srgb, var(--danger, #ef4444) 40%, transparent);
      word-break: break-word;
    }
    :where(.points-pill) {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 7px;
      color: var(--accent, #6366f1);
      border-color: color-mix(in srgb, var(--accent, #6366f1) 45%, var(--border, #2d333b));
      background: color-mix(in srgb, var(--accent, #6366f1) 12%, transparent);
      cursor: default;
    }
    :where(.ac-pill) {
      font-size: 0.72rem;
      padding: 2px 7px;
      cursor: default;
    }
    :where(.inline-add) {
      padding: 0.45rem 0.6rem;
      font-size: 0.82rem;
      border-style: dashed;
      background: transparent;
    }
    :where(.inline-add:focus) {
      border-style: solid;
      background: var(--surface, #161b22);
    }
    :where(.star-btn) {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 28px;
      min-height: 28px;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid var(--border, #2d333b);
      background: var(--bg-subtle, rgba(148, 163, 184, 0.08));
      color: var(--text-muted, #8b949e);
      font-size: 0.9rem;
      line-height: 1;
      cursor: pointer;
      touch-action: manipulation;
      transition: color 0.14s, border-color 0.14s, background 0.14s;
    }
    :where(.star-btn:hover) {
      color: var(--text, #e6edf3);
      border-color: rgba(245, 158, 11, 0.5);
    }
    :where(.star-btn.active) {
      color: #fbbf24;
      border-color: rgba(245, 158, 11, 0.6);
      background: rgba(245, 158, 11, 0.16);
    }
    :where(.kanban-board) {
      -webkit-overflow-scrolling: touch;
      scroll-snap-type: x proximity;
    }
    :where(.kanban-card button, .kanban-card select) {
      touch-action: manipulation;
    }
    @media (max-width: 640px) {
      :where(.kanban-toolbar-left) { min-width: 0; width: 100%; }
      :where(.kanban-toolbar-right) { width: 100%; justify-content: space-between; }
      :where(.kanban-col) { flex: 0 0 84vw; min-width: 256px; scroll-snap-align: start; }
      :where(.star-btn) { min-width: 34px; min-height: 34px; }
      :where(.kanban-card [data-action="move-task"]) { min-height: 34px; padding: 0.25rem 0.55rem; font-size: 0.8rem; }
    }
  `;
  document.head.appendChild(style);
}

export async function render(container, ctx) {
  const { project, api, store } = ctx;
  closeActiveModal();
  injectKanbanFallbackStyles();

  const baseColumns =
    Array.isArray(project.columns) && project.columns.length > 0
      ? project.columns
      : DEFAULT_COLUMNS;

  let tasks = [];
  let sprints = [];
  let activeSprint = null;
  let boardScope = 'all';
  let scopeInitialized = false;
  let filterPriority = 'all';
  let blockedOnly = false;
  let searchQuery = '';
  let draggedTaskId = null;

  container.innerHTML = `
    <div class="module-kanban">
      <div data-role="sprint-banner-slot"></div>

      <div class="card kanban-toolbar">
        <div class="kanban-toolbar-left">
          <div class="pill-bar" data-role="scope-pills" role="group" aria-label="Board scope"></div>
          <input
            type="search"
            class="input"
            data-role="kanban-search"
            data-search="true"
            placeholder="Search tasks, tags, assignees, agents..."
            style="max-width:250px;flex:1;min-width:170px;"
          />
          <select class="select" data-role="kanban-priority" style="width:auto;min-width:138px;">
            <option value="all">All Priorities</option>
            ${PRIORITIES.map((p) => `<option value="${p}">${formatLabel(p)}</option>`).join('')}
          </select>
          <button
            type="button"
            class="pill"
            data-role="kanban-blocked-only"
            aria-pressed="false"
            title="Show only blocked tasks"
          >
            Blocked only
          </button>
        </div>
        <div class="kanban-toolbar-right">
          <span class="badge" data-role="kanban-count">0 tasks</span>
          <button
            type="button"
            class="btn btn-primary"
            data-action="new-task"
            data-quick-create-task="true"
          >+ New Task</button>
        </div>
      </div>

      <div data-role="kanban-error"></div>
      <div class="kanban-board" data-role="kanban-board"></div>
    </div>
  `;

  const bannerSlot = container.querySelector('[data-role="sprint-banner-slot"]');
  const scopePillsEl = container.querySelector('[data-role="scope-pills"]');
  const searchInput = container.querySelector('[data-role="kanban-search"]');
  const prioritySelect = container.querySelector('[data-role="kanban-priority"]');
  const blockedBtn = container.querySelector('[data-role="kanban-blocked-only"]');
  const countBadge = container.querySelector('[data-role="kanban-count"]');
  const errorEl = container.querySelector('[data-role="kanban-error"]');
  const boardEl = container.querySelector('[data-role="kanban-board"]');

  function showError(err) {
    const msg = err?.message || String(err || 'Request failed');
    errorEl.innerHTML = `<div class="card" style="border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);">${escapeHtml(msg)}</div>`;
  }

  function clearError() {
    errorEl.innerHTML = '';
  }

  function getColumns() {
    const cols = [...baseColumns];
    for (const t of tasks) {
      if (t.status && !cols.includes(t.status)) {
        cols.push(t.status);
      }
    }
    return cols;
  }

  function getScopedTasks() {
    if (boardScope === 'active_sprint' && activeSprint) {
      return tasks.filter((t) => t.sprint_id === activeSprint.id);
    }
    if (boardScope === 'backlog') {
      return tasks.filter((t) => !t.sprint_id);
    }
    return tasks;
  }

  function getFilteredTasks() {
    const q = searchQuery.trim().toLowerCase();
    return getScopedTasks().filter((t) => {
      if (filterPriority !== 'all' && t.priority !== filterPriority) {
        return false;
      }
      if (blockedOnly && !hasBlockedReason(t)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        t.title,
        t.description,
        t.assignee,
        t.claimed_by_agent,
        t.blocked_reason,
        ...(Array.isArray(t.tags) ? t.tags : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderScopePills() {
    const activeCount = activeSprint
      ? tasks.filter((t) => t.sprint_id === activeSprint.id).length
      : 0;
    const backlogCount = tasks.filter((t) => !t.sprint_id).length;

    scopePillsEl.innerHTML = `
      <button
        type="button"
        class="pill ${boardScope === 'active_sprint' ? 'active' : ''}"
        data-scope="active_sprint"
        ${activeSprint ? '' : 'disabled title="No active sprint"'}
      >
        Active Sprint${activeSprint ? ` (${activeCount})` : ''}
      </button>
      <button
        type="button"
        class="pill ${boardScope === 'all' ? 'active' : ''}"
        data-scope="all"
      >
        All Tasks (${tasks.length})
      </button>
      <button
        type="button"
        class="pill ${boardScope === 'backlog' ? 'active' : ''}"
        data-scope="backlog"
      >
        Backlog Only (${backlogCount})
      </button>
    `;
  }

  function renderSprintBanner() {
    if (!activeSprint) {
      bannerSlot.innerHTML = '';
      return;
    }

    const sprintTasks = tasks.filter((t) => t.sprint_id === activeSprint.id);
    const totalTasks = sprintTasks.length;
    const doneTasks = sprintTasks.filter((t) => t.status === 'done').length;
    const totalPts = sprintTasks.reduce((sum, t) => sum + (Number(t.story_points) || 0), 0);
    const donePts = sprintTasks
      .filter((t) => t.status === 'done')
      .reduce((sum, t) => sum + (Number(t.story_points) || 0), 0);

    const pct =
      totalPts > 0
        ? Math.round((donePts / totalPts) * 100)
        : totalTasks > 0
          ? Math.round((doneTasks / totalTasks) * 100)
          : 0;

    const startLabel = activeSprint.start_date ? formatDate(activeSprint.start_date) : '';
    const endLabel = activeSprint.end_date ? formatDate(activeSprint.end_date) : '';
    const dateRange =
      startLabel && endLabel
        ? `${startLabel} – ${endLabel}`
        : startLabel || endLabel || '';
    const daysBadge = activeSprint.end_date ? getDaysLeftBadge(activeSprint.end_date) : null;

    bannerSlot.innerHTML = `
      <section class="sprint-banner" aria-label="Active Sprint">
        <div class="sprint-banner-main">
          <div class="sprint-banner-title-row">
            <span class="badge" style="border-color:var(--accent, #6366f1);color:var(--accent, #6366f1);">Active Sprint</span>
            <span class="sprint-banner-title">${escapeHtml(activeSprint.name)}</span>
            ${dateRange ? `<span class="badge">${escapeHtml(dateRange)}</span>` : ''}
            ${
              daysBadge
                ? `<span class="badge" style="${daysBadge.overdue ? 'border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);' : ''}">${escapeHtml(daysBadge.label)}</span>`
                : ''
            }
          </div>
          ${
            activeSprint.goal
              ? `<div class="sprint-banner-goal">${escapeHtml(activeSprint.goal)}</div>`
              : ''
          }
        </div>

        <div class="sprint-banner-progress">
          <div class="sprint-banner-stats">
            <span><strong>${donePts} / ${totalPts} pts</strong> (${pct}%)</span>
            <span>${doneTasks} / ${totalTasks} tasks</span>
          </div>
          <div class="progress-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      </section>
    `;
  }

  function renderTaskCard(task, columns) {
    const overdue = isTaskOverdue(task);
    const blocked = hasBlockedReason(task);
    const tags = Array.isArray(task.tags) ? task.tags : [];
    const checklist = Array.isArray(task.checklist) ? task.checklist : [];
    const dueLabel = task.due_date ? formatDate(task.due_date) : '';
    const hasPoints =
      task.story_points !== null &&
      task.story_points !== undefined &&
      task.story_points !== '';

    const acDone = checklist.filter((item) => item && item.done).length;
    const acTotal = checklist.length;
    const sprintName =
      boardScope === 'all' && task.sprint_id
        ? sprints.find((s) => s.id === task.sprint_id)?.name || ''
        : '';
    const recurrenceText = String(task.recurrence || '').trim();

    return `
      <article
        class="kanban-card${blocked ? ' blocked-card' : ''}"
        draggable="true"
        data-task-id="${escapeHtml(task.id)}"
      >
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.35rem;">
            <span class="badge priority-${escapeHtml(task.priority || 'medium')}">${escapeHtml(formatLabel(task.priority || 'medium'))}</span>
            ${
              recurrenceText
                ? `<span class="recurrence-badge" title="Recurring: ${escapeHtml(recurrenceText)}">&#8635; ${escapeHtml(recurrenceText.toLowerCase())}</span>`
                : ''
            }
            ${
              hasPoints
                ? `<span class="pill points-pill" title="Story points">${escapeHtml(task.story_points)} pts</span>`
                : ''
            }
            ${
              acTotal > 0
                ? `<span class="pill ac-pill" title="Acceptance Criteria">&#10003; ${acDone}/${acTotal}</span>`
                : ''
            }
          </div>
          <div style="display:flex;align-items:center;gap:0.25rem;flex-shrink:0;">
            <button
              type="button"
              class="star-btn${task.is_focus ? ' active' : ''}"
              data-action="toggle-focus"
              data-id="${escapeHtml(task.id)}"
              aria-pressed="${task.is_focus ? 'true' : 'false'}"
              title="${task.is_focus ? "Remove from Today's Focus" : "Pin to Today's Focus"}"
            >&#9733;</button>
            <span class="task-card-actions">
              <button
                type="button"
                class="btn btn-sm btn-ghost kanban-delete-btn"
                data-action="delete-task"
                data-id="${escapeHtml(task.id)}"
                aria-label="Delete task"
                title="Delete task"
              >&times;</button>
            </span>
          </div>
        </div>

        ${
          blocked
            ? `<div class="blocked-banner">Blocked: ${escapeHtml(task.blocked_reason)}</div>`
            : ''
        }

        <div class="kanban-card-title">
          ${escapeHtml(task.title)}
        </div>

        ${
          task.description
            ? `<div style="font-size:0.81rem;color:var(--text-muted, #8b949e);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(task.description)}</div>`
            : ''
        }

        ${
          tags.length > 0 || sprintName
            ? `<div style="display:flex;flex-wrap:wrap;gap:0.25rem;">
                ${sprintName ? `<span class="pill" style="font-size:0.72rem;cursor:default;">${escapeHtml(sprintName)}</span>` : ''}
                ${tags.map((tag) => `<span class="pill" style="font-size:0.72rem;cursor:default;">${escapeHtml(tag)}</span>`).join('')}
              </div>`
            : ''
        }

        ${
          task.claimed_by_agent
            ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;padding:0.35rem 0.5rem;border-radius:6px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.24);font-size:0.78rem;">
                <span title="${task.claimed_at ? `Claimed ${escapeHtml(formatDate(task.claimed_at))}` : ''}">
                  <strong>Agent:</strong> ${escapeHtml(task.claimed_by_agent)}
                  ${task.claimed_at ? `<span style="opacity:0.75;">(${escapeHtml(formatRelative(task.claimed_at))})</span>` : ''}
                </span>
                <button type="button" class="btn btn-sm btn-ghost" data-action="release-claim" data-id="${escapeHtml(task.id)}">Release</button>
              </div>`
            : ''
        }

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.4rem;font-size:0.78rem;color:var(--text-muted, #8b949e);">
          <div style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;">
            ${task.assignee ? `<span>@${escapeHtml(task.assignee)}</span>` : ''}
            ${
              dueLabel
                ? `<span class="badge" style="${overdue ? 'border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);' : ''}">${overdue ? 'Overdue: ' : 'Due: '}${escapeHtml(dueLabel)}</span>`
                : ''
            }
          </div>
          <div class="task-card-actions">
            <select
              class="select kanban-move-select"
              data-action="move-task"
              data-id="${escapeHtml(task.id)}"
              aria-label="Move task column"
            >
              ${columns
                .map(
                  (col) =>
                    `<option value="${escapeHtml(col)}" ${col === task.status ? 'selected' : ''}>${escapeHtml(formatLabel(col))}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
      </article>
    `;
  }

  function renderBoard() {
    const columns = getColumns();
    const filtered = getFilteredTasks();
    const wipLimits =
      project.wip_limits && typeof project.wip_limits === 'object' ? project.wip_limits : {};

    countBadge.textContent = `${filtered.length} ${filtered.length === 1 ? 'task' : 'tasks'}`;

    boardEl.innerHTML = columns
      .map((col) => {
        const colTasks = filtered.filter((t) => t.status === col);
        const colPts = colTasks.reduce((sum, t) => sum + (Number(t.story_points) || 0), 0);
        const rawLimit = wipLimits[col];
        const limit =
          rawLimit !== undefined && rawLimit !== null && Number(rawLimit) > 0
            ? Number(rawLimit)
            : null;
        const wipExceeded = limit !== null && colTasks.length > limit;
        const wipLabel = limit !== null ? `${colTasks.length} / ${limit}` : `${colTasks.length}`;

        return `
          <section class="kanban-col${wipExceeded ? ' wip-exceeded' : ''}" data-col="${escapeHtml(col)}">
            <header class="kanban-col-header">
              <span>${escapeHtml(formatLabel(col))}</span>
              <span class="kanban-col-header-meta">
                <span class="badge" title="Column story points">${colPts} pts</span>
                <span
                  class="badge wip-badge${wipExceeded ? ' wip-exceeded' : ''}"
                  title="${wipExceeded ? `WIP limit exceeded (${colTasks.length}/${limit}) — Stop Starting, Start Finishing!` : limit !== null ? `WIP limit: ${limit}` : 'Task count'}"
                >${escapeHtml(wipLabel)}</span>
              </span>
            </header>
            ${
              wipExceeded
                ? `<div class="wip-warning-note">Stop Starting, Start Finishing! (${colTasks.length}/${limit})</div>`
                : ''
            }
            <div style="display:flex;flex-direction:column;gap:0.65rem;min-height:80px;">
              ${
                colTasks.length > 0
                  ? colTasks.map((t) => renderTaskCard(t, columns)).join('')
                  : `<div class="empty-state" style="padding:1rem;font-size:0.82rem;">Drop tasks here</div>`
              }
            </div>
            <input
              type="text"
              class="input inline-add"
              data-action="inline-add"
              data-col="${escapeHtml(col)}"
              placeholder="+ Add to ${escapeHtml(formatLabel(col))}..."
              aria-label="Quick add task to ${escapeHtml(formatLabel(col))}"
            />
          </section>
        `;
      })
      .join('');
  }

  function renderAll() {
    renderScopePills();
    renderSprintBanner();
    renderBoard();
  }

  async function rerender() {
    clearError();
    const [fetchedTasks, fetchedSprints] = await Promise.all([
      api.listTasks({ project_id: project.id }),
      api.listSprints(project.id),
    ]);
    tasks = Array.isArray(fetchedTasks) ? fetchedTasks : [];
    sprints = Array.isArray(fetchedSprints) ? fetchedSprints : [];
    activeSprint = sprints.find((s) => s.status === 'active') || null;

    if (!scopeInitialized) {
      boardScope = activeSprint ? 'active_sprint' : 'all';
      scopeInitialized = true;
    } else if (boardScope === 'active_sprint' && !activeSprint) {
      boardScope = 'all';
    }

    renderAll();
  }

  function openNewTaskModal() {
    closeActiveModal();
    const columns = getColumns();
    const defaultStatus = columns.includes('todo') ? 'todo' : columns[0];
    const defaultSprintId =
      boardScope === 'active_sprint' && activeSprint ? activeSprint.id : '';

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', 'kanban');
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="kanban-modal-title">
        <div class="modal-header">
          <h3 id="kanban-modal-title">New Task</h3>
          <button type="button" class="btn btn-sm btn-ghost" data-modal-close>&times;</button>
        </div>
        <form data-role="task-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Title *</label>
                <input class="input" name="title" required placeholder="Implement authentication flow" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Description</label>
                <textarea class="textarea" name="description" rows="3" placeholder="Details, acceptance criteria, or context..."></textarea>
              </div>
              <div class="field">
                <label class="field-label">Status</label>
                <select class="select" name="status">
                  ${columns
                    .map(
                      (col) =>
                        `<option value="${escapeHtml(col)}" ${defaultStatus === col ? 'selected' : ''}>${escapeHtml(formatLabel(col))}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Priority</label>
                <select class="select" name="priority">
                  ${PRIORITIES.map(
                    (p) =>
                      `<option value="${p}" ${p === 'medium' ? 'selected' : ''}>${formatLabel(p)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Sprint</label>
                <select class="select" name="sprint_id">
                  <option value="">Backlog (Unassigned)</option>
                  ${sprints
                    .map(
                      (s) =>
                        `<option value="${escapeHtml(s.id)}" ${defaultSprintId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.status)})</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Story Points</label>
                <input class="input" type="number" min="0" step="1" name="story_points" placeholder="e.g. 3" />
              </div>
              <div class="field">
                <label class="field-label">Assignee</label>
                <input class="input" name="assignee" placeholder="human / agent name" />
              </div>
              <div class="field">
                <label class="field-label">Due Date</label>
                <input class="input" type="date" name="due_date" />
              </div>
              <div class="field">
                <label class="field-label">Recurrence</label>
                <select class="select" name="recurrence">
                  <option value="">None</option>
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Blocked Reason</label>
                <input class="input" name="blocked_reason" placeholder="Leave empty unless blocked" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Tags (comma-separated)</label>
                <input class="input" name="tags" placeholder="backend, api, urgent" />
              </div>
            </div>
            <div data-role="modal-error"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary">Create Task</button>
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

    const form = backdrop.querySelector('[data-role="task-form"]');
    const modalError = backdrop.querySelector('[data-role="modal-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      modalError.innerHTML = '';
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;

      const description = String(fd.get('description') || '').trim();
      const status = String(fd.get('status') || defaultStatus);
      const priority = String(fd.get('priority') || 'medium');
      const sprintIdRaw = String(fd.get('sprint_id') || '').trim();
      const pointsRaw = String(fd.get('story_points') || '').trim();
      const assigneeRaw = String(fd.get('assignee') || '').trim();
      const dueRaw = String(fd.get('due_date') || '').trim();
      const recurrenceRaw = String(fd.get('recurrence') || '').trim();
      const blockedRaw = String(fd.get('blocked_reason') || '').trim();
      const tags = String(fd.get('tags') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        await api.createTask({
          project_id: project.id,
          title,
          description,
          status,
          priority,
          sprint_id: sprintIdRaw || null,
          story_points: pointsRaw !== '' ? Number(pointsRaw) : null,
          assignee: assigneeRaw || null,
          due_date: dueRaw || null,
          recurrence: recurrenceRaw || null,
          blocked_reason: blockedRaw || null,
          tags,
        });
        cleanup();
        await rerender();
      } catch (err) {
        submitBtn.disabled = false;
        modalError.innerHTML = `<div style="color:var(--danger, #ef4444);font-size:0.85rem;">${escapeHtml(err?.message || String(err))}</div>`;
      }
    });

    document.body.appendChild(backdrop);
    form.querySelector('input[name="title"]')?.focus();
  }

  scopePillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope]');
    if (!btn || btn.disabled) return;
    const nextScope = btn.getAttribute('data-scope');
    if (!nextScope || nextScope === boardScope) return;
    boardScope = nextScope;
    renderAll();
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderBoard();
  });

  prioritySelect.addEventListener('change', (e) => {
    filterPriority = e.target.value;
    renderBoard();
  });

  blockedBtn.addEventListener('click', () => {
    blockedOnly = !blockedOnly;
    blockedBtn.classList.toggle('active', blockedOnly);
    blockedBtn.setAttribute('aria-pressed', blockedOnly ? 'true' : 'false');
    renderBoard();
  });

  container.addEventListener('click', async (e) => {
    const newBtn = e.target.closest('[data-action="new-task"]');
    if (newBtn) {
      openNewTaskModal();
      return;
    }

    const focusBtn = e.target.closest('[data-action="toggle-focus"]');
    if (focusBtn) {
      e.stopPropagation();
      const id = focusBtn.getAttribute('data-id');
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      const nextFocus = !Boolean(task.is_focus);
      task.is_focus = nextFocus;
      focusBtn.classList.toggle('active', nextFocus);
      focusBtn.setAttribute('aria-pressed', nextFocus ? 'true' : 'false');
      focusBtn.disabled = true;
      try {
        await api.updateTask(id, { is_focus: nextFocus });
        if (typeof store?.toast === 'function') {
          store.toast(nextFocus ? "Pinned to Today's Focus" : "Removed from Today's Focus", 'success');
        }
        await rerender();
      } catch (err) {
        task.is_focus = !nextFocus;
        focusBtn.disabled = false;
        showError(err);
        renderBoard();
      }
      return;
    }

    const releaseBtn = e.target.closest('[data-action="release-claim"]');
    if (releaseBtn) {
      e.stopPropagation();
      const id = releaseBtn.getAttribute('data-id');
      releaseBtn.disabled = true;
      try {
        await api.updateTask(id, { release_claim: true });
        await rerender();
      } catch (err) {
        releaseBtn.disabled = false;
        showError(err);
      }
      return;
    }

    const deleteBtn = e.target.closest('[data-action="delete-task"]');
    if (deleteBtn) {
      e.stopPropagation();
      const id = deleteBtn.getAttribute('data-id');
      const task = tasks.find((t) => t.id === id);
      if (!confirm(`Delete task "${task?.title || id}"?`)) return;
      try {
        await api.deleteTask(id);
        await rerender();
      } catch (err) {
        showError(err);
      }
      return;
    }

    if (e.target.closest('button, select, input, textarea, a, label')) return;

    const card = e.target.closest('.kanban-card');
    if (card) {
      const id = card.getAttribute('data-task-id');
      const task = tasks.find((t) => t.id === id);
      if (task) {
        openTaskDrawer(task, {
          project,
          sprints,
          api,
          store,
          onChanged: rerender,
        });
      }
    }
  });

  boardEl.addEventListener('keydown', async (e) => {
    const input = e.target.closest('[data-action="inline-add"]');
    if (!input || e.key !== 'Enter') return;
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    const col = input.getAttribute('data-col');
    if (!col) return;

    input.disabled = true;
    try {
      const payload = {
        project_id: project.id,
        title,
        status: col,
        priority: 'medium',
      };
      if (boardScope === 'active_sprint' && activeSprint) {
        payload.sprint_id = activeSprint.id;
      }
      await api.createTask(payload);
      await rerender();
      const refreshedInput = Array.from(
        boardEl.querySelectorAll('[data-action="inline-add"]')
      ).find((el) => el.getAttribute('data-col') === col);
      refreshedInput?.focus();
    } catch (err) {
      input.disabled = false;
      showError(err);
    }
  });

  boardEl.addEventListener('change', async (e) => {
    const moveSelect = e.target.closest('[data-action="move-task"]');
    if (!moveSelect) return;
    const id = moveSelect.getAttribute('data-id');
    const targetCol = moveSelect.value;
    try {
      await api.updateTask(id, { status: targetCol });
      await rerender();
    } catch (err) {
      showError(err);
      renderBoard();
    }
  });

  boardEl.addEventListener('dragstart', (e) => {
    if (e.target.closest('button, select, input, textarea, a')) {
      e.preventDefault();
      return;
    }
    const card = e.target.closest('.kanban-card');
    if (!card) return;
    draggedTaskId = card.getAttribute('data-task-id');
    card.classList.add('dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggedTaskId || '');
    }
  });

  boardEl.addEventListener('dragend', (e) => {
    const card = e.target.closest('.kanban-card');
    if (card) card.classList.remove('dragging');
    draggedTaskId = null;
    boardEl.querySelectorAll('.kanban-col.drag-over').forEach((el) => el.classList.remove('drag-over'));
  });

  boardEl.addEventListener('dragover', (e) => {
    const col = e.target.closest('.kanban-col');
    if (!col) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    col.classList.add('drag-over');
  });

  boardEl.addEventListener('dragleave', (e) => {
    const col = e.target.closest('.kanban-col');
    if (!col) return;
    if (!col.contains(e.relatedTarget)) {
      col.classList.remove('drag-over');
    }
  });

  boardEl.addEventListener('drop', async (e) => {
    const col = e.target.closest('.kanban-col');
    if (!col) return;
    e.preventDefault();
    col.classList.remove('drag-over');
    const targetCol = col.getAttribute('data-col');
    const taskId = e.dataTransfer?.getData('text/plain') || draggedTaskId;
    draggedTaskId = null;
    if (!taskId || !targetCol) return;

    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === targetCol) return;

    try {
      await api.updateTask(taskId, { status: targetCol });
      await rerender();
    } catch (err) {
      showError(err);
    }
  });

  try {
    await rerender();
  } catch (err) {
    showError(err);
  }
}
