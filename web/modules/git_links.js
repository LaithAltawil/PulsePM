import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const LINK_KINDS = ['branch', 'pr', 'commit', 'worktree', 'doc'];
const LINK_STATUSES = ['active', 'merged', 'closed'];
const CI_STATUSES = ['unknown', 'passing', 'failing', 'pending'];

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isSafeHttpUrl(raw) {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim());
}

function ciBadgeStyle(ci) {
  switch (ci) {
    case 'passing':
      return 'border-color:var(--success, #22c55e);color:var(--success, #22c55e);';
    case 'failing':
      return 'border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);';
    case 'pending':
      return 'border-color:var(--warning, #f59e0b);color:var(--warning, #f59e0b);';
    default:
      return '';
  }
}

function closeActiveModal() {
  const existing = document.querySelector('[data-pms-modal="git_links"]');
  if (existing) existing.remove();
}

export async function render(container, ctx) {
  const { project, api } = ctx;
  closeActiveModal();

  let items = [];
  let activeKind = 'all';

  container.innerHTML = `
    <div class="module-git-links">
      ${
        project.repo_path
          ? `<div class="card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:1rem;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                <span class="badge">Linked Repo</span>
                <code style="word-break:break-all;">${escapeHtml(project.repo_path)}</code>
              </div>
              <button type="button" class="btn btn-sm btn-ghost" data-action="copy-repo">Copy Path</button>
            </div>`
          : ''
      }

      <div class="card" style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <div class="pill-bar" data-role="kind-pills">
          <button type="button" class="pill active" data-kind="all">All</button>
          ${LINK_KINDS.map((k) => `<button type="button" class="pill" data-kind="${k}">${formatLabel(k)}</button>`).join('')}
        </div>
        <button type="button" class="btn btn-primary" data-action="add-git-link">+ Add Git/Artifact Link</button>
      </div>

      <div data-role="git-error"></div>
      <div data-role="git-content"></div>
    </div>
  `;

  const pillsEl = container.querySelector('[data-role="kind-pills"]');
  const errorEl = container.querySelector('[data-role="git-error"]');
  const contentEl = container.querySelector('[data-role="git-content"]');

  function showError(err) {
    const msg = err?.message || String(err || 'Request failed');
    errorEl.innerHTML = `<div class="card" style="border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);margin-bottom:1rem;">${escapeHtml(msg)}</div>`;
  }

  function clearError() {
    errorEl.innerHTML = '';
  }

  function itemKind(item) {
    return item?.data?.kind || item?.item_type || 'branch';
  }

  async function loadItems() {
    clearError();
    items = (await api.listModuleItems(project.id, 'git_links')) || [];
    renderTable();
  }

  function renderUrlCell(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '<span style="opacity:0.5;">—</span>';
    if (isSafeHttpUrl(trimmed)) {
      return `<a href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all;">${escapeHtml(trimmed)}</a>`;
    }
    return `<code style="word-break:break-all;font-size:0.82rem;">${escapeHtml(trimmed)}</code>`;
  }

  function renderTable() {
    pillsEl.querySelectorAll('.pill').forEach((btn) => {
      const k = btn.getAttribute('data-kind');
      btn.classList.toggle('active', k === activeKind);
    });

    const filtered =
      activeKind === 'all' ? items : items.filter((item) => itemKind(item) === activeKind);

    if (filtered.length === 0) {
      contentEl.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 0.75rem 0;">No tracked git links or artifacts${activeKind !== 'all' ? ` of type "${escapeHtml(activeKind)}"` : ''}.</p>
          <button type="button" class="btn btn-primary" data-action="add-git-link">+ Add Git/Artifact Link</button>
        </div>
      `;
      return;
    }

    contentEl.innerHTML = `
      <div class="card" style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Type</th>
              <th>Branch / Ref</th>
              <th>URL / Path</th>
              <th>Agent</th>
              <th>Checks</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((item) => {
                const data = item.data || {};
                const kind = itemKind(item);
                const ci = data.ci_status || 'unknown';
                return `
                  <tr data-item-id="${escapeHtml(item.id)}">
                    <td>
                      <div style="font-weight:600;">${escapeHtml(item.title)}</div>
                      ${
                        data.notes
                          ? `<div style="font-size:0.82rem;opacity:0.8;margin-top:0.2rem;white-space:pre-wrap;">${escapeHtml(data.notes)}</div>`
                          : ''
                      }
                      <div style="font-size:0.75rem;opacity:0.6;margin-top:0.2rem;" title="${escapeHtml(formatDate(item.updated_at))}">
                        Updated ${escapeHtml(formatRelative(item.updated_at))}
                      </div>
                    </td>
                    <td><span class="badge">${escapeHtml(formatLabel(kind))}</span></td>
                    <td>${data.ref_name ? `<code>${escapeHtml(data.ref_name)}</code>` : '<span style="opacity:0.5;">—</span>'}</td>
                    <td style="max-width:240px;">${renderUrlCell(data.url)}</td>
                    <td>${data.agent ? escapeHtml(data.agent) : '<span style="opacity:0.5;">—</span>'}</td>
                    <td><span class="badge" style="${ciBadgeStyle(ci)}">${escapeHtml(formatLabel(ci))}</span></td>
                    <td>
                      <select
                        class="select"
                        data-action="change-status"
                        data-id="${escapeHtml(item.id)}"
                        aria-label="Artifact status"
                        style="width:auto;min-width:105px;"
                      >
                        ${LINK_STATUSES.map(
                          (st) =>
                            `<option value="${st}" ${item.status === st ? 'selected' : ''}>${formatLabel(st)}</option>`
                        ).join('')}
                      </select>
                    </td>
                    <td>
                      <div style="display:flex;gap:0.35rem;">
                        <button type="button" class="btn btn-sm btn-ghost" data-action="edit-git-link" data-id="${escapeHtml(item.id)}">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger" data-action="delete-git-link" data-id="${escapeHtml(item.id)}">Delete</button>
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function openLinkModal(existing = null) {
    closeActiveModal();
    const isEdit = Boolean(existing);
    const data = existing?.data || {};
    const currentKind = data.kind || existing?.item_type || 'branch';

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', 'git_links');
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="git-modal-title">
        <div class="modal-header">
          <h3 id="git-modal-title">${isEdit ? 'Edit Git / Artifact Link' : 'Add Git / Artifact Link'}</h3>
          <button type="button" class="btn btn-sm btn-ghost" data-modal-close>&times;</button>
        </div>
        <form data-role="git-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Title *</label>
                <input class="input" name="title" required value="${escapeHtml(existing?.title || '')}" placeholder="PR #42: Implement SSE sync" />
              </div>
              <div class="field">
                <label class="field-label">Type</label>
                <select class="select" name="kind">
                  ${LINK_KINDS.map(
                    (k) => `<option value="${k}" ${currentKind === k ? 'selected' : ''}>${formatLabel(k)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Status</label>
                <select class="select" name="status">
                  ${LINK_STATUSES.map(
                    (st) =>
                      `<option value="${st}" ${(existing?.status || 'active') === st ? 'selected' : ''}>${formatLabel(st)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Branch / Ref</label>
                <input class="input" name="ref_name" value="${escapeHtml(data.ref_name || '')}" placeholder="feat/sse-sync" />
              </div>
              <div class="field">
                <label class="field-label">Checks</label>
                <select class="select" name="ci_status">
                  ${CI_STATUSES.map(
                    (ci) =>
                      `<option value="${ci}" ${(data.ci_status || 'unknown') === ci ? 'selected' : ''}>${formatLabel(ci)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Agent</label>
                <input class="input" name="agent" value="${escapeHtml(data.agent || '')}" placeholder="codex-1 / human" />
              </div>
              <div class="field">
                <label class="field-label">URL / Path</label>
                <input class="input" name="url" value="${escapeHtml(data.url || '')}" placeholder="https://github.com/... or local path" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Notes</label>
                <textarea class="textarea" name="notes" rows="3" placeholder="Worktree path, review notes, or commit summary...">${escapeHtml(data.notes || '')}</textarea>
              </div>
            </div>
            <div data-role="modal-error"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Link'}</button>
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

    const form = backdrop.querySelector('[data-role="git-form"]');
    const modalError = backdrop.querySelector('[data-role="modal-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      modalError.innerHTML = '';
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;

      const kind = String(fd.get('kind') || 'branch');
      const status = String(fd.get('status') || 'active');
      const ref_name = String(fd.get('ref_name') || '').trim();
      const url = String(fd.get('url') || '').trim();
      const agent = String(fd.get('agent') || '').trim();
      const ci_status = String(fd.get('ci_status') || 'unknown');
      const notes = String(fd.get('notes') || '').trim();

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        await api.upsertModuleItem({
          ...(isEdit ? { id: existing.id } : {}),
          project_id: project.id,
          module_id: 'git_links',
          item_type: kind,
          title,
          status,
          data: { kind, ref_name, url, agent, ci_status, notes },
        });
        cleanup();
        await loadItems();
      } catch (err) {
        submitBtn.disabled = false;
        modalError.innerHTML = `<div style="color:var(--danger, #ef4444);font-size:0.85rem;">${escapeHtml(err?.message || String(err))}</div>`;
      }
    });

    document.body.appendChild(backdrop);
    form.querySelector('input[name="title"]')?.focus();
  }

  container.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-action="copy-repo"]');
    if (copyBtn && project.repo_path) {
      try {
        await navigator.clipboard?.writeText(project.repo_path);
        const orig = copyBtn.textContent;
        copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          copyBtn.textContent = orig;
        }, 1500);
      } catch {
        // Ignore clipboard denial in restricted contexts
      }
      return;
    }

    const pillBtn = e.target.closest('[data-kind]');
    if (pillBtn) {
      activeKind = pillBtn.getAttribute('data-kind') || 'all';
      renderTable();
      return;
    }

    if (e.target.closest('[data-action="add-git-link"]')) {
      openLinkModal(null);
      return;
    }

    const editBtn = e.target.closest('[data-action="edit-git-link"]');
    if (editBtn) {
      const id = editBtn.getAttribute('data-id');
      const item = items.find((i) => i.id === id);
      if (item) openLinkModal(item);
      return;
    }

    const delBtn = e.target.closest('[data-action="delete-git-link"]');
    if (delBtn) {
      const id = delBtn.getAttribute('data-id');
      const item = items.find((i) => i.id === id);
      if (!confirm(`Delete "${item?.title || id}"?`)) return;
      try {
        await api.deleteModuleItem(id);
        await loadItems();
      } catch (err) {
        showError(err);
      }
    }
  });

  contentEl.addEventListener('change', async (e) => {
    const statusSelect = e.target.closest('[data-action="change-status"]');
    if (!statusSelect) return;
    const id = statusSelect.getAttribute('data-id');
    const item = items.find((i) => i.id === id);
    if (!item) return;

    try {
      await api.upsertModuleItem({
        id: item.id,
        project_id: project.id,
        module_id: 'git_links',
        item_type: itemKind(item),
        title: item.title,
        status: statusSelect.value,
        data: item.data || {},
      });
      await loadItems();
    } catch (err) {
      showError(err);
      renderTable();
    }
  });

  try {
    await loadItems();
  } catch (err) {
    showError(err);
  }
}
