/**
 * js/questionnaire.js
 * -------------------
 * Redesigned questionnaire controller matching the 2-column layout:
 *  - Left navigation panel with live progress, search filter, category accordions,
 *    and individual question list with status icons (active, unanswered, answered).
 *  - Right main area focusing on one question at a time with large input,
 *    dynamic titles/subtitles, Previous / Save & Next controls, unlock badge, and Cancel.
 *  - Preserves 100% of existing backend APIs (/questionnaire/answers, /questionnaire/submit,
 *    /questionnaire/progress, /questionnaire/next, /reports/{id}), field validation,
 *    live keystroke filters, and sidebar lock sync.
 *
 * NOTE (this revision): Questions are no longer compulsory to advance.
 * saveAndAdvance() previously blocked "Next" with an inline error if a
 * required field was left blank. That block has been removed — the
 * user can now skip any question (required or not) and move on. Saving
 * still happens normally when a value IS entered. Unlocking AI Chat is
 * handled entirely by the backend now (see main.py: /report/generate
 * marks a session "completed"), not by answering every required field,
 * so blocking navigation here no longer served that purpose anyway.
 */

const Q_API_BASE = 'http://127.0.0.1:8000';
const Q_NEXT_URL = `${Q_API_BASE}/questionnaire/next`;
const Q_SUBMIT_URL = `${Q_API_BASE}/questionnaire/submit`;
const Q_ANSWERS_URL = `${Q_API_BASE}/questionnaire/answers`;
const Q_PROGRESS_URL = `${Q_API_BASE}/questionnaire/progress`;

// ---------------------------------------------------------------------
// Type-aware input filtering (identical to field_validation.py)
// ---------------------------------------------------------------------
const FIELD_TYPE_FILTERS = {
  numeric: {
    charAllowed: /^[0-9]$/,
    pasteAllowed: /^[0-9]*$/,
    inputMode: 'numeric',
  },
  ip: {
    charAllowed: /^[0-9.]$/,
    pasteAllowed: /^[0-9.]*$/,
    inputMode: 'decimal',
  },
  alphanumeric: {
    charAllowed: /^[A-Za-z0-9._\-/:,=]$/,
    pasteAllowed: /^[A-Za-z0-9._\-/:,=]*$/,
    inputMode: 'text',
  },
  text: {
    charAllowed: /^[^0-9]$/,
    pasteAllowed: /^[^0-9]*$/,
    inputMode: 'text',
  },
};

// Human-readable warning for each blocked input type
const FIELD_TYPE_MESSAGES = {
  numeric: 'This field only accepts numbers (digits 0–9).',
  ip:      'This field only accepts an IPv4 address (e.g. 192.168.1.1) — digits and dots only.',
  alphanumeric: 'This field accepts letters, numbers, and . _ - / : , = only — other special characters are not allowed.',
  text:    'This field only accepts letters — numbers are not allowed.',
};

// Shared timer so rapid keystrokes don't stack multiple hide-timers
let _filterFeedbackTimer = null;

/**
 * Show a warning in the q-field-feedback element for ~2.5 seconds.
 * Uses the same "error" style already defined for validation messages.
 */
function showFilterWarning(message) {
  const feedbackEl = document.getElementById('q-field-feedback');
  if (!feedbackEl) return;

  feedbackEl.textContent = message;
  feedbackEl.className = 'q-field-feedback error';
  feedbackEl.style.display = 'flex';

  if (_filterFeedbackTimer) clearTimeout(_filterFeedbackTimer);
  _filterFeedbackTimer = setTimeout(() => {
    // Only hide if this warning is still showing (don't clobber a "Saving…" or "✓ Saved" message)
    if (feedbackEl.classList.contains('error') && feedbackEl.textContent === message) {
      feedbackEl.style.display = 'none';
    }
    _filterFeedbackTimer = null;
  }, 2500);
}

function applyInputTypeFilter(inputEl, inputType) {
  const filter = FIELD_TYPE_FILTERS[inputType];
  if (!filter) return;

  if (filter.inputMode) inputEl.setAttribute('inputmode', filter.inputMode);

  inputEl.addEventListener('beforeinput', (e) => {
    if (e.data == null) return;
    if (!filter.charAllowed.test(e.data)) {
      e.preventDefault();
      showFilterWarning(FIELD_TYPE_MESSAGES[inputType] || 'Invalid character for this field.');
    }
  });

  inputEl.addEventListener('paste', (e) => {
    const clipboard = e.clipboardData || window.clipboardData;
    const pasted = clipboard ? clipboard.getData('text') : '';
    if (!filter.pasteAllowed.test(pasted)) {
      e.preventDefault();
      showFilterWarning(
        (FIELD_TYPE_MESSAGES[inputType] || 'Invalid content for this field.') +
        ' The pasted text contains disallowed characters.'
      );
    }
  });
}


// ---------------------------------------------------------------------
// Master Questionnaire Definition (Matches backend questionnaire.py)
// ---------------------------------------------------------------------
const STATIC_SECTIONS_SPEC = [
  {
    category: 'Logical Design Data',
    fields: [
      // General
      { name: 'ldd_version_build', label: 'Version (Build)', required: true, input_type: 'alphanumeric', question: 'What is the version (build) number?' },
      { name: 'ldd_system_type', label: 'System type', required: true, input_type: 'text', question: 'What is the system type?' },
      { name: 'ldd_site_name', label: 'Site Name', required: true, input_type: 'text', question: 'What is the site name?' },
      { name: 'ldd_anycloud_tenant_name', label: 'AnyCloud Tenant name', required: true, input_type: 'alphanumeric', question: 'What is the AnyCloud Tenant name?' },
      { name: 'ldd_anycloud_cnf_namespace', label: 'AnyCloud Tenant cnf namespace', required: false, input_type: 'alphanumeric', question: 'What is the AnyCloud Tenant cnf namespace?' },
      { name: 'ldd_anycloud_admin_namespace', label: 'AnyCloud Tenant admin namespace', required: false, input_type: 'alphanumeric', question: 'What is the AnyCloud Tenant admin namespace?' },
      { name: 'ldd_tenant_admin_username', label: 'Tenant admin user name', required: false, input_type: 'alphanumeric', question: 'What is the tenant admin user name?' },
      { name: 'ldd_hostname', label: 'Hostname', required: false, input_type: 'alphanumeric', question: 'What is the hostname?' },
      // FAFCNF Pre-Requisites
      { name: 'prereq_caas_resources', label: 'CaaS resources', required: false, input_type: 'alphanumeric', question: 'What are the CaaS resources requirements?' },
      { name: 'prereq_kubeconfig', label: 'Service account - kubeconfig file', required: false, input_type: 'alphanumeric', question: 'Provide the service account kubeconfig file / path:' },
      { name: 'prereq_namespace', label: 'Namespace', required: false, input_type: 'alphanumeric', question: 'What is the Kubernetes namespace?' },
      { name: 'prereq_container_registry', label: 'Container Registry', required: false, input_type: 'alphanumeric', question: 'What is the Container Registry URL / details?' },
      { name: 'prereq_networking_plugin_types', label: 'Networking - Plugin types', required: false, input_type: 'text', question: 'What networking plugin types are used?' },
      { name: 'prereq_networking_citm', label: 'Networking - CITM (Ingress Controller)', required: false, input_type: 'alphanumeric', question: 'What is the CITM (Ingress Controller) configuration?' },
      { name: 'prereq_networking_egress', label: 'Networking - Egress', required: false, input_type: 'alphanumeric', question: 'What is the networking egress configuration?' },
      { name: 'prereq_prerequisite_charts', label: 'Installation of Pre-Requisite Charts', required: false, input_type: 'alphanumeric', question: 'What prerequisite Helm charts need to be installed?' },
      { name: 'prereq_networking_dns', label: 'Networking - DNS', required: false, input_type: 'alphanumeric', question: 'What is the DNS configuration / IP?' },
      { name: 'prereq_networking_vip', label: 'Networking - VIP', required: false, input_type: 'alphanumeric', question: 'What is the Virtual IP (VIP) configuration?' },
      { name: 'prereq_certificates', label: 'Certificates', required: false, input_type: 'text', question: 'What certificates are required?' },
      { name: 'prereq_node_labels', label: 'Node - Labels', required: false, input_type: 'alphanumeric', question: 'What node labels should be applied?' },
      { name: 'prereq_node_storage', label: 'Node - Storage', required: false, input_type: 'alphanumeric', question: 'What node storage configuration is required?' },
      { name: 'prereq_node_ports', label: 'Node - Ports', required: false, input_type: 'alphanumeric', question: 'What node ports are configured?' },
      { name: 'prereq_logs', label: 'Logs', required: false, input_type: 'alphanumeric', question: 'What is the logging configuration?' },
      { name: 'prereq_node_edge_pods', label: 'Node - Edge Pods', required: false, input_type: 'alphanumeric', question: 'What edge pods are deployed on nodes?' },
      { name: 'prereq_storage', label: 'Storage', required: false, input_type: 'alphanumeric', question: 'What storage configuration is used?' },
      { name: 'prereq_node_timezone', label: 'Node file - TimeZone', required: false, input_type: 'alphanumeric', question: 'What is the node timezone setting?' },

      // Control 1
      { name: 'subnet_count', label: 'How many subnets do you have?', required: true, input_type: 'numeric', type: 'number', min: 0, max: 2, question: 'How many subnets do you have (0-2)?' }
    ]
  },
  {
    category: 'Subnet Allocation',
    isDynamic: true,
    controlName: 'subnet_count',
    generator: (count) => {
      const c = Math.max(0, Math.min(parseInt(count) || 0, 2));
      const list = [];
      for (let i = 1; i <= c; i++) {
        list.push(
          { name: `net_${i}_network`, label: `Network ${i} - Name`, required: true, input_type: 'alphanumeric', question: `What is the name for Network ${i}?` },
          { name: `net_${i}_vlan_id`, label: `Network ${i} - VLAN Id`, required: true, input_type: 'numeric', question: `What is the VLAN ID for Network ${i}?` },
          { name: `net_${i}_gateway`, label: `Network ${i} - Gateway`, required: true, input_type: 'ip', question: `What is the Gateway IP for Network ${i}?` },
          { name: `net_${i}_routed_pe`, label: `Network ${i} - Routed at PE`, required: true, input_type: 'text', question: `Is Network ${i} routed at PE?` }
        );
      }
      return list;
    }
  },
  {
    category: 'IP Assignments',
    controlField: { name: 'ipassign_count', label: 'How many IP assignments do you have?', required: true, input_type: 'numeric', type: 'number', min: 0, max: 3, question: 'How many IP assignments do you have (0-3)?' },
    isDynamic: true,
    controlName: 'ipassign_count',
    generator: (count) => {
      const c = Math.max(0, Math.min(parseInt(count) || 0, 3));
      const list = [];
      for (let i = 1; i <= c; i++) {
        list.push(
          { name: `ipassign_${i}_host`, label: `IP Assignment ${i} - Host`, required: true, input_type: 'alphanumeric', question: `What is the host for IP Assignment ${i}?` },
          { name: `ipassign_${i}_interface`, label: `IP Assignment ${i} - Interface`, required: true, input_type: 'alphanumeric', question: `What is the interface for IP Assignment ${i}?` },
          { name: `ipassign_${i}_ip`, label: `IP Assignment ${i} - IP Address`, required: true, input_type: 'ip', question: `What is the IP address for IP Assignment ${i}?` },
          { name: `ipassign_${i}_mask`, label: `IP Assignment ${i} - Mask`, required: true, input_type: 'ip', question: `What is the subnet mask for IP Assignment ${i}?` },
          { name: `ipassign_${i}_gateway`, label: `IP Assignment ${i} - Gateway`, required: true, input_type: 'ip', question: `What is the gateway IP for IP Assignment ${i}?` },
          { name: `ipassign_${i}_fqdn`, label: `IP Assignment ${i} - FQDN`, required: true, input_type: 'alphanumeric', question: `What is the FQDN for IP Assignment ${i}?` },
          { name: `ipassign_${i}_remark`, label: `IP Assignment ${i} - Remark`, required: false, input_type: 'alphanumeric', question: `What is the remark for IP Assignment ${i}?` }
        );
      }
      return list;
    }
  },
  {
    category: 'Networks and VLANs - Network Services',
    fields: [
      { name: 'svc_dns_primary', label: 'DNS primary server - IP Address', required: false, input_type: 'ip', question: 'What is the primary DNS server IP address?' },
      { name: 'svc_dns_secondary', label: 'DNS secondary server - IP Address', required: false, input_type: 'ip', question: 'What is the secondary DNS server IP address?' },
      { name: 'svc_ntp1', label: 'NTP Server 1 - IP Address', required: false, input_type: 'ip', question: 'What is the NTP Server 1 IP address?' },
      { name: 'svc_ntp2', label: 'NTP Server 2 - IP Address', required: false, input_type: 'ip', question: 'What is the NTP Server 2 IP address?' }
    ]
  },
  {
    category: 'Access Details',
    controlField: { name: 'access_count', label: 'How many access logins do you have?', required: true, input_type: 'numeric', type: 'number', min: 0, max: 5, question: 'How many access logins do you have (0-5)?' },
    isDynamic: true,
    controlName: 'access_count',
    generator: (count) => {
      const c = Math.max(0, Math.min(parseInt(count) || 0, 5));
      const list = [];
      for (let i = 1; i <= c; i++) {
        list.push(
          { name: `access_${i}_login`, label: `Login ${i}`, required: true, input_type: 'alphanumeric', question: `What is the login identifier for Login ${i}?` },
          { name: `access_${i}_site`, label: `Login ${i} - Site`, required: true, input_type: 'alphanumeric', question: `What is the site name for Login ${i}?` },
          { name: `access_${i}_url`, label: `Login ${i} - URL`, required: true, input_type: 'alphanumeric', question: `What is the URL for Login ${i}?` },
          { name: `access_${i}_portal_account`, label: `Login ${i} - AnyCloud Portal Account`, required: true, input_type: 'alphanumeric', question: `What is the AnyCloud Portal Account for Login ${i}?` },
          { name: `access_${i}_cli_account`, label: `Login ${i} - AnyCloud CLI Account`, required: true, input_type: 'alphanumeric', question: `What is the AnyCloud CLI Account for Login ${i}?` }
        );
      }
      return list;
    }
  },
  {
    category: 'Subscriber Details',
    controlField: { name: 'subscriber_count', label: 'How many subscribers do you have?', required: true, input_type: 'numeric', type: 'number', min: 0, max: 4, question: 'How many subscribers do you have (0-4)?' },
    isDynamic: true,
    controlName: 'subscriber_count',
    generator: (count) => {
      const c = Math.max(0, Math.min(parseInt(count) || 0, 4));
      const list = [];
      for (let n = 1; n <= c; n++) {
        list.push(
          { name: `sub${n}_msisdn`, label: `Subscriber ${n} - msisdn`, required: true, input_type: 'numeric', question: `What is the MSISDN for Subscriber ${n}?` },
          { name: `sub${n}_imsi`, label: `Subscriber ${n} - imsi`, required: true, input_type: 'numeric', question: `What is the IMSI for Subscriber ${n}?` },
          { name: `sub${n}_imei`, label: `Subscriber ${n} - imei`, required: true, input_type: 'numeric', question: `What is the IMEI for Subscriber ${n}?` },
          { name: `sub${n}_serial_number`, label: `Subscriber ${n} - Serial Number`, required: true, input_type: 'alphanumeric', question: `What is the Serial Number for Subscriber ${n}?` },
          { name: `sub${n}_ue_model`, label: `Subscriber ${n} - UE Model`, required: true, input_type: 'alphanumeric', question: `What is the UE Model for Subscriber ${n}?` },
          { name: `sub${n}_android_version`, label: `Subscriber ${n} - Android Version`, required: true, input_type: 'alphanumeric', question: `What is the Android Version for Subscriber ${n}?` },
          { name: `sub${n}_voicemail_number`, label: `Subscriber ${n} - Voicemail Number`, required: false, input_type: 'numeric', question: `What is the Voicemail Number for Subscriber ${n}?` }
        );
      }
      return list;
    }
  },
  {
    category: 'Power Requirements',
    fields: [
      { name: 'power_1_spec', label: 'Laptop - Actual Spec', required: false, input_type: 'alphanumeric', question: 'What is the actual power spec for the Laptop?' },
      { name: 'power_2_spec', label: 'USB HUB - Actual Spec', required: false, input_type: 'alphanumeric', question: 'What is the actual power spec for the USB HUB?' }
    ]
  },
  {
    category: 'Resources (FAFCNF PODs)',
    controlField: { name: 'resource_pod_count', label: 'How many FAFCNF PODs do you have?', required: true, input_type: 'numeric', type: 'number', min: 0, question: 'How many FAFCNF PODs do you have?' },
    isDynamic: true,
    controlName: 'resource_pod_count',
    generator: (count) => {
      const c = Math.max(0, parseInt(count) || 0);
      const list = [];
      for (let i = 1; i <= c; i++) {
        list.push(
          { name: `pod_${i}_required`, label: `POD ${i} - Required?`, required: true, input_type: 'text', question: `Is FAFCNF POD ${i} required?` },
          { name: `pod_${i}_name`, label: `POD ${i} - Name`, required: true, input_type: 'alphanumeric', question: `What is the name of POD ${i}?` },
          { name: `pod_${i}_cpu_vcpu`, label: `POD ${i} - CPU (VCPU)`, required: true, input_type: 'numeric', question: `What is the CPU (vCPU) requirement for POD ${i}?` },
          { name: `pod_${i}_memory_mi`, label: `POD ${i} - Memory (Mi)`, required: true, input_type: 'numeric', question: `What is the Memory (Mi) requirement for POD ${i}?` },
          { name: `pod_${i}_storage_gi`, label: `POD ${i} - Storage (Gi)`, required: true, input_type: 'numeric', question: `What is the Storage (Gi) requirement for POD ${i}?` }
        );
      }
      return list;
    }
  },
  {
    category: 'Rack and Cabling Details',
    fields: [
      { name: 'rack_leafswitch1_uposition', label: 'Leaf Switch 1 - Rack U-Position', required: true, input_type: 'alphanumeric', question: 'What is the rack U-Position for Leaf Switch 1?' },
      { name: 'rack_leafswitch1_interface', label: 'Leaf Switch 1 - Interface', required: true, input_type: 'alphanumeric', question: 'What is the interface for Leaf Switch 1?' },
      { name: 'rack_leafswitch1_nic', label: 'Leaf Switch 1 - NIC', required: true, input_type: 'alphanumeric', question: 'What is the NIC for Leaf Switch 1?' },
      { name: 'rack_controller1_uposition', label: 'Controller 1 - Rack U-Position', required: true, input_type: 'alphanumeric', question: 'What is the rack U-Position for Controller 1?' },
      { name: 'rack_controller1_port', label: 'Controller 1 - Port Mapping', required: true, input_type: 'alphanumeric', question: 'What is the port mapping for Controller 1?' },
      { name: 'rack_controller2_uposition', label: 'Controller 2 - Rack U-Position', required: true, input_type: 'alphanumeric', question: 'What is the rack U-Position for Controller 2?' },
      { name: 'rack_controller2_port', label: 'Controller 2 - Port Mapping', required: true, input_type: 'alphanumeric', question: 'What is the port mapping for Controller 2?' },
      { name: 'rack_controller3_uposition', label: 'Controller 3 - Rack U-Position', required: true, input_type: 'alphanumeric', question: 'What is the rack U-Position for Controller 3?' },
      { name: 'rack_controller3_port', label: 'Controller 3 - Port Mapping', required: true, input_type: 'alphanumeric', question: 'What is the port mapping for Controller 3?' },
      { name: 'rack_compute1_uposition', label: 'Compute 1 - Rack U-Position', required: true, input_type: 'alphanumeric', question: 'What is the rack U-Position for Compute 1?' },
      { name: 'rack_compute1_port', label: 'Compute 1 - Port Mapping', required: true, input_type: 'alphanumeric', question: 'What is the port mapping for Compute 1?' }
    ]
  },
  {
    category: 'Supported UEs',
    fields: [
      { name: 'supported_ue_models', label: 'Supported UE Models (comma-separated list)', required: true, input_type: 'alphanumeric', question: 'What are the supported UE models (comma-separated list)?' }
    ]
  },
  {
    category: 'Version History',
    fields: [
      { name: 'version_author', label: 'Your name (for Version History log)', required: true, input_type: 'text', question: 'What is your name (for Version History log)?' },
      { name: 'version_summary', label: 'Summary of changes made', required: false, input_type: 'alphanumeric', question: 'Provide a summary of changes made in this version:' }
    ]
  }
];

// ---------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------
let sessionId = null;
let savedAnswers = {};
let activeCategories = [];      // Evaluated array of { category, fields: [...] }
let flatQuestions = [];         // Flat array of active questions in order
let currentQuestionIndex = 0;
let searchQuery = '';
let collapsedCategories = {};   // categoryName -> boolean
let mode = 'loading';           // 'form' | 'review' | 'done' | 'loading' | 'error'
let isSaving = false;
let gateProgress = { answered: 0, total: 51, complete: false };

// Auto-save interval timer per field (keyed by field name)
let _autoSaveTimers = {};

/**
 * Get debounce delay in ms from the autoSaveInterval setting.
 * 'realtime' → 0 (save on blur instead)
 * '30s'      → 30000
 * '1m'       → 60000
 * '5m'       → 300000
 */
function getAutoSaveDelayMs() {
  const interval = window.NokiaSettings ? window.NokiaSettings.get('autoSaveInterval', 'realtime') : 'realtime';
  switch (interval) {
    case '30s': return 30000;
    case '1m':  return 60000;
    case '5m':  return 300000;
    default:    return 0; // realtime — handled by blur
  }
}

/**
 * Schedule a debounced auto-save for a field.
 * If delay is 0 (realtime) this does nothing — blur handles it.
 */
function scheduleAutoSave(field, inputEl) {
  const delay = getAutoSaveDelayMs();
  if (delay === 0) return; // realtime: blur handles it

  if (_autoSaveTimers[field.name]) {
    clearTimeout(_autoSaveTimers[field.name]);
  }
  _autoSaveTimers[field.name] = setTimeout(async () => {
    const shouldAutoSave = window.NokiaSettings ? window.NokiaSettings.get('autoSaveResponses', true) : true;
    if (shouldAutoSave) {
      await saveSingleField(field, inputEl.value);
    }
    delete _autoSaveTimers[field.name];
  }, delay);
}

// ---------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', async () => {
  if (window.NokiaSidebar) {
    await window.NokiaSidebar.renderSidebar('reports');
  }

  sessionId = getSessionIdFromUrl();
  if (!sessionId && window.NokiaSidebar) {
    const active = window.NokiaSidebar.getActiveReport();
    if (active) sessionId = active.sessionId;
  }

  if (!sessionId) {
    showError('No report selected. Please open this questionnaire from the Reports page.');
    return;
  }

  wireEventListeners();
  loadReportName();
  await loadSavedAnswers();
  await refreshProgress();
  rebuildActiveQuestions();

  // Find first unanswered question to resume, or start at index 0
  const firstUnanswered = flatQuestions.findIndex(q => !isFieldAnswered(q.name));
  currentQuestionIndex = firstUnanswered !== -1 ? firstUnanswered : 0;

  setMode('form');
  renderCurrentQuestion();
  renderNavigationSidebar();
});

function getSessionIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('session_id');
}

function wireEventListeners() {
  document.getElementById('q-exit-btn')?.addEventListener('click', exitQuestionnaire);
  document.getElementById('q-cancel-btn')?.addEventListener('click', exitQuestionnaire);
  document.getElementById('q-prev-btn')?.addEventListener('click', goToPreviousQuestion);
  document.getElementById('q-save-btn')?.addEventListener('click', saveAndAdvance);
  document.getElementById('q-review-back-btn')?.addEventListener('click', () => setMode('form'));
  document.getElementById('q-submit-btn')?.addEventListener('click', finalSubmit);

  // Topbar "Generate LDD Report" button — generates from any point in the questionnaire
  const topbarBtn = document.getElementById('topbar-generate-btn');
  if (topbarBtn) {
    topbarBtn.addEventListener('click', async () => {
      await flushActiveInputSave(); // save any typed-but-not-blurred value first
      await generateReportAndUnlock(topbarBtn, 'Generate LDD Report');
    });
  }

  const searchInput = document.getElementById('q-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderNavigationSidebar();
    });
  }
}


// ---------------------------------------------------------------------
// Backend Data Loading & Saving
// ---------------------------------------------------------------------
async function loadSavedAnswers() {
  try {
    const res = await fetch(`${Q_ANSWERS_URL}?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    savedAnswers = data.answers || {};
  } catch (err) {
    console.error('Could not load saved answers:', err.message);
  }
}

async function loadReportName() {
  const el = document.getElementById('q-report-name');
  if (!el) return;
  try {
    const res = await fetch(`${Q_API_BASE}/reports/${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const report = await res.json();
    if (report && report.name) el.textContent = report.name;
  } catch (err) {
    console.error('Could not load report name:', err.message);
  }
}

async function refreshProgress() {
  try {
    const res = await fetch(`${Q_PROGRESS_URL}?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) return;
    const data = await res.json();
    gateProgress = data;

    // Refresh sidebar badge if available
    if (window.NokiaSidebar && typeof window.NokiaSidebar.refreshStatus === 'function') {
      window.NokiaSidebar.refreshStatus();
    }
  } catch (err) {
    console.error('Could not refresh progress:', err.message);
  }
}

// ---------------------------------------------------------------------
// Dynamic Question Resolution
// ---------------------------------------------------------------------
function rebuildActiveQuestions() {
  activeCategories = [];
  flatQuestions = [];

  STATIC_SECTIONS_SPEC.forEach(sectionSpec => {
    const categoryName = sectionSpec.category;
    let fields = [];

    if (sectionSpec.controlField) {
      fields.push({
        ...sectionSpec.controlField,
        category: categoryName
      });
    }

    if (sectionSpec.fields) {
      sectionSpec.fields.forEach(f => {
        fields.push({
          ...f,
          category: categoryName
        });
      });
    }

    if (sectionSpec.isDynamic && sectionSpec.generator) {
      const countVal = savedAnswers[sectionSpec.controlName] || 0;
      const dynamicFields = sectionSpec.generator(countVal);
      dynamicFields.forEach(f => {
        fields.push({
          ...f,
          category: categoryName
        });
      });
    }

    if (fields.length > 0) {
      activeCategories.push({
        category: categoryName,
        fields
      });
      fields.forEach(f => flatQuestions.push(f));
    }
  });

  // Stamp 1-based continuous indices
  flatQuestions.forEach((q, idx) => {
    q.overallIndex = idx + 1;
  });
}

function isFieldAnswered(fieldName) {
  const val = savedAnswers[fieldName];
  return val != null && String(val).trim() !== '';
}

// ---------------------------------------------------------------------
// Left Navigation Sidebar Rendering
// ---------------------------------------------------------------------
function renderNavigationSidebar() {
  const listEl = document.getElementById('q-nav-list');
  if (!listEl) return;

  const totalCount = flatQuestions.length;
  const answeredCount = flatQuestions.filter(q => isFieldAnswered(q.name)).length;
  const remainingCount = Math.max(0, totalCount - answeredCount);
  const pct = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;

  // Header Progress box
  const progAnswered = document.getElementById('q-prog-answered');
  const progTotal = document.getElementById('q-prog-total');
  const progRemaining = document.getElementById('q-prog-remaining');
  const progFill = document.getElementById('q-progress-fill');

  if (progAnswered) progAnswered.textContent = answeredCount;
  if (progTotal) progTotal.textContent = totalCount;
  if (progFill) progFill.style.width = `${pct}%`;

  if (progRemaining) {
    if (remainingCount === 0) {
      progRemaining.textContent = 'All questions completed';
      progRemaining.classList.add('complete');
    } else {
      progRemaining.textContent = `${remainingCount} questions remaining`;
      progRemaining.classList.remove('complete');
    }
  }

  // Render Category Groups
  let html = '';

  activeCategories.forEach((catGroup, groupIdx) => {
    const isCollapsed = Boolean(collapsedCategories[catGroup.category]);
    const catFields = catGroup.fields;
    const catAnswered = catFields.filter(f => isFieldAnswered(f.name)).length;
    const catTotal = catFields.length;
    const isCatComplete = catAnswered === catTotal && catTotal > 0;

    // Filter questions if search is active
    let visibleFields = catFields;
    if (searchQuery) {
      visibleFields = catFields.filter(f =>
        f.label.toLowerCase().includes(searchQuery) ||
        (f.question && f.question.toLowerCase().includes(searchQuery)) ||
        f.name.toLowerCase().includes(searchQuery)
      );
      if (visibleFields.length === 0) return; // Hide category if no match
    }

    html += `
      <div class="q-category-group ${isCollapsed && !searchQuery ? 'collapsed' : ''}" data-category="${escapeAttr(catGroup.category)}">
        <div class="q-category-header" onclick="toggleCategory('${escapeAttr(catGroup.category)}')">
          <div class="q-category-info">
            <svg class="q-category-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="m6 9 6 6 6-6"/>
            </svg>
            <div class="q-category-text">
              <div class="q-category-name">${escapeHtml(catGroup.category)}</div>
              <div class="q-category-count-sub">${catTotal} questions</div>
            </div>
          </div>
          <span class="q-category-badge ${isCatComplete ? 'complete' : ''}">${catAnswered}/${catTotal}</span>
        </div>
        <div class="q-category-items">
    `;

    visibleFields.forEach(f => {
      const qIndex = flatQuestions.findIndex(q => q.name === f.name);
      const isCurrent = qIndex === currentQuestionIndex && mode === 'form';
      const isAnswered = isFieldAnswered(f.name);

      let iconHtml = '';
      if (isCurrent) {
        iconHtml = '<span class="q-nav-item-icon current">→</span>';
      } else if (isAnswered) {
        iconHtml = '<span class="q-nav-item-icon answered">✓</span>';
      } else {
        iconHtml = '<span class="q-nav-item-icon unanswered">!</span>';
      }

      html += `
        <div class="q-nav-item ${isCurrent ? 'active' : ''}" onclick="jumpToQuestion(${qIndex})">
          ${iconHtml}
          <span class="q-nav-item-label">${f.overallIndex}. ${escapeHtml(f.label)}</span>
        </div>
      `;
    });

    html += `
        </div>
      </div>
    `;
  });

  if (searchQuery && html.trim() === '') {
    html = `<div style="text-align:center; padding: 24px 10px; color:#94a3b8; font-size:12.5px;">No questions matching "${escapeHtml(searchQuery)}"</div>`;
  }

  listEl.innerHTML = html;
}

window.toggleCategory = function(catName) {
  collapsedCategories[catName] = !collapsedCategories[catName];
  renderNavigationSidebar();
};

window.jumpToQuestion = async function(idx) {
  if (idx < 0 || idx >= flatQuestions.length) return;
  await flushActiveInputSave();
  currentQuestionIndex = idx;
  setMode('form');
  renderCurrentQuestion();
  renderNavigationSidebar();
  scrollActiveNavItemIntoView();
};

function scrollActiveNavItemIntoView() {
  setTimeout(() => {
    const activeItem = document.querySelector('.q-nav-item.active');
    if (activeItem) {
      activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, 50);
}

// ---------------------------------------------------------------------
// Right Main Area: Render Single Question View
// ---------------------------------------------------------------------
function renderCurrentQuestion() {
  if (flatQuestions.length === 0) return;
  if (currentQuestionIndex >= flatQuestions.length) {
    currentQuestionIndex = flatQuestions.length - 1;
  }

  const q = flatQuestions[currentQuestionIndex];
  const totalCount = flatQuestions.length;

  // Breadcrumb & Counter
  const breadcrumbEl = document.getElementById('q-section-breadcrumb');
  const counterEl = document.getElementById('q-question-counter');
  if (breadcrumbEl) breadcrumbEl.textContent = q.category.toUpperCase();
  if (counterEl) counterEl.textContent = `Question ${q.overallIndex} of ${totalCount}`;

  // Sublabel & Title
  const sublabelEl = document.getElementById('q-field-sublabel');
  const titleEl = document.getElementById('q-field-title');
  if (sublabelEl) sublabelEl.textContent = q.label.toUpperCase();
  if (titleEl) titleEl.textContent = q.question || `What is the ${q.label}?`;

  // Input slot
  const inputSlot = document.getElementById('q-input-slot');
  const feedbackEl = document.getElementById('q-field-feedback');
  if (inputSlot) {
    inputSlot.classList.remove('invalid');
    inputSlot.innerHTML = '';
  }
  if (feedbackEl) {
    feedbackEl.style.display = 'none';
    feedbackEl.textContent = '';
    feedbackEl.className = 'q-field-feedback';
  }

  const savedValue = savedAnswers[q.name] ?? '';
  let inputEl;

  if (q.type === 'number') {
    inputEl = document.createElement('input');
    inputEl.type = 'number';
    inputEl.className = 'q-input-number';
    inputEl.placeholder = 'Enter a number...';
    if (q.min != null) inputEl.min = q.min;
    if (q.max != null) inputEl.max = q.max;
    inputEl.value = savedValue;
  } else if (q.type === 'select' && Array.isArray(q.options)) {
    inputEl = document.createElement('select');
    inputEl.className = 'q-select';
    inputEl.innerHTML = `<option value="">Select an option...</option>` +
      q.options.map(opt => `<option value="${escapeAttr(opt)}" ${opt === savedValue ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('');
  } else if (q.type === 'radio' && Array.isArray(q.options)) {
    const radioGroup = document.createElement('div');
    radioGroup.className = 'q-radio-group';
    q.options.forEach(opt => {
      const optId = `${q.name}-${opt}`;
      const isChecked = opt === savedValue;
      radioGroup.innerHTML += `
        <label class="q-radio-card ${isChecked ? 'selected' : ''}" for="${optId}">
          <input type="radio" id="${optId}" name="${q.name}" value="${escapeAttr(opt)}" ${isChecked ? 'checked' : ''}>
          <span class="q-radio-label">${escapeHtml(opt)}</span>
        </label>
      `;
    });
    inputSlot.appendChild(radioGroup);

    radioGroup.querySelectorAll('input[type="radio"]').forEach(r => {
      r.addEventListener('change', async () => {
        radioGroup.querySelectorAll('.q-radio-card').forEach(c => c.classList.remove('selected'));
        r.closest('.q-radio-card')?.classList.add('selected');
        await saveSingleField(q, r.value);
      });
    });
    renderFooterButtons();
    return;
  } else {
    // Large spacious textarea by default for comfortable typing
    inputEl = document.createElement('textarea');
    inputEl.className = 'q-textarea';
    inputEl.placeholder = 'Enter your answer here...';
    inputEl.value = savedValue;
  }

  inputEl.id = `q-input-${q.name}`;
  inputEl.name = q.name;

  // Clear errors on user input
  inputEl.addEventListener('input', () => {
    inputSlot.classList.remove('invalid');
    if (feedbackEl) feedbackEl.style.display = 'none';
  });

  // Live keystroke filtering for allowed character types
  if (q.input_type) {
    applyInputTypeFilter(inputEl, q.input_type);
  }

  // Autosave: on blur always save (guards against navigation away losing data)
  // On input: schedule debounced auto-save based on autoSaveInterval setting
  const commitEvent = inputEl.tagName === 'SELECT' ? 'change' : 'blur';
  inputEl.addEventListener(commitEvent, async () => {
    const shouldAutoSave = window.NokiaSettings ? window.NokiaSettings.get('autoSaveResponses', true) : true;
    if (shouldAutoSave) {
      // Cancel any pending debounce timer — we're saving right now on blur
      if (_autoSaveTimers[q.name]) {
        clearTimeout(_autoSaveTimers[q.name]);
        delete _autoSaveTimers[q.name];
      }
      await saveSingleField(q, inputEl.value);
    } else {
      savedAnswers[q.name] = (inputEl.value || '').trim();
    }
  });

  // For non-select inputs: also schedule a debounced auto-save on keystroke
  // (only relevant when autoSaveInterval is 30s / 1m / 5m)
  if (inputEl.tagName !== 'SELECT') {
    inputEl.addEventListener('input', () => {
      const shouldAutoSave = window.NokiaSettings ? window.NokiaSettings.get('autoSaveResponses', true) : true;
      if (shouldAutoSave) {
        scheduleAutoSave(q, inputEl);
      }
    });
  }

  inputSlot.appendChild(inputEl);
  renderFooterButtons();
}

function renderFooterButtons() {
  const prevBtn = document.getElementById('q-prev-btn');
  const saveBtn = document.getElementById('q-save-btn');
  const unlockBadge = document.getElementById('q-unlock-badge');
  const unlockText = document.getElementById('q-unlock-text');

  if (prevBtn) {
    prevBtn.disabled = currentQuestionIndex === 0;
  }

  if (saveBtn) {
    saveBtn.disabled = false;
    const isLast = currentQuestionIndex === flatQuestions.length - 1;
    saveBtn.textContent = isLast ? 'Save & Review →' : ' Next →';
  }

  // Update unlock badge based on gateProgress
  if (unlockBadge && unlockText) {
    const remainingGate = Math.max(0, gateProgress.total - gateProgress.answered);
    if (gateProgress.complete || remainingGate === 0) {
      unlockBadge.classList.add('unlocked');
      unlockBadge.querySelector('.q-lock-icon').textContent = '🎉';
      unlockText.textContent = 'AI Chat is fully unlocked!';
    } else {
      unlockBadge.classList.remove('unlocked');
      unlockBadge.querySelector('.q-lock-icon').textContent = '🔒';
      unlockText.textContent = `${remainingGate} required questions remaining to unlock Chatbot`;
    }
  }
}

// ---------------------------------------------------------------------
// Save Logic (Individual field & Step advance)
// ---------------------------------------------------------------------
async function saveSingleField(field, rawValue) {
  const value = (rawValue || '').trim();
  const feedbackEl = document.getElementById('q-field-feedback');
  const inputSlot = document.getElementById('q-input-slot');

  if (!value) {
    savedAnswers[field.name] = '';
    return { success: true };
  }

  if (savedAnswers[field.name] === value) {
    return { success: true }; // unchanged
  }

  if (feedbackEl) {
    feedbackEl.textContent = 'Saving...';
    feedbackEl.className = 'q-field-feedback saving';
    feedbackEl.style.display = 'flex';
  }

  try {
    const res = await fetch(Q_SUBMIT_URL, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: sessionId,
        answers: { [field.name]: value }
      })
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    const invalid = result.fields_invalid || {};

    if (invalid[field.name]) {
      if (inputSlot) inputSlot.classList.add('invalid');
      if (feedbackEl) {
        feedbackEl.textContent = invalid[field.name];
        feedbackEl.className = 'q-field-feedback error';
        feedbackEl.style.display = 'flex';
      }
      return { success: false, error: invalid[field.name] };
    }

    savedAnswers[field.name] = value;
    if (inputSlot) inputSlot.classList.remove('invalid');

    const showSaveNote = window.NokiaSettings ? window.NokiaSettings.get('notifyQuestionnaireAutoSave', true) : true;
    if (feedbackEl) {
      if (showSaveNote) {
        feedbackEl.textContent = '✓ Saved';
        feedbackEl.className = 'q-field-feedback saved';
        feedbackEl.style.display = 'flex';
        setTimeout(() => {
          if (feedbackEl.textContent === '✓ Saved') feedbackEl.style.display = 'none';
        }, 1500);
      } else {
        feedbackEl.style.display = 'none';
      }
    }

    // If a count control field changed, dynamic sections expand/contract
    if (field.name.includes('_count')) {
      rebuildActiveQuestions();
    }

    await refreshProgress();
    renderNavigationSidebar();
    return { success: true };

  } catch (err) {
    console.error(`Autosave failed for ${field.name}:`, err.message);
    if (feedbackEl) {
      feedbackEl.textContent = `Save failed: ${err.message}`;
      feedbackEl.className = 'q-field-feedback error';
      feedbackEl.style.display = 'flex';
    }
    return { success: false, error: err.message };
  }
}

async function flushActiveInputSave() {
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
    active.blur();
    await new Promise(resolve => setTimeout(resolve, 200));
  }
}

async function saveAndAdvance() {
  if (isSaving) return;
  isSaving = true;

  const saveBtn = document.getElementById('q-save-btn');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
  }

  const q = flatQuestions[currentQuestionIndex];
  const inputEl = document.getElementById(`q-input-${q.name}`) || document.querySelector(`input[name="${q.name}"]:checked`);
  const val = inputEl ? inputEl.value.trim() : '';

  // Save if value present. Blank answers are simply skipped now — no
  // required-field check blocks navigation anymore, so the user can
  // move through the whole questionnaire leaving any field empty.
  if (val) {
    const saveRes = await saveSingleField(q, val);
    if (!saveRes.success) {
      if (saveBtn) {
        saveBtn.disabled = false;
        renderFooterButtons();
      }
      isSaving = false;
      return;
    }
  }

  isSaving = false;

  // Advance to next question or review mode
  if (currentQuestionIndex < flatQuestions.length - 1) {
    currentQuestionIndex++;
    renderCurrentQuestion();
    renderNavigationSidebar();
    scrollActiveNavItemIntoView();
  } else {
    enterReviewMode();
  }
}

async function goToPreviousQuestion() {
  if (currentQuestionIndex === 0) return;
  await flushActiveInputSave();
  currentQuestionIndex--;
  renderCurrentQuestion();
  renderNavigationSidebar();
  scrollActiveNavItemIntoView();
}

async function exitQuestionnaire() {
  await flushActiveInputSave();
  window.location.href = 'reports.html';
}

// ---------------------------------------------------------------------
// Review & Done Mode
// ---------------------------------------------------------------------
function enterReviewMode() {
  setMode('review');
  const listEl = document.getElementById('q-review-list');
  if (!listEl) return;

  let html = '';
  activeCategories.forEach(catGroup => {
    html += `
      <div class="q-review-section-card">
        <div class="q-review-section-header">
          <span class="q-review-section-title">${escapeHtml(catGroup.category)}</span>
        </div>
    `;

    catGroup.fields.forEach(f => {
      const qIndex = flatQuestions.findIndex(q => q.name === f.name);
      const val = savedAnswers[f.name];
      const valHtml = val ? escapeHtml(val) : '<span class="empty">Not answered</span>';

      html += `
        <div class="q-review-row">
          <span class="q-review-q">${f.overallIndex}. ${escapeHtml(f.label)}</span>
          <span class="q-review-a">${valHtml}</span>
          <button class="q-review-edit-btn" onclick="jumpToQuestion(${qIndex})">Edit</button>
        </div>
      `;
    });

    html += `</div>`;
  });

  listEl.innerHTML = html;
}

// Read report generation settings (mirrors reports.js getReportParams())
function getQReportParams() {
  if (!window.NokiaSettings) return '';
  const sq = window.NokiaSettings.get('saveQuestionnaireResponses', true);
  const sa = window.NokiaSettings.get('saveAdditionalQA', true);
  const ch = window.NokiaSettings.get('includeChatHistoryInReport', true);
  return `&save_questionnaire=${sq}&save_additional_qa=${sa}&include_chat_history=${ch}`;
}

/**
 * Generate the LDD Report Excel and unlock AI Chat.
 * Called both from the Submit button (review mode) and the topbar Generate button.
 * @param {HTMLElement|null} btn - The button to disable/restore (optional)
 * @param {string} originalLabel - Label to restore on the button after completion
 */
async function generateReportAndUnlock(btn, originalLabel) {
  if (btn) { btn.disabled = true; btn.textContent = 'Generating...'; }

  try {
    const url = `${Q_API_BASE}/report/generate?session_id=${encodeURIComponent(sessionId)}${getQReportParams()}`;

    // Open the download in a new tab — this is the only reliable cross-browser
    // way to trigger a file download from an async handler without getting
    // blocked by browser popup/download security restrictions.
    const downloadTab = window.open(url, '_blank');

    // Give the server a moment to generate the file, then check the report
    // status to confirm it was marked completed (unlocking AI Chat).
    await new Promise(resolve => setTimeout(resolve, 1500));

    // Verify the report was marked completed by checking its status
    try {
      const statusRes = await fetch(`${Q_API_BASE}/reports/${encodeURIComponent(sessionId)}`, { mode: 'cors' });
      if (statusRes.ok) {
        const reportData = await statusRes.json();
        // If status is completed, AI Chat is unlocked — show done screen
        if (reportData.status === 'completed') {
          const chatBtn = document.getElementById('q-done-chat-btn');
          if (chatBtn) chatBtn.href = `chatbot.html?session_id=${encodeURIComponent(sessionId)}`;
          setMode('done');
          if (window.NokiaSidebar && typeof window.NokiaSidebar.refreshStatus === 'function') {
            window.NokiaSidebar.refreshStatus();
          }
          return;
        }
      }
    } catch (_) { /* ignore status check errors */ }

    // Fallback: even if status check failed, the download tab was opened —
    // show done screen anyway since the generate URL was triggered successfully.
    const chatBtn = document.getElementById('q-done-chat-btn');
    if (chatBtn) chatBtn.href = `chatbot.html?session_id=${encodeURIComponent(sessionId)}`;
    setMode('done');
    if (window.NokiaSidebar && typeof window.NokiaSidebar.refreshStatus === 'function') {
      window.NokiaSidebar.refreshStatus();
    }

  } catch (err) {
    console.error('Report generation failed:', err.message);
    if (btn) { btn.disabled = false; btn.textContent = originalLabel; }
    alert(`Could not generate LDD Report.\n\nMake sure:\n1. FastAPI backend is running (uvicorn main:app --reload)\n2. LM Studio is open\n3. MySQL is running\n\nError: ${err.message}`);
  }
}

async function finalSubmit() {
  const btn = document.getElementById('q-submit-btn');
  await generateReportAndUnlock(btn, '✓ Submit Questionnaire');
}



// ---------------------------------------------------------------------
// Mode Switching & State Helpers
// ---------------------------------------------------------------------
function setMode(newMode) {
  mode = newMode;

  const loadingEl = document.getElementById('q-loading-state');
  const errorEl = document.getElementById('q-error-state');
  const modalCard = document.getElementById('q-modal-card');
  const formMode = document.getElementById('q-form-mode');
  const reviewMode = document.getElementById('q-review-mode');
  const doneMode = document.getElementById('q-done-mode');

  if (loadingEl) loadingEl.style.display = newMode === 'loading' ? 'block' : 'none';
  if (errorEl) errorEl.style.display = newMode === 'error' ? 'block' : 'none';
  if (modalCard) modalCard.style.display = (newMode === 'form' || newMode === 'review' || newMode === 'done') ? 'flex' : 'none';

  if (formMode) formMode.style.display = newMode === 'form' ? 'flex' : 'none';
  if (reviewMode) reviewMode.style.display = newMode === 'review' ? 'flex' : 'none';
  if (doneMode) doneMode.style.display = newMode === 'done' ? 'flex' : 'none';
}

function showError(message) {
  setMode('error');
  const el = document.getElementById('q-error-state');
  if (el) el.textContent = message;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

function escapeAttr(text) {
  return String(text ?? '').replace(/"/g, '&quot;');
}