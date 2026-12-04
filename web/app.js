import { api } from './core/api.js';
import { store, escapeHtml, formatRelative, formatDate } from './core/store.js';
import { initPalette } from './core/palette.js';
import { initShortcuts } from './core/shortcuts.js';

const DOMAIN_STORAGE_KEY = 'pms_domain';
const VALID_DOMAINS = new Set(['all', 'dev', 'academic', 'life']);
const VALID_PROJECT_DOMAINS = new Set(['dev', 'academic', 'life']);

let paletteHandle = null;
let shortcutsHandle = null;
let routeGeneration = 0;
let activeModalBackdrop = null;
let sidebarOpenMobile = false;
let initializedListeners = false;
let authEnabled = false;
let authenticated = false;
let authGateOpen = false;
let activeDomain = loadInitialDomain();

store.state.activeDomain = activeDomain;

function loadInitialDomain() {
  try {
    const saved = localStorage.getItem(DOMAIN_STORAGE_KEY);
    if (saved && VALID_DOMAINS.has(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return 'all';
}

function inferDomainFromTemplate(templateId) {
  if (templateId === 'thesis' || templateId === 'research') return 'academic';
  if (templateId === 'life_area' || templateId === 'personal_sprint') return 'life';
  return 'dev';
}

function getProjectDomain(project) {
  const d = project?.domain;
  if (VALID_PROJECT_DOMAINS.has(d)) return d;
  return inferDomainFromTemplate(project?.template_id);
}

function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num < 0) return '—';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === target) {
    renderRoute();
  } else {
    window.location.hash = target;
  }
}

function parseRoute() {
  const raw = window.location.hash ? window.location.hash.slice(1) : '/';
  const [rawPath, rawSearch = ''] = raw.split('?');
  const path = rawPath || '/';
  const query = new URLSearchParams(rawSearch);

  if (path === '/' || path === '') {
    if (query.has('lifecycle')) {
      return { name: 'projects', path: '/projects', query };
    }
    return { name: 'today', path: '/today', query };
  }

  if (path === '/today' || path === '/today/') {
    return { name: 'today', path: '/today', query };
  }

  if (path === '/projects' || path === '/projects/') {
    return { name: 'projects', path: '/projects', query };
  }

  if (path === '/review' || path === '/review/') {
    return { name: 'review', path: '/review', query };
  }

  const projectMatch = /^\/project\/([^/]+)\/?$/.exec(path);
  if (projectMatch) {
    return {
      name: 'project',
      path,
      projectId: decodeURIComponent(projectMatch[1]),
      query,
    };
  }

  return { name: 'not_found', path, query };
}

function getAgentBadgeClass(state) {
  switch (state) {
    case 'working':
    case 'in_review':
    case 'blocked':
    case 'idle':
      return state;
    default:
      return 'idle';
  }
}

function pickProjectAgentState(agents, projectId) {
  const matching = agents.filter((a) => a.project_id === projectId);
  if (matching.length === 0) return null;
  const order = ['blocked', 'in_review', 'working', 'idle'];
  for (const state of order) {
    if (matching.some((a) => a.state === state)) return state;
  }
  return matching[0].state || 'idle';
}

function setActiveDomain(nextDomain) {
  const normalized = VALID_DOMAINS.has(nextDomain) ? nextDomain : 'all';
  if (normalized === activeDomain) return;
  activeDomain = normalized;
  store.state.activeDomain = activeDomain;
  try {
    localStorage.setItem(DOMAIN_STORAGE_KEY, activeDomain);
  } catch {
    // ignore storage access issues
  }
  window.dispatchEvent(new CustomEvent('pms:domain-change', { detail: { domain: activeDomain } }));
  renderChrome();
  const route = parseRoute();
  if (route.name === 'today' || route.name === 'projects' || route.name === 'review') {
    renderRoute();
  }
}

function renderAuthGate() {
  const app = document.getElementById('app');
  if (!app) return;
  authGateOpen = true;
  sidebarOpenMobile = false;

  app.innerHTML = `
    <div class="auth-gate">
      <div class="auth-card">
        <div class="auth-brand">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M3 12h4.5l2.5-7 4 12 2.5-5H21" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
          <div class="brand-text">
            <span class="brand-name">PulsePM</span>
            <span class="brand-sub">Life, Academic &amp; Dev Hub</span>
          </div>
        </div>
        <h1>Unlock PulsePM</h1>
        <p class="auth-subtitle">Enter your workspace password to continue.</p>
        <form id="auth-form">
          <label class="field">
            <span class="field-label">Password</span>
            <input
              class="input"
              id="auth-password"
              name="password"
              type="password"
              autocomplete="current-password"
              required
              placeholder="Enter password"
            />
          </label>
          <div class="auth-error hidden" id="auth-error" role="alert"></div>
          <button type="submit" class="btn btn-primary btn-block" id="auth-submit-btn">Unlock</button>
        </form>
      </div>
    </div>
  `;

  const form = document.getElementById('auth-form');
  const pwInput = document.getElementById('auth-password');
  const errEl = document.getElementById('auth-error');
  const submitBtn = document.getElementById('auth-submit-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = pwInput?.value || '';
    if (!password) {
      pwInput?.focus();
      return;
    }

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Unlocking…';
    }

    try {
      await api.login(password);
      authenticated = true;
      authGateOpen = false;
      await startWorkspace();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err?.message || 'Invalid password. Please try again.';
        errEl.classList.remove('hidden');
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Unlock';
      }
      pwInput?.select?.();
      pwInput?.focus();
    }
  });

  requestAnimationFrame(() => {
    pwInput?.focus();
  });
}

function renderShell() {
  const app = document.getElementById('app');
  if (!app) return;

  const signOutBtnHtml = authEnabled
    ? `
      <button type="button" class="btn btn-ghost btn-sm sidebar-footer-btn" id="logout-btn" title="Sign Out">
        <span>Sign Out</span>
      </button>
    `
    : '';

  app.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-overlay hidden" id="sidebar-overlay"></div>
      <aside class="sidebar" id="sidebar" aria-label="Primary Navigation">
        <div class="sidebar-header">
          <a href="#/today" class="brand-link" title="PulsePM Today">
            <span class="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M3 12h4.5l2.5-7 4 12 2.5-5H21" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
            <span class="brand-text">
              <span class="brand-name">PulsePM</span>
              <span class="brand-sub">Life, Uni &amp; Dev Hub</span>
            </span>
          </a>
          <span class="sse-pill" id="sse-indicator" title="Live event stream status">
            <span class="status-dot"></span>
            <span class="sse-label">Connecting</span>
          </span>
        </div>

        <div class="sidebar-actions">
          <div class="domain-switcher" id="sidebar-domain-switcher" role="group" aria-label="Life domain filter">
            <button type="button" class="domain-pill${activeDomain === 'all' ? ' active' : ''}" data-domain-pill="all">All</button>
            <button type="button" class="domain-pill domain-dev${activeDomain === 'dev' ? ' active' : ''}" data-domain-pill="dev">Dev</button>
            <button type="button" class="domain-pill domain-academic${activeDomain === 'academic' ? ' active' : ''}" data-domain-pill="academic">Uni</button>
            <button type="button" class="domain-pill domain-life${activeDomain === 'life' ? ' active' : ''}" data-domain-pill="life">Life</button>
          </div>
          <button type="button" class="search-trigger" id="sidebar-search-btn">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <circle cx="9" cy="9" r="6" stroke="currentColor" stroke-width="1.7"/>
              <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
            <span>Jump to project…</span>
            <kbd class="kbd">Ctrl K</kbd>
          </button>
          <div class="sidebar-action-row">
            <button type="button" class="btn btn-primary" id="sidebar-capture-btn" data-quick-capture title="Quick Capture (N)">
              + Capture
            </button>
            <button type="button" class="btn btn-secondary" id="sidebar-new-project-btn">
              + Project
            </button>
          </div>
        </div>

        <nav class="sidebar-nav" id="sidebar-nav"></nav>

        <div class="sidebar-footer">
          <button type="button" class="btn btn-ghost btn-sm sidebar-theme-btn" id="theme-toggle-btn">
            <span class="theme-icon" id="theme-icon"></span>
            <span id="theme-label">Dark Mode</span>
          </button>
          <button type="button" class="btn btn-ghost btn-sm sidebar-footer-btn" id="backups-btn" title="Workspace Backups">
            <span>Backups</span>
          </button>
          <button type="button" class="btn btn-ghost btn-sm sidebar-shortcuts-btn" id="shortcuts-help-btn" title="Keyboard shortcuts (?)">
            <kbd class="shortcut-key">?</kbd>
          </button>
          ${signOutBtnHtml}
        </div>
      </aside>

      <div class="main-shell">
        <header class="topbar" id="topbar">
          <div class="topbar-left">
            <button type="button" class="btn btn-ghost btn-sm mobile-menu-btn" id="mobile-menu-btn" aria-label="Toggle sidebar">
              <svg viewBox="0 0 20 20" fill="none" width="18" height="18" aria-hidden="true">
                <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
            <div class="topbar-crumb" id="topbar-crumb">Today</div>
          </div>
          <div class="topbar-agents" id="topbar-agents"></div>
        </header>

        <main class="main-content" id="view-root">
          <div class="boot-screen">
            <div class="boot-spinner"></div>
            <span>Loading workspace…</span>
          </div>
        </main>
      </div>

      <nav class="mobile-bottom-nav" id="mobile-bottom-nav" aria-label="Mobile Navigation">
        <a href="#/today" class="mobile-nav-btn" data-mobile-nav="today">
          <svg viewBox="0 0 20 20" fill="none" width="18" height="18" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5" stroke="currentColor" stroke-width="1.6"/>
            <path d="M10 6.5V10l2.5 1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span>Today</span>
        </a>
        <a href="#/projects" class="mobile-nav-btn" data-mobile-nav="projects">
          <svg viewBox="0 0 20 20" fill="none" width="18" height="18" aria-hidden="true">
            <rect x="3" y="3" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/>
            <rect x="11" y="3" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/>
            <rect x="3" y="11" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/>
            <rect x="11" y="11" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/>
          </svg>
          <span>Projects</span>
        </a>
        <button type="button" class="mobile-nav-btn mobile-nav-capture" id="mobile-capture-btn" data-quick-capture aria-label="Quick Capture">
          <span class="mobile-capture-pill">+</span>
          <span>Capture</span>
        </button>
        <a href="#/review" class="mobile-nav-btn" data-mobile-nav="review">
          <svg viewBox="0 0 20 20" fill="none" width="18" height="18" aria-hidden="true">
            <path d="M4 5.5h12M4 10h8M4 14.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span>Review</span>
        </a>
        <button type="button" class="mobile-nav-btn" id="mobile-bottom-menu-btn" data-mobile-nav="menu" aria-label="Menu">
          <svg viewBox="0 0 20 20" fill="none" width="18" height="18" aria-hidden="true">
            <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
          <span>Menu</span>
        </button>
      </nav>
    </div>
  `;

  document.getElementById('sidebar-domain-switcher')?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-domain-pill]');
    if (!pill) return;
    setActiveDomain(pill.getAttribute('data-domain-pill'));
  });

  document.getElementById('sidebar-search-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    paletteHandle?.open();
  });

  document.getElementById('sidebar-capture-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    openQuickCaptureModal();
  });

  document.getElementById('sidebar-new-project-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    openNewProjectModal();
  });

  document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
    store.toggleTheme();
  });

  document.getElementById('backups-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    openBackupsModal();
  });

  document.getElementById('shortcuts-help-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    shortcutsHandle?.toggleHelp();
  });

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    closeMobileSidebar();
    try {
      await api.logout();
    } catch {
      // clear gate regardless
    }
    authenticated = false;
    store.toast('Signed out of PulsePM', 'info');
    renderAuthGate();
  });

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    sidebarOpenMobile = !sidebarOpenMobile;
    syncMobileSidebar();
  });

  document.getElementById('mobile-bottom-menu-btn')?.addEventListener('click', () => {
    sidebarOpenMobile = !sidebarOpenMobile;
    syncMobileSidebar();
  });

  document.getElementById('mobile-capture-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    openQuickCaptureModal();
  });

  document.querySelectorAll('#mobile-bottom-nav a[data-mobile-nav]').forEach((link) => {
    link.addEventListener('click', closeMobileSidebar);
  });

  document.getElementById('sidebar-overlay')?.addEventListener('click', closeMobileSidebar);
}

function syncMobileSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  if (sidebar) sidebar.classList.toggle('open', sidebarOpenMobile);
  if (overlay) overlay.classList.toggle('hidden', !sidebarOpenMobile);
  const menuBtn = document.getElementById('mobile-bottom-menu-btn');
  if (menuBtn) menuBtn.classList.toggle('active', sidebarOpenMobile);
}

function closeMobileSidebar() {
  if (!sidebarOpenMobile) return;
  sidebarOpenMobile = false;
  syncMobileSidebar();
}

function renderChrome() {
  const { dashboard, sseConnected, theme } = store.state;
  const route = parseRoute();

  // Domain pills
  document.querySelectorAll('#sidebar-domain-switcher [data-domain-pill]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-domain-pill') === activeDomain);
  });

  // SSE indicator
  const sseEl = document.getElementById('sse-indicator');
  if (sseEl) {
    sseEl.classList.toggle('connected', sseConnected);
    sseEl.title = sseConnected ? 'SSE connected — live updates active' : 'SSE disconnected — reconnecting';
    const label = sseEl.querySelector('.sse-label');
    if (label) label.textContent = sseConnected ? 'Live' : 'Offline';
  }

  // Theme button
  const themeLabel = document.getElementById('theme-label');
  const themeIcon = document.getElementById('theme-icon');
  if (themeLabel) {
    themeLabel.textContent = theme === 'dark' ? 'Dark Mode' : 'Light Mode';
  }
  if (themeIcon) {
    themeIcon.innerHTML =
      theme === 'dark'
        ? '<svg viewBox="0 0 20 20" fill="none" width="15" height="15"><path d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'
        : '<svg viewBox="0 0 20 20" fill="none" width="15" height="15"><circle cx="10" cy="10" r="3.5" stroke="currentColor" stroke-width="1.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  }

  // Sidebar navigation
  const navEl = document.getElementById('sidebar-nav');
  const projects = Array.isArray(dashboard?.projects) ? dashboard.projects : [];
  const agents = Array.isArray(dashboard?.agents) ? dashboard.agents : [];

  const activeProjects = projects.filter((p) => p.lifecycle === 'active');
  const filteredActiveProjects =
    activeDomain === 'all'
      ? activeProjects
      : activeProjects.filter((p) => getProjectDomain(p) === activeDomain);
  const sidelinedCount = projects.filter((p) => p.lifecycle === 'sidelined').length;
  const archivedCount = projects.filter((p) => p.lifecycle === 'archived' || p.lifecycle === 'completed').length;

  const isToday = route.name === 'today';
  const filterLifecycle = route.name === 'projects' ? route.query.get('lifecycle') : null;
  const isProjectsHome = route.name === 'projects' && !filterLifecycle;
  const isReview = route.name === 'review';

  if (navEl) {
    const projectLinksHtml =
      filteredActiveProjects.length === 0
        ? `<div class="sidebar-empty">${
            activeProjects.length === 0 ? 'No active projects yet' : 'No projects in this space'
          }</div>`
        : filteredActiveProjects
            .map((p) => {
              const isSelected =
                route.name === 'project' &&
                (route.projectId === p.slug || route.projectId === p.id);
              const agentState = pickProjectAgentState(agents, p.id);
              const dotHtml = agentState
                ? `<span class="status-dot ${escapeHtml(getAgentBadgeClass(agentState))}" title="Agent ${escapeHtml(agentState)}"></span>`
                : '<span class="status-dot dormant" title="No active agent"></span>';
              const domain = getProjectDomain(p);
              const domainShort = domain === 'academic' ? 'uni' : domain;

              return `
                <a
                  href="#/project/${encodeURIComponent(p.slug || p.id)}"
                  class="nav-item${isSelected ? ' active' : ''}"
                  data-nav-link
                >
                  ${dotHtml}
                  <span class="nav-item-label">${escapeHtml(p.name)}</span>
                  <span class="nav-item-tag domain-${escapeHtml(domain)}">${escapeHtml(domainShort)}</span>
                </a>
              `;
            })
            .join('');

    const countText =
      activeDomain === 'all'
        ? String(activeProjects.length)
        : `${filteredActiveProjects.length}/${activeProjects.length}`;

    navEl.innerHTML = `
      <div class="sidebar-section">
        <a href="#/today" class="nav-item${isToday ? ' active' : ''}" data-nav-link>
          <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5" stroke="currentColor" stroke-width="1.6"/>
            <path d="M10 6.5V10l2.5 1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span class="nav-item-label">Today</span>
        </a>
        <a href="#/projects" class="nav-item${isProjectsHome ? ' active' : ''}" data-nav-link>
          <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true">
            <rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.6"/>
            <rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.6"/>
            <rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.6"/>
            <rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.6"/>
          </svg>
          <span class="nav-item-label">Projects</span>
        </a>
        <a href="#/review" class="nav-item${isReview ? ' active' : ''}" data-nav-link>
          <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true">
            <path d="M4 5.5h12M4 10h8M4 14.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span class="nav-item-label">Weekly Review</span>
        </a>
      </div>

      <div class="sidebar-section">
        <div class="sidebar-section-title">
          <span>Active Projects</span>
          <span class="count-pill">${escapeHtml(countText)}</span>
        </div>
        <div class="sidebar-list">${projectLinksHtml}</div>
      </div>

      <div class="sidebar-section">
        <div class="sidebar-section-title">
          <span>Views &amp; Archive</span>
        </div>
        <a href="#/projects?lifecycle=sidelined" class="nav-item${filterLifecycle === 'sidelined' ? ' active' : ''}" data-nav-link>
          <span class="status-dot sidelined-dot"></span>
          <span class="nav-item-label">Sidelined</span>
          <span class="count-pill">${sidelinedCount}</span>
        </a>
        <a href="#/projects?lifecycle=archived" class="nav-item${filterLifecycle === 'archived' ? ' active' : ''}" data-nav-link>
          <span class="status-dot archived-dot"></span>
          <span class="nav-item-label">Archived / Done</span>
          <span class="count-pill">${archivedCount}</span>
        </a>
      </div>
    `;

    navEl.querySelectorAll('[data-nav-link]').forEach((link) => {
      link.addEventListener('click', closeMobileSidebar);
    });
  }

  // Mobile bottom nav active highlight
  document.querySelectorAll('#mobile-bottom-nav [data-mobile-nav]').forEach((item) => {
    const key = item.getAttribute('data-mobile-nav');
    if (key === 'menu') {
      item.classList.toggle('active', sidebarOpenMobile);
    } else if (key === 'today') {
      item.classList.toggle('active', route.name === 'today');
    } else if (key === 'projects') {
      item.classList.toggle('active', route.name === 'projects' || route.name === 'project');
    } else if (key === 'review') {
      item.classList.toggle('active', route.name === 'review');
    }
  });

  // Topbar breadcrumb + live agent strip
  const crumbEl = document.getElementById('topbar-crumb');
  if (crumbEl) {
    if (route.name === 'today') {
      crumbEl.innerHTML = `<span class="crumb-root">Today</span>`;
    } else if (route.name === 'review') {
      crumbEl.innerHTML = `<span class="crumb-root">Weekly Review</span>`;
    } else if (route.name === 'projects') {
      const suffix = filterLifecycle ? ` / ${filterLifecycle}` : '';
      crumbEl.innerHTML = `<span class="crumb-root">Projects</span>${suffix ? `<span class="crumb-sep">${escapeHtml(suffix)}</span>` : ''}`;
    } else if (route.name === 'project') {
      const proj = projects.find(
        (p) => p.slug === route.projectId || p.id === route.projectId
      );
      const label = proj ? proj.name : route.projectId;
      crumbEl.innerHTML = `
        <a href="#/projects" class="crumb-link">Projects</a>
        <span class="crumb-sep">/</span>
        <span class="crumb-current">${escapeHtml(label)}</span>
      `;
    } else {
      crumbEl.textContent = 'Not Found';
    }
  }

  const agentsEl = document.getElementById('topbar-agents');
  if (agentsEl) {
    if (agents.length === 0) {
      agentsEl.innerHTML = `<span class="agent-strip-empty">No agents online</span>`;
    } else {
      const visible = agents.slice(0, 5);
      const pills = visible
        .map((a) => {
          const stateCls = getAgentBadgeClass(a.state);
          const proj = a.project_id ? projects.find((p) => p.id === a.project_id) : null;
          const targetHref = proj ? `#/project/${encodeURIComponent(proj.slug || proj.id)}` : '#/projects';
          const actionText = a.current_action ? ` — ${a.current_action}` : '';
          const title = `${a.agent_name} (${a.state})${actionText} • ${formatRelative(a.last_heartbeat)}`;
          return `
            <a href="${targetHref}" class="agent-strip-pill" title="${escapeHtml(title)}">
              <span class="status-dot ${escapeHtml(stateCls)}"></span>
              <span class="agent-strip-name">${escapeHtml(a.agent_name)}</span>
              <span class="badge badge-${escapeHtml(stateCls)}">${escapeHtml(a.state.replace('_', ' '))}</span>
            </a>
          `;
        })
        .join('');
      const extra =
        agents.length > visible.length
          ? `<span class="count-pill">+${agents.length - visible.length}</span>`
          : '';
      agentsEl.innerHTML = `${pills}${extra}`;
    }
  }
}

async function renderRoute() {
  const viewRoot = document.getElementById('view-root');
  if (!viewRoot) return;

  const gen = ++routeGeneration;
  const route = parseRoute();
  store.state.activeDomain = activeDomain;
  renderChrome();

  const ctx = {
    api,
    store,
    navigate,
    openNewProjectModal,
    openQuickCaptureModal,
    openBackupsModal,
    activeDomain,
    query: route.query,
    route,
  };

  try {
    if (route.name === 'today') {
      const mod = await import('./views/today.js');
      if (gen !== routeGeneration) return;
      const fn = mod.renderToday || mod.default;
      await fn(viewRoot, ctx);
    } else if (route.name === 'projects') {
      const mod = await import('./views/home.js');
      if (gen !== routeGeneration) return;
      await mod.renderHome(viewRoot, ctx);
      const desiredTab = route.query.get('lifecycle') || 'active';
      const tabBtn = viewRoot.querySelector(
        `[data-action="select-lifecycle-tab"][data-tab="${CSS.escape(desiredTab)}"]`
      );
      if (tabBtn && !tabBtn.classList.contains('active')) {
        tabBtn.click();
      }
    } else if (route.name === 'review') {
      const mod = await import('./views/review.js');
      if (gen !== routeGeneration) return;
      const fn = mod.renderReview || mod.default;
      await fn(viewRoot, ctx);
    } else if (route.name === 'project') {
      const mod = await import('./views/project.js');
      if (gen !== routeGeneration) return;
      await mod.renderProject(viewRoot, route.projectId, ctx);
    } else {
      viewRoot.innerHTML = `
        <div class="card empty-state">
          <h3>Route not found</h3>
          <p>The page <code>${escapeHtml(route.path)}</code> does not exist.</p>
          <a href="#/today" class="btn btn-primary">Back to Today</a>
        </div>
      `;
    }
  } catch (err) {
    if (gen !== routeGeneration) return;
    if (err?.status === 401) return;
    console.error('[router] Failed to render route:', err);
    viewRoot.innerHTML = `
      <div class="card empty-state">
        <h3>Unable to load view</h3>
        <p>${escapeHtml(err?.message || 'Unexpected error while rendering this view.')}</p>
        <div class="pill-bar">
          <button type="button" class="btn btn-primary" id="retry-route-btn">Retry</button>
          <a href="#/today" class="btn btn-ghost">Go to Today</a>
        </div>
      </div>
    `;
    document.getElementById('retry-route-btn')?.addEventListener('click', () => {
      renderRoute();
    });
  }
}

function closeActiveModal() {
  if (activeModalBackdrop) {
    if (typeof activeModalBackdrop._cleanup === 'function') {
      activeModalBackdrop._cleanup();
    } else {
      activeModalBackdrop.remove();
    }
    activeModalBackdrop = null;
  }
}

export function openQuickCaptureModal(preselectDomain = null) {
  if (authGateOpen) return;
  closeActiveModal();

  const initialDomain = VALID_PROJECT_DOMAINS.has(preselectDomain)
    ? preselectDomain
    : VALID_PROJECT_DOMAINS.has(activeDomain)
      ? activeDomain
      : 'life';

  let selectedDomain = initialDomain;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Quick Capture');
  activeModalBackdrop = backdrop;

  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <div>
          <h3>Quick Capture</h3>
          <p class="modal-subtitle">Drop a thought, task, or idea into your Inbox and organize later.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="qc-close-btn" aria-label="Close">&times;</button>
      </div>
      <form id="qc-form">
        <div class="modal-body">
          <label class="field">
            <span class="field-label">Title *</span>
            <input
              class="input"
              id="qc-title"
              name="title"
              type="text"
              required
              placeholder="e.g. Call dentist, draft lit review section, fix auth bug…"
            />
          </label>

          <div class="field">
            <span class="field-label">Space</span>
            <div class="domain-switcher" id="qc-domain-pills" role="group" aria-label="Inbox domain">
              <button type="button" class="domain-pill domain-life${selectedDomain === 'life' ? ' active' : ''}" data-qc-domain="life">Life</button>
              <button type="button" class="domain-pill domain-academic${selectedDomain === 'academic' ? ' active' : ''}" data-qc-domain="academic">Uni</button>
              <button type="button" class="domain-pill domain-dev${selectedDomain === 'dev' ? ' active' : ''}" data-qc-domain="dev">Dev</button>
            </div>
          </div>

          <label class="field">
            <span class="field-label">Notes <span class="text-muted">(optional)</span></span>
            <textarea class="textarea" id="qc-notes" name="notes" rows="2" placeholder="Optional details, links, or context…"></textarea>
          </label>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="qc-cancel-btn">Cancel</button>
          <button type="submit" class="btn btn-primary" id="qc-submit-btn">Capture to Inbox</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);

  const onEsc = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  const closeModal = () => {
    window.removeEventListener('keydown', onEsc);
    backdrop.remove();
    if (activeModalBackdrop === backdrop) activeModalBackdrop = null;
  };
  backdrop._cleanup = closeModal;
  window.addEventListener('keydown', onEsc);

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('#qc-close-btn')?.addEventListener('click', closeModal);
  backdrop.querySelector('#qc-cancel-btn')?.addEventListener('click', closeModal);

  const pillsBox = backdrop.querySelector('#qc-domain-pills');
  pillsBox?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qc-domain]');
    if (!btn) return;
    selectedDomain = btn.getAttribute('data-qc-domain') || 'life';
    pillsBox.querySelectorAll('[data-qc-domain]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-qc-domain') === selectedDomain);
    });
  });

  const form = backdrop.querySelector('#qc-form');
  const titleInput = backdrop.querySelector('#qc-title');
  const notesInput = backdrop.querySelector('#qc-notes');
  const submitBtn = backdrop.querySelector('#qc-submit-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleInput?.value.trim() || '';
    if (!title) {
      store.toast('Title is required', 'error');
      titleInput?.focus();
      return;
    }

    const notes = notesInput?.value.trim() || '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Capturing…';
    }

    try {
      const created = await api.createInboxItem({
        title,
        notes,
        domain: selectedDomain,
      });
      closeModal();
      store.toast('Captured to Inbox', 'success');
      window.dispatchEvent(new CustomEvent('pms:inbox-updated', { detail: created }));
      await store.refresh().catch(() => {});
      const route = parseRoute();
      const viewRoot = document.getElementById('view-root');
      if (route.name === 'today') {
        if (typeof viewRoot?._todayRefresh === 'function') {
          await viewRoot._todayRefresh();
        } else {
          await renderRoute();
        }
      }
    } catch (err) {
      store.toast(err?.message || 'Failed to capture item', 'error');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Capture to Inbox';
      }
    }
  });

  requestAnimationFrame(() => {
    titleInput?.focus();
  });
}

export async function openBackupsModal() {
  if (authGateOpen) return;
  closeActiveModal();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Workspace Backups');
  activeModalBackdrop = backdrop;

  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <div>
          <h3>Workspace Backups</h3>
          <p class="modal-subtitle">SQLite snapshots stored locally in <code>~/.pms/backups/</code>.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="bk-close-btn" aria-label="Close">&times;</button>
      </div>
      <div class="modal-body" id="bk-list-body">
        <div class="boot-screen" style="min-height:120px;">
          <div class="boot-spinner"></div>
          <span>Loading backups…</span>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" id="bk-done-btn">Close</button>
        <button type="button" class="btn btn-primary" id="bk-create-btn">Backup Now</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const onEsc = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  const closeModal = () => {
    window.removeEventListener('keydown', onEsc);
    backdrop.remove();
    if (activeModalBackdrop === backdrop) activeModalBackdrop = null;
  };
  backdrop._cleanup = closeModal;
  window.addEventListener('keydown', onEsc);

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('#bk-close-btn')?.addEventListener('click', closeModal);
  backdrop.querySelector('#bk-done-btn')?.addEventListener('click', closeModal);

  const bodyEl = backdrop.querySelector('#bk-list-body');
  const createBtn = backdrop.querySelector('#bk-create-btn');

  async function loadBackups() {
    if (!bodyEl) return;
    try {
      const backups = await api.listBackups();
      const list = Array.isArray(backups) ? backups : [];
      if (list.length === 0) {
        bodyEl.innerHTML = `
          <div class="empty-state" style="padding:24px 16px;">
            <h4>No backups yet</h4>
            <p>Click <strong>Backup Now</strong> to save a point-in-time snapshot of your SQLite database.</p>
          </div>
        `;
        return;
      }

      bodyEl.innerHTML = `
        <div class="backup-list">
          ${list
            .map((b) => {
              const name = b.filename || b.name || 'backup.db';
              const size = formatBytes(b.size_bytes ?? b.size);
              const created = b.created_at ? `${formatDate(b.created_at)} (${formatRelative(b.created_at)})` : '—';
              return `
                <div class="backup-row">
                  <div class="backup-meta">
                    <span class="mono backup-name">${escapeHtml(name)}</span>
                    <span class="text-faint backup-time">${escapeHtml(created)}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                    <span class="badge">${escapeHtml(size)}</span>
                    <a class="btn btn-ghost btn-sm" href="/api/backups/${encodeURIComponent(name)}" download>Download</a>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    } catch (err) {
      bodyEl.innerHTML = `
        <div class="empty-state" style="padding:20px 16px;">
          <h4>Unable to load backups</h4>
          <p>${escapeHtml(err?.message || 'Unexpected error while listing backups.')}</p>
        </div>
      `;
    }
  }

  createBtn?.addEventListener('click', async () => {
    if (createBtn) {
      createBtn.disabled = true;
      createBtn.textContent = 'Backing up…';
    }
    try {
      await api.createBackup();
      store.toast('Backup created', 'success');
      await loadBackups();
    } catch (err) {
      store.toast(err?.message || 'Failed to create backup', 'error');
    } finally {
      if (createBtn) {
        createBtn.disabled = false;
        createBtn.textContent = 'Backup Now';
      }
    }
  });

  await loadBackups();
}

export async function openNewProjectModal(preselectTemplateId = null) {
  if (authGateOpen) return;
  closeActiveModal();

  if (store.state.templates.length === 0 || store.state.modules.length === 0) {
    try {
      await store.refresh();
    } catch {
      // proceed with fallbacks if offline
    }
  }

  const templates = store.state.templates.length
    ? store.state.templates
    : [
        { id: 'dev', name: 'Software Development', default_modules: ['kanban', 'sprints', 'timeline', 'git_links'], columns: ['backlog', 'todo', 'in_progress', 'in_review', 'done'], custom_field_schema: [] },
        { id: 'thesis', name: "Master's Thesis", default_modules: ['timeline', 'literature', 'experiments', 'chapters', 'advisor_notes'], columns: ['backlog', 'todo', 'in_progress', 'advisor_review', 'done'], custom_field_schema: [] },
        { id: 'research', name: 'University Research / Paper', default_modules: ['kanban', 'sprints', 'timeline', 'literature', 'experiments'], columns: ['backlog', 'reading', 'experimenting', 'writing', 'done'], custom_field_schema: [] },
        { id: 'hybrid', name: 'Hybrid CS/ML Thesis & Engineering', default_modules: ['kanban', 'sprints', 'timeline', 'git_links', 'literature', 'experiments', 'chapters', 'advisor_notes'], columns: ['backlog', 'todo', 'in_progress', 'in_review', 'done'], custom_field_schema: [] },
        { id: 'life_area', name: 'Personal Life Area', default_modules: ['kanban', 'habits', 'goals', 'notes', 'timeline'], columns: ['backlog', 'todo', 'in_progress', 'done'], custom_field_schema: [] },
        { id: 'personal_sprint', name: 'Personal Agile Sprint', default_modules: ['kanban', 'sprints', 'goals', 'notes'], columns: ['backlog', 'todo', 'in_progress', 'done'], custom_field_schema: [] },
      ];

  const defaultTemplateId =
    preselectTemplateId ||
    (activeDomain === 'academic' ? 'research' : activeDomain === 'life' ? 'life_area' : 'dev');

  const modules = store.state.modules;
  const initialTemplate =
    templates.find((t) => t.id === defaultTemplateId) || templates[0];
  const initialDomain = preselectTemplateId
    ? inferDomainFromTemplate(initialTemplate?.id)
    : VALID_PROJECT_DOMAINS.has(activeDomain)
      ? activeDomain
      : inferDomainFromTemplate(initialTemplate?.id);

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Create New Project');
  activeModalBackdrop = backdrop;

  const selectedModules = new Set(initialTemplate?.default_modules || ['kanban', 'timeline']);

  function renderTemplateCustomFields(tpl) {
    const schema = Array.isArray(tpl?.custom_field_schema) ? tpl.custom_field_schema : [];
    if (schema.length === 0) return '';
    return `
      <div class="field-group-box">
        <div class="field-group-title">${escapeHtml(tpl.name)} Fields</div>
        <div class="form-grid">
          ${schema
            .map((f) => {
              const type = f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text';
              return `
                <label class="field">
                  <span class="field-label">${escapeHtml(f.label || f.key)}</span>
                  <input class="input" type="${type}" data-custom-key="${escapeHtml(f.key)}" placeholder="Optional" />
                </label>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  function renderModulesPicker() {
    if (modules.length === 0) {
      return ['kanban', 'sprints', 'timeline', 'habits', 'goals', 'notes', 'git_links', 'literature', 'experiments', 'chapters', 'advisor_notes']
        .map((id) => {
          const checked = selectedModules.has(id);
          return `
            <label class="module-toggle${checked ? ' active' : ''}">
              <input type="checkbox" value="${escapeHtml(id)}" ${checked ? 'checked' : ''} />
              <span class="module-toggle-name">${escapeHtml(id)}</span>
            </label>
          `;
        })
        .join('');
    }
    return modules
      .map((m) => {
        const checked = selectedModules.has(m.id);
        return `
          <label class="module-toggle${checked ? ' active' : ''}" title="${escapeHtml(m.description || '')}">
            <input type="checkbox" value="${escapeHtml(m.id)}" ${checked ? 'checked' : ''} />
            <span class="module-toggle-name">${escapeHtml(m.name)}</span>
            <span class="badge">${escapeHtml(m.category)}</span>
          </label>
        `;
      })
      .join('');
  }

  backdrop.innerHTML = `
    <div class="modal modal-lg">
      <div class="modal-header">
        <div>
          <h3>Create New Project</h3>
          <p class="modal-subtitle">Choose a workflow template, life domain, and enable only the modules you need.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="np-close-btn" aria-label="Close">&times;</button>
      </div>
      <form id="np-form">
        <div class="modal-body">
          <label class="field">
            <span class="field-label">Project Name *</span>
            <input class="input" id="np-name" name="name" type="text" required placeholder="e.g. Neural Retrieval Thesis, Health &amp; Fitness" />
          </label>

          <div class="form-grid">
            <label class="field">
              <span class="field-label">Workflow Template</span>
              <select class="select" id="np-template" name="template_id">
                ${templates
                  .map(
                    (t) =>
                      `<option value="${escapeHtml(t.id)}"${t.id === initialTemplate?.id ? ' selected' : ''}>${escapeHtml(t.name)}</option>`
                  )
                  .join('')}
              </select>
            </label>
            <label class="field">
              <span class="field-label">Life Domain</span>
              <select class="select" id="np-domain" name="domain">
                <option value="dev"${initialDomain === 'dev' ? ' selected' : ''}>Dev (Software / Engineering)</option>
                <option value="academic"${initialDomain === 'academic' ? ' selected' : ''}>Uni (Academic / Thesis / Research)</option>
                <option value="life"${initialDomain === 'life' ? ' selected' : ''}>Life (Personal / Habits / Goals)</option>
              </select>
            </label>
          </div>

          <label class="field">
            <span class="field-label">Description</span>
            <textarea class="textarea" id="np-description" name="description" rows="2" placeholder="Goals, scope, or key deliverables…"></textarea>
          </label>

          <label class="field">
            <span class="field-label">Local Repository / Workspace Path <span class="text-muted">(optional)</span></span>
            <input class="input" id="np-repo-path" name="repo_path" type="text" placeholder="e.g. C:\\Users\\...\\my-project" />
          </label>

          <div class="field">
            <span class="field-label">Enabled Modules</span>
            <div class="module-toggle-grid" id="np-modules">${renderModulesPicker()}</div>
          </div>

          <div id="np-custom-fields">${renderTemplateCustomFields(initialTemplate)}</div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" id="np-cancel-btn">Cancel</button>
          <button type="submit" class="btn btn-primary" id="np-submit-btn">Create Project</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);

  const onEsc = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  const closeModal = () => {
    window.removeEventListener('keydown', onEsc);
    backdrop.remove();
    if (activeModalBackdrop === backdrop) activeModalBackdrop = null;
  };
  backdrop._cleanup = closeModal;
  window.addEventListener('keydown', onEsc);

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('#np-close-btn')?.addEventListener('click', closeModal);
  backdrop.querySelector('#np-cancel-btn')?.addEventListener('click', closeModal);

  const tplSelect = backdrop.querySelector('#np-template');
  const domainSelect = backdrop.querySelector('#np-domain');
  const modulesBox = backdrop.querySelector('#np-modules');
  const customFieldsBox = backdrop.querySelector('#np-custom-fields');

  const bindModuleCheckboxes = () => {
    modulesBox.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedModules.add(cb.value);
        else selectedModules.delete(cb.value);
        cb.closest('.module-toggle')?.classList.toggle('active', cb.checked);
      });
    });
  };
  bindModuleCheckboxes();

  tplSelect?.addEventListener('change', () => {
    const tpl = templates.find((t) => t.id === tplSelect.value);
    if (!tpl) return;
    if (domainSelect) {
      domainSelect.value = inferDomainFromTemplate(tpl.id);
    }
    selectedModules.clear();
    (tpl.default_modules || []).forEach((m) => selectedModules.add(m));
    modulesBox.innerHTML = renderModulesPicker();
    bindModuleCheckboxes();
    customFieldsBox.innerHTML = renderTemplateCustomFields(tpl);
  });

  const form = backdrop.querySelector('#np-form');
  const submitBtn = backdrop.querySelector('#np-submit-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = backdrop.querySelector('#np-name');
    const name = nameInput?.value.trim() || '';
    if (!name) {
      store.toast('Project name is required', 'error');
      nameInput?.focus();
      return;
    }

    const templateId = tplSelect?.value || 'dev';
    const domain = domainSelect?.value || inferDomainFromTemplate(templateId);
    const tpl = templates.find((t) => t.id === templateId);
    const description = backdrop.querySelector('#np-description')?.value.trim() || '';
    const repoPathRaw = backdrop.querySelector('#np-repo-path')?.value.trim() || '';

    const customFields = {};
    customFieldsBox.querySelectorAll('[data-custom-key]').forEach((el) => {
      const key = el.getAttribute('data-custom-key');
      const val = el.value.trim();
      if (key && val !== '') {
        customFields[key] = el.type === 'number' ? Number(val) : val;
      }
    });

    const payload = {
      name,
      description,
      domain,
      template_id: templateId,
      enabled_modules: Array.from(selectedModules),
      columns: Array.isArray(tpl?.columns) && tpl.columns.length ? tpl.columns : undefined,
      repo_path: repoPathRaw || null,
      custom_fields: Object.keys(customFields).length ? customFields : {},
    };

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating…';
    }

    try {
      const created = await api.createProject(payload);
      closeModal();
      await store.refresh().catch(() => {});
      store.toast(`Created "${created.name}"`, 'success');
      navigate(`#/project/${encodeURIComponent(created.slug || created.id)}`);
    } catch (err) {
      store.toast(err?.message || 'Failed to create project', 'error');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Project';
      }
    }
  });

  requestAnimationFrame(() => {
    backdrop.querySelector('#np-name')?.focus();
  });
}

function initGlobalListenersOnce() {
  if (initializedListeners) return;
  initializedListeners = true;

  paletteHandle = initPalette({
    api,
    store,
    navigate,
    openNewProjectModal,
  });

  shortcutsHandle = initShortcuts({
    navigate,
    store,
    openQuickCaptureModal,
  });

  store.subscribe((_, meta) => {
    store.state.activeDomain = activeDomain;
    if (authGateOpen) return;
    renderChrome();
    if (meta?.type === 'refresh') {
      const route = parseRoute();
      const viewRoot = document.getElementById('view-root');
      if (route.name === 'projects' && typeof viewRoot?._homePaint === 'function') {
        viewRoot._homePaint();
      } else if (route.name === 'today' && typeof viewRoot?._todayRefresh === 'function') {
        viewRoot._todayRefresh();
      }
    }
  });

  window.addEventListener('hashchange', () => {
    if (authGateOpen) return;
    closeMobileSidebar();
    renderRoute();
  });

  window.addEventListener('pms:unauthorized', () => {
    if (authGateOpen) return;
    closeActiveModal();
    authEnabled = true;
    authenticated = false;
    store.toast('Session expired — please unlock PulsePM', 'warning');
    renderAuthGate();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

async function startWorkspace() {
  authGateOpen = false;
  store.state.activeDomain = activeDomain;
  renderShell();
  initGlobalListenersOnce();
  store.connectSSE();

  try {
    await store.refresh();
  } catch (err) {
    if (err?.status === 401) return;
    store.toast(err?.message || 'Unable to reach backend API', 'error');
  }

  if (authGateOpen) return;
  await renderRoute();
}

async function boot() {
  initGlobalListenersOnce();

  try {
    const status = await api.authStatus();
    authEnabled = Boolean(status?.auth_enabled);
    authenticated = authEnabled ? Boolean(status?.authenticated) : true;
  } catch {
    authEnabled = false;
    authenticated = true;
  }

  if (authEnabled && !authenticated) {
    renderAuthGate();
    return;
  }

  await startWorkspace();
}

boot();
