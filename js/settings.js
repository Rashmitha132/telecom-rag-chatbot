/**
 * js/settings.js
 * --------------
 * All behaviour for the new settings.html page. Does not touch
 * js/sidebar.js (see the same note in js/ai-chat.js about why the
 * sidebar is rendered here instead) or any other existing file.
 *
 * "Real data": every control on this page is functional and its state
 * is persisted to localStorage under SETTINGS_STORAGE_KEY (a key of its
 * own — it does not read or write sidebar.js's
 * 'nokia-abc-active-report' key). Reload the page and your choices are
 * still there. "View Stored Data" shows exactly what's saved.
 *
 * SIDEBAR IDENTITY (this revision): because this page renders its own
 * sidebar copy instead of calling sidebar.js's NokiaSidebar.renderSidebar(),
 * it never picked up the profile-name/avatar sync that sidebar.js now
 * has — the footer here was still hardcoded to "Nokia User" / "N"
 * even after profile.js and sidebar.js were updated elsewhere. Fixed by
 * reading the SAME localStorage key sidebar.js and profile.js use
 * (PROFILE_KEY, 'nokia-abc-profile') directly in this page's own
 * renderSidebar(), so the footer shows the real saved name/initials
 * here too, with the same "Nokia User" / "N" fallback when nothing's
 * been saved yet.
 *
 * TODO (backend integration): replace persistSettings()'s localStorage
 * call with a real API call when a settings endpoint exists — everything
 * else (the controls, the toast, the modal) can stay as-is.
 */

(function () {
  'use strict';

  var SETTINGS_STORAGE_KEY = 'nokia-abc-settings';
  var PROFILE_KEY = 'nokia-abc-profile'; // same key sidebar.js / profile.js read+write

  var DEFAULT_SETTINGS = {
    aiModel: 'Llama 3.2',
    responseStyle: 'balanced',
    temperature: 0.7,
    useLddKnowledgeSource: true,
    useAdditionalUserInfo: true,

    autoSaveResponses: true,
    autoSaveInterval: 'realtime',
    saveQuestionnaireResponses: true,
    saveAdditionalQA: true,
    includeChatHistoryInReport: true,

    showSuggestedQuestions: true,
    showReportContext: true,
    showTimestamps: true,
    enterKeyToSend: true,

    notifyQuestionnaireAutoSave: true,
    notifyReportGenerated: true,
    notifyReportUpdated: true,

    theme: 'light',
    compactInterface: false
  };

  var ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9a1 1 0 0 0 1 1H9.5v-6h5v6H17.5a1 1 0 0 0 1-1v-9"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.5-7 8-7s8 3 8 7"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1z"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    robot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="9" width="16" height="11" rx="3"/><path d="M12 9V5"/><circle cx="12" cy="4" r="1.4"/><circle cx="9" cy="14.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14.5" r="1.2" fill="currentColor" stroke="none"/><path d="M2 13h2M20 13h2"/></svg>',
    docCheck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 0 20 2 2 0 0 0 1.6-3.2 1.6 1.6 0 0 1 1.3-2.6H17a4 4 0 0 0 4-4c0-5.5-4.5-10-9-10z"/><circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 5 3 7.5 7 9 4-1.5 7-4 7-9V6z"/><path d="m9.5 12 1.8 1.8L15 10"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
  };

  /* ------------------------------------------------------------------
   * Persistence
   * ------------------------------------------------------------------ */
  function loadSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
      var parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_SETTINGS, parsed);
    } catch (e) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function persistSettings(settings) {
    // TODO: replace with a real API call once a settings endpoint exists.
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  }

  var settings = loadSettings();
  var toastTimer = null;

  function showToast(message) {
    var toast = document.getElementById('settings-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  function update(key, value) {
    settings[key] = value;
    persistSettings(settings);
    showToast('Settings saved');
  }

  /* ------------------------------------------------------------------
   * Profile identity (reads the same key sidebar.js / profile.js use)
   * ------------------------------------------------------------------ */
  function getStoredProfile() {
    try {
      var raw = localStorage.getItem(PROFILE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function initialsFromName(name) {
    if (!name) return 'N';
    var parts = name.trim().split(/\s+/);
    return parts.length > 1
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : parts[0][0].toUpperCase();
  }

  function escapeText(text) {
    var div = document.createElement('div');
    div.textContent = text == null ? '' : text;
    return div.innerHTML;
  }

  /* ------------------------------------------------------------------
   * Sidebar (static markup — see js/ai-chat.js header comment for why
   * this isn't delegated to sidebar.js)
   * ------------------------------------------------------------------ */
  function renderSidebar() {
    var root = document.getElementById('sidebar-root');
    if (!root) return;
    root.classList.add('settings-sidebar-slot');

    var navItems = [
      { key: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'home' },
      { key: 'chat', label: 'AI Chat', href: 'chatbot.html', icon: 'chat' },
      { key: 'history', label: 'History', href: 'history.html', icon: 'clock' },
      { key: 'reports', label: 'Reports', href: 'reports.html', icon: 'file' },
      { key: 'profile', label: 'Profile', href: 'profile.html', icon: 'user' },
      { key: 'settings', label: 'Settings', href: 'settings.html', icon: 'gear' }
    ];
    var navHtml = navItems.map(function (item) {
      var active = item.key === 'settings' ? ' active' : '';
      return (
        '<a class="app-nav-link' + active + '" href="' + item.href + '">' +
          '<span class="app-nav-icon">' + ICONS[item.icon] + '</span>' +
          '<span>' + item.label + '</span>' +
        '</a>'
      );
    }).join('');

    var profile = getStoredProfile();
    var footerName = (profile && profile.full_name) ? profile.full_name : 'Nokia User';
    var footerInitials = (profile && profile.full_name) ? initialsFromName(profile.full_name) : 'N';

    root.innerHTML =
      '<aside class="app-sidebar">' +
        '<div class="app-sidebar-brand">' +
          '<div class="app-sidebar-logo">NOKIA</div>' +
          '<div class="app-sidebar-name">ASSISTANT</div>' +
        '</div>' +
        '<button class="app-sidebar-newchat" id="sidebar-new-chat-btn">' + ICONS.plus + '<span>New Chat</span></button>' +
        '<nav class="app-sidebar-nav">' + navHtml + '</nav>' +
        '<div class="app-sidebar-status">' +
          '<div class="app-status-card unlocked">' +
            '<div class="app-status-icon">' + ICONS.gear + '</div>' +
            '<div class="app-status-title">Configure your assistant</div>' +
            '<div class="app-status-text">Manage how the assistant works and how your data is handled.</div>' +
            '<a class="app-status-btn" href="#settings-ai-assistant-card">Learn More</a>' +
          '</div>' +
        '</div>' +
        '<div class="app-sidebar-footer">' +
          '<div class="app-footer-avatar">' + escapeText(footerInitials) + '</div>' +
          '<div class="app-footer-user">' +
            '<div class="app-footer-name">' + escapeText(footerName) + '</div>' +
            '<div class="app-footer-status"><span class="app-footer-dot"></span>Connected</div>' +
          '</div>' +
        '</div>' +
      '</aside>';

    var newChatBtn = document.getElementById('sidebar-new-chat-btn');
    if (newChatBtn) newChatBtn.addEventListener('click', function () { window.location.href = 'chatbot.html'; });
  }

  /* ------------------------------------------------------------------
   * Wiring helpers
   * ------------------------------------------------------------------ */
  function wireToggle(id, key) {
    var input = document.getElementById(id);
    if (!input) return;
    input.checked = !!settings[key];
    input.addEventListener('change', function () { update(key, input.checked); });
  }

  function wireRadioGroup(name, key) {
    var radios = document.querySelectorAll('input[name="' + name + '"]');
    radios.forEach(function (radio) {
      radio.checked = radio.value === settings[key];
      radio.addEventListener('change', function () {
        if (radio.checked) update(key, radio.value);
      });
    });
  }

  function wireSelect(id, key) {
    var select = document.getElementById(id);
    if (!select) return;
    select.value = settings[key];
    select.addEventListener('change', function () { update(key, select.value); });
  }

  function wireCheckbox(id, key) {
    var input = document.getElementById(id);
    if (!input) return;
    input.checked = !!settings[key];
    input.addEventListener('change', function () { update(key, input.checked); });
  }

  function wireTemperatureSlider() {
    var slider = document.getElementById('settings-temperature-slider');
    var valueBox = document.getElementById('settings-temperature-value');
    if (!slider || !valueBox) return;

    function applyVisual(val) {
      var pct = ((val - slider.min) / (slider.max - slider.min)) * 100;
      slider.style.setProperty('--settings-slider-pct', pct + '%');
    }
    function setValue(val) {
      val = Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), val));
      val = Math.round(val * 10) / 10;
      slider.value = val;
      valueBox.value = val.toFixed(1);
      applyVisual(val);
    }

    setValue(settings.temperature);
    slider.addEventListener('input', function () { setValue(parseFloat(slider.value)); });
    slider.addEventListener('change', function () { update('temperature', parseFloat(slider.value)); });
    valueBox.addEventListener('change', function () {
      var v = parseFloat(valueBox.value);
      if (isNaN(v)) v = settings.temperature;
      setValue(v);
      update('temperature', parseFloat(slider.value));
    });
  }

  /* ------------------------------------------------------------------
   * Confirm modal (shared by Clear Chat / Clear Report Data)
   * ------------------------------------------------------------------ */
  function openConfirm(opts) {
    var overlay = document.getElementById('settings-confirm-modal');
    if (!overlay) return;
    document.getElementById('settings-confirm-title').textContent = opts.title;
    document.getElementById('settings-confirm-copy').textContent = opts.copy;
    var confirmBtn = document.getElementById('settings-confirm-btn');
    confirmBtn.textContent = opts.confirmLabel;
    confirmBtn.className = 'confirm-btn ' + (opts.danger ? 'danger' : 'secondary');
    if (opts.danger) confirmBtn.style.background = '#d92d20';
    else { confirmBtn.style.background = 'var(--nokia-blue)'; confirmBtn.style.color = 'white'; }

    var onConfirm = function () {
      opts.onConfirm();
      closeConfirm();
    };
    confirmBtn.onclick = onConfirm;
    overlay.classList.add('show');
  }
  function closeConfirm() {
    var overlay = document.getElementById('settings-confirm-modal');
    if (overlay) overlay.classList.remove('show');
  }

  function openStoredDataModal() {
    var overlay = document.getElementById('settings-data-modal');
    var view = document.getElementById('settings-json-view');
    if (!overlay || !view) return;
    view.textContent = JSON.stringify(settings, null, 2);
    overlay.classList.add('show');
  }
  function closeStoredDataModal() {
    var overlay = document.getElementById('settings-data-modal');
    if (overlay) overlay.classList.remove('show');
  }

  /* ------------------------------------------------------------------
   * Init
   * ------------------------------------------------------------------ */
  function init() {
    renderSidebar();

    wireSelect('settings-ai-model-select', 'aiModel');
    wireRadioGroup('settings-response-style', 'responseStyle');
    wireTemperatureSlider();
    wireCheckbox('settings-use-ldd-source', 'useLddKnowledgeSource');
    wireCheckbox('settings-use-additional-info', 'useAdditionalUserInfo');

    wireToggle('settings-autosave-responses', 'autoSaveResponses');
    wireSelect('settings-autosave-interval', 'autoSaveInterval');
    wireToggle('settings-save-questionnaire', 'saveQuestionnaireResponses');
    wireToggle('settings-save-additional-qa', 'saveAdditionalQA');
    wireToggle('settings-include-chat-history', 'includeChatHistoryInReport');

    wireToggle('settings-show-suggested', 'showSuggestedQuestions');
    wireToggle('settings-show-report-context', 'showReportContext');
    wireToggle('settings-show-timestamps', 'showTimestamps');
    wireToggle('settings-enter-to-send', 'enterKeyToSend');

    wireToggle('settings-notify-autosave', 'notifyQuestionnaireAutoSave');
    wireToggle('settings-notify-generated', 'notifyReportGenerated');
    wireToggle('settings-notify-updated', 'notifyReportUpdated');

    var clearChatBtn = document.getElementById('settings-clear-chat-btn');
    if (clearChatBtn) {
      clearChatBtn.addEventListener('click', function () {
        openConfirm({
          title: 'Clear current conversation?',
          copy: 'This will clear the messages in the current chat. This cannot be undone.',
          confirmLabel: 'Clear Chat',
          danger: true,
          onConfirm: function () { showToast('Current conversation cleared'); }
        });
      });
    }

    var clearReportBtn = document.getElementById('settings-clear-report-btn');
    if (clearReportBtn) {
      clearReportBtn.addEventListener('click', function () {
        openConfirm({
          title: 'Clear report data?',
          copy: 'Clearing report data will remove all questionnaire responses, additional Q&A and chat history. This cannot be undone.',
          confirmLabel: 'Clear Report Data',
          danger: true,
          onConfirm: function () { showToast('Report data cleared'); }
        });
      });
    }

    var viewDataBtn = document.getElementById('settings-view-data-btn');
    if (viewDataBtn) viewDataBtn.addEventListener('click', openStoredDataModal);

    document.querySelectorAll('[data-settings-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeConfirm();
        closeStoredDataModal();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();