/**
 * js/settings.js
 * --------------
 * Controller for settings.html connected to the centralized shared state (window.NokiaSettings).
 *
 * Automatically keeps all setting inputs bound to NokiaSettings:
 *  - AI Model, Response Style, Temperature, Knowledge Source Toggles
 *  - Auto-save responses, Auto-save interval, Save questionnaire, Save additional Q&A, Include Chat History
 *  - Show Suggested Questions, Show Report Context, Show Timestamps, Enter Key to Send
 *  - Theme (Light / Dark) & Notification Toggles
 *  - Clear Conversation & Clear Report Data actions
 */

(function () {
  'use strict';

  let toastTimer = null;

  function showToast(message) {
    const toast = document.getElementById('settings-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.classList.remove('show'); }, 1800);
  }

  function updateSetting(key, value) {
    if (window.NokiaSettings) {
      window.NokiaSettings.set(key, value);
      showToast('Settings saved');
    }
  }

  /* ------------------------------------------------------------------
   * Control Binding Helpers
   * ------------------------------------------------------------------ */
  function wireToggle(id, key) {
    const input = document.getElementById(id);
    if (!input || !window.NokiaSettings) return;
    input.checked = Boolean(window.NokiaSettings.get(key));
    input.addEventListener('change', () => {
      updateSetting(key, input.checked);
    });
  }

  function wireRadioGroup(name, key) {
    if (!window.NokiaSettings) return;
    const currentValue = window.NokiaSettings.get(key);
    const radios = document.querySelectorAll(`input[name="${name}"]`);
    radios.forEach(radio => {
      radio.checked = radio.value === currentValue;
      radio.addEventListener('change', () => {
        if (radio.checked) updateSetting(key, radio.value);
      });
    });
  }

  function wireSelect(id, key) {
    const select = document.getElementById(id);
    if (!select || !window.NokiaSettings) return;
    select.value = window.NokiaSettings.get(key);
    select.addEventListener('change', () => {
      updateSetting(key, select.value);
    });
  }

  function wireCheckbox(id, key) {
    const input = document.getElementById(id);
    if (!input || !window.NokiaSettings) return;
    input.checked = Boolean(window.NokiaSettings.get(key));
    input.addEventListener('change', () => {
      updateSetting(key, input.checked);
    });
  }

  function wireTemperatureSlider() {
    const slider = document.getElementById('settings-temperature-slider');
    const valueBox = document.getElementById('settings-temperature-value');
    if (!slider || !valueBox || !window.NokiaSettings) return;

    const initialVal = window.NokiaSettings.get('temperature', 0.7);

    function applyVisual(val) {
      const min = parseFloat(slider.min) || 0;
      const max = parseFloat(slider.max) || 1;
      const pct = ((val - min) / (max - min)) * 100;
      slider.style.setProperty('--settings-slider-pct', pct + '%');
    }

    function setValue(val) {
      const min = parseFloat(slider.min) || 0;
      const max = parseFloat(slider.max) || 1;
      val = Math.max(min, Math.min(max, val));
      val = Math.round(val * 10) / 10;
      slider.value = val;
      valueBox.value = val.toFixed(1);
      applyVisual(val);
    }

    setValue(initialVal);

    slider.addEventListener('input', () => {
      setValue(parseFloat(slider.value));
    });

    slider.addEventListener('change', () => {
      updateSetting('temperature', parseFloat(slider.value));
    });

    valueBox.addEventListener('change', () => {
      let v = parseFloat(valueBox.value);
      if (isNaN(v)) v = window.NokiaSettings.get('temperature', 0.7);
      setValue(v);
      updateSetting('temperature', parseFloat(slider.value));
    });
  }

  /* ------------------------------------------------------------------
   * Confirm Modals (Clear Chat / Clear Report Data)
   * ------------------------------------------------------------------ */
  function openConfirm(opts) {
    const overlay = document.getElementById('settings-confirm-modal');
    if (!overlay) return;
    document.getElementById('settings-confirm-title').textContent = opts.title;
    document.getElementById('settings-confirm-copy').textContent = opts.copy;
    const confirmBtn = document.getElementById('settings-confirm-btn');
    confirmBtn.textContent = opts.confirmLabel;
    confirmBtn.className = 'confirm-btn ' + (opts.danger ? 'danger' : 'secondary');
    if (opts.danger) confirmBtn.style.background = '#d92d20';
    else { confirmBtn.style.background = 'var(--nokia-blue)'; confirmBtn.style.color = 'white'; }

    confirmBtn.onclick = () => {
      opts.onConfirm();
      closeConfirm();
    };
    overlay.classList.add('show');
  }

  function closeConfirm() {
    const overlay = document.getElementById('settings-confirm-modal');
    if (overlay) overlay.classList.remove('show');
  }

  function openStoredDataModal() {
    const overlay = document.getElementById('settings-data-modal');
    const view = document.getElementById('settings-json-view');
    if (!overlay || !view || !window.NokiaSettings) return;
    view.textContent = JSON.stringify(window.NokiaSettings.getAll(), null, 2);
    overlay.classList.add('show');
  }

  function closeStoredDataModal() {
    const overlay = document.getElementById('settings-data-modal');
    if (overlay) overlay.classList.remove('show');
  }

  /* ------------------------------------------------------------------
   * Synchronize UI Controls if settings change externally
   * ------------------------------------------------------------------ */
  function syncControlsFromStore(settings) {
    if (!settings) return;

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    const setChecked = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(val);
    };

    setVal('settings-ai-model-select', settings.aiModel);
    setVal('settings-theme-select', settings.theme);
    setVal('settings-autosave-interval', settings.autoSaveInterval);

    setChecked('settings-use-ldd-source', settings.useLddKnowledgeSource);
    setChecked('settings-use-additional-info', settings.useAdditionalUserInfo);
    setChecked('settings-autosave-responses', settings.autoSaveResponses);
    setChecked('settings-save-questionnaire', settings.saveQuestionnaireResponses);
    setChecked('settings-save-additional-qa', settings.saveAdditionalQA);
    setChecked('settings-include-chat-history', settings.includeChatHistoryInReport);

    setChecked('settings-show-suggested', settings.showSuggestedQuestions);
    setChecked('settings-show-report-context', settings.showReportContext);
    setChecked('settings-show-timestamps', settings.showTimestamps);
    setChecked('settings-enter-to-send', settings.enterKeyToSend);

    setChecked('settings-notify-autosave', settings.notifyQuestionnaireAutoSave);
    setChecked('settings-notify-generated', settings.notifyReportGenerated);
    setChecked('settings-notify-updated', settings.notifyReportUpdated);

    const radios = document.querySelectorAll('input[name="settings-response-style"]');
    radios.forEach(r => {
      r.checked = r.value === settings.responseStyle;
    });

    const slider = document.getElementById('settings-temperature-slider');
    const valueBox = document.getElementById('settings-temperature-value');
    if (slider && valueBox && settings.temperature != null) {
      slider.value = settings.temperature;
      valueBox.value = parseFloat(settings.temperature).toFixed(1);
      const min = parseFloat(slider.min) || 0;
      const max = parseFloat(slider.max) || 1;
      const pct = ((settings.temperature - min) / (max - min)) * 100;
      slider.style.setProperty('--settings-slider-pct', pct + '%');
    }
  }

  /* ------------------------------------------------------------------
   * Initialization
   * ------------------------------------------------------------------ */
  function init() {
    if (window.NokiaSidebar) {
      window.NokiaSidebar.renderSidebar('settings');
    }

    // Bind AI Assistant
    wireSelect('settings-ai-model-select', 'aiModel');
    wireRadioGroup('settings-response-style', 'responseStyle');
    wireTemperatureSlider();
    wireCheckbox('settings-use-ldd-source', 'useLddKnowledgeSource');
    wireCheckbox('settings-use-additional-info', 'useAdditionalUserInfo');

    // Bind LDD Report Settings
    wireToggle('settings-autosave-responses', 'autoSaveResponses');
    wireSelect('settings-autosave-interval', 'autoSaveInterval');
    wireToggle('settings-save-questionnaire', 'saveQuestionnaireResponses');
    wireToggle('settings-save-additional-qa', 'saveAdditionalQA');
    wireToggle('settings-include-chat-history', 'includeChatHistoryInReport');

    // Bind Chat Settings
    wireToggle('settings-show-suggested', 'showSuggestedQuestions');
    wireToggle('settings-show-report-context', 'showReportContext');
    wireToggle('settings-show-timestamps', 'showTimestamps');
    wireToggle('settings-enter-to-send', 'enterKeyToSend');

    // Bind Theme & Notifications
    wireSelect('settings-theme-select', 'theme');
    wireToggle('settings-notify-autosave', 'notifyQuestionnaireAutoSave');
    wireToggle('settings-notify-generated', 'notifyReportGenerated');
    wireToggle('settings-notify-updated', 'notifyReportUpdated');

    // Clear Chat
    const clearChatBtn = document.getElementById('settings-clear-chat-btn');
    if (clearChatBtn) {
      clearChatBtn.addEventListener('click', () => {
        openConfirm({
          title: 'Clear current conversation?',
          copy: 'This will clear the messages in the current chat. This cannot be undone.',
          confirmLabel: 'Clear Chat',
          danger: true,
          onConfirm: () => {
            const active = window.NokiaSidebar ? window.NokiaSidebar.getActiveReport() : null;
            if (active && active.sessionId) {
              localStorage.removeItem(`nokia-abc-chat-history-${active.sessionId}`);
            }
            localStorage.removeItem('nokia-abc-chat-history');
            showToast('Current conversation cleared');
          }
        });
      });
    }

    // Clear Report Data
    const clearReportBtn = document.getElementById('settings-clear-report-btn');
    if (clearReportBtn) {
      clearReportBtn.addEventListener('click', () => {
        openConfirm({
          title: 'Clear report data?',
          copy: 'Clearing report data will remove all stored questionnaire responses and chat history for the active report.',
          confirmLabel: 'Clear Report Data',
          danger: true,
          onConfirm: () => {
            const active = window.NokiaSidebar ? window.NokiaSidebar.getActiveReport() : null;
            if (active && active.sessionId) {
              localStorage.removeItem(`nokia-abc-chat-history-${active.sessionId}`);
            }
            showToast('Report data cleared');
          }
        });
      });
    }

    // View Stored Data Modal
    const viewDataBtn = document.getElementById('settings-view-data-btn');
    if (viewDataBtn) viewDataBtn.addEventListener('click', openStoredDataModal);

    document.querySelectorAll('[data-settings-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        closeConfirm();
        closeStoredDataModal();
      });
    });

    // Subscribe to external store changes
    if (window.NokiaSettings) {
      window.NokiaSettings.onChange(syncControlsFromStore);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();