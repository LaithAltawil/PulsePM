import { escapeHtml, formatRelative, formatDate } from '../core/store.js';

const VALID_DOMAINS = new Set(['dev', 'academic', 'life']);
const DOMAIN_LABELS = {
  dev: 'Dev',
  academic: 'Academic',
  life: 'Life',
};

const ENERGY_OPTIONS = [
  { score: 1, label: '1', hint: 'Drained' },
  { score: 2, label: '2', hint: 'Low' },
  { score: 3, label: '3', hint: 'Steady' },
  { score: 4, label: '4', hint: 'Good' },
  { score: 5, label: '5', hint: 'Peak' },
];

const uiState = {
  loadedWeekStart: null,
  energyScore: 3,
  wins: '',
  drainers: '',
  nextWeekFocus: '',
  saving: false,
};

function injectReviewFallbackStyles() {
  if (document.getElementById('pms-review-fallback-styles')) return;
  const style = document.createElement('style');
  style.id = 'pms-review-fallback-styles';
  style.textContent = `
    :where(.review-page) { display: flex; flex-direction: column; gap: 20px; max-width: 1120px; margin: 0 auto; }
    :where(.review-header) { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
    :where(.review-title) { margin: 0; font-size: 1.5rem; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; }
    :where(.review-subtitle) { margin: 4px 0 0; font-size: 0.88rem; color: var(--text-muted); }
    :where(.review-grid) { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 18px; align-items: start; }
    :where(.review-col) { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
    :where(.section-head) { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
    :where(.section-title) { margin: 0; font-size: 1rem; font-weight: 600; display: flex; align-items: center; gap: 8px; }
    :where(.energy-picker) { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
    :where(.energy-btn) { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 52px; padding: 8px 6px; border-radius: var(--radius-md); border: 1px solid var(--border-strong); background: var(--bg-subtle); color: var(--text-muted); font-family: inherit; cursor: pointer; transition: border-color 0.14s, background 0.14s, color 0.14s, transform 0.08s; }
    :where(.energy-btn:hover) { border-color: var(--accent); color: var(--text); background: var(--surface-hover); }
    :where(.energy-btn.active) { border-color: var(--accent); background: var(--accent); color: var(--accent-contrast); box-shadow: 0 0 0 3px var(--accent-subtle); }
    :where(.energy-btn-num) { font-size: 1.05rem; font-weight: 700; line-height: 1.1; }
    :where(.energy-btn-hint) { font-size: 11px; opacity: 0.88; }
    :where(.review-actions) { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 6px; }
    :where(.milestone-strip) { display: flex; flex-direction: column; gap: 8px; }
    :where(.milestone-row) { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle); flex-wrap: wrap; }
    :where(.domain-pill) { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; text-decoration: none; border: 1px solid var(--border); background: var(--neutral-bg); color: var(--text-muted); }
    :where(.domain-dev) { background: rgba(99, 102, 241, 0.15); color: #818cf8; border-color: rgba(99, 102, 241, 0.32); }
    :where(.domain-academic) { background: rgba(56, 189, 248, 0.14); color: #38bdf8; border-color: rgba(56, 189, 248, 0.3); }
    :where(.domain-life) { background: rgba(34, 197, 94, 0.14); color: #4ade80; border-color: rgba(34, 197, 94, 0.3); }
    [data-theme="light"] :where(.domain-dev) { color: #4f46e5; }
    [data-theme="light"] :where(.domain-academic) { color: #0284c7; }
    [data-theme="light"] :where(.domain-life) { color: #16a34a; }
    :where(.history-list) { display: flex; flex-direction: column; gap: 10px; }
    :where(.history-card) { padding: 12px 14px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-subtle); display: flex; flex-direction: column; gap: 8px; }
    :where(.history-card-head) { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    :where(.history-block-label) { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-faint); margin-bottom: 2px; }
    :where(.history-block-text) { font-size: 13px; color: var(--text); white-space: pre-wrap; word-break: break-word; }
    @media (max-width: 900px) { :where(.review-grid) { grid-template-columns: 1fr; } }
    @media (max-width: 560px) { :where(.energy-picker) { gap: 6px; } :where(.energy-btn) { min-height: 46px; } }
  `;
  document.head.appendChild(style);
}

function normalizeDomain(domain) {
  const d = String(domain || '').trim().toLowerCase();
  return VALID_DOMAINS.has(d) ? d : 'dev';
}

function parseDueDays(dueDate) {
  if (!dueDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dueDate).trim());
  let target;
  if (match) {
    target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  } else {
    const parsed = new Date(dueDate);
    if (Number.isNaN(parsed.getTime())) return null;
    target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function formatCountdownBadge(dueDate) {
  const days = parseDueDays(dueDate);
  if (days === null) return { label: 'No date', cls: 'badge-idle' };
  if (days < 0) return { label: `${Math.abs(days)}d overdue`, cls: 'badge-blocked' };
  if (days === 0) return { label: 'Today', cls: 'badge-in_review' };
  if (days === 1) return { label: 'Tomorrow', cls: 'badge-in_review' };
  if (days <= 7) return { label: `${days}d left`, cls: 'badge-working' };
  return { label: `${days}d left`, cls: 'badge-idle' };
}

function getEnergyBadgeClass(score) {
  const n = Number(score) || 0;
  if (n >= 4) return 'badge-working';
  if (n === 3) return 'badge-idle';
  return 'badge-in_review';
}

function buildWeeklyDigestMarkdown({ weekStart, digest, energyScore, wins, drainers, nextWeekFocus, projectsById }) {
  const byDomain = digest?.completed_by_domain || {};
  const devCount = Number(byDomain.dev || 0);
  const acadCount = Number(byDomain.academic || 0);
  const lifeCount = Number(byDomain.life || 0);
  const habitDone = Number(digest?.habit_checkins_7d || 0);
  const habitPossible = Number(digest?.habit_possible_7d || 0);
  const habitPct = habitPossible > 0 ? Math.round((habitDone / habitPossible) * 100) : 0;
  const upcoming = Array.isArray(digest?.upcoming_milestones) ? digest.upcoming_milestones : [];

  const lines = [
    `# Weekly Review (${digest?.week_start || weekStart} -> ${digest?.week_end || ''})`,
    '',
    '## Weekly Metrics',
    `- **Completed (7d)**: ${Number(digest?.completed_tasks || 0)} tasks · ${Number(digest?.completed_points || 0)} pts`,
    `- **Balance by Domain**: Dev ${devCount} · Academic ${acadCount} · Life ${lifeCount}`,
    `- **Habit Adherence**: ${habitPct}% (${habitDone}/${habitPossible})`,
    `- **Inbox Remaining**: ${Number(digest?.open_inbox_count || 0)} open`,
    `- **Energy & Focus**: ${energyScore} / 5`,
    '',
    '## Wins & Highlights',
    wins.trim() || '_None recorded_',
    '',
    '## Drainers & Blockers',
    drainers.trim() || '_None recorded_',
    '',
    '## Top 3 Focus for Next Week',
    nextWeekFocus.trim() || '_None recorded_',
  ];

  if (upcoming.length > 0) {
    lines.push('', '## Upcoming Milestones (Next 14 Days)');
    for (const m of upcoming) {
      const proj = projectsById.get(m.project_id);
      const projLabel = proj ? `[${proj.name}] ` : '';
      const due = m.due_date ? ` (${m.due_date})` : '';
      lines.push(`- ${projLabel}${m.title}${due}`);
    }
  }

  return lines.join('\n');
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', 'true');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) {
    throw new Error('Clipboard access unavailable');
  }
}

export async function renderReview(container, ctx = {}) {
  injectReviewFallbackStyles();
  const { api, store, navigate } = ctx;

  let payload;
  try {
    payload = await api.getCurrentReview();
  } catch (err) {
    container.innerHTML = `
      <div class="review-page">
        <div class="card">
          <h2 style="margin-top:0;">Unable to load Weekly Review</h2>
          <p style="color:var(--text-muted);">${escapeHtml(err?.message || 'Unexpected error')}</p>
          <button type="button" class="btn btn-primary" data-action="retry-review">Retry</button>
        </div>
      </div>
    `;
    container.querySelector('[data-action="retry-review"]')?.addEventListener('click', () => {
      renderReview(container, ctx);
    });
    return;
  }

  let projects = Array.isArray(store?.state?.dashboard?.projects)
    ? store.state.dashboard.projects
    : [];
  if (projects.length === 0 && typeof api.getDashboard === 'function') {
    try {
      const dash = await api.getDashboard();
      projects = Array.isArray(dash?.projects) ? dash.projects : [];
    } catch {
      projects = [];
    }
  }
  const projectsById = new Map(projects.map((p) => [p.id, p]));

  const weekStart = payload?.week_start || payload?.digest?.week_start || '';
  const review = payload?.review || null;
  const digest = payload?.digest || {
    week_start: weekStart,
    week_end: weekStart,
    completed_tasks: 0,
    completed_points: 0,
    completed_by_domain: {},
    habit_checkins_7d: 0,
    habit_possible_7d: 0,
    new_module_items_7d: 0,
    open_inbox_count: 0,
    upcoming_milestones: [],
  };
  const history = Array.isArray(payload?.history) ? payload.history : [];

  if (uiState.loadedWeekStart !== weekStart) {
    uiState.loadedWeekStart = weekStart;
    uiState.energyScore = Number(review?.energy_score) || 3;
    uiState.wins = review?.wins || '';
    uiState.drainers = review?.drainers || '';
    uiState.nextWeekFocus = review?.next_week_focus || '';
  }

  const byDomain = digest.completed_by_domain || {};
  const devCount = Number(byDomain.dev || 0);
  const acadCount = Number(byDomain.academic || 0);
  const lifeCount = Number(byDomain.life || 0);

  const habitDone = Number(digest.habit_checkins_7d || 0);
  const habitPossible = Number(digest.habit_possible_7d || 0);
  const habitPct = habitPossible > 0 ? Math.round((habitDone / habitPossible) * 100) : 0;

  const upcomingMilestones = Array.isArray(digest.upcoming_milestones)
    ? digest.upcoming_milestones
    : [];

  const pastReviews = history.filter((item) => item.week_start !== weekStart);

  const energyButtonsHtml = ENERGY_OPTIONS.map((opt) => {
    const active = Number(uiState.energyScore) === opt.score;
    return `
      <button
        type="button"
        class="energy-btn${active ? ' active' : ''}"
        data-action="select-energy"
        data-score="${opt.score}"
        aria-pressed="${active ? 'true' : 'false'}"
      >
        <span class="energy-btn-num">${escapeHtml(opt.label)}</span>
        <span class="energy-btn-hint">${escapeHtml(opt.hint)}</span>
      </button>
    `;
  }).join('');

  const milestonesHtml =
    upcomingMilestones.length === 0
      ? `
        <div class="empty-state" style="padding:20px 16px;">
          <p>No upcoming milestones due in the next 14 days.</p>
        </div>
      `
      : `
        <div class="milestone-strip">
          ${upcomingMilestones
            .map((m) => {
              const proj = projectsById.get(m.project_id) || null;
              const domain = normalizeDomain(proj?.domain);
              const countdown = formatCountdownBadge(m.due_date);
              const slugOrId = proj ? proj.slug || proj.id : '';
              return `
                <div class="milestone-row">
                  <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:4px;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="font-size:0.92rem;word-break:break-word;">${escapeHtml(m.title)}</strong>
                      <span class="badge">${escapeHtml(m.kind || 'milestone')}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--text-muted);">
                      ${
                        proj
                          ? `<a href="#/project/${encodeURIComponent(
                              slugOrId
                            )}" class="domain-pill domain-${escapeHtml(domain)}" data-project-link="${escapeHtml(
                              slugOrId
                            )}">${escapeHtml(proj.name)}</a>`
                          : ''
                      }
                      ${m.due_date ? `<span>Due ${escapeHtml(formatDate(m.due_date))}</span>` : ''}
                    </div>
                  </div>
                  <span class="badge ${escapeHtml(countdown.cls)}">${escapeHtml(countdown.label)}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const historyHtml =
    pastReviews.length === 0
      ? `
        <div class="empty-state" style="padding:20px 16px;">
          <p>No archived weekly reviews yet. Saved reviews from previous weeks will appear here.</p>
        </div>
      `
      : `
        <div class="history-list">
          ${pastReviews
            .map((item) => {
              const score = Number(item.energy_score) || 3;
              return `
                <article class="history-card">
                  <div class="history-card-head">
                    <strong>Week of ${escapeHtml(formatDate(item.week_start))}</strong>
                    <span class="badge ${escapeHtml(getEnergyBadgeClass(score))}">Energy ${score}/5</span>
                  </div>
                  ${
                    item.wins
                      ? `
                        <div>
                          <div class="history-block-label">Wins &amp; Highlights</div>
                          <div class="history-block-text">${escapeHtml(item.wins)}</div>
                        </div>
                      `
                      : ''
                  }
                  ${
                    item.drainers
                      ? `
                        <div>
                          <div class="history-block-label">Drainers &amp; Blockers</div>
                          <div class="history-block-text">${escapeHtml(item.drainers)}</div>
                        </div>
                      `
                      : ''
                  }
                  ${
                    item.next_week_focus
                      ? `
                        <div>
                          <div class="history-block-label">Top 3 Focus</div>
                          <div class="history-block-text">${escapeHtml(item.next_week_focus)}</div>
                        </div>
                      `
                      : ''
                  }
                </article>
              `;
            })
            .join('')}
        </div>
      `;

  container.innerHTML = `
    <div class="review-page">
      <header class="review-header">
        <div>
          <h1 class="review-title">Weekly Review &amp; Life Digest</h1>
          <p class="review-subtitle">
            ${escapeHtml(formatDate(digest.week_start || weekStart))} &rarr; ${escapeHtml(
              formatDate(digest.week_end || weekStart)
            )}
            ${
              review?.updated_at
                ? ` &middot; Last saved ${escapeHtml(formatRelative(review.updated_at))}`
                : ' &middot; Not saved yet this week'
            }
          </p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <a href="#/today" class="btn btn-ghost btn-sm" data-nav-today>&larr; Today</a>
          <button type="button" class="btn btn-secondary btn-sm" id="copy-digest-btn">
            Copy Weekly Digest (Markdown)
          </button>
        </div>
      </header>

      <section class="kpi-strip" aria-label="Weekly Digest Metrics">
        <div class="kpi-card">
          <div class="kpi-label">Completed (7d)</div>
          <div class="kpi-value">${Number(digest.completed_tasks || 0)} tasks &middot; ${Number(
            digest.completed_points || 0
          )} pts</div>
          <div class="kpi-sub">Weekly throughput</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Habit Adherence</div>
          <div class="kpi-value">${habitPct}% (${habitDone}/${habitPossible})</div>
          <div class="kpi-sub">Last 7 days check-ins</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Balance by Domain</div>
          <div class="kpi-value">Dev ${devCount} &middot; Uni ${acadCount} &middot; Life ${lifeCount}</div>
          <div class="kpi-sub">Completed tasks split</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Inbox Remaining</div>
          <div class="kpi-value">${Number(digest.open_inbox_count || 0)} open</div>
          <div class="kpi-sub">${Number(digest.open_inbox_count || 0) === 0 ? 'Inbox zero' : 'Triage on Today view'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Upcoming Deadlines (14d)</div>
          <div class="kpi-value">${upcomingMilestones.length}</div>
          <div class="kpi-sub">Milestones next 2 weeks</div>
        </div>
      </section>

      <div class="review-grid">
        <div class="review-col">
          <section class="card" aria-label="Guided Weekly Reflection">
            <div class="section-head">
              <h2 class="section-title">Guided Weekly Life &amp; Agile Reflection</h2>
              <span class="badge">${escapeHtml(formatDate(digest.week_start || weekStart))} &rarr; ${escapeHtml(
                formatDate(digest.week_end || weekStart)
              )}</span>
            </div>

            <form id="weekly-review-form">
              <div class="field">
                <span class="field-label">Energy &amp; Focus Rating (1&ndash;5)</span>
                <div class="energy-picker" role="group" aria-label="Energy and Focus rating">
                  ${energyButtonsHtml}
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="review-wins">Wins &amp; Highlights</label>
                <textarea
                  id="review-wins"
                  class="textarea"
                  rows="4"
                  placeholder="What went well across work, thesis, and life?"
                >${escapeHtml(uiState.wins)}</textarea>
              </div>

              <div class="field">
                <label class="field-label" for="review-drainers">Drainers &amp; Blockers</label>
                <textarea
                  id="review-drainers"
                  class="textarea"
                  rows="3"
                  placeholder="What slowed you down or drained energy?"
                >${escapeHtml(uiState.drainers)}</textarea>
              </div>

              <div class="field">
                <label class="field-label" for="review-next-focus">Top 3 Focus for Next Week</label>
                <textarea
                  id="review-next-focus"
                  class="textarea"
                  rows="3"
                  placeholder="What will make next week a win?"
                >${escapeHtml(uiState.nextWeekFocus)}</textarea>
              </div>

              <div class="review-actions">
                <button type="button" class="btn btn-secondary" id="copy-digest-inline-btn">
                  Copy Weekly Digest (Markdown)
                </button>
                <button type="submit" class="btn btn-primary" id="save-review-btn">
                  Save Weekly Review
                </button>
              </div>
            </form>
          </section>
        </div>

        <div class="review-col">
          <section class="card" aria-label="Upcoming Milestones Next 14 Days">
            <div class="section-head">
              <h2 class="section-title">Upcoming Milestones (Next 14 Days)</h2>
              <span class="badge">${upcomingMilestones.length}</span>
            </div>
            ${milestonesHtml}
          </section>

          <section class="card" aria-label="Past Weekly Reviews Archive">
            <div class="section-head">
              <h2 class="section-title">Past Weekly Reviews Archive</h2>
              <span class="badge">${pastReviews.length}</span>
            </div>
            ${historyHtml}
          </section>
        </div>
      </div>
    </div>
  `;

  // Navigation links
  container.querySelector('[data-nav-today]')?.addEventListener('click', (e) => {
    if (typeof navigate === 'function') {
      e.preventDefault();
      navigate('#/today');
    }
  });

  container.querySelectorAll('[data-project-link]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (typeof navigate === 'function') {
        e.preventDefault();
        navigate(`#/project/${encodeURIComponent(link.dataset.projectLink)}`);
      }
    });
  });

  // Energy rating buttons
  container.querySelectorAll('[data-action="select-energy"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const score = Number(btn.dataset.score);
      if (!Number.isFinite(score) || score < 1 || score > 5) return;
      uiState.energyScore = score;
      container.querySelectorAll('[data-action="select-energy"]').forEach((el) => {
        const isSelected = Number(el.dataset.score) === score;
        el.classList.toggle('active', isSelected);
        el.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      });
    });
  });

  // Track textarea drafts
  const winsEl = container.querySelector('#review-wins');
  const drainersEl = container.querySelector('#review-drainers');
  const nextFocusEl = container.querySelector('#review-next-focus');

  winsEl?.addEventListener('input', () => {
    uiState.wins = winsEl.value;
  });
  drainersEl?.addEventListener('input', () => {
    uiState.drainers = drainersEl.value;
  });
  nextFocusEl?.addEventListener('input', () => {
    uiState.nextWeekFocus = nextFocusEl.value;
  });

  // Copy Markdown digest handler
  const handleCopyDigest = async () => {
    const md = buildWeeklyDigestMarkdown({
      weekStart,
      digest,
      energyScore: uiState.energyScore,
      wins: winsEl?.value ?? uiState.wins,
      drainers: drainersEl?.value ?? uiState.drainers,
      nextWeekFocus: nextFocusEl?.value ?? uiState.nextWeekFocus,
      projectsById,
    });
    try {
      await copyTextToClipboard(md);
      store?.toast?.('Weekly digest copied to clipboard', 'success');
    } catch (err) {
      store?.toast?.(err?.message || 'Failed to copy digest', 'error');
    }
  };

  container.querySelector('#copy-digest-btn')?.addEventListener('click', handleCopyDigest);
  container.querySelector('#copy-digest-inline-btn')?.addEventListener('click', handleCopyDigest);

  // Save weekly review
  const form = container.querySelector('#weekly-review-form');
  const saveBtn = container.querySelector('#save-review-btn');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (uiState.saving) return;

    uiState.saving = true;
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
    }

    const wins = winsEl?.value ?? uiState.wins;
    const drainers = drainersEl?.value ?? uiState.drainers;
    const nextWeekFocus = nextFocusEl?.value ?? uiState.nextWeekFocus;

    try {
      await api.saveReview({
        week_start: weekStart,
        wins,
        drainers,
        next_week_focus: nextWeekFocus,
        energy_score: uiState.energyScore,
        stats: digest,
      });
      uiState.wins = wins;
      uiState.drainers = drainers;
      uiState.nextWeekFocus = nextWeekFocus;
      store?.toast?.('Weekly review saved', 'success');
      await renderReview(container, ctx);
    } catch (err) {
      store?.toast?.(err?.message || 'Failed to save weekly review', 'error');
    } finally {
      uiState.saving = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Weekly Review';
      }
    }
  });
}
