/**
 * js/solution-discovery.js
 * ------------------------
 * Controller for the Nokia CNS Solution Discovery / Offerings Page.
 * Manages:
 *  - Grounded details for RMTS, MiniTAF, and TAF (derived from project documentation)
 *  - Offering modal / detail views with clean Nokia placeholders for future specs
 *  - Interactive "Help Me Choose" fit-finder calculator
 *  - Transition to existing questionnaire flow
 */

(function () {
  'use strict';

  // Grounded data verified from project files (mt.md, saf.md, faf.md, ldd_parameters.md)
  const OFFERING_DATA = {
    rmts: {
      code: 'RMTS',
      fullName: 'Remote Manual Test Solution',
      tag: 'Exploratory & Ad-hoc',
      shortDesc: 'A flexible, engineer-driven manual test execution model without automated script development overhead. Ideal for exploratory validation, early-stage feature testing, and complex edge cases.',
      highlights: [
        'Zero initial script automation overhead',
        'High flexibility — testers adapt dynamically',
        'Direct testbed interaction & checklist execution'
      ],
      overview: 'RMTS (Remote Manual Test Solution) allows telecom engineers to perform step-by-step test execution directly against the target testbed. It serves as the baseline entry point before workflows graduate to automated test suites.',
      capabilities: [
        'Manual execution of telecom test cases without script maintenance.',
        'Exploratory, edge-case, and low-frequency verification.',
        'Ad-hoc debugging and manual parameter adjustments on the fly.'
      ],
      prerequisites: [
        'Telecom test engineer with domain knowledge.',
        'Direct access credentials to the test environment / lab.',
        'Documented test case procedures and validation checklist.'
      ],
      dependencies: [
        'Target core/RAN network nodes operational.',
        'Valid test SIMs and User Equipment (UE) available.'
      ],
      scenarios: [
        'Initial feature validation prior to script development.',
        'Complex or non-repeatable edge cases.',
        'One-off regression sanity before automated test coverage is ready.'
      ]
    },

    minitaf: {
      code: 'MiniTAF',
      fullName: 'Mini Test Automation Framework',
      tag: 'Sanity & Rapid Gate',
      shortDesc: 'A fast, automated sanity verification framework focused on verifying core telecom network functions, interfaces, and service health immediately following deployments before committing to full test cycles.',
      highlights: [
        'High-speed automated execution for sanity gates',
        'Significantly lower setup overhead than full E2E',
        'Ideal post-build / deployment health verification'
      ],
      overview: 'MiniTAF (Sanity Automation Framework) provides a lightweight automated testing layer between manual testing and comprehensive cloud-native automation. It runs fast, essential sanity checks to confirm core services are alive.',
      capabilities: [
        'Automated execution of core sanity test suites.',
        'Rapid pass/fail feedback for CI/CD deployment triggers.',
        'Reduced human effort compared to manual testing.'
      ],
      prerequisites: [
        'Sanity test automation scripts repository configured.',
        'Test environment access and connectivity.',
        'CI/CD or trigger mechanism for post-build execution.'
      ],
      dependencies: [
        'Testbed nodes reachable and baseline network routing configured.'
      ],
      scenarios: [
        'Post-deployment / patch sanity validation.',
        'Fast gate checks prior to launching comprehensive regression suites.',
        'Continuous sanity monitoring across staging environments.'
      ]
    },

    taf: {
      code: 'TAF',
      fullName: 'Test Automation Framework',
      tag: 'Full Cloud-Native E2E',
      shortDesc: 'A comprehensive, cloud-native automated test framework deployed on AnyCloud (FAFCNF) for complete end-to-end regression, multi-subscriber traffic generation, and deep telecom protocol validation.',
      highlights: [
        'Full end-to-end automation with zero manual steps',
        'Cloud-native deployment (FAFCNF on AnyCloud)',
        'Subscriber (IMSI/IMEI) & network-level (VLAN/IP) scaling'
      ],
      overview: 'TAF (Full Automation Framework) is the most comprehensive solution, executing end-to-end telecom test suites on cloud-native infrastructure. It provides full coverage for subscriber flows, protocol compliance, and multi-site topologies.',
      capabilities: [
        'End-to-end automated test execution without manual intervention.',
        'Subscriber-level traffic simulation (IMSI, IMEI, MSISDN, UE models).',
        'Network-level multi-VLAN, subnet, and CaaS pod quota orchestration.'
      ],
      prerequisites: [
        'AnyCloud Tenant setup (namespace, admin credentials).',
        'Networking configuration (VLANs, subnets, gateways documented in LDD).',
        'CaaS pod resource quotas (vCPU, RAM, persistent storage).',
        'Provisioned subscriber profiles (IMSI, IMEI, MSISDN, UE models).',
        'Hardware inventory and rack/power documentation.'
      ],
      dependencies: [
        'AnyCloud / Kubernetes infrastructure running and healthy.',
        'FAFCNF container images accessible in the target registry.'
      ],
      scenarios: [
        'Comprehensive 5G SA / NSA regression testing.',
        'Subscriber mobility, throughput, and QoS validation.',
        'High-scale, multi-site telecom lab certification.'
      ]
    }
  };

  // State
  let currentFitCriteria = {
    goal: 'full',        // 'exploratory' | 'sanity' | 'full'
    network: '5g-sa',    // '4g-lte' | '5g-nsa' | '5g-sa'
    scale: 'multi-site'  // 'single' | 'multi-site'
  };

  // DOM Elements
  let modalBackdrop = null;

  // Initialize
  document.addEventListener('DOMContentLoaded', async () => {
    // Render sidebar if available
    if (window.NokiaSidebar && typeof window.NokiaSidebar.renderSidebar === 'function') {
      await window.NokiaSidebar.renderSidebar('discovery');
    }

    initModal();
    initExploreTriggers();
    initFitFinder();
    initCtaButtons();
  });

  // Modal Setup
  function initModal() {
    modalBackdrop = document.getElementById('offering-modal');
    const closeBtn = document.getElementById('modal-close-btn');
    const footerCloseBtn = document.getElementById('modal-footer-close-btn');

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (footerCloseBtn) footerCloseBtn.addEventListener('click', closeModal);

    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) closeModal();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modalBackdrop?.classList.contains('open')) {
        closeModal();
      }
    });
  }

  function openModal(offeringKey) {
    const data = OFFERING_DATA[offeringKey];
    if (!data || !modalBackdrop) return;

    document.getElementById('modal-badge').textContent = data.code;
    document.getElementById('modal-title').textContent = `${data.code} — ${data.fullName}`;
    document.getElementById('modal-sub').textContent = data.tag;

    document.getElementById('modal-overview-text').textContent = data.overview;

    renderList('modal-capabilities-list', data.capabilities);
    renderList('modal-prereq-list', data.prerequisites);
    renderList('modal-dep-list', data.dependencies);
    renderList('modal-scenarios-list', data.scenarios);

    modalBackdrop.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    if (!modalBackdrop) return;
    modalBackdrop.classList.remove('open');
    document.body.style.overflow = '';
  }

  function renderList(elementId, items) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.innerHTML = items.map(item => `<li>${escapeHtml(item)}</li>`).join('');
  }

  function initExploreTriggers() {
    document.querySelectorAll('[data-explore]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const key = btn.getAttribute('data-explore');
        openModal(key);
      });
    });

    // Hero buttons smooth scroll
    document.getElementById('hero-explore-btn')?.addEventListener('click', () => {
      document.getElementById('section-offerings')?.scrollIntoView({ behavior: 'smooth' });
    });

    document.getElementById('hero-fit-btn')?.addEventListener('click', () => {
      document.getElementById('section-fit-finder')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  // "Help Me Choose" Fit-Finder Logic
  function initFitFinder() {
    const options = document.querySelectorAll('.fit-option-label');
    options.forEach(opt => {
      const input = opt.querySelector('input[type="radio"]');
      if (input) {
        input.addEventListener('change', () => {
          // Update selected style
          const groupName = input.name;
          document.querySelectorAll(`input[name="${groupName}"]`).forEach(r => {
            r.closest('.fit-option-label')?.classList.remove('selected');
          });
          opt.classList.add('selected');

          // Update state
          if (groupName === 'fit-goal') currentFitCriteria.goal = input.value;
          if (groupName === 'fit-network') currentFitCriteria.network = input.value;
          if (groupName === 'fit-scale') currentFitCriteria.scale = input.value;

          calculateFit();
        });
      }
    });

    calculateFit();
  }

  function calculateFit() {
    const { goal, network, scale } = currentFitCriteria;

    let recKey = 'taf';
    let rationale = '';

    if (goal === 'exploratory') {
      recKey = 'rmts';
      rationale = 'Based on your preference for manual exploratory testing and minimal setup overhead, **RMTS (Remote Manual Test Solution)** is the best starting point for ad-hoc validation and new feature debugging.';
    } else if (goal === 'sanity') {
      recKey = 'minitaf';
      rationale = 'Because your primary goal is rapid post-deployment sanity verification, **MiniTAF (Mini Test Automation Framework)** offers fast, automated gate testing without requiring full cloud-native infrastructure.';
    } else {
      recKey = 'taf';
      if (network === '5g-sa' || scale === 'multi-site') {
        rationale = 'For multi-site or 5G Standalone (SA) regression testing with subscriber traffic and full test coverage, **TAF (Test Automation Framework / FAFCNF)** on AnyCloud is strongly recommended.';
      } else {
        rationale = 'For comprehensive automated regression coverage across network layers, **TAF (Test Automation Framework)** provides the complete end-to-end testing suite.';
      }
    }

    const data = OFFERING_DATA[recKey];
    if (!data) return;

    const badgeEl = document.getElementById('fit-rec-badge');
    const nameEl = document.getElementById('fit-rec-name');
    const rationaleEl = document.getElementById('fit-rec-rationale');
    const exploreBtn = document.getElementById('fit-rec-explore-btn');

    if (badgeEl) badgeEl.textContent = `Recommended: ${data.code}`;
    if (nameEl) nameEl.textContent = data.fullName;
    if (rationaleEl) rationaleEl.innerHTML = formatMarkdown(rationale);
    if (exploreBtn) {
      exploreBtn.onclick = () => openModal(recKey);
    }
  }

  // CTA & Navigation
  function initCtaButtons() {
    const continueButtons = [
      document.getElementById('bottom-continue-btn'),
      document.getElementById('modal-start-questionnaire-btn'),
      document.getElementById('fit-rec-start-btn')
    ];

    continueButtons.forEach(btn => {
      if (!btn) return;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        launchQuestionnaire();
      });
    });
  }

  function launchQuestionnaire() {
    const active = window.NokiaSidebar && typeof window.NokiaSidebar.getActiveReport === 'function'
      ? window.NokiaSidebar.getActiveReport()
      : null;

    if (active && active.sessionId) {
      window.location.href = `questionnaire.html?session_id=${encodeURIComponent(active.sessionId)}`;
    } else {
      window.location.href = 'reports.html';
    }
  }

  // Helpers
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : text;
    return div.innerHTML;
  }

  function formatMarkdown(text) {
    return text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  }

  // Expose globally if needed
  window.NokiaSolutionDiscovery = {
    openModal,
    closeModal,
    launchQuestionnaire
  };

})();
