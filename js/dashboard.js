/**
 * js/dashboard.js
 * ---------------
 * Logic for dashboard.html. Operates on the single "active report"
 * tracked in localStorage by sidebar.js (NokiaSidebar.getActiveReport()).
 * If no report is active yet, shows a neutral empty state (dashes,
 * disabled actions) instead of guessing which report to show.
 *
 * NOTE on "last question answered": /questionnaire/progress only returns
 * the raw field name (e.g. "svc_ntp2"), not a human label — there is no
 * label-lookup endpoint on the backend. humanizeFieldName() below is a
 * best-effort approximation (underscores -> spaces, title case), not a
 * real label. If a real label is needed later, that requires a small
 * backend addition (a field_name -> label map exposed via an endpoint).
 *
 * This version writes into the STATIC markup already present in
 * dashboard.html (stat-standard, info-last-saved, status-total, the
 * "addq-*" modal, etc.) instead of replacing a container — dashboard.html
 * has no #dashboard-body element, so it updates elements in place.
 */

const DASH_API_BASE = 'http://127.0.0.1:8000';
const DASH_GATE_FALLBACK_TOTAL = 51; // finalized gate count; used only until /questionnaire/progress responds
let dashAddQuestionSessionId = null;
let dashActiveReport = null; // { session_id, name, updated_at, ... } once loaded

function humanizeFieldName(name) {
  if (!name) return '—';
  return name
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function escapeHtmlD(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : text;
  return div.innerHTML;
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function renderEmptyState() {
  dashActiveReport = null;

  setText('stat-standard', '—');
  setText('stat-pct-standard', '0%');
  const fill = document.getElementById('stat-progress-standard');
  if (fill) fill.style.width = '0%';

  setText('stat-saved', '—');
  setText('stat-ai', 'Locked');
  setText('stat-ai-total', String(DASH_GATE_FALLBACK_TOTAL));
  setText('stat-additional', '—');

  setText('info-last-saved', '—');
  setText('info-last-question', '—');

  setText('status-standard', `— / ${DASH_GATE_FALLBACK_TOTAL}`);
  setText('status-additional', '—');
  setText('status-total', '—');
  setText('status-updated', '—');
  setText('status-file', '—');

  setText('checklist-standard-total', String(DASH_GATE_FALLBACK_TOTAL));
  setText('unlock-total', String(DASH_GATE_FALLBACK_TOTAL));

  const continueBtn = document.getElementById('continue-questionnaire-btn');
  if (continueBtn) {
    continueBtn.textContent = '+ Create New LDD Report';
    continueBtn.onclick = () => { window.location.href = 'reports.html'; };
  }

  const addQBtn = document.getElementById('add-question-btn');
  if (addQBtn) addQBtn.disabled = true;
}

async function loadDashboard() {
  const active = NokiaSidebar.getActiveReport();
  if (!active) {
    renderEmptyState();
    return;
  }

  let report = null;
  let progress = { answered: 0, total: DASH_GATE_FALLBACK_TOTAL, complete: false, last_field: null, last_saved_at: null };
  let additionalCount = 0;

  try {
    const rRes = await fetch(`${DASH_API_BASE}/reports/${active.sessionId}`);
    if (rRes.ok) {
      const data = await rRes.json();
      if (!data.error) report = data;
    }
  } catch { /* keep null */ }

  if (!report) {
    renderEmptyState();
    return;
  }

  try {
    const pRes = await fetch(`${DASH_API_BASE}/questionnaire/progress?session_id=${active.sessionId}`);
    if (pRes.ok) progress = await pRes.json();
  } catch { /* keep default */ }

  let additionalRows = [];
  try {
    const aRes = await fetch(`${DASH_API_BASE}/questionnaire/additional?session_id=${active.sessionId}`);
    if (aRes.ok) additionalRows = await aRes.json();
    additionalCount = additionalRows.length;
  } catch { /* keep 0 */ }

  renderDashboard(report, progress, additionalCount);
}

function renderDashboard(report, progress, additionalCount) {
  dashActiveReport = report;

  const total = progress.total || DASH_GATE_FALLBACK_TOTAL;
  const answered = progress.answered || 0;
  const pct = total ? Math.round((answered / total) * 100) : 0;
  const isComplete = !!progress.complete;
  const totalResponses = answered + additionalCount;
  const lastSaved = progress.last_saved_at || report.updated_at;

  // --- Stats grid ---
  setText('stat-standard', `${answered} / ${total}`);
  setText('stat-pct-standard', `${pct}%`);
  const fill = document.getElementById('stat-progress-standard');
  if (fill) fill.style.width = `${pct}%`;

  setText('stat-saved', String(answered));

  const aiStatEl = document.getElementById('stat-ai');
  if (aiStatEl) {
    aiStatEl.textContent = isComplete ? 'Unlocked' : 'Locked';
    aiStatEl.classList.toggle('stat-locked', !isComplete);
  }
  setText('stat-ai-total', String(total));

  setText('stat-additional', String(additionalCount));

  // --- Continue Questionnaire card ---
  setText('info-last-saved', fmtDateTime(lastSaved));
  setText('info-last-question', humanizeFieldName(progress.last_field));

  const continueBtn = document.getElementById('continue-questionnaire-btn');
  if (continueBtn) {
    if (isComplete) {
      continueBtn.textContent = 'Go to AI Chat →';
      continueBtn.onclick = () => { window.location.href = 'chatbot.html'; };
    } else {
      continueBtn.textContent = 'Continue Questionnaire →';
      continueBtn.onclick = () => continueQuestionnaireD(report.session_id, report.name);
    }
  }

  // --- LDD Report Status card ---
  setText('status-standard', `${answered} / ${total}`);
  setText('status-additional', String(additionalCount));
  setText('status-total', String(totalResponses));
  setText('status-updated', fmtDateTime(report.updated_at));

  const fileEl = document.getElementById('status-file');
  if (fileEl) {
    fileEl.textContent = `LDD_${report.name}.xlsx`;
    fileEl.onclick = () => previewReportD(report.session_id);
  }

  // --- About Your LDD Report checklist ---
  setText('checklist-standard-total', String(total));

  // --- Action buttons ---
  const editBtn = document.getElementById('edit-report-btn');
  if (editBtn) editBtn.onclick = () => continueQuestionnaireD(report.session_id, report.name);

  const previewBtn = document.getElementById('preview-report-btn');
  if (previewBtn) previewBtn.onclick = () => previewReportD(report.session_id);

  const generateBtn = document.getElementById('generate-excel-btn');
  if (generateBtn) {
    generateBtn.onclick = () => {
      window.open(`${DASH_API_BASE}/report/generate?session_id=${report.session_id}${getDashReportParams()}`, '_blank');
    };
  }

  // --- Unlock AI Chat banner ---
  const unlockHeading = document.querySelector('.unlock-section h3');
  if (unlockHeading) {
    if (isComplete) {
      unlockHeading.textContent = 'AI Chat is unlocked!';
    } else {
      unlockHeading.innerHTML = `Complete all <span id="unlock-total">${total}</span> standard questions to unlock AI Chat.`;
    }
  }

  const addQBtn = document.getElementById('add-question-btn');
  if (addQBtn) {
    addQBtn.disabled = false;
    addQBtn.onclick = () => openDashAddQModal(report.session_id);
  }
}

function continueQuestionnaireD(sessionId, name) {
  NokiaSidebar.setActiveReport(sessionId, name);
  // Route to the dedicated questionnaire page. Because
  // /questionnaire/next resumes automatically server-side
  // (fetch_latest_answers), landing here always picks up exactly where
  // the user left off — no extra state needs to be passed.
  window.location.href = `questionnaire.html?session_id=${encodeURIComponent(sessionId)}`;
}

function getDashReportParams() {
  if (!window.NokiaSettings) return '';
  const sq = window.NokiaSettings.get('saveQuestionnaireResponses', true);
  const sa = window.NokiaSettings.get('saveAdditionalQA', true);
  const ch = window.NokiaSettings.get('includeChatHistoryInReport', true);
  return `&save_questionnaire=${sq}&save_additional_qa=${sa}&include_chat_history=${ch}`;
}

function previewReportD(sessionId) {
  window.open(`${DASH_API_BASE}/report/generate?session_id=${sessionId}${getDashReportParams()}`, '_blank');
}

// ---- Add User Question modal (ids match dashboard.html: "addq-*") ----
function openDashAddQModal(sessionId) {
  dashAddQuestionSessionId = sessionId;
  document.getElementById('addq-question-input').value = '';
  document.getElementById('addq-answer-input').value = '';
  document.getElementById('addq-modal').classList.add('show');
}

function closeDashboardAddQModal() {
  document.getElementById('addq-modal').classList.remove('show');
  dashAddQuestionSessionId = null;
}

async function submitDashboardAddQuestion() {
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
    const res = await fetch(`${DASH_API_BASE}/questionnaire/additional`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: dashAddQuestionSessionId, question, answer })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    closeDashboardAddQModal();
    await loadDashboard();
  } catch (err) {
    alert(`Could not save question: ${err.message}`);
  }
  btn.disabled = false;
  btn.textContent = 'Save';
}

// Close modal when clicking the dark overlay outside the card
document.getElementById('addq-modal').addEventListener('click', e => {
  if (e.target.id === 'addq-modal') closeDashboardAddQModal();
});

document.getElementById('topbar-generate-btn').addEventListener('click', () => {
  window.location.href = 'reports.html';
});
document.getElementById('create-report-top-btn').addEventListener('click', () => {
  window.location.href = 'reports.html';
});

// ---- Init ----
loadDashboard();
NokiaSidebar.renderSidebar('dashboard');