import { escapeHtml, formatDate } from '../core/store.js';

const MILESTONE_KINDS = ['release', 'academic', 'defense', 'submission', 'custom'];
const MILESTONE_STATUSES = ['upcoming', 'in_progress', 'completed', 'missed'];

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseDateLocal(dateStr) {
  if (!dateStr) return null;
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function getCountdownInfo(milestone) {
  const due = parseDateLocal(milestone.due_date);
  if (!due) {
    return { text: 'No due date', overdue: false, days: null };
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86400000);

  if (milestone.status === 'completed') {
    return { text: 'Completed', overdue: false, days: diffDays };
  }
  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      text: `Overdue by ${overdueDays}d`,
      overdue: true,
      days: diffDays,
    };
  }
  if (diffDays === 0) {
    return { text: 'Due today', overdue: false, days: 0 };
  }
  if (diffDays === 1) {
    return { text: '1d left', overdue: false, days: 1 };
  }
  return { text: `${diffDays}d left`, overdue: false, days: diffDays };
}

function sortMilestones(list) {
  return [...list].sort((a, b) => {
    const aDue = a.due_date || '';
    const bDue = b.due_date || '';
    if (!aDue && !bDue) {
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    }
    if (!aDue) return 1;
    if (!bDue) return -1;
    const cmp = aDue.localeCompare(bDue);
    if (cmp !== 0) return cmp;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
}

function closeActiveModal() {
  const existing = document.querySelector('[data-pms-modal="timeline"]');
  if (existing) existing.remove();
}

export async function render(container, ctx) {
  const { project, api } = ctx;
  closeActiveModal();

  let milestones = [];

  container.innerHTML = `
    <div class="module-timeline">
      <div class="card" style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;">
          <h3 style="margin:0;">Milestones &amp; Deadlines</h3>
          <span class="badge" data-role="timeline-summary">0 milestones</span>
        </div>
        <button type="button" class="btn btn-primary" data-action="add-milestone">+ Add Milestone</button>
      </div>
      <div data-role="timeline-error"></div>
      <div data-role="timeline-list" style="display:flex;flex-direction:column;gap:0.75rem;"></div>
    </div>
  `;

  const summaryEl = container.querySelector('[data-role="timeline-summary"]');
  const errorEl = container.querySelector('[data-role="timeline-error"]');
  const listEl = container.querySelector('[data-role="timeline-list"]');

  function showError(err) {
    const msg = err?.message || String(err || 'Request failed');
    errorEl.innerHTML = `<div class="card" style="border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);margin-bottom:1rem;">${escapeHtml(msg)}</div>`;
  }

  function clearError() {
    errorEl.innerHTML = '';
  }

  async function loadMilestones() {
    clearError();
    const raw = await api.listMilestones(project.id);
    milestones = sortMilestones(raw || []);
    renderList();
  }

  function renderList() {
    const overdueCount = milestones.filter((m) => getCountdownInfo(m).overdue).length;
    const completedCount = milestones.filter((m) => m.status === 'completed').length;
    summaryEl.textContent = `${milestones.length} total • ${completedCount} completed${overdueCount > 0 ? ` • ${overdueCount} overdue` : ''}`;

    if (milestones.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 0.75rem 0;">No milestones yet. Add releases, defense dates, or submission deadlines.</p>
          <button type="button" class="btn btn-primary" data-action="add-milestone">+ Add Milestone</button>
        </div>
      `;
      return;
    }

    listEl.innerHTML = milestones
      .map((m) => {
        const countdown = getCountdownInfo(m);
        const cardStyle = countdown.overdue
          ? 'border-left:4px solid var(--danger, #ef4444);background:rgba(239,68,68,0.06);'
          : m.status === 'completed'
            ? 'border-left:4px solid var(--success, #22c55e);opacity:0.85;'
            : 'border-left:4px solid var(--accent, #6366f1);';

        return `
          <article class="card" data-milestone-id="${escapeHtml(m.id)}" style="${cardStyle}">
            <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:0.75rem;">
              <div style="flex:1;min-width:220px;">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;margin-bottom:0.4rem;">
                  <span class="badge">${escapeHtml(formatLabel(m.kind || 'custom'))}</span>
                  <span
                    class="badge"
                    style="${countdown.overdue ? 'border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);font-weight:600;' : ''}"
                  >${escapeHtml(countdown.text)}</span>
                  ${
                    m.due_date
                      ? `<span style="font-size:0.85rem;opacity:0.8;">Due: ${escapeHtml(formatDate(m.due_date))}</span>`
                      : ''
                  }
                </div>
                <h4 style="margin:0 0 0.35rem 0;font-size:1.05rem;">${escapeHtml(m.title)}</h4>
                ${
                  m.description
                    ? `<p style="margin:0;font-size:0.9rem;opacity:0.85;white-space:pre-wrap;">${escapeHtml(m.description)}</p>`
                    : ''
                }
              </div>

              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                <select
                  class="select"
                  data-action="milestone-status"
                  data-id="${escapeHtml(m.id)}"
                  aria-label="Milestone status"
                  style="width:auto;min-width:135px;"
                >
                  ${MILESTONE_STATUSES.map(
                    (st) =>
                      `<option value="${st}" ${m.status === st ? 'selected' : ''}>${formatLabel(st)}</option>`
                  ).join('')}
                </select>
                <button type="button" class="btn btn-sm btn-ghost" data-action="edit-milestone" data-id="${escapeHtml(m.id)}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-action="delete-milestone" data-id="${escapeHtml(m.id)}">Delete</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function openMilestoneModal(existing = null) {
    closeActiveModal();
    const isEdit = Boolean(existing);
    const dueValue = existing?.due_date ? String(existing.due_date).slice(0, 10) : '';

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-pms-modal', 'timeline');
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="milestone-modal-title">
        <div class="modal-header">
          <h3 id="milestone-modal-title">${isEdit ? 'Edit Milestone' : 'Add Milestone'}</h3>
          <button type="button" class="btn btn-sm btn-ghost" data-modal-close>&times;</button>
        </div>
        <form data-role="milestone-form" style="display:flex;flex-direction:column;min-height:0;flex:1;">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Title *</label>
                <input class="input" name="title" required value="${escapeHtml(existing?.title || '')}" placeholder="Thesis proposal defense / v1.0 Release" />
              </div>
              <div class="field">
                <label class="field-label">Kind</label>
                <select class="select" name="kind">
                  ${MILESTONE_KINDS.map(
                    (k) =>
                      `<option value="${k}" ${(existing?.kind || 'custom') === k ? 'selected' : ''}>${formatLabel(k)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Status</label>
                <select class="select" name="status">
                  ${MILESTONE_STATUSES.map(
                    (st) =>
                      `<option value="${st}" ${(existing?.status || 'upcoming') === st ? 'selected' : ''}>${formatLabel(st)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Due Date</label>
                <input class="input" type="date" name="due_date" value="${escapeHtml(dueValue)}" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Description</label>
                <textarea class="textarea" name="description" rows="3" placeholder="Deliverables, committee members, or release checklist...">${escapeHtml(existing?.description || '')}</textarea>
              </div>
            </div>
            <div data-role="modal-error"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Milestone'}</button>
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

    const form = backdrop.querySelector('[data-role="milestone-form"]');
    const modalError = backdrop.querySelector('[data-role="modal-error"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      modalError.innerHTML = '';
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;

      const kind = String(fd.get('kind') || 'custom');
      const status = String(fd.get('status') || 'upcoming');
      const dueRaw = String(fd.get('due_date') || '').trim();
      const description = String(fd.get('description') || '').trim();

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        if (isEdit) {
          await api.updateMilestone(existing.id, {
            title,
            kind,
            status,
            due_date: dueRaw || null,
            description,
          });
        } else {
          await api.createMilestone({
            project_id: project.id,
            title,
            kind,
            status,
            due_date: dueRaw || null,
            description,
          });
        }
        cleanup();
        await loadMilestones();
      } catch (err) {
        submitBtn.disabled = false;
        modalError.innerHTML = `<div style="color:var(--danger, #ef4444);font-size:0.85rem;">${escapeHtml(err?.message || String(err))}</div>`;
      }
    });

    document.body.appendChild(backdrop);
    form.querySelector('input[name="title"]')?.focus();
  }

  container.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="add-milestone"]')) {
      openMilestoneModal(null);
      return;
    }

    const editBtn = e.target.closest('[data-action="edit-milestone"]');
    if (editBtn) {
      const id = editBtn.getAttribute('data-id');
      const item = milestones.find((m) => m.id === id);
      if (item) openMilestoneModal(item);
      return;
    }

    const delBtn = e.target.closest('[data-action="delete-milestone"]');
    if (delBtn) {
      const id = delBtn.getAttribute('data-id');
      const item = milestones.find((m) => m.id === id);
      if (!confirm(`Delete milestone "${item?.title || id}"?`)) return;
      try {
        await api.deleteMilestone(id);
        await loadMilestones();
      } catch (err) {
        showError(err);
      }
    }
  });

  listEl.addEventListener('change', async (e) => {
    const select = e.target.closest('[data-action="milestone-status"]');
    if (!select) return;
    const id = select.getAttribute('data-id');
    const status = select.value;
    try {
      await api.updateMilestone(id, { status });
      await loadMilestones();
    } catch (err) {
      showError(err);
      renderList();
    }
  });

  try {
    await loadMilestones();
  } catch (err) {
    showError(err);
  }
}
