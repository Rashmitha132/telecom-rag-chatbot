/**
 * js/chatbot.js
 * -------------
 * Drives chatbot.html (AI Chat page) connected to centralized NokiaSettings.
 *
 * Key behaviour:
 *  - AI Chat is gated per report.
 *  - Uses active settings (AI model, temperature, response style, knowledge sources)
 *    when sending requests to POST /chat.
 *  - Dynamically shows/hides suggested questions, report context chip, and timestamps
 *    based on NokiaSettings.
 *  - Enter key behavior follows enterKeyToSend setting.
 *  - Syncs live without page refresh on settings updates.
 */

const CHAT_API_BASE = 'http://127.0.0.1:8000';
const REPORTS_URL = `${CHAT_API_BASE}/reports`;
const PROGRESS_URL = `${CHAT_API_BASE}/questionnaire/progress`;
const ADDITIONAL_URL = `${CHAT_API_BASE}/questionnaire/additional`;
const CHAT_URL = `${CHAT_API_BASE}/chat`;

const CHAT_HISTORY_PREFIX = 'nokia-abc-chat-history-'; // + session_id, per report

const DEFAULT_SUGGESTED_QUESTIONS = [
  'What is the difference between MT, SAF and FAF?',
  'Calculate UE requirements for my 3-site setup.',
  'What are the FAF prerequisites?',
  'Explain the 5G SA testing setup used in this project.'
];

let allReports = [];
let selectedReport = null;   // { session_id, name, ... }
let currentProgress = null;  // { answered, total, complete }
let isSending = false;

// ---------- Bootstrapping ----------

document.addEventListener('DOMContentLoaded', async () => {
  if (window.NokiaSidebar) {
    await window.NokiaSidebar.renderSidebar('chat');
  }
  wireStaticControls();
  applyChatSettings();

  if (window.NokiaSettings) {
    window.NokiaSettings.onChange(applyChatSettings);
  }

  await loadReportsAndInit();
});

function applyChatSettings() {
  if (!window.NokiaSettings) return;

  // 1. Suggested questions visibility
  const showSuggestions = window.NokiaSettings.get('showSuggestedQuestions', true);
  const suggestionsCard = document.getElementById('suggested-questions-card');
  if (suggestionsCard) {
    suggestionsCard.style.display = showSuggestions ? 'block' : 'none';
  }

  // 2. Report context chip visibility
  const showContext = window.NokiaSettings.get('showReportContext', true);
  const chip = document.getElementById('active-report-chip');
  if (chip && currentProgress && currentProgress.complete) {
    chip.style.display = showContext ? 'flex' : 'none';
  }

  // 3. Timestamps visibility
  const showTimes = window.NokiaSettings.get('showTimestamps', true);
  const messagesEl = document.getElementById('messages');
  if (messagesEl) {
    messagesEl.classList.toggle('hide-timestamps', !showTimes);
  }

  // 4. Update intro message model name if present
  const introModelName = document.getElementById('chat-intro-model-name');
  if (introModelName) {
    introModelName.textContent = window.NokiaSettings.get('aiModel', 'Llama 3.2');
  }
}

function wireStaticControls() {
  document.getElementById('go-to-questionnaire-btn')?.addEventListener('click', goToQuestionnaire);
  document.getElementById('locked-go-questionnaire-btn')?.addEventListener('click', goToQuestionnaire);
  document.getElementById('topbar-generate-btn')?.addEventListener('click', () => {
    window.location.href = 'reports.html';
  });
  document.getElementById('report-context-btn')?.addEventListener('click', toggleReportContextPanel);
  document.getElementById('view-more-suggestions')?.addEventListener('click', () => {
    window.location.href = 'reports.html';
  });

  const reportSelectLocked = document.getElementById('report-select-locked');
  reportSelectLocked?.addEventListener('change', (e) => onReportPicked(e.target.value));

  const reportSelectUnlocked = document.getElementById('report-select-unlocked');
  reportSelectUnlocked?.addEventListener('change', (e) => onReportPicked(e.target.value));

  document.getElementById('new-chat-report-btn')?.addEventListener('click', () => {
    window.startNewChat();
  });

  const textarea = document.getElementById('user-input');
  if (textarea) {
    textarea.addEventListener('input', () => autoResize(textarea));
    textarea.addEventListener('keydown', (e) => {
      const enterToSend = window.NokiaSettings ? window.NokiaSettings.get('enterKeyToSend', true) : true;
      if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
  }
  document.getElementById('send-btn')?.addEventListener('click', sendMessage);

  document.addEventListener('click', (e) => {
    const panel = document.getElementById('report-context-panel');
    const btn = document.getElementById('report-context-btn');
    if (!panel || !btn) return;
    if (!panel.contains(e.target) && e.target !== btn) panel.classList.remove('show');
  });
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 130) + 'px';
}

// ---------- Loading reports & choosing the active one ----------

async function loadReportsAndInit() {
  showOnly('loading');

  try {
    const res = await fetch(REPORTS_URL, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    allReports = Array.isArray(data) ? data : (data.reports || []);
  } catch (err) {
    console.error('Failed to load reports:', err.message);
    allReports = [];
  }

  if (!allReports.length) {
    showOnly('no-report');
    return;
  }

  populateReportDropdown();

  const params = new URLSearchParams(window.location.search);
  const urlSessionId = params.get('session_id');

  const active = window.NokiaSidebar ? window.NokiaSidebar.getActiveReport() : null;
  let initial = null;
  if (urlSessionId) {
    initial = allReports.find(r => r.session_id === urlSessionId) || null;
  }
  if (!initial && active) {
    initial = allReports.find(r => r.session_id === active.sessionId) || null;
  }
  if (!initial) initial = allReports[0];

  await onReportPicked(initial.session_id);
}

function populateReportDropdown() {
  const optionsHtml = allReports.map(r =>
    `<option value="${escapeAttr(r.session_id)}">${escapeHtml(r.name || 'Untitled Report')}</option>`
  ).join('');

  ['report-select-locked', 'report-select-unlocked'].forEach(id => {
    const select = document.getElementById(id);
    if (select) select.innerHTML = optionsHtml;
  });
}

async function onReportPicked(sessionId) {
  const report = allReports.find(r => r.session_id === sessionId);
  if (!report) return;

  selectedReport = report;

  ['report-select-locked', 'report-select-unlocked'].forEach(id => {
    const select = document.getElementById(id);
    if (select && select.value !== sessionId) select.value = sessionId;
  });

  if (window.NokiaSidebar) {
    window.NokiaSidebar.setActiveReport(report.session_id, report.name);
  }

  await refreshProgressAndRender();
}

// ---------- Progress fetching & view switching ----------

async function refreshProgressAndRender() {
  if (!selectedReport) return;
  showOnly('loading');

  try {
    const res = await fetch(`${PROGRESS_URL}?session_id=${encodeURIComponent(selectedReport.session_id)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    currentProgress = await res.json();
  } catch (err) {
    console.error('Failed to load progress:', err.message);
    currentProgress = { answered: 0, total: 51, complete: false };
  }

  updateGateNumbers(currentProgress.total || 51);

  if (currentProgress.complete) {
    await renderUnlocked();
  } else {
    renderLocked();
  }
  applyChatSettings();
}

function updateGateNumbers(total) {
  document.querySelectorAll('.gate-total').forEach(el => { el.textContent = total; });
  const inline = document.getElementById('gate-total-inline');
  if (inline) inline.textContent = total;
}

function showOnly(which) {
  const map = {
    locked: 'locked-view',
    unlocked: 'unlocked-view',
    'no-report': 'no-report-view',
    loading: 'chat-loading-view'
  };
  Object.entries(map).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = key === which ? (key === 'loading' || key === 'no-report' ? 'flex' : 'grid') : 'none';
  });

  const showContext = window.NokiaSettings ? window.NokiaSettings.get('showReportContext', true) : true;
  const chip = document.getElementById('active-report-chip');
  if (chip) chip.style.display = (which === 'unlocked' && showContext) ? 'flex' : 'none';
}

// ---------- Locked view ----------

function renderLocked() {
  showOnly('locked');

  const badge = document.getElementById('chat-lock-badge');
  if (badge) { badge.textContent = 'Locked'; badge.classList.remove('unlocked'); }

  const sub = document.getElementById('chat-page-sub');
  if (sub) {
    sub.textContent = `Ask questions based on your LDD report data. AI Chat is unlocked once your LDD report is generated.`;
  }

  const answered = currentProgress.answered || 0;
  const answeredEl = document.getElementById('locked-answered-count');
  if (answeredEl) answeredEl.textContent = answered;

  const statusBadge = document.getElementById('report-status-badge');
  if (statusBadge) {
    statusBadge.className = 'report-status-badge not-generated';
    statusBadge.innerHTML = '<span class="status-dot">🔴</span><span class="status-text">Report not generated yet</span>';
  }

  const copy = document.getElementById('locked-panel-copy');
  if (copy) {
    copy.textContent = `Generate your LDD Report to unlock AI Chat for ${selectedReport?.name || 'this session'}.`;
  }
}

function goToQuestionnaire() {
  if (!selectedReport) { window.location.href = 'reports.html'; return; }
  window.location.href = `questionnaire.html?session_id=${encodeURIComponent(selectedReport.session_id)}`;
}

// ---------- Unlocked view ----------

async function renderUnlocked() {
  showOnly('unlocked');

  const badge = document.getElementById('chat-lock-badge');
  if (badge) { badge.textContent = 'AI Chat Unlocked'; badge.classList.add('unlocked'); }

  const sub = document.getElementById('chat-page-sub');
  if (sub) sub.textContent = `Ask questions based on ${selectedReport?.name || 'your LDD report'}. AI Chat is active.`;

  const nameEl = document.getElementById('active-report-name');
  if (nameEl) nameEl.textContent = selectedReport?.name || 'Untitled Report';

  const answeredEl = document.getElementById('unlocked-answered-count');
  if (answeredEl) answeredEl.textContent = currentProgress?.answered || 0;

  const lastUpdatedEl = document.getElementById('last-updated-text');
  if (lastUpdatedEl) {
    lastUpdatedEl.textContent = selectedReport?.updated_at
      ? new Date(selectedReport.updated_at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '—';
  }

  await loadAdditionalQaCount();
  renderSuggestedQuestions();
  loadChatHistory();
}

async function loadAdditionalQaCount() {
  const el = document.getElementById('additional-qa-count');
  if (!el || !selectedReport) return;
  try {
    const res = await fetch(`${ADDITIONAL_URL}?session_id=${encodeURIComponent(selectedReport.session_id)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const count = Array.isArray(data) ? data.length : (data.items || []).length;
    el.textContent = `${count} Additional Q&A`;
  } catch (err) {
    console.error('Failed to load additional Q&A count:', err.message);
    el.textContent = 'Additional Q&A';
  }
}

function renderSuggestedQuestions() {
  const list = document.getElementById('suggested-list');
  if (!list) return;
  list.innerHTML = DEFAULT_SUGGESTED_QUESTIONS.map(q => `
    <div class="suggested-item" data-question="${escapeAttr(q)}">
      <span>${escapeHtml(q)}</span>
      <span class="arrow">→</span>
    </div>
  `).join('');

  list.querySelectorAll('.suggested-item').forEach(item => {
    item.addEventListener('click', () => {
      const q = item.getAttribute('data-question');
      const input = document.getElementById('user-input');
      if (input) {
        input.value = q;
        autoResize(input);
      }
      sendMessage();
    });
  });
}

function toggleReportContextPanel() {
  document.getElementById('report-context-panel')?.classList.toggle('show');
}

// ---------- Chat history & New Chat ----------

function historyKey() {
  return CHAT_HISTORY_PREFIX + (selectedReport ? selectedReport.session_id : 'unknown');
}

window.startNewChat = function() {
  if (!selectedReport) return;
  localStorage.removeItem(historyKey());
  const msgs = document.getElementById('messages');
  if (msgs) msgs.innerHTML = '';
  renderIntroMessage();
  const input = document.getElementById('user-input');
  if (input) input.focus();
};

function loadChatHistory() {
  const msgs = document.getElementById('messages');
  if (!msgs) return;
  msgs.innerHTML = '';

  let saved = [];
  try {
    saved = JSON.parse(localStorage.getItem(historyKey())) || [];
  } catch {
    saved = [];
  }

  if (!saved.length) {
    renderIntroMessage();
    return;
  }

  saved.forEach(m => appendMessageToDom(m.role, m.content, false));
  scrollMessagesToBottom();
}

function saveChatHistory(messages) {
  try {
    localStorage.setItem(historyKey(), JSON.stringify(messages));
  } catch (err) {
    console.error('Could not persist chat history:', err.message);
  }
}

function getStoredHistory() {
  try {
    return JSON.parse(localStorage.getItem(historyKey())) || [];
  } catch {
    return [];
  }
}

function renderIntroMessage() {
  const msgs = document.getElementById('messages');
  if (!msgs) return;

  const modelName = window.NokiaSettings ? window.NokiaSettings.get('aiModel', 'Llama 3.2') : 'Llama 3.2';
  const reportName = selectedReport ? selectedReport.name : 'your LDD report';

  const row = document.createElement('div');
  row.className = 'msg-row bot';
  row.innerHTML = `
    <div class="msg-avatar">🤖</div>
    <div class="msg-bubble-wrap">
      <div class="msg-bubble">
        <p>Hi! I'm your Nokia ABC Testing Assistant, powered by <strong id="chat-intro-model-name">${escapeHtml(modelName)}</strong>.</p>
        <p>I am answering questions in the context of <strong>${escapeHtml(reportName)}</strong>.</p>
        <p>I can help you with:</p>
        <ul>
          <li>MT, SAF and FAF testing frameworks</li>
          <li>UE requirement calculations</li>
          <li>5G standalone setup</li>
          <li>Information from your ${escapeHtml(reportName)} LDD report</li>
        </ul>
      </div>
      <div class="msg-time">${nowTime()}</div>
    </div>`;
  msgs.appendChild(row);
}

// ---------- Sending messages ----------

async function sendMessage() {
  if (isSending || !selectedReport || !currentProgress?.complete) return;

  const input = document.getElementById('user-input');
  const text = input.value.trim();
  if (!text) return;

  input.value = '';
  input.style.height = 'auto';

  const sendBtn = document.getElementById('send-btn');
  if (sendBtn) sendBtn.disabled = true;
  isSending = true;

  appendMessageToDom('user', text, true);
  const history = getStoredHistory();
  history.push({ role: 'user', content: text, ts: Date.now() });
  saveChatHistory(history);

  const typingRow = showTypingIndicator();

  // Read active settings from shared store
  const aiModel = window.NokiaSettings ? window.NokiaSettings.get('aiModel', 'Llama 3.2') : 'Llama 3.2';
  const temperature = window.NokiaSettings ? window.NokiaSettings.get('temperature', 0.7) : 0.7;
  const responseStyle = window.NokiaSettings ? window.NokiaSettings.get('responseStyle', 'balanced') : 'balanced';
  const useLdd = window.NokiaSettings ? window.NokiaSettings.get('useLddKnowledgeSource', true) : true;
  const useAdd = window.NokiaSettings ? window.NokiaSettings.get('useAdditionalUserInfo', true) : true;

  try {
    const res = await fetch(CHAT_URL, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        session_id: selectedReport.session_id,
        model: aiModel,
        temperature: temperature,
        response_style: responseStyle,
        use_ldd_source: useLdd,
        use_additional_info: useAdd
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    typingRow.remove();

    const reply = data.answer || 'No response received.';
    appendMessageToDom('bot', reply, true);

    const updated = getStoredHistory();
    updated.push({ role: 'bot', content: reply, ts: Date.now() });
    saveChatHistory(updated);
  } catch (err) {
    typingRow.remove();
    const errorReply = `Could not reach the AI Chat backend.\n\nMake sure:\n1. Your FastAPI server is running (python -m uvicorn main:app --reload)\n2. LM Studio is open with its local server started\n3. MySQL is running\n\nError: ${err.message}`;
    appendMessageToDom('bot', errorReply, true);

    const updated = getStoredHistory();
    updated.push({ role: 'bot', content: errorReply, ts: Date.now() });
    saveChatHistory(updated);
  }

  if (sendBtn) sendBtn.disabled = false;
  isSending = false;
  input.focus();
}

function showTypingIndicator() {
  const msgs = document.getElementById('messages');
  const row = document.createElement('div');
  row.className = 'msg-row bot';
  row.innerHTML = `
    <div class="msg-avatar">🤖</div>
    <div class="msg-bubble-wrap">
      <div class="msg-bubble">
        <div class="typing-dots"><span></span><span></span><span></span></div>
      </div>
    </div>`;
  msgs.appendChild(row);
  scrollMessagesToBottom();
  return row;
}

// ---------- Message rendering ----------

function appendMessageToDom(role, content, scroll) {
  const msgs = document.getElementById('messages');
  if (!msgs) return;

  const row = document.createElement('div');
  row.className = 'msg-row ' + (role === 'user' ? 'user' : 'bot');

  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  avatar.textContent = role === 'user' ? '🧑' : '🤖';

  const wrap = document.createElement('div');
  wrap.className = 'msg-bubble-wrap';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = formatMessageContent(content);

  const time = document.createElement('div');
  time.className = 'msg-time';
  time.textContent = nowTime();

  wrap.appendChild(bubble);
  wrap.appendChild(time);
  row.appendChild(avatar);
  row.appendChild(wrap);
  msgs.appendChild(row);

  if (scroll) scrollMessagesToBottom();
}

function scrollMessagesToBottom() {
  const msgs = document.getElementById('messages');
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatMessageContent(raw) {
  const text = String(raw || '');
  const lines = text.split('\n');
  const htmlParts = [];
  let i = 0;
  let paraBuffer = [];
  let listBuffer = [];
  let numListBuffer = [];

  function flushPara() {
    if (paraBuffer.length) {
      htmlParts.push(`<p>${inlineFormat(paraBuffer.join(' '))}</p>`);
      paraBuffer = [];
    }
  }
  function flushList() {
    if (listBuffer.length) {
      htmlParts.push(`<ul>${listBuffer.map(li => `<li>${inlineFormat(li)}</li>`).join('')}</ul>`);
      listBuffer = [];
    }
    if (numListBuffer.length) {
      htmlParts.push(`<ol>${numListBuffer.map(li => `<li>${inlineFormat(li)}</li>`).join('')}</ol>`);
      numListBuffer = [];
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Table parsing
    if (isTableRow(trimmed) && i + 1 < lines.length && isTableSeparator(lines[i + 1].trim())) {
      flushPara();
      flushList();
      const tableLines = [trimmed];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j].trim())) {
        tableLines.push(lines[j].trim());
        j++;
      }
      htmlParts.push(renderMarkdownTable(tableLines));
      i = j;
      continue;
    }

    // Markdown horizontal rule (--- or ***)
    if (/^(\-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      flushList();
      htmlParts.push('<hr class="msg-divider">');
      i++;
      continue;
    }

    // Markdown headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      flushList();
      const level = Math.min(Math.max(headingMatch[1].length, 2), 4); // map to h2, h3, h4
      const hText = headingMatch[2];
      htmlParts.push(`<h${level} class="msg-heading">${inlineFormat(escapeHtml(hText))}</h${level}>`);
      i++;
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*]\s+/.test(trimmed)) {
      flushPara();
      if (numListBuffer.length) flushList();
      listBuffer.push(escapeHtml(trimmed.replace(/^[-*]\s+/, '')));
      i++;
      continue;
    }

    // Ordered list (1. 2. etc)
    const numMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch && !isTableRow(trimmed)) {
      flushPara();
      if (listBuffer.length) flushList();
      numListBuffer.push(escapeHtml(numMatch[2]));
      i++;
      continue;
    }

    // Blank line
    if (trimmed === '') {
      flushPara();
      flushList();
      i++;
      continue;
    }

    // Regular paragraph line
    flushList();
    paraBuffer.push(escapeHtml(trimmed));
    i++;
  }
  flushPara();
  flushList();

  return htmlParts.join('') || '<p></p>';
}

function isTableRow(line) {
  return line.startsWith('|') && line.endsWith('|') && line.length > 2;
}
function isTableSeparator(line) {
  return /^\|?[\s:|-]+\|?$/.test(line) && line.includes('-');
}

function renderMarkdownTable(tableLines) {
  const rows = tableLines.map(l =>
    l.replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())
  );
  const [headerRow, ...bodyRows] = rows;
  const thead = `<tr>${headerRow.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`;
  const tbody = bodyRows.map(r => `<tr>${r.map(c => `<td>${inlineFormat(escapeHtml(c))}</td>`).join('')}</tr>`).join('');
  return `<table class="msg-table"><thead>${thead}</thead><tbody>${tbody}</tbody></table>`;
}

function inlineFormat(escapedText) {
  return escapedText
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function escapeAttr(text) {
  return String(text).replace(/"/g, '&quot;');
}