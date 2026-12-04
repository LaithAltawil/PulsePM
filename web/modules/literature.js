import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STAGES = ['to_read', 'skimmed', 'deep_read', 'synthesized', 'cited'];
const STAGE_LABELS = {
  all: 'All',
  to_read: 'To Read',
  skimmed: 'Skimmed',
  deep_read: 'Deep Read',
  synthesized: 'Synthesized',
  cited: 'Cited',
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

function safeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^10\.\d{4,9}\/\S+$/i.test(s)) return `https://doi.org/${s}`;
  return null;
}

function buildBibtex(item) {
  const data = item.data || {};
  const raw = String(data.bibtex || '').trim();
  if (raw) return raw;

  const keyRaw = String(data.cite_key || '').trim();
  const citeKey = keyRaw
    ? keyRaw.replace(/\s+/g, '_')
    : String(item.title || 'paper')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'ref';

  const authors = String(data.authors || '').trim();
  const year = String(data.year || '').trim();
  const venue = String(data.venue || '').trim();
  const doiUrl = String(data.doi_url || '').trim();
  const howpublished = [venue, doiUrl].filter(Boolean).join(' — ');

  return [
    `@misc{${citeKey},`,
    `  title = {${String(item.title || '').replace(/[{}]/g, '')}},`,
    authors ? `  author = {${authors.replace(/[{}]/g, '')}},` : null,
    year ? `  year = {${year.replace(/[{}]/g, '')}},` : null,
    howpublished ? `  howpublished = {${howpublished.replace(/[{}]/g, '')}},` : null,
    `  note = {Stage: ${item.status || 'to_read'}}`,
    `}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function openPaperModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const currentStage = existing?.status || STAGES[0];
  const stageOptions = STAGES.includes(currentStage) ? STAGES : [currentStage, ...STAGES];

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Paper' : 'Add Paper'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Paper' : 'Add Paper'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="lit-paper-form">
        <div class="pms-form-grid">
          <div class="form-group pms-form-group" style="grid-column: 1 / -1;">
            <label class="label" for="lit-title">Paper Title</label>
            <input id="lit-title" class="input" name="title" type="text" required value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-authors">Authors</label>
            <input id="lit-authors" class="input" name="authors" type="text" placeholder="Vaswani et al." value="${escapeHtml(data.authors || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-year">Year</label>
            <input id="lit-year" class="input" name="year" type="number" min="1900" max="2100" value="${escapeHtml(data.year ?? '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-venue">Venue / Journal</label>
            <input id="lit-venue" class="input" name="venue" type="text" placeholder="NeurIPS, ICML, IEEE..." value="${escapeHtml(data.venue || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-status">Reading Stage</label>
            <select id="lit-status" class="select" name="status">
              ${stageOptions.map((s) => `<option value="${escapeHtml(s)}" ${s === currentStage ? 'selected' : ''}>${escapeHtml(STAGE_LABELS[s] || s)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-doi">DOI / URL</label>
            <input id="lit-doi" class="input" name="doi_url" type="text" placeholder="https://doi.org/..." value="${escapeHtml(data.doi_url || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-citekey">BibTeX Key</label>
            <input id="lit-citekey" class="input mono" name="cite_key" type="text" placeholder="vaswani2017attention" value="${escapeHtml(data.cite_key || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-theme">Theme / Tag</label>
            <input id="lit-theme" class="input" name="theme" type="text" placeholder="Attention, Retrieval..." value="${escapeHtml(data.theme || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="lit-chapter">Target Chapter</label>
            <input id="lit-chapter" class="input" name="chapter" type="text" placeholder="Ch. 2 Related Work" value="${escapeHtml(data.chapter || '')}" />
          </div>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="lit-findings">Key Findings</label>
          <textarea id="lit-findings" class="textarea" name="key_findings" rows="3">${escapeHtml(data.key_findings || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="lit-gap">Research Gap / Critique</label>
          <textarea id="lit-gap" class="textarea" name="research_gap" rows="2">${escapeHtml(data.research_gap || '')}</textarea>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="lit-bibtex">BibTeX</label>
          <textarea id="lit-bibtex" class="textarea mono" name="bibtex" rows="4" placeholder="@inproceedings{...}">${escapeHtml(data.bibtex || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="lit-save-btn">${existing ? 'Save Paper' : 'Add Paper'}</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const close = () => root.remove();
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) close();
  });

  const form = root.querySelector('#lit-paper-form');
  const saveBtn = root.querySelector('#lit-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const yearRaw = form.elements.year.value.trim();
    const yearVal = yearRaw ? Number(yearRaw) : '';
    const nextData = {
      ...(existing?.data || {}),
      authors: form.elements.authors.value.trim(),
      year: yearRaw && !Number.isNaN(yearVal) ? yearVal : '',
      venue: form.elements.venue.value.trim(),
      doi_url: form.elements.doi_url.value.trim(),
      cite_key: form.elements.cite_key.value.trim(),
      bibtex: form.elements.bibtex.value.trim(),
      theme: form.elements.theme.value.trim(),
      chapter: form.elements.chapter.value.trim(),
      key_findings: form.elements.key_findings.value.trim(),
      research_gap: form.elements.research_gap.value.trim(),
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'literature',
        item_type: existing?.item_type || 'paper',
        title,
        status: form.elements.status.value,
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Paper updated' : 'Paper added', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save paper: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });
}

export async function render(container, ctx) {
  const { project, api, store } = ctx;
  let items = [];
  let activeStage = 'all';
  let searchTerm = '';

  const load = async () => {
    items = await api.listModuleItems(project.id, 'literature');
    draw();
  };

  const draw = () => {
    const counts = { all: items.length };
    for (const st of STAGES) counts[st] = 0;
    for (const item of items) {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }

    const q = searchTerm.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (activeStage !== 'all' && item.status !== activeStage) return false;
      if (!q) return true;
      const d = item.data || {};
      const hay = [
        item.title,
        d.authors,
        d.year,
        d.venue,
        d.theme,
        d.chapter,
        d.cite_key,
        d.key_findings,
        d.research_gap,
      ]
        .filter((v) => v !== null && v !== undefined)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    const filterPills = ['all', ...STAGES]
      .map(
        (stage) => `
        <button type="button" class="pill ${activeStage === stage ? 'active' : ''}" data-stage="${escapeHtml(stage)}">
          ${escapeHtml(STAGE_LABELS[stage] || stage)} (${counts[stage] || 0})
        </button>
      `
      )
      .join('');

    const rowsHtml = filtered
      .map((item) => {
        const d = item.data || {};
        const href = safeHttpUrl(d.doi_url);
        const stageList = STAGES.includes(item.status) ? STAGES : [item.status, ...STAGES];
        const titleCell = href
          ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(item.title)}</strong></a>`
          : `<strong>${escapeHtml(item.title)}</strong>`;
        const metaSub = [d.cite_key ? `@${d.cite_key}` : '', d.venue || ''].filter(Boolean).join(' • ');

        return `
          <tr data-id="${escapeHtml(item.id)}">
            <td>
              <div>${titleCell}</div>
              ${metaSub ? `<small class="muted mono">${escapeHtml(metaSub)}</small>` : ''}
              ${!href && d.doi_url ? `<div><small class="muted">${escapeHtml(d.doi_url)}</small></div>` : ''}
            </td>
            <td>
              <div>${escapeHtml(d.authors || '-')}</div>
              <small class="muted">${escapeHtml(d.year ? String(d.year) : '-')}</small>
            </td>
            <td>
              <select class="select select-sm lit-stage-select" data-id="${escapeHtml(item.id)}" aria-label="Reading stage">
                ${stageList.map((s) => `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(STAGE_LABELS[s] || s)}</option>`).join('')}
              </select>
            </td>
            <td>
              ${d.theme ? `<span class="badge">${escapeHtml(d.theme)}</span>` : ''}
              ${d.chapter ? `<div><small class="muted">${escapeHtml(d.chapter)}</small></div>` : ''}
              ${!d.theme && !d.chapter ? '<span class="muted">-</span>' : ''}
            </td>
            <td style="max-width:260px;white-space:pre-wrap;">${escapeHtml(d.key_findings || '-')}</td>
            <td style="max-width:220px;white-space:pre-wrap;">${escapeHtml(d.research_gap || '-')}</td>
            <td>
              <div class="pms-inline-row">
                <button type="button" class="btn btn-secondary btn-sm lit-copy-bib" data-id="${escapeHtml(item.id)}" title="Copy BibTeX">Copy BibTeX</button>
                <button type="button" class="btn btn-secondary btn-sm lit-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm lit-del-btn" data-id="${escapeHtml(item.id)}">Delete</button>
              </div>
              <small class="muted" title="${escapeHtml(formatDate(item.updated_at) || '')}">${escapeHtml(formatRelative(item.updated_at) || '')}</small>
            </td>
          </tr>
        `;
      })
      .join('');

    const bibExportUrl = api.exportUrl(project.id, 'bibtex');

    container.innerHTML = `
      <div class="card" style="display:flex;flex-direction:column;gap:0.85rem;">
        <div class="toolbar" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div class="pill-bar" role="group" aria-label="Filter by reading stage">
            ${filterPills}
          </div>
          <div class="pms-inline-row">
            <input id="lit-search" class="input" type="search" placeholder="Search title, author, theme, findings..." value="${escapeHtml(searchTerm)}" style="min-width:220px;" />
            <a class="btn btn-secondary btn-sm" href="${escapeHtml(bibExportUrl)}" download="${escapeHtml(project.slug)}.bib">Export BibTeX</a>
            <button type="button" class="btn btn-primary btn-sm" id="lit-add-btn">+ Add Paper</button>
          </div>
        </div>

        ${
          filtered.length
            ? `<div class="table-wrap">
                <table class="data-table lit-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Authors &amp; Year</th>
                      <th>Stage</th>
                      <th>Theme &amp; Chapter</th>
                      <th>Key Findings</th>
                      <th>Research Gap</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>`
            : `<div class="empty-state muted">
                ${items.length ? 'No papers match the current filter.' : 'No papers logged yet. Click <strong>+ Add Paper</strong> to start your literature synthesis matrix.'}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll('.pill[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStage = btn.dataset.stage || 'all';
        draw();
      });
    });

    const searchInput = container.querySelector('#lit-search');
    searchInput?.addEventListener('input', (e) => {
      searchTerm = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const nextInput = container.querySelector('#lit-search');
      if (nextInput) {
        nextInput.focus();
        if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
      }
    });

    container.querySelector('#lit-add-btn')?.addEventListener('click', () => {
      openPaperModal(null, { project, api, store, onSaved: load });
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.lit-stage-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = itemById.get(sel.dataset.id);
        if (!item) return;
        const prev = item.status;
        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'literature',
            item_type: item.item_type,
            title: item.title,
            status: sel.value,
            data: item.data || {},
            position: item.position,
          });
          item.status = updated?.status || sel.value;
          notify(store, `Stage updated to ${STAGE_LABELS[item.status] || item.status}`, 'success');
          draw();
        } catch (err) {
          sel.value = prev;
          notify(store, `Update failed: ${err.message}`, 'error');
        }
      });
    });

    container.querySelectorAll('.lit-copy-bib').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item) return;
        const bib = buildBibtex(item);
        try {
          await navigator.clipboard.writeText(bib);
          notify(store, 'BibTeX copied to clipboard', 'success');
        } catch {
          notify(store, 'Clipboard access denied', 'error');
        }
      });
    });

    container.querySelectorAll('.lit-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openPaperModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.lit-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete paper "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Paper deleted', 'success');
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
    container.innerHTML = `<div class="card empty-state">Failed to load literature items: ${escapeHtml(err.message)}</div>`;
  }
}
