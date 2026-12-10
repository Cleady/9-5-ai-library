/**
 * 9.5 AI CLUB — Shared Account Banned Modal (js/ban-modal.js)
 * Hiển thị bảng thông báo khóa tài khoản dùng chung cho cả Login & các trang nội bộ (Light & Dark mode).
 */
(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};

  var STYLE_ID = 'lib95-ban-modal-styles';
  var OVERLAY_ID = 'lib95-ban-overlay';
  var DEFAULT_REASON = 'Violation of community guidelines or terms of service.';
  var LOGIN_URL = '/pages/auth/login.html';
  var SUPPORT_EMAIL = 'support@95ai.io.vn';

  var activeState = {
    open: false,
    isLoginPage: false,
    prevHtmlOverflow: '',
    prevBodyOverflow: '',
    keydownHandler: null
  };

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '@keyframes lib95BanFadeIn {',
      '  from { opacity: 0; }',
      '  to { opacity: 1; }',
      '}',
      '@keyframes lib95BanPopIn {',
      '  from { opacity: 0; transform: translateY(14px) scale(0.96); }',
      '  to { opacity: 1; transform: translateY(0) scale(1); }',
      '}',
      '@keyframes lib95BanShake {',
      '  0%, 100% { transform: translateX(0); }',
      '  20% { transform: translateX(-6px); }',
      '  40% { transform: translateX(6px); }',
      '  60% { transform: translateX(-4px); }',
      '  80% { transform: translateX(4px); }',
      '}',
      '.lib95-ban-overlay {',
      '  position: fixed;',
      '  inset: 0;',
      '  z-index: 2147483000;',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  padding: 20px;',
      '  background: rgba(15, 23, 42, 0.48);',
      '  backdrop-filter: blur(12px);',
      '  -webkit-backdrop-filter: blur(12px);',
      '  animation: lib95BanFadeIn 0.2s ease both;',
      '  box-sizing: border-box;',
      '}',
      'html[data-theme="dark"] .lib95-ban-overlay {',
      '  background: rgba(2, 6, 23, 0.74);',
      '}',
      '.lib95-ban-modal {',
      '  position: relative;',
      '  width: 100%;',
      '  max-width: 460px;',
      '  padding: 32px 28px 24px;',
      '  border-radius: 22px;',
      '  background: rgba(255, 255, 255, 0.90);',
      '  backdrop-filter: blur(22px);',
      '  -webkit-backdrop-filter: blur(22px);',
      '  border: 1.5px solid rgba(239, 68, 68, 0.28);',
      '  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.22), 0 0 36px rgba(239, 68, 68, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85);',
      '  color: #0f172a;',
      '  font-family: "Inter", system-ui, -apple-system, "Segoe UI", Arial, sans-serif;',
      '  text-align: center;',
      '  animation: lib95BanPopIn 0.26s cubic-bezier(0.16, 1, 0.3, 1) both;',
      '  box-sizing: border-box;',
      '}',
      'html[data-theme="dark"] .lib95-ban-modal {',
      '  background: rgba(15, 23, 42, 0.90);',
      '  border-color: rgba(248, 113, 113, 0.36);',
      '  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.62), 0 0 42px rgba(239, 68, 68, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.08);',
      '  color: #f1f5f9;',
      '}',
      '.lib95-ban-modal.is-shaking {',
      '  animation: lib95BanShake 0.32s ease;',
      '}',
      '.lib95-ban-icon-wrap {',
      '  width: 82px;',
      '  height: 82px;',
      '  margin: 0 auto 16px;',
      '  border-radius: 22px;',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  background: radial-gradient(circle at 50% 45%, rgba(239, 68, 68, 0.18) 0%, rgba(249, 115, 22, 0.08) 72%, transparent 100%);',
      '  border: 1.5px solid rgba(239, 68, 68, 0.30);',
      '  box-shadow: 0 0 28px rgba(239, 68, 68, 0.24), 0 8px 20px rgba(239, 68, 68, 0.12);',
      '}',
      'html[data-theme="dark"] .lib95-ban-icon-wrap {',
      '  background: radial-gradient(circle at 50% 45%, rgba(239, 68, 68, 0.26) 0%, rgba(249, 115, 22, 0.12) 72%, transparent 100%);',
      '  border-color: rgba(248, 113, 113, 0.42);',
      '  box-shadow: 0 0 34px rgba(239, 68, 68, 0.32);',
      '}',
      '.lib95-ban-badge {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 4px 12px;',
      '  border-radius: 999px;',
      '  font-size: 11px;',
      '  font-weight: 700;',
      '  letter-spacing: 0.08em;',
      '  text-transform: uppercase;',
      '  color: #dc2626;',
      '  background: rgba(239, 68, 68, 0.11);',
      '  border: 1px solid rgba(239, 68, 68, 0.24);',
      '  margin-bottom: 10px;',
      '}',
      'html[data-theme="dark"] .lib95-ban-badge {',
      '  color: #fca5a5;',
      '  background: rgba(239, 68, 68, 0.2);',
      '  border-color: rgba(248, 113, 113, 0.35);',
      '}',
      '.lib95-ban-title {',
      '  margin: 0 0 6px;',
      '  font-size: 21px;',
      '  font-weight: 800;',
      '  line-height: 1.25;',
      '  letter-spacing: -0.02em;',
      '  color: #0f172a;',
      '}',
      'html[data-theme="dark"] .lib95-ban-title {',
      '  color: #f8fafc;',
      '}',
      '.lib95-ban-subtitle {',
      '  margin: 0 0 18px;',
      '  font-size: 13.5px;',
      '  line-height: 1.5;',
      '  color: #475569;',
      '}',
      'html[data-theme="dark"] .lib95-ban-subtitle {',
      '  color: #94a3b8;',
      '}',
      '.lib95-ban-details {',
      '  text-align: left;',
      '  border-radius: 14px;',
      '  padding: 14px 16px;',
      '  margin-bottom: 22px;',
      '  background: rgba(248, 250, 252, 0.88);',
      '  border: 1px solid rgba(239, 68, 68, 0.18);',
      '  display: grid;',
      '  gap: 10px;',
      '}',
      'html[data-theme="dark"] .lib95-ban-details {',
      '  background: rgba(30, 41, 59, 0.68);',
      '  border-color: rgba(248, 113, 113, 0.24);',
      '}',
      '.lib95-ban-row {',
      '  display: grid;',
      '  grid-template-columns: 78px 1fr;',
      '  gap: 10px;',
      '  align-items: start;',
      '  font-size: 13px;',
      '  line-height: 1.45;',
      '}',
      '.lib95-ban-label {',
      '  font-weight: 700;',
      '  color: #64748b;',
      '  font-size: 12px;',
      '  text-transform: uppercase;',
      '  letter-spacing: 0.04em;',
      '  padding-top: 1px;',
      '}',
      'html[data-theme="dark"] .lib95-ban-label {',
      '  color: #94a3b8;',
      '}',
      '.lib95-ban-value {',
      '  color: #0f172a;',
      '  font-weight: 500;',
      '  word-break: break-word;',
      '}',
      'html[data-theme="dark"] .lib95-ban-value {',
      '  color: #e2e8f0;',
      '}',
      '.lib95-ban-value--reason {',
      '  color: #b91c1c;',
      '  font-weight: 600;',
      '}',
      'html[data-theme="dark"] .lib95-ban-value--reason {',
      '  color: #fca5a5;',
      '}',
      '.lib95-ban-btn-primary {',
      '  width: 100%;',
      '  height: 44px;',
      '  border: none;',
      '  border-radius: 12px;',
      '  background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%);',
      '  color: #ffffff;',
      '  font-family: inherit;',
      '  font-size: 14px;',
      '  font-weight: 700;',
      '  cursor: pointer;',
      '  box-shadow: 0 8px 20px rgba(220, 38, 38, 0.28);',
      '  transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;',
      '}',
      '.lib95-ban-btn-primary:hover {',
      '  transform: translateY(-1px);',
      '  box-shadow: 0 12px 26px rgba(220, 38, 38, 0.36);',
      '  filter: brightness(1.04);',
      '}',
      '.lib95-ban-btn-primary:active {',
      '  transform: translateY(0);',
      '}',
      '.lib95-ban-btn-primary:focus-visible {',
      '  outline: 3px solid rgba(239, 68, 68, 0.45);',
      '  outline-offset: 2px;',
      '}',
      '.lib95-ban-support {',
      '  margin: 14px 0 0;',
      '  font-size: 12.5px;',
      '  line-height: 1.5;',
      '  color: #64748b;',
      '}',
      'html[data-theme="dark"] .lib95-ban-support {',
      '  color: #94a3b8;',
      '}',
      '.lib95-ban-support a {',
      '  color: #2563eb;',
      '  font-weight: 600;',
      '  text-decoration: none;',
      '}',
      '.lib95-ban-support a:hover {',
      '  text-decoration: underline;',
      '}',
      'html[data-theme="dark"] .lib95-ban-support a {',
      '  color: #60a5fa;',
      '}',
      '@media (max-width: 480px) {',
      '  .lib95-ban-modal { padding: 26px 20px 20px; border-radius: 18px; }',
      '  .lib95-ban-title { font-size: 18.5px; }',
      '  .lib95-ban-row { grid-template-columns: 1fr; gap: 2px; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .lib95-ban-overlay, .lib95-ban-modal { animation: none !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function formatBanTime(raw) {
    if (!raw) return 'Not recorded';
    var d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw);
    try {
      return d.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return d.toISOString().replace('T', ' ').slice(0, 16);
    }
  }

  function detectIsLoginPage(options) {
    if (options && typeof options.isLoginPage === 'boolean') return options.isLoginPage;
    var p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    return p.indexOf('/login.html') !== -1 || p.endsWith('login.html');
  }

  function detectIsAuthPage() {
    var p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    return p.indexOf('/pages/auth/') !== -1;
  }

  /**
   * Dừng ngay mọi video/audio đang phát và gỡ src các iframe (YouTube, PDF preview...)
   * để người dùng bị ban không thể tiếp tục xem bài giảng phía sau overlay.
   */
  function stopActiveMedia() {
    try {
      document.querySelectorAll('video, audio').forEach(function (media) {
        try {
          media.pause();
          media.muted = true;
          media.removeAttribute('src');
          media.querySelectorAll('source').forEach(function (s) { s.remove(); });
          media.load();
        } catch (e) {}
      });
      document.querySelectorAll('iframe').forEach(function (frame) {
        try {
          frame.setAttribute('src', 'about:blank');
          frame.style.visibility = 'hidden';
        } catch (e) {}
      });
    } catch (e) {}
  }

  function buildWarningTriangleSvg() {
    return (
      '<svg width="48" height="48" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<defs>' +
          '<linearGradient id="lib95BanTriGrad" x1="32" y1="8" x2="32" y2="54" gradientUnits="userSpaceOnUse">' +
            '<stop offset="0%" stop-color="#ef4444" stop-opacity="0.22"/>' +
            '<stop offset="100%" stop-color="#f97316" stop-opacity="0.10"/>' +
          '</linearGradient>' +
          '<linearGradient id="lib95BanStrokeGrad" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">' +
            '<stop offset="0%" stop-color="#ef4444"/>' +
            '<stop offset="100%" stop-color="#ea580c"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<!-- Tam giác đều góc bo tròn sắc nét -->' +
        '<path d="M29.4 10.5L7.6 48.2C6.4 50.2 7.9 52.8 10.2 52.8H53.8C56.1 52.8 57.6 50.2 56.4 48.2L34.6 10.5C33.4 8.5 30.6 8.5 29.4 10.5Z" ' +
          'fill="url(#lib95BanTriGrad)" stroke="url(#lib95BanStrokeGrad)" stroke-width="3.6" stroke-linejoin="round"/>' +
        '<!-- Dấu chấm than cảnh báo ở chính giữa -->' +
        '<line x1="32" y1="23" x2="32" y2="38" stroke="url(#lib95BanStrokeGrad)" stroke-width="4.2" stroke-linecap="round"/>' +
        '<circle cx="32" cy="45.2" r="2.6" fill="#dc2626"/>' +
      '</svg>'
    );
  }

  function lockScroll() {
    activeState.prevHtmlOverflow = document.documentElement.style.overflow;
    activeState.prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }

  function unlockScroll() {
    document.documentElement.style.overflow = activeState.prevHtmlOverflow || '';
    document.body.style.overflow = activeState.prevBodyOverflow || '';
  }

  function hide() {
    var existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
    if (activeState.keydownHandler) {
      document.removeEventListener('keydown', activeState.keydownHandler, true);
      activeState.keydownHandler = null;
    }
    unlockScroll();
    activeState.open = false;
  }

  function show(payload, options) {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () {
        show(payload, options);
      });
      return;
    }

    injectStyles();

    var info = payload || {};
    var isLoginPage = detectIsLoginPage(options);
    var isAuthPage = detectIsAuthPage();

    // Trên mọi trang nội bộ (Lectures, Practice, Resources...): dừng ngay video/audio/YouTube iframe
    if (!isAuthPage) {
      stopActiveMedia();
    }

    // Luôn dọn sạch phiên đăng nhập khỏi localStorage
    var fallbackEmail = null;
    try {
      var savedUser = JSON.parse(localStorage.getItem('user') || 'null');
      if (savedUser && savedUser.username) fallbackEmail = savedUser.username;
    } catch (e) {}

    try {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } catch (e) {}

    var reasonText = (typeof info.ban_reason === 'string' && info.ban_reason.trim())
      ? info.ban_reason.trim()
      : DEFAULT_REASON;
    var timeText = formatBanTime(info.banned_at);
    var accountText = info.email || info.username || fallbackEmail || 'Unknown account';

    // Nếu modal đã mở, cập nhật nội dung thay vì tạo trùng
    var existing = document.getElementById(OVERLAY_ID);
    if (existing) {
      var rEl = existing.querySelector('[data-ban-reason]');
      var tEl = existing.querySelector('[data-ban-time]');
      var aEl = existing.querySelector('[data-ban-account]');
      if (rEl) rEl.textContent = reasonText;
      if (tEl) tEl.textContent = timeText;
      if (aEl) aEl.textContent = accountText;
      return;
    }

    var overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'lib95-ban-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'lib95-ban-title');
    overlay.setAttribute('aria-describedby', 'lib95-ban-desc');

    var modal = document.createElement('div');
    modal.className = 'lib95-ban-modal';

    var iconWrap = document.createElement('div');
    iconWrap.className = 'lib95-ban-icon-wrap';
    iconWrap.innerHTML = buildWarningTriangleSvg();

    var badge = document.createElement('div');
    badge.className = 'lib95-ban-badge';
    badge.textContent = 'Account Banned';

    var title = document.createElement('h2');
    title.id = 'lib95-ban-title';
    title.className = 'lib95-ban-title';
    title.textContent = 'You have been banned from 9.5 AI Club';

    var subtitle = document.createElement('p');
    subtitle.id = 'lib95-ban-desc';
    subtitle.className = 'lib95-ban-subtitle';
    subtitle.textContent = 'Your access has been suspended by an administrator and this session cannot continue.';

    var details = document.createElement('div');
    details.className = 'lib95-ban-details';

    function createRow(labelText, valueText, dataAttr, extraClass) {
      var row = document.createElement('div');
      row.className = 'lib95-ban-row';
      var lbl = document.createElement('span');
      lbl.className = 'lib95-ban-label';
      lbl.textContent = labelText;
      var val = document.createElement('span');
      val.className = 'lib95-ban-value' + (extraClass ? ' ' + extraClass : '');
      val.setAttribute(dataAttr, '');
      val.textContent = valueText;
      row.appendChild(lbl);
      row.appendChild(val);
      return row;
    }

    details.appendChild(createRow('Reason', reasonText, 'data-ban-reason', 'lib95-ban-value--reason'));
    details.appendChild(createRow('Time', timeText, 'data-ban-time', ''));
    details.appendChild(createRow('Account', accountText, 'data-ban-account', ''));

    var actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'lib95-ban-btn-primary';
    actionBtn.textContent = 'Back to Login';
    actionBtn.addEventListener('click', function () {
      try {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      } catch (e) {}

      if (isLoginPage) {
        hide();
        var pwdInput = document.getElementById('password');
        if (pwdInput) pwdInput.value = '';
        var emailInput = document.getElementById('email');
        if (emailInput) {
          emailInput.focus();
          emailInput.select();
        }
      } else {
        window.location.href = LOGIN_URL;
      }
    });

    var support = document.createElement('p');
    support.className = 'lib95-ban-support';
    support.innerHTML =
      'Believe this is a mistake? Contact Administrator or Support at ' +
      '<a href="mailto:' + SUPPORT_EMAIL + '?subject=Account%20Ban%20Appeal">' + SUPPORT_EMAIL + '</a> to submit an appeal.';

    modal.appendChild(iconWrap);
    modal.appendChild(badge);
    modal.appendChild(title);
    modal.appendChild(subtitle);
    modal.appendChild(details);
    modal.appendChild(actionBtn);
    modal.appendChild(support);
    overlay.appendChild(modal);

    // Chặn đóng modal khi click ra nền ngoài (nhắc nhẹ bằng hiệu ứng rung ở trang nội bộ)
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) {
        e.preventDefault();
        e.stopPropagation();
        modal.classList.remove('is-shaking');
        void modal.offsetWidth;
        modal.classList.add('is-shaking');
      }
    });

    // Chặn phím ESC (bắt buộc ở trang nội bộ; giữ focus trap bên trong modal)
    activeState.keydownHandler = function (e) {
      if (!activeState.open) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (isLoginPage) {
          hide();
        } else {
          modal.classList.remove('is-shaking');
          void modal.offsetWidth;
          modal.classList.add('is-shaking');
        }
        return;
      }
      if (e.key === 'Tab') {
        var focusables = modal.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])');
        if (focusables.length === 0) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', activeState.keydownHandler, true);

    lockScroll();
    document.body.appendChild(overlay);
    activeState.open = true;
    activeState.isLoginPage = isLoginPage;

    setTimeout(function () {
      actionBtn.focus();
    }, 30);
  }

  window.Lib95.banModal = {
    show: show,
    hide: hide,
    stopActiveMedia: stopActiveMedia,
    isOpen: function () { return activeState.open; },
    formatDate: formatBanTime
  };
})();
