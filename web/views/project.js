import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const LIFECYCLES = ['active', 'sidelined', 'completed', 'archived'];
const DOMAINS = [
  { id: 'dev', label: 'Dev (Software & Engineering)', badge: 'Dev', cls: 'domain-dev' },
  { id: 'academic', label: 'Uni / Thesis (Academic & Research)', badge: 'Uni', cls: 'domain-academic' },
  { id: 'life', label: 'Life (Personal & Habits)', badge: 'Life', cls: 'domain-life' },
];
const DEFAULT_CUSTOM_STATUSES = ['open', 'in_progress', 'done'];
const activeTabByProject = new Map();

function inferDomainFromTemplate(templateId) {
  const tpl = String(templateId || '').trim().toLowerCase();
  if (tpl === 'thesis' || tpl === 'research') return 'academic';
  if (tpl === 'life_area' || tpl === 'personal_sprint') return 'life';
  return 'dev';
}

function getDomainMeta(project) {
  const raw = String(project?.domain || inferDomainFromTemplate(project?.template_id))
    .trim()
    .toLowerCase();
  return DOMAINS.find((d) => d.id === raw) || DOMAINS[0];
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
  const host = document.querySelector('.toast-container') || document.body;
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
    :where(.pms-project-header) { display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem 1.25rem; border-radius: 10px; border: 1px solid var(--border, #2d333b); background: var(--bg-surface, #161b22); }
    :where(.pms-project-top) { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 0.75rem; }
    :where(.pms-project-title-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
    :where(.pms-project-title-row h1) { margin: 0; font-size: 1.35rem; }
    :where(.pms-project-actions) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
    :where(.pms-project-meta) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; font-size: 0.85rem; color: var(--text-muted, #8b949e); }
    :where(.pms-agent-strip) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
    :where(.pms-resume-banner) { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid var(--accent, #58a6ff); background: color-mix(in srgb, var(--accent, #58a6ff) 10%, transparent); }
    :where(.pms-tabs) { display: flex; flex-wrap: nowrap; gap: 0.35rem; border-bottom: 1px solid var(--border, #2d333b); padding-bottom: 0.5rem; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; scroll-snap-type: x proximity; max-width: 100%; }
    :where(.pms-tabs::-webkit-scrollbar) { display: none; }
    :where(.pms-tabs .tab) { flex: 0 0 auto; white-space: nowrap; scroll-snap-align: start; }
    :where(.domain-dev) { background: rgba(59, 130, 246, 0.14); color: #60a5fa; border-color: rgba(59, 130, 246, 0.36); }
    :where(.domain-academic) { background: rgba(168, 85, 247, 0.15); color: #c084fc; border-color: rgba(168, 85, 247, 0.38); }
    :where(.domain-life) { background: rgba(16, 185, 129, 0.14); color: #34d399; border-color: rgba(16, 185, 129, 0.36); }
    @media (max-width: 640px) {
      :where(.pms-project-header) { padding: 0.85rem 0.9rem; }
      :where(.pms-project-actions) { width: 100%; }
      :where(.pms-project-actions .btn), :where(.pms-project-actions .select) { min-height: 34px; }
      :where(.pms-tabs .tab) { padding: 8px 12px; min-height: 36px; }
    }
    :where(.pms-tab-panel) { min-height: 240px; }
    :where(.pms-modal-backdrop) { position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; padding: 1rem; }
    :where(.pms-modal) { width: min(720px, 100%); max-height: 90vh; overflow-y: auto; border-radius: 10px; border: 1px solid var(--border, #2d333b); background: var(--bg-surface, #161b22); color: var(--text, #e6edf3); padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
    :where(.pms-modal-header) { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
    :where(.pms-modal-header h2, .pms-modal-header h3) { margin: 0; }
    :where(.pms-modal-footer) { display: flex; justify-content: flex-end; gap: 0.5rem; }
    :where(.pms-form-grid) { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.75rem; }
    :where(.pms-form-group) { display: flex; flex-direction: column; gap: 0.35rem; }
    :where(.pms-module-checklist) { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.45rem; }
    :where(.pms-check-item) { display: flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.5rem; border: 1px solid var(--border, #2d333b); border-radius: 6px; cursor: pointer; font-size: 0.88rem; }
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
  return moduleMap.get(moduleId) || {
    id: moduleId,
    name: moduleId,
    description: 'Custom project module',
    statuses: DEFAULT_CUSTOM_STATUSES,
    fields: [],
  };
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

function openCustomizeModal(project, moduleDefs, { api, store, onSaved }) {
  const existing = document.querySelector('.pms-customize-modal-root');
  if (existing) existing.remove();

  const knownIds = new Set(moduleDefs.map((m) => m.id));
  const customEnabled = (project.enabled_modules || []).filter((id) => !knownIds.has(id));
  const selectedSet = new Set(project.enabled_modules || []);
  const currentDomain = getDomainMeta(project).id;
  const initialColumns = Array.isArray(project.columns) && project.columns.length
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
      ...moduleDefs.map((m) => ({ id: m.id, name: m.name, isCustom: false })),
      ...customEnabled.map((id) => ({ id, name: `${id} (custom)`, isCustom: true })),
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
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="pms-customize-form">
        <div class="form-grid pms-form-grid">
          <div class="field pms-form-group">
            <label class="field-label" for="cust-name">Project Name</label>
            <input id="cust-name" class="input" name="name" type="text" required value="${escapeHtml(project.name || '')}" />
          </div>
          <div class="field pms-form-group">
            <label class="field-label" for="cust-domain">Life Domain</label>
            <select id="cust-domain" class="select" name="domain">
              ${DOMAINS.map(
                (d) => `<option value="${escapeHtml(d.id)}" ${d.id === currentDomain ? 'selected' : ''}>${escapeHtml(d.label)}</option>`
              ).join('')}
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
          <label class="field-label">Enabled Modules</label>
          <div class="module-toggle-grid" id="cust-module-checklist">
            ${renderChecklist()}
          </div>
          <div class="pms-inline-row" style="margin-top:0.35rem;">
            <input id="cust-new-module" class="input" type="text" placeholder="Add custom module ID (e.g. datasets, hardware)" style="flex:1;min-width:180px;" />
            <button type="button" class="btn btn-sm" id="cust-add-module-btn">+ Add Custom Module</button>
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

  const close = () => root.remove();
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) {
      close();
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
    const domain = form.elements.domain?.value || currentDomain;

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

async function renderGenericModuleTable(panelEl, moduleId, { project, api, store, moduleDef, refreshProject }) {
  const statuses = Array.isArray(moduleDef?.statuses) && moduleDef.statuses.length
    ? moduleDef.statuses
    : DEFAULT_CUSTOM_STATUSES;

  let items = [];
  panelEl.innerHTML = `<div class="loading muted">Loading ${escapeHtml(moduleDef?.name || moduleId)}...</div>`;
  try {
    items = await api.listModuleItems(project.id, moduleId);
  } catch (err) {
    panelEl.innerHTML = `<div class="empty-state">Failed to load items: ${escapeHtml(err.message)}</div>`;
    return;
  }

  const openItemModal = (existing = null) => {
    const root = document.createElement('div');
    root.className = 'modal-backdrop pms-modal-backdrop';
    const currentStatus = existing?.status || statuses[0] || 'open';
    const statusOptions = statuses.includes(currentStatus) ? statuses : [currentStatus, ...statuses];

    root.innerHTML = `
      <div class="modal pms-modal" role="dialog" aria-modal="true">
        <div class="modal-header pms-modal-header">
          <h3>${existing ? 'Edit Item' : `Add ${escapeHtml(moduleDef?.name || moduleId)} Item`}</h3>
          <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
        </div>
        <form class="modal-body pms-project-shell" id="generic-item-form">
          <div class="pms-form-grid">
            <div class="form-group pms-form-group">
              <label class="label">Title</label>
              <input class="input" name="title" type="text" required value="${escapeHtml(existing?.title || '')}" />
            </div>
            <div class="form-group pms-form-group">
              <label class="label">Status</label>
              <select class="select" name="status">
                ${statusOptions.map((s) => `<option value="${escapeHtml(s)}" ${s === currentStatus ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group pms-form-group">
            <label class="label">Data (JSON object)</label>
            <textarea class="textarea mono" name="data" rows="6">${escapeHtml(JSON.stringify(existing?.data || {}, null, 2))}</textarea>
            <small class="muted" id="generic-json-err" style="color:var(--danger, #f85149);display:none;"></small>
          </div>
          <div class="modal-footer pms-modal-footer">
            <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
            <button type="submit" class="btn btn-primary">Save</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(root);

    const close = () => root.remove();
    root.addEventListener('click', (e) => {
      if (e.target === root || e.target.closest('[data-action="close"]')) close();
    });

    const form = root.querySelector('#generic-item-form');
    const errEl = root.querySelector('#generic-json-err');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.style.display = 'none';
      let parsed = {};
      const raw = form.elements.data.value.trim();
      if (raw) {
        try {
          parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Data must be a JSON object');
          }
        } catch (err) {
          errEl.textContent = err.message;
          errEl.style.display = 'block';
          return;
        }
      }
      try {
        await api.upsertModuleItem({
          id: existing?.id,
          project_id: project.id,
          module_id: moduleId,
          item_type: existing?.item_type || moduleId,
          title: form.elements.title.value.trim(),
          status: form.elements.status.value,
          data: parsed,
          position: existing?.position,
        });
        notify(store, 'Item saved', 'success');
        close();
        await renderGenericModuleTable(panelEl, moduleId, { project, api, store, moduleDef, refreshProject });
      } catch (err) {
        notify(store, `Save failed: ${err.message}`, 'error');
      }
    });
  };

  const rowsHtml = items
    .map((item) => {
      const dataPairs = item.data && typeof item.data === 'object' ? Object.entries(item.data) : [];
      const dataSummary = dataPairs.length
        ? dataPairs
            .slice(0, 4)
            .map(([k, v]) => `<span class="badge">${escapeHtml(k)}: ${escapeHtml(typeof v === 'string' ? v : JSON.stringify(v))}</span>`)
            .join(' ')
        : '<span class="muted">-</span>';
      const rowStatuses = statuses.includes(item.status) ? statuses : [item.status, ...statuses];

      return `
        <tr data-item-id="${escapeHtml(item.id)}">
          <td><strong>${escapeHtml(item.title)}</strong></td>
          <td>
            <select class="select select-sm generic-status-select" data-id="${escapeHtml(item.id)}">
              ${rowStatuses.map((s) => `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
            </select>
          </td>
          <td>${dataSummary}</td>
          <td class="muted">${escapeHtml(formatRelative(item.updated_at) || formatDate(item.updated_at) || '')}</td>
          <td>
            <div class="pms-inline-row">
              <button type="button" class="btn btn-secondary btn-sm generic-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm generic-del-btn" data-id="${escapeHtml(item.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  panelEl.innerHTML = `
    <div class="card">
      <div class="toolbar" style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <div>
          <h3 style="margin:0;">${escapeHtml(moduleDef?.name || moduleId)}</h3>
          <small class="muted">Custom / generic module workspace (${items.length} items)</small>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="generic-add-btn">+ Add Item</button>
      </div>
      ${
        items.length
          ? `<div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Fields</th>
                    <th>Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>`
          : `<div class="empty-state muted">No items in <code>${escapeHtml(moduleId)}</code> yet. Click <strong>+ Add Item</strong> to create one.</div>`
      }
    </div>
  `;

  panelEl.querySelector('#generic-add-btn')?.addEventListener('click', () => openItemModal(null));

  const itemById = new Map(items.map((i) => [i.id, i]));
  panelEl.querySelectorAll('.generic-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const item = itemById.get(sel.dataset.id);
      if (!item) return;
      try {
        await api.upsertModuleItem({
          id: item.id,
          project_id: project.id,
          module_id: moduleId,
          item_type: item.item_type,
          title: item.title,
          status: sel.value,
          data: item.data || {},
          position: item.position,
        });
        item.status = sel.value;
        notify(store, 'Status updated', 'success');
      } catch (err) {
        notify(store, `Update failed: ${err.message}`, 'error');
        sel.value = item.status;
      }
    });
  });

  panelEl.querySelectorAll('.generic-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = itemById.get(btn.dataset.id);
      if (item) openItemModal(item);
    });
  });

  panelEl.querySelectorAll('.generic-del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = itemById.get(btn.dataset.id);
      if (!item || !window.confirm(`Delete "${item.title}"?`)) return;
      try {
        await api.deleteModuleItem(item.id);
        notify(store, 'Item deleted', 'success');
        await renderGenericModuleTable(panelEl, moduleId, { project, api, store, moduleDef, refreshProject });
      } catch (err) {
        notify(store, `Delete failed: ${err.message}`, 'error');
      }
    });
  });
}

async function renderActiveTabPanel(panelEl, tabId, { project, api, store, moduleMap, refreshProject }) {
  const moduleDef = getModuleMeta(moduleMap, tabId);
  if (!/^[a-z0-9_-]+$/i.test(tabId)) {
    await renderGenericModuleTable(panelEl, tabId, { project, api, store, moduleDef, refreshProject });
    return;
  }

  panelEl.innerHTML = `<div class="loading muted">Loading ${escapeHtml(getTabLabel(tabId, moduleMap))}...</div>`;
  try {
    const mod = await import(`../modules/${tabId}.js`);
    if (typeof mod?.render === 'function') {
      await mod.render(panelEl, { project, api, store, moduleDef, refreshProject });
      return;
    }
  } catch (err) {
    // Unknown/custom module ID without a built-in renderer falls back to generic editable table.
    console.debug(`Falling back to generic module table for "${tabId}":`, err);
  }

  await renderGenericModuleTable(panelEl, tabId, { project, api, store, moduleDef, refreshProject });
}

export async function renderProject(container, projectId, ctx) {
  injectFallbackStyles();
  const { api, store, navigate } = ctx || {};

  container.innerHTML = `<div class="loading muted">Loading project workspace...</div>`;

  let project;
  let context;
  let moduleDefs = store?.state?.modules || [];

  try {
    const fetches = [api.getProject(projectId), api.getProjectContext(projectId)];
    if (!moduleDefs.length && typeof api.listModules === 'function') {
      fetches.push(api.listModules());
    }
    const results = await Promise.all(fetches);
    project = results[0];
    context = results[1];
    if (results[2]) moduleDefs = results[2];
  } catch (err) {
    container.innerHTML = `
      <div class="card empty-state">
        <p>Could not load project <code>${escapeHtml(projectId)}</code>: ${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-secondary" id="pms-back-home-err">Back to Mission Control</button>
      </div>
    `;
    container.querySelector('#pms-back-home-err')?.addEventListener('click', () => navigate('/'));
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
    ? agents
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
        .join('')
    : '<span class="muted">No active agents on this project</span>';

  const customFieldEntries =
    project.custom_fields && typeof project.custom_fields === 'object' && !Array.isArray(project.custom_fields)
      ? Object.entries(project.custom_fields).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      : [];

  const customFieldsHtml = customFieldEntries
    .map(([k, v]) => `<span class="badge">${escapeHtml(k)}: ${escapeHtml(typeof v === 'string' ? v : JSON.stringify(v))}</span>`)
    .join('');

  const activeSprint = context?.active_sprint || null;
  const sprintTargetTab = tabs.includes('sprints') ? 'sprints' : tabs.includes('kanban') ? 'kanban' : tabs[0];
  const domainMeta = getDomainMeta(project);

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
          <div>
            <div style="margin-bottom:0.35rem;">
              <a href="#/" class="btn btn-ghost btn-sm" id="pms-back-link">&larr; Mission Control</a>
            </div>
            <div class="pms-project-title-row">
              <h1>${escapeHtml(project.name)}</h1>
              <span class="badge mono">${escapeHtml(project.slug)}</span>
              <span class="badge">${escapeHtml(project.template_id)}</span>
              <span class="badge ${domainMeta.cls}" title="Life Domain">${escapeHtml(domainMeta.badge)}</span>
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
            <a class="btn btn-secondary btn-sm" href="${escapeHtml(mdUrl)}" download="${escapeHtml(project.slug)}.md">Export MD</a>
            <a class="btn btn-secondary btn-sm" href="${escapeHtml(jsonUrl)}" download="${escapeHtml(project.slug)}.json">Export JSON</a>
            <a class="btn btn-secondary btn-sm" href="${escapeHtml(bibUrl)}" download="${escapeHtml(project.slug)}.bib">Export BibTeX</a>
            <button type="button" class="btn btn-primary btn-sm" id="pms-customize-btn">Customize Project</button>
          </div>
        </div>

        <div class="pms-project-meta">
          ${project.repo_path ? `<span class="mono">Repo: ${escapeHtml(project.repo_path)}</span>` : ''}
          <span>Updated ${escapeHtml(formatRelative(project.updated_at) || formatDate(project.updated_at) || '')}</span>
          ${customFieldsHtml}
        </div>

        <div class="pms-agent-strip">
          <span class="muted" style="font-size:0.82rem;">Agents:</span>
          ${agentsHtml}
        </div>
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
    navigate('/');
  });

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
    openCustomizeModal(project, moduleDefs, { api, store, onSaved: refreshProject });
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
