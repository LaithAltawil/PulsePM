import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STATUSES = ['planned', 'running', 'pass', 'fail', 'inconclusive'];
const STATUS_LABELS = {
  all: 'All',
  planned: 'Planned',
  running: 'Running',
  pass: 'Pass',
  fail: 'Fail',
  inconclusive: 'Inconclusive',
};

function notify(store, message, type = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, type);
    return;
  }
  const host = document.querySelector('.toast-container') || document.body;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function openExperimentModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const currentStatus = existing?.status || STATUSES[0];
  const statusOptions = STATUSES.includes(currentStatus) ? STATUSES : [currentStatus, ...STATUSES];

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Experiment' : 'Log Experiment'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Experiment' : 'Log Experiment'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="exp-form">
        <div class="pms-form-grid">
          <div class="form-group pms-form-group">
            <label class="label" for="exp-title">Experiment Title</label>
            <input id="exp-title" class="input" name="title" type="text" required placeholder="Run #12 — LoRA rank 16 ablation" value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="exp-status">Status</label>
            <select id="exp-status" class="select" name="status">
              ${statusOptions.map((s) => `<option value="${escapeHtml(s)}" ${s === currentStatus ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s] || s)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="exp-dataset">Dataset / Input</label>
            <input id="exp-dataset" class="input" name="dataset" type="text" placeholder="MMLU-Pro v1.2 (10k split)" value="${escapeHtml(data.dataset || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="exp-code">Git Commit / Version</label>
            <input id="exp-code" class="input mono" name="code_version" type="text" placeholder="a1b2c3d" value="${escapeHtml(data.code_version || '')}" />
          </div>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="exp-hypothesis">Hypothesis</label>
          <textarea id="exp-hypothesis" class="textarea" name="hypothesis" rows="2">${escapeHtml(data.hypothesis || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="exp-params">Parameters / Config</label>
          <textarea id="exp-params" class="textarea mono" name="parameters" rows="3" placeholder="lr=2e-4, batch_size=32, seed=42">${escapeHtml(data.parameters || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="exp-metrics">Metrics / Results</label>
          <textarea id="exp-metrics" class="textarea mono" name="metrics" rows="3" placeholder="acc=0.842, f1=0.819, loss=0.312">${escapeHtml(data.metrics || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="exp-conclusion">Takeaway / Next Step</label>
          <textarea id="exp-conclusion" class="textarea" name="conclusion" rows="2">${escapeHtml(data.conclusion || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="exp-save-btn">${existing ? 'Save Experiment' : 'Log Experiment'}</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const close = () => root.remove();
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) close();
  });

  const form = root.querySelector('#exp-form');
  const saveBtn = root.querySelector('#exp-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const nextData = {
      ...(existing?.data || {}),
      hypothesis: form.elements.hypothesis.value.trim(),
      parameters: form.elements.parameters.value.trim(),
      dataset: form.elements.dataset.value.trim(),
      code_version: form.elements.code_version.value.trim(),
      metrics: form.elements.metrics.value.trim(),
      conclusion: form.elements.conclusion.value.trim(),
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'experiments',
        item_type: existing?.item_type || 'experiment',
        title,
        status: form.elements.status.value,
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Experiment updated' : 'Experiment logged', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save experiment: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });
}

export async function render(container, ctx) {
  const { project, api, store } = ctx;
  let items = [];
  let activeStatus = 'all';

  const load = async () => {
    items = await api.listModuleItems(project.id, 'experiments');
    draw();
  };

  const draw = () => {
    const counts = { all: items.length };
    for (const st of STATUSES) counts[st] = 0;
    for (const item of items) {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }

    const filtered = items.filter((item) => activeStatus === 'all' || item.status === activeStatus);

    const pillsHtml = ['all', ...STATUSES]
      .map(
        (st) => `
        <button type="button" class="pill ${activeStatus === st ? 'active' : ''}" data-status="${escapeHtml(st)}">
          ${escapeHtml(STATUS_LABELS[st] || st)} (${counts[st] || 0})
        </button>
      `
      )
      .join('');

    const cardsHtml = filtered
      .map((item) => {
        const d = item.data || {};
        const statusList = STATUSES.includes(item.status) ? STATUSES : [item.status, ...STATUSES];
        return `
          <article class="card experiment-card" data-id="${escapeHtml(item.id)}" style="display:flex;flex-direction:column;gap:0.65rem;padding:1rem;border:1px solid var(--border, #2d333b);border-radius:8px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
              <div>
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                  <h4 style="margin:0;">${escapeHtml(item.title)}</h4>
                  <span class="badge status-badge status-${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status] || item.status)}</span>
                </div>
                <div class="muted" style="font-size:0.82rem;margin-top:0.25rem;display:flex;flex-wrap:wrap;gap:0.75rem;">
                  ${d.dataset ? `<span>Dataset: <strong>${escapeHtml(d.dataset)}</strong></span>` : ''}
                  ${d.code_version ? `<span>Version: <code class="mono">${escapeHtml(d.code_version)}</code></span>` : ''}
                  <span title="${escapeHtml(formatDate(item.updated_at) || '')}">Updated ${escapeHtml(formatRelative(item.updated_at) || '')}</span>
                </div>
              </div>
              <div class="pms-inline-row">
                <select class="select select-sm exp-status-select" data-id="${escapeHtml(item.id)}" aria-label="Experiment status">
                  ${statusList.map((s) => `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s] || s)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm exp-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm exp-del-btn" data-id="${escapeHtml(item.id)}">Delete</button>
              </div>
            </div>

            ${
              d.hypothesis
                ? `<div>
                    <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Hypothesis</div>
                    <div style="white-space:pre-wrap;">${escapeHtml(d.hypothesis)}</div>
                  </div>`
                : ''
            }

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0.65rem;">
              <div>
                <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Parameters / Config</div>
                <pre class="mono" style="margin:0.25rem 0 0;padding:0.5rem;border-radius:6px;background:var(--bg-elevated, rgba(128,128,128,0.1));white-space:pre-wrap;font-size:0.84rem;">${escapeHtml(d.parameters || '-')}</pre>
              </div>
              <div>
                <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Metrics / Results</div>
                <pre class="mono" style="margin:0.25rem 0 0;padding:0.5rem;border-radius:6px;background:var(--bg-elevated, rgba(128,128,128,0.1));white-space:pre-wrap;font-size:0.84rem;">${escapeHtml(d.metrics || '-')}</pre>
              </div>
            </div>

            ${
              d.conclusion
                ? `<div>
                    <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Conclusion / Next Step</div>
                    <div style="white-space:pre-wrap;">${escapeHtml(d.conclusion)}</div>
                  </div>`
                : ''
            }
          </article>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card" style="display:flex;flex-direction:column;gap:0.85rem;">
        <div class="toolbar" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div class="pill-bar" role="group" aria-label="Filter experiments by status">
            ${pillsHtml}
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="exp-add-btn">+ Log Experiment</button>
        </div>

        ${
          filtered.length
            ? `<div class="exp-grid" style="display:flex;flex-direction:column;gap:0.75rem;">${cardsHtml}</div>`
            : `<div class="empty-state muted">
                ${items.length ? 'No experiments in this status.' : 'No experiments logged yet. Click <strong>+ Log Experiment</strong> to record your first run.'}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll('.pill[data-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStatus = btn.dataset.status || 'all';
        draw();
      });
    });

    container.querySelector('#exp-add-btn')?.addEventListener('click', () => {
      openExperimentModal(null, { project, api, store, onSaved: load });
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.exp-status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = itemById.get(sel.dataset.id);
        if (!item) return;
        const prev = item.status;
        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'experiments',
            item_type: item.item_type,
            title: item.title,
            status: sel.value,
            data: item.data || {},
            position: item.position,
          });
          item.status = updated?.status || sel.value;
          notify(store, `Experiment marked ${STATUS_LABELS[item.status] || item.status}`, 'success');
          draw();
        } catch (err) {
          sel.value = prev;
          notify(store, `Update failed: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.exp-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openExperimentModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.exp-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete experiment "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Experiment deleted', 'success');
          await load();
        } catch (err) {
          notify(store, `Delete failed: ${err.message}`, 'error');
        }
      });
    });
  };

  try {
    await load();
  } catch (err) {
    container.innerHTML = `<div class="card empty-state">Failed to load experiments: ${escapeHtml(err.message)}</div>`;
  }
}
