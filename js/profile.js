/**
 * js/profile.js
 * -------------
 * Powers profile.html. Pure frontend, no backend required to load the
 * page itself. Identity/role fields are stored in this browser's
 * localStorage under PROFILE_DATA_KEY -- nothing is pre-filled or
 * invented.
 *
 * "Current LDD Workspace" reuses the SAME real functions sidebar.js
 * already uses on every page (NokiaSidebar.getActiveReport() and
 * NokiaSidebar.fetchActiveProgress()), so it shows genuinely accurate
 * data -- and degrades the same honest way the sidebar itself does if
 * the backend isn't running.
 *
 * SIDEBAR SYNC (this revision): saveProfile() and confirmSignOut() now
 * also call NokiaSidebar.refreshFooter() right after writing to
 * localStorage, so the sidebar's name/avatar (shared across every page)
 * update immediately here too, without needing a page reload. sidebar.js
 * reads from this exact same PROFILE_DATA_KEY on every other page, so
 * navigating away already picks up the change automatically -- this
 * call is only needed for the Profile page's OWN sidebar instance, since
 * it was already rendered before this save happened.
 */

const PROFILE_DATA_KEY = 'nokia-abc-profile'; // same string sidebar.js reads, different var name to avoid a global-scope const collision
const CHAT_HISTORY_KEY = 'nokia-abc-chat-history';
const REPORTS_API_BASE = 'http://127.0.0.1:8000'; // same backend reports.js already talks to

let currentProfile = null;

function loadProfileFromStorage() {
  try {
    const raw = localStorage.getItem(PROFILE_DATA_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveProfileToStorage(profile) {
  localStorage.setItem(PROFILE_DATA_KEY, JSON.stringify(profile));
}

function initialsFrom(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return parts.length > 1
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0][0].toUpperCase();
}

function fmtDate(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

function getRealConversationCount() {
  try {
    const chats = JSON.parse(localStorage.getItem(CHAT_HISTORY_KEY)) || [];
    return chats.length;
  } catch {
    return 0;
  }
}

async function getReportsStats() {
  try {
    const res = await fetch(`${REPORTS_API_BASE}/reports`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reports = await res.json();

    const progresses = await Promise.all(reports.map(async (r) => {
      try {
        const pRes = await fetch(`${REPORTS_API_BASE}/questionnaire/progress?session_id=${r.session_id}`);
        if (!pRes.ok) return { complete: false };
        return await pRes.json();
      } catch {
        return { complete: false };
      }
    }));

    const completed = progresses.filter(p => p.complete).length;
    return { total: reports.length, completed };
  } catch {
    return null; // backend unreachable -- show "—", never a fake number
  }
}

// ---------- Identity + Personal Information form ----------

function loadProfile() {
  let profile = loadProfileFromStorage();
  if (!profile) {
    profile = {
      full_name: '',
      email: '',
      role: '',
      member_since: new Date().toISOString(),
    };
    saveProfileToStorage(profile);
  }
  currentProfile = profile;
  renderIdentity(profile);
  fillFormFromProfile(profile);
  renderAccountInfo(profile);
  renderWorkspace();
}

function renderIdentity(data) {
  document.getElementById('profile-avatar').textContent = data.full_name ? initialsFrom(data.full_name) : '?';
  document.getElementById('profile-name').textContent = data.full_name || 'Add your name';
  document.getElementById('profile-email').textContent = data.email || 'Add your email';
}

function fillFormFromProfile(data) {
  document.getElementById('pf-full-name').value = data.full_name || '';
  document.getElementById('pf-email').value = data.email || '';
  document.getElementById('pf-role').value = data.role || '';
}

async function renderAccountInfo(data) {
  const rows = document.getElementById('account-info-rows');
  rows.innerHTML = `
    <div class="info-row">
      <span class="info-row-label">🟢 Account Status</span>
      <span class="info-row-value active-dot"><span class="dot"></span>Active</span>
    </div>
    <div class="info-row">
      <span class="info-row-label">📅 Member Since</span>
      <span class="info-row-value">${fmtDate(data.member_since)}</span>
    </div>
    <div class="info-row">
      <span class="info-row-label">📄 Reports Created</span>
      <span class="info-row-value" id="reports-created-value">Loading...</span>
    </div>
    <div class="info-row">
      <span class="info-row-label">💬 Saved Conversations</span>
      <span class="info-row-value">${getRealConversationCount()}</span>
    </div>
    <div class="info-row">
      <span class="info-row-label">✅ Completed Questionnaires</span>
      <span class="info-row-value" id="completed-q-value">Loading...</span>
    </div>
  `;

  const stats = await getReportsStats();
  const reportsEl = document.getElementById('reports-created-value');
  const completedEl = document.getElementById('completed-q-value');
  if (reportsEl) reportsEl.textContent = stats === null ? '—' : stats.total;
  if (completedEl) completedEl.textContent = stats === null ? '—' : stats.completed;
}

// ---------- Current LDD Workspace (real, via existing sidebar functions) ----------

async function renderWorkspace() {
  const container = document.getElementById('workspace-content');
  const active = NokiaSidebar.getActiveReport();

  if (!active) {
    container.innerHTML = `<div class="workspace-empty">No active report. <a href="reports.html" style="color:var(--nokia-blue); font-weight:600;">Go to Reports</a> to create or open one.</div>`;
    return;
  }

  container.innerHTML = `<div class="workspace-empty">Loading workspace status...</div>`;
  const progress = await NokiaSidebar.fetchActiveProgress();

  if (!progress) {
    container.innerHTML = `
      <div class="workspace-empty">
        Active report: <strong>${active.name}</strong> — could not reach the backend to load progress right now.
      </div>`;
    return;
  }

  const pct = progress.total ? Math.round((progress.answered / progress.total) * 100) : 0;
  const locked = !progress.complete;

  container.innerHTML = `
    <div class="workspace-grid">
      <div>
        <div class="ws-label">Active LDD Report</div>
        <div class="ws-value">${active.name}</div>
      </div>
      <div>
        <div class="ws-label">Questionnaire Progress &nbsp; ${progress.answered} / ${progress.total}</div>
        <div class="ws-progress-bar"><div class="ws-progress-fill" style="width:${pct}%"></div></div>
      </div>
      <div>
        <div class="ws-label">AI Chat</div>
        <span class="ws-lock-badge ${locked ? 'locked' : 'unlocked'}">${locked ? 'Locked' : 'Unlocked'}</span>
      </div>
      <div>
        <a class="ws-open-btn" href="reports.html">Open Report →</a>
      </div>
    </div>
  `;
}

// ---------- Validation ----------

function isValidEmail(value) {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value);
}

function attachFieldValidation() {
  const nameInput = document.getElementById('pf-full-name');
  nameInput.addEventListener('input', () => {
    const cleaned = nameInput.value.replace(/[^A-Za-z\s]/g, '');
    if (cleaned !== nameInput.value) nameInput.value = cleaned;
    nameInput.classList.remove('invalid');
    document.getElementById('err-full-name').classList.remove('show');
  });

  const emailInput = document.getElementById('pf-email');
  emailInput.addEventListener('input', () => {
    const cleaned = emailInput.value.replace(/[^A-Za-z0-9._%+@-]/g, '');
    if (cleaned !== emailInput.value) emailInput.value = cleaned;
    emailInput.classList.remove('invalid');
    document.getElementById('err-email').classList.remove('show');
  });
}

function validateForm() {
  let valid = true;
  const nameInput = document.getElementById('pf-full-name');
  const emailInput = document.getElementById('pf-email');

  if (!nameInput.value.trim() || !/^[A-Za-z\s]+$/.test(nameInput.value)) {
    nameInput.classList.add('invalid');
    document.getElementById('err-full-name').classList.add('show');
    valid = false;
  }
  if (!isValidEmail(emailInput.value.trim())) {
    emailInput.classList.add('invalid');
    document.getElementById('err-email').classList.add('show');
    valid = false;
  }
  return valid;
}

function saveProfile() {
  if (!validateForm()) return;

  const updated = {
    ...currentProfile,
    full_name: document.getElementById('pf-full-name').value.trim(),
    email: document.getElementById('pf-email').value.trim(),
    role: document.getElementById('pf-role').value,
  };

  currentProfile = updated;
  saveProfileToStorage(updated);
  renderIdentity(updated);
  renderAccountInfo(updated);

  // Sidebar footer is a separate DOM tree (rendered by sidebar.js into
  // #sidebar-root) and won't pick up this localStorage write on its own
  // within the same tab/page -- ask it to re-read and update itself.
  if (window.NokiaSidebar && typeof NokiaSidebar.refreshFooter === 'function') {
    NokiaSidebar.refreshFooter();
  }

  const note = document.getElementById('pform-saved-note');
  note.classList.add('show');
  setTimeout(() => note.classList.remove('show'), 2000);
}

// ---------- Account actions ----------

function openSignOutModal() {
  document.getElementById('signout-modal').classList.add('show');
}
function closeSignOutModal() {
  document.getElementById('signout-modal').classList.remove('show');
}
function confirmSignOut() {
  localStorage.removeItem(PROFILE_DATA_KEY);
  closeSignOutModal();
  loadProfile();
  // Profile was just cleared back to defaults -- reflect that in the
  // sidebar footer immediately too (falls back to "Nokia User" / "N").
  if (window.NokiaSidebar && typeof NokiaSidebar.refreshFooter === 'function') {
    NokiaSidebar.refreshFooter();
  }
}

function toggleChangePasswordNote() {
  const note = document.getElementById('change-password-note');
  note.style.display = note.style.display === 'none' ? 'block' : 'none';
}

document.addEventListener('DOMContentLoaded', () => {
  loadProfile();
  attachFieldValidation();

  document.getElementById('save-profile-btn').addEventListener('click', saveProfile);
  document.getElementById('scroll-to-edit-btn').addEventListener('click', () => {
    document.getElementById('pf-full-name').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('pf-full-name').focus();
  });
  document.getElementById('change-password-row').addEventListener('click', toggleChangePasswordNote);
  document.getElementById('sign-out-row').addEventListener('click', openSignOutModal);

  document.getElementById('signout-modal').addEventListener('click', e => {
    if (e.target.id === 'signout-modal') closeSignOutModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSignOutModal();
  });
});