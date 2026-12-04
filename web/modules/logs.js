import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const LOG_KINDS = [
  'decision',
  'handoff',
  'progress',
  'blocker',
  'advisor_note',
  'git_event',
];

function formatLabel(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isSafeHttpUrl(raw) {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim());
}

function kindBadgeStyle(kind) {
  switch (kind) {
    case 'blocker':
      return 'border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);';
    case 'decision':
      return 'border-color:var(--accent, #6366f1);color:var(--accent, #6366f1);';
    case 'handoff':
      return 'border-color:var(--warning, #f59e0b);color:var(--warning, #f59e0b);';
    case 'advisor_note':
      return 'border-color:#a855f7;color:#a855f7;';
    case 'git_event':
      return 'border-color:var(--success, #22c55e);color:var(--success, #22c55e);';
    default:
      return '';
  }
}

export async function render(container, ctx) {
  const { project, api } = ctx;

  let logs = [];
  let activeKind = 'all';
  let formOpen = false;

  container.innerHTML = `
    <div class="module-logs">
      <div class="card" style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <div class="pill-bar" data-role="log-pills">
          <button type="button" class="pill active" data-kind="all">All</button>
          ${LOG_KINDS.map((k) => `<button type="button" class="pill" data-kind="${k}">${formatLabel(k)}</button>`).join('')}
        </div>
        <button type="button" class="btn btn-primary" data-action="toggle-log-form">+ Add Log Entry</button>
      </div>

      <div data-role="log-form-wrap" style="display:none;margin-bottom:1rem;">
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.75rem;">
            <h3 style="margin:0;">New Log Entry</h3>
            <button type="button" class="btn btn-sm btn-ghost" data-action="close-log-form">&times;</button>
          </div>
          <form data-role="log-form">
            <div class="form-grid">
              <div class="field">
                <label class="field-label">Kind</label>
                <select class="select" name="kind">
                  ${LOG_KINDS.map(
                    (k) => `<option value="${k}" ${k === 'progress' ? 'selected' : ''}>${formatLabel(k)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">Author</label>
                <input class="input" name="author" value="human" placeholder="human" />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Title *</label>
                <input class="input" name="title" required placeholder="Short summary of decision, handoff, or progress..." />
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Body</label>
                <textarea class="textarea" name="body" rows="4" placeholder="Detailed context, next steps, or blocker details..."></textarea>
              </div>
              <div class="field" style="grid-column:1 / -1;">
                <label class="field-label">Links (comma-separated URLs, files, or refs)</label>
                <input class="input" name="links" placeholder="https://github.com/..., src/server/api.rs" />
              </div>
            </div>
            <div data-role="form-error" style="margin-top:0.75rem;"></div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:1rem;">
              <button type="button" class="btn btn-ghost" data-action="close-log-form">Cancel</button>
              <button type="submit" class="btn btn-primary">Post Log Entry</button>
            </div>
          </form>
        </div>
      </div>

      <div data-role="logs-error"></div>
      <div data-role="logs-list" style="display:flex;flex-direction:column;gap:0.75rem;"></div>
    </div>
  `;

  const pillsEl = container.querySelector('[data-role="log-pills"]');
  const formWrap = container.querySelector('[data-role="log-form-wrap"]');
  const logForm = container.querySelector('[data-role="log-form"]');
  const formError = container.querySelector('[data-role="form-error"]');
  const errorEl = container.querySelector('[data-role="logs-error"]');
  const listEl = container.querySelector('[data-role="logs-list"]');

  function showError(err) {
    const msg = err?.message || String(err || 'Request failed');
    errorEl.innerHTML = `<div class="card" style="border-color:var(--danger, #ef4444);color:var(--danger, #ef4444);margin-bottom:1rem;">${escapeHtml(msg)}</div>`;
  }

  function clearError() {
    errorEl.innerHTML = '';
  }

  function setFormOpen(open) {
    formOpen = open;
    formWrap.style.display = open ? 'block' : 'none';
    if (open) {
      logForm.querySelector('input[name="title"]')?.focus();
    }
  }

  async function loadLogs() {
    clearError();
    logs = (await api.listLogs({ project_id: project.id, limit: 100 })) || [];
    renderList();
  }

  function renderLink(link) {
    const trimmed = String(link || '').trim();
    if (!trimmed) return '';
    if (isSafeHttpUrl(trimmed)) {
      return `<a class="pill" href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">${escapeHtml(trimmed)}</a>`;
    }
    return `<code class="pill" style="font-size:0.8rem;">${escapeHtml(trimmed)}</code>`;
  }

  function renderList() {
    pillsEl.querySelectorAll('.pill').forEach((btn) => {
      const k = btn.getAttribute('data-kind');
      btn.classList.toggle('active', k === activeKind);
    });

    const filtered =
      activeKind === 'all' ? logs : logs.filter((entry) => entry.kind === activeKind);

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 0.75rem 0;">No log entries${activeKind !== 'all' ? ` for "${escapeHtml(formatLabel(activeKind))}"` : ''} yet.</p>
          <button type="button" class="btn btn-primary" data-action="open-log-form">+ Add Log Entry</button>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((entry) => {
        const links = Array.isArray(entry.links) ? entry.links.filter(Boolean) : [];
        const cardBorder =
          entry.kind === 'blocker' ? 'border-left:4px solid var(--danger, #ef4444);' : '';

        return `
          <article class="card" data-log-id="${escapeHtml(entry.id)}" style="${cardBorder}">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.45rem;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                <span class="badge" style="${kindBadgeStyle(entry.kind)}">${escapeHtml(formatLabel(entry.kind))}</span>
                <span style="font-size:0.85rem;font-weight:500;">${escapeHtml(entry.author || 'unknown')}</span>
              </div>
              <time
                datetime="${escapeHtml(entry.created_at || '')}"
                title="${escapeHtml(formatDate(entry.created_at))}"
                style="font-size:0.8rem;opacity:0.75;"
              >${escapeHtml(formatRelative(entry.created_at))}</time>
            </div>

            <h4 style="margin:0 0 0.4rem 0;font-size:1rem;">${escapeHtml(entry.title)}</h4>

            ${
              entry.body
                ? `<div style="font-size:0.9rem;line-height:1.5;white-space:pre-wrap;opacity:0.9;">${escapeHtml(entry.body)}</div>`
                : ''
            }

            ${
              links.length > 0
                ? `<div style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-top:0.65rem;">
                    ${links.map(renderLink).join('')}
                  </div>`
                : ''
            }
          </article>
        `;
      })
      .join('');
  }

  container.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-kind]');
    if (pill) {
      activeKind = pill.getAttribute('data-kind') || 'all';
      renderList();
      return;
    }

    if (e.target.closest('[data-action="toggle-log-form"]')) {
      setFormOpen(!formOpen);
      return;
    }

    if (e.target.closest('[data-action="open-log-form"]')) {
      setFormOpen(true);
      return;
    }

    if (e.target.closest('[data-action="close-log-form"]')) {
      setFormOpen(false);
    }
  });

  logForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.innerHTML = '';

    const fd = new FormData(logForm);
    const kind = String(fd.get('kind') || 'progress');
    const author = String(fd.get('author') || '').trim() || 'human';
    const title = String(fd.get('title') || '').trim();
    if (!title) return;

    const body = String(fd.get('body') || '').trim();
    const links = String(fd.get('links') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const submitBtn = logForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;

    try {
      await api.addLog({
        project_id: project.id,
        kind,
        author,
        title,
        body,
        links,
      });
      logForm.reset();
      const authorInput = logForm.querySelector('input[name="author"]');
      if (authorInput) authorInput.value = 'human';
      setFormOpen(false);
      await loadLogs();
    } catch (err) {
      formError.innerHTML = `<div style="color:var(--danger, #ef4444);font-size:0.85rem;">${escapeHtml(err?.message || String(err))}</div>`;
    } finally {
      submitBtn.disabled = false;
    }
  });

  try {
    await loadLogs();
  } catch (err) {
    showError(err);
  }
}
