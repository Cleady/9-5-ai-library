/**
 * File: js/signup.js
 * Handles:
 * 1. Independent password visibility toggles (used on signup.html & reset_pass.html)
 * 2. 2-step Account Registration with 6-digit Email OTP verification on signup.html:
 *    - Step 1: POST /api/auth/register/request-otp
 *    - Step 2: POST /api/auth/register/verify-otp & POST /api/auth/register/resend-otp (60s cooldown)
 *    - Step 3: Done state (Active -> auto-redirect to login.html in 3s; Pending -> wait for approval)
 */

(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};

  var REG_EMAIL_KEY = 'lib95:reg_email';
  var REG_SENT_AT_KEY = 'lib95:reg_sent_at';
  var REG_COOLDOWN_KEY = 'lib95:reg_cooldown_sec';
  var LOGIN_PREFILL_KEY = 'lib95:login_prefill_email';

  var DEFAULT_COOLDOWN_SEC = 60;
  var OTP_SESSION_TTL_MS = 10 * 60 * 1000;
  var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var EYE_OPEN_PATHS =
    '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>' +
    '<circle cx="12" cy="12" r="3"></circle>';

  var EYE_CLOSED_PATHS =
    '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>' +
    '<line x1="1" y1="1" x2="23" y2="23"></line>';

  var ACTIVE_CHECK_SVG =
    '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>' +
    '<polyline points="22 4 12 14.01 9 11.01"></polyline>' +
    '</svg>';

  var PENDING_CLOCK_SVG =
    '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="10"></circle>' +
    '<polyline points="12 6 12 12 16 14"></polyline>' +
    '</svg>';

  // ===== 1. PASSWORD VISIBILITY TOGGLE (SHARED WITH reset_pass.html) =====
  function initPasswordToggle() {
    var containers = document.querySelectorAll('.input-container');
    containers.forEach(function (container) {
      var input = container.querySelector('input[type="password"], input[data-password-input]');
      if (!input) return;
      input.setAttribute('data-password-input', 'true');

      var buttons = container.querySelectorAll('.btn-toggle-password');
      buttons.forEach(function (btn) {
        if (btn.dataset.pwdToggleBound === 'true') return;
        btn.dataset.pwdToggleBound = 'true';

        btn.addEventListener('click', function (e) {
          e.preventDefault();
          var svg = btn.querySelector('svg') || container.querySelector('.btn-toggle-password svg');
          var isHidden = input.getAttribute('type') === 'password';
          if (isHidden) {
            input.setAttribute('type', 'text');
            btn.setAttribute('aria-pressed', 'true');
            if (svg) svg.innerHTML = EYE_CLOSED_PATHS;
          } else {
            input.setAttribute('type', 'password');
            btn.setAttribute('aria-pressed', 'false');
            if (svg) svg.innerHTML = EYE_OPEN_PATHS;
          }
        });
      });
    });
  }

  // ===== 2. HELPERS =====
  function showStatus(el, text, type) {
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    el.classList.remove('is-error', 'is-success', 'is-loading');
    if (type) el.classList.add('is-' + type);
  }

  function clearStatus(el) {
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
    el.classList.remove('is-error', 'is-success', 'is-loading');
  }

  function setButtonLoading(btn, isLoading, loadingText) {
    if (!btn) return;
    if (isLoading) {
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      btn.disabled = true;
      btn.textContent = loadingText || 'Processing...';
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
      }
    }
  }

  function clearRegSession() {
    try {
      sessionStorage.removeItem(REG_EMAIL_KEY);
      sessionStorage.removeItem(REG_SENT_AT_KEY);
      sessionStorage.removeItem(REG_COOLDOWN_KEY);
    } catch (e) {}
  }

  function saveRegSession(email, cooldownSec) {
    try {
      sessionStorage.setItem(REG_EMAIL_KEY, email);
      sessionStorage.setItem(REG_SENT_AT_KEY, String(Date.now()));
      sessionStorage.setItem(REG_COOLDOWN_KEY, String(cooldownSec || DEFAULT_COOLDOWN_SEC));
    } catch (e) {}
  }

  function showBannedModal(data, fallbackEmail, msgBox) {
    var payload = {
      ban_reason: (data && data.ban_reason) || null,
      banned_at: (data && data.banned_at) || null,
      email: (data && data.email) || fallbackEmail || null
    };
    if (window.Lib95 && window.Lib95.banModal) {
      clearStatus(msgBox);
      window.Lib95.banModal.show(payload, { isLoginPage: false });
    } else if (typeof window.showLib95BanModal === 'function') {
      clearStatus(msgBox);
      window.showLib95BanModal(payload, { isLoginPage: false });
    } else {
      showStatus(msgBox, (data && data.error) || 'This email address has been banned from 9.5 AI Club.', 'error');
    }
  }

  // ===== 3. 2-STEP REGISTRATION FLOW (signup.html) =====
  function initSignupFlow() {
    var stepForm = document.getElementById('signup-step-form');
    var stepOtp = document.getElementById('signup-step-otp');
    var stepDone = document.getElementById('signup-step-done');
    var form = document.getElementById('signup-form');
    var otpForm = document.getElementById('signup-otp-form');

    if (!stepForm || !stepOtp || !stepDone || !form || !otpForm) return;

    var nameInput = document.getElementById('name');
    var emailInput = document.getElementById('email');
    var passwordInput = document.getElementById('password');
    var confirmInput = document.getElementById('confirm-password');
    var formMsgBox = document.getElementById('signup-message');
    var submitBtn = document.getElementById('signup-submit-btn');

    var otpEmailDisplay = document.getElementById('signup-otp-email');
    var otpInput = document.getElementById('signup-otp-input');
    var otpMsgBox = document.getElementById('signup-otp-message');
    var verifyBtn = document.getElementById('signup-verify-btn');
    var resendTimerWrap = document.getElementById('signup-resend-timer-wrap');
    var resendTimerEl = document.getElementById('signup-resend-timer');
    var resendBtn = document.getElementById('signup-resend-btn');
    var backBtn = document.getElementById('signup-back-btn');

    var doneIcon = document.getElementById('signup-done-icon');
    var doneBadge = document.getElementById('signup-done-badge');
    var doneTitle = document.getElementById('signup-done-title');
    var doneDesc = document.getElementById('signup-done-desc');
    var doneEmail = document.getElementById('signup-done-email');
    var redirectNote = document.getElementById('signup-redirect-note');
    var doneCta = document.getElementById('signup-done-cta');

    var state = {
      activeEmail: '',
      minPasswordLength: 6,
      allowRegistration: true,
      isRequestingOtp: false,
      isVerifyingOtp: false,
      isResendingOtp: false,
      countdownInterval: null,
      redirectInterval: null
    };

    function applyPublicPolicy(settings) {
      if (!settings) return;

      var parsedMin = parseInt(settings.min_password_length, 10);
      if (parsedMin >= 6 && parsedMin <= 64) {
        state.minPasswordLength = parsedMin;
        if (passwordInput) {
          passwordInput.placeholder = 'At least ' + parsedMin + ' characters';
        }
      }

      var isAllowed = !(settings.allow_registration === false || settings.allow_registration === 'false');
      state.allowRegistration = isAllowed;

      var existingWarning = document.getElementById('reg-closed-warning');
      if (!isAllowed) {
        if (!existingWarning) {
          var warning = document.createElement('div');
          warning.id = 'reg-closed-warning';
          warning.style.cssText =
            'background:#fee2e2;border:1px solid #f87171;color:#991b1b;' +
            'padding:12px 14px;border-radius:10px;font-size:13.5px;' +
            'font-weight:600;margin-bottom:4px;line-height:1.45;text-align:center;';
          warning.textContent = 'New member registration is currently closed by the administrator.';
          form.prepend(warning);
        }
        if (submitBtn) {
          submitBtn.disabled = true;
        }
        if (verifyBtn) {
          verifyBtn.disabled = true;
        }
      } else {
        if (existingWarning) existingWarning.remove();
        if (submitBtn && !state.isRequestingOtp) {
          submitBtn.disabled = false;
          submitBtn.style.opacity = '';
          submitBtn.style.cursor = '';
        }
        if (verifyBtn && !state.isVerifyingOtp) {
          verifyBtn.disabled = false;
        }
      }
    }

    // Load cached branding/policy immediately, then refresh from /api/settings/public
    if (window.SiteBranding && typeof window.SiteBranding.getCached === 'function') {
      applyPublicPolicy(window.SiteBranding.getCached());
    }
    fetch('/api/settings/public', { headers: { Accept: 'application/json' } })
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (data) {
        if (data) applyPublicPolicy(data);
      })
      .catch(function () {});

    function stopCountdown() {
      if (state.countdownInterval) {
        clearInterval(state.countdownInterval);
        state.countdownInterval = null;
      }
    }

    function stopRedirectTimer() {
      if (state.redirectInterval) {
        clearInterval(state.redirectInterval);
        state.redirectInterval = null;
      }
    }

    function startCountdown(seconds) {
      stopCountdown();
      var remaining = Math.max(0, Math.floor(seconds));

      function renderTimer() {
        if (remaining > 0) {
          if (resendTimerEl) resendTimerEl.textContent = String(remaining);
          if (resendTimerWrap) resendTimerWrap.hidden = false;
          if (resendBtn) {
            resendBtn.disabled = true;
            resendBtn.setAttribute('aria-disabled', 'true');
          }
        } else {
          if (resendTimerEl) resendTimerEl.textContent = '0';
          if (resendTimerWrap) resendTimerWrap.hidden = true;
          if (resendBtn) {
            resendBtn.disabled = false;
            resendBtn.setAttribute('aria-disabled', 'false');
          }
          stopCountdown();
        }
      }

      renderTimer();
      if (remaining > 0) {
        state.countdownInterval = setInterval(function () {
          remaining -= 1;
          renderTimer();
        }, 1000);
      }
    }

    function showStep(stepName) {
      stepForm.hidden = stepName !== 'form';
      stepOtp.hidden = stepName !== 'otp';
      stepDone.hidden = stepName !== 'done';
    }

    function openOtpStep(email, cooldownSeconds, noticeText) {
      state.activeEmail = email;
      if (otpEmailDisplay) otpEmailDisplay.textContent = email;
      if (otpInput) otpInput.value = '';
      clearStatus(otpMsgBox);
      if (noticeText) {
        showStatus(otpMsgBox, noticeText, 'success');
      }
      showStep('otp');
      startCountdown(cooldownSeconds);
      if (otpInput) {
        setTimeout(function () {
          otpInput.focus();
        }, 30);
      }
    }

    function openDoneStep(status, email, message) {
      stopCountdown();
      stopRedirectTimer();
      clearRegSession();
      form.reset();

      var isActive = status === 'active';
      if (doneIcon) {
        doneIcon.className = 'done-icon-wrap ' + (isActive ? 'is-active' : 'is-pending');
        doneIcon.innerHTML = isActive ? ACTIVE_CHECK_SVG : PENDING_CLOCK_SVG;
      }
      if (doneBadge) {
        doneBadge.className = 'done-badge ' + (isActive ? 'is-active' : 'is-pending');
        doneBadge.textContent = isActive ? 'Account Active' : 'Pending Approval';
      }
      if (doneTitle) {
        doneTitle.textContent = isActive ? 'Account Created!' : 'Email Verified!';
      }
      if (doneDesc) {
        doneDesc.textContent = message || (isActive
          ? 'Your account has been verified and activated. You can log in now.'
          : 'Your email is verified. Your account is pending administrator approval.');
      }
      if (doneEmail) {
        doneEmail.textContent = email || state.activeEmail || '';
      }
      if (doneCta) {
        doneCta.innerHTML = (isActive ? 'Go to Login' : 'Back to Login') + ' <span class="icon-arrow" aria-hidden="true">→</span>';
      }

      showStep('done');

      if (isActive) {
        try {
          if (email) sessionStorage.setItem(LOGIN_PREFILL_KEY, email);
        } catch (e) {}

        var secondsLeft = 3;
        if (redirectNote) {
          redirectNote.hidden = false;
          redirectNote.textContent = 'Redirecting to login in ' + secondsLeft + 's...';
        }
        state.redirectInterval = setInterval(function () {
          secondsLeft -= 1;
          if (secondsLeft <= 0) {
            stopRedirectTimer();
            window.location.href = 'login.html';
          } else if (redirectNote) {
            redirectNote.textContent = 'Redirecting to login in ' + secondsLeft + 's...';
          }
        }, 1000);
      } else if (redirectNote) {
        redirectNote.hidden = true;
        redirectNote.textContent = '';
      }
    }

    // Restore Step 2 on reload if an active registration OTP session is within 10 minutes
    (function restorePendingSession() {
      try {
        var savedEmail = sessionStorage.getItem(REG_EMAIL_KEY);
        var sentAt = parseInt(sessionStorage.getItem(REG_SENT_AT_KEY) || '0', 10);
        var savedCooldown = parseInt(sessionStorage.getItem(REG_COOLDOWN_KEY) || String(DEFAULT_COOLDOWN_SEC), 10) || DEFAULT_COOLDOWN_SEC;
        if (savedEmail && sentAt && (Date.now() - sentAt) < OTP_SESSION_TTL_MS) {
          var elapsedSec = Math.floor((Date.now() - sentAt) / 1000);
          var remainingCooldown = Math.max(0, savedCooldown - elapsedSec);
          if (emailInput && !emailInput.value) emailInput.value = savedEmail;
          openOtpStep(savedEmail, remainingCooldown, '');
        } else {
          clearRegSession();
        }
      } catch (e) {}
    })();

    // OTP input digit-only sanitization & paste support
    if (otpInput) {
      otpInput.addEventListener('input', function () {
        this.value = this.value.replace(/\D/g, '').slice(0, 6);
      });
      otpInput.addEventListener('paste', function (e) {
        var clipboard = e.clipboardData || window.clipboardData;
        if (!clipboard) return;
        var pasted = clipboard.getData('text') || '';
        var digits = pasted.replace(/\D/g, '').slice(0, 6);
        if (digits) {
          e.preventDefault();
          this.value = digits;
        }
      });
    }

    // ===== STEP 1 SUBMIT: REQUEST REGISTRATION OTP =====
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.isRequestingOtp) return;
      clearStatus(formMsgBox);

      if (!state.allowRegistration) {
        showStatus(formMsgBox, 'New account registration is currently closed.', 'error');
        return;
      }

      var fullName = nameInput ? nameInput.value.trim() : '';
      var email = emailInput ? emailInput.value.trim().toLowerCase() : '';
      var password = passwordInput ? passwordInput.value : '';
      var confirmPassword = confirmInput ? confirmInput.value : '';

      if (!fullName) {
        showStatus(formMsgBox, 'Please enter your full name.', 'error');
        if (nameInput) nameInput.focus();
        return;
      }
      if (fullName.length < 2 || fullName.length > 100) {
        showStatus(formMsgBox, 'Full name must be between 2 and 100 characters.', 'error');
        if (nameInput) nameInput.focus();
        return;
      }
      if (!email || !EMAIL_REGEX.test(email)) {
        showStatus(formMsgBox, 'Please enter a valid email address.', 'error');
        if (emailInput) emailInput.focus();
        return;
      }
      if (email.length > 255) {
        showStatus(formMsgBox, 'Email address cannot exceed 255 characters.', 'error');
        if (emailInput) emailInput.focus();
        return;
      }
      if (!password) {
        showStatus(formMsgBox, 'Please create a password.', 'error');
        if (passwordInput) passwordInput.focus();
        return;
      }
      if (password.length < state.minPasswordLength) {
        showStatus(formMsgBox, 'Password must be at least ' + state.minPasswordLength + ' characters.', 'error');
        if (passwordInput) passwordInput.focus();
        return;
      }
      if (password !== confirmPassword) {
        showStatus(formMsgBox, 'Passwords do not match.', 'error');
        if (confirmInput) confirmInput.focus();
        return;
      }

      state.isRequestingOtp = true;
      setButtonLoading(submitBtn, true, 'Sending OTP...');
      showStatus(formMsgBox, 'Sending a 6-digit verification code to your email...', 'loading');

      try {
        var res = await fetch('/api/auth/register/request-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: fullName, email: email, password: password })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
            showBannedModal(data, email, formMsgBox);
            return;
          }
          if (res.status === 429 && data && data.retryAfter) {
            showStatus(
              formMsgBox,
              (data.error || 'Please wait before requesting another code.') + ' (' + data.retryAfter + 's)',
              'error'
            );
            return;
          }
          showStatus(formMsgBox, data.error || 'Unable to send verification code. Please try again.', 'error');
          return;
        }

        var cooldown = (data && Number(data.cooldownSeconds)) || DEFAULT_COOLDOWN_SEC;
        var verifiedEmail = (data && data.email) || email;
        saveRegSession(verifiedEmail, cooldown);
        clearStatus(formMsgBox);
        openOtpStep(
          verifiedEmail,
          cooldown,
          (data && data.message) || 'Verification code sent to your email.'
        );
      } catch (err) {
        showStatus(formMsgBox, 'Unable to connect to the server. Please try again.', 'error');
      } finally {
        state.isRequestingOtp = false;
        setButtonLoading(submitBtn, false);
        if (!state.allowRegistration && submitBtn) {
          submitBtn.disabled = true;
        }
      }
    });

    // ===== STEP 2 SUBMIT: VERIFY OTP & CREATE ACCOUNT =====
    otpForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.isVerifyingOtp) return;
      clearStatus(otpMsgBox);

      var email = state.activeEmail || (emailInput ? emailInput.value.trim().toLowerCase() : '');
      var otp = otpInput ? otpInput.value.trim() : '';

      if (!email || !EMAIL_REGEX.test(email)) {
        showStatus(otpMsgBox, 'Verification session not found. Please go back and enter your details.', 'error');
        return;
      }
      if (!/^\d{6}$/.test(otp)) {
        showStatus(otpMsgBox, 'Please enter all 6 digits of the verification code.', 'error');
        if (otpInput) otpInput.focus();
        return;
      }

      state.isVerifyingOtp = true;
      setButtonLoading(verifyBtn, true, 'Verifying...');
      showStatus(otpMsgBox, 'Verifying your code and creating your account...', 'loading');

      try {
        var res = await fetch('/api/auth/register/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, otp: otp })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
            showBannedModal(data, email, otpMsgBox);
            return;
          }
          showStatus(otpMsgBox, data.error || 'Invalid or expired verification code.', 'error');
          if (otpInput) otpInput.focus();
          return;
        }

        openDoneStep(data.status || 'pending', data.email || email, data.message);
      } catch (err) {
        showStatus(otpMsgBox, 'Unable to connect to the server. Please try again.', 'error');
      } finally {
        state.isVerifyingOtp = false;
        setButtonLoading(verifyBtn, false);
        if (!state.allowRegistration && verifyBtn) {
          verifyBtn.disabled = true;
        }
      }
    });

    // ===== STEP 2: RESEND OTP =====
    if (resendBtn) {
      resendBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        if (resendBtn.disabled || resendBtn.getAttribute('aria-disabled') === 'true' || state.isResendingOtp) {
          return;
        }

        var email = state.activeEmail;
        if (!email) {
          showStatus(otpMsgBox, 'Registration session expired. Please go back and submit your details again.', 'error');
          return;
        }

        state.isResendingOtp = true;
        resendBtn.disabled = true;
        resendBtn.setAttribute('aria-disabled', 'true');
        showStatus(otpMsgBox, 'Sending a new verification code...', 'loading');

        try {
          var res = await fetch('/api/auth/register/resend-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email })
          });
          var data = await res.json().catch(function () { return {}; });

          if (!res.ok) {
            if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
              showBannedModal(data, email, otpMsgBox);
              return;
            }
            if (res.status === 429 && data && data.retryAfter) {
              startCountdown(Number(data.retryAfter));
              showStatus(
                otpMsgBox,
                (data.error || 'Please wait before requesting another code.') + ' (' + data.retryAfter + 's)',
                'error'
              );
              return;
            }
            showStatus(otpMsgBox, data.error || 'Unable to resend verification code. Please try again.', 'error');
            resendBtn.disabled = false;
            resendBtn.setAttribute('aria-disabled', 'false');
            return;
          }

          var cooldown = (data && Number(data.cooldownSeconds)) || DEFAULT_COOLDOWN_SEC;
          saveRegSession(email, cooldown);
          startCountdown(cooldown);
          showStatus(otpMsgBox, (data && data.message) || 'A new 6-digit verification code has been sent to your email.', 'success');
          if (otpInput) {
            otpInput.value = '';
            otpInput.focus();
          }
        } catch (err) {
          showStatus(otpMsgBox, 'Unable to connect to the server while resending code.', 'error');
          resendBtn.disabled = false;
          resendBtn.setAttribute('aria-disabled', 'false');
        } finally {
          state.isResendingOtp = false;
        }
      });
    }

    // ===== STEP 2: BACK TO EDIT DETAILS =====
    if (backBtn) {
      backBtn.addEventListener('click', function () {
        stopCountdown();
        clearRegSession();
        clearStatus(otpMsgBox);
        clearStatus(formMsgBox);
        if (otpInput) otpInput.value = '';
        if (emailInput && state.activeEmail && !emailInput.value) {
          emailInput.value = state.activeEmail;
        }
        state.activeEmail = '';
        showStep('form');
        if (emailInput) {
          emailInput.focus();
          emailInput.select();
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggle();
    initSignupFlow();
  });

  window.Lib95.signup = {
    initPasswordToggle: initPasswordToggle
  };
})();
