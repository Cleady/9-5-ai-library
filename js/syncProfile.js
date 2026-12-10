function renderProfile() {
    const userData = localStorage.getItem('user');
    if (!userData) return;
    
    const user = JSON.parse(userData);
    let displayName = user.full_name;
    if (!displayName) {
        displayName = user.username.split('@')[0];
        displayName = displayName.charAt(0).toUpperCase() + displayName.slice(1);
    }
    const avatarChar = displayName.charAt(0).toUpperCase();
    const displayRole = user.role.charAt(0).toUpperCase() + user.role.slice(1);

    document.querySelectorAll('.user-name').forEach(el => el.textContent = displayName);
    
    document.querySelectorAll('.user-avatar').forEach(el => {
        if (user.avatar_url) {
            el.style.backgroundImage = 'url(' + user.avatar_url + ')';
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
            el.textContent = "";
        } else {
            el.style.backgroundImage = "none";
            el.textContent = avatarChar;
        }
    });

    document.querySelectorAll('.role-badge').forEach(el => {
        el.textContent = displayRole;
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        if (user.role === 'owner' || user.role === 'admin') {
            el.classList.add('badge-owner');
            if (!isDark) {
                el.style.backgroundColor = '#dc3545';
                el.style.color = 'white';
            } else {
                el.style.backgroundColor = '';
                el.style.color = '';
            }
        } else if (user.role === 'staff' || user.role === 'developer') {
            el.classList.add('badge-staff');
            if (!isDark) {
                el.style.backgroundColor = user.role === 'developer' ? '#0d9488' : '#ffc107';
                el.style.color = user.role === 'developer' ? 'white' : 'black';
            } else {
                el.style.backgroundColor = '';
                el.style.color = '';
            }
        }
    });

    
    // Inject Dashboard menu item for Admin/Owner/Staff/Developer
    document.querySelectorAll('.user-menu-list').forEach(menu => {
        let adminItem = menu.querySelector('.menu-admin-item');
        if (['owner', 'admin', 'staff', 'developer'].includes(user.role) && !window.location.pathname.includes('/admin.html')) {
            if (!adminItem) {
                const li = document.createElement('li');
                li.setAttribute('role', 'none');
                li.className = 'menu-admin-item';
                const linkHref = '/pages/admin/admin.html';
                li.innerHTML = '<a href="' + linkHref + '" role="menuitem" class="menu-dashboard-link"><span class="menu-icon dashboard-icon" aria-hidden="true"></span>Dashboard</a>';
                menu.insertBefore(li, menu.firstChild);
            }
        } else if (adminItem) {
            adminItem.remove();
        }
    });

    // Đảm bảo nút đổi mật khẩu trong user menu luôn có icon password-icon
    document.querySelectorAll('.user-menu-list a[href*="#password"]').forEach(link => {
        if (!link.querySelector('.password-icon')) {
            const icon = document.createElement('span');
            icon.className = 'menu-icon password-icon';
            icon.setAttribute('aria-hidden', 'true');
            link.insertBefore(icon, link.firstChild);
        }
    });

    const welcomeHighlight = document.querySelector('.hero-title .highlight');
    if (welcomeHighlight) welcomeHighlight.textContent = displayName;
}

document.addEventListener('DOMContentLoaded', renderProfile);
window.addEventListener('storage', (e) => {
    if (e.key === 'user') renderProfile();
});

// Xử lý dọn token khi nhấn Đăng xuất trên bất kỳ trang nào
document.addEventListener('click', (e) => {
    const logoutLink = e.target.closest('.user-menu-list a[href*="login.html"], .user-menu-list a[href="#signout"], [data-com-logout], #user-logout-link, #logout-button');
    if (logoutLink) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
    }
});



// === GLOBAL HARD-BAN INTERCEPTOR, MPA AUTH GUARD & SHARED BAN MODAL LOADER ===
(function initGlobalBanGuard() {
    if (window.__lib95BanGuardReady) return;
    window.__lib95BanGuardReady = true;

    let banModalLoading = false;
    let pendingBanCall = null;
    let banTriggered = false;

    function getPathnameLower() {
        return (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    }

    function isLoginRoute() {
        const p = getPathnameLower();
        return p.indexOf('/login.html') !== -1 || p.endsWith('login.html');
    }

    function isPublicAuthRoute() {
        const p = getPathnameLower();
        return (
            p === '/' ||
            p === '/index.html' ||
            p.endsWith('/index.html') ||
            p.indexOf('/pages/auth/') !== -1
        );
    }

    // Dừng ngay lập tức video, audio và iframe bài giảng (kể cả khi ban-modal.js chưa kịp tải)
    function stopAllActiveMedia() {
        try {
            document.querySelectorAll('video, audio').forEach((media) => {
                try {
                    media.pause();
                    media.muted = true;
                    media.removeAttribute('src');
                    media.querySelectorAll('source').forEach((s) => s.remove());
                    media.load();
                } catch (e) {}
            });
            document.querySelectorAll('iframe').forEach((frame) => {
                try {
                    frame.setAttribute('src', 'about:blank');
                    frame.style.visibility = 'hidden';
                } catch (e) {}
            });
        } catch (e) {}
    }

    // Khóa truy cập trang nội bộ nếu không có token (VD: user bị ban bị xóa token rồi bấm F5 hoặc tự gõ URL Practice/Lectures)
    if (!isPublicAuthRoute() && !localStorage.getItem('token')) {
        try {
            const target = window.location.pathname + window.location.search + window.location.hash;
            if (target && target.indexOf('/pages/auth/') === -1) {
                sessionStorage.setItem('redirectUrl', target);
            }
        } catch (e) {}
        window.location.replace('/pages/auth/login.html');
        return;
    }

    function ensureBanModalLoaded(callback) {
        if (window.Lib95 && window.Lib95.banModal) {
            if (callback) callback();
            return;
        }
        if (callback) pendingBanCall = callback;
        if (banModalLoading) return;
        banModalLoading = true;

        const existingScript = document.querySelector('script[src*="ban-modal.js"]');
        if (existingScript) {
            existingScript.addEventListener('load', () => {
                banModalLoading = false;
                if (pendingBanCall) {
                    const fn = pendingBanCall;
                    pendingBanCall = null;
                    fn();
                }
            });
            return;
        }

        const script = document.createElement('script');
        script.src = '/js/ban-modal.js';
        script.async = true;
        script.onload = () => {
            banModalLoading = false;
            if (pendingBanCall) {
                const fn = pendingBanCall;
                pendingBanCall = null;
                fn();
            }
        };
        script.onerror = () => {
            banModalLoading = false;
        };
        (document.head || document.documentElement).appendChild(script);
    }

    function triggerBanModal(payload, options) {
        const opts = Object.assign({ isLoginPage: isLoginRoute() }, options || {});
        const info = Object.assign({}, payload || {});

        banTriggered = true;

        // Dừng ngay video/YouTube/audio phía sau nếu là trang nội bộ
        if (!isPublicAuthRoute()) {
            stopAllActiveMedia();
        }

        // Lưu lại email trước khi xóa localStorage nếu payload thiếu
        if (!info.email) {
            try {
                const saved = JSON.parse(localStorage.getItem('user') || 'null');
                if (saved && saved.username) info.email = saved.username;
            } catch (e) {}
        }

        // Xóa ngay token & user khỏi localStorage (giữ nguyên modal; nếu user F5 sẽ bị đá về login.html)
        try {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
        } catch (e) {}

        ensureBanModalLoaded(() => {
            if (window.Lib95 && window.Lib95.banModal) {
                window.Lib95.banModal.show(info, opts);
            }
        });
    }

    window.showLib95BanModal = triggerBanModal;

    // Preload sẵn ban-modal.js khi trang có phiên đăng nhập để bật tức thì nếu bị khóa
    if (localStorage.getItem('token') || isPublicAuthRoute()) {
        ensureBanModalLoaded();
    }

    // Patch nhẹ window.fetch toàn cục:
    // 1. Tự đính kèm Authorization Bearer cho same-origin /api/ nếu nơi gọi chưa truyền (trừ /api/auth/*)
    // 2. Bắt mọi phản hồi HTTP 403 + ACCOUNT_BANNED để lập tức khóa toàn màn hình
    if (typeof window.fetch === 'function' && !window.__lib95FetchBanPatched) {
        window.__lib95FetchBanPatched = true;
        const originalFetch = window.fetch.bind(window);
        window.fetch = function (input, init) {
            const reqUrl = typeof input === 'string'
                ? input
                : (input && typeof input.url === 'string' ? input.url : '');

            let nextInit = init;
            const isSameOriginApi = reqUrl.startsWith('/api/') || reqUrl.indexOf(window.location.origin + '/api/') === 0;
            const isAuthPublicApi = reqUrl.indexOf('/api/auth/') !== -1;

            if (isSameOriginApi && !isAuthPublicApi) {
                const savedToken = localStorage.getItem('token');
                if (savedToken) {
                    const hdrs = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
                    if (!hdrs.has('Authorization')) {
                        hdrs.set('Authorization', 'Bearer ' + savedToken);
                        nextInit = Object.assign({}, init || {}, { headers: hdrs });
                    }
                }
            }

            return originalFetch(input, nextInit).then((response) => {
                if (response && response.status === 403) {
                    const isLoginApi = reqUrl.indexOf('/api/auth/login') !== -1;
                    // Ở login.html, js/auth.js sẽ trực tiếp bật modal với chế độ isLoginPage: true
                    if (!(isLoginApi && isLoginRoute())) {
                        const ct = (response.headers && response.headers.get('content-type')) || '';
                        if (ct.indexOf('application/json') !== -1) {
                            response.clone().json().then((data) => {
                                if (data && (data.code === 'ACCOUNT_BANNED' || data.banned === true)) {
                                    triggerBanModal(data, { isLoginPage: isLoginRoute() });
                                }
                            }).catch(() => {});
                        }
                    }
                }
                return response;
            });
        };
    }

    // Nếu tab khác bị đá đăng xuất / xóa token khi đang ở trang nội bộ -> đồng bộ ngay
    window.addEventListener('storage', (e) => {
        if (e.key === 'token' && !e.newValue && !isPublicAuthRoute() && !banTriggered) {
            const modalOpen = window.Lib95 && window.Lib95.banModal && window.Lib95.banModal.isOpen();
            if (!modalOpen) {
                window.location.replace('/pages/auth/login.html');
            }
        }
    });
})();

// Auto-sync với server để cập nhật Role mới nhất & phát hiện tài khoản bị Ban (chạy ngầm)
let lastAutoSyncAt = 0;
let autoSyncInFlight = false;
async function autoSyncUser(force) {
    const token = localStorage.getItem('token');
    if (!token || autoSyncInFlight) return;
    if (!force && Date.now() - lastAutoSyncAt < 15000) return;

    autoSyncInFlight = true;
    lastAutoSyncAt = Date.now();
    try {
        const res = await fetch('/api/users/me', {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        if (res.ok) {
            const data = await res.json();
            if (data.user) {
                const oldUserStr = localStorage.getItem('user');
                let oldBgUrl = null;
                try { oldBgUrl = JSON.parse(oldUserStr || '{}').background_url || null; } catch (e) {}
                const newUserStr = JSON.stringify(data.user);
                if (oldUserStr !== newUserStr) {
                    localStorage.setItem('user', newUserStr);
                    renderProfile(); // Cập nhật lại UI ngay lập tức
                }

                // Đồng bộ background_url từ server vào cài đặt Appearance nếu có thay đổi
                const serverBgUrl = data.user.background_url || null;
                if (serverBgUrl !== oldBgUrl) {
                    try {
                        const settingsKey = 'lib95:settings:data';
                        const rawSettings = localStorage.getItem(settingsKey);
                        const parsed = rawSettings ? JSON.parse(rawSettings) : { settings: { appearance: {} } };
                        if (!parsed.settings) parsed.settings = {};
                        if (!parsed.settings.appearance) parsed.settings.appearance = {};
                        parsed.settings.appearance.backgroundUrl = serverBgUrl;
                        if (!serverBgUrl && parsed.settings.appearance.backgroundStyle === 'custom') {
                            parsed.settings.appearance.backgroundStyle = 'default';
                        }
                        localStorage.setItem(settingsKey, JSON.stringify(parsed));
                        if (window.Lib95 && window.Lib95.appearance) {
                            window.Lib95.appearance.apply(parsed.settings.appearance);
                        }
                    } catch (e) {}
                }
                
                // --- Kiểm tra dự phòng nếu status === 'banned' ---
                if (data.user.status === 'banned' && typeof window.showLib95BanModal === 'function') {
                    window.showLib95BanModal({
                        ban_reason: data.user.ban_reason || null,
                        banned_at: data.user.banned_at || null,
                        email: data.user.username || null
                    });
                }
            }
        } else if (res.status === 403) {
            try {
                const errData = await res.json();
                if (errData && (errData.code === 'ACCOUNT_BANNED' || errData.banned === true)) {
                    if (typeof window.showLib95BanModal === 'function') {
                        window.showLib95BanModal(errData);
                    }
                }
            } catch (e) {}
        } else if (res.status === 401) {
            // Token hết hạn / user đã bị xóa -> dọn phiên và đá về login nếu đang ở trang nội bộ
            const p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
            if (p.indexOf('/pages/auth/') === -1 && p !== '/' && !p.endsWith('/index.html')) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.replace('/pages/auth/login.html');
            }
        }
    } catch (error) {
        console.error("Auto sync failed", error);
    } finally {
        autoSyncInFlight = false;
    }
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => autoSyncUser(true));
} else {
    autoSyncUser(true);
}

// Kiểm tra lại trạng thái tài khoản khi người dùng quay lại tab hoặc focus cửa sổ (debounce 15s)
// Đặc biệt hữu ích cho các trang Practice dữ liệu tĩnh vốn không gọi API liên tục.
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && localStorage.getItem('token')) {
        autoSyncUser(false);
    }
});
window.addEventListener('focus', () => {
    if (localStorage.getItem('token')) {
        autoSyncUser(false);
    }
});

document.addEventListener('DOMContentLoaded', () => {
    try {
        const u = JSON.parse(localStorage.getItem('user'));
        if (u && u.status === 'banned' && typeof window.showLib95BanModal === 'function') {
            window.showLib95BanModal({
                ban_reason: u.ban_reason || null,
                banned_at: u.banned_at || null,
                email: u.username || null
            });
        }
    } catch(e) {}
});
