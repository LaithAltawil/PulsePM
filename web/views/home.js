import { escapeHtml, formatRelative, formatDate } from '../core/store.js';
import { openTaskDrawer } from '../core/drawer.js';

const DEFAULT_HOME_WIDGETS = ['kpis', 'agents', 'attention', 'projects'];

const DEFAULT_SPACES = [
  { id: 'dev', name: 'Engineering', icon: '⌘', color: '#6366f1' },
  { id: 'academic', name: 'Academic', icon: '◎', color: '#0ea5e9' },
  { id: 'life', name: 'Life', icon: '✦', color: '#10b981' },
];

const LIFECYCLE_TABS = [
  { id: 'active', label: 'Active' },
  { id: 'sidelined', label: 'Sidelined' },
  { id: 'completed', label: 'Completed' },
  { id: 'archived', label: 'Archived' },
  { id: 'all', label: 'All' },
];

const VALID_AGENT_STATES = new Set(['working', 'in_review', 'blocked', 'idle']);
const VALID_LIFECYCLES = new Set(['active', 'sidelined', 'completed', 'archived']);

const uiState = {
  lifecycleTab: 'active',
  domainTab: 'all',
  lastExternalDomain: null,
  searchQuery: '',
  heartbeatFormOpen: false,
  heartbeatDraft: {
    agent_id: 'claude-code-demo',
    agent_name: 'Claude Code',
    state: 'working',
    project_id: '',
    current_action: 'Inspecting project tasks and context',
    branch: 'main',
  },
  busyKey: null,
  feedback: null, // { kind: 'success' | 'error', text: string }
};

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

function getOrderedHomeWidgets(store) {
  const configured = store?.state?.preferences?.home_widgets;
  if (!Array.isArray(configured) || configured.length === 0) {
    return [...DEFAULT_HOME_WIDGETS];
  }
  const validIds = new Set(DEFAULT_HOME_WIDGETS);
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

function inferDomainFromTemplate(templateId) {
  const tpl = String(templateId || '').trim().toLowerCase();
  if (tpl === 'thesis' || tpl === 'research') return 'academic';
  if (tpl === 'life_area' || tpl === 'personal_sprint') return 'life';
  return 'dev';
}

function getProjectSpaceId(project) {
  const raw =
    typeof project === 'object' && project !== null
      ? project.domain || inferDomainFromTemplate(project.template_id)
      : project;
  const normalized = String(raw || '').trim().toLowerCase();
  return normalized || 'dev';
}

function resolveSpaceMeta(projectOrDomain, spaces, fallbackTemplateId = '') {
  const rawDomain =
    typeof projectOrDomain === 'object' && projectOrDomain !== null
      ? projectOrDomain.domain || inferDomainFromTemplate(projectOrDomain.template_id)
      : projectOrDomain || inferDomainFromTemplate(fallbackTemplateId);
  const key = String(rawDomain || '').trim().toLowerCase() || 'dev';
  const list = Array.isArray(spaces) && spaces.length > 0 ? spaces : DEFAULT_SPACES;
  const match = list.find((s) => String(s?.id || '').trim().toLowerCase() === key);
  if (match) {
    return {
      id: String(match.id || key).trim().toLowerCase(),
      name: match.name || match.id || key,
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

function sanitizeToken(value, allowedSet, fallback) {
  const normalized = String(value || '').trim().toLowerCase();
  return allowedSet.has(normalized) ? normalized : fallback;
}

function truncateText(text, maxLen = 160) {
  const str = String(text || '').trim();
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1).trimEnd()}…`;
}

function parseDueDateDays(dueDate) {
  if (!dueDate) return null;
  const raw = String(dueDate).trim();
  if (!raw) return null;

  let target;
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    target = new Date(Number(y), Number(m) - 1, Number(d));
  } else {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function formatCountdown(dueDate) {
  const days = parseDueDateDays(dueDate);
  if (days === null) {
    return { label: 'No due date', badgeClass: 'idle' };
  }
  if (days < 0) {
    const overdueDays = Math.abs(days);
    return { label: `${overdueDays}d overdue`, badgeClass: 'blocked' };
  }
  if (days === 0) {
    return { label: 'Due today', badgeClass: 'in_review' };
  }
  if (days === 1) {
    return { label: '1d left', badgeClass: 'in_review' };
  }
  if (days <= 7) {
    return { label: `${days}d left`, badgeClass: 'working' };
  }
  return { label: `${days}d left`, badgeClass: 'idle' };
}

function setFeedback(kind, text) {
  uiState.feedback = text ? { kind, text } : null;
}

async function refreshDashboard(ctx) {
  const { store, api } = ctx || {};
  if (typeof store?.refreshDashboard === 'function') {
    await store.refreshDashboard();
    return;
  }
  if (typeof store?.loadDashboard === 'function') {
    await store.loadDashboard();
    return;
  }
  if (typeof store?.refresh === 'function') {
    await store.refresh();
    return;
  }
  if (typeof api?.getDashboard === 'function' && typeof store?.setState === 'function') {
    const dashboard = await api.getDashboard();
    store.setState({ dashboard });
  }
}

async function sendHeartbeat(api, payload) {
  if (typeof api?.heartbeat === 'function') {
    return api.heartbeat(payload);
  }
  if (typeof api?.agentHeartbeat === 'function') {
    return api.agentHeartbeat(payload);
  }
  if (typeof api?.postAgentHeartbeat === 'function') {
    return api.postAgentHeartbeat(payload);
  }
  if (typeof api?.sendHeartbeat === 'function') {
    return api.sendHeartbeat(payload);
  }
  const res = await fetch('/api/agents/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Heartbeat failed (${res.status})`);
  }
  return data;
}

async function patchProjectLifecycle(api, projectId, lifecycle) {
  if (typeof api?.updateProject === 'function') {
    return api.updateProject(projectId, { lifecycle });
  }
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lifecycle }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Update failed (${res.status})`);
  }
  return data;
}

function navigateToProject(ctx, slug) {
  if (!slug) return;
  const hashPath = `#/project/${encodeURIComponent(slug)}`;
  if (typeof ctx?.navigate === 'function') {
    ctx.navigate(hashPath);
  } else {
    window.location.hash = hashPath;
  }
}

function injectHomeFallbackStyles() {
  if (document.getElementById('pms-home-fallback-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-home-fallback-styles';
  style.textContent = `
    :where(.home-view) { min-width: 0; display: flex; flex-direction: column; gap: 24px; }
    :where(.home-widget-section) { min-width: 0; }
    :where(.kpi-strip) { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
    :where(.kpi-card) { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; }
    :where(.kpi-label) { font-size: 0.76rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #98a4b8); }
    :where(.kpi-value) { font-size: 1.25rem; font-weight: 600; letter-spacing: -0.01em; line-height: 1.25; }
    :where(.kpi-sub) { font-size: 0.78rem; color: var(--text-faint, #67748b); }
    :where(.kpi-card.kpi-danger) { border-color: rgba(239, 68, 68, 0.45); background: color-mix(in srgb, var(--danger, #ef4444) 8%, var(--surface, #161c2a)); }
    :where(.kpi-card.kpi-danger .kpi-value) { color: var(--danger, #ef4444); }
    :where(.home-task-title-btn) { background: none; border: none; padding: 0; margin: 0; color: inherit; font: inherit; font-weight: 500; font-size: 0.93rem; text-align: left; cursor: pointer; text-decoration: underline; text-decoration-color: rgba(148, 163, 184, 0.35); text-underline-offset: 2px; }
    :where(.home-task-title-btn:hover) { color: var(--accent-hover, #818cf8); text-decoration-color: currentColor; }
    :where(.space-dot) { display: inline-block; width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0; background: var(--text-faint, #67748b); }
    :where(.space-icon) { font-size: 0.8rem; line-height: 1; opacity: 0.9; }
    :where(.space-pill) { display: inline-flex; align-items: center; gap: 6px; }
    :where(.space-badge) { display: inline-flex; align-items: center; gap: 5px; font-weight: 500; border: 1px solid var(--border, rgba(148, 163, 184, 0.16)); background: var(--bg-subtle, rgba(148, 163, 184, 0.08)); color: var(--text-muted, #98a4b8); }
    :where(.home-directory-header) { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
    :where(.home-directory-controls) { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
    :where(.home-filter-row) { display: flex; align-items: center; justify-content: space-between; gap: 10px 12px; flex-wrap: wrap; }
    :where(.home-pill-scroll) { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; max-width: 100%; }
    :where(.home-project-search-wrap) { min-width: 220px; flex: 1 1 260px; max-width: 340px; }
    :where(.home-project-card) { display: flex; flex-direction: column; gap: 10px; cursor: pointer; padding: 16px 18px; }
    :where(.home-card-header) { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    :where(.home-card-title-wrap) { min-width: 0; flex: 1 1 160px; display: flex; flex-direction: column; gap: 2px; }
    :where(.home-card-meta-line) { font-size: 0.76rem; color: var(--text-faint, #67748b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    :where(.home-card-health-line) { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; font-size: 0.77rem; color: var(--text-muted, #98a4b8); padding-top: 8px; border-top: 1px solid var(--border, rgba(148, 163, 184, 0.12)); }
    :where(.home-card-footer) { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--border, rgba(148, 163, 184, 0.14)); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-height: 36px; }
    :where(.home-card-actions), :where(.card-actions) { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; transition: opacity 0.15s ease; }
    @media (hover: hover) and (pointer: fine) {
      :where([data-project-card] .card-actions) { opacity: 0; }
      :where([data-project-card]:hover .card-actions),
      :where([data-project-card]:focus-within .card-actions) { opacity: 1; }
    }
    @media (hover: none), (pointer: coarse), (max-width: 768px) {
      :where([data-project-card] .card-actions) { opacity: 1; }
    }
    @media (max-width: 960px) { :where(.kpi-strip) { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 640px) {
      :where(.home-project-search-wrap) { max-width: none; min-width: 0; flex: 1 1 100%; }
      :where(.home-pill-scroll) { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; padding-bottom: 2px; }
      :where(.home-pill-scroll::-webkit-scrollbar) { display: none; }
      :where(.home-pill-scroll .pill) { flex: 0 0 auto; white-space: nowrap; min-height: 32px; }
      :where(.home-card-actions .btn) { min-height: 32px; }
    }
    @media (max-width: 560px) { :where(.kpi-strip) { grid-template-columns: 1fr; } }
  `;
  document.head.appendChild(style);
}

function renderFeedbackBanner() {
  if (!uiState.feedback) return '';
  const isErr = uiState.feedback.kind === 'error';
  const badgeClass = isErr ? 'badge-blocked' : 'badge-working';
  return `
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;" data-feedback-banner>
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        <span class="badge ${badgeClass}">${isErr ? 'Error' : 'Done'}</span>
        <span style="font-size:0.9rem;">${escapeHtml(uiState.feedback.text)}</span>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="dismiss-feedback" aria-label="Dismiss message">Dismiss</button>
    </div>
  `;
}

function renderKpiStrip(dashboard, reviewTasks, blockedTasks) {
  const activeSprints = Array.isArray(dashboard?.active_sprints) ? dashboard.active_sprints : [];
  const weeklyTasks = Number(dashboard?.weekly_completed_tasks || 0);
  const weeklyPoints = Number(dashboard?.weekly_completed_points || 0);
  const reviewCount = reviewTasks.length;
  const blockedCount = blockedTasks.length;

  const sprintPreview = activeSprints.length
    ? activeSprints
        .slice(0, 2)
        .map((s) => escapeHtml(s.name))
        .join(', ') + (activeSprints.length > 2 ? ` +${activeSprints.length - 2}` : '')
    : 'No active sprints';

  return `
    <section class="kpi-strip home-widget-section" aria-label="Agile Pulse">
      <div class="card kpi-card">
        <div class="kpi-label">Active Sprints</div>
        <div class="kpi-value">${activeSprints.length}</div>
        <div class="kpi-sub">${sprintPreview}</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Weekly Throughput</div>
        <div class="kpi-value">${weeklyTasks} tasks &middot; ${weeklyPoints} pts</div>
        <div class="kpi-sub">Completed in last 7d</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Needs Review</div>
        <div class="kpi-value">${reviewCount}</div>
        <div class="kpi-sub">${reviewCount > 0 ? 'Awaiting human sign-off' : 'Review queue clear'}</div>
      </div>
      <div class="card kpi-card${blockedCount > 0 ? ' kpi-danger' : ''}"${
        blockedCount > 0 ? ' style="border-color:var(--danger, #ef4444);"' : ''
      }>
        <div class="kpi-label">Blocked Tasks</div>
        <div class="kpi-value"${blockedCount > 0 ? ' style="color:var(--danger, #ef4444);"' : ''}>${blockedCount}</div>
        <div class="kpi-sub">${blockedCount > 0 ? 'Needs immediate triage' : 'No blocked tasks'}</div>
      </div>
    </section>
  `;
}

function renderAgentStrip(agents, projectsById, projects) {
  if (!agents.length) {
    const projectOptions = projects
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${
            uiState.heartbeatDraft.project_id === p.id ? 'selected' : ''
          }>${escapeHtml(p.name)}</option>`,
      )
      .join('');

    return `
      <section class="home-widget-section" aria-label="Live Multi-Agent Activity">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:1.02rem;font-weight:600;">Multi-Agent Activity</h2>
          <span class="pill">MCP: <code>pms mcp</code></span>
        </div>
        <div class="card empty-state" style="text-align:left;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;">
            <div style="max-width:680px;">
              <div style="font-weight:600;margin-bottom:4px;">No active agents reporting yet</div>
              <div style="font-size:0.9rem;opacity:0.85;">
                Claude Code, Codex, and Antigravity appear here automatically when connected via
                <code>pms mcp</code> and sending <code>agent_heartbeat</code> updates.
              </div>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-action="toggle-heartbeat-form"
            >
              ${uiState.heartbeatFormOpen ? 'Close Heartbeat Form' : 'Test Agent Heartbeat'}
            </button>
          </div>
          ${
            uiState.heartbeatFormOpen
              ? `
            <form id="home-heartbeat-form" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border);">
              <div class="grid grid-3" style="gap:10px;">
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem;">
                  <span>Agent Name</span>
                  <input class="input" name="agent_name" value="${escapeHtml(uiState.heartbeatDraft.agent_name)}" required />
                </label>
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem;">
                  <span>State</span>
                  <select class="input" name="state">
                    ${['working', 'in_review', 'blocked', 'idle']
                      .map(
                        (s) =>
                          `<option value="${s}" ${
                            uiState.heartbeatDraft.state === s ? 'selected' : ''
                          }>${s}</option>`,
                      )
                      .join('')}
                  </select>
                </label>
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem;">
                  <span>Project (optional)</span>
                  <select class="input" name="project_id">
                    <option value="">Unassigned</option>
                    ${projectOptions}
                  </select>
                </label>
              </div>
              <div class="grid grid-2" style="gap:10px;margin-top:10px;">
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem;">
                  <span>Current Action</span>
                  <input class="input" name="current_action" value="${escapeHtml(uiState.heartbeatDraft.current_action)}" />
                </label>
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem;">
                  <span>Git Branch</span>
                  <input class="input" name="branch" value="${escapeHtml(uiState.heartbeatDraft.branch)}" />
                </label>
              </div>
              <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
                <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-heartbeat-form">Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm" ${
                  uiState.busyKey === 'heartbeat' ? 'disabled' : ''
                }>
                  ${uiState.busyKey === 'heartbeat' ? 'Sending…' : 'Send Heartbeat'}
                </button>
              </div>
            </form>
          `
              : ''
          }
        </div>
      </section>
    `;
  }

  const cards = agents
    .map((agent) => {
      const state = sanitizeToken(agent.state, VALID_AGENT_STATES, 'idle');
      const project = agent.project_id ? projectsById.get(agent.project_id) : null;
      const projectHtml = project
        ? `<a href="#/project/${encodeURIComponent(project.slug)}" data-nav-slug="${escapeHtml(
            project.slug,
          )}" style="font-weight:500;text-decoration:none;">${escapeHtml(project.name)}</a>`
        : agent.project_id
        ? `<span>${escapeHtml(agent.project_id)}</span>`
        : `<span style="opacity:0.65;">Unassigned</span>`;

      return `
        <article class="card" style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:0.96rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${escapeHtml(agent.agent_name || agent.agent_id)}
            </strong>
            <span class="badge badge-${state}">${escapeHtml(state)}</span>
          </div>
          <div style="font-size:0.85rem;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="opacity:0.7;">Project:</span>
            ${projectHtml}
          </div>
          <div style="font-size:0.87rem;min-height:1.25em;opacity:0.9;">
            ${
              agent.current_action
                ? escapeHtml(truncateText(agent.current_action, 110))
                : '<span style="opacity:0.6;">No action reported</span>'
            }
          </div>
          <div class="pill-bar" style="margin-top:auto;justify-content:space-between;align-items:center;">
            <span class="pill" title="Git branch">
              ${agent.branch ? `branch: ${escapeHtml(agent.branch)}` : 'no branch'}
            </span>
            <span style="font-size:0.78rem;opacity:0.7;" title="${escapeHtml(agent.last_heartbeat || '')}">
              ${escapeHtml(formatRelative(agent.last_heartbeat))}
            </span>
          </div>
        </article>
      `;
    })
    .join('');

  return `
    <section class="home-widget-section" aria-label="Live Multi-Agent Activity">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
        <h2 style="margin:0;font-size:1.02rem;font-weight:600;">Live Multi-Agent Activity</h2>
        <span class="pill">${agents.length} agent${agents.length === 1 ? '' : 's'} connected</span>
      </div>
      <div class="grid grid-3">
        ${cards}
      </div>
    </section>
  `;
}

function renderAttentionInbox(reviewTasks, blockedTasks, recentBlockers, upcomingMilestones, projectsById) {
  if (!reviewTasks.length && !blockedTasks.length && !recentBlockers.length && !upcomingMilestones.length) {
    return '';
  }

  const reviewHtml = reviewTasks.length
    ? reviewTasks
        .map((task) => {
          const project = projectsById.get(task.project_id);
          const slug = project?.slug || '';
          const agentLabel = task.claimed_by_agent || task.assignee || 'Unclaimed';
          const statusToken = sanitizeToken(
            task.status,
            new Set(['in_review', 'advisor_review', 'in_progress', 'blocked', 'idle', 'working']),
            'in_review',
          );
          const badgeClass =
            statusToken === 'advisor_review' ? 'badge-in_review' : `badge-${statusToken}`;
          const isBusy = uiState.busyKey === `approve:${task.id}`;

          return `
            <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <button
                  type="button"
                  class="home-task-title-btn"
                  data-action="open-task-drawer"
                  data-task-id="${escapeHtml(task.id)}"
                  title="Inspect or edit task"
                >${escapeHtml(task.title)}</button>
                <span class="badge ${badgeClass}">${escapeHtml(task.status)}</span>
              </div>
              <div class="pill-bar">
                ${
                  project
                    ? `<span class="pill">${escapeHtml(project.name)}</span>`
                    : `<span class="pill">${escapeHtml(task.project_id)}</span>`
                }
                <span class="pill">Agent: ${escapeHtml(agentLabel)}</span>
                ${task.priority ? `<span class="pill">${escapeHtml(task.priority)}</span>` : ''}
                ${task.story_points != null ? `<span class="pill">${escapeHtml(String(task.story_points))} pts</span>` : ''}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-action="approve-task"
                  data-task-id="${escapeHtml(task.id)}"
                  ${isBusy ? 'disabled' : ''}
                >
                  ${isBusy ? 'Approving…' : 'Approve → Done'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-action="open-task-drawer"
                  data-task-id="${escapeHtml(task.id)}"
                >Details</button>
                ${
                  slug
                    ? `<button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        data-action="open-project"
                        data-slug="${escapeHtml(slug)}"
                      >Open</button>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state" style="padding:18px;">No tasks awaiting human review.</div>';

  const blockedTasksHtml = blockedTasks
    .map((task) => {
      const project = projectsById.get(task.project_id);
      const slug = project?.slug || '';
      const reasonText = task.blocked_reason ? truncateText(task.blocked_reason, 160) : '';
      return `
        <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <button
              type="button"
              class="home-task-title-btn"
              data-action="open-task-drawer"
              data-task-id="${escapeHtml(task.id)}"
              title="Open task drawer to triage or unblock"
            >${escapeHtml(task.title)}</button>
            <span class="badge badge-blocked">blocked task</span>
          </div>
          ${
            reasonText
              ? `<div style="font-size:0.85rem;color:var(--danger, #ef4444);">${escapeHtml(reasonText)}</div>`
              : '<div style="font-size:0.83rem;opacity:0.7;">No blocked reason specified</div>'
          }
          <div class="pill-bar" style="justify-content:space-between;align-items:center;">
            <div class="pill-bar">
              <span class="pill">${escapeHtml(project?.name || task.project_id)}</span>
              ${task.priority ? `<span class="pill">${escapeHtml(task.priority)}</span>` : ''}
              ${task.story_points != null ? `<span class="pill">${escapeHtml(String(task.story_points))} pts</span>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-action="open-task-drawer"
                data-task-id="${escapeHtml(task.id)}"
              >Unblock</button>
              ${
                slug
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-project" data-slug="${escapeHtml(
                      slug,
                    )}">Open</button>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const blockersHtml = recentBlockers
    .map((log) => {
      const project = projectsById.get(log.project_id);
      const slug = project?.slug || '';
      return `
        <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <strong style="font-size:0.92rem;font-weight:500;">${escapeHtml(log.title)}</strong>
            <span class="badge badge-blocked">blocker</span>
          </div>
          ${
            log.body
              ? `<div style="font-size:0.85rem;opacity:0.85;">${escapeHtml(truncateText(log.body, 140))}</div>`
              : ''
          }
          <div class="pill-bar" style="justify-content:space-between;align-items:center;">
            <div class="pill-bar">
              <span class="pill">${escapeHtml(project?.name || log.project_id)}</span>
              ${log.author ? `<span class="pill">by ${escapeHtml(log.author)}</span>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:0.78rem;opacity:0.7;">${escapeHtml(formatRelative(log.created_at))}</span>
              ${
                slug
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-project" data-slug="${escapeHtml(
                      slug,
                    )}">Open</button>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const milestonesHtml = upcomingMilestones
    .map((m) => {
      const project = projectsById.get(m.project_id);
      const slug = project?.slug || '';
      const countdown = formatCountdown(m.due_date);
      return `
        <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <strong style="font-size:0.92rem;font-weight:500;">${escapeHtml(m.title)}</strong>
            <span class="badge badge-${countdown.badgeClass}">${escapeHtml(countdown.label)}</span>
          </div>
          <div class="pill-bar" style="justify-content:space-between;align-items:center;">
            <div class="pill-bar">
              <span class="pill">${escapeHtml(project?.name || m.project_id)}</span>
              ${m.kind ? `<span class="pill">${escapeHtml(m.kind)}</span>` : ''}
              ${m.due_date ? `<span class="pill">${escapeHtml(formatDate(m.due_date))}</span>` : ''}
            </div>
            ${
              slug
                ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-project" data-slug="${escapeHtml(
                    slug,
                  )}">Open</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  const deadlinesBlock =
    blockedTasksHtml || blockersHtml || milestonesHtml
      ? `${blockedTasksHtml}${blockersHtml}${milestonesHtml}`
      : '<div class="empty-state" style="padding:18px;">No blockers or upcoming deadlines.</div>';

  return `
    <section class="home-widget-section" aria-label="Attention Inbox">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;">
        <h2 style="margin:0;font-size:1.02rem;font-weight:600;">Attention Inbox</h2>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <h3 style="margin:0;font-size:0.96rem;font-weight:600;">Needs Review</h3>
            <span class="pill">${reviewTasks.length}</span>
          </div>
          <div>${reviewHtml}</div>
        </div>
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <h3 style="margin:0;font-size:0.96rem;font-weight:600;">Blockers &amp; Upcoming Deadlines</h3>
            <span class="pill">${blockedTasks.length + recentBlockers.length + upcomingMilestones.length}</span>
          </div>
          <div>${deadlinesBlock}</div>
        </div>
      </div>
    </section>
  `;
}

function getLifecycleCounts(projects, domainFilter = 'all') {
  const counts = {
    active: 0,
    sidelined: 0,
    completed: 0,
    archived: 0,
    all: 0,
  };
  for (const p of projects) {
    const dom = getProjectSpaceId(p);
    if (domainFilter !== 'all' && dom !== domainFilter) continue;
    const lc = sanitizeToken(p.lifecycle, VALID_LIFECYCLES, 'active');
    counts[lc] += 1;
    counts.all += 1;
  }
  return counts;
}

function getDomainCounts(projects, lifecycleFilter = 'active') {
  const counts = { all: 0 };
  for (const p of projects) {
    const lc = sanitizeToken(p.lifecycle, VALID_LIFECYCLES, 'active');
    if (lifecycleFilter !== 'all' && lc !== lifecycleFilter) continue;
    const dom = getProjectSpaceId(p);
    counts[dom] = (counts[dom] || 0) + 1;
    counts.all += 1;
  }
  return counts;
}

function filterProjects(projects, spaces) {
  const query = uiState.searchQuery.trim().toLowerCase();
  return projects.filter((p) => {
    const lc = sanitizeToken(p.lifecycle, VALID_LIFECYCLES, 'active');
    if (uiState.lifecycleTab !== 'all' && lc !== uiState.lifecycleTab) {
      return false;
    }
    const dom = getProjectSpaceId(p);
    if (uiState.domainTab !== 'all' && dom !== uiState.domainTab) {
      return false;
    }
    if (!query) return true;
    const spaceMeta = resolveSpaceMeta(p, spaces);
    const haystack = [p.name, p.slug, p.description, p.resume_summary, dom, spaceMeta.name]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function renderProjectHealthBlock(health) {
  if (!health) return '';

  const openCount = Number(health.open_tasks || 0);
  const reviewCount = Number(health.in_review_tasks || 0);
  const blockedCount = Number(health.blocked_tasks || 0);

  let sprintHtml = '';
  if (health.active_sprint_name) {
    const donePts = Number(health.active_sprint_done_points || 0);
    const totalPts = Number(health.active_sprint_total_points || 0);
    const pct = totalPts > 0 ? Math.min(100, Math.max(0, Math.round((donePts / totalPts) * 100))) : 0;
    sprintHtml = `
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:0.76rem;color:var(--text-muted);">
          <span style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(
            health.active_sprint_name,
          )}</span>
          <span style="white-space:nowrap;">${donePts} / ${totalPts} pts</span>
        </div>
        <div class="progress-bar" style="height:4px;" title="${pct}% complete">
          <div class="progress-fill" style="width:${pct}%;"></div>
        </div>
      </div>
    `;
  }

  return `
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${sprintHtml}
      <div class="home-card-health-line">
        <span>${openCount} open</span>
        <span style="opacity:0.4;">&middot;</span>
        <span style="${reviewCount > 0 ? 'color:var(--warning, #f59e0b);font-weight:500;' : ''}">${reviewCount} review</span>
        <span style="opacity:0.4;">&middot;</span>
        <span style="${blockedCount > 0 ? 'color:var(--danger, #ef4444);font-weight:500;' : ''}">${blockedCount} blocked</span>
      </div>
    </div>
  `;
}

function renderProjectCard(project, activeAgentsByProject, moduleMap, templateMap, healthByProject, spaces) {
  const lifecycle = sanitizeToken(project.lifecycle, VALID_LIFECYCLES, 'active');
  const spaceMeta = resolveSpaceMeta(project, spaces);
  const templateObj = templateMap.get(project.template_id);
  const templateLabel = templateObj?.name || project.template_id || 'custom';
  const liveAgents = activeAgentsByProject.get(project.id) || [];
  const enabledModules = Array.isArray(project.enabled_modules) ? project.enabled_modules : [];
  const health = healthByProject.get(project.id);

  const liveAgentBadges = liveAgents
    .map((a) => {
      const st = sanitizeToken(a.state, VALID_AGENT_STATES, 'working');
      return `<span class="badge badge-${st}" title="${escapeHtml(a.current_action || st)}">${escapeHtml(
        a.agent_name || a.agent_id,
      )}: ${escapeHtml(st)}</span>`;
    })
    .join('');

  const moduleSummary = enabledModules
    .slice(0, 4)
    .map((modId) => moduleMap.get(modId)?.name || modId)
    .join(' · ');
  const extraModulesCount = enabledModules.length > 4 ? ` +${enabledModules.length - 4}` : '';

  const lifecycleActions =
    lifecycle === 'active'
      ? `
        <button type="button" class="btn btn-ghost btn-sm" data-action="set-lifecycle" data-project-id="${escapeHtml(
          project.id,
        )}" data-lifecycle="sidelined" ${
          uiState.busyKey === `lifecycle:${project.id}` ? 'disabled' : ''
        }>Sideline</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="set-lifecycle" data-project-id="${escapeHtml(
          project.id,
        )}" data-lifecycle="completed" ${
          uiState.busyKey === `lifecycle:${project.id}` ? 'disabled' : ''
        }>Complete</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="set-lifecycle" data-project-id="${escapeHtml(
          project.id,
        )}" data-lifecycle="archived" ${
          uiState.busyKey === `lifecycle:${project.id}` ? 'disabled' : ''
        }>Archive</button>
      `
      : `
        <button type="button" class="btn btn-primary btn-sm" data-action="set-lifecycle" data-project-id="${escapeHtml(
          project.id,
        )}" data-lifecycle="active" ${
          uiState.busyKey === `lifecycle:${project.id}` ? 'disabled' : ''
        }>Restore to Active</button>
      `;

  const resumeBlock = project.resume_summary
    ? `
      <div style="font-size:0.83rem;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-subtle);color:var(--text-muted);">
        <span style="font-weight:500;color:var(--text);">Resume:</span>
        ${escapeHtml(truncateText(project.resume_summary, 160))}
      </div>
    `
    : '';

  const descriptionBlock = project.description
    ? `<div style="font-size:0.86rem;color:var(--text-muted);line-height:1.45;">${escapeHtml(truncateText(project.description, 130))}</div>`
    : '';

  const spaceDotHtml = spaceMeta.color
    ? `<span class="space-dot" style="background:${escapeHtml(spaceMeta.color)};"></span>`
    : '';
  const spaceIconHtml = spaceMeta.icon
    ? `<span class="space-icon" aria-hidden="true">${escapeHtml(spaceMeta.icon)}</span>`
    : '';

  return `
    <article
      class="card home-project-card"
      data-project-card
      data-slug="${escapeHtml(project.slug)}"
    >
      <div class="home-card-header">
        <div class="home-card-title-wrap">
          <a
            href="#/project/${encodeURIComponent(project.slug)}"
            data-nav-slug="${escapeHtml(project.slug)}"
            style="font-weight:600;font-size:1rem;text-decoration:none;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);"
          >
            ${escapeHtml(project.name)}
          </a>
          <div class="home-card-meta-line" title="/${escapeHtml(project.slug)} · ${escapeHtml(templateLabel)}">
            /${escapeHtml(project.slug)} &middot; ${escapeHtml(templateLabel)}
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;flex-shrink:0;">
          <span class="badge space-badge" title="Space: ${escapeHtml(spaceMeta.name)}">
            ${spaceDotHtml}${spaceIconHtml}<span>${escapeHtml(spaceMeta.name)}</span>
          </span>
          ${
            lifecycle !== 'active'
              ? `<span class="badge badge-${lifecycle}">${escapeHtml(lifecycle)}</span>`
              : ''
          }
        </div>
      </div>

      ${liveAgentBadges ? `<div class="pill-bar">${liveAgentBadges}</div>` : ''}
      ${descriptionBlock}
      ${renderProjectHealthBlock(health)}
      ${resumeBlock}
      ${
        moduleSummary
          ? `<div class="home-card-meta-line" title="${escapeHtml(enabledModules.join(', '))}">${escapeHtml(
              moduleSummary + extraModulesCount,
            )}</div>`
          : ''
      }

      <div class="home-card-footer">
        <span style="font-size:0.76rem;color:var(--text-faint);" title="${escapeHtml(project.updated_at || '')}">
          Updated ${escapeHtml(formatRelative(project.updated_at))}
        </span>
        <div class="home-card-actions card-actions">
          ${lifecycleActions}
        </div>
      </div>
    </article>
  `;
}

function renderProjectsDirectory(projects, agents, modules, templates, healthByProject, spaces) {
  const counts = getLifecycleCounts(projects, uiState.domainTab);
  const domainCounts = getDomainCounts(projects, uiState.lifecycleTab);
  const filtered = filterProjects(projects, spaces);

  const moduleMap = new Map((modules || []).map((m) => [m.id, m]));
  const templateMap = new Map((templates || []).map((t) => [t.id, t]));
  const activeAgentsByProject = new Map();

  for (const agent of agents) {
    if (!agent.project_id) continue;
    const state = sanitizeToken(agent.state, VALID_AGENT_STATES, 'idle');
    if (state === 'idle') continue;
    const list = activeAgentsByProject.get(agent.project_id) || [];
    list.push(agent);
    activeAgentsByProject.set(agent.project_id, list);
  }

  const allActive = uiState.domainTab === 'all';
  const spacePills = [
    `
      <button
        type="button"
        class="pill space-pill${allActive ? ' active' : ''}"
        data-action="select-domain-tab"
        data-domain="all"
        aria-pressed="${allActive ? 'true' : 'false'}"
      >
        All (${domainCounts.all ?? 0})
      </button>
    `,
    ...spaces.map((space) => {
      const sid = String(space.id || '').trim().toLowerCase();
      const isActive = uiState.domainTab === sid;
      const safeColor = sanitizeColor(space.color);
      const dotHtml = safeColor
        ? `<span class="space-dot" style="background:${escapeHtml(safeColor)};"></span>`
        : '<span class="space-dot"></span>';
      const iconHtml = space.icon
        ? `<span class="space-icon" aria-hidden="true">${escapeHtml(space.icon)}</span>`
        : '';
      return `
        <button
          type="button"
          class="pill space-pill${isActive ? ' active' : ''}"
          data-action="select-domain-tab"
          data-domain="${escapeHtml(sid)}"
          aria-pressed="${isActive ? 'true' : 'false'}"
        >
          ${dotHtml}${iconHtml}<span>${escapeHtml(space.name || sid)} (${domainCounts[sid] ?? 0})</span>
        </button>
      `;
    }),
  ].join('');

  const tabsHtml = LIFECYCLE_TABS.map((tab) => {
    const isActive = uiState.lifecycleTab === tab.id;
    return `
      <button
        type="button"
        class="pill ${isActive ? 'btn-primary active' : ''}"
        style="cursor:pointer;border:none;"
        data-action="select-lifecycle-tab"
        data-tab="${tab.id}"
        aria-pressed="${isActive ? 'true' : 'false'}"
      >
        ${escapeHtml(tab.label)} (${counts[tab.id] ?? 0})
      </button>
    `;
  }).join('');

  const cardsHtml = filtered.length
    ? `<div class="grid grid-3">${filtered
        .map((p) => renderProjectCard(p, activeAgentsByProject, moduleMap, templateMap, healthByProject, spaces))
        .join('')}</div>`
    : `
      <div class="card empty-state">
        <div style="font-weight:600;margin-bottom:6px;">
          ${
            projects.length === 0
              ? 'No projects yet'
              : 'No matching projects in this view'
          }
        </div>
        <div style="font-size:0.9rem;opacity:0.8;margin-bottom:12px;">
          ${
            projects.length === 0
              ? 'Create a dev, thesis, research, life, or hybrid project, or import an exported JSON bundle.'
              : 'Try clearing the search query or switching space/lifecycle filters (projects are never hard-deleted).'
          }
        </div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          ${
            uiState.searchQuery
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-search">Clear Search</button>'
              : ''
          }
          ${
            uiState.domainTab !== 'all'
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="select-domain-tab" data-domain="all">Show All Spaces</button>'
              : ''
          }
          <button type="button" class="btn btn-primary btn-sm" data-action="new-project">+ New Project</button>
        </div>
      </div>
    `;

  return `
    <section class="home-widget-section" aria-label="Projects Directory">
      <div class="home-directory-header">
        <h2 style="margin:0;font-size:1.02rem;font-weight:600;">Projects Directory</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-action="new-project">+ New Project</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="trigger-import" ${
            uiState.busyKey === 'import' ? 'disabled' : ''
          }>
            ${uiState.busyKey === 'import' ? 'Importing…' : 'Import JSON'}
          </button>
          <input id="home-import-file" type="file" accept=".json,application/json" hidden />
        </div>
      </div>

      <div class="home-directory-controls">
        <div class="pill-bar home-pill-scroll" role="group" aria-label="Space filter">
          ${spacePills}
        </div>
        <div class="home-filter-row">
          <div class="pill-bar home-pill-scroll" role="tablist" aria-label="Project lifecycle filter">
            ${tabsHtml}
          </div>
          <div class="home-project-search-wrap">
            <input
              id="home-project-search"
              class="input"
              type="search"
              placeholder="Search name, slug, summary…"
              value="${escapeHtml(uiState.searchQuery)}"
              aria-label="Search projects"
            />
          </div>
        </div>
      </div>

      ${cardsHtml}
    </section>
  `;
}

function bindEvents(container) {
  if (container._homeBound) return;
  container._homeBound = true;

  const getCtx = () => container._homeCtx || {};
  const rerender = () => container._homePaint?.();

  container.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.id === 'home-project-search') {
      uiState.searchQuery = target.value;
      rerender();
      return;
    }

    const hbForm = target.closest('#home-heartbeat-form');
    if (hbForm && target.name) {
      uiState.heartbeatDraft[target.name] = target.value;
    }
  });

  container.addEventListener('change', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.id === 'home-import-file') {
      const file = target.files?.[0];
      target.value = '';
      if (!file) return;

      const ctx = getCtx();
      uiState.busyKey = 'import';
      setFeedback(null, '');
      rerender();

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const imported = await ctx.api.importProject(parsed);
        setFeedback('success', `Imported project "${imported?.name || file.name}".`);
        await refreshDashboard(ctx);
      } catch (err) {
        setFeedback('error', err?.message || 'Failed to import project JSON.');
      } finally {
        uiState.busyKey = null;
        rerender();
      }
    }
  });

  container.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.id !== 'home-heartbeat-form') return;
    event.preventDefault();

    const ctx = getCtx();
    const fd = new FormData(form);
    const agentName = String(fd.get('agent_name') || 'Claude Code').trim() || 'Claude Code';
    const agentId = agentName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'demo-agent';
    const projectIdRaw = String(fd.get('project_id') || '').trim();
    const payload = {
      agent_id: agentId,
      agent_name: agentName,
      project_id: projectIdRaw || null,
      task_id: null,
      state: String(fd.get('state') || 'working'),
      current_action: String(fd.get('current_action') || '').trim(),
      workspace: null,
      branch: String(fd.get('branch') || '').trim() || null,
      metadata: { source: 'web-test-heartbeat' },
    };

    uiState.heartbeatDraft = {
      agent_id: agentId,
      agent_name: agentName,
      state: payload.state,
      project_id: projectIdRaw,
      current_action: payload.current_action,
      branch: payload.branch || '',
    };
    uiState.busyKey = 'heartbeat';
    setFeedback(null, '');
    rerender();

    try {
      await sendHeartbeat(ctx.api, payload);
      uiState.heartbeatFormOpen = false;
      setFeedback('success', `Sent heartbeat for ${agentName}.`);
      await refreshDashboard(ctx);
    } catch (err) {
      setFeedback('error', err?.message || 'Failed to send test heartbeat.');
    } finally {
      uiState.busyKey = null;
      rerender();
    }
  });

  container.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const ctx = getCtx();

    const actionEl = target.closest('[data-action]');
    if (actionEl instanceof HTMLElement) {
      event.stopPropagation();
      const action = actionEl.dataset.action;

      if (action === 'dismiss-feedback') {
        setFeedback(null, '');
        rerender();
        return;
      }

      if (action === 'toggle-heartbeat-form') {
        uiState.heartbeatFormOpen = !uiState.heartbeatFormOpen;
        rerender();
        return;
      }

      if (action === 'select-domain-tab') {
        const raw = String(actionEl.dataset.domain || 'all').trim().toLowerCase();
        const spaces = getSpaces(ctx.store);
        const validSet = new Set(['all', ...spaces.map((s) => String(s.id || '').trim().toLowerCase())]);
        uiState.domainTab = validSet.has(raw) ? raw : 'all';
        rerender();
        return;
      }

      if (action === 'select-lifecycle-tab') {
        uiState.lifecycleTab = actionEl.dataset.tab || 'active';
        rerender();
        return;
      }

      if (action === 'clear-search') {
        uiState.searchQuery = '';
        rerender();
        return;
      }

      if (action === 'new-project') {
        ctx.openNewProjectModal?.();
        return;
      }

      if (action === 'trigger-import') {
        const input = container.querySelector('#home-import-file');
        if (input instanceof HTMLInputElement) {
          input.click();
        }
        return;
      }

      if (action === 'open-project') {
        navigateToProject(ctx, actionEl.dataset.slug);
        return;
      }

      if (action === 'open-task-drawer') {
        const taskId = actionEl.dataset.taskId;
        if (!taskId) return;
        const task = container._homeTasksById?.get(taskId);
        if (!task) return;
        const project = container._homeProjectsById?.get(task.project_id) || null;
        openTaskDrawer(task, {
          project,
          api: ctx.api,
          store: ctx.store,
          onSaved: () => refreshDashboard(ctx),
          onUpdated: () => refreshDashboard(ctx),
          onDeleted: () => refreshDashboard(ctx),
        });
        return;
      }

      if (action === 'approve-task') {
        const taskId = actionEl.dataset.taskId;
        if (!taskId) return;
        uiState.busyKey = `approve:${taskId}`;
        setFeedback(null, '');
        rerender();
        try {
          await ctx.api.updateTask(taskId, { status: 'done', release_claim: true });
          setFeedback('success', 'Task approved and marked done.');
          await refreshDashboard(ctx);
        } catch (err) {
          setFeedback('error', err?.message || 'Failed to approve task.');
        } finally {
          uiState.busyKey = null;
          rerender();
        }
        return;
      }

      if (action === 'set-lifecycle') {
        const projectId = actionEl.dataset.projectId;
        const lifecycle = actionEl.dataset.lifecycle;
        if (!projectId || !lifecycle) return;
        uiState.busyKey = `lifecycle:${projectId}`;
        setFeedback(null, '');
        rerender();
        try {
          await patchProjectLifecycle(ctx.api, projectId, lifecycle);
          setFeedback('success', `Project moved to ${lifecycle}.`);
          await refreshDashboard(ctx);
        } catch (err) {
          setFeedback('error', err?.message || 'Failed to update project lifecycle.');
        } finally {
          uiState.busyKey = null;
          rerender();
        }
        return;
      }
    }

    const navLink = target.closest('[data-nav-slug]');
    if (navLink instanceof HTMLElement) {
      event.preventDefault();
      event.stopPropagation();
      navigateToProject(ctx, navLink.dataset.navSlug);
      return;
    }

    const card = target.closest('[data-project-card]');
    if (card instanceof HTMLElement) {
      navigateToProject(ctx, card.dataset.slug);
    }
  });
}

export async function renderHome(container, ctx) {
  if (!container) return;
  injectHomeFallbackStyles();

  const syncExternalDomain = (activeCtx, spaces) => {
    const extDomain = activeCtx?.activeDomain ?? activeCtx?.store?.state?.activeDomain ?? null;
    if (extDomain !== null && extDomain !== undefined && extDomain !== uiState.lastExternalDomain) {
      uiState.lastExternalDomain = extDomain;
      const validSet = new Set(['all', ...spaces.map((s) => String(s.id || '').trim().toLowerCase())]);
      const normalized = String(extDomain || '').trim().toLowerCase();
      uiState.domainTab = validSet.has(normalized) ? normalized : 'all';
    }
  };

  const paint = () => {
    const activeCtx = container._homeCtx || ctx;
    const state = activeCtx?.store?.state || {};
    const spaces = getSpaces(activeCtx?.store);
    syncExternalDomain(activeCtx, spaces);

    // Ensure current domainTab remains valid if a space was removed
    const validSpaceIds = new Set(['all', ...spaces.map((s) => String(s.id || '').trim().toLowerCase())]);
    if (!validSpaceIds.has(uiState.domainTab)) {
      uiState.domainTab = 'all';
    }

    const dashboard = state.dashboard || {};
    const projects = Array.isArray(dashboard.projects) ? dashboard.projects : [];
    const agents = Array.isArray(dashboard.agents) ? dashboard.agents : [];
    const reviewTasks = Array.isArray(dashboard.review_tasks) ? dashboard.review_tasks : [];
    const blockedTasks = Array.isArray(dashboard.blocked_tasks) ? dashboard.blocked_tasks : [];
    const recentBlockers = Array.isArray(dashboard.recent_blockers) ? dashboard.recent_blockers : [];
    const upcomingMilestones = Array.isArray(dashboard.upcoming_milestones)
      ? dashboard.upcoming_milestones
      : [];
    const projectHealth = Array.isArray(dashboard.project_health) ? dashboard.project_health : [];
    const modules = Array.isArray(state.modules) ? state.modules : [];
    const templates = Array.isArray(state.templates) ? state.templates : [];

    const projectsById = new Map(projects.map((p) => [p.id, p]));
    const healthByProject = new Map(projectHealth.map((h) => [h.project_id, h]));
    const tasksById = new Map();
    for (const t of [...reviewTasks, ...blockedTasks]) {
      if (t?.id) tasksById.set(t.id, t);
    }
    container._homeProjectsById = projectsById;
    container._homeTasksById = tasksById;

    const activeEl = document.activeElement;
    const searchWasFocused = activeEl instanceof HTMLInputElement && activeEl.id === 'home-project-search';
    const selStart = searchWasFocused ? activeEl.selectionStart : null;
    const selEnd = searchWasFocused ? activeEl.selectionEnd : null;

    const widgetRenderers = {
      kpis: () => renderKpiStrip(dashboard, reviewTasks, blockedTasks),
      agents: () => renderAgentStrip(agents, projectsById, projects),
      attention: () =>
        renderAttentionInbox(reviewTasks, blockedTasks, recentBlockers, upcomingMilestones, projectsById),
      projects: () => renderProjectsDirectory(projects, agents, modules, templates, healthByProject, spaces),
    };

    const orderedWidgetIds = getOrderedHomeWidgets(activeCtx?.store);
    const widgetsHtml =
      orderedWidgetIds.length > 0
        ? orderedWidgetIds
            .map((id) => (typeof widgetRenderers[id] === 'function' ? widgetRenderers[id]() : ''))
            .join('')
        : `
          <div class="card empty-state">
            <div style="font-weight:600;margin-bottom:6px;">All Home widgets are hidden</div>
            <div style="font-size:0.9rem;color:var(--text-muted);margin-bottom:12px;">
              Enable widgets in Customize Studio to display your dashboard sections.
            </div>
            <a href="#/customize" class="btn btn-primary btn-sm">Open Customize Studio</a>
          </div>
        `;

    container.innerHTML = `
      <div class="home-view">
        ${renderFeedbackBanner()}
        ${widgetsHtml}
      </div>
    `;

    if (searchWasFocused) {
      const nextSearch = container.querySelector('#home-project-search');
      if (nextSearch instanceof HTMLInputElement) {
        nextSearch.focus();
        if (selStart !== null && selEnd !== null) {
          nextSearch.setSelectionRange(selStart, selEnd);
        }
      }
    }
  };

  container._homeCtx = ctx;
  container._homePaint = paint;
  bindEvents(container);
  paint();
}
