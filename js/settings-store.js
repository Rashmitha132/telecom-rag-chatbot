/**
 * js/settings-store.js
 * --------------------
 * Centralized shared settings store for Nokia ABC Testing Assistant.
 *
 * Provides a single source of truth for all application preferences:
 *  - AI Model, Runtime, Response Style, Temperature, Knowledge Sources
 *  - Auto-save behaviors, intervals, Excel generation preferences
 *  - Chat UI preferences (suggested questions, context, timestamps, enter to send)
 *  - Notification toggles
 *  - Appearance (light / dark theme, compact interface)
 *
 * Features:
 *  - Synchronized across all pages and tabs in real time without reload
 *  - Custom event `nokia-settings-changed` and BroadcastChannel / storage listeners
 *  - Automatic theme application (`body.theme-dark`)
 *  - Automatic topbar subtitle update (`Powered by [Model] • Running on LM Studio`)
 */

(function () {
  'use strict';

  const SETTINGS_STORAGE_KEY = 'nokia-abc-settings';

  const DEFAULT_SETTINGS = {
    // AI Assistant
    aiModel: 'Llama 3.2',
    responseStyle: 'balanced', // 'concise' | 'balanced' | 'detailed'
    temperature: 0.7,
    useLddKnowledgeSource: true,
    useAdditionalUserInfo: true,

    // LDD Report Settings
    autoSaveResponses: true,
    autoSaveInterval: 'realtime', // 'realtime' | '30s' | '1m' | '5m'
    saveQuestionnaireResponses: true,
    saveAdditionalQA: true,
    includeChatHistoryInReport: true,

    // Chat Settings
    showSuggestedQuestions: true,
    showReportContext: true,
    showTimestamps: true,
    enterKeyToSend: true,

    // Notifications
    notifyQuestionnaireAutoSave: true,
    notifyReportGenerated: true,
    notifyReportUpdated: true,

    // Appearance
    theme: 'light', // 'light' | 'dark'
    compactInterface: false
  };

  let listeners = [];
  let broadcastChannel = null;

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      broadcastChannel = new BroadcastChannel('nokia_settings_channel');
      broadcastChannel.onmessage = (event) => {
        if (event.data && event.data.type === 'settings_updated') {
          applyGlobalEffects();
          notifyListeners(event.data.settings, event.data.key, event.data.value);
        }
      };
    }
  } catch (e) {
    // BroadcastChannel unsupported, fallback to storage listener
  }

  // Cross-tab fallback via storage event
  window.addEventListener('storage', (e) => {
    if (e.key === SETTINGS_STORAGE_KEY) {
      const updated = getAll();
      applyGlobalEffects();
      notifyListeners(updated);
    }
  });

  function loadRaw() {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (err) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveRaw(data) {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(data));
    } catch (err) {
      console.error('Failed to save settings:', err);
    }
  }

  function getAll() {
    return loadRaw();
  }

  function get(key, defaultValue = null) {
    const all = loadRaw();
    if (key in all) return all[key];
    return defaultValue !== null ? defaultValue : DEFAULT_SETTINGS[key];
  }

  function set(key, value) {
    const current = loadRaw();
    current[key] = value;
    saveRaw(current);

    applyGlobalEffects();
    notifyListeners(current, key, value);

    // Broadcast cross-tab
    if (broadcastChannel) {
      broadcastChannel.postMessage({
        type: 'settings_updated',
        settings: current,
        key,
        value
      });
    }

    // Dispatch DOM event on current window
    window.dispatchEvent(new CustomEvent('nokia-settings-changed', {
      detail: { settings: current, key, value }
    }));
  }

  function update(partial) {
    const current = loadRaw();
    Object.assign(current, partial);
    saveRaw(current);

    applyGlobalEffects();
    notifyListeners(current);

    if (broadcastChannel) {
      broadcastChannel.postMessage({
        type: 'settings_updated',
        settings: current
      });
    }

    window.dispatchEvent(new CustomEvent('nokia-settings-changed', {
      detail: { settings: current }
    }));
  }

  function notifyListeners(settingsObj, changedKey, changedValue) {
    listeners.forEach(fn => {
      try {
        fn(settingsObj, changedKey, changedValue);
      } catch (err) {
        console.error('Settings listener error:', err);
      }
    });
  }

  function onChange(callback) {
    if (typeof callback === 'function') {
      listeners.push(callback);
    }
    return () => {
      listeners = listeners.filter(fn => fn !== callback);
    };
  }

  /**
   * Applies active global effects (Theme and Topbar text) immediately to the DOM.
   */
  function applyGlobalEffects() {
    const current = loadRaw();

    // 1. Theme application
    const isDark = current.theme === 'dark';
    if (document.body) {
      document.body.classList.toggle('theme-dark', isDark);
    }
    if (document.documentElement) {
      document.documentElement.classList.toggle('theme-dark', isDark);
    }

    // 2. Compact interface
    if (document.body) {
      document.body.classList.toggle('compact-interface', Boolean(current.compactInterface));
    }

    // 3. Topbar Subtitle (AI Model)
    const modelName = current.aiModel || 'Llama 3.2';
    document.querySelectorAll('.app-topbar-sub').forEach(el => {
      el.innerHTML = `Powered by ${escapeHtml(modelName)} &bull; Running on LM Studio`;
    });
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : text;
    return div.innerHTML;
  }

  // Auto-apply on initial script execution and DOMContentLoaded
  applyGlobalEffects();
  document.addEventListener('DOMContentLoaded', applyGlobalEffects);

  // Expose global API
  window.NokiaSettings = {
    get,
    getAll,
    set,
    update,
    onChange,
    applyGlobalEffects,
    DEFAULT_SETTINGS,
    STORAGE_KEY: SETTINGS_STORAGE_KEY
  };
})();
