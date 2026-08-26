/**
 * js/auth.js
 * ----------
 * Handles Sign In and Sign Up authentication workflows for the Telecom Assistant.
 * Syncs seamlessly with the existing `nokia-abc-profile` localStorage key used by
 * `profile.js` and `sidebar.js`.
 */

const PROFILE_DATA_KEY = 'nokia-abc-profile';
const AUTH_STATE_KEY = 'nokia-abc-auth';

// Valid email regex
function isValidEmail(email) {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email);
}

// Switch between Sign In and Sign Up forms
function switchAuthTab(targetTab) {
  const signInBtn = document.getElementById('tab-btn-signin');
  const signUpBtn = document.getElementById('tab-btn-signup');
  const signInForm = document.getElementById('view-signin');
  const signUpForm = document.getElementById('view-signup');
  const alertBox = document.getElementById('auth-alert');

  // Hide alert
  if (alertBox) alertBox.classList.remove('show', 'danger', 'success');

  if (targetTab === 'signup') {
    signInBtn.classList.remove('active');
    signUpBtn.classList.add('active');
    signInForm.classList.remove('active');
    signUpForm.classList.add('active');
    document.getElementById('su-name')?.focus();
  } else {
    signUpBtn.classList.remove('active');
    signInBtn.classList.add('active');
    signUpForm.classList.remove('active');
    signInForm.classList.add('active');
    document.getElementById('si-email')?.focus();
  }
}

// Show alert banner
function showAlert(message, type = 'danger') {
  const alertBox = document.getElementById('auth-alert');
  const alertText = document.getElementById('auth-alert-text');
  if (!alertBox || !alertText) return;

  alertBox.className = `auth-alert show ${type}`;
  alertText.textContent = message;
}

// Save authentication & profile state
function completeLogin(profileData) {
  const existing = (() => {
    try {
      return JSON.parse(localStorage.getItem(PROFILE_DATA_KEY)) || {};
    } catch {
      return {};
    }
  })();

  const newProfile = {
    ...existing,
    full_name: profileData.name || existing.full_name || 'Nokia User',
    email: profileData.email || existing.email || 'user@company.com',
    role: profileData.role || existing.role || 'Telecom Test Engineer',
    member_since: existing.member_since || new Date().toISOString()
  };

  localStorage.setItem(PROFILE_DATA_KEY, JSON.stringify(newProfile));
  localStorage.setItem(AUTH_STATE_KEY, JSON.stringify({
    authenticated: true,
    userEmail: newProfile.email,
    loginTime: new Date().toISOString()
  }));

  showAlert('Authentication successful! Redirecting...', 'success');

  setTimeout(() => {
    window.location.href = 'solution-discovery.html';
  }, 600);
}

// Attach event handlers
document.addEventListener('DOMContentLoaded', () => {
  // Tab switcher
  document.getElementById('tab-btn-signin')?.addEventListener('click', () => switchAuthTab('signin'));
  document.getElementById('tab-btn-signup')?.addEventListener('click', () => switchAuthTab('signup'));

  // Password visibility toggles
  document.querySelectorAll('.toggle-password-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const input = document.getElementById(targetId);
      if (!input) return;

      const isPassword = input.getAttribute('type') === 'password';
      input.setAttribute('type', isPassword ? 'text' : 'password');

      // Swap eye icon
      btn.innerHTML = isPassword
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    });
  });

  // Handle Sign In submission
  const signInForm = document.getElementById('signin-form');
  signInForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const emailInput = document.getElementById('si-email');
    const passInput = document.getElementById('si-password');

    let valid = true;

    // Email validation
    if (!emailInput.value.trim() || !isValidEmail(emailInput.value.trim())) {
      emailInput.classList.add('is-invalid');
      document.getElementById('err-si-email').classList.add('show');
      valid = false;
    } else {
      emailInput.classList.remove('is-invalid');
      document.getElementById('err-si-email').classList.remove('show');
    }

    // Password validation
    if (!passInput.value || passInput.value.length < 4) {
      passInput.classList.add('is-invalid');
      document.getElementById('err-si-password').classList.add('show');
      valid = false;
    } else {
      passInput.classList.remove('is-invalid');
      document.getElementById('err-si-password').classList.remove('show');
    }

    if (!valid) return;

    // If already stored profile exists with this email, keep their name
    const existing = (() => {
      try {
        return JSON.parse(localStorage.getItem(PROFILE_DATA_KEY));
      } catch {
        return null;
      }
    })();

    const userName = (existing && existing.email === emailInput.value.trim() && existing.full_name)
      ? existing.full_name
      : emailInput.value.trim().split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

    completeLogin({
      name: userName,
      email: emailInput.value.trim(),
      role: existing?.role || 'Telecom Test Engineer'
    });
  });

  // Handle Sign Up submission
  const signUpForm = document.getElementById('signup-form');
  signUpForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('su-name');
    const emailInput = document.getElementById('su-email');
    const roleInput = document.getElementById('su-role');
    const passInput = document.getElementById('su-password');
    const confirmInput = document.getElementById('su-confirm-password');

    let valid = true;

    // Full name
    if (!nameInput.value.trim() || nameInput.value.trim().length < 2) {
      nameInput.classList.add('is-invalid');
      document.getElementById('err-su-name').classList.add('show');
      valid = false;
    } else {
      nameInput.classList.remove('is-invalid');
      document.getElementById('err-su-name').classList.remove('show');
    }

    // Email
    if (!emailInput.value.trim() || !isValidEmail(emailInput.value.trim())) {
      emailInput.classList.add('is-invalid');
      document.getElementById('err-su-email').classList.add('show');
      valid = false;
    } else {
      emailInput.classList.remove('is-invalid');
      document.getElementById('err-su-email').classList.remove('show');
    }

    // Password
    if (!passInput.value || passInput.value.length < 6) {
      passInput.classList.add('is-invalid');
      document.getElementById('err-su-password').classList.add('show');
      valid = false;
    } else {
      passInput.classList.remove('is-invalid');
      document.getElementById('err-su-password').classList.remove('show');
    }

    // Confirm password
    if (confirmInput.value !== passInput.value) {
      confirmInput.classList.add('is-invalid');
      document.getElementById('err-su-confirm').classList.add('show');
      valid = false;
    } else {
      confirmInput.classList.remove('is-invalid');
      document.getElementById('err-su-confirm').classList.remove('show');
    }

    if (!valid) return;

    completeLogin({
      name: nameInput.value.trim(),
      email: emailInput.value.trim(),
      role: roleInput.value
    });
  });

  // Clear validation styling on input
  ['si-email', 'si-password', 'su-name', 'su-email', 'su-password', 'su-confirm-password'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', () => {
        el.classList.remove('is-invalid');
        const err = document.getElementById(`err-${id}`);
        if (err) err.classList.remove('show');
      });
    }
  });
});
