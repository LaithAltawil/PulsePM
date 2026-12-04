import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STAGES = ['outline', 'draft', 'advisor_review', 'revised', 'final'];
const STAGE_LABELS = {
  outline: 'Outline',
  draft: 'Draft',
  advisor_review: 'Advisor Review',
  revised: 'Revised',
  final: 'Final',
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
  return /^https?:\/\//i.test(s) ? s : null;
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function openChapterModal(existing, { project, api, store, onSaved }) {
  const data = existing?.data || {};
  const currentStage = existing?.status || STAGES[0];
  const stageOptions = STAGES.includes(currentStage) ? STAGES : [currentStage, ...STAGES];

  const root = document.createElement('div');
  root.className = 'modal-backdrop pms-modal-backdrop';
  root.innerHTML = `
    <div class="modal pms-modal" role="dialog" aria-modal="true" aria-label="${existing ? 'Edit Chapter / Section' : 'Add Chapter / Section'}">
      <div class="modal-header pms-modal-header">
        <h3>${existing ? 'Edit Chapter / Section' : 'Add Chapter / Section'}</h3>
        <button type="button" class="btn btn-ghost btn-sm modal-close" data-action="close">&times;</button>
      </div>
      <form class="modal-body pms-project-shell" id="chap-form">
        <div class="pms-form-grid">
          <div class="form-group pms-form-group">
            <label class="label" for="chap-code">Chapter / Section Code</label>
            <input id="chap-code" class="input mono" name="section_code" type="text" placeholder="Ch. 3 / 3.1" value="${escapeHtml(data.section_code || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="chap-status">Stage</label>
            <select id="chap-status" class="select" name="status">
              ${stageOptions.map((s) => `<option value="${escapeHtml(s)}" ${s === currentStage ? 'selected' : ''}>${escapeHtml(STAGE_LABELS[s] || s)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group pms-form-group" style="grid-column: 1 / -1;">
            <label class="label" for="chap-title">Section Title</label>
            <input id="chap-title" class="input" name="title" type="text" required placeholder="Methodology & Experimental Setup" value="${escapeHtml(existing?.title || '')}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="chap-words">Current Words</label>
            <input id="chap-words" class="input" name="word_count" type="number" min="0" value="${escapeHtml(String(data.word_count ?? 0))}" />
          </div>
          <div class="form-group pms-form-group">
            <label class="label" for="chap-target">Target Words</label>
            <input id="chap-target" class="input" name="word_target" type="number" min="0" value="${escapeHtml(String(data.word_target ?? 2500))}" />
          </div>
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="chap-file">Draft File / Overleaf URL</label>
          <input id="chap-file" class="input mono" name="file_path" type="text" placeholder="chapters/03_methodology.tex or https://overleaf.com/..." value="${escapeHtml(data.file_path || '')}" />
        </div>

        <div class="form-group pms-form-group">
          <label class="label" for="chap-summary">Scope / Outline Notes</label>
          <textarea id="chap-summary" class="textarea" name="summary" rows="3">${escapeHtml(data.summary || '')}</textarea>
        </div>

        <div class="modal-footer pms-modal-footer">
          <button type="button" class="btn btn-ghost" data-action="close">Cancel</button>
          <button type="submit" class="btn btn-primary" id="chap-save-btn">${existing ? 'Save Section' : 'Add Section'}</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const close = () => root.remove();
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-action="close"]')) close();
  });

  const form = root.querySelector('#chap-form');
  const saveBtn = root.querySelector('#chap-save-btn');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;

    const nextData = {
      ...(existing?.data || {}),
      section_code: form.elements.section_code.value.trim(),
      word_count: toNum(form.elements.word_count.value),
      word_target: toNum(form.elements.word_target.value),
      file_path: form.elements.file_path.value.trim(),
      summary: form.elements.summary.value.trim(),
    };

    saveBtn.disabled = true;
    try {
      await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'chapters',
        item_type: existing?.item_type || 'chapter',
        title,
        status: form.elements.status.value,
        data: nextData,
        position: existing?.position,
      });
      notify(store, existing ? 'Chapter updated' : 'Chapter added', 'success');
      close();
      await onSaved();
    } catch (err) {
      notify(store, `Failed to save chapter: ${err.message}`, 'error');
      saveBtn.disabled = false;
    }
  });
}

export async function render(container, ctx) {
  const { project, api, store } = ctx;
  let items = [];

  const load = async () => {
    items = await api.listModuleItems(project.id, 'chapters');
    draw();
  };

  const draw = () => {
    const totalWords = items.reduce((acc, item) => acc + toNum(item.data?.word_count), 0);
    const chapterTargetSum = items.reduce((acc, item) => acc + toNum(item.data?.word_target), 0);
    const fallbackProjectTarget = toNum(project.custom_fields?.word_target);
    const totalTarget = chapterTargetSum > 0 ? chapterTargetSum : fallbackProjectTarget;
    const totalPct = totalTarget > 0 ? Math.round((totalWords / totalTarget) * 100) : 0;
    const barPct = Math.min(100, Math.max(0, totalPct));

    const rowsHtml = items
      .map((item) => {
        const d = item.data || {};
        const words = toNum(d.word_count);
        const target = toNum(d.word_target);
        const pct = target > 0 ? Math.round((words / target) * 100) : 0;
        const fillPct = Math.min(100, Math.max(0, pct));
        const stageList = STAGES.includes(item.status) ? STAGES : [item.status, ...STAGES];
        const fileUrl = safeHttpUrl(d.file_path);

        return `
          <tr data-id="${escapeHtml(item.id)}">
            <td class="mono" style="white-space:nowrap;">${escapeHtml(d.section_code || '-')}</td>
            <td>
              <strong>${escapeHtml(item.title)}</strong>
              ${
                d.file_path
                  ? `<div style="margin-top:0.2rem;">
                      ${
                        fileUrl
                          ? `<a href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener noreferrer" class="mono" style="font-size:0.8rem;">${escapeHtml(d.file_path)}</a>`
                          : `<small class="muted mono">${escapeHtml(d.file_path)}</small>`
                      }
                    </div>`
                  : ''
              }
            </td>
            <td>
              <select class="select select-sm chap-stage-select" data-id="${escapeHtml(item.id)}" aria-label="Chapter stage">
                ${stageList.map((s) => `<option value="${escapeHtml(s)}" ${s === item.status ? 'selected' : ''}>${escapeHtml(STAGE_LABELS[s] || s)}</option>`).join('')}
              </select>
            </td>
            <td style="min-width:230px;">
              <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:0.25rem;">
                <span><strong>${words.toLocaleString()}</strong> / ${target.toLocaleString()}</span>
                <span class="muted">${pct}%</span>
              </div>
              <div class="progress-bar" style="height:6px;border-radius:999px;background:var(--bg-elevated, rgba(128,128,128,0.2));overflow:hidden;margin-bottom:0.4rem;">
                <div class="progress-fill" style="height:100%;width:${fillPct}%;background:var(--accent, #58a6ff);"></div>
              </div>
              <div class="pms-inline-row" style="gap:0.35rem;">
                <input type="number" min="0" class="input input-sm chap-words-input" data-id="${escapeHtml(item.id)}" value="${words}" style="width:90px;" aria-label="Update words" />
                <button type="button" class="btn btn-secondary btn-sm chap-words-save" data-id="${escapeHtml(item.id)}">+ Update Words</button>
              </div>
            </td>
            <td style="max-width:260px;white-space:pre-wrap;">${escapeHtml(d.summary || '-')}</td>
            <td>
              <div class="pms-inline-row">
                <button type="button" class="btn btn-secondary btn-sm chap-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm chap-del-btn" data-id="${escapeHtml(item.id)}">Delete</button>
              </div>
              <small class="muted" title="${escapeHtml(formatDate(item.updated_at) || '')}">${escapeHtml(formatRelative(item.updated_at) || '')}</small>
            </td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="card" style="display:flex;flex-direction:column;gap:0.9rem;">
        <div class="word-progress-card" style="padding:0.85rem 1rem;border:1px solid var(--border, #2d333b);border-radius:8px;background:var(--bg-elevated, rgba(128,128,128,0.06));">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.45rem;">
            <div>
              <strong>Overall Thesis Word-Count Progress</strong>
              <span class="muted" style="margin-left:0.5rem;">${totalWords.toLocaleString()} / ${totalTarget.toLocaleString()} words (${totalPct}%)</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="chap-add-btn">+ Add Chapter / Section</button>
          </div>
          <div class="progress-bar chapter-progress-bar" style="height:10px;border-radius:999px;background:var(--border, #2d333b);overflow:hidden;">
            <div class="progress-fill" style="height:100%;width:${barPct}%;background:var(--accent, #58a6ff);transition:width 0.2s ease;"></div>
          </div>
        </div>

        ${
          items.length
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Section</th>
                      <th>Title &amp; Draft</th>
                      <th>Stage</th>
                      <th>Word Count</th>
                      <th>Outline / Summary</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>`
            : `<div class="empty-state muted">No chapters or sections tracked yet. Click <strong>+ Add Chapter / Section</strong> to begin.</div>`
        }
      </div>
    `;

    container.querySelector('#chap-add-btn')?.addEventListener('click', () => {
      openChapterModal(null, { project, api, store, onSaved: load });
    });

    const itemById = new Map(items.map((i) => [i.id, i]));

    container.querySelectorAll('.chap-stage-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = itemById.get(sel.dataset.id);
        if (!item) return;
        const prev = item.status;
        try {
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'chapters',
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

    container.querySelectorAll('.chap-words-save').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        const input = container.querySelector(`.chap-words-input[data-id="${CSS.escape(btn.dataset.id)}"]`);
        if (!item || !input) return;
        const nextWords = toNum(input.value);
        btn.disabled = true;
        try {
          const nextData = { ...(item.data || {}), word_count: nextWords };
          const updated = await api.upsertModuleItem({
            id: item.id,
            project_id: project.id,
            module_id: 'chapters',
            item_type: item.item_type,
            title: item.title,
            status: item.status,
            data: nextData,
            position: item.position,
          });
          item.data = updated?.data || nextData;
          notify(store, `Word count updated (${nextWords.toLocaleString()} words)`, 'success');
          draw();
        } catch (err) {
          notify(store, `Failed to update words: ${err.message}`, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('.chap-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = itemById.get(btn.dataset.id);
        if (item) openChapterModal(item, { project, api, store, onSaved: load });
      });
    });

    container.querySelectorAll('.chap-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemById.get(btn.dataset.id);
        if (!item || !window.confirm(`Delete section "${item.title}"?`)) return;
        try {
          await api.deleteModuleItem(item.id);
          notify(store, 'Section deleted', 'success');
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
    container.innerHTML = `<div class="card empty-state">Failed to load chapters: ${escapeHtml(err.message)}</div>`;
  }
}
