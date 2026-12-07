import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const LIFECYCLES = ['active', 'sidelined', 'completed', 'archived'];
const DEFAULT_SPACES = [
  { id: 'dev', name: 'Engineering', icon: '⌘', color: '#6366f1' },
  { id: 'academic', name: 'Academic', icon: '◎', color: '#0ea5e9' },
  { id: 'life', name: 'Life', icon: '✦', color: '#10b981' },
];
const BUILTIN_MODULES = new Set([
  'logs',
  'kanban',
  'sprints',
  'timeline',
  'git_links',
  'literature',
  'experiments',
  'chapters',
  'advisor_notes',
  'habits',
  'goals',
  'notes',
]);
const DEFAULT_CUSTOM_STATUSES = ['open', 'in_progress', 'done'];
const activeTabByProject = new Map();

function inferDomainFromTemplate(templateId) {
  const tpl = String(templateId || '').trim().toLowerCase();
  if (tpl === 'thesis' || tpl === 'research') return 'academic';
  if (tpl === 'life_area' || tpl === 'personal_sprint') return 'life';
  return 'dev';
}

function getSpacesList(store) {
  const spaces = store?.state?.spaces;
  return Array.isArray(spaces) && spaces.length ? spaces : DEFAULT_SPACES;
}

function sanitizeCssColor(color) {
  const raw = String(color || '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(raw)) return raw;
  if (/^(rgb|hsl)a?\([0-9.,%\s]+\)$/i.test(raw)) return raw;
  if (/^[a-z]{3,24}$/i.test(raw)) return raw;
  return '#6366f1';
}

function resolveProjectSpace(project, spaces) {
  const raw = String(project?.domain || inferDomainFromTemplate(project?.template_id))
    .trim()
    .toLowerCase();
  const match = spaces.find((s) => String(s.id || '').trim().toLowerCase() === raw);
  if (match) return match;
  return spaces[0] || DEFAULT_SPACES[0];
}

function notify(store, message, type = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, type);
    return;
  }
  if (typeof store?.notify === 'function') {
    store.notify(message, type);
    return;
  }
  const host = document.getElementById('toast-container') || document.body;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function injectFallbackStyles() {
  if (document.getElementById('pms-project-fallback-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-project-fallback-styles';
  style.textContent = `
    :where(.pms-project-shell) { display: flex; flex-direction: column; gap: 1rem; }
    :where(.pms-project-header) { display: flex; flex-direction: column; gap: 0.65rem; padding: 1rem 1.2rem; border-radius: var(--radius-md, 10px); border: 1px solid var(--border, #2d333b); background: var(--surface, #161b22); }
    :where(.pms-project-top) { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 0.75rem; }
    :where(.pms-project-title-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem; }
    :where(.pms-project-title-row h1) { margin: 0; font-size: 1.3rem; letter-spacing: -0.01em; }
    :where(.pms-project-actions) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
    :where(.pms-project-meta) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; font-size: 0.82rem; color: var(--text-muted, #8b949e); }
    :where(.pms-agent-strip) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
    :where(.space-badge) { display: inline-flex; align-items: center; gap: 0.35rem; font-weight: 500; }
    :where(.space-dot) { width: 8px; height: 8px; border-radius: 999px; display: inline-block; flex-shrink: 0; }
    :where(.space-icon) { font-size: 0.9em; line-height: 1; }
    :where(.export-dropdown) { position: relative; display: inline-block; }
    :where(.export-dropdown > summary) { list-style: none; cursor: pointer; user-select: none; }
    :where(.export-dropdown > summary::-webkit-details-marker) { display: none; }
    :where(.export-menu) {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 40;
      min-width: 165px;
      padding: 0.3rem;
      border-radius: var(--radius-sm, 6px);
      border: 1px solid var(--border-strong, rgba(148, 163, 184, 0.26));
      background: var(--bg-elevated, #111622);
      box-shadow: var(--shadow-md, 0 6px 20px rgba(0, 0, 0, 0.42));
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    :where(.export-menu-item) {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.42rem 0.6rem;
      border-radius: 4px;
      font-size: 12.5px;
      color: var(--text, #eef2f8);
      text-decoration: none;
    }
    :where(.export-menu-item:hover) { background: var(--surface-hover, #1d2536); }
    :where(.pms-resume-banner) { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid var(--accent, #58a6ff); background: color-mix(in srgb, var(--accent, #58a6ff) 10%, transparent); }
    :where(.pms-tabs) { display: flex; flex-wrap: nowrap; gap: 0.35rem; border-bottom: 1px solid var(--border, #2d333b); padding-bottom: 0.5rem; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; scroll-snap-type: x proximity; max-width: 100%; }
    :where(.pms-tabs::-webkit-scrollbar) { display: none; }
    :where(.pms-tabs .tab) { flex: 0 0 auto; white-space: nowrap; scroll-snap-align: start; }
    @media (max-width: 640px) {
      :where(.pms-project-header) { padding: 0.85rem 0.9rem; }
      :where(.pms-project-actions) { width: 100%; }
      :where(.pms-project-actions .btn), :where(.pms-project-actions .select) { min-height: 34px; }
      :where(.pms-tabs .tab) { padding: 8px 12px; min-height: 36px; }
    }
    :where(.pms-tab-panel) { min-height: 240px; }
    :where(.pms-modal-backdrop) { position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; padding: 1rem; }
    :where(.pms-modal) { width: min(720px, 100%); max-height: 90vh; overflow-y: auto; border-radius: 10px; border: 1px solid var(--border, #2d333b); background: var(--surface, #161b22); color: var(--text, #e6edf3); padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
    :where(.pms-modal-header) { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
    :where(.pms-modal-header h2, .pms-modal-header h3) { margin: 0; }
    :where(.pms-modal-footer) { display: flex; justify-content: flex-end; gap: 0.5rem; }
    :where(.pms-form-grid) { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.75rem; }
    :where(.pms-form-group) { display: flex; flex-direction: column; gap: 0.35rem; }
    :where(.pms-inline-row) { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    :where(.pms-wip-grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.5rem; }
    :where(.pms-wip-item) { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.45rem 0.55rem; border: 1px solid var(--border, #2d333b); border-radius: 6px; background: var(--bg-subtle, #151b28); font-size: 0.82rem; }
    :where(.tab-shortcut-hint) { font-size: 0.72rem; opacity: 0.58; font-family: var(--font-mono, monospace); }
    :where(.pms-sprint-badge) { cursor: pointer; }
  `;
  document.head.appendChild(style);
}

function getTabLabel(tabId, moduleMap) {
  if (tabId === 'logs') return 'Activity & Decisions';
  return moduleMap.get(tabId)?.name || tabId;
}

function getTabCount(tabId, context) {
  if (!context) return null;
  if (tabId === 'kanban') return context.open_tasks?.length ?? null;
  if (tabId === 'timeline') return context.milestones?.length ?? null;
  if (tabId === 'logs') return context.recent_logs?.length ?? null;
  return context.module_counts?.[tabId] ?? null;
}

function getModuleMeta(moduleMap, moduleId) {
  return (
    moduleMap.get(moduleId) || {
      id: moduleId,
      name: moduleId,
      description: 'Custom project module',
      renderer: 'table',
      statuses: DEFAULT_CUSTOM_STATUSES,
      fields: [],
    }
  );
}

function buildTabList(project) {
  const enabled = Array.isArray(project.enabled_modules) ? project.enabled_modules : [];
  const tabs = [];
  for (const id of enabled) {
    if (id && id !== 'logs' && !tabs.includes(id)) {
      tabs.push(id);
    }
  }
  tabs.push('logs');
  return tabs;
}

function ensurePluginCss(plugin) {
  if (!plugin?.css || !plugin?.id) return;
  const selector = `link[data-pms-plugin-css="${CSS.escape(plugin.id)}"]`;
  if (document.querySelector(selector)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `/plugins/${encodeURIComponent(plugin.id)}/${encodeURIComponent(plugin.css)}`;
  link.setAttribute('data-pms-plugin-css', plugin.id);
  document.head.appendChild(link);
}

function openCustomizeModal(project, moduleDefs, { api, store, navigate, onSaved }) {
  const existing = document.querySelector('.pms-customize-modal-root');
  if (existing) existing.remove();

  const liveModules =
    Array.isArray(store?.state?.modules) && store.state.modules.length
      ? store.state.modules
      : moduleDefs;
  const spaces = getSpacesList(store);
  const currentSpace = resolveProjectSpace(project, spaces);

  const knownIds = new Set(liveModules.map((m) => m.id));
  const customEnabled = (project.enabled_modules || []).filter((id) => !knownIds.has(id));
  const selectedSet = new Set(project.enabled_modules || []);
  const initialColumns =
    Array.isArray(project.columns) && project.columns.length
      ? project.columns
      : ['backlog', 'todo', 'in_progress', 'in_review', 'done'];
  const wipDraft = new Map(
    Object.entries(project.wip_limits && typeof project.wip_limits === 'object' ? project.wip_limits : {}).map(
      ([col, val]) => [col, Number(val) > 0 ? String(Number(val)) : '']
    )
  );

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop pms-customize-modal-root';

  const renderWipInputs = (cols) => {
    const list = cols.length ? cols : initialColumns;
    return list
      .map((col) => {
        const val = wipDraft.get(col) ?? '';
        return `
          <label class="pms-wip-item">
            <span class="mono" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(col)}</span>
            <input
              class="input"
              type="number"
              min="0"
              step="1"
              placeholder="Unlimited"
              data-wip-col="${escapeHtml(col)}"
              value="${escapeHtml(val)}"
            />
          </label>
        `;
      })
      .join('');
  };

  const renderChecklist = () => {
    const items = [
      ...liveModules.map((m) => ({
        id: m.id,
        name: m.name || m.id,
        renderer: m.renderer,
        isCustom: m.is_builtin === false || m.category === 'custom',
      })),
      ...customEnabled.map((id) => ({ id, name: `${id} (custom)`, renderer: 'table', isCustom: true })),
    ];
    return items
      .map(
        (m) => `
        <label class="module-toggle ${selectedSet.has(m.id) ? 'active' : ''}">
          <input type="checkbox" name="enabled_module" value="${escapeHtml(m.id)}" ${selectedSet.has(m.id) ? 'checked' : ''} />
          <span class="module-toggle-name">${escapeHtml(m.name)}</span>
        </label>
      `
      )
      .join('');
  };

  root.innerHTML = `
    <div class="modal modal-lg pms-modal" role="dialog" aria-modal="true" aria-label="Customize Project">
      <div class="modal-header pms-modal-header">
        <h3>Customize Project</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close" aria-label="Close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="pms-customize-form">
        <div class="form-grid pms-form-grid">
          <div class="field pms-form-group">
            <label class="field-label" for="cust-name">Project Name</label>
            <input id="cust-name" class="input" name="name" type="text" required value="${escapeHtml(project.name || '')}" />
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="cust-domain">Space</label>
            <select id="cust-domain" class="select" name="domain">
              ${spaces
                .map((s) => {
                  const label = s.icon ? `${s.icon} ${s.name}` : s.name;
                  return `<option value="${escapeHtml(s.id)}" ${s.id === currentSpace.id ? 'selected' : ''}>${escapeHtml(label)}</option>`;
                })
                .join('')}
            </select>
          </div>
          <div class="field pms-form-group" style="grid-column:1 / -1;">
            <label class="field-label" for="cust-repo">Repository / Workspace Path</label>
            <input id="cust-repo" class="input mono" name="repo_path" type="text" placeholder="/path/to/repo" value="${escapeHtml(project.repo_path || '')}" />
          </div>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="cust-desc">Description</label>
          <textarea id="cust-desc" class="textarea" name="description" rows="2">${escapeHtml(project.description || '')}</textarea>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="cust-resume">Resume Summary ("where I left off")</label>
          <textarea id="cust-resume" class="textarea" name="resume_summary" rows="3" placeholder="Next concrete step, current state, open questions...">${escapeHtml(project.resume_summary || '')}</textarea>
        </div>

        <div class="field pms-form-group">
          <div class="pms-inline-row" style="justify-content:space-between;">
            <label class="field-label" style="margin:0;">Enabled Modules</label>
            <a href="#/customize" class="btn btn-ghost btn-sm" id="cust-create-module-link">Create Custom Module &rarr;</a>
          </div>
          <div class="module-toggle-grid" id="cust-module-checklist">
            ${renderChecklist()}
          </div>
          <div class="pms-inline-row" style="margin-top:0.35rem;">
            <input id="cust-new-module" class="input" type="text" placeholder="Quick-attach module ID (e.g. datasets, hardware)" style="flex:1;min-width:180px;" />
            <button type="button" class="btn btn-sm" id="cust-add-module-btn">+ Attach ID</button>
          </div>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="cust-columns">Kanban Columns (comma-separated)</label>
          <input id="cust-columns" class="input mono" name="columns" type="text" value="${escapeHtml((project.columns || []).join(', '))}" />
        </div>

        <div class="field pms-form-group">
          <label class="field-label">Column WIP Limits <span class="muted" style="font-weight:400;">(blank or 0 = unlimited)</span></label>
          <div class="pms-wip-grid" id="cust-wip-limits-grid">
            ${renderWipInputs(initialColumns)}
          </div>
        </div>

        <div class="field pms-form-group">
          <label class="field-label" for="cust-fields">Custom Fields (JSON object)</label>
          <textarea id="cust-fields" class="textarea mono" name="custom_fields" rows="5">${escapeHtml(JSON.stringify(project.custom_fields && typeof project.custom_fields === 'object' ? project.custom_fields : {}, null, 2))}</textarea>
          <small class="text-muted" id="cust-fields-error" style="color:var(--danger, #f85149);display:none;"></small>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="cust-save-btn">Save Changes</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(root);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    root.remove();
  };

  window.addEventListener('keydown', onKeyDown);
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) {
      close();
    }
  });

  root.querySelector('#cust-create-module-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    close();
    if (typeof navigate === 'function') {
      navigate('/customize');
    } else {
      window.location.hash = '#/customize';
    }
  });

  const checklistEl = root.querySelector('#cust-module-checklist');
  checklistEl.addEventListener('change', (e) => {
    const cb = e.target.closest('input[name="enabled_module"]');
    if (!cb) return;
    if (cb.checked) selectedSet.add(cb.value);
    else selectedSet.delete(cb.value);
    cb.closest('.module-toggle')?.classList.toggle('active', cb.checked);
  });

  const newModInput = root.querySelector('#cust-new-module');
  const addModBtn = root.querySelector('#cust-add-module-btn');
  addModBtn.addEventListener('click', () => {
    const raw = newModInput.value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    if (!raw) {
      notify(store, 'Enter a valid module ID (letters, numbers, _ or -)', 'error');
      return;
    }
    if (raw === 'logs') {
      notify(store, 'Activity & Decisions (logs) is always enabled', 'info');
      newModInput.value = '';
      return;
    }
    if (!knownIds.has(raw) && !customEnabled.includes(raw)) {
      customEnabled.push(raw);
    }
    selectedSet.add(raw);
    checklistEl.innerHTML = renderChecklist();
    newModInput.value = '';
  });

  const form = root.querySelector('#pms-customize-form');
  const fieldsError = root.querySelector('#cust-fields-error');
  const saveBtn = root.querySelector('#cust-save-btn');
  const columnsInput = root.querySelector('#cust-columns');
  const wipGridEl = root.querySelector('#cust-wip-limits-grid');

  wipGridEl.addEventListener('input', (e) => {
    const inp = e.target.closest('input[data-wip-col]');
    if (!inp) return;
    wipDraft.set(inp.dataset.wipCol, inp.value.trim());
  });

  columnsInput.addEventListener('input', () => {
    wipGridEl.querySelectorAll('input[data-wip-col]').forEach((inp) => {
      wipDraft.set(inp.dataset.wipCol, inp.value.trim());
    });
    const parsedCols = columnsInput.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const uniqueCols = Array.from(new Set(parsedCols));
    wipGridEl.innerHTML = renderWipInputs(uniqueCols);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fieldsError.style.display = 'none';

    const name = form.elements.name.value.trim();
    if (!name) {
      notify(store, 'Project name is required', 'error');
      return;
    }

    const columns = Array.from(
      new Set(
        form.elements.columns.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    const wipLimits = {};
    wipGridEl.querySelectorAll('input[data-wip-col]').forEach((inp) => {
      const col = inp.dataset.wipCol;
      const rawVal = inp.value.trim();
      if (!col || !rawVal) return;
      const num = Number.parseInt(rawVal, 10);
      if (Number.isFinite(num) && num > 0) {
        wipLimits[col] = num;
      }
    });

    let customFields = {};
    const rawJson = form.elements.custom_fields.value.trim();
    if (rawJson) {
      try {
        customFields = JSON.parse(rawJson);
        if (!customFields || typeof customFields !== 'object' || Array.isArray(customFields)) {
          throw new Error('Custom fields must be a JSON object');
        }
      } catch (err) {
        fieldsError.textContent = err.message;
        fieldsError.style.display = 'block';
        return;
      }
    }

    const enabledModules = Array.from(selectedSet);
    const repoPathVal = form.elements.repo_path.value.trim();
    const domain = form.elements.domain?.value || currentSpace.id;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
    try {
      await api.updateProject(project.id, {
        name,
        domain,
        description: form.elements.description.value.trim(),
        repo_path: repoPathVal,
        resume_summary: form.elements.resume_summary.value.trim(),
        enabled_modules: enabledModules,
        columns: columns.length ? columns : project.columns,
        wip_limits: wipLimits,
        custom_fields: customFields,
      });
      notify(store, 'Project settings updated', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to update project: ${err.message}`, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Changes';
    }
  });
}

async function renderActiveTabPanel(panelEl, tabId, { project, api, store, moduleMap, refreshProject }) {
  const moduleDef = getModuleMeta(moduleMap, tabId);
  const ctx = { project, api, store, moduleDef, refreshProject };
  panelEl.innerHTML = `<div class="loading muted">Loading ${escapeHtml(getTabLabel(tabId, moduleMap))}...</div>`;

  // 1. Check drop-in plugins first
  const plugins = Array.isArray(store?.state?.plugins) ? store.state.plugins : [];
  const plugin = plugins.find((p) => p && p.module_id === tabId && p.entry);
  if (plugin) {
    try {
      ensurePluginCss(plugin);
      const pluginUrl = `/plugins/${encodeURIComponent(plugin.id)}/${encodeURIComponent(plugin.entry)}`;
      const mod = await import(pluginUrl);
      if (typeof mod?.render === 'function') {
        await mod.render(panelEl, ctx);
        return;
      }
    } catch (err) {
      console.warn(`Plugin renderer failed for "${tabId}", falling back:`, err);
    }
  }

  // 2. Built-in module renderers
  const isBuiltin = tabId === 'logs' || moduleDef?.renderer === 'builtin' || BUILTIN_MODULES.has(tabId);
  if (isBuiltin && /^[a-z0-9_-]+$/i.test(tabId)) {
    try {
      const mod = await import(`../modules/${tabId}.js`);
      if (typeof mod?.render === 'function') {
        await mod.render(panelEl, ctx);
        return;
      }
    } catch (err) {
      console.debug(`Built-in renderer failed for "${tabId}", falling back to Universal Lens:`, err);
    }
  }

  // 3. Universal Schema Lens (custom_renderer.js)
  try {
    const { render } = await import('../modules/custom_renderer.js');
    await render(panelEl, ctx);
  } catch (err) {
    panelEl.innerHTML = `<div class="empty-state">Failed to render module <code>${escapeHtml(tabId)}</code>: ${escapeHtml(err.message)}</div>`;
  }
}

export async function renderProject(container, projectId, ctx) {
  injectFallbackStyles();
  const { api, store, navigate } = ctx || {};

  container.innerHTML = `<div class="loading muted">Loading project workspace...</div>`;

  let project;
  let context;
  let moduleDefs = Array.isArray(store?.state?.modules) ? store.state.modules : [];

  try {
    const tasks = [
      api.getProject(projectId),
      api.getProjectContext(projectId),
      !moduleDefs.length && typeof api.listModules === 'function' ? api.listModules() : Promise.resolve(null),
      (!store?.state?.spaces?.length && typeof api.listSpaces === 'function')
        ? api.listSpaces().catch(() => null)
        : Promise.resolve(null),
      (!store?.state?.plugins && typeof api.listPlugins === 'function')
        ? api.listPlugins().catch(() => null)
        : Promise.resolve(null),
    ];
    const [projRes, ctxRes, modsRes, spacesRes, pluginsRes] = await Promise.all(tasks);
    project = projRes;
    context = ctxRes;
    if (Array.isArray(modsRes)) {
      moduleDefs = modsRes;
      if (store?.state) store.state.modules = modsRes;
    }
    if (Array.isArray(spacesRes) && store?.state) {
      store.state.spaces = spacesRes;
    }
    if (Array.isArray(pluginsRes) && store?.state) {
      store.state.plugins = pluginsRes;
    }
  } catch (err) {
    container.innerHTML = `
      <div class="card empty-state">
        <p>Could not load project <code>${escapeHtml(projectId)}</code>: ${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-secondary" id="pms-back-home-err">Back to Projects</button>
      </div>
    `;
    container.querySelector('#pms-back-home-err')?.addEventListener('click', () => navigate('/projects'));
    return;
  }

  const moduleMap = new Map(moduleDefs.map((m) => [m.id, m]));
  const tabs = buildTabList(project);
  let activeTab = activeTabByProject.get(project.id);
  if (!activeTab || !tabs.includes(activeTab)) {
    activeTab = tabs[0];
    activeTabByProject.set(project.id, activeTab);
  }

  const refreshProject = () => renderProject(container, project.id, ctx);

  const agents = Array.isArray(context?.active_agents) ? context.active_agents : [];
  const agentsHtml = agents.length
    ? `
      <div class="pms-agent-strip">
        <span class="muted" style="font-size:0.8rem;">Agents:</span>
        ${agents
          .map((a) => {
            const title = [a.current_action, a.branch ? `branch: ${a.branch}` : '', formatRelative(a.last_heartbeat)]
              .filter(Boolean)
              .join(' • ');
            return `
              <span class="agent-strip-pill" title="${escapeHtml(title)}">
                <span class="status-dot ${escapeHtml(a.state)}"></span>
                <span class="agent-strip-name">${escapeHtml(a.agent_name || a.agent_id)}</span>
                <span class="badge badge-${escapeHtml(a.state)}">${escapeHtml(a.state.replace('_', ' '))}</span>
                ${a.current_action ? `<span class="text-muted">${escapeHtml(a.current_action)}</span>` : ''}
              </span>
            `;
          })
          .join('')}
      </div>
    `
    : '';

  const customFieldEntries =
    project.custom_fields && typeof project.custom_fields === 'object' && !Array.isArray(project.custom_fields)
      ? Object.entries(project.custom_fields).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      : [];

  const customFieldsHtml = customFieldEntries
    .map(([k, v]) => `<span class="badge">${escapeHtml(k)}: ${escapeHtml(typeof v === 'string' ? v : JSON.stringify(v))}</span>`)
    .join('');

  const activeSprint = context?.active_sprint || null;
  const sprintTargetTab = tabs.includes('sprints') ? 'sprints' : tabs.includes('kanban') ? 'kanban' : tabs[0];
  const space = resolveProjectSpace(project, getSpacesList(store));
  const spaceColor = sanitizeCssColor(space.color);

  const tabsHtml = tabs
    .map((tabId, idx) => {
      const label = getTabLabel(tabId, moduleMap);
      const count = getTabCount(tabId, context);
      const isActive = tabId === activeTab;
      const tabIndex = idx + 1;
      return `
        <button type="button" class="tab ${isActive ? 'active' : ''}" role="tab" aria-selected="${isActive ? 'true' : 'false'}" data-tab="${escapeHtml(tabId)}" data-tab-index="${tabIndex}">
          <span class="tab-shortcut-hint">${tabIndex}</span>
          <span>${escapeHtml(label)}</span>
          ${count !== null ? `<span class="count-pill">${escapeHtml(String(count))}</span>` : ''}
        </button>
      `;
    })
    .join('');

  const mdUrl = api.exportUrl(project.id, 'markdown');
  const jsonUrl = api.exportUrl(project.id, 'json');
  const bibUrl = api.exportUrl(project.id, 'bibtex');

  container.innerHTML = `
    <div class="pms-project-shell">
      <header class="card pms-project-header">
        <div class="pms-project-top">
          <div style="min-width:0;flex:1;">
            <div style="margin-bottom:0.35rem;">
              <a href="#/projects" class="btn btn-ghost btn-sm" id="pms-back-link">&larr; Projects</a>
            </div>
            <div class="pms-project-title-row">
              <h1>${escapeHtml(project.name)}</h1>
              <span class="badge space-badge" title="Space: ${escapeHtml(space.name)}">
                <span class="space-dot" style="background:${escapeHtml(spaceColor)};"></span>
                ${space.icon ? `<span class="space-icon" aria-hidden="true">${escapeHtml(space.icon)}</span>` : ''}
                <span>${escapeHtml(space.name)}</span>
              </span>
              ${
                activeSprint
                  ? `<button type="button" class="badge badge-working pms-sprint-badge" id="pms-active-sprint-badge" data-jump-tab="${escapeHtml(
                      sprintTargetTab
                    )}" title="${escapeHtml(
                      activeSprint.goal ? `Sprint goal: ${activeSprint.goal}` : `Open ${sprintTargetTab} tab`
                    )}">Sprint: ${escapeHtml(activeSprint.name)}</button>`
                  : ''
              }
            </div>
            ${project.description ? `<p class="muted" style="margin:0.35rem 0 0;">${escapeHtml(project.description)}</p>` : ''}
          </div>

          <div class="pms-project-actions">
            <select id="pms-lifecycle-select" class="select lifecycle-select" aria-label="Project lifecycle">
              ${LIFECYCLES.map(
                (lc) => `<option value="${lc}" ${lc === project.lifecycle ? 'selected' : ''}>${lc}</option>`
              ).join('')}
            </select>
            <details class="export-dropdown" id="pms-export-dropdown">
              <summary class="btn btn-secondary btn-sm">Export &#9662;</summary>
              <div class="export-menu" role="menu">
                <a class="export-menu-item" role="menuitem" href="${escapeHtml(mdUrl)}" download="${escapeHtml(project.slug)}.md">
                  <span>Markdown</span>
                  <span class="text-faint mono">.md</span>
                </a>
                <a class="export-menu-item" role="menuitem" href="${escapeHtml(jsonUrl)}" download="${escapeHtml(project.slug)}.json">
                  <span>JSON Bundle</span>
                  <span class="text-faint mono">.json</span>
                </a>
                <a class="export-menu-item" role="menuitem" href="${escapeHtml(bibUrl)}" download="${escapeHtml(project.slug)}.bib">
                  <span>BibTeX</span>
                  <span class="text-faint mono">.bib</span>
                </a>
              </div>
            </details>
            <button type="button" class="btn btn-primary btn-sm" id="pms-customize-btn">Customize</button>
          </div>
        </div>

        <div class="pms-project-meta">
          ${project.repo_path ? `<span class="mono">${escapeHtml(project.repo_path)}</span>` : ''}
          <span>Updated ${escapeHtml(formatRelative(project.updated_at) || formatDate(project.updated_at) || '')}</span>
          ${customFieldsHtml}
        </div>

        ${agentsHtml}
      </header>

      ${
        project.resume_summary && project.resume_summary.trim()
          ? `
        <section class="banner pms-resume-banner" id="pms-resume-banner">
          <div style="flex:1;">
            <div style="font-weight:600;font-size:0.85rem;margin-bottom:0.25rem;">Resume Summary</div>
            <div id="pms-resume-text" style="white-space:pre-wrap;">${escapeHtml(project.resume_summary)}</div>
            <div id="pms-resume-editor" style="display:none;margin-top:0.5rem;">
              <textarea id="pms-resume-input" class="textarea" rows="3">${escapeHtml(project.resume_summary)}</textarea>
              <div class="pms-inline-row" style="margin-top:0.4rem;">
                <button type="button" class="btn btn-primary btn-sm" id="pms-resume-save">Save Summary</button>
                <button type="button" class="btn btn-ghost btn-sm" id="pms-resume-cancel">Cancel</button>
              </div>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="pms-resume-edit-btn">Quick Edit</button>
        </section>
      `
          : ''
      }

      <nav class="tabs pms-tabs" role="tablist" aria-label="Project modules">
        ${tabsHtml}
      </nav>

      <section class="tab-panel pms-tab-panel" id="pms-tab-panel" role="tabpanel"></section>
    </div>
  `;

  container.querySelector('#pms-back-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    navigate('/projects');
  });

  const exportDropdown = container.querySelector('#pms-export-dropdown');
  if (exportDropdown) {
    exportDropdown.querySelectorAll('.export-menu-item').forEach((link) => {
      link.addEventListener('click', () => {
        exportDropdown.open = false;
      });
    });
    const onDocClick = (e) => {
      if (!exportDropdown.isConnected) {
        document.removeEventListener('click', onDocClick);
        return;
      }
      if (exportDropdown.open && !exportDropdown.contains(e.target)) {
        exportDropdown.open = false;
      }
    };
    document.addEventListener('click', onDocClick);
  }

  const lifecycleSelect = container.querySelector('#pms-lifecycle-select');
  lifecycleSelect?.addEventListener('change', async () => {
    const prev = project.lifecycle;
    const next = lifecycleSelect.value;
    try {
      const updated = await api.updateProject(project.id, { lifecycle: next });
      project.lifecycle = updated?.lifecycle || next;
      notify(store, `Lifecycle set to ${next}`, 'success');
    } catch (err) {
      lifecycleSelect.value = prev;
      notify(store, `Failed to update lifecycle: ${err.message}`, 'error');
    }
  });

  container.querySelector('#pms-customize-btn')?.addEventListener('click', () => {
    openCustomizeModal(project, moduleDefs, { api, store, navigate, onSaved: refreshProject });
  });

  const resumeEditBtn = container.querySelector('#pms-resume-edit-btn');
  const resumeTextEl = container.querySelector('#pms-resume-text');
  const resumeEditorEl = container.querySelector('#pms-resume-editor');
  const resumeInputEl = container.querySelector('#pms-resume-input');
  resumeEditBtn?.addEventListener('click', () => {
    const editing = resumeEditorEl.style.display !== 'none';
    resumeEditorEl.style.display = editing ? 'none' : 'block';
    resumeTextEl.style.display = editing ? 'block' : 'none';
    if (!editing) resumeInputEl.focus();
  });
  container.querySelector('#pms-resume-cancel')?.addEventListener('click', () => {
    resumeInputEl.value = project.resume_summary || '';
    resumeEditorEl.style.display = 'none';
    resumeTextEl.style.display = 'block';
  });
  container.querySelector('#pms-resume-save')?.addEventListener('click', async () => {
    const nextSummary = resumeInputEl.value.trim();
    try {
      await api.updateProject(project.id, { resume_summary: nextSummary });
      notify(store, 'Resume summary updated', 'success');
      await refreshProject();
    } catch (err) {
      notify(store, `Failed to update summary: ${err.message}`, 'error');
    }
  });

  const panelEl = container.querySelector('#pms-tab-panel');
  const tabBtns = container.querySelectorAll('.pms-tabs .tab');
  const selectTab = async (nextTab) => {
    if (!nextTab || nextTab === activeTab) return;
    activeTab = nextTab;
    activeTabByProject.set(project.id, activeTab);
    tabBtns.forEach((b) => {
      const active = b.dataset.tab === activeTab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    await renderActiveTabPanel(panelEl, activeTab, { project, api, store, moduleMap, refreshProject });
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      await selectTab(btn.dataset.tab);
    });
  });

  container.querySelector('#pms-active-sprint-badge')?.addEventListener('click', async (e) => {
    const targetTab = e.currentTarget?.dataset?.jumpTab;
    await selectTab(targetTab);
  });

  await renderActiveTabPanel(panelEl, activeTab, { project, api, store, moduleMap, refreshProject });
}
