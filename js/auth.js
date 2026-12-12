document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('login-form') || document.querySelector('.auth-form');
    if (!loginForm || loginForm.id === 'signup-form' || document.getElementById('name') !== null) return;

    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    let minPasswordLength = 6;

    // Fetch public min_password_length dynamically (fallback 6)
    fetch('/api/settings/public', { headers: { Accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
            const parsed = data && parseInt(data.min_password_length, 10);
            if (parsed >= 6 && parsed <= 64) {
                minPasswordLength = parsed;
                const actPwd = document.getElementById('activate-new-password');
                if (actPwd) actPwd.placeholder = `Minimum ${parsed} characters`;
            }
        })
        .catch(() => {});

    // === DOM REFERENCES ===
    const loginView = document.getElementById('login-view');
    const activateView = document.getElementById('activate-view');
    const activateStepEmail = document.getElementById('activate-step-email');
    const activateStepComplete = document.getElementById('activate-step-complete');

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const submitBtn = document.getElementById('btn-login-submit') || loginForm.querySelector('button[type="submit"]');
    const activateBanner = document.getElementById('login-activate-banner');
    const activateBannerText = document.getElementById('login-activate-banner-text');
    const btnQuickActivate = document.getElementById('btn-quick-activate');
    const btnOpenActivate = document.getElementById('btn-open-activate');

    const activateEmailForm = document.getElementById('activate-email-form');
    const activateEmailInput = document.getElementById('activate-email');
    const activateEmailMsg = document.getElementById('activate-email-msg');
    const btnSendActivationOtp = document.getElementById('btn-send-activation-otp');

    const activateCompleteForm = document.getElementById('activate-complete-form');
    const activateEmailDisplay = document.getElementById('activate-email-display');
    const activateOtpInput = document.getElementById('activate-otp');
    const activateNewPwd = document.getElementById('activate-new-password');
    const activateConfirmPwd = document.getElementById('activate-confirm-password');
    const activateCompleteMsg = document.getElementById('activate-complete-msg');
    const btnCompleteActivation = document.getElementById('btn-complete-activation');
    const resendTimerWrap = document.getElementById('activate-resend-timer-wrap');
    const resendTimerEl = document.getElementById('activate-resend-timer');
    const btnResendActivationOtp = document.getElementById('btn-resend-activation-otp');
    const btnActivateBackEmail = document.getElementById('btn-activate-back-email');
    const btnBackToLogin1 = document.getElementById('btn-back-to-login-1');
    const btnBackToLogin2 = document.getElementById('btn-back-to-login-2');

    // Message box for Login form
    const msgBox = document.createElement('p');
    msgBox.id = 'auth-message';
    msgBox.style.fontSize = '0.9em';
    msgBox.style.marginTop = '6px';
    msgBox.style.marginBottom = '6px';
    msgBox.style.textAlign = 'center';
    msgBox.style.fontWeight = '500';
    const formActions = loginForm.querySelector('.form-actions') || loginForm;
    loginForm.insertBefore(msgBox, formActions);

    let activeActivationEmail = '';
    let pendingNotActivatedEmail = '';
    let resendInterval = null;
    let isLoggingIn = false;
    let isRequestingActivation = false;
    let isResendingActivation = false;
    let isCompletingActivation = false;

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

    function hideActivateBanner() {
        if (activateBanner) activateBanner.hidden = true;
        if (activateBannerText) activateBannerText.textContent = '';
        pendingNotActivatedEmail = '';
    }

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
                if (btnResendActivationOtp) btnResendActivationOtp.disabled = true;
            } else {
                if (resendTimerEl) resendTimerEl.textContent = '0';
                if (resendTimerWrap) resendTimerWrap.hidden = true;
                if (btnResendActivationOtp) btnResendActivationOtp.disabled = false;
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

    function redirectAfterLogin() {
        const redirectUrl = sessionStorage.getItem('redirectUrl');
        sessionStorage.removeItem('redirectUrl');
        if (redirectUrl && !redirectUrl.includes('login.html') && !redirectUrl.includes('signup.html')) {
            if (redirectUrl.startsWith('/') || redirectUrl.startsWith('http') || redirectUrl.startsWith('../')) {
                window.location.href = redirectUrl;
            } else {
                window.location.href = '../../' + redirectUrl;
            }
        } else {
            window.location.href = '../../home_page/home_page.html';
        }
    }

    function showBanned(data, fallbackEmail, targetMsgBox) {
        const banInfo = {
            ban_reason: (data && data.ban_reason) || null,
            banned_at: (data && data.banned_at) || null,
            email: (data && data.email) || fallbackEmail
        };
        if (window.Lib95 && window.Lib95.banModal) {
            if (targetMsgBox) targetMsgBox.textContent = '';
            window.Lib95.banModal.show(banInfo, { isLoginPage: true });
        } else if (typeof window.showLib95BanModal === 'function') {
            if (targetMsgBox) targetMsgBox.textContent = '';
            window.showLib95BanModal(banInfo, { isLoginPage: true });
        } else if (targetMsgBox) {
            targetMsgBox.textContent = (data && data.error) || 'Your account has been banned.';
            targetMsgBox.style.color = '#dc3545';
        }
    }

    function openLoginView(prefillEmail) {
        stopResendTimer();
        clearStatus(activateEmailMsg);
        clearStatus(activateCompleteMsg);
        if (activateView) activateView.hidden = true;
        if (loginView) loginView.hidden = false;
        if (prefillEmail && emailInput) emailInput.value = prefillEmail;
        if (emailInput) emailInput.focus();
    }

    function openActivateView(prefillEmail) {
        hideActivateBanner();
        msgBox.textContent = '';
        clearStatus(activateEmailMsg);
        clearStatus(activateCompleteMsg);
        if (loginView) loginView.hidden = true;
        if (activateView) activateView.hidden = false;
        if (activateStepEmail) activateStepEmail.hidden = false;
        if (activateStepComplete) activateStepComplete.hidden = true;
        if (activateEmailInput) {
            activateEmailInput.value = prefillEmail || (emailInput ? emailInput.value.trim() : '');
            setTimeout(() => activateEmailInput.focus(), 30);
        }
    }

    // Check URL query (?activate=1&email=...) or sessionStorage prefill
    try {
        const params = new URLSearchParams(window.location.search);
        const queryEmail = (params.get('email') || '').trim();
        if (params.get('activate') === '1') {
            openActivateView(queryEmail);
        } else {
            const prefillEmail = queryEmail || sessionStorage.getItem('lib95:login_prefill_email');
            if (prefillEmail && emailInput) {
                emailInput.value = prefillEmail;
                sessionStorage.removeItem('lib95:login_prefill_email');
                if (passwordInput) passwordInput.focus();
            }
        }
    } catch (e) {}

    if (btnOpenActivate) {
        btnOpenActivate.addEventListener('click', (e) => {
            e.preventDefault();
            openActivateView(emailInput ? emailInput.value.trim() : '');
        });
    }
    if (btnQuickActivate) {
        btnQuickActivate.addEventListener('click', () => {
            openActivateView(pendingNotActivatedEmail || (emailInput ? emailInput.value.trim() : ''));
        });
    }
    [btnBackToLogin1, btnBackToLogin2].forEach((btn) => {
        if (btn) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                openLoginView(activeActivationEmail || (activateEmailInput ? activateEmailInput.value.trim() : ''));
            });
        }
    });
    if (btnActivateBackEmail) {
        btnActivateBackEmail.addEventListener('click', () => {
            stopResendTimer();
            clearStatus(activateCompleteMsg);
            if (activateStepComplete) activateStepComplete.hidden = true;
            if (activateStepEmail) activateStepEmail.hidden = false;
            if (activateEmailInput) activateEmailInput.focus();
        });
    }

    // Digit-only OTP input + paste support
    if (activateOtpInput) {
        activateOtpInput.addEventListener('input', function () {
            this.value = this.value.replace(/\D/g, '').slice(0, 6);
        });
        activateOtpInput.addEventListener('paste', function (e) {
            const cb = e.clipboardData || window.clipboardData;
            if (!cb) return;
            const digits = (cb.getData('text') || '').replace(/\D/g, '').slice(0, 6);
            if (digits) {
                e.preventDefault();
                this.value = digits;
            }
        });
    }

    // === 1. LOGIN SUBMIT ===
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isLoggingIn) return;
        hideActivateBanner();

        const email = emailInput ? emailInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value : '';

        if (!email || !password) {
            msgBox.textContent = 'Please enter email and password.';
            msgBox.style.color = '#dc3545';
            return;
        }

        isLoggingIn = true;
        if (submitBtn) submitBtn.disabled = true;
        msgBox.textContent = 'Processing...';
        msgBox.style.color = '#0d6efd';

        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: email, password })
            });
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
                    showBanned(data, email, msgBox);
                    return;
                }
                if (res.status === 403 && data && data.code === 'ACCOUNT_NOT_ACTIVATED') {
                    msgBox.textContent = '';
                    pendingNotActivatedEmail = data.email || email;
                    if (activateBannerText) {
                        activateBannerText.textContent =
                            data.error || 'Your account has not been activated yet. Set your password via Email OTP to sign in.';
                    }
                    if (activateBanner) activateBanner.hidden = false;
                    return;
                }
                msgBox.textContent = data.error || 'Login failed';
                msgBox.style.color = '#dc3545';
                return;
            }

            msgBox.textContent = 'Login successful! Redirecting...';
            msgBox.style.color = '#198754';
            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            setTimeout(redirectAfterLogin, 800);
        } catch (err) {
            msgBox.textContent = 'Server connection error.';
            msgBox.style.color = '#dc3545';
        } finally {
            isLoggingIn = false;
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    // === 2. ACTIVATION STEP 1: REQUEST OTP ===
    if (activateEmailForm) {
        activateEmailForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (isRequestingActivation) return;
            clearStatus(activateEmailMsg);

            const email = activateEmailInput ? activateEmailInput.value.trim().toLowerCase() : '';
            if (!email || !EMAIL_REGEX.test(email)) {
                showStatus(activateEmailMsg, 'Please enter a valid email address.', 'error');
                if (activateEmailInput) activateEmailInput.focus();
                return;
            }

            isRequestingActivation = true;
            if (btnSendActivationOtp) btnSendActivationOtp.disabled = true;
            showStatus(activateEmailMsg, 'Sending 6-digit activation code to your email...', 'loading');

            try {
                const res = await fetch('/api/auth/request-activation-otp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
                const data = await res.json().catch(() => ({}));

                if (!res.ok) {
                    if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
                        showBanned(data, email, activateEmailMsg);
                        return;
                    }
                    if (res.status === 429 && data.retryAfter) {
                        showStatus(activateEmailMsg, `${data.error || 'Please wait before requesting another code.'} (${data.retryAfter}s)`, 'error');
                        return;
                    }
                    showStatus(activateEmailMsg, data.error || 'Unable to send activation code.', 'error');
                    return;
                }

                activeActivationEmail = data.email || email;
                if (activateEmailDisplay) activateEmailDisplay.textContent = activeActivationEmail;
                if (activateOtpInput) activateOtpInput.value = '';
                if (activateNewPwd) activateNewPwd.value = '';
                if (activateConfirmPwd) activateConfirmPwd.value = '';
                clearStatus(activateEmailMsg);
                clearStatus(activateCompleteMsg);
                if (activateStepEmail) activateStepEmail.hidden = true;
                if (activateStepComplete) activateStepComplete.hidden = false;
                startResendTimer(Number(data.cooldownSeconds) || 60);
                showStatus(activateCompleteMsg, data.message || 'Activation code sent to your email.', 'success');
                if (activateOtpInput) setTimeout(() => activateOtpInput.focus(), 30);
            } catch (err) {
                showStatus(activateEmailMsg, 'Server connection error. Please try again.', 'error');
            } finally {
                isRequestingActivation = false;
                if (btnSendActivationOtp) btnSendActivationOtp.disabled = false;
            }
        });
    }

    // === 3. ACTIVATION STEP 2: RESEND OTP ===
    if (btnResendActivationOtp) {
        btnResendActivationOtp.addEventListener('click', async () => {
            if (btnResendActivationOtp.disabled || isResendingActivation || !activeActivationEmail) return;
            clearStatus(activateCompleteMsg);
            isResendingActivation = true;
            btnResendActivationOtp.disabled = true;
            showStatus(activateCompleteMsg, 'Sending a new activation code...', 'loading');

            try {
                const res = await fetch('/api/auth/request-activation-otp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: activeActivationEmail })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    if (res.status === 429 && data.retryAfter) {
                        startResendTimer(Number(data.retryAfter));
                        showStatus(activateCompleteMsg, `${data.error || 'Please wait.'} (${data.retryAfter}s)`, 'error');
                        return;
                    }
                    showStatus(activateCompleteMsg, data.error || 'Unable to resend activation code.', 'error');
                    btnResendActivationOtp.disabled = false;
                    return;
                }
                startResendTimer(Number(data.cooldownSeconds) || 60);
                showStatus(activateCompleteMsg, 'A new 6-digit activation code has been sent to your email.', 'success');
                if (activateOtpInput) {
                    activateOtpInput.value = '';
                    activateOtpInput.focus();
                }
            } catch (err) {
                showStatus(activateCompleteMsg, 'Server connection error while resending code.', 'error');
                btnResendActivationOtp.disabled = false;
            } finally {
                isResendingActivation = false;
            }
        });
    }

    // === 4. ACTIVATION STEP 2: COMPLETE ACTIVATION ===
    if (activateCompleteForm) {
        activateCompleteForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (isCompletingActivation) return;
            clearStatus(activateCompleteMsg);

            const otp = activateOtpInput ? activateOtpInput.value.trim() : '';
            const newPassword = activateNewPwd ? activateNewPwd.value : '';
            const confirmPassword = activateConfirmPwd ? activateConfirmPwd.value : '';

            if (!/^\d{6}$/.test(otp)) {
                showStatus(activateCompleteMsg, 'Please enter the 6-digit activation code.', 'error');
                if (activateOtpInput) activateOtpInput.focus();
                return;
            }
            if (newPassword.length < minPasswordLength) {
                showStatus(activateCompleteMsg, `New password must be at least ${minPasswordLength} characters.`, 'error');
                if (activateNewPwd) activateNewPwd.focus();
                return;
            }
            if (newPassword !== confirmPassword) {
                showStatus(activateCompleteMsg, 'Passwords do not match.', 'error');
                if (activateConfirmPwd) activateConfirmPwd.focus();
                return;
            }

            isCompletingActivation = true;
            if (btnCompleteActivation) btnCompleteActivation.disabled = true;
            showStatus(activateCompleteMsg, 'Activating your account...', 'loading');

            try {
                const res = await fetch('/api/auth/complete-activation', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: activeActivationEmail,
                        otp,
                        newPassword,
                        confirmPassword
                    })
                });
                const data = await res.json().catch(() => ({}));

                if (!res.ok) {
                    if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
                        showBanned(data, activeActivationEmail, activateCompleteMsg);
                        return;
                    }
                    showStatus(activateCompleteMsg, data.error || 'Unable to activate account.', 'error');
                    if (activateOtpInput) activateOtpInput.focus();
                    return;
                }

                stopResendTimer();
                showStatus(activateCompleteMsg, data.message || 'Account activated! Redirecting...', 'success');

                if (data.token && data.user) {
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    setTimeout(redirectAfterLogin, 900);
                } else {
                    setTimeout(() => openLoginView(activeActivationEmail), 1200);
                }
            } catch (err) {
                showStatus(activateCompleteMsg, 'Server connection error. Please try again.', 'error');
            } finally {
                isCompletingActivation = false;
                if (btnCompleteActivation) btnCompleteActivation.disabled = false;
            }
        });
    }
});
