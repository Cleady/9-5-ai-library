document.addEventListener('DOMContentLoaded', () => {
    // Chỉ xử lý form Đăng nhập (tránh xung đột với luồng Đăng ký 2 bước ở js/signup.js)
    const form = document.querySelector('.auth-form');
    if (!form || form.id === 'signup-form' || document.getElementById('name') !== null) return;

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const submitBtn = form.querySelector('button[type="submit"]');

    // Tự động điền sẵn email nếu vừa xác minh đăng ký thành công (status === 'active')
    try {
        const prefillEmail = sessionStorage.getItem('lib95:login_prefill_email');
        if (prefillEmail && emailInput) {
            emailInput.value = prefillEmail;
            sessionStorage.removeItem('lib95:login_prefill_email');
            if (passwordInput) passwordInput.focus();
        }
    } catch (e) {}

    // Tạo sẵn một thẻ <p> để hiển thị thông báo
    const msgBox = document.createElement('p');
    msgBox.id = 'auth-message';
    msgBox.style.fontSize = '0.9em';
    msgBox.style.marginTop = '10px';
    msgBox.style.marginBottom = '10px';
    msgBox.style.textAlign = 'center';
    msgBox.style.fontWeight = '500';

    // Chèn nó vào ngay trước nhóm các nút bấm phụ (form-actions)
    const formActions = document.querySelector('.form-actions') || form;
    form.insertBefore(msgBox, formActions);

    let isSubmitting = false;

    // Chặn luồng submit mặc định
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSubmitting) return;

        const email = emailInput ? emailInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value : '';

        if (!email || !password) {
            msgBox.textContent = 'Please enter email and password.';
            msgBox.style.color = '#dc3545';
            return;
        }

        isSubmitting = true;
        if (submitBtn) submitBtn.disabled = true;
        msgBox.textContent = 'Processing...';
        msgBox.style.color = '#0d6efd';

        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: email, password: password })
            });
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                if (res.status === 403 && data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
                    msgBox.textContent = '';
                    const banInfo = {
                        ban_reason: data.ban_reason || null,
                        banned_at: data.banned_at || null,
                        email: data.email || email
                    };
                    if (window.Lib95 && window.Lib95.banModal) {
                        window.Lib95.banModal.show(banInfo, { isLoginPage: true });
                    } else if (typeof window.showLib95BanModal === 'function') {
                        window.showLib95BanModal(banInfo, { isLoginPage: true });
                    } else {
                        msgBox.textContent = data.error || 'Your account has been banned.';
                        msgBox.style.color = '#dc3545';
                    }
                    return;
                }
                msgBox.textContent = data.error || 'Login failed';
                msgBox.style.color = '#dc3545';
            } else {
                msgBox.textContent = 'Login successful! Redirecting...';
                msgBox.style.color = '#198754';

                // Lưu thẻ thông hành vào localStorage
                localStorage.setItem('token', data.token);
                localStorage.setItem('user', JSON.stringify(data.user));

                // Đợi 1 giây rồi chuyển trang
                setTimeout(() => {
                    const redirectUrl = sessionStorage.getItem('redirectUrl');
                    sessionStorage.removeItem('redirectUrl');
                    if (redirectUrl && !redirectUrl.includes('login.html') && !redirectUrl.includes('signup.html')) {
                        if (redirectUrl.startsWith('/') || redirectUrl.startsWith('http')) {
                            window.location.href = redirectUrl;
                        } else if (redirectUrl.startsWith('../')) {
                            window.location.href = redirectUrl;
                        } else {
                            window.location.href = '../../' + redirectUrl;
                        }
                    } else {
                        window.location.href = '../../home_page/home_page.html';
                    }
                }, 1000);
            }
        } catch (err) {
            msgBox.textContent = 'Server connection error.';
            msgBox.style.color = '#dc3545';
        } finally {
            isSubmitting = false;
            if (submitBtn) submitBtn.disabled = false;
        }
    });
});
