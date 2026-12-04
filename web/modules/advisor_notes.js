import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STATUSES = ['open', 'addressed', 'signed_off'];
const STATUS_LABELS = {
  all: 'All',
  open: 'Open',
  addressed: 'Addressed',
  signed_off: 'Signed Off',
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

function sortChronological(items) {
  return [...items].sort((a, b) => {
    const da = String(a.data?.meeting_date || a.created_at || '');
    const db = String(b.data?.meeting_date || b.created_at || '');
    return db.localeCompare(da);
  });
}

function openMeetingModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const currentStatus = existing?.status || STATUSES[0];
  const statusOptions = STATUSES.includes(currentStatus) ? STATUSES : [currentStatus, ...STATUSES];
  const today = new Date().toISOString().slice(0, 10);

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Meeting Note' : 'Add Meeting Note'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Meeting Note' : 'Add Meeting Note'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="adv-form">
        <div class="pms-form-grid">
          <div class="form-group pms-form-group" style="grid-column: 1 / -1;">
            <label class="label" for="adv-title">Meeting Title / Topic</label>
            <input id="adv-title" class="input" name="title" type="text" required placeholder="Biweekly Thesis Sync — Chapter 3 Review" value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="adv-date">Meeting Date</label>
            <input id="adv-date" class="input" name="meeting_date" type="date" value="${escapeHtml(data.meeting_date || today)}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="adv-advisor">Advisor / Reviewer</label>
            <input id="adv-advisor" class="input" name="advisor" type="text" placeholder="Prof. Smith" value="${escapeHtml(data.advisor || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="adv-status">Status</label>
            <select id="adv-status" class="select" name="status">
              ${statusOptions.map((s) => `<option value="${escapeHtml(s)}" ${s === currentStatus ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s] || s)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="adv-agenda">Agenda</label>
          <textarea id="adv-agenda" class="textarea" name="agenda" rows="2">${escapeHtml(data.agenda || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="adv-feedback">Feedback / Critique</label>
          <textarea id="adv-feedback" class="textarea" name="feedback" rows="3">${escapeHtml(data.feedback || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="adv-actions">Action Items</label>
          <textarea id="adv-actions" class="textarea" name="action_items" rows="3">${escapeHtml(data.action_items || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="adv-save-btn">${existing ? 'Save Note' : 'Add Note'}</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const close = () => root.remove();
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) close();
  });

  const form = root.querySelector('#adv-form');
  const saveBtn = root.querySelector('#adv-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const nextData = {
      ...(existing?.data || {}),
      meeting_date: form.elements.meeting_date.value.trim(),
      advisor: form.elements.advisor.value.trim(),
      agenda: form.elements.agenda.value.trim(),
      feedback: form.elements.feedback.value.trim(),
      action_items: form.elements.action_items.value.trim(),
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'advisor_notes',
        item_type: existing?.item_type || 'advisor_note',
        title,
        status: form.elements.status.value,
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Meeting note updated' : 'Meeting note added', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save meeting note: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });
}

export async function render(container, ctx) {
  const { project, api, store } = ctx;
  let items = [];
  let activeStatus = 'all';

  const load = async () => {
    items = await api.listModuleItems(project.id, 'advisor_notes');
    draw();
  };

  const draw = () => {
    const counts = { all: items.length };
    for (const st of STATUSES) counts[st] = 0;
    for (const item of items) {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }

    const filtered = sortChronological(
      items.filter((item) => activeStatus === 'all' || item.status === activeStatus)
    );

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
        const dateLabel = d.meeting_date ? formatDate(d.meeting_date) || d.meeting_date : formatDate(item.created_at) || '';

        return `
          <article class="card meeting-card" data-id="${escapeHtml(item.id)}" style="display:flex;flex-direction:column;gap:0.65rem;padding:1rem;border:1px solid var(--border, #2d333b);border-radius:8px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
              <div>
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                  <span class="badge mono">${escapeHtml(dateLabel || 'No date')}</span>
                  <h4 style="margin:0;">${escapeHtml(item.title)}</h4>
                  ${d.advisor ? `<span class="badge">${escapeHtml(d.advisor)}</span>` : ''}
                </div>
                <small class="muted">Updated ${escapeHtml(formatRelative(item.updated_at) || '')}</small>
              </div>
              <div class="pms-inline-row">
                <select class="select select-sm adv-status-select" data-id="${escapeHtml(item.id)}" aria-label="Meeting note status">
                  ${statusList.map((s) => `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(STATUS_LABELS[s] || s)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm adv-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm adv-del-btn" data-id="${escapeHtml(item.id)}">Delete</button>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0.75rem;">
              <div>
                <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Agenda</div>
                <div style="white-space:pre-wrap;">${escapeHtml(d.agenda || '-')}</div>
              </div>
              <div>
                <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Feedback / Critique</div>
                <div style="white-space:pre-wrap;">${escapeHtml(d.feedback || '-')}</div>
              </div>
              <div>
                <div class="muted" style="font-size:0.78rem;text-transform:uppercase;">Action Items</div>
                <div style="white-space:pre-wrap;">${escapeHtml(d.action_items || '-')}</div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card" style="display:flex;flex-direction:column;gap:0.85rem;">
        <div class="toolbar" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div class="pill-bar" role="group" aria-label="Filter advisor notes by status">
            ${pillsHtml}
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="adv-add-btn">+ Add Meeting Note</button>
        </div>

        ${
          filtered.length
            ? `<div style="display:flex;flex-direction:column;gap:0.75rem;">${cardsHtml}</div>`
            : `<div class="empty-state muted">
                ${items.length ? 'No meeting notes match this status.' : 'No advisor meeting notes yet. Click <strong>+ Add Meeting Note</strong> to record feedback and action items.'}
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

    container.querySelector('#adv-add-btn')?.addEventListener('click', () => {
      openMeetingModal(null, { project, api, store, onSaved: load });
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.adv-status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = itemById.get(sel.dataset.id);
        if (!item) return;
        const prev = item.status;
        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'advisor_notes',
            item_type: item.item_type,
            title: item.title,
            status: sel.value,
            data: item.data || {},
            position: item.position,
          });
          item.status = updated?.status || sel.value;
          notify(store, `Marked ${STATUS_LABELS[item.status] || item.status}`, 'success');
          draw();
        } catch (err) {
          sel.value = prev;
          notify(store, `Update failed: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.adv-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openMeetingModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.adv-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete meeting note "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Meeting note deleted', 'success');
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
    container.innerHTML = `<div class="card empty-state">Failed to load advisor notes: ${escapeHtml(err.message)}</div>`;
  }
}
