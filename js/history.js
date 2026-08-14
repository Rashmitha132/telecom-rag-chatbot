/**
 * js/history.js
 * -------------
 * All JavaScript for the History page (history.html).
 *
 * REAL DATA ONLY. No mock/hardcoded conversations. Calls:
 *   GET /conversations                          -> list of real conversations
 *   GET /reports                                 -> real report names for the filter dropdown
 *
 * The sidebar's own lock/unlock status card is handled entirely by the
 * shared js/sidebar.js via NokiaSidebar.renderSidebar('history') — this
 * file does NOT duplicate that logic (it previously did, which is a bug
 * fixed in this version).
 *
 * IMPORTANT: /conversations does not exist in main.py yet. It must be
 * added on the backend (see the endpoint spec at the bottom of this
 * file) before this page will show any data. Until then, this page
 * correctly shows its loading/error state rather than fabricating data.
 */

(function () {
  'use strict';

  const API_BASE = 'http://127.0.0.1:8000';
  const ACTIVE_REPORT_KEY = 'nokia-abc-active-report'; // same key sidebar.js uses
  const RESUME_CONVERSATION_KEY = 'nokia-abc-resume-conversation'; // read by chatbot.js if it opts in later

  const PAGE_SIZE = 5;

  /* ============================================================
     UTILITIES
     ============================================================ */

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
    if (!iso) return '';
    const d = new Date(iso);
    const today = startOfDay(new Date());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const day = startOfDay(d);

    const timeStr = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

    if (day.getTime() === today.getTime()) return 'Today, ' + timeStr;
    if (day.getTime() === yesterday.getTime()) return 'Yesterday, ' + timeStr;
    const dateStr = d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
    return dateStr + ', ' + timeStr;
  }

  function formatBadge(iso) {
    if (!iso) return '';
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
    if (!iso) return false;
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

  /* ============================================================
     STATE
     ============================================================ */

  let allConversations = [];
  let filtered = [];
  let currentPage = 1;
  let openMenuId = null;

  const state = {
    search: '',
    report: 'all',
    date: 'all',
  };

  /* ============================================================
     DOM REFS
     ============================================================ */

  const listEl = $('#historyList');
  const stateEl = $('#historyStateContainer');
  const paginationEl = $('#historyPagination');
  const searchInput = $('#historySearchInput');
  const reportSelect = $('#historyReportSelect');
  const dateSelect = $('#historyDateSelect');
  const clearBtn = $('#historyClearFiltersBtn');

  /* ============================================================
     API
     ============================================================ */

  async function apiGet(path) {
    const res = await fetch(API_BASE + path);
    if (!res.ok) throw new Error('Request failed: ' + path);
    return res.json();
  }

  async function fetchConversations() {
    // GET /conversations -> [{ session_id, title, question, report_name, last_message_at, message_count }]
    return apiGet('/conversations');
  }
  async function fetchReports() {
    return apiGet('/reports');
  }

  /* ============================================================
     RENDER: STATES
     ============================================================ */

  function showLoading() {
    listEl.innerHTML = '';
    paginationEl.innerHTML = '';
    stateEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-spinner"></div>' +
      '<h3>Loading conversations…</h3>' +
      '</div>';
    stateEl.style.display = 'block';
    listEl.style.display = 'none';
  }

  function showError(message) {
    listEl.innerHTML = '';
    paginationEl.innerHTML = '';
    stateEl.innerHTML =
      '<div class="history-state error">' +
      '<div class="history-state-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>' +
      '</div>' +
      '<h3>Couldn\u2019t load conversation history</h3>' +
      '<p>' + escapeHtml(message) + '</p>' +
      '<button type="button" class="history-retry-btn" id="historyRetryBtn">Retry</button>' +
      '</div>';
    stateEl.style.display = 'block';
    listEl.style.display = 'none';
    const retryBtn = $('#historyRetryBtn');
    if (retryBtn) retryBtn.addEventListener('click', loadConversations);
  }

  function showEmptyNoConversations() {
    listEl.innerHTML = '';
    paginationEl.innerHTML = '';
    stateEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-state-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
      '</div>' +
      '<h3>No conversations yet</h3>' +
      '<p>Your AI conversations will appear here after you start chatting.</p>' +
      '<a class="history-start-chat-btn" href="chatbot.html">Start New Chat</a>' +
      '</div>';
    stateEl.style.display = 'block';
    listEl.style.display = 'none';
  }

  function showEmptyNoResults() {
    listEl.innerHTML =
      '<div class="history-state">' +
      '<div class="history-state-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      '</div>' +
      '<h3>No conversations found</h3>' +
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

  /* ============================================================
     RENDER: LIST + PAGINATION
     ============================================================ */

  function applyFilters() {
    const q = state.search.trim().toLowerCase();
    filtered = allConversations.filter(function (c) {
      if (state.report !== 'all' && c.report_name !== state.report) return false;
      if (!withinDateFilter(c.last_message_at, state.date)) return false;
      if (q) {
        const haystack = ((c.title || '') + ' ' + (c.question || '') + ' ' + (c.report_name || '')).toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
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
    if (filtered.length === 0) {
      showEmptyNoResults();
      return;
    }
    hideStates();

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    listEl.innerHTML = pageItems.map(renderCard).join('');
    wireCardEvents();
    renderPagination(totalPages, start, pageItems.length);
  }

  function renderCard(c) {
    const badge = formatBadge(c.last_message_at);
    const timeLabel = formatDateLabel(c.last_message_at);
    const reportName = c.report_name || 'No report linked';
    return (
      '<div class="history-card" data-session-id="' + escapeHtml(c.session_id) + '">' +
      '<div class="history-card-icon">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
      '</div>' +
      '<div class="history-card-main">' +
      '<div class="history-card-title-row">' +
      '<span class="history-card-title">' + escapeHtml(c.title || 'Conversation') + '</span>' +
      (badge ? '<span class="history-date-badge">' + escapeHtml(badge) + '</span>' : '') +
      '</div>' +
      '<p class="history-card-question">\u201C' + escapeHtml(c.question || '') + '\u201D</p>' +
      '<div class="history-card-report">' +
      '<span class="xls-icon">X</span>' +
      '<span>Report: ' + escapeHtml(reportName) + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="history-card-meta">' +
      '<div class="history-card-meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>' +
      '<span>' + escapeHtml(timeLabel) + '</span>' +
      '</div>' +
      '<div class="history-card-meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
      '<span>' + (c.message_count != null ? c.message_count : 0) + ' messages</span>' +
      '</div>' +
      '</div>' +
      '<div class="history-card-actions">' +
      '<button type="button" class="history-menu-btn" data-menu-toggle="' + escapeHtml(c.session_id) + '" title="More options">' +
      '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>' +
      '</button>' +
      '<div class="history-menu-dropdown" data-menu="' + escapeHtml(c.session_id) + '">' +
      '<button type="button" class="history-menu-item" data-action="open" data-session-id="' + escapeHtml(c.session_id) + '">Open Conversation</button>' +
      '<button type="button" class="history-menu-item danger" data-action="delete" data-session-id="' + escapeHtml(c.session_id) + '">Delete Conversation</button>' +
      '</div>' +
      '<button type="button" class="history-open-btn" data-action="open" data-session-id="' + escapeHtml(c.session_id) + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>' +
      'Open' +
      '</button>' +
      '</div>' +
      '</div>'
    );
  }

  function renderPagination(totalPages, start, pageCount) {
    const totalItems = filtered.length;
    const from = totalItems === 0 ? 0 : start + 1;
    const to = start + pageCount;

    let pagesHtml = '';
    for (let p = 1; p <= totalPages; p++) {
      pagesHtml +=
        '<button type="button" class="history-page-btn' + (p === currentPage ? ' active' : '') + '" data-page="' + p + '">' + p + '</button>';
    }

    paginationEl.innerHTML =
      '<div class="history-pagination-info">Showing ' + from + ' to ' + to + ' of ' + totalItems + ' conversation' + (totalItems === 1 ? '' : 's') + '</div>' +
      '<div class="history-pagination-controls">' +
      '<button type="button" class="history-page-btn" id="historyPrevBtn" ' + (currentPage === 1 ? 'disabled' : '') + '>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg> Previous' +
      '</button>' +
      pagesHtml +
      '<button type="button" class="history-page-btn" id="historyNextBtn" ' + (currentPage === totalPages ? 'disabled' : '') + '>' +
      'Next <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
      '</button>' +
      '</div>';

    const prevBtn = $('#historyPrevBtn');
    const nextBtn = $('#historyNextBtn');
    if (prevBtn) prevBtn.addEventListener('click', function () { if (currentPage > 1) { currentPage--; renderPage(); } });
    if (nextBtn) nextBtn.addEventListener('click', function () { if (currentPage < totalPages) { currentPage++; renderPage(); } });
    $all('.history-page-btn[data-page]', paginationEl).forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentPage = Number(btn.dataset.page);
        renderPage();
      });
    });
  }

  /* ============================================================
     CARD EVENTS: menu, open, delete
     ============================================================ */

  function wireCardEvents() {
    $all('.history-menu-btn', listEl).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const id = btn.dataset.menuToggle;
        const dropdown = $('.history-menu-dropdown[data-menu="' + cssEscape(id) + '"]', listEl);
        const isOpen = dropdown.classList.contains('show');
        $all('.history-menu-dropdown', listEl).forEach(function (d) { d.classList.remove('show'); });
        if (!isOpen) {
          dropdown.classList.add('show');
          openMenuId = id;
        } else {
          openMenuId = null;
        }
      });
    });

    $all('[data-action="open"]', listEl).forEach(function (el) {
      el.addEventListener('click', function () {
        openConversation(el.dataset.sessionId);
      });
    });

    $all('[data-action="delete"]', listEl).forEach(function (el) {
      el.addEventListener('click', function () {
        const sessionId = el.dataset.sessionId;
        const conv = allConversations.find(function (c) { return c.session_id === sessionId; });
        const label = conv ? conv.title : 'this conversation';
        if (window.confirm('Delete "' + label + '"? This cannot be undone.')) {
          deleteConversationLocally(sessionId);
        }
        closeAllMenus();
      });
    });
  }

  function cssEscape(s) {
    return String(s).replace(/(["\\])/g, '\\$1');
  }

  function closeAllMenus() {
    $all('.history-menu-dropdown', listEl).forEach(function (d) { d.classList.remove('show'); });
    openMenuId = null;
  }

  document.addEventListener('click', closeAllMenus);

  function deleteConversationLocally(sessionId) {
    // NOTE: the backend has no DELETE /conversations/{session_id} route
    // yet, so this only removes it from the current view (frontend-only,
    // as allowed for the initial version). Add a real DELETE endpoint
    // later and call it here instead.
    allConversations = allConversations.filter(function (c) { return c.session_id !== sessionId; });
    applyFilters();
  }

  function openConversation(sessionId) {
    const conv = allConversations.find(function (c) { return c.session_id === sessionId; });
    if (!conv) return;

    // Hand off to chatbot.js via the same localStorage key sidebar.js
    // already uses for "active report", so the report context (and,
    // since chatbot.js keys its per-report chat history in localStorage
    // by session_id, the actual message history) carries over.
    if (conv.report_name) {
      localStorage.setItem(ACTIVE_REPORT_KEY, JSON.stringify({
        sessionId: conv.session_id,
        name: conv.report_name.replace(/\.xlsx$/i, ''),
      }));
    }
    // Additive hook for chatbot.js: not currently read there, but kept
    // as a forward-compatible signal in case chatbot.js later wants to
    // do something more explicit with "resume this exact conversation"
    // beyond what setting the active report already achieves.
    sessionStorage.setItem(RESUME_CONVERSATION_KEY, JSON.stringify({ sessionId: conv.session_id }));

    window.location.href = 'chatbot.html';
  }

  /* ============================================================
     FILTER DROPDOWNS
     ============================================================ */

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
    } catch (e) {
      reportSelect.innerHTML = '<option value="all">All Reports</option>';
      console.error('Failed to load reports for filter:', e);
    }
  }

  /* ============================================================
     LOAD + INIT
     ============================================================ */

  async function loadConversations() {
    showLoading();
    try {
      allConversations = await fetchConversations();
      applyFilters();
    } catch (e) {
      console.error('Failed to load conversations:', e);
      showError('This page calls GET /conversations on the backend, which may not be implemented yet. Ask your backend teammate to add it, then retry.');
    }
  }

  function initFilterControls() {
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.search = searchInput.value;
        applyFilters();
      });
    }
    if (reportSelect) {
      reportSelect.addEventListener('change', function () {
        state.report = reportSelect.value;
        applyFilters();
      });
    }
    if (dateSelect) {
      dateSelect.addEventListener('change', function () {
        state.date = dateSelect.value;
        applyFilters();
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        state.search = '';
        state.report = 'all';
        state.date = 'all';
        if (searchInput) searchInput.value = '';
        if (reportSelect) reportSelect.value = 'all';
        if (dateSelect) dateSelect.value = 'all';
        applyFilters();
      });
    }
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

/**
 * ---------------------------------------------------------------------
 * BACKEND ENDPOINT SPEC (for main.py) — GET /conversations
 *
 * This is the one real blocker: everything above already expects this
 * exact shape and will render correctly against your existing
 * chat_history table (per memory: chat_history already exists) once
 * this endpoint returns real rows.
 *
 * GET /conversations
 * Response: 200 OK
 * [
 *   {
 *     "session_id": "uuid-string",
 *     "title": "UE Requirement Calculation",      // derived title, same
 *                                                   // idea as the old
 *                                                   // chatTitleFrom()
 *                                                   // logic in app.js —
 *                                                   // can be computed
 *                                                   // server-side from
 *                                                   // the first user
 *                                                   // message, or
 *                                                   // stored per-session
 *     "question": "Calculate the UE requirements for my 3-site setup.",
 *                                                   // first user message
 *                                                   // in that session,
 *                                                   // shown as the
 *                                                   // quoted preview
 *     "report_name": "5G_SA_Testing_Project.xlsx", // from ldd_reports,
 *                                                   // joined on
 *                                                   // session_id; null
 *                                                   // if not linked to
 *                                                   // a report
 *     "last_message_at": "2026-08-12T16:33:00Z",   // ISO 8601, most
 *                                                   // recent message in
 *                                                   // that session
 *     "message_count": 6                           // total messages
 *                                                   // (user + bot) in
 *                                                   // that session
 *   },
 *   ...
 * ]
 *
 * Suggested query shape (grouping chat_history by session_id):
 *   SELECT session_id,
 *          MIN(CASE WHEN role='user' THEN message END) AS first_question,
 *          MAX(created_at) AS last_message_at,
 *          COUNT(*) AS message_count
 *   FROM chat_history
 *   GROUP BY session_id
 *   ORDER BY last_message_at DESC;
 * then join against ldd_reports on session_id for report_name, and
 * derive/store "title" however you'd like (reusing old app.js's
 * chatTitleFrom() heuristic server-side is a reasonable starting point).
 * ---------------------------------------------------------------------
 */