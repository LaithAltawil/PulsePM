import { escapeHtml } from './store.js';

function fuzzyScore(query, target) {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = String(target || '').toLowerCase();
  if (!t) return -1;

  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return 100 - exactIdx + (exactIdx === 0 ? 25 : 0);
  }

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      const prev = ti === 0 ? ' ' : t[ti - 1];
      const boundaryBonus = prev === ' ' || prev === '-' || prev === '_' || prev === '/' ? 6 : 0;
      score += 2 + consecutive * 2 + boundaryBonus;
    } else {
      consecutive = 0;
    }
  }

  return qi === q.length ? score : -1;
}

export function initPalette({ api, store, navigate, openNewProjectModal }) {
  let backdrop = null;
  let inputEl = null;
  let listEl = null;
  let allProjects = [];
  let items = [];
  let selectedIndex = 0;
  let isOpen = false;
  let loadingProjects = false;

  const actions = [
    {
      id: 'action:new-project',
      group: 'Actions',
      title: 'New Project',
      subtitle: 'Create a software, thesis, research, or hybrid project',
      shortcut: 'N',
      run: () => {
        close();
        openNewProjectModal();
      },
    },
    {
      id: 'action:home',
      group: 'Actions',
      title: 'Mission Control',
      subtitle: 'Return to dashboard overview, agents, and review queue',
      shortcut: 'H',
      run: () => {
        close();
        navigate('#/');
      },
    },
    {
      id: 'action:theme',
      group: 'Actions',
      title: 'Toggle Theme',
      subtitle: 'Switch between dark and light interface',
      shortcut: 'T',
      run: () => {
        close();
        const next = store.toggleTheme();
        store.toast(`Switched to ${next} theme`, 'info');
      },
    },
  ];

  function buildDom() {
    if (backdrop) return;
    backdrop = document.createElement('div');
    backdrop.className = 'palette-backdrop hidden';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Command Palette');

    backdrop.innerHTML = `
      <div class="palette-modal">
        <div class="palette-search-row">
          <svg class="palette-search-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="6" stroke="currentColor" stroke-width="1.8"/>
            <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <input
            type="text"
            class="palette-input"
            placeholder="Jump to any project (including sidelined/archived) or run an action…"
            autocomplete="off"
            spellcheck="false"
          />
          <kbd class="kbd">Esc</kbd>
        </div>
        <div class="palette-list" role="listbox"></div>
        <div class="palette-footer">
          <span><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> Navigate</span>
          <span><kbd class="kbd">Enter</kbd> Open</span>
          <span><kbd class="kbd">Esc</kbd> Close</span>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);
    inputEl = backdrop.querySelector('.palette-input');
    listEl = backdrop.querySelector('.palette-list');

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close();
    });

    inputEl.addEventListener('input', () => {
      selectedIndex = 0;
      renderResults();
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length > 0) {
          selectedIndex = (selectedIndex + 1) % items.length;
          updateSelectionDom();
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length > 0) {
          selectedIndex = (selectedIndex - 1 + items.length) % items.length;
          updateSelectionDom();
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = items[selectedIndex];
        if (item && typeof item.run === 'function') {
          item.run();
        }
      }
    });

    listEl.addEventListener('click', (e) => {
      const row = e.target.closest('[data-palette-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-palette-idx'));
      const item = items[idx];
      if (item && typeof item.run === 'function') {
        item.run();
      }
    });

    listEl.addEventListener('mousemove', (e) => {
      const row = e.target.closest('[data-palette-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-palette-idx'));
      if (!Number.isNaN(idx) && idx !== selectedIndex) {
        selectedIndex = idx;
        updateSelectionDom();
      }
    });
  }

  function computeItems(query) {
    const q = query.trim();

    const projectItems = allProjects
      .map((p) => {
        const hay = `${p.name} ${p.slug} ${p.lifecycle} ${p.template_id} ${p.description || ''}`;
        const score = q ? fuzzyScore(q, hay) : 10;
        return {
          score,
          id: `project:${p.id}`,
          group: 'Projects',
          title: p.name,
          subtitle: p.description || p.slug,
          lifecycle: p.lifecycle,
          templateId: p.template_id,
          run: () => {
            close();
            navigate(`#/project/${encodeURIComponent(p.slug || p.id)}`);
          },
        };
      })
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score);

    const actionItems = actions
      .map((a) => {
        const score = q ? fuzzyScore(q, `${a.title} ${a.subtitle}`) : 5;
        return { ...a, score };
      })
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score);

    return q ? [...projectItems, ...actionItems] : [...actionItems, ...projectItems];
  }

  function renderResults() {
    if (!listEl || !inputEl) return;
    items = computeItems(inputEl.value);
    if (selectedIndex >= items.length) {
      selectedIndex = Math.max(0, items.length - 1);
    }

    if (items.length === 0) {
      listEl.innerHTML = `
        <div class="palette-empty">
          ${loadingProjects ? 'Loading projects…' : 'No matching projects or actions'}
        </div>
      `;
      return;
    }

    let html = '';
    let lastGroup = '';
    items.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html += `<div class="palette-group-label">${escapeHtml(lastGroup)}</div>`;
      }

      const activeCls = idx === selectedIndex ? ' selected' : '';
      const badgeHtml = item.lifecycle
        ? `<span class="badge badge-${escapeHtml(item.lifecycle)}">${escapeHtml(item.lifecycle)}</span>`
        : '';
      const tplHtml = item.templateId
        ? `<span class="badge">${escapeHtml(item.templateId)}</span>`
        : '';
      const shortcutHtml = item.shortcut
        ? `<kbd class="kbd">${escapeHtml(item.shortcut)}</kbd>`
        : '';

      html += `
        <button
          type="button"
          class="palette-item${activeCls}"
          data-palette-idx="${idx}"
          role="option"
          aria-selected="${idx === selectedIndex}"
        >
          <div class="palette-item-main">
            <span class="palette-item-title">${escapeHtml(item.title)}</span>
            <span class="palette-item-sub">${escapeHtml(item.subtitle || '')}</span>
          </div>
          <div class="palette-item-meta">
            ${tplHtml}
            ${badgeHtml}
            ${shortcutHtml}
          </div>
        </button>
      `;
    });

    listEl.innerHTML = html;
  }

  function updateSelectionDom() {
    if (!listEl) return;
    const rows = listEl.querySelectorAll('[data-palette-idx]');
    rows.forEach((row) => {
      const idx = Number(row.getAttribute('data-palette-idx'));
      const isSelected = idx === selectedIndex;
      row.classList.toggle('selected', isSelected);
      row.setAttribute('aria-selected', String(isSelected));
      if (isSelected) {
        row.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  async function open() {
    buildDom();
    isOpen = true;
    selectedIndex = 0;
    allProjects = Array.isArray(store.state.dashboard?.projects)
      ? store.state.dashboard.projects
      : [];

    backdrop.classList.remove('hidden');
    inputEl.value = '';
    renderResults();
    requestAnimationFrame(() => inputEl.focus());

    loadingProjects = true;
    try {
      const fetched = await api.listProjects({});
      if (Array.isArray(fetched)) {
        allProjects = fetched;
      }
    } catch {
      // fallback to cached dashboard projects
    } finally {
      loadingProjects = false;
      if (isOpen) renderResults();
    }
  }

  function close() {
    if (!backdrop) return;
    isOpen = false;
    backdrop.classList.add('hidden');
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggle();
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      close();
    }
  });

  return { open, close, toggle };
}
