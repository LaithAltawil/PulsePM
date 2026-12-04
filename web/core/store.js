import { api } from './api.js';

const THEME_STORAGE_KEY = 'pms_theme';

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'dark';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#f8fafc' : '#0d1017');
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
    sseConnected: false,
    theme: initialTheme,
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

  async refresh() {
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async () => {
      try {
        const [dashboard, modules, templates] = await Promise.all([
          api.getDashboard(),
          api.listModules(),
          api.listTemplates(),
        ]);
        this.state = {
          ...this.state,
          dashboard: dashboard || null,
          modules: Array.isArray(modules) ? modules : [],
          templates: Array.isArray(templates) ? templates : [],
        };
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
    const next = this.state.theme === 'dark' ? 'light' : 'dark';
    this.state = { ...this.state, theme: next };
    applyTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    this._notify({ type: 'theme', theme: next });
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
