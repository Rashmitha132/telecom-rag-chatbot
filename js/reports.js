/**
 * js/reports.js
 * -------------
 * Logic for reports.html: list all LDD reports with live progress,
 * create new reports, add/view/delete additional Q&A, generate/preview
 * Excel, and delete reports. All numbers (51/51 etc.) come from
 * /questionnaire/progress — nothing here hardcodes the gate total.
 *
 * NOTE (this revision): "complete" / unlocked no longer means all 51
 * gate questions were answered — it now means an LDD report has been
 * generated at least once for this session (see main.py: /report/generate
 * marks LddReport.status = "completed"). generateExcel() below was
 * changed from a raw navigation into a fetch+blob-download so that,
 * right after a successful generate, we can refresh the reports list
 * and tell the sidebar to re-check unlock status immediately instead
 * of waiting for the next full page load.
 */

const REPORTS_API_BASE = 'http://127.0.0.1:8000';

let allReports = [];
let addQuestionTargetSessionId = null;

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function escapeHtmlR(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : text;
  return div.innerHTML;
}

/**
 * Show a brief toast notification at the bottom-right of the screen.
 * Respects the notifyReportGenerated / notifyReportUpdated settings.
 * @param {string} message   - Text to display
 * @param {'success'|'info'|'error'} type
 */
function showToast(message, type = 'success') {
  // Build or reuse the toast container
  let container = document.getElementById('reports-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'reports-toast-container';
    container.style.cssText = [
      'position:fixed', 'bottom:24px', 'right:24px', 'z-index:99999',
      'display:flex', 'flex-direction:column', 'gap:8px', 'pointer-events:none'
    ].join(';');
    document.body.appendChild(container);
  }

  const colors = { success: '#0a6640', info: '#0057a8', error: '#b91c1c' };
  const icons  = { success: '✓', info: 'ℹ', error: '✕' };
  const bg = colors[type] || colors.info;

  const toast = document.createElement('div');
  toast.style.cssText = [
    `background:${bg}`, 'color:#fff', 'border-radius:8px',
    'padding:10px 18px', 'font-size:14px', 'font-weight:500',
    'box-shadow:0 4px 16px rgba(0,0,0,0.18)',
    'opacity:0', 'transition:opacity 0.25s ease',
    'pointer-events:auto', 'max-width:320px'
  ].join(';');
  toast.textContent = `${icons[type] || ''} ${message}`;
  container.appendChild(toast);

  // Fade in
  requestAnimationFrame(() => { toast.style.opacity = '1'; });

  // Fade out and remove after 3.5s
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}


async function loadReports() {
  const listEl = document.getElementById('reports-list');
  const emptyEl = document.getElementById('reports-empty');
  listEl.innerHTML = '<div class="reports-loading">Loading reports...</div>';
  emptyEl.style.display = 'none';

  let reports = [];
  try {
    const res = await fetch(`${REPORTS_API_BASE}/reports`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    reports = await res.json();
  } catch (err) {
    listEl.innerHTML = `<div class="reports-error">Could not load reports. Make sure the backend (uvicorn main:app) is running.<br>Error: ${err.message}</div>`;
    return;
  }

  const enriched = await Promise.all(reports.map(async (report) => {
    let progress = { answered: 0, total: 51, complete: false };
    let additionalCount = 0;
    try {
      const pRes = await fetch(`${REPORTS_API_BASE}/questionnaire/progress?session_id=${report.session_id}`);
      if (pRes.ok) progress = await pRes.json();
    } catch { /* keep default */ }
    try {
      const aRes = await fetch(`${REPORTS_API_BASE}/questionnaire/additional?session_id=${report.session_id}`);
      if (aRes.ok) {
        const rows = await aRes.json();
        additionalCount = rows.length;
      }
    } catch { /* keep 0 */ }
    return { ...report, progress, additionalCount };
  }));

  allReports = enriched;
  renderReports();
}

function sortReports(reports, sortBy) {
  const copy = [...reports];
  if (sortBy === 'created') {
    copy.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  } else if (sortBy === 'name') {
    copy.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    copy.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  }
  return copy;
}

function renderReports() {
  const listEl = document.getElementById('reports-list');
  const emptyEl = document.getElementById('reports-empty');
  const sortBy = document.getElementById('sort-select').value;

  if (!allReports.length) {
    listEl.innerHTML = '';
    emptyEl.style.display = 'block';
    return;
  }
  emptyEl.style.display = 'none';

  const sorted = sortReports(allReports, sortBy);

  listEl.innerHTML = sorted.map(report => {
    const total = report.progress.total || 0;
    const answered = report.progress.answered || 0;
    const pct = total ? Math.round((answered / total) * 100) : 0;
    const isComplete = !!report.progress.complete;
    const statusLabel = isComplete ? 'Completed' : 'In Progress';
    const statusClass = isComplete ? 'completed' : 'in-progress';
    const sid = report.session_id;
    const safeName = escapeHtmlR(report.name);

    return `
      <div class="report-card">
        <button class="report-menu-btn" onclick="toggleReportMenu(event, '${sid}')">⋮</button>
        <div class="report-menu" id="menu-${sid}">
          <button onclick="deleteReport('${sid}')">Delete Report</button>
        </div>

        <div class="report-card-main">
          <div class="report-card-icon ${statusClass}">${isComplete ? '✅' : '📄'}</div>
          <div class="report-card-info">
            <div class="report-card-name">${safeName}</div>
            <span class="report-status-badge ${statusClass}">${statusLabel}</span>
            <div class="report-card-meta">📅 Created on: ${fmtDateTime(report.created_at)}</div>
            <div class="report-card-meta">🕒 Last updated: ${fmtDateTime(report.updated_at)}</div>
          </div>
        </div>

        <div class="report-card-col">
          <div class="report-col-head">📋 Standard Questionnaire</div>
          <div class="report-col-sub">${total} predefined questions</div>
          <div class="report-progress-numbers">${answered} / ${total}<span>Answered</span></div>
          <div class="report-progress-row">
            <div class="report-progress-bar"><div class="report-progress-fill" style="width:${pct}%"></div></div>
            <div class="report-progress-pct ${isComplete ? 'done' : ''}">${pct}%</div>
          </div>
          ${isComplete
            ? ''
            : `<button class="app-primary-btn small" onclick="continueQuestionnaire('${sid}', '${safeName.replace(/'/g, "\\'")}')">Continue Questionnaire →</button>`}
        </div>

        <div class="report-card-col">
          <div class="report-col-head">❓ Additional Questions</div>
          <div class="report-col-sub">Questions you added and answered</div>
          <div class="report-additional-count">${report.additionalCount}<span>Added</span></div>
          <button class="app-outline-btn small" onclick="openAddQModal('${sid}')">+ Add User Question</button>
          <a class="report-viewall-link" onclick="openViewAllModal('${sid}', '${safeName.replace(/'/g, "\\'")}')">View All (${report.additionalCount})</a>
        </div>

        <div class="report-card-col">
          <div class="report-col-head">⚙️ Report Actions</div>
          <div class="report-col-sub">Edit, preview or generate your LDD report.</div>
          <button class="app-outline-btn small" onclick="continueQuestionnaire('${sid}', '${safeName.replace(/'/g, "\\'")}')">✎ Edit Report</button>
          <button class="app-outline-btn small" onclick="previewReport('${sid}')">👁 Preview Report</button>
          <button class="app-outline-btn small" onclick="generateExcel('${sid}')">⬇ Generate Excel Report</button>
          <button class="app-outline-btn small report-delete-action-btn" onclick="openDeleteReportModal('${sid}', '${safeName.replace(/'/g, "\\'")}')">🗑 Delete Report</button>
        </div>
      </div>`;
  }).join('');
}

function continueQuestionnaire(sessionId, name) {
  NokiaSidebar.setActiveReport(sessionId, name);
  window.location.href = `questionnaire.html?session_id=${encodeURIComponent(sessionId)}`;
}

function getReportParams() {
  if (!window.NokiaSettings) return '';
  const sq = window.NokiaSettings.get('saveQuestionnaireResponses', true);
  const sa = window.NokiaSettings.get('saveAdditionalQA', true);
  const ch = window.NokiaSettings.get('includeChatHistoryInReport', true);
  return `&save_questionnaire=${sq}&save_additional_qa=${sa}&include_chat_history=${ch}`;
}

function previewReport(sessionId) {
  window.open(`${REPORTS_API_BASE}/report/generate?session_id=${sessionId}${getReportParams()}`, '_blank');
}

// Generating a report is now what unlocks AI Chat (see main.py:
// /report/generate marks the report "completed"), so this can no
// longer be a raw navigation — we need to know the request finished
// successfully, then refresh both the reports list and the sidebar's
// lock/unlock state right away instead of waiting for a reload.
async function generateExcel(sessionId) {
  const btn = event?.target;
  const originalText = btn ? btn.textContent : null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Generating...';
  }

  try {
    // Check if this is first-time generate or re-generate (for toast text)
    const existingReport = allReports.find(r => r.session_id === sessionId);
    const isFirstGenerate = !existingReport || existingReport.status !== 'completed';

    const res = await fetch(`${REPORTS_API_BASE}/report/generate?session_id=${sessionId}${getReportParams()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LDD_${sessionId}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);

    // Report now exists → refresh the reports list (status/progress
    // badges) and tell the sidebar to re-check unlock status live,
    // instead of it staying stale until the next full page load.
    await loadReports();
    if (window.NokiaSidebar && typeof window.NokiaSidebar.refreshStatus === 'function') {
      window.NokiaSidebar.refreshStatus();
    }

    // Show toast notification based on settings
    if (window.NokiaSettings) {
      if (isFirstGenerate && window.NokiaSettings.get('notifyReportGenerated', true)) {
        showToast('✅ LDD Report generated and downloaded!', 'success');
      } else if (!isFirstGenerate && window.NokiaSettings.get('notifyReportUpdated', true)) {
        showToast('🔄 LDD Report updated and re-downloaded!', 'success');
      }
    }
  } catch (err) {
    showToast(`Could not generate report: ${err.message}`, 'error');
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}


function toggleReportMenu(event, sessionId) {
  event.stopPropagation();
  document.querySelectorAll('.report-menu.show').forEach(m => {
    if (m.id !== `menu-${sessionId}`) m.classList.remove('show');
  });
  document.getElementById(`menu-${sessionId}`).classList.toggle('show');
}
document.addEventListener('click', () => {
  document.querySelectorAll('.report-menu.show').forEach(m => m.classList.remove('show'));
});

let pendingDeleteSessionId = null;

function openDeleteReportModal(sessionId, reportName) {
  pendingDeleteSessionId = sessionId;
  const msg = document.getElementById('delete-report-message');
  if (msg) {
    const safeDisplay = reportName || 'this report';
    msg.innerHTML = `Are you sure you want to delete <strong>${escapeHtmlR(safeDisplay)}</strong>? This will remove the report from your active workspace list.`;
  }
  document.getElementById('delete-report-modal')?.classList.add('show');
}

function closeDeleteReportModal() {
  pendingDeleteSessionId = null;
  document.getElementById('delete-report-modal')?.classList.remove('show');
}

async function confirmDeleteReportAction() {
  if (!pendingDeleteSessionId) return;
  const sessionId = pendingDeleteSessionId;
  closeDeleteReportModal();

  try {
    const res = await fetch(`${REPORTS_API_BASE}/reports/${sessionId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const active = NokiaSidebar.getActiveReport();
    if (active && active.sessionId === sessionId) NokiaSidebar.clearActiveReport();
    showToast('🗑 Report deleted successfully', 'info');
    await loadReports();
    if (window.NokiaSidebar && typeof window.NokiaSidebar.renderSidebar === 'function') {
      window.NokiaSidebar.renderSidebar('reports');
    }
  } catch (err) {
    showToast(`Could not delete report: ${err.message}`, 'error');
  }
}

async function deleteReport(sessionId) {
  const rep = allReports.find(r => r.session_id === sessionId);
  openDeleteReportModal(sessionId, rep ? rep.name : 'this report');
}

// ---- Create report ----
function initCreateReport() {
  const createBtn = document.getElementById('create-report-btn');
  const topBtn = document.getElementById('create-report-top-btn');
  const topbarBtn = document.getElementById('topbar-generate-btn');
  const input = document.getElementById('report-name-input');

  createBtn.addEventListener('click', createReport);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') createReport(); });

  const focusForm = () => {
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus();
  };
  topBtn.addEventListener('click', focusForm);
  topbarBtn.addEventListener('click', focusForm);
}

async function createReport() {
  const input = document.getElementById('report-name-input');
  const errorEl = document.getElementById('create-report-error');
  const btn = document.getElementById('create-report-btn');
  const name = input.value.trim();

  if (!name) {
    errorEl.textContent = 'Please enter a report name.';
    errorEl.style.display = 'block';
    return;
  }
  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Creating...';

  try {
    const res = await fetch(`${REPORTS_API_BASE}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const report = await res.json();
    input.value = '';
    NokiaSidebar.setActiveReport(report.session_id, report.name);
    await loadReports();
    NokiaSidebar.renderSidebar('reports');
  } catch (err) {
    errorEl.textContent = `Could not create report: ${err.message}`;
    errorEl.style.display = 'block';
  }

  btn.disabled = false;
  btn.textContent = 'Create Report';
}

// ---- Add User Question modal ----
function openAddQModal(sessionId) {
  addQuestionTargetSessionId = sessionId;
  document.getElementById('addq-question-input').value = '';
  document.getElementById('addq-answer-input').value = '';
  document.getElementById('addq-modal').classList.add('show');
}
function closeAddQModal() {
  document.getElementById('addq-modal').classList.remove('show');
  addQuestionTargetSessionId = null;
}
async function submitAddQuestion() {
  const question = document.getElementById('addq-question-input').value.trim();
  const answer = document.getElementById('addq-answer-input').value.trim();
  if (!question || !answer) {
    alert('Please fill in both the question and answer.');
    return;
  }
  const btn = document.getElementById('addq-save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving...';
  try {
    const res = await fetch(`${REPORTS_API_BASE}/questionnaire/additional`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: addQuestionTargetSessionId, question, answer })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    closeAddQModal();
    await loadReports();
  } catch (err) {
    alert(`Could not save question: ${err.message}`);
  }
  btn.disabled = false;
  btn.textContent = 'Save';
}

// ---- View All modal ----
async function openViewAllModal(sessionId, name) {
  document.getElementById('viewall-title').textContent = `Additional Questions — ${name}`;
  document.getElementById('viewall-list').innerHTML = 'Loading...';
  document.getElementById('viewall-modal').classList.add('show');
  try {
    const res = await fetch(`${REPORTS_API_BASE}/questionnaire/additional?session_id=${sessionId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    if (!rows.length) {
      document.getElementById('viewall-list').innerHTML = '<p class="viewall-empty">No additional questions added yet.</p>';
      return;
    }
    document.getElementById('viewall-list').innerHTML = rows.map(r => `
      <div class="viewall-item">
        <div class="viewall-q">Q: ${escapeHtmlR(r.question)}</div>
        <div class="viewall-a">A: ${escapeHtmlR(r.answer)}</div>
      </div>
    `).join('');
  } catch (err) {
    document.getElementById('viewall-list').innerHTML = `<p class="viewall-empty">Could not load: ${err.message}</p>`;
  }
}
function closeViewAllModal() {
  document.getElementById('viewall-modal').classList.remove('show');
}

document.getElementById('sort-select').addEventListener('change', renderReports);
document.getElementById('addq-modal').addEventListener('click', e => { if (e.target.id === 'addq-modal') closeAddQModal(); });
document.getElementById('viewall-modal').addEventListener('click', e => { if (e.target.id === 'viewall-modal') closeViewAllModal(); });

// ---- Init ----
initCreateReport();
loadReports();
NokiaSidebar.renderSidebar('reports');