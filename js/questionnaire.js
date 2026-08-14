/**
 * js/questionnaire.js
 * -------------------
 * Drives questionnaire.html. Walks the 51-field questionnaire one
 * backend "step" (tab) at a time using the existing /questionnaire/next
 * and /questionnaire/submit contract — no new pagination endpoint
 * required. Adds on top of that contract:
 *
 *  - A numbered tab bar showing every step reached so far (sequential
 *    gating: you cannot jump ahead to a tab you haven't reached yet,
 *    but you CAN go back to any already-completed tab to edit it).
 *  - A Review screen after the last tab, before final submission.
 *  - Inline field-level validation errors, driven by `fields_invalid`
 *    in the /questionnaire/submit response (see field_validation.py on
 *    the backend). A field that fails type validation (e.g. letters in
 *    an IP field, digits in a text-only field) shows a red border + a
 *    red error message under that specific card, and the step is NOT
 *    advanced until every field is valid.
 *  - LIVE type enforcement while typing, driven by `field.input_type`
 *    (numeric | ip | alphanumeric | text), which main.py now stamps on
 *    every field using field_validation.get_field_type() — the same
 *    function the backend uses to validate on submit. See
 *    FIELD_TYPE_FILTERS below. Every type is a HARD block: numeric/ip
 *    fields reject any non-digit (ip also allows '.'), alphanumeric
 *    fields reject anything outside letters/digits/. _ - / : , =, and
 *    text fields reject digits outright. Nothing disallowed for a
 *    field's type can be typed OR pasted in, full stop.
 *
 * FIX (this revision): saveCurrentStepAndAdvance() and
 * exitQuestionnaire() were sending { session_id, step_index, values }
 * to /questionnaire/submit, but main.py's QuestionnaireSubmission model
 * expects { session_id, answers }. This mismatch meant every save from
 * this page was silently failing (FastAPI 422) even though the fields
 * looked filled in on screen. Both request bodies now send `answers`
 * instead of `values`/`step_index`.
 *
 * AUTOSAVE (this revision): previously, nothing was saved until "Save &
 * Continue" was clicked AND every field in the step was filled — so
 * answering just 1 of 8 fields on a step and hitting Exit saved
 * nothing at all. Every field now saves itself individually the moment
 * you leave it (blur for text inputs, change for select/radio), via
 * autosaveField() below, calling the same /questionnaire/submit
 * endpoint with just that one field. Exit no longer requires the whole
 * step to be complete — it just flushes whatever's currently focused
 * and leaves; every other field on the step was already saved as the
 * user tabbed through it.
 *
 * PREFILL (this revision): main.py's /questionnaire/next now returns
 * each field's already-saved value (`field.value`), and a new
 * GET /questionnaire/answers?session_id=... returns the full saved
 * history for the session. This page fetches that full history once on
 * load into `savedAnswers` and merges it into every step as it's
 * cached, so reopening a report — even mid-step, even after a reload —
 * shows what was already answered instead of a blank form, and resumes
 * you at the first genuinely unanswered field.
 *
 * BACKWARD NAVIGATION FIX (this revision): /questionnaire/next now
 * accepts an optional `step_index` query param, returning that exact
 * step regardless of whether it's answered, instead of always
 * returning the next-UNANSWERED step. Previously, fetchAndRenderStep()
 * accepted a stepIndex argument but never actually sent it to the
 * backend — so any fallback re-fetch of an uncached step (e.g.
 * clicking "Previous" after a reload, when only the in-progress step
 * had been fetched into stepCache) silently landed back on the same
 * next-unanswered step instead of the one that was actually requested.
 * From the user's side this looked exactly like "Previous does
 * nothing." fetchAndRenderStep() now passes stepIndex through to
 * /questionnaire/next whenever it's a real backward/random-access
 * fetch (isForward === false, or an explicit step re-entry), and omits
 * it only for genuine "give me whatever's next" calls.
 */

const Q_API_BASE = 'http://127.0.0.1:8000';
const Q_NEXT_URL = `${Q_API_BASE}/questionnaire/next`;
const Q_SUBMIT_URL = `${Q_API_BASE}/questionnaire/submit`;
const Q_ANSWERS_URL = `${Q_API_BASE}/questionnaire/answers`;

// Full { field_name: value } history for this session, fetched once on
// load. Used to prefill any step (current or already-completed) with
// what's already been saved, instead of showing blank inputs.
let savedAnswers = {};

let sessionId = null;
let totalSteps = null;          // known once backend returns it on first fetch
let totalFields = null;         // sum of all fields.length across steps, computed as we go (best-effort; true total is 51 per the finalized gate)
let currentStepIndex = 0;
let maxReachedStepIndex = 0;
let cumulativeAnsweredBeforeCurrent = 0;

// stepIndex -> { section_label, fields: [...], values: {name:value}, submitted: bool }
const stepCache = {};

let mode = 'loading'; // 'form' | 'review' | 'done' | 'loading' | 'error'

// ---------------------------------------------------------------------
// Type-aware input filtering.
//
// Mirrors rag_pipeline/field_validation.py exactly, so a keystroke that
// would eventually be rejected by /questionnaire/submit never makes it
// into the field in the first place:
//
//   numeric      - digits only
//   ip           - digits + '.' only (full dotted-decimal shape is still
//                  re-checked by the backend on save)
//   alphanumeric - letters, digits, and  . _ - / : , =
//   text         - hard block: no digits at all, letters/spaces/
//                  punctuation only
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
  // Hard block: no digits at all, ever — letters/spaces/punctuation only.
  // NOTE: this is stricter than field_validation.py on the backend, which
  // only rejects a text value that is PURELY numeric (so "Site A1" would
  // pass the backend but is now blocked here at the keystroke level,
  // since a digit character can never be typed into a text field at all).
  text: {
    charAllowed: /^[^0-9]$/,
    pasteAllowed: /^[^0-9]*$/,
    inputMode: 'text',
  },
};

/**
 * Attaches character-level filtering to an <input> based on its
 * questionnaire field type. Every type hard-blocks disallowed characters
 * on keystroke and paste — numeric/ip/alphanumeric fields reject
 * anything outside their allowed character set, and text fields reject
 * digits outright.
 */
function applyInputTypeFilter(inputEl, inputType) {
  const filter = FIELD_TYPE_FILTERS[inputType];
  if (!filter) return;

  if (filter.inputMode) inputEl.setAttribute('inputmode', filter.inputMode);

  inputEl.addEventListener('beforeinput', (e) => {
    // Only filter actual character insertion — let deletes, cursor
    // moves, etc. through untouched.
    if (e.data == null) return;
    if (!filter.charAllowed.test(e.data)) {
      e.preventDefault();
    }
  });

  inputEl.addEventListener('paste', (e) => {
    const clipboard = e.clipboardData || window.clipboardData;
    const pasted = clipboard ? clipboard.getData('text') : '';
    if (!filter.pasteAllowed.test(pasted)) {
      e.preventDefault();
    }
  });
}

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

  wireStaticButtons();
  loadReportName();
  await loadSavedAnswers();
  await fetchAndRenderStep(0, /*forward*/ true);
});

async function loadSavedAnswers() {
  try {
    const res = await fetch(`${Q_ANSWERS_URL}?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    savedAnswers = data.answers || {};
  } catch (err) {
    console.error('Could not load saved answers:', err.message);
    // Non-fatal — the questionnaire still works, it just won't prefill
    // already-answered fields until the next successful load.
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
    // Non-fatal — the questionnaire still works without the name shown.
  }
}

function getSessionIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('session_id');
}

function wireStaticButtons() {
  document.getElementById('q-prev-btn')?.addEventListener('click', goToPreviousStep);
  document.getElementById('q-save-btn')?.addEventListener('click', saveCurrentStepAndAdvance);
  document.getElementById('q-review-back-btn')?.addEventListener('click', () => {
    enterFormMode(maxReachedStepIndex);
  });
  document.getElementById('q-submit-btn')?.addEventListener('click', finalSubmit);
  document.getElementById('q-exit-btn')?.addEventListener('click', exitQuestionnaire);
  const doneChatBtn = document.getElementById('q-done-chat-btn');
  if (doneChatBtn) doneChatBtn.href = `chatbot.html`;
}

// ---------- Fetching steps ----------

/**
 * Fetches a step from the backend and caches + renders it.
 *
 * - isForward === true, stepIndex omitted/null: "give me whatever's
 *   next" — used on initial page load. Does NOT send step_index, so
 *   the backend returns the next-unanswered step.
 * - Any other case (explicit stepIndex, e.g. from goToPreviousStep,
 *   a tab-bar click on an uncached step, or Review > Edit): sends
 *   step_index explicitly, so the backend returns THAT exact step
 *   regardless of whether it's already answered. This is what makes
 *   backward navigation actually work after a reload, instead of
 *   silently bouncing back to the next-unanswered step every time.
 */
async function fetchAndRenderStep(stepIndex, isForward) {
  setMode('loading');
  try {
    const wantsSpecificStep = stepIndex != null && !(isForward && stepIndex === 0 && Object.keys(stepCache).length === 0);
    const url = wantsSpecificStep
      ? `${Q_NEXT_URL}?session_id=${encodeURIComponent(sessionId)}&step_index=${encodeURIComponent(stepIndex)}`
      : `${Q_NEXT_URL}?session_id=${encodeURIComponent(sessionId)}`;

    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.done) {
      // Backend says everything is already complete for this session.
      totalSteps = totalSteps || (maxReachedStepIndex + 1);
      enterDoneMode();
      return;
    }

    totalSteps = data.total_steps || totalSteps;

    if (!stepCache[data.step_index]) {
      const fields = data.fields || [];
      const prefilledValues = {};
      fields.forEach(f => {
        // Prefer the value /questionnaire/next just gave us for this
        // field; fall back to the full savedAnswers snapshot in case
        // this step wasn't the one /next returned (e.g. re-entered via
        // the tab bar) but still has saved data.
        const val = f.value ?? savedAnswers[f.name];
        if (val) prefilledValues[f.name] = val;
      });
      stepCache[data.step_index] = {
        section_label: data.section_label,
        fields,
        values: prefilledValues,
        errors: {},
        submitted: fields.length > 0 && fields.every(f => prefilledValues[f.name])
      };
    }

    // Always refresh the continuous numbering metadata, even for an
    // already-cached step — it's cheap, authoritative (computed from
    // the FULL plan on the backend, not guessed from whichever steps
    // this page session happens to have visited), and can legitimately
    // change (e.g. total_fields grows once a dynamic section's count
    // question gets answered).
    if (data.range_start != null) {
      stepCache[data.step_index].rangeStart = data.range_start;
      stepCache[data.step_index].rangeEnd = data.range_end;
      stepCache[data.step_index].totalFields = data.total_fields;
    }

    currentStepIndex = data.step_index;
    maxReachedStepIndex = Math.max(maxReachedStepIndex, currentStepIndex);

    enterFormMode(currentStepIndex);
  } catch (err) {
    console.error('Failed to load questionnaire step:', err.message);
    showError(`Could not load the questionnaire. Error: ${err.message}`);
  }
}

// ---------- Form mode ----------

function enterFormMode(stepIndex) {
  setMode('form');
  currentStepIndex = stepIndex;
  const step = stepCache[stepIndex];
  if (!step) {
    // Not cached locally (e.g. deep-linked, reload, or a backward jump
    // past what's been fetched this session) — re-fetch from backend,
    // explicitly asking for THIS step rather than "whatever's next".
    fetchAndRenderStep(stepIndex, false);
    return;
  }
  renderTabBar();
  renderHeaderProgress(); // local-session estimate, shown immediately
  renderCardGrid(step);
  renderFooterButtons();

  // Immediately overwrite that estimate with the backend's real answered
  // count. renderHeaderProgress() above only knows about steps visited
  // THIS page session (stepCache), so right after a reload/re-entry it
  // always starts back at 0% until something gets autosaved — even
  // though the backend already has real progress (e.g. 27/51). This
  // closes that gap the moment the step renders, not just after the
  // next field edit.
  refreshProgress();
}

function renderCardGrid(step) {
  const grid = document.getElementById('q-card-grid');
  if (!grid) return;
  grid.innerHTML = '';

  // Prefer the backend's authoritative continuous number for this step
  // (set in fetchAndRenderStep from data.range_start); falls back to
  // the old local guess only in the unlikely case a step is rendered
  // before that metadata has arrived.
  const startNum = step.rangeStart ?? (cumulativeCountBeforeStep(currentStepIndex) + 1);

  step.fields.forEach((field, idx) => {
    const card = document.createElement('div');
    card.className = 'q-card';
    card.dataset.fieldName = field.name;

    const label = document.createElement('div');
    label.className = 'q-card-label';
    label.innerHTML = `<span class="q-card-num">${startNum + idx}</span><span>${escapeHtml(field.label)}</span>`;
    card.appendChild(label);

    const savedValue = step.values[field.name] ?? '';
    let inputEl;

    if (field.type === 'select' && Array.isArray(field.options)) {
      inputEl = document.createElement('select');
      inputEl.innerHTML = `<option value="">${escapeHtml(field.placeholder || 'Select...')}</option>` +
        field.options.map(opt => `<option value="${escapeAttr(opt)}" ${opt === savedValue ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('');
    } else if (field.type === 'radio' && Array.isArray(field.options)) {
      const row = document.createElement('div');
      row.className = 'q-radio-row';
      field.options.forEach(opt => {
        const optId = `${field.name}-${opt}`;
        row.innerHTML += `
          <label class="q-radio-option" for="${optId}">
            <input type="radio" id="${optId}" name="${field.name}" value="${escapeAttr(opt)}" ${opt === savedValue ? 'checked' : ''}>
            ${escapeHtml(opt)}
          </label>`;
      });
      card.appendChild(row);
      appendErrorSlot(card, step, field.name);
      // Autosave the instant a radio option is picked — no blur needed
      // for radios since selecting one IS the commit action.
      row.querySelectorAll('input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', () => {
          clearFieldError(card, step, field.name);
          autosaveField(card, step, field, radio.value);
        });
      });
      grid.appendChild(card);
      return; // radio group handled, skip generic inputEl append below
    } else {
      inputEl = document.createElement('input');
      inputEl.type = field.type === 'number' ? 'number' : 'text';
      inputEl.placeholder = field.placeholder || '';
      inputEl.value = savedValue;
    }

    inputEl.name = field.name;
    // Clear this field's error the moment the user edits it, so the red
    // state doesn't linger after they've started fixing it.
    inputEl.addEventListener('input', () => clearFieldError(card, step, field.name));
    card.appendChild(inputEl);

    appendErrorSlot(card, step, field.name);

    // Live type enforcement — hard-blocks any keystroke/paste that
    // doesn't belong in this field's type (numeric/ip/alphanumeric/text).
    // field.input_type comes straight from field_validation.get_field_type()
    // via main.py, so this always matches the same classification the
    // backend uses.
    if (inputEl.tagName === 'INPUT' && field.input_type) {
      applyInputTypeFilter(inputEl, field.input_type);
    }

    // Autosave: fires the moment the user leaves the field (blur for
    // text/number inputs, change for <select>), so progress is never
    // lost even if the user exits mid-step having only answered some
    // fields on it.
    const commitEvent = inputEl.tagName === 'SELECT' ? 'change' : 'blur';
    inputEl.addEventListener(commitEvent, () => {
      autosaveField(card, step, field, inputEl.value);
    });

    grid.appendChild(card);
  });
}

function appendErrorSlot(card, step, fieldName) {
  const errorEl = document.createElement('div');
  errorEl.className = 'q-card-error';
  const message = step.errors && step.errors[fieldName];
  if (message) {
    errorEl.textContent = message;
    card.classList.add('invalid');
  } else {
    errorEl.style.display = 'none';
  }
  card.appendChild(errorEl);
}

function clearFieldError(card, step, fieldName) {
  if (step.errors && step.errors[fieldName]) {
    delete step.errors[fieldName];
  }
  card.classList.remove('invalid');
  const errorEl = card.querySelector('.q-card-error');
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.style.display = 'none';
  }
}

function showFieldError(card, message) {
  card.classList.add('invalid');
  const errorEl = card.querySelector('.q-card-error');
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }
}

function markFieldSaved(card) {
  card.classList.remove('invalid');
  card.classList.add('saved');
  setTimeout(() => card.classList.remove('saved'), 1200);
}

/**
 * Saves a single field the moment the user leaves it, independent of
 * whatever else on the step is or isn't filled in yet. This is what
 * makes "answer 1 of 8 fields and exit" still persist that 1 answer.
 */
async function autosaveField(card, step, field, rawValue) {
  const value = (rawValue || '').trim();

  if (!value) {
    // Nothing typed (or it was cleared back out) — nothing to save.
    // Don't call the backend for an empty value; just drop any stale
    // error so the card isn't left showing a red state for no reason.
    clearFieldError(card, step, field.name);
    return;
  }

  if (step.values[field.name] === value && !(step.errors && step.errors[field.name])) {
    return; // unchanged since the last successful save — skip the round trip
  }

  card.classList.add('saving');
  try {
    const res = await fetch(Q_SUBMIT_URL, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, answers: { [field.name]: value } })
    });
    card.classList.remove('saving');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    const invalid = result.fields_invalid || {};

    if (invalid[field.name]) {
      step.errors[field.name] = invalid[field.name];
      showFieldError(card, invalid[field.name]);
      return;
    }

    step.values[field.name] = value;
    savedAnswers[field.name] = value;
    delete step.errors[field.name];
    clearFieldError(card, step, field.name);
    markFieldSaved(card);
    refreshProgress();
  } catch (err) {
    card.classList.remove('saving');
    console.error(`Autosave failed for ${field.name}:`, err.message);
    // Leave the field's typed value in place — the next blur, or the
    // eventual "Save & Continue", will retry the save.
  }
}

/**
 * Pulls the authoritative answered/total count from
 * /questionnaire/progress and updates the header bar with it, so the
 * "X% Completed" figure reflects real per-field autosaves immediately
 * rather than only updating once a whole step is marked submitted.
 */
async function refreshProgress() {
  try {
    const res = await fetch(`${Q_API_BASE}/questionnaire/progress?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) return;
    const data = await res.json();
    if (!data.total) return;

    // This is ONLY the fixed 51-field unlock-gate metric — a
    // deliberately different number from "Questions X - Y of Z" above
    // it (which is the continuous position across ALL tabs, dynamic
    // sections included, and comes straight from the backend on every
    // step load via renderHeaderProgress() — no longer touched here).
    const pct = Math.round((data.answered / data.total) * 100);
    const fill = document.getElementById('q-range-fill');
    const pctLabel = document.getElementById('q-range-pct');
    if (fill) fill.style.width = `${pct}%`;
    if (pctLabel) pctLabel.textContent = `${pct}% Completed`;

    // The sidebar's "X / 51 answered so far" card and lock/unlock state
    // are only ever populated once, at initial page load, unless
    // something explicitly tells them to refresh (see sidebar.js's
    // refreshStatus(), added alongside this call). Without this, the
    // sidebar would silently go stale the moment you save a field here
    // — e.g. still showing "27 / 51" after you've actually saved 31.
    if (window.NokiaSidebar && typeof window.NokiaSidebar.refreshStatus === 'function') {
      window.NokiaSidebar.refreshStatus();
    }
  } catch (err) {
    console.error('Could not refresh progress:', err.message);
  }
}

function renderFooterButtons() {
  const prevBtn = document.getElementById('q-prev-btn');
  const saveBtn = document.getElementById('q-save-btn');
  if (prevBtn) prevBtn.disabled = currentStepIndex === 0;
  if (saveBtn) {
    // saveCurrentStepAndAdvance() disables this button and sets it to
    // "Saving..." right before its fetch. On a SUCCESSFUL save it never
    // re-enabled the button itself (only the error branches did) — so
    // after the very first successful save, the button stayed disabled
    // forever, even though its text kept updating normally on every
    // later step. Every render of the footer now explicitly re-enables
    // it, since by the time we're rendering a step at all, there's no
    // in-flight save left to protect against.
    saveBtn.disabled = false;
    const isLastStep = totalSteps != null && currentStepIndex === totalSteps - 1;
    saveBtn.textContent = isLastStep ? 'Save & Review →' : 'Save & Continue →';
  }
}

function readCurrentStepValues() {
  const grid = document.getElementById('q-card-grid');
  const values = {};
  let firstInvalidCard = null;

  grid.querySelectorAll('.q-card').forEach(card => {
    const name = card.dataset.fieldName;
    let val = '';
    const radios = card.querySelectorAll('input[type="radio"]');
    if (radios.length) {
      const checked = card.querySelector('input[type="radio"]:checked');
      val = checked ? checked.value : '';
    } else {
      const input = card.querySelector('input, select');
      val = input ? input.value.trim() : '';
    }
    values[name] = val;
    if (!val) {
      card.classList.add('invalid');
      if (!firstInvalidCard) firstInvalidCard = card;
    }
  });

  return { values, firstInvalidCard };
}

function cumulativeCountBeforeStep(stepIndex) {
  let count = 0;
  for (let i = 0; i < stepIndex; i++) {
    if (stepCache[i]) count += stepCache[i].fields.length;
  }
  return count;
}

async function saveCurrentStepAndAdvance() {
  const { values, firstInvalidCard } = readCurrentStepValues();

  if (firstInvalidCard) {
    firstInvalidCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const saveBtn = document.getElementById('q-save-btn');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  const step = stepCache[currentStepIndex];
  step.values = values;

  try {
    const res = await fetch(Q_SUBMIT_URL, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: sessionId,
        answers: values
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();

    const invalid = result.fields_invalid || {};
    const hasInvalid = Object.keys(invalid).length > 0;

    if (hasInvalid) {
      // Backend rejected one or more values on type grounds. Show the
      // errors inline on this step and do NOT advance.
      step.errors = invalid;
      renderCardGrid(step);
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save & Continue →'; }

      const firstBadCard = document.querySelector('.q-card.invalid');
      if (firstBadCard) firstBadCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    step.errors = {};
    step.submitted = true;
    refreshProgress();

    const isLastKnownStep = totalSteps != null && currentStepIndex === totalSteps - 1;

    if (isLastKnownStep) {
      // Was this genuinely the final step? Confirm via /next.
      const nextRes = await fetch(`${Q_NEXT_URL}?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
      if (!nextRes.ok) throw new Error(`HTTP ${nextRes.status}`);
      const nextData = await nextRes.json();
      if (nextData.done) {
        enterReviewMode();
      } else {
        totalSteps = nextData.total_steps || totalSteps;
        stepCache[nextData.step_index] = stepCache[nextData.step_index] || {
          section_label: nextData.section_label,
          fields: nextData.fields || [],
          values: {},
          errors: {},
          submitted: false
        };
        maxReachedStepIndex = Math.max(maxReachedStepIndex, nextData.step_index);
        enterFormMode(nextData.step_index);
      }
    } else if (currentStepIndex + 1 in stepCache) {
      // Already visited this tab before (user went back to edit an earlier tab).
      enterFormMode(currentStepIndex + 1);
    } else {
      await fetchAndRenderStep(currentStepIndex + 1, true);
    }
  } catch (err) {
    console.error('Failed to save step:', err.message);
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save & Continue →';
    }
    alert(`Could not save this section. Please check your connection and try again.\n\nError: ${err.message}`);
  }
}

/**
 * Exit button: every field autosaves the moment it's left (see
 * autosaveField()), so by the time the user clicks Exit, everything
 * they've already tabbed past on this step is saved server-side. The
 * only field that might NOT be saved yet is whichever one is currently
 * focused (its blur autosave hasn't fired). We force that by blurring
 * the active element and awaiting its autosave before navigating away
 * — nothing else needs to happen here, and no field is required to be
 * filled in to exit.
 */
async function exitQuestionnaire() {
  const exitBtn = document.getElementById('q-exit-btn');
  if (exitBtn) { exitBtn.disabled = true; exitBtn.textContent = 'Saving...'; }

  if (mode === 'form') {
    const active = document.activeElement;
    if (active && active.blur) {
      active.blur(); // fires the field's own blur-triggered autosave
    }
    // Give the just-fired autosave a moment to actually land before we
    // navigate away and the page (and its in-flight fetch) gets torn down.
    await new Promise(resolve => setTimeout(resolve, 400));
  }

  window.location.href = 'reports.html';
}

/**
 * Explicitly blurs whatever field is currently focused (if any) before
 * switching tabs, and waits briefly for its autosave to actually land.
 * Blur-triggered autosave already fires naturally when a click moves
 * focus elsewhere, but that's incidental browser behavior, not a
 * guarantee — this makes "switching tabs always saves first" an
 * explicit, intentional step instead of something that happens to work.
 */
async function flushActiveFieldAutosave() {
  if (mode !== 'form') return;
  const grid = document.getElementById('q-card-grid');
  const active = document.activeElement;
  if (active && grid && grid.contains(active) && typeof active.blur === 'function') {
    active.blur();
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

async function goToPreviousStep() {
  if (currentStepIndex === 0) return;
  await flushActiveFieldAutosave();
  enterFormMode(currentStepIndex - 1);
}

// ---------- Tab bar & header progress ----------

function renderTabBar() {
  const bar = document.getElementById('q-tabbar');
  if (!bar || totalSteps == null) { if (bar) bar.innerHTML = ''; return; }

  let html = '';
  for (let i = 0; i < totalSteps; i++) {
    const classes = ['q-tab'];
    if (i <= maxReachedStepIndex) classes.push('reached');
    if (stepCache[i]?.submitted) classes.push('completed');
    if (i === currentStepIndex && mode === 'form') classes.push('current');
    html += `<div class="${classes.join(' ')}" data-step="${i}">${i + 1}</div>`;
  }
  bar.innerHTML = html;

  bar.querySelectorAll('.q-tab.reached').forEach(tabEl => {
    tabEl.addEventListener('click', async () => {
      const idx = Number(tabEl.dataset.step);
      if (idx > maxReachedStepIndex) return;
      await flushActiveFieldAutosave();
      // enterFormMode() itself falls back to fetchAndRenderStep(idx, false)
      // if this step isn't cached yet, which now correctly asks the
      // backend for THIS exact step via step_index instead of whatever
      // the next-unanswered step happens to be.
      enterFormMode(idx);
    });
  });
}

function renderHeaderProgress() {
  // "Questions X - Y of Z" now comes straight from the backend
  // (data.range_start/range_end/total_fields, computed from the FULL
  // plan — every tab, dynamic sections included). This is what makes
  // the numbering run continuously across tabs (e.g. "13 - 16 of 58")
  // instead of resetting to "1 - 4" on every tab, and it's accurate
  // the instant a step loads — no dependency on which other steps
  // this page session happens to have already cached.
  const step = stepCache[currentStepIndex];
  const rangeLabel = document.getElementById('q-range-label');
  if (rangeLabel && step && step.rangeStart != null) {
    rangeLabel.textContent = `Questions ${step.rangeStart} - ${step.rangeEnd} of ${step.totalFields}`;
  }
  // "% Completed" is intentionally a SEPARATE, different number — it
  // tracks the fixed 51-field unlock gate (via refreshProgress(), which
  // calls /questionnaire/progress), not this tab's position in the full
  // walk. Left untouched here so it doesn't flash to a stale/wrong
  // value before refreshProgress()'s async call resolves; enterFormMode()
  // always calls refreshProgress() right after this function.
}

// ---------- Review mode ----------

function enterReviewMode() {
  setMode('review');
  renderTabBar();

  const list = document.getElementById('q-review-list');
  if (!list) return;
  list.innerHTML = '';

  Object.keys(stepCache)
    .map(Number)
    .sort((a, b) => a - b)
    .forEach(stepIndex => {
      const step = stepCache[stepIndex];
      const section = document.createElement('div');
      section.className = 'q-review-section';

      const rowsHtml = step.fields.map(field => {
        const val = step.values[field.name];
        return `
          <div class="q-review-row">
            <span class="q-review-row-q">${escapeHtml(field.label)}</span>
            <span class="q-review-row-a">${val ? escapeHtml(val) : '<em>Not answered</em>'}</span>
          </div>`;
      }).join('');

      section.innerHTML = `
        <div class="q-review-section-head">
          <span class="q-review-section-title">${escapeHtml(step.section_label || `Section ${stepIndex + 1}`)}</span>
          <button class="q-review-edit-btn" data-step="${stepIndex}">Edit</button>
        </div>
        ${rowsHtml}`;
      list.appendChild(section);
    });

  list.querySelectorAll('.q-review-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      enterFormMode(Number(btn.dataset.step));
    });
  });
}

async function finalSubmit() {
  const btn = document.getElementById('q-submit-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Submitting...'; }

  try {
    // All steps were already individually saved via /questionnaire/submit
    // as the user moved through each tab, so the questionnaire is already
    // complete server-side. This call simply re-confirms that state.
    const res = await fetch(`${Q_NEXT_URL}?session_id=${encodeURIComponent(sessionId)}`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.done) {
      enterDoneMode();
    } else {
      // Somehow a step is still outstanding — send them back to it.
      totalSteps = data.total_steps || totalSteps;
      stepCache[data.step_index] = stepCache[data.step_index] || {
        section_label: data.section_label,
        fields: data.fields || [],
        values: {},
        errors: {},
        submitted: false
      };
      maxReachedStepIndex = Math.max(maxReachedStepIndex, data.step_index);
      enterFormMode(data.step_index);
    }
  } catch (err) {
    console.error('Final submit check failed:', err.message);
    if (btn) { btn.disabled = false; btn.textContent = '✓ Submit Questionnaire'; }
    alert(`Could not confirm submission. Please try again.\n\nError: ${err.message}`);
  }
}

// ---------- Done mode ----------

function enterDoneMode() {
  setMode('done');
  renderTabBar();
}

// ---------- Mode switching / errors ----------

function setMode(newMode) {
  mode = newMode;
  document.getElementById('q-loading-state').style.display = newMode === 'loading' ? 'block' : 'none';
  document.getElementById('q-error-state').style.display = newMode === 'error' ? 'block' : 'none';
  document.getElementById('q-form-mode').style.display = newMode === 'form' ? 'block' : 'none';
  document.getElementById('q-review-mode').style.display = newMode === 'review' ? 'block' : 'none';
  document.getElementById('q-done-mode').style.display = newMode === 'done' ? 'block' : 'none';
  document.getElementById('q-tabbar').style.display = (newMode === 'form' || newMode === 'review' || newMode === 'done') ? 'flex' : 'none';
}

function showError(message) {
  setMode('error');
  const el = document.getElementById('q-error-state');
  if (el) el.textContent = message;
}

// ---------- Helpers ----------

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}
function escapeAttr(text) {
  return String(text ?? '').replace(/"/g, '&quot;');
}