import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const STYLE_ID = 'pms-notes-styles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .notes-shell {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .notes-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .notes-search-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      flex: 1;
      min-width: 220px;
    }
    .notes-search-input {
      flex: 1;
      min-width: 180px;
      max-width: 340px;
    }
    .notes-workspace {
      display: grid;
      grid-template-columns: 300px minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    .notes-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 70vh;
      overflow-y: auto;
      padding-right: 2px;
    }
    .note-list-item {
      display: flex;
      flex-direction: column;
      gap: 5px;
      text-align: left;
      width: 100%;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text);
      cursor: pointer;
      transition: border-color 0.14s ease, background 0.14s ease;
    }
    .note-list-item:hover {
      border-color: var(--border-strong);
      background: var(--surface-hover);
    }
    .note-list-item.active {
      border-color: var(--accent);
      background: var(--accent-subtle);
    }
    .note-list-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .note-list-title {
      font-weight: 600;
      font-size: 13.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .note-list-snippet {
      font-size: 12px;
      color: var(--text-muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.4;
    }
    .note-list-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-faint);
    }
    .note-tags-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .notes-detail {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 14px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      min-width: 0;
    }
    .notes-detail-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .notes-detail-fields {
      display: grid;
      grid-template-columns: minmax(0, 1.6fr) minmax(160px, 1fr);
      gap: 10px;
    }
    .notes-pane-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 12px;
    }
    .notes-pane-grid.is-split {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .notes-textarea {
      width: 100%;
      min-height: 320px;
      font-family: var(--font-mono);
      font-size: 13px;
      line-height: 1.55;
      resize: vertical;
    }
    .md-preview {
      min-height: 320px;
      padding: 14px 16px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface);
      overflow-wrap: break-word;
      line-height: 1.6;
    }
    .md-preview h1,
    .md-preview h2,
    .md-preview h3 {
      margin: 0.7em 0 0.35em;
      line-height: 1.3;
    }
    .md-preview h1:first-child,
    .md-preview h2:first-child,
    .md-preview h3:first-child {
      margin-top: 0;
    }
    .md-preview h1 { font-size: 1.35rem; border-bottom: 1px solid var(--border); padding-bottom: 4px; }
    .md-preview h2 { font-size: 1.15rem; }
    .md-preview h3 { font-size: 1.02rem; }
    .md-preview p.md-p { margin: 0 0 0.5em; }
    .md-preview .md-spacer { height: 0.45em; }
    .md-preview ul.md-list {
      margin: 0.25em 0 0.6em;
      padding-left: 1.35em;
    }
    .md-preview ul.md-list li {
      margin: 0.2em 0;
    }
    .md-preview code {
      padding: 2px 5px;
      border-radius: 4px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      font-family: var(--font-mono);
      font-size: 0.88em;
    }
    .md-preview a {
      color: var(--accent-hover);
      text-decoration: underline;
    }
    .md-checkbox-row {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      padding: 5px 6px;
      margin: 2px 0;
      border-radius: var(--radius-sm);
      cursor: pointer;
      min-height: 32px;
    }
    .md-checkbox-row:hover {
      background: var(--surface-hover);
    }
    .md-checkbox-row input[type="checkbox"] {
      width: 17px;
      height: 17px;
      margin-top: 2px;
      accent-color: var(--accent);
      flex-shrink: 0;
      cursor: pointer;
    }
    .md-checked-text {
      text-decoration: line-through;
      color: var(--text-muted);
    }
    @media (max-width: 860px) {
      .notes-workspace {
        grid-template-columns: 1fr;
      }
      .notes-list {
        max-height: 260px;
      }
      .notes-detail-fields {
        grid-template-columns: 1fr;
      }
      .notes-pane-grid.is-split {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

function notify(store, message, type = 'info') {
  if (typeof store?.toast === 'function') {
    store.toast(message, type);
    return;
  }
  const host = document.getElementById('toast-container') || document.body;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function parseTags(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((t) => String(t || '').trim()).filter(Boolean)));
  }
  return Array.from(
    new Set(
      String(raw || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

function formatTagsString(raw) {
  return parseTags(raw).join(', ');
}

function formatEmphasisOnly(escapedText) {
  let out = escapedText;
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function formatInlineMarkdown(escapedLine) {
  const placeholders = [];
  const stash = (html) => {
    const token = `\u0000TOK${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  // 1. Stash inline `code` first so bold/italic/links inside code are not transformed.
  let text = escapedLine.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));

  // 2. Stash safe [label](https?://...) links.
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (full, label, url) => {
    if (/(&quot;|&#39;|&lt;|&gt;)/i.test(url)) return full;
    return stash(
      `<a href="${url}" target="_blank" rel="noopener noreferrer">${formatEmphasisOnly(label)}</a>`
    );
  });

  // 3. Auto-link bare safe https?:// URLs.
  text = text.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (full, lead, rawUrl) => {
    let url = rawUrl;
    let trailing = '';
    while (/[.,;:!?)]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (!url || /(&quot;|&#39;|&lt;|&gt;)/i.test(url)) return full;
    return `${lead}${stash(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)}${trailing}`;
  });

  // 4. Bold and italic.
  text = formatEmphasisOnly(text);

  // 5. Restore stashed HTML tokens.
  return text.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] || '');
}

function renderMarkdown(rawBody) {
  const source = String(rawBody || '');
  if (!source.trim()) {
    return '<div class="muted" style="font-style:italic;">Nothing written yet. Switch to Edit to add Markdown or checklists.</div>';
  }

  const lines = source.split(/\r?\n/);
  const parts = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push('</ul>');
      inList = false;
    }
  };

  lines.forEach((rawLine, index) => {
    const escaped = escapeHtml(rawLine);

    const checkboxMatch = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(escaped);
    if (checkboxMatch) {
      closeList();
      const checked = checkboxMatch[1].toLowerCase() === 'x';
      const contentHtml = formatInlineMarkdown(checkboxMatch[2] || '');
      parts.push(
        `<label class="md-checkbox-row">` +
          `<input type="checkbox" class="md-checkbox" data-line-index="${index}" ${checked ? 'checked' : ''} />` +
          `<span class="${checked ? 'md-checked-text' : ''}">${contentHtml || '&nbsp;'}</span>` +
        `</label>`
      );
      return;
    }

    const h3 = /^###\s+(.+)$/.exec(escaped);
    if (h3) {
      closeList();
      parts.push(`<h3>${formatInlineMarkdown(h3[1])}</h3>`);
      return;
    }
    const h2 = /^##\s+(.+)$/.exec(escaped);
    if (h2) {
      closeList();
      parts.push(`<h2>${formatInlineMarkdown(h2[1])}</h2>`);
      return;
    }
    const h1 = /^#\s+(.+)$/.exec(escaped);
    if (h1) {
      closeList();
      parts.push(`<h1>${formatInlineMarkdown(h1[1])}</h1>`);
      return;
    }

    const bullet = /^\s*[-*]\s+(.+)$/.exec(escaped);
    if (bullet) {
      if (!inList) {
        parts.push('<ul class="md-list">');
        inList = true;
      }
      parts.push(`<li>${formatInlineMarkdown(bullet[1])}</li>`);
      return;
    }

    if (!escaped.trim()) {
      closeList();
      parts.push('<div class="md-spacer"></div>');
      return;
    }

    closeList();
    parts.push(`<p class="md-p">${formatInlineMarkdown(escaped)}</p>`);
  });

  closeList();
  return parts.join('');
}

function toggleCheckboxLine(body, lineIndex, checked) {
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = String(body || '').split(/\r?\n/);
  const line = lines[lineIndex];
  if (typeof line !== 'string') return body;

  const updated = line.replace(/^(\s*[-*]\s+)\[[ xX]\]/, `$1[${checked ? 'x' : ' '}]`);
  if (updated === line) return body;
  lines[lineIndex] = updated;
  return lines.join(eol);
}

function sortNotes(items) {
  return [...items].sort((a, b) => {
    const ap = a.data?.pinned === true ? 1 : 0;
    const bp = b.data?.pinned === true ? 1 : 0;
    if (ap !== bp) return bp - ap;
    const ua = String(a.updated_at || a.created_at || '');
    const ub = String(b.updated_at || b.created_at || '');
    return ub.localeCompare(ua);
  });
}

export async function render(container, ctx) {
  ensureStyles();
  const { project, api, store } = ctx;

  let items = [];
  let searchQuery = '';
  let activeTag = 'all';
  let selectedId = null;
  let isNewDraft = false;
  let viewMode = 'preview'; // 'preview' | 'edit' | 'split'
  let isDirty = false;
  let isSaving = false;
  let draft = {
    title: '',
    tags: '',
    body: '',
    pinned: false,
  };

  container.innerHTML = `
    <div class="card notes-shell">
      <div class="notes-topbar" id="notes-topbar">
        <div class="notes-search-row">
          <input
            type="search"
            class="input notes-search-input"
            id="notes-search-input"
            data-search="true"
            placeholder="Search notes, tags, or checklists..."
            aria-label="Search notes"
          />
          <div class="pill-bar" id="notes-tag-pills" role="group" aria-label="Filter notes by tag"></div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="notes-new-btn" style="min-height:34px;">+ New Note</button>
      </div>
      <div id="notes-body-area"></div>
    </div>
  `;

  const searchInput = container.querySelector('#notes-search-input');
  const tagPillsEl = container.querySelector('#notes-tag-pills');
  const newBtn = container.querySelector('#notes-new-btn');
  const bodyArea = container.querySelector('#notes-body-area');

  const syncDraftFromItem = (item) => {
    if (!item) {
      draft = { title: '', tags: '', body: '', pinned: false };
    } else {
      draft = {
        title: item.title || '',
        tags: formatTagsString(item.data?.tags),
        body: String(item.data?.body || ''),
        pinned: item.data?.pinned === true,
      };
    }
    isDirty = false;
  };

  const confirmDiscardIfDirty = () => {
    if (!isDirty) return true;
    return window.confirm('Discard unsaved changes to the current note?');
  };

  const getFilteredNotes = () => {
    const q = searchQuery.trim().toLowerCase();
    return sortNotes(items).filter((item) => {
      const tags = parseTags(item.data?.tags);
      if (activeTag !== 'all' && !tags.some((t) => t.toLowerCase() === activeTag.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const haystack = `${item.title || ''} ${item.data?.body || ''} ${tags.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  };

  const renderTagPills = () => {
    const tagMap = new Map();
    for (const item of items) {
      for (const tag of parseTags(item.data?.tags)) {
        const key = tag.toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, tag);
      }
    }
    const allTags = Array.from(tagMap.values()).sort((a, b) => a.localeCompare(b));
    if (activeTag !== 'all' && !tagMap.has(activeTag.toLowerCase())) {
      activeTag = 'all';
    }

    tagPillsEl.innerHTML = [
      `<button type="button" class="pill ${activeTag === 'all' ? 'active' : ''}" data-tag="all">All (${items.length})</button>`,
      ...allTags.map(
        (tag) => `
          <button type="button" class="pill ${activeTag.toLowerCase() === tag.toLowerCase() ? 'active' : ''}" data-tag="${escapeHtml(tag)}">
            #${escapeHtml(tag)}
          </button>
        `
      ),
    ].join('');

    tagPillsEl.querySelectorAll('.pill[data-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTag = btn.dataset.tag || 'all';
        renderWorkspace();
      });
    });
  };

  const saveCurrentNote = async (overrideDraft = null) => {
    if (isSaving) return;
    const payloadDraft = overrideDraft || draft;
    const title = String(payloadDraft.title || '').trim() || 'Untitled Note';
    const existing = !isNewDraft ? items.find((i) => i.id === selectedId) : null;
    const nextData = {
      ...(existing?.data || {}),
      body: String(payloadDraft.body || ''),
      tags: formatTagsString(payloadDraft.tags),
      pinned: Boolean(payloadDraft.pinned),
    };

    isSaving = true;
    const saveBtn = bodyArea.querySelector('#note-save-btn');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const saved = await api.upsertModuleItem({
        id: existing?.id,
        project_id: project.id,
        module_id: 'notes',
        item_type: existing?.item_type || 'note',
        title,
        status: existing?.status || 'active',
        data: nextData,
        position: existing?.position,
      });

      if (saved) {
        if (existing) {
          const idx = items.findIndex((i) => i.id === existing.id);
          if (idx >= 0) items[idx] = saved;
        } else {
          items.unshift(saved);
        }
        selectedId = saved.id;
        isNewDraft = false;
        syncDraftFromItem(saved);
      } else {
        items = await api.listModuleItems(project.id, 'notes');
        isDirty = false;
      }

      notify(store, 'Note saved', 'success');
      renderTagPills();
      renderWorkspace();
    } catch (err) {
      notify(store, `Failed to save note: ${err.message}`, 'error');
      if (saveBtn) saveBtn.disabled = false;
    } finally {
      isSaving = false;
    }
  };

  const renderWorkspace = () => {
    const filtered = getFilteredNotes();

    if (!isNewDraft) {
      const stillVisible = filtered.some((i) => i.id === selectedId);
      if (!stillVisible) {
        if (filtered.length > 0) {
          selectedId = filtered[0].id;
          syncDraftFromItem(filtered[0]);
        } else {
          selectedId = null;
          syncDraftFromItem(null);
        }
      }
    }

    const activeItem = !isNewDraft ? items.find((i) => i.id === selectedId) || null : null;

    if (!filtered.length && !isNewDraft) {
      bodyArea.innerHTML = `
        <div class="empty-state">
          <h4>${items.length ? 'No notes match your search or tag filter' : 'No notes yet'}</h4>
          <p>${
            items.length
              ? 'Clear the search box or switch tag filter.'
              : 'Capture Markdown notes, meeting scratchpads, and interactive checklists. Click + New Note to start.'
          }</p>
        </div>
      `;
      return;
    }

    const listHtml = filtered
      .map((item) => {
        const isSelected = !isNewDraft && item.id === selectedId;
        const pinned = item.data?.pinned === true;
        const tags = parseTags(item.data?.tags);
        const snippet = String(item.data?.body || '')
          .replace(/^#+\s*/gm, '')
          .replace(/[-*]\s+\[[ xX]\]\s*/g, '')
          .trim()
          .slice(0, 110);

        return `
          <button type="button" class="note-list-item ${isSelected ? 'active' : ''}" data-id="${escapeHtml(item.id)}">
            <div class="note-list-head">
              <span class="note-list-title">${pinned ? '📌 ' : ''}${escapeHtml(item.title || 'Untitled Note')}</span>
              ${pinned ? '<span class="badge badge-working">Pinned</span>' : ''}
            </div>
            ${snippet ? `<div class="note-list-snippet">${escapeHtml(snippet)}</div>` : '<div class="note-list-snippet">Empty note</div>'}
            <div class="note-list-meta">
              <div class="note-tags-row">
                ${tags.slice(0, 3).map((t) => `<span class="badge">#${escapeHtml(t)}</span>`).join('')}
              </div>
              <span>${escapeHtml(formatRelative(item.updated_at || item.created_at) || '')}</span>
            </div>
          </button>
        `;
      })
      .join('');

    const hasDetail = isNewDraft || Boolean(activeItem);
    const showEditor = viewMode === 'edit' || viewMode === 'split';
    const showPreview = viewMode === 'preview' || viewMode === 'split';

    const detailHtml = hasDetail
      ? `
        <div class="notes-detail">
          <div class="notes-detail-head">
            <div class="pill-bar" role="group" aria-label="Note view mode">
              <button type="button" class="pill ${viewMode === 'preview' ? 'active' : ''}" data-mode="preview">Preview</button>
              <button type="button" class="pill ${viewMode === 'edit' ? 'active' : ''}" data-mode="edit">Edit</button>
              <button type="button" class="pill ${viewMode === 'split' ? 'active' : ''}" data-mode="split">Split</button>
            </div>
            <div class="pms-inline-row">
              ${isDirty ? '<span class="badge badge-in_review" id="note-dirty-badge">Unsaved</span>' : '<span class="badge badge-idle hidden" id="note-dirty-badge">Unsaved</span>'}
              <button type="button" class="btn btn-secondary btn-sm" id="note-pin-btn" style="min-height:34px;">
                ${draft.pinned ? '📌 Pinned' : 'Pin'}
              </button>
              <button type="button" class="btn btn-primary btn-sm" id="note-save-btn" style="min-height:34px;" title="Save note (Ctrl+S)">Save</button>
              ${
                !isNewDraft && activeItem
                  ? `<button type="button" class="btn btn-danger btn-sm" id="note-del-btn" style="min-height:34px;">Delete</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" id="note-cancel-new-btn" style="min-height:34px;">Discard</button>`
              }
            </div>
          </div>

          <div class="notes-detail-fields">
            <div class="field" style="margin-bottom:0;">
              <label class="field-label" for="note-title-input">Title</label>
              <input id="note-title-input" class="input" type="text" placeholder="Note title..." value="${escapeHtml(draft.title)}" />
            </div>
            <div class="field" style="margin-bottom:0;">
              <label class="field-label" for="note-tags-input">Tags (comma-separated)</label>
              <input id="note-tags-input" class="input" type="text" placeholder="ideas, checklist, reading" value="${escapeHtml(draft.tags)}" />
            </div>
          </div>

          <div class="notes-pane-grid ${viewMode === 'split' ? 'is-split' : ''}">
            ${
              showEditor
                ? `<textarea
                    id="note-body-input"
                    class="textarea notes-textarea"
                    aria-label="Markdown note content"
                    placeholder="# Heading&#10;- [ ] First task&#10;- Bullet item with **bold** and [link](https://example.com)"
                  >${escapeHtml(draft.body)}</textarea>`
                : ''
            }
            ${
              showPreview
                ? `<div class="md-preview" id="note-md-preview">${renderMarkdown(draft.body)}</div>`
                : ''
            }
          </div>

          ${
            activeItem
              ? `<small class="muted" title="${escapeHtml(formatDate(activeItem.updated_at) || '')}">Last saved ${escapeHtml(formatRelative(activeItem.updated_at) || '')} · Ctrl+S to save</small>`
              : `<small class="muted">New unsaved note · Ctrl+S to save</small>`
          }
        </div>
      `
      : `<div class="empty-state"><p>Select a note or click + New Note.</p></div>`;

    bodyArea.innerHTML = `
      <div class="notes-workspace">
        <div class="notes-list" aria-label="Notes list">
          ${listHtml || '<div class="muted" style="font-size:12.5px;padding:8px;">Drafting new note...</div>'}
        </div>
        ${detailHtml}
      </div>
    `;

    bodyArea.querySelectorAll('.note-list-item[data-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.id;
        if (!isNewDraft && targetId === selectedId) return;
        if (!confirmDiscardIfDirty()) return;
        const item = items.find((i) => i.id === targetId);
        if (!item) return;
        isNewDraft = false;
        selectedId = item.id;
        syncDraftFromItem(item);
        if (viewMode === 'edit' && draft.body.trim()) {
          viewMode = 'preview';
        }
        renderWorkspace();
      });
    });

    bodyArea.querySelectorAll('.pill[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.dataset.mode || 'preview';
        renderWorkspace();
      });
    });

    const dirtyBadge = bodyArea.querySelector('#note-dirty-badge');
    const markDirty = () => {
      isDirty = true;
      dirtyBadge?.classList.remove('hidden');
    };

    const titleInput = bodyArea.querySelector('#note-title-input');
    const tagsInput = bodyArea.querySelector('#note-tags-input');
    const bodyInput = bodyArea.querySelector('#note-body-input');
    const previewEl = bodyArea.querySelector('#note-md-preview');

    titleInput?.addEventListener('input', () => {
      draft.title = titleInput.value;
      markDirty();
    });

    tagsInput?.addEventListener('input', () => {
      draft.tags = tagsInput.value;
      markDirty();
    });

    bodyInput?.addEventListener('input', () => {
      draft.body = bodyInput.value;
      markDirty();
      if (previewEl) {
        previewEl.innerHTML = renderMarkdown(draft.body);
        bindPreviewCheckboxes();
      }
    });

    const handleCtrlS = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentNote();
      }
    };
    titleInput?.addEventListener('keydown', handleCtrlS);
    tagsInput?.addEventListener('keydown', handleCtrlS);
    bodyInput?.addEventListener('keydown', handleCtrlS);

    const bindPreviewCheckboxes = () => {
      if (!previewEl) return;
      previewEl.querySelectorAll('.md-checkbox').forEach((cb) => {
        cb.addEventListener('change', async () => {
          const lineIdx = Number(cb.dataset.lineIndex);
          if (!Number.isInteger(lineIdx)) return;

          const prevBody = draft.body;
          const nextBody = toggleCheckboxLine(prevBody, lineIdx, cb.checked);
          if (nextBody === prevBody) return;

          draft.body = nextBody;
          if (bodyInput) bodyInput.value = nextBody;
          previewEl.innerHTML = renderMarkdown(nextBody);
          bindPreviewCheckboxes();

          if (!isNewDraft && activeItem) {
            await saveCurrentNote({ ...draft, body: nextBody });
          } else {
            markDirty();
          }
        });
      });
    };
    bindPreviewCheckboxes();

    bodyArea.querySelector('#note-pin-btn')?.addEventListener('click', async () => {
      draft.pinned = !draft.pinned;
      if (!isNewDraft && activeItem) {
        await saveCurrentNote(draft);
      } else {
        markDirty();
        renderWorkspace();
      }
    });

    bodyArea.querySelector('#note-save-btn')?.addEventListener('click', () => {
      saveCurrentNote();
    });

    bodyArea.querySelector('#note-cancel-new-btn')?.addEventListener('click', () => {
      isNewDraft = false;
      isDirty = false;
      const first = getFilteredNotes()[0] || null;
      selectedId = first?.id || null;
      syncDraftFromItem(first);
      viewMode = 'preview';
      renderWorkspace();
    });

    bodyArea.querySelector('#note-del-btn')?.addEventListener('click', async () => {
      if (!activeItem || !window.confirm(`Delete note "${activeItem.title}"?`)) return;
      try {
        await api.deleteModuleItem(activeItem.id);
        items = items.filter((i) => i.id !== activeItem.id);
        selectedId = null;
        isDirty = false;
        notify(store, 'Note deleted', 'success');
        renderTagPills();
        renderWorkspace();
      } catch (err) {
        notify(store, `Delete failed: ${err.message}`, 'error');
      }
    });
  };

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value || '';
    renderWorkspace();
  });

  newBtn?.addEventListener('click', () => {
    if (!confirmDiscardIfDirty()) return;
    isNewDraft = true;
    selectedId = null;
    syncDraftFromItem(null);
    viewMode = 'edit';
    renderWorkspace();
    bodyArea.querySelector('#note-title-input')?.focus();
  });

  try {
    items = await api.listModuleItems(project.id, 'notes');
    const first = sortNotes(items)[0] || null;
    selectedId = first?.id || null;
    syncDraftFromItem(first);
    renderTagPills();
    renderWorkspace();
  } catch (err) {
    bodyArea.innerHTML = `<div class="empty-state">Failed to load notes: ${escapeHtml(err.message)}</div>`;
  }
}
