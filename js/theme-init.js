/**
 * File: js/theme-init.js
 * Nhiệm vụ: Nạp ngay lập tức toàn bộ cấu hình giao diện (Theme, Color Customization 5 thành phần,
 * Font Size, Background Mode/Blur/Overlay/Custom Image, Sidebar Collapsed) từ localStorage lên <html>
 * TRƯỚC KHI trình duyệt vẽ DOM (chống FOUC 100%) và đồng bộ tức thì giữa các tab qua sự kiện 'storage'.
 */
(function () {
  const STORAGE_KEY = "lib95:settings:data";
  const BASE_PNG_ICON_HUE = 210; // Tông xanh lam gốc của bộ icon PNG trong assets/icon/

  const LEGACY_ACCENT_HUES = {
    blue: 221,
    purple: 263,
    green: 160,
    orange: 21,
    pink: 333
  };

  function clamp(num, min, max) {
    const n = Number(num);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeHue(val) {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return ((Math.round(n) % 360) + 360) % 360;
  }

  function hslToHex(h, s, l) {
    const sNorm = clamp(s, 0, 100) / 100;
    const lNorm = clamp(l, 0, 100) / 100;
    const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
    const hue = ((h % 360) + 360) % 360;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = lNorm - c / 2;
    let r = 0, g = 0, b = 0;

    if (hue < 60) { r = c; g = x; b = 0; }
    else if (hue < 120) { r = x; g = c; b = 0; }
    else if (hue < 180) { r = 0; g = c; b = x; }
    else if (hue < 240) { r = 0; g = x; b = c; }
    else if (hue < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }

    const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
    return "#" + toHex(r) + toHex(g) + toHex(b);
  }

  function getDefaultAppearance() {
    return {
      theme: "light",
      accentColor: "blue",
      fontSize: "medium",
      colors: {
        icons: null,
        sidebar: null,
        topbar: null,
        buttons: null,
        cards: null
      },
      useBackgroundImage: true,
      backgroundStyle: "default", // default | blurred | custom
      backgroundUrl: null,
      backgroundBlur: 0,          // 0..24 px
      backgroundOverlay: 0,       // 0..80 %
      solidBgHue: null,           // null (default) | 0..360
      solidBgIntensity: 35        // 0..100
    };
  }

  function normalizeAppearance(rawObj) {
    const def = getDefaultAppearance();
    const src = rawObj && typeof rawObj === "object" ? rawObj : {};
    const srcColors = src.colors && typeof src.colors === "object" ? src.colors : {};

    // Hỗ trợ tương thích ngược với backgroundStyle: "blurred" cũ chưa có backgroundBlur
    const bgStyle = ["default", "blurred", "custom"].includes(src.backgroundStyle)
      ? src.backgroundStyle
      : def.backgroundStyle;

    let blurVal = src.backgroundBlur;
    if (blurVal === undefined || blurVal === null) {
      blurVal = bgStyle === "blurred" ? 12 : 0;
    }

    const useBgImg = typeof src.useBackgroundImage === "boolean"
      ? src.useBackgroundImage
      : def.useBackgroundImage;

    // Fallback backgroundUrl từ localStorage('user') nếu settings chưa có
    let bgUrl = typeof src.backgroundUrl === "string" && src.backgroundUrl.trim()
      ? src.backgroundUrl.trim()
      : null;
    if (bgUrl === null && !("backgroundUrl" in src)) {
      try {
        const u = JSON.parse(localStorage.getItem("user") || "null");
        if (u && typeof u.background_url === "string" && u.background_url.trim()) {
          bgUrl = u.background_url.trim();
        }
      } catch (e) {}
    }

    return {
      theme: ["light", "dark", "auto"].includes(src.theme) ? src.theme : def.theme,
      accentColor: typeof src.accentColor === "string" ? src.accentColor : def.accentColor,
      fontSize: ["small", "medium", "large"].includes(src.fontSize) ? src.fontSize : def.fontSize,
      colors: {
        icons: normalizeHue(srcColors.icons),
        sidebar: normalizeHue(srcColors.sidebar),
        topbar: normalizeHue(srcColors.topbar),
        buttons: normalizeHue(srcColors.buttons),
        cards: normalizeHue(srcColors.cards)
      },
      useBackgroundImage: useBgImg,
      backgroundStyle: bgStyle,
      backgroundUrl: bgUrl,
      backgroundBlur: Math.round(clamp(blurVal, 0, 24)),
      backgroundOverlay: Math.round(clamp(src.backgroundOverlay !== undefined ? src.backgroundOverlay : 0, 0, 80)),
      solidBgHue: normalizeHue(src.solidBgHue),
      solidBgIntensity: Math.round(clamp(src.solidBgIntensity !== undefined ? src.solidBgIntensity : 35, 0, 100))
    };
  }

  function readAppearanceFromStorage() {
    let rawAppearance = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && parsed.settings.appearance) {
          rawAppearance = parsed.settings.appearance;
        }
      } else {
        // Khách vãng lai hoặc lần đầu truy cập: dùng cài đặt mặc định của hệ thống nếu có
        const siteCache = JSON.parse(localStorage.getItem("site_settings_cache") || "{}");
        rawAppearance = {};
        if (siteCache.default_theme) {
          rawAppearance.theme = siteCache.default_theme === "system" ? "auto" : siteCache.default_theme;
        }
        if (siteCache.default_accent) {
          rawAppearance.accentColor = siteCache.default_accent;
        }
      }
    } catch (e) {
      console.warn("theme-init: parse error", e);
    }
    return normalizeAppearance(rawAppearance);
  }

  function clearVars(node, vars) {
    for (let i = 0; i < vars.length; i++) {
      node.style.removeProperty(vars[i]);
    }
  }

  function computeSolidBgColor(hue, intensity, isDark) {
    if (hue === null) {
      return isDark ? "#030712" : "#f5f8ff";
    }
    const t = clamp(intensity, 0, 100) / 100;
    if (isDark) {
      const s = Math.round(16 + t * 44); // 16% -> 60%
      const l = Math.round(5 + t * 14);  // 5% -> 19% (luôn đủ tối cho chữ sáng)
      return `hsl(${hue}, ${s}%, ${l}%)`;
    }
    const s = Math.round(18 + t * 52);   // 18% -> 70%
    const l = Math.round(98 - t * 14);   // 98% -> 84% (luôn đủ sáng cho chữ đậm)
    return `hsl(${hue}, ${s}%, ${l}%)`;
  }

  function computeIconHueRotate(hue) {
    return ((hue - BASE_PNG_ICON_HUE + 540) % 360) - 180;
  }

  function sanitizeCssUrl(url) {
    if (!url || typeof url !== "string") return null;
    const trimmed = url.trim();
    if (!trimmed.startsWith("/") && !trimmed.startsWith("https://") && !trimmed.startsWith("http://") && !trimmed.startsWith("blob:")) {
      return null;
    }
    return trimmed.replace(/["'()\\\n\r]/g, "");
  }

  function applyAppearance(appearanceInput) {
    const htmlNode = document.documentElement;
    const app = normalizeAppearance(appearanceInput || readAppearanceFromStorage());

    // 1. Theme (light / dark / auto)
    let activeTheme = app.theme;
    if (activeTheme === "auto") {
      activeTheme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    const isDark = activeTheme === "dark";
    if (isDark) {
      htmlNode.setAttribute("data-theme", "dark");
    } else {
      htmlNode.removeAttribute("data-theme");
    }

    // Legacy accent attribute (giữ tương thích nếu chưa tùy biến từng phần)
    htmlNode.setAttribute("data-accent", app.accentColor || "blue");

    // 2. Font Size
    htmlNode.setAttribute("data-fontsize", app.fontSize || "medium");

    // 3. Color Customization — 5 thành phần độc lập
    // 3a. Icons
    const iconVars = ["--color-icon", "--color-icon-soft", "--icon-hue-rotate", "--icon-filter"];
    if (app.colors.icons !== null) {
      const h = app.colors.icons;
      const deg = computeIconHueRotate(h);
      htmlNode.setAttribute("data-custom-icons", "true");
      htmlNode.style.setProperty("--color-icon", isDark ? `hsl(${h}, 86%, 68%)` : `hsl(${h}, 76%, 45%)`);
      htmlNode.style.setProperty("--color-icon-soft", isDark ? `hsla(${h}, 72%, 52%, 0.22)` : `hsla(${h}, 85%, 92%, 0.9)`);
      htmlNode.style.setProperty("--icon-hue-rotate", `${deg}deg`);
      htmlNode.style.setProperty("--icon-filter", `hue-rotate(${deg}deg) saturate(1.15)`);
    } else {
      htmlNode.removeAttribute("data-custom-icons");
      clearVars(htmlNode, iconVars);
    }

    // 3b. Sidebar
    const sidebarVars = [
      "--sidebar-bg",
      "--sidebar-border",
      "--sidebar-active-bg",
      "--sidebar-active-text",
      "--sidebar-hover-bg",
      "--sidebar-glow"
    ];
    if (app.colors.sidebar !== null) {
      const h = app.colors.sidebar;
      htmlNode.setAttribute("data-custom-sidebar", "true");
      if (isDark) {
        htmlNode.style.setProperty("--sidebar-bg", `hsla(${h}, 42%, 11%, 0.78)`);
        htmlNode.style.setProperty("--sidebar-border", `1px solid hsla(${h}, 65%, 58%, 0.24)`);
        htmlNode.style.setProperty("--sidebar-active-bg", `linear-gradient(135deg, hsla(${h}, 68%, 42%, 0.46) 0%, hsla(${h}, 64%, 28%, 0.58) 100%)`);
        htmlNode.style.setProperty("--sidebar-active-text", `hsl(${h}, 90%, 78%)`);
        htmlNode.style.setProperty("--sidebar-hover-bg", `hsla(${h}, 75%, 58%, 0.18)`);
        htmlNode.style.setProperty("--sidebar-glow", `hsla(${h}, 80%, 60%, 0.35)`);
      } else {
        htmlNode.style.setProperty("--sidebar-bg", `hsla(${h}, 68%, 96%, 0.78)`);
        htmlNode.style.setProperty("--sidebar-border", `1px solid hsla(${h}, 55%, 72%, 0.45)`);
        htmlNode.style.setProperty("--sidebar-active-bg", `linear-gradient(135deg, hsla(${h}, 85%, 88%, 0.95) 0%, hsla(${h}, 85%, 95%, 0.95) 100%)`);
        htmlNode.style.setProperty("--sidebar-active-text", `hsl(${h}, 76%, 38%)`);
        htmlNode.style.setProperty("--sidebar-hover-bg", `hsla(${h}, 80%, 55%, 0.12)`);
        htmlNode.style.setProperty("--sidebar-glow", `hsla(${h}, 76%, 46%, 0.22)`);
      }
    } else {
      htmlNode.removeAttribute("data-custom-sidebar");
      clearVars(htmlNode, sidebarVars);
    }

    // 3c. Top Bar & Action Bars
    const topbarVars = [
      "--topbar-surface-bg",
      "--topbar-surface-elevated",
      "--topbar-surface-border",
      "--topbar-accent",
      "--topbar-accent-soft"
    ];
    if (app.colors.topbar !== null) {
      const h = app.colors.topbar;
      htmlNode.setAttribute("data-custom-topbar", "true");
      if (isDark) {
        htmlNode.style.setProperty("--topbar-surface-bg", `hsla(${h}, 40%, 14%, 0.82)`);
        htmlNode.style.setProperty("--topbar-surface-elevated", `hsla(${h}, 42%, 19%, 0.92)`);
        htmlNode.style.setProperty("--topbar-surface-border", `hsla(${h}, 70%, 62%, 0.3)`);
        htmlNode.style.setProperty("--topbar-accent", `hsl(${h}, 86%, 68%)`);
        htmlNode.style.setProperty("--topbar-accent-soft", `hsla(${h}, 68%, 45%, 0.24)`);
      } else {
        htmlNode.style.setProperty("--topbar-surface-bg", `hsla(${h}, 68%, 96%, 0.82)`);
        htmlNode.style.setProperty("--topbar-surface-elevated", `hsla(${h}, 70%, 98%, 0.94)`);
        htmlNode.style.setProperty("--topbar-surface-border", `hsla(${h}, 60%, 62%, 0.42)`);
        htmlNode.style.setProperty("--topbar-accent", `hsl(${h}, 76%, 42%)`);
        htmlNode.style.setProperty("--topbar-accent-soft", `hsla(${h}, 80%, 90%, 0.7)`);
      }
    } else {
      htmlNode.removeAttribute("data-custom-topbar");
      clearVars(htmlNode, topbarVars);
    }

    // 3d. Buttons & Accents
    const buttonVars = [
      "--color-primary",
      "--color-primary-light",
      "--color-primary-soft",
      "--color-primary-glow",
      "--accent-bright",
      "--accent-glow",
      "--border-focus",
      "--input-focus-border",
      "--role-badge-bg",
      "--role-badge-text",
      "--btn-secondary-bg",
      "--btn-secondary-border",
      "--btn-secondary-color",
      "--btn-secondary-hover-bg",
      "--badge-owner-bg",
      "--badge-owner-color",
      "--badge-owner-border"
    ];
    if (app.colors.buttons !== null) {
      const h = app.colors.buttons;
      htmlNode.setAttribute("data-custom-buttons", "true");
      if (isDark) {
        htmlNode.style.setProperty("--color-primary", `hsl(${h}, 78%, 54%)`);
        htmlNode.style.setProperty("--color-primary-light", `hsl(${h}, 84%, 64%)`);
        htmlNode.style.setProperty("--color-primary-soft", `hsla(${h}, 72%, 50%, 0.22)`);
        htmlNode.style.setProperty("--color-primary-glow", `hsla(${h}, 84%, 62%, 0.35)`);
        htmlNode.style.setProperty("--accent-bright", `hsl(${h}, 88%, 68%)`);
        htmlNode.style.setProperty("--accent-glow", `hsla(${h}, 88%, 66%, 0.42)`);
        htmlNode.style.setProperty("--border-focus", `hsl(${h}, 88%, 66%)`);
        htmlNode.style.setProperty("--input-focus-border", `hsl(${h}, 88%, 66%)`);
        htmlNode.style.setProperty("--role-badge-bg", `hsla(${h}, 72%, 50%, 0.25)`);
        htmlNode.style.setProperty("--role-badge-text", `hsl(${h}, 88%, 78%)`);
        htmlNode.style.setProperty("--badge-owner-bg", `hsla(${h}, 80%, 60%, 0.18)`);
        htmlNode.style.setProperty("--badge-owner-color", `hsl(${h}, 88%, 70%)`);
        htmlNode.style.setProperty("--badge-owner-border", `hsla(${h}, 80%, 60%, 0.3)`);
        clearVars(htmlNode, ["--btn-secondary-bg", "--btn-secondary-border", "--btn-secondary-color", "--btn-secondary-hover-bg"]);
      } else {
        htmlNode.style.setProperty("--color-primary", `hsl(${h}, 78%, 46%)`);
        htmlNode.style.setProperty("--color-primary-light", `hsl(${h}, 84%, 58%)`);
        htmlNode.style.setProperty("--color-primary-soft", `hsl(${h}, 88%, 95%)`);
        htmlNode.style.setProperty("--color-primary-glow", `hsla(${h}, 78%, 46%, 0.24)`);
        htmlNode.style.setProperty("--accent-bright", `hsl(${h}, 78%, 46%)`);
        htmlNode.style.setProperty("--accent-glow", `hsla(${h}, 78%, 46%, 0.28)`);
        htmlNode.style.setProperty("--border-focus", `hsl(${h}, 84%, 56%)`);
        htmlNode.style.setProperty("--input-focus-border", `hsl(${h}, 84%, 56%)`);
        htmlNode.style.setProperty("--role-badge-bg", `hsl(${h}, 85%, 92%)`);
        htmlNode.style.setProperty("--role-badge-text", `hsl(${h}, 78%, 40%)`);
        htmlNode.style.setProperty("--btn-secondary-bg", `hsl(${h}, 85%, 94%)`);
        htmlNode.style.setProperty("--btn-secondary-border", `hsla(${h}, 72%, 48%, 0.24)`);
        htmlNode.style.setProperty("--btn-secondary-color", `hsl(${h}, 76%, 40%)`);
        htmlNode.style.setProperty("--btn-secondary-hover-bg", `hsl(${h}, 85%, 88%)`);
        clearVars(htmlNode, ["--badge-owner-bg", "--badge-owner-color", "--badge-owner-border"]);
      }
    } else {
      htmlNode.removeAttribute("data-custom-buttons");
      clearVars(htmlNode, buttonVars);
    }

    // 3e. Cards & Panels
    const cardVars = [
      "--card-bg",
      "--card-bg-elevated",
      "--card-border",
      "--surface-card",
      "--surface-elevated",
      "--surface-panel",
      "--card-shadow",
      "--card-shadow-sm"
    ];
    if (app.colors.cards !== null) {
      const h = app.colors.cards;
      htmlNode.setAttribute("data-custom-cards", "true");
      if (isDark) {
        htmlNode.style.setProperty("--card-bg", `hsla(${h}, 38%, 13%, 0.78)`);
        htmlNode.style.setProperty("--surface-card", `hsla(${h}, 38%, 13%, 0.78)`);
        htmlNode.style.setProperty("--card-bg-elevated", `hsla(${h}, 40%, 18%, 0.88)`);
        htmlNode.style.setProperty("--surface-elevated", `hsla(${h}, 40%, 18%, 0.88)`);
        htmlNode.style.setProperty("--surface-panel", `hsla(${h}, 40%, 11%, 0.82)`);
        htmlNode.style.setProperty("--card-border", `1px solid hsla(${h}, 70%, 62%, 0.24)`);
        htmlNode.style.setProperty("--card-shadow", `0 8px 32px rgba(0, 0, 0, 0.48)`);
        htmlNode.style.setProperty("--card-shadow-sm", `0 4px 16px rgba(0, 0, 0, 0.38)`);
      } else {
        htmlNode.style.setProperty("--card-bg", `hsla(${h}, 60%, 97%, 0.76)`);
        htmlNode.style.setProperty("--surface-card", `hsla(${h}, 60%, 97%, 0.76)`);
        htmlNode.style.setProperty("--card-bg-elevated", `hsla(${h}, 55%, 98%, 0.90)`);
        htmlNode.style.setProperty("--surface-elevated", `hsla(${h}, 55%, 98%, 0.90)`);
        htmlNode.style.setProperty("--surface-panel", `hsla(${h}, 58%, 96%, 0.80)`);
        htmlNode.style.setProperty("--card-border", `1px solid hsla(${h}, 58%, 68%, 0.42)`);
        htmlNode.style.setProperty("--card-shadow", `0 8px 32px hsla(${h}, 68%, 40%, 0.10)`);
        htmlNode.style.setProperty("--card-shadow-sm", `0 4px 16px hsla(${h}, 68%, 40%, 0.08)`);
      }
    } else {
      htmlNode.removeAttribute("data-custom-cards");
      clearVars(htmlNode, cardVars);
    }

    // 4. Background System (Solid Color Mode vs Image Mode + Blur + Overlay)
    htmlNode.setAttribute("data-bgstyle", app.backgroundStyle);

    if (!app.useBackgroundImage) {
      htmlNode.setAttribute("data-bg-mode", "solid");
      const solidColor = computeSolidBgColor(app.solidBgHue, app.solidBgIntensity, isDark);
      htmlNode.style.setProperty("--bg-solid-color", solidColor);
      htmlNode.style.removeProperty("--active-bg-image");
      htmlNode.style.setProperty("--bg-blur", "0px");
      htmlNode.style.setProperty("--bg-overlay-color", "transparent");
    } else {
      htmlNode.setAttribute("data-bg-mode", "image");
      htmlNode.style.removeProperty("--bg-solid-color");

      const safeCustomUrl = app.backgroundStyle === "custom" ? sanitizeCssUrl(app.backgroundUrl) : null;
      if (safeCustomUrl) {
        htmlNode.style.setProperty("--active-bg-image", `url("${safeCustomUrl}")`);
      } else {
        htmlNode.style.removeProperty("--active-bg-image");
      }

      const blurPx = clamp(app.backgroundBlur, 0, 24);
      htmlNode.style.setProperty("--bg-blur", `${blurPx}px`);

      const overlayRatio = clamp(app.backgroundOverlay, 0, 80) / 100;
      if (overlayRatio > 0) {
        htmlNode.style.setProperty(
          "--bg-overlay-color",
          isDark ? `rgba(3, 7, 18, ${overlayRatio.toFixed(2)})` : `rgba(255, 255, 255, ${overlayRatio.toFixed(2)})`
        );
      } else {
        htmlNode.style.setProperty("--bg-overlay-color", "transparent");
      }
    }

    return app;
  }

  try {
    // Áp dụng ngay lập tức trong <head> để chống FOUC
    applyAppearance();

    // Khởi tạo trạng thái thu gọn Sidebar chống chớp giật (FOUC)
    try {
      if (localStorage.getItem("lib95:sidebar_collapsed") === "true") {
        document.documentElement.classList.add("sidebar-collapsed");
      }
    } catch (e) {
      console.warn("theme-init: sidebar state error", e);
    }

    // Lắng nghe thay đổi theme của hệ điều hành nếu user chọn auto
    if (window.matchMedia) {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", function () {
        const current = readAppearanceFromStorage();
        if (current.theme === "auto") {
          applyAppearance(current);
        }
      });
    }

    // Đồng bộ tức thì giữa các tab khi cấu hình Appearance thay đổi
    window.addEventListener("storage", function (e) {
      if (e.key === STORAGE_KEY) {
        applyAppearance();
      }
    });

    // Expose API dùng chung cho settings-appearance.js, theme-toggle.js, syncProfile.js
    window.Lib95 = window.Lib95 || {};
    window.Lib95.appearance = {
      STORAGE_KEY,
      BASE_PNG_ICON_HUE,
      LEGACY_ACCENT_HUES,
      getDefaults: getDefaultAppearance,
      normalize: normalizeAppearance,
      read: readAppearanceFromStorage,
      apply: applyAppearance,
      hslToHex,
      computeSolidBgColor,
      computeIconHueRotate
    };

    // Tự động nạp bộ điều khiển nút chuyển Theme và Đồng bộ thương hiệu toàn trang
    document.addEventListener("DOMContentLoaded", function () {
      if (!window.Lib95?.themeToggle && !document.querySelector('script[src*="theme-toggle.js"]')) {
        const s = document.createElement("script");
        s.src = "/js/theme-toggle.js";
        document.body.appendChild(s);
      }
      if (!window.SiteBranding && !document.querySelector('script[src*="site-branding.js"]')) {
        const sb = document.createElement("script");
        sb.src = "/js/site-branding.js";
        document.body.appendChild(sb);
      }
    });
  } catch (err) {
    console.error("theme-init error:", err);
  }
})();
