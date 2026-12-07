import { api } from './api.js';

const THEME_STORAGE_KEY = 'pms_theme';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const DEFAULT_PREFERENCES = {
  theme: 'minimal-dark',
  accent: '#6366f1',
  density: 'comfortable',
  default_view: 'today',
  today_widgets: [
    { id: 'kpis', enabled: true },
    { id: 'focus', enabled: true },
    { id: 'habits', enabled: true },
    { id: 'inbox', enabled: true },
    { id: 'queue', enabled: true },
  ],
  home_widgets: [
    { id: 'kpis', enabled: true },
    { id: 'agents', enabled: true },
    { id: 'attention', enabled: true },
    { id: 'projects', enabled: true },
  ],
};

function isLightTheme(theme) {
  return theme === 'light' || theme === 'paper-light' || (typeof theme === 'string' && theme.endsWith('-light'));
}

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && /^[a-z0-9_-]{1,48}$/i.test(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return 'minimal-dark';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isLightTheme(theme) ? '#f8fafc' : '#0d1017');
  }
}

const listeners = new Set();
let refreshPromise = null;
let eventSource = null;
let sseDebounceTimer = null;
let sseReconnectTimer = null;
let sseRetryMs = 1500;

const initialTheme = getInitialTheme();
applyTheme(initialTheme);

export const store = {
  state: {
    dashboard: null,
    modules: [],
    templates: [],
    spaces: [],
    preferences: null,
    plugins: [],
    sseConnected: false,
    theme: initialTheme,
    activeDomain: 'all',
  },

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },

  _notify(meta = null) {
    for (const fn of Array.from(listeners)) {
      try {
        fn(this.state, meta);
      } catch (err) {
        console.error('[store] subscriber error:', err);
      }
    }
  },

  applyPreferences(prefs) {
    if (!prefs || typeof prefs !== 'object') return;
    const theme =
      typeof prefs.theme === 'string' && prefs.theme.trim()
        ? prefs.theme.trim()
        : 'minimal-dark';
    const density =
      typeof prefs.density === 'string' && prefs.density.trim()
        ? prefs.density.trim()
        : 'comfortable';

    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.density = density;
    applyTheme(theme);

    if (typeof prefs.accent === 'string' && HEX_COLOR_RE.test(prefs.accent.trim())) {
      document.documentElement.style.setProperty('--accent', prefs.accent.trim());
    } else {
      document.documentElement.style.removeProperty('--accent');
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }

    this.state = {
      ...this.state,
      theme,
      preferences: prefs,
    };
  },

  loadPluginStyles(plugins) {
    if (!Array.isArray(plugins) || typeof document === 'undefined') return;
    const existingLinks = Array.from(
      document.querySelectorAll('link[data-pms-plugin-css]')
    );
    for (const p of plugins) {
      if (!p || !p.id || !p.css) continue;
      const key = String(p.id);
      const href = `/plugins/${encodeURIComponent(p.id)}/${encodeURIComponent(p.css)}`;
      const existing = existingLinks.find(
        (el) => el.getAttribute('data-pms-plugin-css') === key
      );
      if (existing) {
        if (existing.getAttribute('href') !== href) {
          existing.setAttribute('href', href);
        }
        continue;
      }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.setAttribute('data-pms-plugin-css', key);
      link.href = href;
      document.head.appendChild(link);
    }
  },

  async refresh() {
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async () => {
      try {
        const [dashboard, modules, templates, spaces, preferences, plugins] = await Promise.all([
          api.getDashboard(),
          api.listModules(),
          api.listTemplates(),
          api.listSpaces().catch(() => null),
          api.getSettings().catch(() => null),
          api.listPlugins().catch(() => null),
        ]);
        const nextSpaces = Array.isArray(spaces) ? spaces : this.state.spaces;
        const nextPrefs =
          preferences && typeof preferences === 'object' ? preferences : this.state.preferences;
        const nextPlugins = Array.isArray(plugins) ? plugins : this.state.plugins;

        this.state = {
          ...this.state,
          dashboard: dashboard || null,
          modules: Array.isArray(modules) ? modules : [],
          templates: Array.isArray(templates) ? templates : [],
          spaces: nextSpaces,
          preferences: nextPrefs,
          plugins: nextPlugins,
        };
        if (nextPrefs) {
          this.applyPreferences(nextPrefs);
        }
        this.loadPluginStyles(nextPlugins);
        this._notify({ type: 'refresh' });
        return this.state;
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  },

  connectSSE() {
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }

    if (typeof EventSource === 'undefined') {
      return null;
    }

    const es = new EventSource('/api/events');
    eventSource = es;

    es.onopen = () => {
      sseRetryMs = 1500;
      if (!this.state.sseConnected) {
        this.state = { ...this.state, sseConnected: true };
        this._notify({ type: 'sse', connected: true });
      }
    };

    es.onmessage = (event) => {
      let payload = null;
      if (event && event.data) {
        try {
          payload = JSON.parse(event.data);
        } catch {
          payload = { raw: event.data };
        }
      }

      if (payload) {
        window.dispatchEvent(new CustomEvent('pms:event', { detail: payload }));
      }

      if (sseDebounceTimer) clearTimeout(sseDebounceTimer);
      sseDebounceTimer = setTimeout(() => {
        sseDebounceTimer = null;
        this.refresh().catch((err) => {
          console.warn('[store] SSE refresh failed:', err);
        });
      }, 160);
    };

    es.onerror = () => {
      const wasConnected = this.state.sseConnected;
      if (wasConnected) {
        this.state = { ...this.state, sseConnected: false };
        this._notify({ type: 'sse', connected: false });
      }

      if (es.readyState === EventSource.CLOSED) {
        es.close();
        if (eventSource === es) eventSource = null;
        const delay = sseRetryMs;
        sseRetryMs = Math.min(sseRetryMs * 1.6, 15000);
        sseReconnectTimer = setTimeout(() => {
          this.connectSSE();
        }, delay);
      }
    };

    return es;
  },

  toast(message, kind = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }

    const toastEl = document.createElement('div');
    toastEl.className = `toast toast-${kind}`;
    toastEl.setAttribute('role', 'status');

    const dot = document.createElement('span');
    dot.className = 'toast-dot';
    const text = document.createElement('span');
    text.className = 'toast-message';
    text.textContent = String(message ?? '');

    toastEl.appendChild(dot);
    toastEl.appendChild(text);
    container.appendChild(toastEl);

    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      toastEl.classList.add('toast-leaving');
      setTimeout(() => {
        toastEl.remove();
      }, 180);
    };

    toastEl.addEventListener('click', dismiss);
    setTimeout(dismiss, 3600);
    return dismiss;
  },

  toggleTheme() {
    const next = isLightTheme(this.state.theme) ? 'minimal-dark' : 'paper-light';
    const nextPrefs = this.state.preferences
      ? { ...this.state.preferences, theme: next }
      : { ...DEFAULT_PREFERENCES, theme: next };
    this.state = { ...this.state, theme: next, preferences: nextPrefs };
    applyTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    this._notify({ type: 'theme', theme: next });
    api.saveSettings(nextPrefs).catch(() => {});
    return next;
  },
};

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRelative(iso) {
  if (!iso) return '—';
  const date = parseIsoDate(iso);
  if (!date) return String(iso);

  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return diffSec >= 0 ? 'just now' : 'in <1m';

  const units = [
    { limit: 3600, div: 60, suffix: 'm' },
    { limit: 86400, div: 3600, suffix: 'h' },
    { limit: 86400 * 30, div: 86400, suffix: 'd' },
  ];

  for (const u of units) {
    if (absSec < u.limit) {
      const val = Math.round(absSec / u.div);
      return diffSec >= 0 ? `${val}${u.suffix} ago` : `in ${val}${u.suffix}`;
    }
  }

  return formatDate(iso);
}

export function formatDate(iso) {
  if (!iso) return '—';
  const str = String(iso).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]) - 1;
    const day = Number(dateOnlyMatch[3]);
    const local = new Date(year, month, day);
    if (!Number.isNaN(local.getTime())) {
      return local.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }

  const d = parseIsoDate(str);
  if (!d) return str;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function parseIsoDate(iso) {
  const str = String(iso).trim();
  if (!str) return null;
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnlyMatch) {
    const d = new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}
