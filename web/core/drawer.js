import { api as defaultApi } from './api.js';
import { store as defaultStore, escapeHtml, formatRelative, formatDate } from './store.js';

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STORY_POINT_OPTIONS = [null, 1, 2, 3, 5, 8, 13];
const DEFAULT_COLUMNS = ['backlog', 'todo', 'in_progress', 'in_review', 'done'];

let activeDrawer = null;

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDuration(startIso, endIso) {
  if (!startIso) return '—';
  const startMs = Date.parse(startIso);
  if (Number.isNaN(startMs)) return '—';

  const parsedEnd = endIso ? Date.parse(endIso) : NaN;
  const endMs = Number.isNaN(parsedEnd) ? Date.now() : parsedEnd;
  const diffMs = Math.max(0, endMs - startMs);

  if (diffMs < 60_000) return '<1m';
  if (diffMs < 3_600_000) return `${Math.round(diffMs / 60_000)}m`;
  if (diffMs < 86_400_000) return `${(diffMs / 3_600_000).toFixed(1)}h`;
  return `${(diffMs / 86_400_000).toFixed(1)}d`;
}

function generateChecklistId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function injectDrawerFallbackStyles() {
  if (document.getElementById('pms-drawer-focus-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-drawer-focus-styles';
  style.textContent = `
    :where(.star-btn) {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 32px;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, #2d333b);
      background: var(--bg-subtle, rgba(148, 163, 184, 0.08));
      color: var(--text-muted, #8b949e);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      touch-action: manipulation;
      transition: color 0.14s, border-color 0.14s, background 0.14s, transform 0.1s;
    }
    :where(.star-btn:hover) {
      color: var(--text, #e6edf3);
      border-color: rgba(245, 158, 11, 0.5);
    }
    :where(.star-btn.active) {
      color: #fbbf24;
      border-color: rgba(245, 158, 11, 0.6);
      background: rgba(245, 158, 11, 0.15);
    }
    @media (max-width: 640px) {
      :where(.star-btn) { min-height: 36px; padding: 6px 12px; }
    }
  `;
  document.head.appendChild(style);
}

function normalizeTask(task) {
  return {
    ...task,
    is_focus: Boolean(task?.is_focus),
    recurrence: task?.recurrence || null,
    tags: Array.isArray(task?.tags) ? [...task.tags] : [],
    checklist: Array.isArray(task?.checklist)
      ? task.checklist.map((item) => ({
          id: item?.id || generateChecklistId(),
          text: String(item?.text || ''),
          done: Boolean(item?.done),
        }))
      : [],
  };
}

export function closeTaskDrawer() {
  if (!activeDrawer) {
    const stale = document.querySelector('.drawer-backdrop');
    if (stale) stale.remove();
    return;
  }
  if (activeDrawer.onKeyDown) {
    window.removeEventListener('keydown', activeDrawer.onKeyDown);
  }
  activeDrawer.backdrop?.remove();
  activeDrawer = null;
}

export async function openTaskDrawer(task, ctx = {}) {
  if (!task || !task.id) return;
  closeTaskDrawer();
  injectDrawerFallbackStyles();

  const api = ctx.api || defaultApi;
  const store = ctx.store || defaultStore;
  const onChanged =
    typeof ctx.onChanged === 'function'
      ? ctx.onChanged
      : typeof ctx.onUpdated === 'function'
        ? ctx.onUpdated
        : typeof ctx.onSaved === 'function'
          ? ctx.onSaved
          : typeof ctx.onDeleted === 'function'
            ? ctx.onDeleted
            : null;

  let currentTask = normalizeTask(task);
  let project = ctx.project || null;
  let sprints = Array.isArray(ctx.sprints) ? ctx.sprints : null;

  if (!project && currentTask.project_id) {
    try {
      project = await api.getProject(currentTask.project_id);
    } catch {
      project = null;
    }
  }

  if (!sprints) {
    const pid = project?.id || currentTask.project_id;
    if (pid) {
      try {
        const fetched = await api.listSprints(pid);
        sprints = Array.isArray(fetched) ? fetched : [];
      } catch {
        sprints = [];
      }
    } else {
      sprints = [];
    }
  }

  const baseColumns =
    Array.isArray(project?.columns) && project.columns.length > 0
      ? [...project.columns]
      : [...DEFAULT_COLUMNS];
  if (currentTask.status && !baseColumns.includes(currentTask.status)) {
    baseColumns.push(currentTask.status);
  }

  let selectedStoryPoints =
    currentTask.story_points === null || currentTask.story_points === undefined
      ? null
      : Number(currentTask.story_points);
  let comments = [];
  let commentsLoading = true;
  let commentsError = null;
  let saving = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Task Details');

  const dueValue = currentTask.due_date ? String(currentTask.due_date).slice(0, 10) : '';
  const tagsValue = currentTask.tags.join(', ');
  const isBlocked = Boolean(currentTask.blocked_reason && String(currentTask.blocked_reason).trim());

  backdrop.innerHTML = `
    <aside class="drawer">
      <div class="drawer-header">
        <div style="min-width:0;display:flex;flex-direction:column;gap:4px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="badge mono">${escapeHtml(currentTask.id)}</span>
            <span class="badge priority-${escapeHtml(currentTask.priority || 'medium')}" data-drawer-priority-badge>
              ${escapeHtml(formatLabel(currentTask.priority || 'medium'))}
            </span>
            <span class="text-faint" style="font-size:11.5px;">Ctrl+Enter to save · Esc to close</span>
          </div>
          <div class="text-muted" style="font-size:12px;">
            ${project ? `${escapeHtml(project.name)} · ` : ''}Created ${escapeHtml(formatRelative(currentTask.created_at))}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
          <button
            type="button"
            class="star-btn${currentTask.is_focus ? ' active' : ''}"
            data-action="toggle-focus"
            aria-pressed="${currentTask.is_focus ? 'true' : 'false'}"
            title="${currentTask.is_focus ? "Remove from Today's Focus" : "Pin to Today's Focus"}"
          >
            &#9733; Today's Focus
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-drawer-close aria-label="Close drawer">&times;</button>
        </div>
      </div>

      <div class="drawer-body">
        <div class="drawer-telemetry" data-drawer-telemetry></div>

        <div data-drawer-claim></div>

        <div class="drawer-section">
          <label class="field">
            <span class="field-label">Title</span>
            <input
              type="text"
              class="input"
              data-drawer-field="title"
              value="${escapeHtml(currentTask.title || '')}"
              placeholder="Task title"
              required
            />
          </label>
          <label class="field" style="margin-bottom:0;">
            <span class="field-label">Description</span>
            <textarea
              class="textarea"
              rows="4"
              data-drawer-field="description"
              placeholder="Add context, implementation notes, or links..."
            >${escapeHtml(currentTask.description || '')}</textarea>
          </label>
        </div>

        <div class="drawer-blocked-box${isBlocked ? ' is-blocked' : ''}" data-drawer-blocked-box>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;">
              <input type="checkbox" data-drawer-blocked-toggle ${isBlocked ? 'checked' : ''} />
              <span>Blocked / Impediment</span>
            </label>
            <button
              type="button"
              class="btn btn-danger btn-sm${isBlocked ? '' : ' hidden'}"
              data-action="clear-blocker"
            >
              Clear Blocker
            </button>
          </div>
          <input
            type="text"
            class="input"
            data-drawer-field="blocked_reason"
            value="${escapeHtml(currentTask.blocked_reason || '')}"
            placeholder="Describe what is blocking this task (leave empty if unblocked)..."
          />
        </div>

        <div class="drawer-section">
          <div class="form-grid">
            <label class="field">
              <span class="field-label">Status</span>
              <select class="select" data-drawer-field="status">
                ${baseColumns
                  .map(
                    (col) =>
                      `<option value="${escapeHtml(col)}"${col === currentTask.status ? ' selected' : ''}>${escapeHtml(formatLabel(col))}</option>`
                  )
                  .join('')}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Priority</span>
              <select class="select" data-drawer-field="priority">
                ${PRIORITIES.map(
                  (p) =>
                    `<option value="${escapeHtml(p)}"${p === (currentTask.priority || 'medium') ? ' selected' : ''}>${escapeHtml(formatLabel(p))}</option>`
                ).join('')}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Sprint</span>
              <select class="select" data-drawer-field="sprint_id">
                <option value=""${!currentTask.sprint_id ? ' selected' : ''}>Backlog</option>
                ${sprints
                  .map(
                    (sp) =>
                      `<option value="${escapeHtml(sp.id)}"${sp.id === currentTask.sprint_id ? ' selected' : ''}>${escapeHtml(sp.name)} (${escapeHtml(sp.status)})</option>`
                  )
                  .join('')}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Assignee</span>
              <input
                type="text"
                class="input"
                data-drawer-field="assignee"
                value="${escapeHtml(currentTask.assignee || '')}"
                placeholder="human or agent"
              />
            </label>

            <label class="field">
              <span class="field-label">Due Date</span>
              <input
                type="date"
                class="input"
                data-drawer-field="due_date"
                value="${escapeHtml(dueValue)}"
              />
            </label>

            <label class="field">
              <span class="field-label">Recurrence</span>
              <select class="select" name="recurrence" data-drawer-field="recurrence">
                <option value=""${!currentTask.recurrence ? ' selected' : ''}>None</option>
                <option value="daily"${currentTask.recurrence === 'daily' ? ' selected' : ''}>Daily</option>
                <option value="weekdays"${currentTask.recurrence === 'weekdays' ? ' selected' : ''}>Weekdays (Mon–Fri)</option>
                <option value="weekly"${currentTask.recurrence === 'weekly' ? ' selected' : ''}>Weekly</option>
                <option value="monthly"${currentTask.recurrence === 'monthly' ? ' selected' : ''}>Monthly</option>
              </select>
            </label>

            <label class="field">
              <span class="field-label">Tags (comma-separated)</span>
              <input
                type="text"
                class="input"
                data-drawer-field="tags"
                value="${escapeHtml(tagsValue)}"
                placeholder="api, frontend, bug"
              />
            </label>
          </div>

          <div class="field" style="margin-top:12px;margin-bottom:0;">
            <span class="field-label">Story Points</span>
            <div class="points-picker" data-drawer-points></div>
          </div>
        </div>

        <div class="drawer-section" data-drawer-checklist-section></div>

        <div class="drawer-section" data-drawer-comments-section></div>
      </div>

      <div class="drawer-footer">
        <button type="button" class="btn btn-danger btn-sm" data-action="delete-task">Delete Task</button>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="btn btn-ghost" data-drawer-close>Close</button>
          <button type="button" class="btn btn-primary" data-action="save-task">Save Changes</button>
        </div>
      </div>
    </aside>
  `;

  document.body.appendChild(backdrop);

  const telemetryEl = backdrop.querySelector('[data-drawer-telemetry]');
  const claimEl = backdrop.querySelector('[data-drawer-claim]');
  const pointsEl = backdrop.querySelector('[data-drawer-points]');
  const checklistEl = backdrop.querySelector('[data-drawer-checklist-section]');
  const commentsEl = backdrop.querySelector('[data-drawer-comments-section]');
  const blockedBoxEl = backdrop.querySelector('[data-drawer-blocked-box]');
  const blockedToggleEl = backdrop.querySelector('[data-drawer-blocked-toggle]');
  const blockedInputEl = backdrop.querySelector('[data-drawer-field="blocked_reason"]');
  const clearBlockerBtn = backdrop.querySelector('[data-action="clear-blocker"]');
  const prioritySelectEl = backdrop.querySelector('[data-drawer-field="priority"]');
  const priorityBadgeEl = backdrop.querySelector('[data-drawer-priority-badge]');
  const focusBtnEl = backdrop.querySelector('[data-action="toggle-focus"]');
  const saveBtn = backdrop.querySelector('[data-action="save-task"]');

  function syncFocusBtn() {
    if (!focusBtnEl) return;
    const isFocused = Boolean(currentTask.is_focus);
    focusBtnEl.classList.toggle('active', isFocused);
    focusBtnEl.setAttribute('aria-pressed', isFocused ? 'true' : 'false');
    focusBtnEl.title = isFocused ? "Remove from Today's Focus" : "Pin to Today's Focus";
  }

  function renderTelemetry() {
    if (!telemetryEl) return;
    const lead = formatDuration(currentTask.created_at, currentTask.completed_at);
    const cycle = currentTask.started_at
      ? formatDuration(currentTask.started_at, currentTask.completed_at)
      : 'Not started';
    const completedBadge = currentTask.completed_at
      ? `<span class="telemetry-pill" title="Completed ${escapeHtml(formatDate(currentTask.completed_at))}">Done ${escapeHtml(formatRelative(currentTask.completed_at))}</span>`
      : '';

    telemetryEl.innerHTML = `
      <span class="telemetry-pill" title="Created ${escapeHtml(currentTask.created_at || '')}">
        <span class="text-faint">Lead Time</span>
        <strong>${escapeHtml(lead)}</strong>
      </span>
      <span class="telemetry-pill" title="${currentTask.started_at ? `Started ${escapeHtml(currentTask.started_at)}` : 'Not started yet'}">
        <span class="text-faint">Cycle Time</span>
        <strong>${escapeHtml(cycle)}</strong>
      </span>
      ${completedBadge}
    `;
  }

  function renderClaimBadge() {
    if (!claimEl) return;
    if (!currentTask.claimed_by_agent) {
      claimEl.innerHTML = '';
      return;
    }
    const claimedAtText = currentTask.claimed_at ? formatRelative(currentTask.claimed_at) : '';
    claimEl.innerHTML = `
      <div class="drawer-claim-box">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap;">
          <span class="status-dot working"></span>
          <span style="font-size:12.5px;">
            Claimed by <strong>${escapeHtml(currentTask.claimed_by_agent)}</strong>
            ${claimedAtText ? `<span class="text-muted">(${escapeHtml(claimedAtText)})</span>` : ''}
          </span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="release-claim">Release Claim</button>
      </div>
    `;
  }

  function syncBlockedUi() {
    const hasReason = Boolean(blockedInputEl?.value.trim());
    blockedBoxEl?.classList.toggle('is-blocked', hasReason || Boolean(blockedToggleEl?.checked));
    clearBlockerBtn?.classList.toggle('hidden', !hasReason);
    if (blockedToggleEl && hasReason && !blockedToggleEl.checked) {
      blockedToggleEl.checked = true;
    }
  }

  function renderPointsPicker() {
    if (!pointsEl) return;
    pointsEl.innerHTML = STORY_POINT_OPTIONS.map((pts) => {
      const active = pts === null ? selectedStoryPoints === null : selectedStoryPoints === pts;
      const label = pts === null ? 'None' : String(pts);
      const valueAttr = pts === null ? '' : String(pts);
      return `
        <button
          type="button"
          class="point-btn${active ? ' active' : ''}"
          data-point-value="${escapeHtml(valueAttr)}"
          aria-pressed="${active ? 'true' : 'false'}"
        >
          ${escapeHtml(label)}
        </button>
      `;
    }).join('');
  }

  function renderChecklist() {
    if (!checklistEl) return;
    const list = currentTask.checklist;
    const total = list.length;
    const doneCount = list.filter((item) => item.done).length;
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

    checklistEl.innerHTML = `
      <div class="drawer-section-header">
        <span class="field-label">Acceptance Criteria / Checklist</span>
        <span class="count-pill">${doneCount} / ${total} done</span>
      </div>
      ${
        total > 0
          ? `<div class="progress-bar" style="margin-bottom:8px;"><div class="progress-fill" style="width:${pct}%;"></div></div>`
          : ''
      }
      <div class="checklist">
        ${list
          .map(
            (item) => `
          <div class="checklist-item${item.done ? ' done' : ''}" data-chk-id="${escapeHtml(item.id)}">
            <input type="checkbox" data-action="toggle-chk" data-chk-id="${escapeHtml(item.id)}" ${item.done ? 'checked' : ''} />
            <span class="checklist-text" style="flex:1;min-width:0;word-break:break-word;">${escapeHtml(item.text)}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-action="delete-chk" data-chk-id="${escapeHtml(item.id)}" aria-label="Remove item">&times;</button>
          </div>
        `
          )
          .join('')}
      </div>
      <div class="inline-add">
        <input
          type="text"
          class="inline-add-input"
          data-drawer-new-chk
          placeholder="+ Add acceptance criterion..."
        />
      </div>
    `;
  }

  function renderComments() {
    if (!commentsEl) return;
    let bodyHtml = '';
    if (commentsLoading) {
      bodyHtml = `<div class="text-muted" style="font-size:12.5px;">Loading activity…</div>`;
    } else if (commentsError) {
      bodyHtml = `<div style="color:var(--danger);font-size:12.5px;">${escapeHtml(commentsError)}</div>`;
    } else if (comments.length === 0) {
      bodyHtml = `<div class="text-faint" style="font-size:12.5px;">No comments or activity on this task yet.</div>`;
    } else {
      bodyHtml = `
        <div class="drawer-comments">
          ${comments
            .map((log) => {
              const showTitle = log.title && log.title !== 'Comment';
              return `
                <div class="drawer-comment-item">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="font-size:12.5px;">${escapeHtml(log.author || 'unknown')}</strong>
                      <span class="badge">${escapeHtml(log.kind || 'progress')}</span>
                    </div>
                    <span class="text-faint" style="font-size:11.5px;" title="${escapeHtml(log.created_at || '')}">
                      ${escapeHtml(formatRelative(log.created_at))}
                    </span>
                  </div>
                  ${showTitle ? `<div style="font-weight:600;font-size:12.5px;margin-bottom:2px;">${escapeHtml(log.title)}</div>` : ''}
                  ${log.body ? `<div style="font-size:13px;white-space:pre-wrap;word-break:break-word;">${escapeHtml(log.body)}</div>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }

    commentsEl.innerHTML = `
      <div class="drawer-section-header">
        <span class="field-label">Comments &amp; Activity</span>
        <span class="count-pill">${comments.length}</span>
      </div>
      ${bodyHtml}
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px;">
        <textarea
          class="textarea"
          rows="2"
          data-drawer-comment-input
          placeholder="Add a comment or progress note... (Ctrl+Enter to post)"
        ></textarea>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="post-comment">Post Comment</button>
        </div>
      </div>
    `;
  }

  async function loadComments() {
    commentsLoading = true;
    commentsError = null;
    renderComments();
    try {
      const allLogs = await api.listLogs({ project_id: currentTask.project_id, limit: 100 });
      comments = (Array.isArray(allLogs) ? allLogs : []).filter(
        (log) => log.task_id === currentTask.id
      );
    } catch (err) {
      commentsError = err?.message || 'Failed to load activity';
    } finally {
      commentsLoading = false;
      renderComments();
    }
  }

  async function persistChecklist(nextChecklist, refocusInlineInput = false) {
    const prevChecklist = currentTask.checklist;
    currentTask.checklist = nextChecklist;
    renderChecklist();
    if (refocusInlineInput) {
      backdrop.querySelector('[data-drawer-new-chk]')?.focus();
    }
    try {
      const updated = await api.updateTask(currentTask.id, { checklist: nextChecklist });
      if (updated) {
        currentTask = normalizeTask({ ...currentTask, ...updated });
      }
      await onChanged?.(currentTask, 'updated');
    } catch (err) {
      currentTask.checklist = prevChecklist;
      renderChecklist();
      store.toast(err?.message || 'Failed to update checklist', 'error');
    }
  }

  async function saveTaskDetails() {
    if (saving) return;
    const titleEl = backdrop.querySelector('[data-drawer-field="title"]');
    const title = titleEl?.value.trim() || '';
    if (!title) {
      store.toast('Task title is required', 'error');
      titleEl?.focus();
      return;
    }

    const description = backdrop.querySelector('[data-drawer-field="description"]')?.value ?? '';
    const status = backdrop.querySelector('[data-drawer-field="status"]')?.value || currentTask.status;
    const priority = backdrop.querySelector('[data-drawer-field="priority"]')?.value || 'medium';
    const sprintRaw = backdrop.querySelector('[data-drawer-field="sprint_id"]')?.value || '';
    const assigneeRaw = backdrop.querySelector('[data-drawer-field="assignee"]')?.value.trim() || '';
    const dueRaw = backdrop.querySelector('[data-drawer-field="due_date"]')?.value.trim() || '';
    const recurrenceRaw = backdrop.querySelector('[data-drawer-field="recurrence"]')?.value || '';
    const tagsRaw = backdrop.querySelector('[data-drawer-field="tags"]')?.value || '';
    const blockedRaw = blockedInputEl?.value.trim() || '';

    const tags = tagsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      title,
      description,
      status,
      priority,
      sprint_id: sprintRaw || null,
      story_points: selectedStoryPoints,
      assignee: assigneeRaw || null,
      due_date: dueRaw || null,
      recurrence: recurrenceRaw || null,
      tags,
      blocked_reason: blockedRaw || null,
    };

    saving = true;
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
    }

    try {
      const updated = await api.updateTask(currentTask.id, payload);
      if (updated) {
        currentTask = normalizeTask({ ...currentTask, ...updated });
      }
      renderTelemetry();
      syncBlockedUi();
      syncFocusBtn();
      store.toast('Task saved', 'success');
      await onChanged?.(currentTask, 'updated');
    } catch (err) {
      store.toast(err?.message || 'Failed to save task', 'error');
    } finally {
      saving = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Changes';
      }
    }
  }

  async function postComment() {
    const input = backdrop.querySelector('[data-drawer-comment-input]');
    const body = input?.value.trim() || '';
    if (!body) {
      input?.focus();
      return;
    }

    const postBtn = backdrop.querySelector('[data-action="post-comment"]');
    if (postBtn) postBtn.disabled = true;

    try {
      const created = await api.addLog({
        project_id: currentTask.project_id,
        task_id: currentTask.id,
        kind: 'progress',
        author: 'human',
        title: 'Comment',
        body,
      });
      if (created) {
        comments = [created, ...comments];
      } else {
        await loadComments();
      }
      renderComments();
      store.toast('Comment posted', 'success');
      await onChanged?.(currentTask, 'commented');
    } catch (err) {
      store.toast(err?.message || 'Failed to post comment', 'error');
      if (postBtn) postBtn.disabled = false;
    }
  }

  renderTelemetry();
  renderClaimBadge();
  renderPointsPicker();
  renderChecklist();
  renderComments();
  loadComments();

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeTaskDrawer();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      const activeEl = document.activeElement;
      if (activeEl && activeEl.matches('[data-drawer-comment-input]')) {
        e.preventDefault();
        postComment();
        return;
      }
      if (backdrop.contains(activeEl) || activeEl === document.body) {
        e.preventDefault();
        saveTaskDetails();
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);
  activeDrawer = { backdrop, onKeyDown };

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) {
      closeTaskDrawer();
    }
  });

  prioritySelectEl?.addEventListener('change', () => {
    if (!priorityBadgeEl) return;
    const p = prioritySelectEl.value || 'medium';
    priorityBadgeEl.className = `badge priority-${p}`;
    priorityBadgeEl.textContent = formatLabel(p);
  });

  blockedInputEl?.addEventListener('input', () => {
    if (blockedToggleEl) {
      blockedToggleEl.checked = Boolean(blockedInputEl.value.trim());
    }
    syncBlockedUi();
  });

  blockedToggleEl?.addEventListener('change', async () => {
    if (blockedToggleEl.checked) {
      blockedBoxEl?.classList.add('is-blocked');
      blockedInputEl?.focus();
    } else if (blockedInputEl?.value.trim()) {
      blockedInputEl.value = '';
      syncBlockedUi();
      if (currentTask.blocked_reason) {
        try {
          const updated = await api.updateTask(currentTask.id, { blocked_reason: null });
          if (updated) currentTask = normalizeTask({ ...currentTask, ...updated });
          store.toast('Blocker cleared', 'success');
          await onChanged?.(currentTask, 'updated');
        } catch (err) {
          store.toast(err?.message || 'Failed to clear blocker', 'error');
        }
      }
    } else {
      syncBlockedUi();
    }
  });

  backdrop.addEventListener('click', async (e) => {
    if (e.target.closest('[data-drawer-close]')) {
      closeTaskDrawer();
      return;
    }

    if (e.target.closest('[data-action="toggle-focus"]')) {
      const prevFocus = Boolean(currentTask.is_focus);
      const nextFocus = !prevFocus;
      currentTask.is_focus = nextFocus;
      syncFocusBtn();
      if (focusBtnEl) focusBtnEl.disabled = true;
      try {
        const updated = await api.updateTask(currentTask.id, { is_focus: nextFocus });
        if (updated) {
          currentTask = normalizeTask({ ...currentTask, ...updated });
        }
        syncFocusBtn();
        store.toast(nextFocus ? "Pinned to Today's Focus" : "Removed from Today's Focus", 'success');
        await onChanged?.(currentTask, 'updated');
      } catch (err) {
        currentTask.is_focus = prevFocus;
        syncFocusBtn();
        store.toast(err?.message || "Failed to update Today's Focus", 'error');
      } finally {
        if (focusBtnEl) focusBtnEl.disabled = false;
      }
      return;
    }

    const pointBtn = e.target.closest('[data-point-value]');
    if (pointBtn) {
      const raw = pointBtn.getAttribute('data-point-value');
      selectedStoryPoints = raw === '' ? null : Number(raw);
      renderPointsPicker();
      return;
    }

    if (e.target.closest('[data-action="save-task"]')) {
      await saveTaskDetails();
      return;
    }

    if (e.target.closest('[data-action="clear-blocker"]')) {
      if (blockedInputEl) blockedInputEl.value = '';
      if (blockedToggleEl) blockedToggleEl.checked = false;
      syncBlockedUi();
      if (currentTask.blocked_reason) {
        try {
          const updated = await api.updateTask(currentTask.id, { blocked_reason: null });
          if (updated) currentTask = normalizeTask({ ...currentTask, ...updated });
          store.toast('Blocker cleared', 'success');
          await onChanged?.(currentTask, 'updated');
        } catch (err) {
          store.toast(err?.message || 'Failed to clear blocker', 'error');
        }
      }
      return;
    }

    if (e.target.closest('[data-action="release-claim"]')) {
      const btn = e.target.closest('[data-action="release-claim"]');
      btn.disabled = true;
      try {
        const updated = await api.updateTask(currentTask.id, { release_claim: true });
        if (updated) {
          currentTask = normalizeTask({ ...currentTask, ...updated });
        } else {
          currentTask.claimed_by_agent = null;
          currentTask.claimed_at = null;
        }
        renderClaimBadge();
        store.toast('Agent claim released', 'success');
        await onChanged?.(currentTask, 'updated');
      } catch (err) {
        btn.disabled = false;
        store.toast(err?.message || 'Failed to release claim', 'error');
      }
      return;
    }

    const deleteChkBtn = e.target.closest('[data-action="delete-chk"]');
    if (deleteChkBtn) {
      const id = deleteChkBtn.getAttribute('data-chk-id');
      const next = currentTask.checklist.filter((item) => item.id !== id);
      await persistChecklist(next);
      return;
    }

    if (e.target.closest('[data-action="post-comment"]')) {
      await postComment();
      return;
    }

    if (e.target.closest('[data-action="delete-task"]')) {
      if (!window.confirm(`Delete task "${currentTask.title}"?`)) return;
      try {
        await api.deleteTask(currentTask.id);
        closeTaskDrawer();
        store.toast('Task deleted', 'info');
        await onChanged?.(null, 'deleted');
      } catch (err) {
        store.toast(err?.message || 'Failed to delete task', 'error');
      }
    }
  });

  backdrop.addEventListener('change', async (e) => {
    const chk = e.target.closest('[data-action="toggle-chk"]');
    if (!chk) return;
    const id = chk.getAttribute('data-chk-id');
    const next = currentTask.checklist.map((item) =>
      item.id === id ? { ...item, done: chk.checked } : item
    );
    await persistChecklist(next);
  });

  backdrop.addEventListener('keydown', async (e) => {
    const newChkInput = e.target.closest('[data-drawer-new-chk]');
    if (newChkInput && e.key === 'Enter') {
      e.preventDefault();
      const text = newChkInput.value.trim();
      if (!text) return;
      const next = [
        ...currentTask.checklist,
        { id: generateChecklistId(), text, done: false },
      ];
      newChkInput.value = '';
      await persistChecklist(next, true);
    }
  });

  requestAnimationFrame(() => {
    backdrop.querySelector('[data-drawer-field="title"]')?.focus();
  });
}
