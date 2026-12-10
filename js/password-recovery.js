/**
 * File: js/password-recovery.js
 * Xử lý luồng Quên mật khẩu bằng mã OTP qua Email:
 * 1. forgot_pass.html -> POST /api/auth/forgot-password
 * 2. send_email.html  -> POST /api/auth/verify-otp & Resend (đếm ngược 60s)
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
      btn.textContent = loadingText || 'Đang xử lý...';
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

  // ===== BƯỚC 1: TRANG NHẬP EMAIL (forgot_pass.html) =====
  function initForgotPage() {
    var form = document.getElementById('forgot-pass-form');
    if (!form) return;

    var emailInput = document.getElementById('email');
    var submitBtn = form.querySelector('button[type="submit"]');
    var msgBox = document.getElementById('auth-message');

    // Điền sẵn email nếu user quay lại từ bước nhập OTP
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
        showStatus(msgBox, 'Vui lòng nhập địa chỉ email hợp lệ.', 'error');
        if (emailInput) emailInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Đang gửi mã OTP...');
      showStatus(msgBox, 'Đang gửi mã OTP tới email của bạn...', 'loading');

      try {
        var res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          showStatus(msgBox, data.error || 'Không thể gửi mã OTP. Vui lòng thử lại.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        sessionStorage.setItem(EMAIL_KEY, email);
        sessionStorage.setItem(SENT_AT_KEY, String(Date.now()));
        sessionStorage.removeItem(TOKEN_KEY);

        showStatus(msgBox, data.message || 'Đã gửi mã OTP! Đang chuyển trang...', 'success');
        setTimeout(function () {
          window.location.href = 'send_email.html';
        }, 700);
      } catch (err) {
        showStatus(msgBox, 'Không thể kết nối máy chủ. Vui lòng thử lại.', 'error');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  // ===== BƯỚC 2: TRANG NHẬP MÃ OTP & GỬI LẠI (send_email.html) =====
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

    // Chỉ cho nhập số ở ô OTP
    if (otpInput) {
      otpInput.addEventListener('input', function () {
        this.value = this.value.replace(/\D/g, '').slice(0, 6);
      });
      otpInput.focus();
    }

    // Đếm ngược 60s cho nút Gửi lại mã OTP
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

    // Xử lý bấm Gửi lại mã OTP
    if (resendBtn) {
      resendBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        if (resendBtn.getAttribute('aria-disabled') === 'true') return;

        resendBtn.setAttribute('aria-disabled', 'true');
        showStatus(msgBox, 'Đang gửi lại mã OTP mới...', 'loading');

        try {
          var res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email })
          });
          var data = await res.json().catch(function () { return {}; });

          if (!res.ok) {
            showStatus(msgBox, data.error || 'Không thể gửi lại mã OTP.', 'error');
            resendBtn.setAttribute('aria-disabled', 'false');
            return;
          }

          sessionStorage.setItem(SENT_AT_KEY, String(Date.now()));
          startCountdown(RESEND_COOLDOWN_SEC);
          showStatus(msgBox, 'Đã gửi lại mã OTP mới tới email của bạn.', 'success');
          if (otpInput) {
            otpInput.value = '';
            otpInput.focus();
          }
        } catch (err) {
          showStatus(msgBox, 'Lỗi kết nối máy chủ khi gửi lại OTP.', 'error');
          resendBtn.setAttribute('aria-disabled', 'false');
        }
      });
    }

    // Xử lý xác thực OTP
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearStatus(msgBox);

      var otp = otpInput ? otpInput.value.trim() : '';
      if (!/^\d{6}$/.test(otp)) {
        showStatus(msgBox, 'Vui lòng nhập đủ 6 chữ số của mã OTP.', 'error');
        if (otpInput) otpInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Đang xác thực...');
      showStatus(msgBox, 'Đang kiểm tra mã OTP...', 'loading');

      try {
        var res = await fetch('/api/auth/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, otp: otp })
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok || !data.resetToken) {
          showStatus(msgBox, data.error || 'Mã OTP không chính xác hoặc đã hết hạn.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        sessionStorage.setItem(TOKEN_KEY, data.resetToken);
        showStatus(msgBox, 'Xác thực thành công! Đang chuyển sang bước đặt mật khẩu mới...', 'success');
        setTimeout(function () {
          window.location.href = 'reset_pass.html';
        }, 600);
      } catch (err) {
        showStatus(msgBox, 'Không thể kết nối máy chủ. Vui lòng thử lại.', 'error');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  // ===== BƯỚC 3: TRANG ĐẶT MẬT KHẨU MỚI (reset_pass.html) =====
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
        showStatus(msgBox, 'Vui lòng nhập mật khẩu mới.', 'error');
        if (passInput) passInput.focus();
        return;
      }
      if (newPassword.length < 6) {
        showStatus(msgBox, 'Mật khẩu mới phải có tối thiểu 6 ký tự.', 'error');
        if (passInput) passInput.focus();
        return;
      }
      if (newPassword !== confirmPassword) {
        showStatus(msgBox, 'Mật khẩu xác nhận không khớp.', 'error');
        if (confirmInput) confirmInput.focus();
        return;
      }

      setButtonLoading(submitBtn, true, 'Đang cập nhật...');
      showStatus(msgBox, 'Đang lưu mật khẩu mới...', 'loading');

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
          showStatus(msgBox, data.error || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }

        // Xóa sạch dữ liệu tạm sau khi đổi mật khẩu thành công
        clearRecoverySession();
        form.reset();

        showStatus(msgBox, data.message || 'Đặt lại mật khẩu thành công! Đang chuyển về trang đăng nhập...', 'success');
        setTimeout(function () {
          window.location.href = 'login.html';
        }, 1200);
      } catch (err) {
        showStatus(msgBox, 'Không thể kết nối máy chủ. Vui lòng thử lại.', 'error');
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
