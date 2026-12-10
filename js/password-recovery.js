/**
 * File: js/password-recovery.js
 * Password recovery via 6-digit email OTP:
 * 1. forgot_pass.html -> POST /api/auth/forgot-password
 * 2. send_email.html  -> POST /api/auth/verify-otp & Resend (60s cooldown)
 * 3. reset_pass.html  -> POST /api/auth/reset-password
 */

(function () {
  'use strict';

  var EMAIL_KEY = 'lib95:reset_email';
  var TOKEN_KEY = 'lib95:reset_token';
  var SENT_AT_KEY = 'lib95:reset_sent_at';
  var RESEND_COOLDOWN_SEC = 60;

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

  function clearRecoverySession() {
    sessionStorage.removeItem(EMAIL_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(SENT_AT_KEY);
  }

  // ===== STEP 1: ENTER EMAIL (forgot_pass.html) =====
  function initForgotPage() {
    var form = document.getElementById('forgot-pass-form');
    if (!form) return;

    var emailInput = document.getElementById('email');
    var submitBtn = form.querySelector('button[type="submit"]');
    var msgBox = document.getElementById('auth-message');

    var savedEmail = sessionStorage.getItem(EMAIL_KEY);
    if (savedEmail && emailInput && !emailInput.value) {
      emailInput.value = savedEmail;
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearStatus(msgBox);

      var email = emailInput ? emailInput.value.trim().toLowerCase() : '';
      var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || !emailRegex.test(email)) {
        showStatus(msgBox, 'Please enter a valid email address.', 'error');
        if (emailInput) emailInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Sending OTP...');
      showStatus(msgBox, 'Sending a 6-digit OTP code to your email...', 'loading');

      try {
        var res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
            clearStatus(msgBox);
            setButtonLoading(submitBtn, false);
            if (window.Lib95 && window.Lib95.banModal) {
              window.Lib95.banModal.show(
                { ban_reason: data.ban_reason || null, banned_at: data.banned_at || null, email: data.email || email },
                { isLoginPage: false }
              );
            } else {
              showStatus(msgBox, data.error || 'Your account has been banned.', 'error');
            }
            return;
          }
          showStatus(msgBox, data.error || 'Unable to send OTP code. Please try again.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        sessionStorage.setItem(EMAIL_KEY, email);
        sessionStorage.setItem(SENT_AT_KEY, String(Date.now()));
        sessionStorage.removeItem(TOKEN_KEY);

        showStatus(msgBox, data.message || 'OTP code sent! Redirecting...', 'success');
        setTimeout(function () {
          window.location.href = 'send_email.html';
        }, 700);
      } catch (err) {
        showStatus(msgBox, 'Unable to connect to the server. Please try again.', 'error');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  // ===== STEP 2: VERIFY OTP & RESEND (send_email.html) =====
  function initVerifyOtpPage() {
    var form = document.getElementById('verify-otp-form');
    if (!form) return;

    var email = sessionStorage.getItem(EMAIL_KEY);
    if (!email) {
      window.location.replace('forgot_pass.html');
      return;
    }

    var emailDisplay = document.getElementById('email-display');
    var otpInput = document.getElementById('otp-input');
    var submitBtn = document.getElementById('verify-otp-btn');
    var msgBox = document.getElementById('auth-message');
    var timerEl = document.getElementById('resend-timer');
    var timerWrap = document.getElementById('resend-timer-wrap');
    var resendBtn = document.getElementById('resend-btn');

    if (emailDisplay) emailDisplay.textContent = email;

    if (otpInput) {
      otpInput.addEventListener('input', function () {
        this.value = this.value.replace(/\D/g, '').slice(0, 6);
      });
      otpInput.focus();
    }

    var countdownInterval = null;

    function startCountdown(seconds) {
      if (countdownInterval) clearInterval(countdownInterval);
      var remaining = Math.max(0, Math.floor(seconds));

      function renderTimer() {
        if (remaining > 0) {
          if (timerEl) timerEl.textContent = String(remaining);
          if (timerWrap) timerWrap.hidden = false;
          if (resendBtn) resendBtn.setAttribute('aria-disabled', 'true');
        } else {
          if (timerEl) timerEl.textContent = '0';
          if (timerWrap) timerWrap.hidden = true;
          if (resendBtn) resendBtn.setAttribute('aria-disabled', 'false');
          if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
          }
        }
      }

      renderTimer();
      if (remaining > 0) {
        countdownInterval = setInterval(function () {
          remaining -= 1;
          renderTimer();
        }, 1000);
      }
    }

    var sentAt = parseInt(sessionStorage.getItem(SENT_AT_KEY) || '0', 10);
    var elapsedSec = sentAt ? Math.floor((Date.now() - sentAt) / 1000) : 0;
    var initialRemaining = sentAt ? Math.max(0, RESEND_COOLDOWN_SEC - elapsedSec) : RESEND_COOLDOWN_SEC;
    startCountdown(initialRemaining);

    if (resendBtn) {
      resendBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        if (resendBtn.getAttribute('aria-disabled') === 'true') return;

        resendBtn.setAttribute('aria-disabled', 'true');
        showStatus(msgBox, 'Sending a new OTP code...', 'loading');

        try {
          var res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email })
          });
          var data = await res.json().catch(function () { return {}; });

          if (!res.ok) {
            if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
              clearStatus(msgBox);
              if (window.Lib95 && window.Lib95.banModal) {
                window.Lib95.banModal.show(
                  { ban_reason: data.ban_reason || null, banned_at: data.banned_at || null, email: data.email || email },
                  { isLoginPage: false }
                );
              }
              return;
            }
            showStatus(msgBox, data.error || 'Unable to resend OTP code. Please try again.', 'error');
            resendBtn.setAttribute('aria-disabled', 'false');
            return;
          }

          sessionStorage.setItem(SENT_AT_KEY, String(Date.now()));
          startCountdown(RESEND_COOLDOWN_SEC);
          showStatus(msgBox, 'A new 6-digit OTP code has been sent to your email.', 'success');
          if (otpInput) {
            otpInput.value = '';
            otpInput.focus();
          }
        } catch (err) {
          showStatus(msgBox, 'Server connection error while resending OTP.', 'error');
          resendBtn.setAttribute('aria-disabled', 'false');
        }
      });
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearStatus(msgBox);

      var otp = otpInput ? otpInput.value.trim() : '';
      if (!/^\d{6}$/.test(otp)) {
        showStatus(msgBox, 'Please enter all 6 digits of the OTP code.', 'error');
        if (otpInput) otpInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Verifying...');
      showStatus(msgBox, 'Verifying your OTP code...', 'loading');

      try {
        var res = await fetch('/api/auth/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, otp: otp })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok || !data.resetToken) {
          if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
            clearStatus(msgBox);
            setButtonLoading(submitBtn, false);
            if (window.Lib95 && window.Lib95.banModal) {
              window.Lib95.banModal.show(
                { ban_reason: data.ban_reason || null, banned_at: data.banned_at || null, email: data.email || email },
                { isLoginPage: false }
              );
            }
            return;
          }
          showStatus(msgBox, data.error || 'Invalid or expired OTP code.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        sessionStorage.setItem(TOKEN_KEY, data.resetToken);
        showStatus(msgBox, 'OTP verified! Redirecting to set your new password...', 'success');
        setTimeout(function () {
          window.location.href = 'reset_pass.html';
        }, 600);
      } catch (err) {
        showStatus(msgBox, 'Unable to connect to the server. Please try again.', 'error');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  // ===== STEP 3: CREATE NEW PASSWORD (reset_pass.html) =====
  function initResetPassPage() {
    var form = document.getElementById('reset-pass-form');
    if (!form) return;

    var resetToken = sessionStorage.getItem(TOKEN_KEY);
    if (!resetToken) {
      window.location.replace('forgot_pass.html');
      return;
    }

    var passInput = document.getElementById('password');
    var confirmInput = document.getElementById('confirm-password');
    var submitBtn = form.querySelector('button[type="submit"]');
    var msgBox = document.getElementById('auth-message');

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearStatus(msgBox);

      var newPassword = passInput ? passInput.value : '';
      var confirmPassword = confirmInput ? confirmInput.value : '';

      if (!newPassword) {
        showStatus(msgBox, 'Please enter a new password.', 'error');
        if (passInput) passInput.focus();
        return;
      }
      if (newPassword.length < 6) {
        showStatus(msgBox, 'New password must be at least 6 characters long.', 'error');
        if (passInput) passInput.focus();
        return;
      }
      if (newPassword !== confirmPassword) {
        showStatus(msgBox, 'Passwords do not match.', 'error');
        if (confirmInput) confirmInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Updating...');
      showStatus(msgBox, 'Saving your new password...', 'loading');

      try {
        var res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resetToken: resetToken,
            newPassword: newPassword
          })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
            clearStatus(msgBox);
            setButtonLoading(submitBtn, false);
            if (window.Lib95 && window.Lib95.banModal) {
              window.Lib95.banModal.show(
                { ban_reason: data.ban_reason || null, banned_at: data.banned_at || null, email: data.email || null },
                { isLoginPage: false }
              );
            }
            return;
          }
          showStatus(msgBox, data.error || 'Unable to reset password. Please try again.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        clearRecoverySession();
        form.reset();

        showStatus(msgBox, data.message || 'Password updated successfully! Redirecting to login...', 'success');
        setTimeout(function () {
          window.location.href = 'login.html';
        }, 1200);
      } catch (err) {
        showStatus(msgBox, 'Unable to connect to the server. Please try again.', 'error');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initForgotPage();
    initVerifyOtpPage();
    initResetPassPage();
  });
})();
