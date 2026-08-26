/**
 * js/sidebar.js
 * -------------
 * Shared sidebar component used by every page (Dashboard, AI Chat, History,
 * Reports, Settings). Renders into <div id="sidebar-root"></div>.
 *
 * Usage (bottom of each page, after including this script):
 *   NokiaSidebar.renderSidebar('dashboard');   // key from NAV_ITEMS below
 *
 * "Active report" tracking:
 *   The sidebar's lock/unlock card and "New Chat" button both depend on
 *   knowing which report is currently active. That's tracked in
 *   localStorage under ACTIVE_REPORT_KEY as { sessionId, name } — set by
 *   the Reports page when a report is created/opened, and read here.
 *   If no report is active yet, the sidebar shows a neutral
 *   "no active report" state instead of guessing.
 *
 * Footer identity (this revision):
 *   The bottom-of-sidebar name/avatar used to be hardcoded to "Nokia
 *   User" / "N". It now reads from localStorage under PROFILE_STORAGE_KEY
 *   — the SAME key profile.js already saves to (nokia-abc-profile) — and
 *   falls back to "Nokia User" / "N" only if no profile has been saved
 *   yet. Since localStorage doesn't fire a same-tab 'storage' event,
 *   profile.js explicitly calls NokiaSidebar.refreshFooter() right after
 *   saving, so the sidebar updates immediately on the Profile page
 *   itself without needing a reload. A cross-tab 'storage' listener is
 *   also wired up below, so editing the profile in one tab updates the
 *   sidebar in any other open tab too.
 *
 * Status card live-refresh (this revision):
 *   The lock/unlock status card ("X / 51 answered so far") used to be
 *   populated once, in renderSidebar(), and never again — so it went
 *   stale the moment you saved a field on the questionnaire page after
 *   the sidebar had already rendered (e.g. still showing "27 / 51"
 *   after you'd actually saved 31). questionnaire.js already calls
 *   window.NokiaSidebar.refreshStatus() after every successful autosave
 *   and every step save, but that function didn't exist yet, so the
 *   call was silently a no-op. refreshStatus() below re-fetches
 *   progress and re-renders both the status card and the New Chat
 *   button's enabled/disabled state, and is now exported.
 */

const SIDEBAR_API_BASE = 'http://127.0.0.1:8000';
const ACTIVE_REPORT_KEY = 'nokia-abc-active-report';
const PROFILE_STORAGE_KEY = 'nokia-abc-profile'; // must match profile.js exactly

const NAV_ITEMS = [
  { key: 'discovery', label: 'Solutions', href: 'solution-discovery.html', icon: 'compass' },
  { key: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'home' },
  { key: 'chat', label: 'AI Chat', href: 'chatbot.html', icon: 'chat' },
  { key: 'history', label: 'History', href: 'history.html', icon: 'clock' },
  { key: 'reports', label: 'Reports', href: 'reports.html', icon: 'file' },
  { key: 'profile', label: 'Profile', href: 'profile.html', icon: 'user' },
  { key: 'settings', label: 'Settings', href: 'settings.html', icon: 'gear' },
];

const SIDEBAR_ICONS = {
  compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9a1 1 0 0 0 1 1H9.5v-6h5v6H17.5a1 1 0 0 0 1-1v-9"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.5-7 8-7s8 3 8 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
};

function getActiveReport() {
  try {
    return JSON.parse(localStorage.getItem(ACTIVE_REPORT_KEY)) || null;
  } catch {
    return null;
  }
}

function setActiveReport(sessionId, name) {
  localStorage.setItem(ACTIVE_REPORT_KEY, JSON.stringify({ sessionId, name }));
}

function clearActiveReport() {
  localStorage.removeItem(ACTIVE_REPORT_KEY);
}

async function fetchActiveProgress() {
  const active = getActiveReport();
  if (!active) return null;
  try {
    const res = await fetch(`${SIDEBAR_API_BASE}/questionnaire/progress?session_id=${active.sessionId}`);
    if (!res.ok) return null;
    const data = await res.json();
    data._reportName = active.name;
    return data;
  } catch {
    return null;
  }
}

// ---------- Footer identity (reads the same profile localStorage as profile.js) ----------

function getStoredProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function footerInitials(name) {
  if (!name) return 'N';
  const parts = name.trim().split(/\s+/);
  return parts.length > 1
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0][0].toUpperCase();
}

function escapeSidebarText(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : text;
  return div.innerHTML;
}

function footerInnerHtml() {
  const profile = getStoredProfile();
  const name = profile && profile.full_name ? profile.full_name : 'Nokia User';
  const initials = profile && profile.full_name ? footerInitials(profile.full_name) : 'N';
  return `
    <div class="app-footer-avatar">${escapeSidebarText(initials)}</div>
    <div class="app-footer-user">
      <div class="app-footer-name">${escapeSidebarText(name)}</div>
      <div class="app-footer-status"><span class="app-footer-dot"></span>Connected</div>
    </div>`;
}

/**
 * Re-reads the profile from localStorage and updates just the footer,
 * without re-rendering the whole sidebar. Called by profile.js right
 * after a save, so the sidebar name/avatar update immediately on the
 * Profile page itself (same-tab localStorage writes don't fire a
 * 'storage' event, so this can't rely on that alone).
 */
function refreshFooter() {
  const footerEl = document.getElementById('sidebar-footer-inner');
  if (footerEl) footerEl.innerHTML = footerInnerHtml();
}

// Cross-tab: if the profile is edited in another tab, this DOES fire,
// so pick it up here too.
window.addEventListener('storage', (e) => {
  if (e.key === PROFILE_STORAGE_KEY) refreshFooter();
});

function navItemHtml(item, activeKey) {
  const isActive = item.key === activeKey;
  return `
    <a class="app-nav-link ${isActive ? 'active' : ''}" href="${item.href}">
      <span class="app-nav-icon">${SIDEBAR_ICONS[item.icon]}</span>
      <span>${item.label}</span>
    </a>`;
}

function lockCardHtml(progress) {
  if (!progress) {
    return `
      <div class="app-status-card locked">
        <div class="app-status-icon">${SIDEBAR_ICONS.lock}</div>
        <div class="app-status-title">No active report</div>
        <div class="app-status-text">Create or open a report to start the questionnaire.</div>
        <a class="app-status-btn" href="reports.html">Go to Reports</a>
      </div>`;
  }
  const active = getActiveReport();
  if (progress.complete) {
    const chatHref = active && active.sessionId
      ? `chatbot.html?session_id=${encodeURIComponent(active.sessionId)}`
      : 'chatbot.html';
    return `
      <div class="app-status-card unlocked">
        <div class="app-status-icon">${SIDEBAR_ICONS.unlock}</div>
        <div class="app-status-title">🟢 Report generated</div>
        <div class="app-status-text">AI Chat is unlocked for ${escapeSidebarText(progress._reportName || 'active report')}.</div>
        <a class="app-status-btn" href="${chatHref}">Go to AI Chat</a>
      </div>`;
  }
  const questionnaireHref = active && active.sessionId
    ? `questionnaire.html?session_id=${encodeURIComponent(active.sessionId)}`
    : 'reports.html';
  return `
    <div class="app-status-card locked">
      <div class="app-status-icon">${SIDEBAR_ICONS.lock}</div>
      <div class="app-status-title">🔴 Report not generated yet</div>
      <div class="app-status-text">${progress.answered} / ${progress.total} questions answered so far.</div>
      <a class="app-status-btn" href="${questionnaireHref}">Go to Questionnaire</a>
    </div>`;
}

/**
 * Updates just the New Chat button's enabled/disabled state and click
 * handler based on the given progress payload. Shared by renderSidebar()
 * (initial render) and refreshStatus() (live updates) so the button's
 * behavior never drifts out of sync between the two.
 */
function updateNewChatButton(progress, activeKey) {
  const newChatBtn = document.getElementById('sidebar-new-chat-btn');
  if (!newChatBtn) return;

  const active = getActiveReport();

  if (progress && progress.complete) {
    newChatBtn.disabled = false;
    newChatBtn.title = 'Start a fresh conversation';
    newChatBtn.onclick = () => {
      if (activeKey === 'chat' && typeof window.startNewChat === 'function') {
        window.startNewChat();
      } else {
        const targetUrl = active && active.sessionId
          ? `chatbot.html?session_id=${encodeURIComponent(active.sessionId)}`
          : 'chatbot.html';
        window.location.href = targetUrl;
      }
    };
  } else {
    newChatBtn.disabled = true;
    newChatBtn.title = 'Generate report to unlock New Chat';
  }
}

async function renderSidebar(activeKey) {
  const root = document.getElementById('sidebar-root');
  if (!root) return;

  root.innerHTML = `
    <aside class="app-sidebar">
      <div class="app-sidebar-brand">
        <div class="app-sidebar-logo">NOKIA</div>
        <div class="app-sidebar-name">ASSISTANT</div>
      </div>

      <button class="app-sidebar-newchat" id="sidebar-new-chat-btn" disabled>
        ${SIDEBAR_ICONS.plus}<span>New Chat</span>
      </button>

      <nav class="app-sidebar-nav">
        ${NAV_ITEMS.map(item => navItemHtml(item, activeKey)).join('')}
      </nav>

      <div class="app-sidebar-status" id="sidebar-status-card">
        <div class="app-status-card locked">
          <div class="app-status-text">Loading...</div>
        </div>
      </div>

      <div class="app-sidebar-footer" id="sidebar-footer-inner">${footerInnerHtml()}</div>
    </aside>`;

  // Remember which nav key this sidebar was rendered with, so a later
  // refreshStatus() call (which takes no arguments — see questionnaire.js)
  // can still wire the New Chat button's click behavior correctly.
  root.dataset.activeKey = activeKey || '';

  const progress = await fetchActiveProgress();
  const statusEl = document.getElementById('sidebar-status-card');
  if (statusEl) statusEl.innerHTML = lockCardHtml(progress);

  updateNewChatButton(progress, activeKey);
}

/**
 * Re-fetches progress for the active report and re-renders just the
 * status card + New Chat button, without touching the rest of the
 * sidebar. This is what questionnaire.js calls after every autosave
 * and every step save (see refreshProgress() in js/questionnaire.js) —
 * previously this function didn't exist, so those calls were silent
 * no-ops and the sidebar's "X / 51 answered so far" card only ever
 * reflected whatever was true at the moment the page first loaded.
 */
async function refreshStatus() {
  const root = document.getElementById('sidebar-root');
  if (!root) return; // sidebar not mounted on this page

  const activeKey = root.dataset.activeKey || '';
  const progress = await fetchActiveProgress();

  const statusEl = document.getElementById('sidebar-status-card');
  if (statusEl) statusEl.innerHTML = lockCardHtml(progress);

  updateNewChatButton(progress, activeKey);
}

window.NokiaSidebar = {
  renderSidebar,
  getActiveReport,
  setActiveReport,
  clearActiveReport,
  fetchActiveProgress,
  refreshFooter,
  refreshStatus,
};