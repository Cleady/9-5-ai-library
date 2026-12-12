/**
 * File: settings-account.js
 * Mục đích: Xử lý logic tab Account (Email, 2-step OTP Change Password, 2FA, Connected Accounts).
 */

(function () {
  const S = window.Lib95.settings;

  // DOM Elements
  const emailText = document.getElementById("acc-email-text");
  const btnEditEmail = document.getElementById("btn-edit-email");
  const btnChangePwd = document.getElementById("btn-change-password");
  const toggle2FA = document.getElementById("acc-2fa-toggle");
  const connectedList = document.getElementById("acc-connected-list");

  // Modal đổi mật khẩu (2 bước: Step 1 nhập mật khẩu -> Step 2 xác minh Email OTP)
  const pwdStepLabel = document.getElementById("pwd-step-label");
  const formPwd = document.getElementById("form-password");
  const pwdCurrent = document.getElementById("pwd-current");
  const pwdNew = document.getElementById("pwd-new");
  const pwdConfirm = document.getElementById("pwd-confirm");
  const pwdError = document.getElementById("pwd-error");
  const btnSendOtp = document.getElementById("btn-send-pwd-otp");

  const formPwdOtp = document.getElementById("form-password-otp");
  const otpMaskedEmail = document.getElementById("pwd-otp-masked-email");
  const otpInput = document.getElementById("pwd-otp-input");
  const otpError = document.getElementById("pwd-otp-error");
  const otpInfo = document.getElementById("pwd-otp-info");
  const resendTimerWrap = document.getElementById("pwd-resend-timer-wrap");
  const resendTimerEl = document.getElementById("pwd-resend-timer");
  const btnResendOtp = document.getElementById("btn-resend-pwd-otp");
  const btnPwdBack = document.getElementById("btn-pwd-back");
  const btnVerifySave = document.getElementById("btn-verify-save-pwd");

  const EYE_OPEN_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  const EYE_CLOSED_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';

  const DEFAULT_COOLDOWN_SEC = 60;

  let minPwdLength = 6;
  let resendInterval = null;
  let isSendingOtp = false;
  let isResendingOtp = false;
  let isVerifyingPwd = false;

  function loadAccount() {
    let localUser = null;
    try {
      localUser = JSON.parse(localStorage.getItem("user"));
    } catch (e) {}

    const settings = S.core.getData().settings;

    if (emailText) {
      if (localUser && localUser.username) {
        emailText.textContent = localUser.username;
      } else {
        emailText.textContent = "Not provided";
      }
    }

    if (toggle2FA) toggle2FA.checked = settings.account.twoFactor;

    const connections = [
      { provider: "Google", email: "Not connected", connected: false }
    ];

    if (connectedList) {
      connectedList.innerHTML = "";
      connections.forEach((acc) => {
        const row = document.createElement("div");
        row.className = "set-list-row";

        let iconHtml = `<div class="set-row-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg></div>`;
        if (acc.provider === "Google") {
          iconHtml = `<div class="set-row-icon" style="filter: grayscale(1); opacity: 0.5;"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg></div>`;
        }

        row.innerHTML = `
          ${iconHtml}
          <div class="set-row-content">
            <div class="set-row-title">${acc.provider}</div>
            <div class="set-row-desc" style="color: #94a3b8; font-style: italic;">${acc.email}</div>
          </div>
          <button type="button" class="set-pill-disconnect" style="pointer-events: none; opacity: 0.5;">
            Not connected
          </button>
        `;

        connectedList.appendChild(row);
      });
    }
  }

  // --- SỰ KIỆN EMAIL ---
  if (btnEditEmail) {
    btnEditEmail.addEventListener("click", () => {
      S.core.showToast("Email change requires backend verification.");
    });
  }

  // --- CẬP NHẬT ĐỘ DÀI MẬT KHẨU TỐI THIỂU TỪ CẤU HÌNH HỆ THỐNG ---
  function applyMinPwdLength(val) {
    const parsed = parseInt(val, 10);
    if (parsed >= 6 && parsed <= 64) {
      minPwdLength = parsed;
      const ruleText = document.getElementById("pwd-rules-text");
      if (ruleText) ruleText.textContent = `Minimum ${minPwdLength} characters.`;
      if (pwdNew) pwdNew.setAttribute("minlength", String(minPwdLength));
    }
  }

  try {
    const cached = localStorage.getItem("site_settings_cache") || localStorage.getItem("lib95:site_settings");
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.min_password_length) applyMinPwdLength(parsed.min_password_length);
    }
  } catch (e) {}

  fetch("/api/settings/public", { headers: { Accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.min_password_length) applyMinPwdLength(data.min_password_length);
    })
    .catch(() => {});

  // --- QUẢN LÝ BƯỚC & ĐỒNG HỒ RESEND OTP ---
  function stopResendTimer() {
    if (resendInterval) {
      clearInterval(resendInterval);
      resendInterval = null;
    }
  }

  function startResendTimer(seconds) {
    stopResendTimer();
    let remaining = Math.max(0, Math.floor(seconds));

    function render() {
      if (remaining > 0) {
        if (resendTimerEl) resendTimerEl.textContent = String(remaining);
        if (resendTimerWrap) resendTimerWrap.hidden = false;
        if (btnResendOtp) btnResendOtp.disabled = true;
      } else {
        if (resendTimerEl) resendTimerEl.textContent = "0";
        if (resendTimerWrap) resendTimerWrap.hidden = true;
        if (btnResendOtp) btnResendOtp.disabled = false;
        stopResendTimer();
      }
    }

    render();
    if (remaining > 0) {
      resendInterval = setInterval(() => {
        remaining -= 1;
        render();
      }, 1000);
    }
  }

  function setStep(step) {
    const isStep2 = step === 2;
    if (formPwd) formPwd.hidden = isStep2;
    if (formPwdOtp) formPwdOtp.hidden = !isStep2;
    if (pwdStepLabel) {
      pwdStepLabel.textContent = isStep2
        ? "Step 2 of 2 · Verify email code"
        : "Step 1 of 2 · Enter your passwords";
    }
  }

  function clearOtpMessages() {
    if (otpError) otpError.textContent = "";
    if (otpInfo) {
      otpInfo.textContent = "";
      otpInfo.hidden = true;
    }
  }

  function resetPasswordModal() {
    stopResendTimer();
    isSendingOtp = false;
    isResendingOtp = false;
    isVerifyingPwd = false;

    if (formPwd) formPwd.reset();
    if (formPwdOtp) formPwdOtp.reset();
    if (pwdError) pwdError.textContent = "";
    clearOtpMessages();

    if (btnSendOtp) {
      btnSendOtp.disabled = false;
      btnSendOtp.textContent = "Send OTP";
    }
    if (btnVerifySave) {
      btnVerifySave.disabled = false;
      btnVerifySave.textContent = "Verify & Save Password";
    }
    if (btnResendOtp) {
      btnResendOtp.disabled = true;
      btnResendOtp.textContent = "Resend Code";
    }

    document.querySelectorAll("#modal-password .btn-toggle-pwd").forEach((btn) => {
      const targetId = btn.getAttribute("data-target");
      const input = document.getElementById(targetId);
      if (input) input.type = "password";
      btn.setAttribute("aria-label", "Show password");
      btn.innerHTML = EYE_OPEN_SVG;
    });

    setStep(1);
  }

  function openPasswordModal() {
    resetPasswordModal();
    S.core.openModal("modal-password");
    if (pwdCurrent) {
      setTimeout(() => pwdCurrent.focus(), 30);
    }
  }

  // Export cho settings-core.js (đồng bộ mở qua #password và đóng/reset modal)
  S.account = {
    openPasswordModal,
    resetPasswordModal
  };

  if (btnChangePwd) {
    btnChangePwd.addEventListener("click", openPasswordModal);
  }

  const userMenuChangePwd = document.getElementById("user-menu-change-pwd");
  if (userMenuChangePwd) {
    userMenuChangePwd.addEventListener("click", (e) => {
      e.preventDefault();
      window.location.hash = "account";
      openPasswordModal();
    });
  }

  // Bật/tắt ẩn hiện mật khẩu trong modal
  document.querySelectorAll("#modal-password .btn-toggle-pwd").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-target");
      const input = document.getElementById(targetId);
      if (input) {
        const isPassword = input.type === "password";
        input.type = isPassword ? "text" : "password";
        btn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
        btn.innerHTML = isPassword ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
      }
    });
  });

  // Tự động xóa lỗi khi người dùng gõ lại
  [pwdCurrent, pwdNew, pwdConfirm].forEach((input) => {
    if (input) {
      input.addEventListener("input", () => {
        if (pwdError) pwdError.textContent = "";
      });
    }
  });

  // Lọc chỉ nhận 6 chữ số + hỗ trợ dán mã OTP
  if (otpInput) {
    otpInput.addEventListener("input", function () {
      this.value = this.value.replace(/\D/g, "").slice(0, 6);
      clearOtpMessages();
    });
    otpInput.addEventListener("paste", function (e) {
      const clipboard = e.clipboardData || window.clipboardData;
      if (!clipboard) return;
      const digits = (clipboard.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      if (digits) {
        e.preventDefault();
        this.value = digits;
        clearOtpMessages();
      }
    });
  }

  function validateStep1Inputs() {
    const pCurrent = pwdCurrent ? pwdCurrent.value : "";
    const pNew = pwdNew ? pwdNew.value : "";
    const pConfirm = pwdConfirm ? pwdConfirm.value : "";

    if (!pCurrent) {
      if (pwdError) pwdError.textContent = "Please enter your current password.";
      if (pwdCurrent) pwdCurrent.focus();
      return null;
    }
    if (!pNew) {
      if (pwdError) pwdError.textContent = "Please enter a new password.";
      if (pwdNew) pwdNew.focus();
      return null;
    }
    if (pNew.length < minPwdLength) {
      if (pwdError) pwdError.textContent = `New password must be at least ${minPwdLength} characters.`;
      if (pwdNew) pwdNew.focus();
      return null;
    }
    if (pNew !== pConfirm) {
      if (pwdError) pwdError.textContent = "Confirmation password does not match.";
      if (pwdConfirm) pwdConfirm.focus();
      return null;
    }
    if (pNew === pCurrent) {
      if (pwdError) pwdError.textContent = "New password must be different from your current password.";
      if (pwdNew) pwdNew.focus();
      return null;
    }

    return { currentPassword: pCurrent, newPassword: pNew, confirmPassword: pConfirm };
  }

  // ===== STEP 1 SUBMIT: REQUEST EMAIL OTP =====
  if (formPwd) {
    formPwd.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSendingOtp) return;
      if (pwdError) pwdError.textContent = "";

      const validated = validateStep1Inputs();
      if (!validated) return;

      const token = localStorage.getItem("token");
      if (!token) {
        if (pwdError) pwdError.textContent = "Please sign in again to change your password.";
        return;
      }

      isSendingOtp = true;
      if (btnSendOtp) {
        btnSendOtp.disabled = true;
        btnSendOtp.textContent = "Sending OTP...";
      }

      try {
        const res = await fetch("/api/users/change-password/request-otp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({
            current_password: validated.currentPassword,
            new_password: validated.newPassword,
            confirm_password: validated.confirmPassword
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 429 && data.retryAfter) {
            if (pwdError) {
              pwdError.textContent = `${data.error || "Please wait before requesting another code."} (${data.retryAfter}s)`;
            }
          } else if (pwdError) {
            pwdError.textContent = data.error || data.message || "Failed to send verification code.";
          }
          return;
        }

        if (otpMaskedEmail) {
          otpMaskedEmail.textContent = data.maskedEmail || "your email";
        }
        if (otpInput) otpInput.value = "";
        clearOtpMessages();
        setStep(2);
        startResendTimer(Number(data.cooldownSeconds) || DEFAULT_COOLDOWN_SEC);
        if (otpInput) {
          setTimeout(() => otpInput.focus(), 30);
        }
      } catch (err) {
        console.error("Request change password OTP error:", err);
        if (pwdError) pwdError.textContent = "Server connection error. Please try again later.";
      } finally {
        isSendingOtp = false;
        if (btnSendOtp) {
          btnSendOtp.disabled = false;
          btnSendOtp.textContent = "Send OTP";
        }
      }
    });
  }

  // ===== STEP 2: RESEND OTP =====
  if (btnResendOtp) {
    btnResendOtp.addEventListener("click", async () => {
      if (btnResendOtp.disabled || isResendingOtp) return;
      clearOtpMessages();

      const token = localStorage.getItem("token");
      if (!token) {
        if (otpError) otpError.textContent = "Please sign in again to continue.";
        return;
      }

      const pCurrent = pwdCurrent ? pwdCurrent.value : "";
      const pNew = pwdNew ? pwdNew.value : "";
      const pConfirm = pwdConfirm ? pwdConfirm.value : "";
      if (!pCurrent || !pNew) {
        setStep(1);
        return;
      }

      isResendingOtp = true;
      btnResendOtp.disabled = true;
      btnResendOtp.textContent = "Sending...";

      try {
        const res = await fetch("/api/users/change-password/request-otp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({
            current_password: pCurrent,
            new_password: pNew,
            confirm_password: pConfirm
          })
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          if (res.status === 429 && data.retryAfter) {
            startResendTimer(Number(data.retryAfter));
            if (otpError) {
              otpError.textContent = `${data.error || "Please wait before requesting another code."} (${data.retryAfter}s)`;
            }
          } else {
            if (otpError) otpError.textContent = data.error || "Unable to resend verification code.";
            btnResendOtp.disabled = false;
          }
          return;
        }

        if (otpMaskedEmail && data.maskedEmail) {
          otpMaskedEmail.textContent = data.maskedEmail;
        }
        startResendTimer(Number(data.cooldownSeconds) || DEFAULT_COOLDOWN_SEC);
        if (otpInput) {
          otpInput.value = "";
          otpInput.focus();
        }
        if (otpInfo) {
          otpInfo.textContent = "A new 6-digit verification code has been sent to your email.";
          otpInfo.hidden = false;
        }
      } catch (err) {
        console.error("Resend change password OTP error:", err);
        if (otpError) otpError.textContent = "Server connection error while resending code.";
        btnResendOtp.disabled = false;
      } finally {
        isResendingOtp = false;
        btnResendOtp.textContent = "Resend Code";
      }
    });
  }

  // ===== STEP 2: BACK TO STEP 1 =====
  if (btnPwdBack) {
    btnPwdBack.addEventListener("click", () => {
      clearOtpMessages();
      if (otpInput) otpInput.value = "";
      setStep(1);
      if (pwdNew) pwdNew.focus();
    });
  }

  // ===== STEP 2 SUBMIT: VERIFY OTP & SAVE NEW PASSWORD =====
  if (formPwdOtp) {
    formPwdOtp.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isVerifyingPwd) return;
      clearOtpMessages();

      const otpCode = otpInput ? otpInput.value.trim() : "";
      if (!/^\d{6}$/.test(otpCode)) {
        if (otpError) otpError.textContent = "Please enter the 6-digit verification code.";
        if (otpInput) otpInput.focus();
        return;
      }

      const token = localStorage.getItem("token");
      if (!token) {
        if (otpError) otpError.textContent = "Please sign in again to change your password.";
        return;
      }

      const pCurrent = pwdCurrent ? pwdCurrent.value : "";
      const pNew = pwdNew ? pwdNew.value : "";
      const pConfirm = pwdConfirm ? pwdConfirm.value : "";

      isVerifyingPwd = true;
      if (btnVerifySave) {
        btnVerifySave.disabled = true;
        btnVerifySave.textContent = "Verifying...";
      }

      try {
        const res = await fetch("/api/users/change-password", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({
            current_password: pCurrent,
            new_password: pNew,
            confirm_password: pConfirm,
            otp_code: otpCode
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (otpError) {
            otpError.textContent = data.error || data.message || "Failed to verify code and change password.";
          }
          if (otpInput) otpInput.focus();
          return;
        }

        S.core.closeModal("modal-password");
        S.core.showToast("Password changed successfully!", 3000);
      } catch (err) {
        console.error("Verify & change password error:", err);
        if (otpError) otpError.textContent = "Server connection error. Please try again later.";
      } finally {
        isVerifyingPwd = false;
        if (btnVerifySave) {
          btnVerifySave.disabled = false;
          btnVerifySave.textContent = "Verify & Save Password";
        }
      }
    });
  }

  // --- SỰ KIỆN 2FA Tự lưu ---
  if (toggle2FA) {
    toggle2FA.addEventListener("change", (e) => {
      const data = S.core.getData();
      data.settings.account.twoFactor = e.target.checked;
      S.core.saveData(data);
      if (e.target.checked) {
        S.core.showToast("Two-factor authentication enabled.", 2000);
      } else {
        S.core.showToast("Two-factor authentication disabled.", 2000);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadAccount();
  });
})();
