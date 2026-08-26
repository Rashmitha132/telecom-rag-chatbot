/**
 * js/chatbot.js
 * -------------
 * Drives the full-width Hero AI Chat experience.
 * Connected to centralized NokiaSettings and FastAPI backend.
 */

const CHAT_API_BASE = 'http://127.0.0.1:8000';
const REPORTS_URL = `${CHAT_API_BASE}/reports`;
const PROGRESS_URL = `${CHAT_API_BASE}/questionnaire/progress`;
const ADDITIONAL_URL = `${CHAT_API_BASE}/questionnaire/additional`;
const CHAT_URL = `${CHAT_API_BASE}/chat`;

const CHAT_HISTORY_PREFIX = 'nokia-abc-chat-history-';

let allReports = [];
let selectedReport = null;
let currentProgress = null;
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

  const showTimes = window.NokiaSettings.get('showTimestamps', true);
  const messagesEl = document.getElementById('messages');
  if (messagesEl) {
    messagesEl.classList.toggle('hide-timestamps', !showTimes);
  }
}

function wireStaticControls() {
  // Suggestion prompt cards
  document.querySelectorAll('.suggestion-card').forEach(card => {
    card.addEventListener('click', () => {
      const prompt = card.getAttribute('data-prompt');
      const input = document.getElementById('user-input');
      if (input && prompt) {
        input.value = prompt;
        autoResize(input);
        sendMessage();
      }
    });
  });

  // Report pickers
  const reportSelectUnlocked = document.getElementById('report-select-unlocked');
  reportSelectUnlocked?.addEventListener('change', (e) => onReportPicked(e.target.value));

  // New chat button
  document.getElementById('new-chat-report-btn')?.addEventListener('click', () => {
    window.startNewChat();
  });

  // Textarea auto-resize and Enter key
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
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 140) + 'px';
}

// ---------- Reports Loading & Selection ----------

async function loadReportsAndInit() {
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
    allReports = [{ session_id: 'default_session', name: 'General Telecom Assistant' }];
  }

  populateReportDropdown();

  const params = new URLSearchParams(window.location.search);
  const urlSessionId = params.get('session_id');

  const active = window.NokiaSidebar ? window.NokiaSidebar.getActiveReport() : null;
  let targetSessionId = null;
  if (urlSessionId) {
    // Explicit session requested (from History) -> load that specific session
    targetSessionId = urlSessionId;
  } else {
    // Default entry to AI Chat -> start a fresh New Chat page
    const baseId = (active && active.sessionId) ? active.sessionId : (allReports[0] ? allReports[0].session_id : 'default_session');
    targetSessionId = `${baseId}_t${Date.now()}`;
  }

  await onReportPicked(targetSessionId);

  const initialPrompt = params.get('prompt');
  if (initialPrompt) {
    const input = document.getElementById('user-input');
    if (input) {
      input.value = initialPrompt;
      autoResize(input);
      sendMessage();
    }
  }
}

function populateReportDropdown() {
  const optionsHtml = allReports.map(r =>
    `<option value="${escapeAttr(r.session_id)}">${escapeHtml(r.name || 'General Telecom Assistant')}</option>`
  ).join('');

  ['report-select-locked', 'report-select-unlocked'].forEach(id => {
    const select = document.getElementById(id);
    if (select) select.innerHTML = optionsHtml;
  });
}

async function onReportPicked(sessionId) {
  const baseSessionId = sessionId.split('_t')[0];
  const matchedReport = allReports.find(r => r.session_id === baseSessionId || r.session_id === sessionId);
  const reportName = matchedReport ? matchedReport.name : 'General Telecom Assistant';

  selectedReport = {
    session_id: sessionId,
    name: reportName
  };

  ['report-select-locked', 'report-select-unlocked'].forEach(id => {
    const select = document.getElementById(id);
    if (select && select.value !== baseSessionId) select.value = baseSessionId;
  });

  if (window.NokiaSidebar) {
    window.NokiaSidebar.setActiveReport(baseSessionId, reportName);
  }

  await refreshProgressAndRender();
}

async function refreshProgressAndRender() {
  if (!selectedReport) return;

  const baseSessionId = selectedReport.session_id.split('_t')[0];
  try {
    const res = await fetch(`${PROGRESS_URL}?session_id=${encodeURIComponent(baseSessionId)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    currentProgress = await res.json();
  } catch (err) {
    currentProgress = { answered: 0, total: 51, complete: false };
  }

  loadChatHistory();
  applyChatSettings();
}

// ---------- Chat History & New Chat ----------

function historyKey() {
  const sid = selectedReport ? selectedReport.session_id : 'default_session';
  return CHAT_HISTORY_PREFIX + sid;
}

function updateWelcomeHeroVisibility() {
  const hero = document.getElementById('chat-welcome-hero');
  const history = getStoredHistory();
  if (hero) {
    hero.style.display = (history && history.length > 0) ? 'none' : 'flex';
  }
}

window.startNewChat = function() {
  if (!selectedReport) return;
  const timestamp = Date.now();
  const baseSessionId = selectedReport.session_id.split('_t')[0];
  const newSessionId = `${baseSessionId}_t${timestamp}`;

  selectedReport = {
    ...selectedReport,
    session_id: newSessionId
  };

  const msgs = document.getElementById('messages');
  if (msgs) msgs.innerHTML = '';
  updateWelcomeHeroVisibility();

  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set('session_id', newSessionId);
  window.history.replaceState({}, '', newUrl.toString());

  const input = document.getElementById('user-input');
  if (input) {
    input.value = '';
    input.style.height = 'auto';
    input.focus();
  }

  showToast('✨ Started a fresh conversation session', 'info');
};

function showToast(msg, type = 'info') {
  const old = document.querySelector('.chat-toast-msg');
  if (old) old.remove();

  const toast = document.createElement('div');
  toast.className = `chat-toast-msg ${type}`;
  toast.textContent = msg;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translate(-50%, 10px)';
    setTimeout(() => toast.remove(), 300);
  }, 2200);
}

async function loadChatHistory() {
  const msgs = document.getElementById('messages');
  if (!msgs) return;
  msgs.innerHTML = '';

  const sid = selectedReport ? selectedReport.session_id : 'default_session';

  // 1. Try fetching real recorded chat messages from backend database
  try {
    const res = await fetch(`http://127.0.0.1:8000/conversations/${encodeURIComponent(sid)}/messages`, { mode: 'cors' });
    if (res.ok) {
      const data = await res.json();
      if (data.messages && data.messages.length > 0) {
        data.messages.forEach(m => appendMessageToDom(m.role, m.message, false, m.id));
        updateWelcomeHeroVisibility();
        scrollMessagesToBottom();
        // Save to local cache
        saveChatHistory(data.messages.map(m => ({ role: m.role, content: m.message, message_id: m.id })));
        return;
      }
    }
  } catch (err) {
    console.log('Backend history fetch fallback to local storage:', err);
  }

  // 2. Fallback to localStorage cache
  const saved = getStoredHistory();
  saved.forEach(m => appendMessageToDom(m.role, m.content, false, m.message_id));
  updateWelcomeHeroVisibility();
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
    const key = historyKey();
    return JSON.parse(localStorage.getItem(key)) || [];
  } catch {
    return [];
  }
}

// ---------- Sending Messages ----------

async function sendMessage() {
  if (isSending || !selectedReport) return;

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
  updateWelcomeHeroVisibility();

  const typingRow = showTypingIndicator();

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
    appendMessageToDom('bot', reply, true, data.message_id);

    const updated = getStoredHistory();
    updated.push({ role: 'bot', content: reply, message_id: data.message_id, ts: Date.now() });
    saveChatHistory(updated);
  } catch (err) {
    typingRow.remove();
    const errorReply = `Could not reach the AI Chat backend.\n\nMake sure:\n1. Your FastAPI server is running (python -m uvicorn main:app --reload)\n2. LM Studio is open with its local server started (or rely on domain fallback)\n3. MySQL is running\n\nError: ${err.message}`;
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
        <div class="typing-dots">
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
        </div>
      </div>
    </div>`;
  msgs.appendChild(row);
  scrollMessagesToBottom();
  return row;
}

// ---------- Message Rendering & Formatting ----------

function appendMessageToDom(role, content, scroll, messageId = null) {
  const msgs = document.getElementById('messages');
  if (!msgs) return;

  const row = document.createElement('div');
  row.className = 'msg-row ' + (role === 'user' ? 'user' : 'bot');

  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  avatar.textContent = role === 'user' ? '👤' : '🤖';

  const wrap = document.createElement('div');
  wrap.className = 'msg-bubble-wrap';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = role === 'user' ? escapeHtml(content).replace(/\n/g, '<br>') : formatMessageContent(content);

  const time = document.createElement('div');
  time.className = 'msg-time';
  time.textContent = nowTime();

  wrap.appendChild(bubble);
  wrap.appendChild(time);

  // Bot message feedback buttons (thumbs up / down)
  if (role === 'bot' && messageId) {
    const feedbackRow = document.createElement('div');
    feedbackRow.className = 'msg-feedback-row';
    feedbackRow.innerHTML = `
      <button class="feedback-btn" data-rating="up" title="Helpful response">👍</button>
      <button class="feedback-btn" data-rating="down" title="Needs improvement">👎</button>
    `;
    feedbackRow.querySelectorAll('.feedback-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const rating = btn.getAttribute('data-rating');
        feedbackRow.querySelectorAll('.feedback-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        try {
          await fetch(`${CHAT_API_BASE}/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message_id: messageId,
              session_id: selectedReport.session_id,
              rating: rating
            })
          });
        } catch { /* silent */ }
      });
    });
    wrap.appendChild(feedbackRow);
  }

  if (role === 'user') {
    row.appendChild(wrap);
    row.appendChild(avatar);
  } else {
    row.appendChild(avatar);
    row.appendChild(wrap);
  }
  msgs.appendChild(row);

  if (scroll) scrollMessagesToBottom();
}

function scrollMessagesToBottom() {
  const container = document.querySelector('.chat-stream-container');
  if (container) {
    container.scrollTop = container.scrollHeight;
  }
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : text;
  return div.innerHTML;
}

function escapeAttr(text) {
  return String(text || '').replace(/"/g, '&quot;');
}

function inlineFormat(text) {
  let s = escapeHtml(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*(.+?)\*/g, '<em>$1</em>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

function formatMessageContent(raw) {
  const text = String(raw || '');
  const lines = text.split('\n');
  const htmlParts = [];
  let i = 0;
  let paraBuffer = [];
  let listBuffer = [];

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
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushPara();
      flushList();
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      flushPara();
      flushList();
      htmlParts.push(`<h3>${inlineFormat(trimmed.slice(4))}</h3>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushPara();
      flushList();
      htmlParts.push(`<h2>${inlineFormat(trimmed.slice(3))}</h2>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      flushPara();
      flushList();
      htmlParts.push(`<h1>${inlineFormat(trimmed.slice(2))}</h1>`);
      i++;
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      flushPara();
      flushList();
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      htmlParts.push(renderTable(tableLines));
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      flushPara();
      listBuffer.push(trimmed.slice(2));
      i++;
      continue;
    }

    listBuffer.length ? flushList() : null;
    paraBuffer.push(trimmed);
    i++;
  }

  flushPara();
  flushList();
  return htmlParts.join('');
}

function renderTable(tableLines) {
  if (!tableLines.length) return '';
  const rows = tableLines.filter(l => !l.match(/^\|[\s\-:|]+\|$/));
  if (!rows.length) return '';

  const parseRow = r => r.slice(1, -1).split('|').map(c => c.trim());
  const headerCells = parseRow(rows[0]);
  const bodyRows = rows.slice(1).map(parseRow);

  return `<table>
    <thead><tr>${headerCells.map(c => `<th>${inlineFormat(c)}</th>`).join('')}</tr></thead>
    <tbody>${bodyRows.map(r => `<tr>${r.map(c => `<td>${inlineFormat(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}
