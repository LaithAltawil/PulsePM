import { escapeHtml, formatRelative } from '../core/store.js';

const THEME_PRESETS = [
  {
    id: 'minimal-dark',
    name: 'Minimal Dark',
    note: 'Crisp low-glare slate',
    bg: '#0b0e14',
    surface: '#161c2a',
    subtle: '#1d2536',
    border: 'rgba(148, 163, 184, 0.25)',
    text: '#eef2f8',
  },
  {
    id: 'paper-light',
    name: 'Paper Light',
    note: 'Clean daylight paper',
    bg: '#f6f8fb',
    surface: '#ffffff',
    subtle: '#eef2f6',
    border: 'rgba(15, 23, 42, 0.14)',
    text: '#0f172a',
  },
  {
    id: 'sand-light',
    name: 'Warm Sand',
    note: 'Soft parchment & stone',
    bg: '#f5f0e6',
    surface: '#fdfaf3',
    subtle: '#ebe3d3',
    border: 'rgba(68, 64, 60, 0.16)',
    text: '#292524',
  },
  {
    id: 'nord',
    name: 'Nord',
    note: 'Arctic muted frost',
    bg: '#2e3440',
    surface: '#3b4252',
    subtle: '#434c5e',
    border: 'rgba(216, 222, 233, 0.18)',
    text: '#eceff4',
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    note: 'Maximum legibility',
    bg: '#000000',
    surface: '#0c0c0c',
    subtle: '#181818',
    border: 'rgba(255, 255, 255, 0.5)',
    text: '#ffffff',
  },
];

const ACCENT_SWATCHES = [
  { color: '#6366f1', label: 'Indigo' },
  { color: '#0ea5e9', label: 'Sky' },
  { color: '#10b981', label: 'Emerald' },
  { color: '#f59e0b', label: 'Amber' },
  { color: '#ec4899', label: 'Rose' },
  { color: '#8b5cf6', label: 'Violet' },
  { color: '#64748b', label: 'Slate' },
];

const TODAY_WIDGET_DEFS = [
  { id: 'kpis', label: 'Daily Summary' },
  { id: 'focus', label: 'Top 3 Focus' },
  { id: 'habits', label: 'Habit Check-In' },
  { id: 'inbox', label: 'Quick-Capture Inbox' },
  { id: 'queue', label: 'Due & Sprint Queue' },
];

const HOME_WIDGET_DEFS = [
  { id: 'kpis', label: 'Agile Pulse KPIs' },
  {
    id: 'agents',
    label: 'Live AI Agents',
    hint: 'Turning this off hides AI agent chrome across the app for calm Life Organizer use.',
  },
  { id: 'attention', label: 'Review & Blockers Inbox' },
  { id: 'projects', label: 'Projects Directory' },
];

const STUDIO_TABS = [
  { id: 'appearance', label: 'Appearance & Widgets' },
  { id: 'spaces', label: 'Spaces' },
  { id: 'modules', label: 'Module Studio' },
  { id: 'templates', label: 'Templates & Setup Packs' },
  { id: 'plugins', label: 'Plugins' },
];

const SPACE_QUICK_ICONS = ['⌘', '◎', '✦', '★', '◆', '▲', '♥', '⚡'];

const MODULE_CATEGORIES = [
  { id: 'custom', label: 'Custom' },
  { id: 'life', label: 'Life' },
  { id: 'dev', label: 'Dev' },
  { id: 'academic', label: 'Academic' },
];

const MODULE_RENDERERS = [
  { id: 'table', label: 'Clean Table' },
  { id: 'cards', label: 'Card Grid' },
  { id: 'board', label: 'Status Board' },
  { id: 'checklist', label: 'Minimal Checklist' },
];

const FIELD_TYPES = [
  { id: 'text', label: 'Text' },
  { id: 'number', label: 'Number' },
  { id: 'date', label: 'Date' },
  { id: 'select', label: 'Select (Dropdown)' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'url', label: 'URL' },
  { id: 'textarea', label: 'Long Text' },
  { id: 'rating', label: 'Rating (1–5)' },
];

const DEFAULT_PREFERENCES = {
  theme: 'minimal-dark',
  accent: '#6366f1',
  density: 'comfortable',
  default_view: 'today',
  today_widgets: TODAY_WIDGET_DEFS.map((w) => ({ id: w.id, enabled: true })),
  home_widgets: HOME_WIDGET_DEFS.map((w) => ({ id: w.id, enabled: true })),
};

function createEmptySpaceDraft(spaces = []) {
  const maxPos = spaces.reduce((max, s) => Math.max(max, Number(s?.position) || 0), 0);
  return {
    id: null,
    name: '',
    icon: '✦',
    color: '#6366f1',
    position: maxPos + 1,
  };
}

function createEmptyModuleDraft() {
  return {
    id: null,
    name: '',
    category: 'custom',
    description: '',
    renderer: 'table',
    statusesText: 'open, in_progress, done',
    fields: [
      { key: 'notes', label: 'Notes', type: 'textarea', optionsText: '', _manualKey: false },
    ],
  };
}

function createEmptyTemplateDraft() {
  return {
    editingId: null,
    id: '',
    name: '',
    description: '',
    default_modules: ['kanban', 'timeline'],
    columnsText: 'backlog, todo, in_progress, in_review, done',
    _manualId: false,
  };
}

const uiState = {
  activeTab: 'appearance',
  loaded: false,
  preferences: structuredCloneSafe(DEFAULT_PREFERENCES),
  spaces: [],
  modules: [],
  templates: [],
  plugins: [],
  spaceDraft: createEmptySpaceDraft([]),
  spaceFormOpen: false,
  confirmDeleteSpaceId: null,
  moduleDraft: createEmptyModuleDraft(),
  moduleFormOpen: false,
  confirmDeleteModuleId: null,
  templateDraft: createEmptyTemplateDraft(),
  templateFormOpen: false,
  busyKey: null,
  statusMessage: '',
};

function structuredCloneSafe(val) {
  return JSON.parse(JSON.stringify(val));
}

function sanitizeHexColor(raw, fallback = '#6366f1') {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
}

function sanitizeSlug(raw, fallback = 'item') {
  const slug = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallback;
}

function splitCsv(text) {
  return String(text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeWidgetList(rawList, defs) {
  const knownIds = new Set(defs.map((d) => d.id));
  const out = [];
  const seen = new Set();
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      const id = String(item?.id || '').trim();
      if (!knownIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, enabled: item?.enabled !== false });
    }
  }
  for (const def of defs) {
    if (!seen.has(def.id)) {
      out.push({ id: def.id, enabled: true });
    }
  }
  return out;
}

function normalizePreferences(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const validThemes = new Set(THEME_PRESETS.map((t) => t.id));
  const theme = validThemes.has(src.theme) ? src.theme : DEFAULT_PREFERENCES.theme;
  const accent = sanitizeHexColor(src.accent, DEFAULT_PREFERENCES.accent);
  const density = src.density === 'compact' ? 'compact' : 'comfortable';
  const default_view = src.default_view === 'projects' ? 'projects' : 'today';
  return {
    theme,
    accent,
    density,
    default_view,
    today_widgets: normalizeWidgetList(src.today_widgets, TODAY_WIDGET_DEFS),
    home_widgets: normalizeWidgetList(src.home_widgets, HOME_WIDGET_DEFS),
  };
}

function notify(store, message, kind = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, kind);
    return;
  }
  let host = document.getElementById('toast-container');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-container';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = String(message || '');
  host.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function applyPreferencesPreview(store, prefs) {
  const normalized = normalizePreferences(prefs);
  if (typeof store?.applyPreferences === 'function') {
    store.applyPreferences(normalized);
  } else {
    const isLight = normalized.theme === 'paper-light' || normalized.theme === 'sand-light';
    document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme-preset', normalized.theme);
    document.documentElement.setAttribute('data-density', normalized.density);
    document.documentElement.style.setProperty('--accent', normalized.accent);
    if (store?.state) {
      store.state.preferences = normalized;
    }
  }
  uiState.preferences = normalized;
}

function injectCustomizeFallbackStyles() {
  if (document.getElementById('pms-customize-fallback-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-customize-fallback-styles';
  style.textContent = `
    :where(.customize-page) { display: flex; flex-direction: column; gap: 18px; max-width: 1080px; margin: 0 auto; }
    :where(.customize-header) { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    :where(.customize-title) { margin: 0; font-size: 1.45rem; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; }
    :where(.customize-subtitle) { margin: 4px 0 0; font-size: 0.88rem; color: var(--text-muted); }
    :where(.customize-stack) { display: flex; flex-direction: column; gap: 16px; }
    :where(.customize-section-desc) { margin: 0 0 12px; font-size: 12.5px; color: var(--text-muted); }

    :where(.theme-preset-grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 10px; }
    :where(.theme-preset-card) {
      display: flex; flex-direction: column; gap: 8px; padding: 10px;
      border-radius: var(--radius-md); border: 1px solid var(--border);
      background: var(--bg-subtle); color: var(--text); text-align: left;
      font-family: inherit; cursor: pointer;
      transition: border-color 0.14s, transform 0.08s, box-shadow 0.14s;
    }
    :where(.theme-preset-card:hover) { border-color: var(--border-strong); transform: translateY(-1px); }
    :where(.theme-preset-card.active) { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-subtle); }
    :where(.theme-mini-preview) {
      height: 54px; border-radius: 7px; padding: 7px; display: flex; flex-direction: column; justify-content: space-between;
      border: 1px solid transparent; overflow: hidden;
    }
    :where(.theme-mini-bar) { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    :where(.theme-mini-dots) { display: flex; gap: 3px; }
    :where(.theme-mini-dot) { width: 6px; height: 6px; border-radius: 999px; opacity: 0.75; }
    :where(.theme-mini-blocks) { display: grid; grid-template-columns: 1fr 1.6fr; gap: 5px; height: 22px; }
    :where(.theme-mini-block) { border-radius: 4px; }
    :where(.theme-preset-meta) { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    :where(.theme-preset-name) { font-size: 12.5px; font-weight: 600; }
    :where(.theme-preset-note) { font-size: 11px; color: var(--text-muted); }

    :where(.swatch-row) { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
    :where(.swatch) {
      width: 28px; height: 28px; border-radius: 999px; border: 2px solid transparent;
      cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center;
      transition: transform 0.1s, box-shadow 0.14s, border-color 0.14s;
      color: #ffffff; font-size: 12px; font-weight: 700;
    }
    :where(.swatch:hover) { transform: scale(1.08); }
    :where(.swatch.active) { border-color: var(--surface); box-shadow: 0 0 0 2px var(--text); }
    :where(.swatch-color-picker) {
      display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 6px;
      border-radius: 999px; border: 1px solid var(--border-strong); background: var(--bg-subtle);
      font-size: 12px; color: var(--text-muted); cursor: pointer;
    }
    :where(.swatch-color-picker input[type="color"]) {
      width: 22px; height: 22px; padding: 0; border: none; background: transparent; cursor: pointer;
    }

    :where(.segmented-group) { display: inline-flex; gap: 4px; padding: 3px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-subtle); }
    :where(.segmented-btn) {
      padding: 6px 12px; border: none; border-radius: calc(var(--radius-sm) - 2px);
      background: transparent; color: var(--text-muted); font-family: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer;
      transition: background 0.12s, color 0.12s;
    }
    :where(.segmented-btn.active) { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: var(--shadow-sm); }

    :where(.widget-list) { display: flex; flex-direction: column; gap: 8px; }
    :where(.widget-toggle-row) {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 9px 11px; border-radius: var(--radius-sm); border: 1px solid var(--border);
      background: var(--bg-subtle);
    }
    :where(.widget-row-left) { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
    :where(.widget-row-text) { display: flex; flex-direction: column; min-width: 0; }
    :where(.widget-row-label) { font-size: 13px; font-weight: 600; }
    :where(.widget-row-hint) { font-size: 11.5px; color: var(--text-muted); }
    :where(.widget-row-controls) { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
    :where(.toggle-check) { width: 17px; height: 17px; accent-color: var(--accent); cursor: pointer; margin: 0; flex-shrink: 0; }

    :where(.studio-list) { display: flex; flex-direction: column; gap: 8px; }
    :where(.studio-row) {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 12px 14px; border-radius: var(--radius-md); border: 1px solid var(--border);
      background: var(--bg-subtle);
    }
    :where(.studio-row-main) { display: flex; align-items: flex-start; gap: 10px; min-width: 0; flex: 1 1 260px; }
    :where(.studio-row-actions) { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    :where(.space-dot) { width: 11px; height: 11px; border-radius: 999px; flex-shrink: 0; margin-top: 5px; }
    :where(.space-icon-badge) {
      width: 28px; height: 28px; border-radius: var(--radius-sm); border: 1px solid var(--border);
      background: var(--surface); display: inline-flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0;
    }
    :where(.icon-picker-row) { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    :where(.icon-pick-btn) {
      width: 32px; height: 32px; border-radius: var(--radius-sm); border: 1px solid var(--border-strong);
      background: var(--bg-subtle); color: var(--text); font-size: 14px; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
    }
    :where(.icon-pick-btn.active) { border-color: var(--accent); background: var(--accent-subtle); color: var(--accent-hover); }

    :where(.schema-builder) { display: flex; flex-direction: column; gap: 8px; }
    .customize-page .schema-field-row {
      display: grid; grid-template-columns: minmax(120px, 1.2fr) minmax(110px, 1fr) minmax(120px, 1fr) auto;
      gap: 8px; align-items: start; padding: 10px; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--bg-subtle);
    }
    .customize-page .schema-field-options { grid-column: 1 / -1; }
    :where(.inline-confirm-bar) {
      width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 8px 10px; border-radius: var(--radius-sm); border: 1px solid rgba(239, 68, 68, 0.35);
      background: var(--danger-bg); font-size: 12.5px;
    }

    :where(.plugin-grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
    :where(.plugin-card) {
      display: flex; flex-direction: column; gap: 8px; padding: 14px;
      border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle);
    }
    :where(.code-snippet) {
      margin: 6px 0 0; padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border);
      background: var(--bg-elevated); font-family: var(--font-mono); font-size: 12px; overflow-x: auto; line-height: 1.45;
    }
    :where(.file-upload-label) {
      display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
    }
    :where(.file-upload-input) { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

    @media (max-width: 760px) {
      :where(.grid-2) { grid-template-columns: 1fr; }
      .customize-page .schema-field-row { grid-template-columns: 1fr; }
    }
  `;
  document.head.appendChild(style);
}

async function hydrateData(api, store) {
  const [settingsRes, spacesRes, modulesRes, templatesRes, pluginsRes] = await Promise.all([
    typeof api?.getSettings === 'function' ? api.getSettings().catch(() => null) : Promise.resolve(null),
    typeof api?.listSpaces === 'function' ? api.listSpaces().catch(() => null) : Promise.resolve(null),
    typeof api?.listModules === 'function' ? api.listModules().catch(() => null) : Promise.resolve(null),
    typeof api?.listTemplates === 'function' ? api.listTemplates().catch(() => null) : Promise.resolve(null),
    typeof api?.listPlugins === 'function' ? api.listPlugins().catch(() => null) : Promise.resolve(null),
  ]);

  const fallbackPrefs = store?.state?.preferences || uiState.preferences;
  uiState.preferences = normalizePreferences(settingsRes || fallbackPrefs);

  const spaces = Array.isArray(spacesRes)
    ? spacesRes
    : Array.isArray(store?.state?.spaces)
      ? store.state.spaces
      : [];
  uiState.spaces = [...spaces].sort(
    (a, b) => (Number(a.position) || 0) - (Number(b.position) || 0) || String(a.name).localeCompare(String(b.name))
  );

  const modules = Array.isArray(modulesRes)
    ? modulesRes
    : Array.isArray(store?.state?.modules)
      ? store.state.modules
      : [];
  uiState.modules = modules;

  const templates = Array.isArray(templatesRes)
    ? templatesRes
    : Array.isArray(store?.state?.templates)
      ? store.state.templates
      : [];
  uiState.templates = templates;

  const plugins = Array.isArray(pluginsRes)
    ? pluginsRes
    : Array.isArray(store?.state?.plugins)
      ? store.state.plugins
      : [];
  uiState.plugins = plugins;

  if (store?.state) {
    store.state.preferences = uiState.preferences;
    store.state.spaces = uiState.spaces;
    store.state.modules = uiState.modules;
    store.state.templates = uiState.templates;
    store.state.plugins = uiState.plugins;
  }

  uiState.loaded = true;
}

async function persistPreferences(api, store, nextPrefs) {
  const normalized = normalizePreferences(nextPrefs);
  applyPreferencesPreview(store, normalized);
  uiState.statusMessage = 'Saving…';
  try {
    if (typeof api?.saveSettings === 'function') {
      const saved = await api.saveSettings(normalized);
      const finalPrefs = normalizePreferences(saved || normalized);
      applyPreferencesPreview(store, finalPrefs);
    }
    uiState.statusMessage = 'Saved';
  } catch (err) {
    uiState.statusMessage = '';
    notify(store, err?.message || 'Failed to save preferences', 'error');
  }
}

function renderAppearanceTab() {
  const prefs = uiState.preferences;
  const accent = sanitizeHexColor(prefs.accent);

  const themeCardsHtml = THEME_PRESETS.map((preset) => {
    const active = prefs.theme === preset.id;
    return `
      <button
        type="button"
        class="theme-preset-card${active ? ' active' : ''}"
        data-action="select-theme"
        data-theme-id="${escapeHtml(preset.id)}"
        aria-pressed="${active ? 'true' : 'false'}"
      >
        <div
          class="theme-mini-preview"
          style="background:${escapeHtml(preset.bg)};border-color:${escapeHtml(preset.border)};color:${escapeHtml(preset.text)};"
        >
          <div class="theme-mini-bar">
            <div class="theme-mini-dots">
              <span class="theme-mini-dot" style="background:${escapeHtml(accent)};"></span>
              <span class="theme-mini-dot" style="background:${escapeHtml(preset.text)};opacity:0.35;"></span>
            </div>
            <span style="width:26px;height:5px;border-radius:99px;background:${escapeHtml(accent)};"></span>
          </div>
          <div class="theme-mini-blocks">
            <span class="theme-mini-block" style="background:${escapeHtml(preset.subtle)};border:1px solid ${escapeHtml(preset.border)};"></span>
            <span class="theme-mini-block" style="background:${escapeHtml(preset.surface)};border:1px solid ${escapeHtml(preset.border)};"></span>
          </div>
        </div>
        <div class="theme-preset-meta">
          <div>
            <div class="theme-preset-name">${escapeHtml(preset.name)}</div>
            <div class="theme-preset-note">${escapeHtml(preset.note)}</div>
          </div>
          ${active ? '<span class="badge badge-active">Active</span>' : ''}
        </div>
      </button>
    `;
  }).join('');

  const swatchesHtml = ACCENT_SWATCHES.map((sw) => {
    const active = accent === sw.color.toLowerCase();
    return `
      <button
        type="button"
        class="swatch${active ? ' active' : ''}"
        data-action="select-accent"
        data-accent="${escapeHtml(sw.color)}"
        style="background:${escapeHtml(sw.color)};"
        title="${escapeHtml(sw.label)} (${escapeHtml(sw.color)})"
        aria-label="Accent ${escapeHtml(sw.label)}"
        aria-pressed="${active ? 'true' : 'false'}"
      >${active ? '✓' : ''}</button>
    `;
  }).join('');

  const renderWidgetColumn = (title, description, listKey, widgets, defs) => {
    const defMap = new Map(defs.map((d) => [d.id, d]));
    const rowsHtml = widgets
      .map((w, idx) => {
        const def = defMap.get(w.id) || { id: w.id, label: w.id };
        return `
          <div class="widget-toggle-row" data-widget-list="${escapeHtml(listKey)}" data-widget-id="${escapeHtml(w.id)}">
            <label class="widget-row-left" style="cursor:pointer;">
              <input
                type="checkbox"
                class="toggle-check"
                data-action="toggle-widget"
                data-list-key="${escapeHtml(listKey)}"
                data-widget-id="${escapeHtml(w.id)}"
                ${w.enabled ? 'checked' : ''}
              />
              <span class="widget-row-text">
                <span class="widget-row-label">${escapeHtml(def.label)}</span>
                ${def.hint ? `<span class="widget-row-hint">${escapeHtml(def.hint)}</span>` : ''}
              </span>
            </label>
            <div class="widget-row-controls">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-action="move-widget"
                data-list-key="${escapeHtml(listKey)}"
                data-index="${idx}"
                data-dir="-1"
                ${idx === 0 ? 'disabled' : ''}
                title="Move up"
                aria-label="Move ${escapeHtml(def.label)} up"
              >↑</button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-action="move-widget"
                data-list-key="${escapeHtml(listKey)}"
                data-index="${idx}"
                data-dir="1"
                ${idx === widgets.length - 1 ? 'disabled' : ''}
                title="Move down"
                aria-label="Move ${escapeHtml(def.label)} down"
              >↓</button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${escapeHtml(title)}</h3>
        </div>
        <p class="customize-section-desc">${escapeHtml(description)}</p>
        <div class="widget-list">${rowsHtml}</div>
      </div>
    `;
  };

  return `
    <div class="customize-stack">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Theme Presets</h3>
          <span class="badge badge-idle${uiState.statusMessage ? '' : ' hidden'}" id="appearance-save-status">${escapeHtml(uiState.statusMessage)}</span>
        </div>
        <p class="customize-section-desc">Preview and switch your visual palette instantly.</p>
        <div class="theme-preset-grid">${themeCardsHtml}</div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Accent Color</h3>
          </div>
          <p class="customize-section-desc">Applies across active tabs, buttons, focus rings, and highlights.</p>
          <div class="swatch-row">
            ${swatchesHtml}
            <label class="swatch-color-picker" title="Pick custom accent hex color">
              <input
                type="color"
                id="custom-accent-picker"
                value="${escapeHtml(accent)}"
                aria-label="Custom accent color"
              />
              <span class="mono" id="custom-accent-hex">${escapeHtml(accent)}</span>
            </label>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Layout &amp; Startup</h3>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:13px;font-weight:600;">Density</div>
                <div class="text-muted" style="font-size:12px;">Adjust spacing and row height.</div>
              </div>
              <div class="segmented-group" role="group" aria-label="Density">
                <button
                  type="button"
                  class="segmented-btn${prefs.density === 'comfortable' ? ' active' : ''}"
                  data-action="set-density"
                  data-value="comfortable"
                >Comfortable</button>
                <button
                  type="button"
                  class="segmented-btn${prefs.density === 'compact' ? ' active' : ''}"
                  data-action="set-density"
                  data-value="compact"
                >Compact</button>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:13px;font-weight:600;">Default Home View</div>
                <div class="text-muted" style="font-size:12px;">Where PulsePM opens by default.</div>
              </div>
              <div class="segmented-group" role="group" aria-label="Default Home View">
                <button
                  type="button"
                  class="segmented-btn${prefs.default_view === 'today' ? ' active' : ''}"
                  data-action="set-default-view"
                  data-value="today"
                >Today</button>
                <button
                  type="button"
                  class="segmented-btn${prefs.default_view === 'projects' ? ' active' : ''}"
                  data-action="set-default-view"
                  data-value="projects"
                >Projects</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        ${renderWidgetColumn(
          'Today View Widgets',
          'Show, hide, and reorder cards on your daily Today view.',
          'today_widgets',
          prefs.today_widgets,
          TODAY_WIDGET_DEFS
        )}
        ${renderWidgetColumn(
          'Projects / Mission Control Widgets',
          'Tailor the Projects hub — hide Live AI Agents for a pure Life Organizer.',
          'home_widgets',
          prefs.home_widgets,
          HOME_WIDGET_DEFS
        )}
      </div>
    </div>
  `;
}

function renderSpacesTab() {
  const spaces = uiState.spaces;
  const draft = uiState.spaceDraft;
  const isEditing = Boolean(draft.id);

  const spaceRowsHtml =
    spaces.length === 0
      ? `<div class="empty-state" style="padding:22px;"><p>No spaces configured yet. Add your first space below.</p></div>`
      : spaces
          .map((sp) => {
            const color = sanitizeHexColor(sp.color, '#6366f1');
            const confirming = uiState.confirmDeleteSpaceId === sp.id;
            return `
              <div class="studio-row" data-space-id="${escapeHtml(sp.id)}">
                <div class="studio-row-main">
                  <span class="space-dot" style="background:${escapeHtml(color)};" aria-hidden="true"></span>
                  <span class="space-icon-badge" aria-hidden="true">${escapeHtml(sp.icon || '⌘')}</span>
                  <div style="min-width:0;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      <strong style="font-size:13.5px;">${escapeHtml(sp.name)}</strong>
                      <span class="badge mono">${escapeHtml(sp.id)}</span>
                      <span class="badge">pos ${escapeHtml(sp.position ?? 0)}</span>
                    </div>
                    <div class="text-muted" style="font-size:12px;margin-top:2px;">
                      Color <span class="mono">${escapeHtml(color)}</span>
                      ${sp.updated_at ? ` · Updated ${escapeHtml(formatRelative(sp.updated_at))}` : ''}
                    </div>
                  </div>
                </div>
                <div class="studio-row-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    data-action="edit-space"
                    data-space-id="${escapeHtml(sp.id)}"
                  >Edit</button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    data-action="ask-delete-space"
                    data-space-id="${escapeHtml(sp.id)}"
                    ${spaces.length <= 1 ? 'disabled title="Keep at least one space"' : ''}
                  >Delete</button>
                </div>
                ${
                  confirming
                    ? `
                      <div class="inline-confirm-bar">
                        <span>Deleting <strong>${escapeHtml(sp.name)}</strong> will reassign its projects cleanly to another space. Continue?</span>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-delete-space">Cancel</button>
                          <button type="button" class="btn btn-danger btn-sm" data-action="confirm-delete-space" data-space-id="${escapeHtml(sp.id)}">Yes, Delete Space</button>
                        </div>
                      </div>
                    `
                    : ''
                }
              </div>
            `;
          })
          .join('');

  const iconButtonsHtml = SPACE_QUICK_ICONS.map((ic) => {
    const active = draft.icon === ic;
    return `
      <button
        type="button"
        class="icon-pick-btn${active ? ' active' : ''}"
        data-action="pick-space-icon"
        data-icon="${escapeHtml(ic)}"
        title="Use ${escapeHtml(ic)}"
      >${escapeHtml(ic)}</button>
    `;
  }).join('');

  return `
    <div class="customize-stack">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Your Spaces</h3>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-space">+ Add Space</button>
        </div>
        <p class="customize-section-desc">
          Spaces organize your sidebar &amp; top-level areas (e.g. Life, Uni/Thesis, Dev, Freelance, Health).
        </p>
        <div class="studio-list">${spaceRowsHtml}</div>
      </div>

      ${
        uiState.spaceFormOpen || isEditing
          ? `
            <form class="card" id="space-form">
              <div class="card-header">
                <h3 class="card-title">${isEditing ? `Edit Space: ${escapeHtml(draft.name || draft.id)}` : 'Add Space'}</h3>
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-space-form">Close</button>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="space-name-input">Space Name</label>
                  <input
                    id="space-name-input"
                    class="input"
                    type="text"
                    required
                    maxlength="48"
                    placeholder="e.g. Freelance, Studio, Health"
                    value="${escapeHtml(draft.name)}"
                  />
                </div>
                <div class="field">
                  <label class="field-label" for="space-position-input">Position</label>
                  <input
                    id="space-position-input"
                    class="input"
                    type="number"
                    step="1"
                    value="${escapeHtml(draft.position)}"
                  />
                </div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="space-icon-input">Icon</label>
                  <div class="icon-picker-row">
                    ${iconButtonsHtml}
                    <input
                      id="space-icon-input"
                      class="input"
                      type="text"
                      maxlength="4"
                      style="width:72px;text-align:center;"
                      value="${escapeHtml(draft.icon)}"
                      aria-label="Custom icon character"
                    />
                  </div>
                </div>
                <div class="field">
                  <label class="field-label" for="space-color-input">Color</label>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <input
                      id="space-color-input"
                      type="color"
                      value="${escapeHtml(sanitizeHexColor(draft.color))}"
                      style="width:42px;height:36px;padding:2px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg-subtle);cursor:pointer;"
                    />
                    <span class="mono text-muted" id="space-color-hex">${escapeHtml(sanitizeHexColor(draft.color))}</span>
                  </div>
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
                <button type="button" class="btn btn-secondary" data-action="close-space-form">Cancel</button>
                <button type="submit" class="btn btn-primary" ${uiState.busyKey === 'save-space' ? 'disabled' : ''}>
                  ${isEditing ? 'Save Space' : 'Create Space'}
                </button>
              </div>
            </form>
          `
          : ''
      }
    </div>
  `;
}

function renderModuleStudioTab() {
  const modules = uiState.modules;
  const customModules = modules.filter((m) => !m.is_builtin);
  const builtinModules = modules.filter((m) => Boolean(m.is_builtin));
  const draft = uiState.moduleDraft;
  const isEditing = Boolean(draft.id);

  const renderModuleRow = (mod) => {
    const statuses = Array.isArray(mod.statuses) ? mod.statuses : [];
    const fields = Array.isArray(mod.fields) ? mod.fields : [];
    const confirming = uiState.confirmDeleteModuleId === mod.id;
    return `
      <div class="studio-row" data-module-id="${escapeHtml(mod.id)}">
        <div class="studio-row-main">
          <div style="min-width:0;width:100%;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:13.5px;">${escapeHtml(mod.name)}</strong>
              <span class="badge mono">${escapeHtml(mod.id)}</span>
              <span class="badge">${escapeHtml(mod.category || 'custom')}</span>
              <span class="badge badge-idle">${escapeHtml(mod.renderer || 'table')}</span>
              ${mod.is_builtin ? '<span class="badge">Built-In</span>' : '<span class="badge badge-active">Custom</span>'}
            </div>
            ${mod.description ? `<div class="text-muted" style="font-size:12.5px;margin-top:4px;">${escapeHtml(mod.description)}</div>` : ''}
            <div class="text-faint" style="font-size:11.5px;margin-top:5px;">
              Statuses: ${statuses.length ? statuses.map((s) => `<span class="mono">${escapeHtml(s)}</span>`).join(', ') : 'none'}
              · Fields: ${escapeHtml(fields.length)}
            </div>
          </div>
        </div>
        <div class="studio-row-actions">
          ${
            mod.is_builtin
              ? `<button type="button" class="btn btn-secondary btn-sm" data-action="clone-module" data-module-id="${escapeHtml(mod.id)}">Clone as Custom</button>`
              : `
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit-module" data-module-id="${escapeHtml(mod.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-action="ask-delete-module" data-module-id="${escapeHtml(mod.id)}">Delete</button>
              `
          }
        </div>
        ${
          confirming
            ? `
              <div class="inline-confirm-bar">
                <span>Delete custom module <strong>${escapeHtml(mod.name)}</strong>? Existing items stored under it will remain untouched in the database.</span>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-delete-module">Cancel</button>
                  <button type="button" class="btn btn-danger btn-sm" data-action="confirm-delete-module" data-module-id="${escapeHtml(mod.id)}">Delete Module</button>
                </div>
              </div>
            `
            : ''
        }
      </div>
    `;
  };

  const fieldRowsHtml = draft.fields
    .map((f, idx) => {
      const typeOptions = FIELD_TYPES.map(
        (ft) => `<option value="${escapeHtml(ft.id)}"${f.type === ft.id ? ' selected' : ''}>${escapeHtml(ft.label)}</option>`
      ).join('');
      return `
        <div class="schema-field-row" data-field-index="${idx}">
          <div class="field" style="margin-bottom:0;">
            <label class="field-label">Label</label>
            <input
              type="text"
              class="input"
              data-field-prop="label"
              data-index="${idx}"
              placeholder="e.g. Author, Rating, Price"
              value="${escapeHtml(f.label)}"
              required
            />
          </div>
          <div class="field" style="margin-bottom:0;">
            <label class="field-label">Key</label>
            <input
              type="text"
              class="input mono"
              data-field-prop="key"
              data-index="${idx}"
              placeholder="auto_key"
              value="${escapeHtml(f.key)}"
              required
            />
          </div>
          <div class="field" style="margin-bottom:0;">
            <label class="field-label">Type</label>
            <select class="select" data-field-prop="type" data-index="${idx}">
              ${typeOptions}
            </select>
          </div>
          <div style="display:flex;align-items:flex-end;height:100%;padding-top:20px;">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-action="remove-schema-field"
              data-index="${idx}"
              title="Remove field"
              aria-label="Remove field"
            >✕</button>
          </div>
          ${
            f.type === 'select'
              ? `
                <div class="field schema-field-options" style="margin-bottom:0;">
                  <label class="field-label">Dropdown Options (comma-separated)</label>
                  <input
                    type="text"
                    class="input"
                    data-field-prop="optionsText"
                    data-index="${idx}"
                    placeholder="e.g. low, medium, high"
                    value="${escapeHtml(f.optionsText || '')}"
                  />
                </div>
              `
              : ''
          }
        </div>
      `;
    })
    .join('');

  return `
    <div class="customize-stack">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Custom Modules (${escapeHtml(customModules.length)})</h3>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-module">+ Create Custom Module</button>
        </div>
        <p class="customize-section-desc">
          Build tailored trackers — Reading Lists, Workout Logs, Meal Plans, CRM Contacts, Paper Reviews — with zero code.
        </p>
        ${
          customModules.length === 0
            ? `<div class="empty-state" style="padding:20px;"><p>No custom modules yet. Click <strong>+ Create Custom Module</strong> to design your first tracker.</p></div>`
            : `<div class="studio-list">${customModules.map(renderModuleRow).join('')}</div>`
        }
      </div>

      ${
        uiState.moduleFormOpen || isEditing
          ? `
            <form class="card" id="module-studio-form">
              <div class="card-header">
                <h3 class="card-title">${isEditing ? `Edit Module: ${escapeHtml(draft.name || draft.id)}` : 'Create Custom Module'}</h3>
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-module-form">Close</button>
              </div>

              <div class="grid-3">
                <div class="field">
                  <label class="field-label" for="mod-name-input">Module Name</label>
                  <input
                    id="mod-name-input"
                    class="input"
                    type="text"
                    required
                    maxlength="64"
                    placeholder="e.g. Reading List, Workouts"
                    value="${escapeHtml(draft.name)}"
                  />
                </div>
                <div class="field">
                  <label class="field-label" for="mod-category-select">Category</label>
                  <select id="mod-category-select" class="select">
                    ${MODULE_CATEGORIES.map(
                      (c) => `<option value="${escapeHtml(c.id)}"${draft.category === c.id ? ' selected' : ''}>${escapeHtml(c.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                <div class="field">
                  <label class="field-label" for="mod-renderer-select">Default Layout Renderer</label>
                  <select id="mod-renderer-select" class="select">
                    ${MODULE_RENDERERS.map(
                      (r) => `<option value="${escapeHtml(r.id)}"${draft.renderer === r.id ? ' selected' : ''}>${escapeHtml(r.label)}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="mod-description-input">Description</label>
                  <input
                    id="mod-description-input"
                    class="input"
                    type="text"
                    placeholder="Short purpose of this module"
                    value="${escapeHtml(draft.description)}"
                  />
                </div>
                <div class="field">
                  <label class="field-label" for="mod-statuses-input">Statuses (comma-separated)</label>
                  <input
                    id="mod-statuses-input"
                    class="input"
                    type="text"
                    placeholder="e.g. wishlist, reading, finished"
                    value="${escapeHtml(draft.statusesText)}"
                  />
                </div>
              </div>

              <div class="field-group-box">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                  <span class="field-group-title" style="margin:0;">Schema Fields</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-action="add-schema-field">+ Add Field</button>
                </div>
                <div class="schema-builder">
                  ${fieldRowsHtml || '<div class="text-muted" style="font-size:12.5px;">No extra fields yet. Click + Add Field to add structured columns.</div>'}
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                <button type="button" class="btn btn-secondary" data-action="close-module-form">Cancel</button>
                <button type="submit" class="btn btn-primary" ${uiState.busyKey === 'save-module' ? 'disabled' : ''}>
                  ${isEditing ? 'Save Module' : 'Create Module'}
                </button>
              </div>
            </form>
          `
          : ''
      }

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Built-In Modules (${escapeHtml(builtinModules.length)})</h3>
        </div>
        <p class="customize-section-desc">Core modules ship with dedicated specialized views. Clone any built-in schema to customize a variant.</p>
        <div class="studio-list">${builtinModules.map(renderModuleRow).join('')}</div>
      </div>
    </div>
  `;
}

function renderTemplatesTab(api) {
  const templates = uiState.templates;
  const modules = uiState.modules;
  const draft = uiState.templateDraft;
  const isEditing = Boolean(draft.editingId);
  const rawExportUrl = typeof api?.exportSetupUrl === 'function' ? api.exportSetupUrl() : '/api/setup/export';
  const safeExportUrl = /^(?:\/|https?:\/\/)/i.test(String(rawExportUrl)) ? rawExportUrl : '/api/setup/export';

  const templateRowsHtml =
    templates.length === 0
      ? `<div class="empty-state" style="padding:20px;"><p>No templates found.</p></div>`
      : templates
          .map((tpl) => {
            const mods = Array.isArray(tpl.default_modules) ? tpl.default_modules : [];
            const cols = Array.isArray(tpl.columns) ? tpl.columns : [];
            return `
              <div class="studio-row" data-template-id="${escapeHtml(tpl.id)}">
                <div class="studio-row-main">
                  <div style="min-width:0;width:100%;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      <strong style="font-size:13.5px;">${escapeHtml(tpl.name)}</strong>
                      <span class="badge mono">${escapeHtml(tpl.id)}</span>
                    </div>
                    ${tpl.description ? `<div class="text-muted" style="font-size:12.5px;margin-top:4px;">${escapeHtml(tpl.description)}</div>` : ''}
                    <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:6px;">
                      ${mods.map((m) => `<span class="badge badge-idle">${escapeHtml(m)}</span>`).join('')}
                    </div>
                    <div class="text-faint" style="font-size:11.5px;margin-top:5px;">
                      Columns: <span class="mono">${escapeHtml(cols.join(', '))}</span>
                      ${tpl.updated_at ? ` · Updated ${escapeHtml(formatRelative(tpl.updated_at))}` : ''}
                    </div>
                  </div>
                </div>
                <div class="studio-row-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    data-action="edit-template"
                    data-template-id="${escapeHtml(tpl.id)}"
                  >Edit</button>
                </div>
              </div>
            `;
          })
          .join('');

  const selectedModSet = new Set(draft.default_modules || []);
  const moduleCheckboxesHtml = modules
    .map((m) => {
      const checked = selectedModSet.has(m.id);
      return `
        <label class="module-toggle${checked ? ' active' : ''}">
          <input
            type="checkbox"
            data-action="toggle-template-module"
            value="${escapeHtml(m.id)}"
            ${checked ? 'checked' : ''}
          />
          <span class="module-toggle-name">${escapeHtml(m.name)}</span>
          <span class="badge">${escapeHtml(m.category || 'custom')}</span>
        </label>
      `;
    })
    .join('');

  return `
    <div class="customize-stack">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Shareable Setup Pack (.pulsepm.json)</h3>
        </div>
        <p class="customize-section-desc">
          Export your Spaces, Custom Modules, Project Templates, and Preferences into a single portable file—or import a setup pack shared by someone else.
        </p>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <a
            href="${escapeHtml(safeExportUrl)}"
            download="pulsepm-setup.pulsepm.json"
            class="btn btn-primary"
          >Export My Setup</a>

          <label class="btn btn-secondary file-upload-label">
            <span>Import Setup Pack…</span>
            <input
              type="file"
              id="setup-pack-import-input"
              class="file-upload-input"
              accept=".json,.pulsepm.json,application/json"
            />
          </label>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Project Templates (${escapeHtml(templates.length)})</h3>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-template">+ New Template</button>
        </div>
        <p class="customize-section-desc">Templates pre-select enabled modules and Kanban columns when creating a new project.</p>
        <div class="studio-list">${templateRowsHtml}</div>
      </div>

      ${
        uiState.templateFormOpen || isEditing
          ? `
            <form class="card" id="template-form">
              <div class="card-header">
                <h3 class="card-title">${isEditing ? `Edit Template: ${escapeHtml(draft.name || draft.id)}` : 'New Template'}</h3>
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-template-form">Close</button>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="tpl-name-input">Template Name</label>
                  <input
                    id="tpl-name-input"
                    class="input"
                    type="text"
                    required
                    placeholder="e.g. Book Writing, Home Renovation"
                    value="${escapeHtml(draft.name)}"
                  />
                </div>
                <div class="field">
                  <label class="field-label" for="tpl-id-input">Template ID</label>
                  <input
                    id="tpl-id-input"
                    class="input mono"
                    type="text"
                    required
                    placeholder="e.g. book_writing"
                    value="${escapeHtml(draft.id)}"
                    ${isEditing ? 'readonly' : ''}
                  />
                </div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="tpl-description-input">Description</label>
                  <input
                    id="tpl-description-input"
                    class="input"
                    type="text"
                    placeholder="What this template is best for"
                    value="${escapeHtml(draft.description)}"
                  />
                </div>
                <div class="field">
                  <label class="field-label" for="tpl-columns-input">Default Kanban Columns (comma-separated)</label>
                  <input
                    id="tpl-columns-input"
                    class="input mono"
                    type="text"
                    value="${escapeHtml(draft.columnsText)}"
                  />
                </div>
              </div>

              <div class="field-group-box">
                <div class="field-group-title">Enabled Modules</div>
                <div class="module-toggle-grid">${moduleCheckboxesHtml}</div>
              </div>

              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                <button type="button" class="btn btn-secondary" data-action="close-template-form">Cancel</button>
                <button type="submit" class="btn btn-primary" ${uiState.busyKey === 'save-template' ? 'disabled' : ''}>
                  ${isEditing ? 'Save Template' : 'Create Template'}
                </button>
              </div>
            </form>
          `
          : ''
      }
    </div>
  `;
}

function renderPluginsTab() {
  const plugins = uiState.plugins;
  if (plugins.length === 0) {
    return `
      <div class="customize-stack">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Drop-In Plugins</h3>
            <span class="badge">Zero Build Step</span>
          </div>
          <p class="customize-section-desc">
            No plugins installed yet. Drop just 2 files into <code class="mono">~/.pms/plugins/&lt;my-plugin&gt;/</code> and reload PulsePM—no bundler or Node.js required.
          </p>

          <div class="grid-2">
            <div>
              <div class="field-label">1. manifest.json</div>
              <pre class="code-snippet">{
  "id": "mood_tracker",
  "name": "Mood Tracker",
  "version": "1.0.0",
  "description": "Calm daily mood check-in tab",
  "entry": "module.js",
  "module_id": "mood_tracker"
}</pre>
            </div>
            <div>
              <div class="field-label">2. module.js</div>
              <pre class="code-snippet">export async function render(container, ctx) {
  const { api, project, moduleDef } = ctx;
  container.innerHTML = "&lt;div class='card'&gt;Hello!&lt;/div&gt;";
}</pre>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const cardsHtml = plugins
    .map(
      (pl) => `
        <div class="plugin-card" data-plugin-id="${escapeHtml(pl.id)}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:14px;">${escapeHtml(pl.name || pl.id)}</strong>
            <span class="badge badge-active">v${escapeHtml(pl.version || '0.1.0')}</span>
          </div>
          <div class="mono text-faint" style="font-size:11.5px;">ID: ${escapeHtml(pl.id)}</div>
          ${pl.description ? `<div class="text-muted" style="font-size:12.5px;">${escapeHtml(pl.description)}</div>` : ''}
          <div style="display:flex;flex-direction:column;gap:4px;font-size:12px;margin-top:4px;">
            <div>Entry JS: <span class="mono">${escapeHtml(pl.entry || '—')}</span></div>
            <div>CSS: <span class="mono">${escapeHtml(pl.css || '—')}</span></div>
            <div>Bound Module: <span class="badge">${escapeHtml(pl.module_id || 'unbound')}</span></div>
          </div>
        </div>
      `
    )
    .join('');

  return `
    <div class="customize-stack">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Installed Plugins (${escapeHtml(plugins.length)})</h3>
        </div>
        <p class="customize-section-desc">Discovered from <code class="mono">~/.pms/plugins/</code>.</p>
        <div class="plugin-grid">${cardsHtml}</div>
      </div>
    </div>
  `;
}

export async function renderCustomize(container, ctx = {}) {
  injectCustomizeFallbackStyles();
  const { api, store } = ctx;

  // Allow deep linking to a specific tab via #/customize?tab=modules
  const hashQuery = window.location.hash.split('?')[1] || '';
  const queryTab = new URLSearchParams(hashQuery).get('tab');
  if (queryTab && STUDIO_TABS.some((t) => t.id === queryTab)) {
    uiState.activeTab = queryTab;
  }

  await hydrateData(api, store);

  const rerender = () => {
    const activeTab = uiState.activeTab;
    const tabsHtml = STUDIO_TABS.map(
      (t) => `
        <button
          type="button"
          class="tab${activeTab === t.id ? ' active' : ''}"
          role="tab"
          aria-selected="${activeTab === t.id ? 'true' : 'false'}"
          data-action="switch-tab"
          data-tab="${escapeHtml(t.id)}"
        >${escapeHtml(t.label)}</button>
      `
    ).join('');

    let bodyHtml = '';
    if (activeTab === 'appearance') bodyHtml = renderAppearanceTab();
    else if (activeTab === 'spaces') bodyHtml = renderSpacesTab();
    else if (activeTab === 'modules') bodyHtml = renderModuleStudioTab();
    else if (activeTab === 'templates') bodyHtml = renderTemplatesTab(api);
    else if (activeTab === 'plugins') bodyHtml = renderPluginsTab();

    container.innerHTML = `
      <div class="customize-page">
        <div class="customize-header">
          <div>
            <h1 class="customize-title">Customize Studio</h1>
            <p class="customize-subtitle">Shape PulsePM into your exact personal Life, Thesis, or Dev workspace.</p>
          </div>
        </div>

        <div class="tabs" role="tablist" aria-label="Customize Studio sections">
          ${tabsHtml}
        </div>

        <div role="tabpanel">
          ${bodyHtml}
        </div>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    // Tab switching
    container.querySelectorAll('[data-action="switch-tab"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.activeTab = btn.getAttribute('data-tab') || 'appearance';
        uiState.statusMessage = '';
        rerender();
      });
    });

    // --- Tab 1: Appearance & Widgets ---
    container.querySelectorAll('[data-action="select-theme"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-theme-id');
        if (!theme) return;
        const next = { ...uiState.preferences, theme };
        rerenderWithPrefs(next);
      });
    });

    container.querySelectorAll('[data-action="select-accent"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const accent = btn.getAttribute('data-accent');
        if (!accent) return;
        const next = { ...uiState.preferences, accent };
        rerenderWithPrefs(next);
      });
    });

    const accentPicker = container.querySelector('#custom-accent-picker');
    if (accentPicker) {
      accentPicker.addEventListener('input', (e) => {
        const next = { ...uiState.preferences, accent: e.target.value };
        applyPreferencesPreview(store, next);
        const hexEl = container.querySelector('#custom-accent-hex');
        if (hexEl) hexEl.textContent = e.target.value;
      });
      accentPicker.addEventListener('change', async (e) => {
        const next = { ...uiState.preferences, accent: e.target.value };
        await persistPreferences(api, store, next);
        rerender();
      });
    }

    container.querySelectorAll('[data-action="set-density"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const density = btn.getAttribute('data-value') === 'compact' ? 'compact' : 'comfortable';
        rerenderWithPrefs({ ...uiState.preferences, density });
      });
    });

    container.querySelectorAll('[data-action="set-default-view"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const default_view = btn.getAttribute('data-value') === 'projects' ? 'projects' : 'today';
        rerenderWithPrefs({ ...uiState.preferences, default_view });
      });
    });

    container.querySelectorAll('[data-action="toggle-widget"]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const listKey = chk.getAttribute('data-list-key');
        const widgetId = chk.getAttribute('data-widget-id');
        const currentList = uiState.preferences[listKey];
        if (!Array.isArray(currentList)) return;
        const nextList = currentList.map((w) => (w.id === widgetId ? { ...w, enabled: chk.checked } : w));
        rerenderWithPrefs({ ...uiState.preferences, [listKey]: nextList });
      });
    });

    container.querySelectorAll('[data-action="move-widget"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const listKey = btn.getAttribute('data-list-key');
        const index = Number(btn.getAttribute('data-index'));
        const dir = Number(btn.getAttribute('data-dir'));
        const currentList = uiState.preferences[listKey];
        if (!Array.isArray(currentList)) return;
        const target = index + dir;
        if (target < 0 || target >= currentList.length) return;
        const nextList = [...currentList];
        const [moved] = nextList.splice(index, 1);
        nextList.splice(target, 0, moved);
        rerenderWithPrefs({ ...uiState.preferences, [listKey]: nextList });
      });
    });

    // --- Tab 2: Spaces ---
    container.querySelector('[data-action="new-space"]')?.addEventListener('click', () => {
      uiState.spaceDraft = createEmptySpaceDraft(uiState.spaces);
      uiState.spaceFormOpen = true;
      rerender();
    });

    container.querySelectorAll('[data-action="close-space-form"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.spaceDraft = createEmptySpaceDraft(uiState.spaces);
        uiState.spaceFormOpen = false;
        rerender();
      });
    });

    container.querySelectorAll('[data-action="edit-space"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-space-id');
        const sp = uiState.spaces.find((s) => s.id === id);
        if (!sp) return;
        uiState.spaceDraft = {
          id: sp.id,
          name: sp.name || '',
          icon: sp.icon || '⌘',
          color: sanitizeHexColor(sp.color),
          position: Number(sp.position) || 0,
        };
        uiState.spaceFormOpen = true;
        uiState.confirmDeleteSpaceId = null;
        rerender();
      });
    });

    container.querySelectorAll('[data-action="pick-space-icon"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.spaceDraft.icon = btn.getAttribute('data-icon') || '✦';
        const iconInput = container.querySelector('#space-icon-input');
        if (iconInput) iconInput.value = uiState.spaceDraft.icon;
        container.querySelectorAll('.icon-pick-btn').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-icon') === uiState.spaceDraft.icon);
        });
      });
    });

    const spaceColorInput = container.querySelector('#space-color-input');
    if (spaceColorInput) {
      spaceColorInput.addEventListener('input', (e) => {
        uiState.spaceDraft.color = e.target.value;
        const hexEl = container.querySelector('#space-color-hex');
        if (hexEl) hexEl.textContent = e.target.value;
      });
    }

    container.querySelector('#space-name-input')?.addEventListener('input', (e) => {
      uiState.spaceDraft.name = e.target.value;
    });
    container.querySelector('#space-icon-input')?.addEventListener('input', (e) => {
      uiState.spaceDraft.icon = e.target.value;
    });
    container.querySelector('#space-position-input')?.addEventListener('input', (e) => {
      uiState.spaceDraft.position = Number(e.target.value) || 0;
    });

    container.querySelector('#space-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = String(uiState.spaceDraft.name || '').trim();
      if (!name) return;
      uiState.busyKey = 'save-space';
      rerender();
      try {
        const payload = {
          ...(uiState.spaceDraft.id ? { id: uiState.spaceDraft.id } : {}),
          name,
          icon: String(uiState.spaceDraft.icon || '✦').trim() || '✦',
          color: sanitizeHexColor(uiState.spaceDraft.color),
          position: Number.isFinite(Number(uiState.spaceDraft.position)) ? Number(uiState.spaceDraft.position) : 0,
        };
        await api.saveSpace(payload);
        uiState.spaceFormOpen = false;
        uiState.spaceDraft = createEmptySpaceDraft(uiState.spaces);
        await hydrateData(api, store);
        await store?.refresh?.();
        notify(store, `Space "${name}" saved`, 'success');
      } catch (err) {
        notify(store, err?.message || 'Failed to save space', 'error');
      } finally {
        uiState.busyKey = null;
        rerender();
      }
    });

    container.querySelectorAll('[data-action="ask-delete-space"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.confirmDeleteSpaceId = btn.getAttribute('data-space-id');
        rerender();
      });
    });

    container.querySelector('[data-action="cancel-delete-space"]')?.addEventListener('click', () => {
      uiState.confirmDeleteSpaceId = null;
      rerender();
    });

    container.querySelector('[data-action="confirm-delete-space"]')?.addEventListener('click', async (btnEvent) => {
      const id = btnEvent.currentTarget.getAttribute('data-space-id');
      if (!id) return;
      try {
        await api.deleteSpace(id);
        uiState.confirmDeleteSpaceId = null;
        if (uiState.spaceDraft.id === id) {
          uiState.spaceDraft = createEmptySpaceDraft(uiState.spaces);
          uiState.spaceFormOpen = false;
        }
        await hydrateData(api, store);
        await store?.refresh?.();
        notify(store, 'Space deleted and projects reassigned', 'success');
      } catch (err) {
        notify(store, err?.message || 'Failed to delete space', 'error');
      } finally {
        rerender();
      }
    });

    // --- Tab 3: Module Studio ---
    container.querySelector('[data-action="new-module"]')?.addEventListener('click', () => {
      uiState.moduleDraft = createEmptyModuleDraft();
      uiState.moduleFormOpen = true;
      rerender();
    });

    container.querySelectorAll('[data-action="close-module-form"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.moduleDraft = createEmptyModuleDraft();
        uiState.moduleFormOpen = false;
        rerender();
      });
    });

    container.querySelectorAll('[data-action="edit-module"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mod = uiState.modules.find((m) => m.id === btn.getAttribute('data-module-id'));
        if (!mod) return;
        uiState.moduleDraft = {
          id: mod.id,
          name: mod.name || '',
          category: mod.category || 'custom',
          description: mod.description || '',
          renderer: mod.renderer && mod.renderer !== 'builtin' ? mod.renderer : 'table',
          statusesText: Array.isArray(mod.statuses) ? mod.statuses.join(', ') : '',
          fields: (Array.isArray(mod.fields) ? mod.fields : []).map((f) => ({
            key: f.key || '',
            label: f.label || '',
            type: f.type || 'text',
            optionsText: Array.isArray(f.options) ? f.options.join(', ') : '',
            _manualKey: true,
          })),
        };
        uiState.moduleFormOpen = true;
        uiState.confirmDeleteModuleId = null;
        rerender();
      });
    });

    container.querySelectorAll('[data-action="clone-module"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mod = uiState.modules.find((m) => m.id === btn.getAttribute('data-module-id'));
        if (!mod) return;
        uiState.moduleDraft = {
          id: null,
          name: `${mod.name} Copy`,
          category: mod.category === 'core' ? 'custom' : mod.category || 'custom',
          description: mod.description || '',
          renderer: mod.renderer && mod.renderer !== 'builtin' ? mod.renderer : 'table',
          statusesText: Array.isArray(mod.statuses) ? mod.statuses.join(', ') : 'open, done',
          fields: (Array.isArray(mod.fields) ? mod.fields : []).map((f) => ({
            key: f.key || '',
            label: f.label || '',
            type: f.type || 'text',
            optionsText: Array.isArray(f.options) ? f.options.join(', ') : '',
            _manualKey: true,
          })),
        };
        uiState.moduleFormOpen = true;
        rerender();
      });
    });

    container.querySelector('#mod-name-input')?.addEventListener('input', (e) => {
      uiState.moduleDraft.name = e.target.value;
    });
    container.querySelector('#mod-category-select')?.addEventListener('change', (e) => {
      uiState.moduleDraft.category = e.target.value;
    });
    container.querySelector('#mod-renderer-select')?.addEventListener('change', (e) => {
      uiState.moduleDraft.renderer = e.target.value;
    });
    container.querySelector('#mod-description-input')?.addEventListener('input', (e) => {
      uiState.moduleDraft.description = e.target.value;
    });
    container.querySelector('#mod-statuses-input')?.addEventListener('input', (e) => {
      uiState.moduleDraft.statusesText = e.target.value;
    });

    container.querySelector('[data-action="add-schema-field"]')?.addEventListener('click', () => {
      uiState.moduleDraft.fields.push({
        key: '',
        label: '',
        type: 'text',
        optionsText: '',
        _manualKey: false,
      });
      rerender();
    });

    container.querySelectorAll('[data-action="remove-schema-field"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = Number(btn.getAttribute('data-index'));
        uiState.moduleDraft.fields.splice(index, 1);
        rerender();
      });
    });

    container.querySelectorAll('[data-field-prop]').forEach((el) => {
      const prop = el.getAttribute('data-field-prop');
      const index = Number(el.getAttribute('data-index'));
      const evtName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evtName, (e) => {
        const field = uiState.moduleDraft.fields[index];
        if (!field) return;
        field[prop] = e.target.value;
        if (prop === 'key') {
          field._manualKey = Boolean(e.target.value.trim());
        } else if (prop === 'label' && !field._manualKey) {
          field.key = sanitizeSlug(e.target.value, 'field');
          const keyInput = container.querySelector(`[data-field-prop="key"][data-index="${index}"]`);
          if (keyInput) keyInput.value = field.key;
        } else if (prop === 'type') {
          rerender();
        }
      });
    });

    container.querySelector('#module-studio-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = String(uiState.moduleDraft.name || '').trim();
      if (!name) return;
      uiState.busyKey = 'save-module';
      rerender();
      try {
        const statuses = splitCsv(uiState.moduleDraft.statusesText);
        const fields = uiState.moduleDraft.fields
          .map((f) => {
            const label = String(f.label || '').trim();
            const key = sanitizeSlug(f.key || label, 'field');
            if (!label && !key) return null;
            return {
              key,
              label: label || key,
              type: f.type || 'text',
              options: f.type === 'select' ? splitCsv(f.optionsText) : [],
            };
          })
          .filter(Boolean);

        const payload = {
          ...(uiState.moduleDraft.id ? { id: uiState.moduleDraft.id } : {}),
          name,
          category: uiState.moduleDraft.category || 'custom',
          description: String(uiState.moduleDraft.description || '').trim(),
          renderer: uiState.moduleDraft.renderer || 'table',
          statuses: statuses.length ? statuses : ['open', 'done'],
          fields,
        };
        await api.saveModule(payload);
        uiState.moduleFormOpen = false;
        uiState.moduleDraft = createEmptyModuleDraft();
        await hydrateData(api, store);
        await store?.refresh?.();
        notify(store, `Module "${name}" saved`, 'success');
      } catch (err) {
        notify(store, err?.message || 'Failed to save module', 'error');
      } finally {
        uiState.busyKey = null;
        rerender();
      }
    });

    container.querySelectorAll('[data-action="ask-delete-module"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.confirmDeleteModuleId = btn.getAttribute('data-module-id');
        rerender();
      });
    });

    container.querySelector('[data-action="cancel-delete-module"]')?.addEventListener('click', () => {
      uiState.confirmDeleteModuleId = null;
      rerender();
    });

    container.querySelector('[data-action="confirm-delete-module"]')?.addEventListener('click', async (btnEvent) => {
      const id = btnEvent.currentTarget.getAttribute('data-module-id');
      if (!id) return;
      try {
        await api.deleteModule(id);
        uiState.confirmDeleteModuleId = null;
        if (uiState.moduleDraft.id === id) {
          uiState.moduleDraft = createEmptyModuleDraft();
          uiState.moduleFormOpen = false;
        }
        await hydrateData(api, store);
        await store?.refresh?.();
        notify(store, 'Custom module deleted', 'success');
      } catch (err) {
        notify(store, err?.message || 'Failed to delete module', 'error');
      } finally {
        rerender();
      }
    });

    // --- Tab 4: Templates & Setup Packs ---
    const setupImportInput = container.querySelector('#setup-pack-import-input');
    if (setupImportInput) {
      setupImportInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const json = JSON.parse(text);
          if (!json || typeof json !== 'object') {
            throw new Error('Invalid setup pack JSON');
          }
          await api.importSetup(json);
          await hydrateData(api, store);
          applyPreferencesPreview(store, uiState.preferences);
          await store?.refresh?.();
          notify(store, 'Setup pack imported successfully', 'success');
        } catch (err) {
          notify(store, err?.message || 'Failed to import setup pack', 'error');
        } finally {
          e.target.value = '';
          rerender();
        }
      });
    }

    container.querySelector('[data-action="new-template"]')?.addEventListener('click', () => {
      uiState.templateDraft = createEmptyTemplateDraft();
      uiState.templateFormOpen = true;
      rerender();
    });

    container.querySelectorAll('[data-action="close-template-form"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.templateDraft = createEmptyTemplateDraft();
        uiState.templateFormOpen = false;
        rerender();
      });
    });

    container.querySelectorAll('[data-action="edit-template"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = uiState.templates.find((t) => t.id === btn.getAttribute('data-template-id'));
        if (!tpl) return;
        uiState.templateDraft = {
          editingId: tpl.id,
          id: tpl.id,
          name: tpl.name || '',
          description: tpl.description || '',
          default_modules: Array.isArray(tpl.default_modules) ? [...tpl.default_modules] : [],
          columnsText: Array.isArray(tpl.columns) ? tpl.columns.join(', ') : 'backlog, todo, in_progress, in_review, done',
          _manualId: true,
        };
        uiState.templateFormOpen = true;
        rerender();
      });
    });

    container.querySelector('#tpl-name-input')?.addEventListener('input', (e) => {
      uiState.templateDraft.name = e.target.value;
      if (!uiState.templateDraft.editingId && !uiState.templateDraft._manualId) {
        uiState.templateDraft.id = sanitizeSlug(e.target.value, '');
        const idInput = container.querySelector('#tpl-id-input');
        if (idInput) idInput.value = uiState.templateDraft.id;
      }
    });

    container.querySelector('#tpl-id-input')?.addEventListener('input', (e) => {
      uiState.templateDraft.id = e.target.value;
      uiState.templateDraft._manualId = Boolean(e.target.value.trim());
    });

    container.querySelector('#tpl-description-input')?.addEventListener('input', (e) => {
      uiState.templateDraft.description = e.target.value;
    });

    container.querySelector('#tpl-columns-input')?.addEventListener('input', (e) => {
      uiState.templateDraft.columnsText = e.target.value;
    });

    container.querySelectorAll('[data-action="toggle-template-module"]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const modId = chk.value;
        const set = new Set(uiState.templateDraft.default_modules || []);
        if (chk.checked) set.add(modId);
        else set.delete(modId);
        uiState.templateDraft.default_modules = Array.from(set);
        chk.closest('.module-toggle')?.classList.toggle('active', chk.checked);
      });
    });

    container.querySelector('#template-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = String(uiState.templateDraft.name || '').trim();
      const id = sanitizeSlug(uiState.templateDraft.id || name, 'custom_template');
      if (!name || !id) return;
      uiState.busyKey = 'save-template';
      rerender();
      try {
        const cols = splitCsv(uiState.templateDraft.columnsText);
        const payload = {
          id,
          name,
          description: String(uiState.templateDraft.description || '').trim(),
          default_modules: uiState.templateDraft.default_modules || [],
          columns: cols.length ? cols : ['backlog', 'todo', 'in_progress', 'in_review', 'done'],
          custom_field_schema: {},
        };
        await api.saveTemplate(payload);
        uiState.templateFormOpen = false;
        uiState.templateDraft = createEmptyTemplateDraft();
        await hydrateData(api, store);
        await store?.refresh?.();
        notify(store, `Template "${name}" saved`, 'success');
      } catch (err) {
        notify(store, err?.message || 'Failed to save template', 'error');
      } finally {
        uiState.busyKey = null;
        rerender();
      }
    });
  };

  async function rerenderWithPrefs(nextPrefs) {
    uiState.preferences = normalizePreferences(nextPrefs);
    uiState.statusMessage = 'Saving…';
    applyPreferencesPreview(store, uiState.preferences);
    rerender();
    await persistPreferences(api, store, uiState.preferences);
    const badgeEl = container.querySelector('#appearance-save-status');
    if (badgeEl) {
      badgeEl.textContent = uiState.statusMessage;
      badgeEl.classList.toggle('hidden', !uiState.statusMessage);
    }
  }

  rerender();
}
