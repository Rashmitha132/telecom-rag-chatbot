/**
 * js/history.js
 * -------------
 * Interactive Conversation History & Summary Drawer for Nokia ABC Testing Assistant.
 */

(function () {
  'use strict';

  const API_BASE = 'http://127.0.0.1:8000';
  const ACTIVE_REPORT_KEY = 'nokia-abc-active-report';
  const RESUME_CONVERSATION_KEY = 'nokia-abc-resume-conversation';
  const PAGE_SIZE = 5;

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.from((ctx || document).querySelectorAll(sel)); }
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function formatDateLabel(iso) {
    if (!iso) return 'Today';
    const d = new Date(iso);
    const today = startOfDay(new Date());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const day = startOfDay(d);
    const timeStr = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

    if (day.getTime() === today.getTime()) return 'Today, ' + timeStr;
    if (day.getTime() === yesterday.getTime()) return 'Yesterday, ' + timeStr;
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + timeStr;
  }

  function formatBadge(iso) {
    if (!iso) return 'Today';
    const d = new Date(iso);
    const today = startOfDay(new Date());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const day = startOfDay(d);

    if (day.getTime() === today.getTime()) return 'Today';
    if (day.getTime() === yesterday.getTime()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function withinDateFilter(iso, filter) {
    if (filter === 'all') return true;
    if (!iso) return true;
    const d = new Date(iso);
    const today = startOfDay(new Date());
    const day = startOfDay(d);
    const diffDays = Math.round((today - day) / 86400000);

    if (filter === 'today') return diffDays === 0;
    if (filter === 'yesterday') return diffDays === 1;
    if (filter === 'last7') return diffDays >= 0 && diffDays <= 7;
    if (filter === 'last30') return diffDays >= 0 && diffDays <= 30;
    return true;
  }

  let allConversations = [];
  let groupedReports = [];
  let filteredGroups = [];
  let currentPage = 1;

  const state = {
    search: '',
    report: 'all',
    date: 'all',
  };

  const listEl = $('#historyList');
  const stateEl = $('#historyStateContainer');
  const paginationEl = $('#historyPagination');
  const searchInput = $('#historySearchInput');
  const reportSelect = $('#historyReportSelect');
  const dateSelect = $('#historyDateSelect');
  const clearBtn = $('#historyClearFiltersBtn');

  async function apiGet(path) {
    const res = await fetch(API_BASE + path, { mode: 'cors' });
    if (!res.ok) throw new Error('Request failed: ' + path);
    return res.json();
  }

  async function fetchConversations() {
    try {
      return await apiGet('/conversations');
    } catch (err) {
      return [];
    }
  }

  async function fetchReports() {
    try {
      return await apiGet('/reports');
    } catch (err) {
      return [];
    }
  }

  function showLoading() {
    listEl.style.display = 'none';
    stateEl.style.display = 'block';
    stateEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-spinner"></div>' +
      '<h3>Loading conversation history…</h3>' +
      '<p>Fetching your past chat sessions and report interactions.</p>' +
      '</div>';
  }

  function showError(msg) {
    listEl.style.display = 'none';
    stateEl.style.display = 'block';
    stateEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-state-icon danger">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>' +
      '</div>' +
      '<h3>Failed to load history</h3>' +
      '<p>' + escapeHtml(msg || 'Could not connect to the assistant backend.') + '</p>' +
      '<button type="button" class="history-retry-btn" id="historyRetryBtn">Retry</button>' +
      '</div>';
    $('#historyRetryBtn')?.addEventListener('click', loadConversations);
  }

  function showEmptyNoConversations() {
    listEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-state-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' +
      '</div>' +
      '<h3>No conversations yet</h3>' +
      '<p>Ask a question about your LDD reports or telecom testbeds to start your history.</p>' +
      '<a class="app-primary-btn" href="chatbot.html" style="text-decoration:none;">Start a Conversation</a>' +
      '</div>';
    paginationEl.innerHTML = '';
    stateEl.style.display = 'none';
    listEl.style.display = 'flex';
  }

  function showEmptyNoResults() {
    listEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-state-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      '</div>' +
      '<h3>No reports or conversations found</h3>' +
      '<p>Try adjusting your search or filters.</p>' +
      '</div>';
    paginationEl.innerHTML = '';
    stateEl.style.display = 'none';
    listEl.style.display = 'flex';
  }

  function hideStates() {
    stateEl.style.display = 'none';
    listEl.style.display = 'flex';
  }

  function buildReportGroups(conversations) {
    const map = new Map();

    conversations.forEach(c => {
      const reportKey = c.report_name || 'General Telecom Assistant';
      if (!map.has(reportKey)) {
        map.set(reportKey, {
          report_name: c.report_name || null,
          display_name: c.report_name || 'General Telecom Assistant',
          is_general: !c.report_name || c.report_name === 'General Telecom Assistant',
          last_message_at: c.last_message_at,
          latest_question: c.question,
          latest_title: c.title,
          sessions: [],
          total_messages: 0,
        });
      }
      const group = map.get(reportKey);
      group.sessions.push(c);
      group.total_messages += (c.message_count || 0);
      if (!group.last_message_at || (c.last_message_at && new Date(c.last_message_at) > new Date(group.last_message_at))) {
        group.last_message_at = c.last_message_at;
        group.latest_question = c.question;
        group.latest_title = c.title;
      }
    });

    const list = Array.from(map.values());
    list.sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));
    return list;
  }

  function applyFilters() {
    const q = state.search.trim().toLowerCase();
    groupedReports = buildReportGroups(allConversations);

    filteredGroups = groupedReports.filter(function (g) {
      if (state.report !== 'all') {
        if (state.report === 'general' && !g.is_general) return false;
        if (state.report !== 'general' && g.report_name !== state.report) return false;
      }
      if (!withinDateFilter(g.last_message_at, state.date)) return false;
      if (q) {
        const matchesName = g.display_name.toLowerCase().includes(q);
        const matchesSession = g.sessions.some(s => 
          (s.title || '').toLowerCase().includes(q) || 
          (s.question || '').toLowerCase().includes(q)
        );
        if (!matchesName && !matchesSession) return false;
      }
      return true;
    });

    currentPage = 1;
    renderPage();
  }

  function renderPage() {
    if (allConversations.length === 0) {
      showEmptyNoConversations();
      return;
    }
    if (filteredGroups.length === 0) {
      showEmptyNoResults();
      return;
    }
    hideStates();

    const totalPages = Math.max(1, Math.ceil(filteredGroups.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * PAGE_SIZE;
    const pageItems = filteredGroups.slice(start, start + PAGE_SIZE);

    listEl.innerHTML = pageItems.map(renderCard).join('');
    wireCardEvents();
    renderPagination(totalPages, start, pageItems.length);
  }

  function renderCard(g) {
    const badge = formatBadge(g.last_message_at);
    const timeLabel = formatDateLabel(g.last_message_at);
    const isGeneral = g.is_general;
    const icon = isGeneral ? '🌐' : '📊';

    return (
      '<div class="history-card" data-report-name="' + escapeHtml(g.display_name) + '">' +
      '<div class="history-card-icon">' +
      (isGeneral 
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/></svg>') +
      '</div>' +
      '<div class="history-card-main">' +
      '<div class="history-card-title-row">' +
      '<span class="history-card-title">' + icon + ' ' + escapeHtml(g.display_name) + '</span>' +
      (badge ? '<span class="history-date-badge">' + escapeHtml(badge) + '</span>' : '') +
      '</div>' +
      '<p class="history-card-question">' + (g.latest_title ? 'Recent topic: <strong>' + escapeHtml(g.latest_title) + '</strong> &mdash; \u201C' + escapeHtml(g.latest_question || '') + '\u201D' : 'Telecom testing and configuration conversations') + '</p>' +
      '<div class="history-card-report">' +
      '<span class="xls-icon">💬</span>' +
      '<span>' + g.sessions.length + ' chat session' + (g.sessions.length === 1 ? '' : 's') + ' recorded &bull; ' + g.total_messages + ' total messages</span>' +
      '</div>' +
      '</div>' +
      '<div class="history-card-meta">' +
      '<div class="history-card-meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>' +
      '<span>' + escapeHtml(timeLabel) + '</span>' +
      '</div>' +
      '<div class="history-card-meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
      '<span>' + g.sessions.length + ' sessions</span>' +
      '</div>' +
      '</div>' +
      '<div class="history-card-actions">' +
      '<button type="button" class="history-open-btn" data-action="open-report" data-report-name="' + escapeHtml(g.display_name) + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' +
      'Open' +
      '</button>' +
      '</div>' +
      '</div>'
    );
  }

  function renderPagination(totalPages, start, pageCount) {
    const totalItems = filteredGroups.length;
    const from = totalItems === 0 ? 0 : start + 1;
    const to = start + pageCount;

    let pagesHtml = '';
    for (let p = 1; p <= totalPages; p++) {
      pagesHtml +=
        '<button type="button" class="history-page-btn' + (p === currentPage ? ' active' : '') + '" data-page="' + p + '">' + p + '</button>';
    }

    paginationEl.innerHTML =
      '<div class="history-pagination-info">Showing ' + from + ' to ' + to + ' of ' + totalItems + ' report context' + (totalItems === 1 ? '' : 's') + '</div>' +
      '<div class="history-pagination-controls">' +
      '<button type="button" class="history-page-btn" id="historyPrevBtn" ' + (currentPage === 1 ? 'disabled' : '') + '>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 6l-6 6 6 6"/></svg> Previous' +
      '</button>' +
      pagesHtml +
      '<button type="button" class="history-page-btn" id="historyNextBtn" ' + (currentPage === totalPages ? 'disabled' : '') + '>' +
      'Next <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>' +
      '</button>' +
      '</div>';

    $('#historyPrevBtn')?.addEventListener('click', function () { if (currentPage > 1) { currentPage--; renderPage(); } });
    $('#historyNextBtn')?.addEventListener('click', function () { if (currentPage < totalPages) { currentPage++; renderPage(); } });
    $all('.history-page-btn[data-page]', paginationEl).forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentPage = Number(btn.dataset.page);
        renderPage();
      });
    });
  }

  /* ============================================================
     CONVERSATION SUMMARY MODAL & ACTIONS
     ============================================================ */

  function wireCardEvents() {
    $all('.history-card', listEl).forEach(function (card) {
      card.addEventListener('click', function () {
        const reportName = card.dataset.reportName;
        openReportRecents(reportName);
      });
    });

    $all('[data-action="open-report"]', listEl).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const reportName = btn.dataset.reportName;
        openReportRecents(reportName);
      });
    });
  }

  // Open Recents Sessions Modal for a specific report
  function openReportRecents(reportName) {
    const group = groupedReports.find(g => g.display_name === reportName);
    if (!group) return;

    const modal = $('#conversation-summary-modal');
    const badge = $('#modal-report-badge');
    const listContainer = $('#modal-recents-list');
    const newChatBtn = $('#modal-start-new-chat-btn');

    if (!modal) return;

    badge.textContent = group.is_general ? '🌐 General Telecom Assistant' : `📊 ${group.display_name}`;

    // Render all sessions under this report
    listContainer.innerHTML = group.sessions.map(s => `
      <div class="recent-session-item" data-session-id="${escapeHtml(s.session_id)}">
        <div class="recent-session-main">
          <div class="recent-session-title">${escapeHtml(s.title || 'Conversation')}</div>
          <div class="recent-session-date">${formatDateLabel(s.last_message_at)} &bull; ${s.message_count || 0} messages</div>
        </div>
        <div class="recent-session-arrow">→</div>
      </div>
    `).join('');

    // Wire click on each individual session item
    listContainer.querySelectorAll('.recent-session-item').forEach(item => {
      item.addEventListener('click', () => {
        const sid = item.getAttribute('data-session-id');
        resumeConversation(sid, group.report_name);
      });
    });

    if (newChatBtn) {
      newChatBtn.onclick = (e) => {
        e.preventDefault();
        const baseSessionId = group.is_general ? 'default_session' : (group.sessions[0]?.session_id?.split('_t')[0] || group.report_name.replace(/\.xlsx$/i, ''));
        const newSid = `${baseSessionId}_t${Date.now()}`;
        resumeConversation(newSid, group.report_name);
      };
    }

    modal.classList.add('show');
  }

  function closeSummaryModal() {
    $('#conversation-summary-modal')?.classList.remove('show');
  }

  $('#modal-close-btn')?.addEventListener('click', closeSummaryModal);
  $('#modal-cancel-btn')?.addEventListener('click', closeSummaryModal);
  $('#conversation-summary-modal')?.addEventListener('click', function(e) {
    if (e.target === this) closeSummaryModal();
  });

  function resumeConversation(sessionId, reportName) {
    closeSummaryModal();
    const baseSessionId = sessionId.split('_t')[0];
    if (reportName && reportName !== 'General Telecom Assistant') {
      localStorage.setItem(ACTIVE_REPORT_KEY, JSON.stringify({
        sessionId: baseSessionId,
        name: reportName.replace(/\.xlsx$/i, ''),
      }));
    } else {
      localStorage.setItem(ACTIVE_REPORT_KEY, JSON.stringify({
        sessionId: 'default_session',
        name: 'General Telecom Assistant',
      }));
    }
    sessionStorage.setItem(RESUME_CONVERSATION_KEY, JSON.stringify({ sessionId: sessionId }));
    window.location.href = `chatbot.html?session_id=${encodeURIComponent(sessionId)}`;
  }

  async function deleteConversationRecord(sessionId) {
    try {
      await fetch(`${API_BASE}/conversations/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    } catch {}
    localStorage.removeItem(`nokia-abc-chat-history-${sessionId}`);
    allConversations = allConversations.filter(c => c.session_id !== sessionId);
    applyFilters();
  }

  async function initReportFilter() {
    if (!reportSelect) return;
    try {
      const reports = await fetchReports();
      const options = ['<option value="all">All Reports</option>'].concat(
        reports.map(function (r) {
          const fileName = r.name + '.xlsx';
          return '<option value="' + escapeHtml(fileName) + '">' + escapeHtml(fileName) + '</option>';
        })
      );
      reportSelect.innerHTML = options.join('');
    } catch {
      reportSelect.innerHTML = '<option value="all">All Reports</option>';
    }
  }

  async function loadConversations() {
    showLoading();
    try {
      allConversations = await fetchConversations();
      applyFilters();
    } catch (e) {
      showError('Could not load history from backend.');
    }
  }

  function initFilterControls() {
    searchInput?.addEventListener('input', function () {
      state.search = searchInput.value;
      applyFilters();
    });
    reportSelect?.addEventListener('change', function () {
      state.report = reportSelect.value;
      applyFilters();
    });
    dateSelect?.addEventListener('change', function () {
      state.date = dateSelect.value;
      applyFilters();
    });
    clearBtn?.addEventListener('click', function () {
      state.search = '';
      state.report = 'all';
      state.date = 'all';
      if (searchInput) searchInput.value = '';
      if (reportSelect) reportSelect.value = 'all';
      if (dateSelect) dateSelect.value = 'all';
      applyFilters();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.NokiaSidebar) {
      window.NokiaSidebar.renderSidebar('history');
    }
    initFilterControls();
    initReportFilter();
    loadConversations();
  });

  window.NokiaHistory = {
    reload: loadConversations,
  };
})();
