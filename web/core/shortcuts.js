import { closeTaskDrawer } from './drawer.js';
import { escapeHtml } from './store.js';

const SHORTCUT_ITEMS = [
  { keys: ['Ctrl', 'K'], desc: 'Open Command Palette (jump to any project or action)' },
  { keys: ['N'], desc: 'Quick Capture to Inbox' },
  { keys: ['G', 'T'], desc: 'Go to Today (Focus, Habits & Inbox)' },
  { keys: ['G', 'P'], desc: 'Go to Projects (Mission Control)' },
  { keys: ['G', 'R'], desc: 'Go to Weekly Review' },
  { keys: ['G', 'C'], desc: 'Go to Customize Studio' },
  { keys: ['G', 'H'], desc: 'Go to Projects (Home)' },
  { keys: ['1', '–', '6'], desc: 'Switch project module tabs' },
  { keys: ['C'], desc: 'Quick-create a new task' },
  { keys: ['/'], desc: 'Focus the search bar on the current page' },
  { keys: ['?'], desc: 'Toggle this keyboard shortcuts reference' },
  { keys: ['Esc'], desc: 'Close active drawer, modal, or command palette' },
];

function isEditableTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function isVisible(el) {
  if (!el || el.disabled) return false;
  return el.getClientRects().length > 0;
}

export function initShortcuts({ navigate, store, openQuickCaptureModal } = {}) {
  let helpBackdrop = null;
  let pendingG = false;
  let pendingGTimer = null;

  function clearPendingG() {
    pendingG = false;
    if (pendingGTimer) {
      clearTimeout(pendingGTimer);
      pendingGTimer = null;
    }
  }

  function closeHelp() {
    if (!helpBackdrop) return;
    helpBackdrop.remove();
    helpBackdrop = null;
  }

  function openHelp() {
    if (helpBackdrop) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('data-shortcuts-modal', 'true');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Keyboard Shortcuts');

    const rowsHtml = SHORTCUT_ITEMS.map((item) => {
      const keysHtml = item.keys
        .map((k) =>
          k === '–'
            ? '<span class="text-faint" style="padding:0 2px;">–</span>'
            : `<kbd class="shortcut-key">${escapeHtml(k)}</kbd>`
        )
        .join('<span class="text-faint" style="padding:0 2px;"></span>');

      return `
        <div class="shortcut-row">
          <span class="shortcut-desc">${escapeHtml(item.desc)}</span>
          <span class="shortcut-keys">${keysHtml}</span>
        </div>
      `;
    }).join('');

    backdrop.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <div>
            <h3>Keyboard Shortcuts</h3>
            <p class="modal-subtitle">Navigate PulsePM without lifting your hands off the keyboard.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-shortcuts-close aria-label="Close">&times;</button>
        </div>
        <div class="modal-body">
          <div class="shortcut-list">${rowsHtml}</div>
        </div>
        <div class="modal-footer">
          <span class="text-faint" style="font-size:12px;margin-right:auto;">Shortcuts are paused while typing in inputs.</span>
          <button type="button" class="btn btn-primary btn-sm" data-shortcuts-close>Done</button>
        </div>
      </div>
    `;

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closeHelp();
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target.closest('[data-shortcuts-close]')) closeHelp();
    });

    document.body.appendChild(backdrop);
    helpBackdrop = backdrop;
  }

  function toggleHelp() {
    if (helpBackdrop) closeHelp();
    else openHelp();
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      clearPendingG();
      if (helpBackdrop) {
        e.preventDefault();
        closeHelp();
        return;
      }
      const drawerEl = document.querySelector('.drawer-backdrop');
      if (drawerEl && !document.querySelector('.modal-backdrop, .palette-backdrop:not(.hidden)')) {
        e.preventDefault();
        closeTaskDrawer();
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      clearPendingG();
      return;
    }

    if (isEditableTarget(e.target)) {
      clearPendingG();
      return;
    }

    if (e.key === '?') {
      e.preventDefault();
      clearPendingG();
      toggleHelp();
      return;
    }

    if (
      helpBackdrop ||
      document.querySelector('.auth-gate, .modal-backdrop, .palette-backdrop:not(.hidden), .drawer-backdrop')
    ) {
      clearPendingG();
      return;
    }

    const key = e.key.toLowerCase();

    if (pendingG) {
      clearPendingG();
      const go = (route) => {
        e.preventDefault();
        if (typeof navigate === 'function') navigate(route);
        else window.location.hash = `#${route}`;
      };
      if (key === 't') {
        go('/today');
        return;
      }
      if (key === 'p' || key === 'h') {
        go('/projects');
        return;
      }
      if (key === 'r') {
        go('/review');
        return;
      }
      if (key === 'c') {
        go('/customize');
        return;
      }
    }

    if (key === 'g') {
      pendingG = true;
      pendingGTimer = setTimeout(clearPendingG, 700);
      return;
    }

    if (key === 'n') {
      e.preventDefault();
      if (typeof openQuickCaptureModal === 'function') {
        openQuickCaptureModal();
      } else {
        const captureBtn = document.querySelector('[data-quick-capture]');
        if (captureBtn && isVisible(captureBtn)) {
          captureBtn.click();
        }
      }
      return;
    }

    if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key);
      const indexedBtn = document.querySelector(`.tab[data-tab-index="${idx}"]`);
      const nthBtn = document.querySelectorAll('.tab[data-tab-index]')[idx - 1];
      const tabBtn = indexedBtn || nthBtn;
      if (tabBtn && isVisible(tabBtn)) {
        e.preventDefault();
        tabBtn.click();
      }
      return;
    }

    if (e.key === '/') {
      const candidates = Array.from(
        document.querySelectorAll('input[type="search"], input[data-search]')
      );
      const targetInput = candidates.find(isVisible);
      if (targetInput) {
        e.preventDefault();
        targetInput.focus();
        targetInput.select?.();
      }
      return;
    }

    if (key === 'c') {
      const createBtn = document.querySelector('[data-quick-create-task]');
      if (createBtn && isVisible(createBtn)) {
        e.preventDefault();
        createBtn.click();
      }
    }
  });

  return { openHelp, closeHelp, toggleHelp };
}
