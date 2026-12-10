/**
 * File: js/settings-appearance.js
 * Manages live preview, persistence (localStorage + server custom background upload),
 * and cross-tab synchronization for the Appearance settings panel.
 */

(function () {
  "use strict";

  const S = window.Lib95 && window.Lib95.settings;
  if (!S) return;

  const Engine = window.Lib95.appearance;
  const PARTS = ["icons", "sidebar", "topbar", "buttons", "cards"];
  const DEFAULT_PART_HUES = {
    icons: 210,
    sidebar: 215,
    topbar: 215,
    buttons: 221,
    cards: 215
  };

  // DOM References
  const themeRadios = document.querySelectorAll('input[name="app-theme"]');
  const sizeRadios = document.querySelectorAll('input[name="app-fontsize"]');
  const bgStyleRadios = document.querySelectorAll('input[name="app-bgstyle"]');

  const btnResetAllColors = document.getElementById("btn-reset-all-colors");
  const colorSliders = document.querySelectorAll(".set-hue-slider[data-part]");
  const resetPartBtns = document.querySelectorAll(".set-btn-icon-reset[data-reset-part]");

  const toggleBgImage = document.getElementById("toggle-bg-image");
  const bgSolidPanel = document.getElementById("bg-solid-panel");
  const bgImagePanel = document.getElementById("bg-image-panel");

  const sliderSolidHue = document.getElementById("slider-solid-hue");
  const sliderSolidIntensity = document.getElementById("slider-solid-intensity");
  const dotSolidBg = document.getElementById("dot-solid-bg");
  const valSolidBg = document.getElementById("val-solid-bg");
  const valSolidHue = document.getElementById("val-solid-hue");
  const valSolidIntensity = document.getElementById("val-solid-intensity");
  const btnResetSolidBg = document.getElementById("btn-reset-solid-bg");

  const previewBgCustom = document.getElementById("preview-bg-custom");
  const bgCustomUploadBox = document.getElementById("bg-custom-upload-box");
  const bgFileInput = document.getElementById("bg-file-input");
  const bgDropzone = document.getElementById("bg-dropzone");
  const bgCustomThumb = document.getElementById("bg-custom-thumb");
  const bgDropTitle = document.getElementById("bg-drop-title");
  const bgDropSub = document.getElementById("bg-drop-sub");
  const btnBgChange = document.getElementById("btn-bg-change");
  const btnBgRemove = document.getElementById("btn-bg-remove");

  const sliderBgBlur = document.getElementById("slider-bg-blur");
  const sliderBgOverlay = document.getElementById("slider-bg-overlay");
  const valBgBlur = document.getElementById("val-bg-blur");
  const valBgOverlay = document.getElementById("val-bg-overlay");

  const sysThemeMatcher = window.matchMedia("(prefers-color-scheme: dark)");
  let isUploadingBg = false;

  function showSingleToast(message, duration) {
    const container = document.getElementById("set-toast-container");
    if (container) {
      container.querySelectorAll(".set-toast").forEach((el) => el.remove());
    }
    S.core.showToast(message, duration || 1500);
  }

  function isDarkActive(app) {
    if (app.theme === "dark") return true;
    if (app.theme === "auto") return sysThemeMatcher.matches;
    return false;
  }

  function getNormalizedAppearance() {
    const data = S.core.getData();
    const rawApp = data && data.settings ? data.settings.appearance : {};
    return Engine ? Engine.normalize(rawApp) : rawApp;
  }

  function persistAppearance(mutator, options) {
    const opts = options || {};
    const data = S.core.getData();
    const current = Engine ? Engine.normalize(data.settings.appearance) : data.settings.appearance;
    const next = mutator(current) || current;
    data.settings.appearance = Engine ? Engine.normalize(next) : next;
    S.core.saveData(data);

    const applied = S.applyAppearance(data.settings.appearance);
    renderUI(applied);

    if (opts.syncThemeToggle && window.Lib95?.themeToggle) {
      window.Lib95.themeToggle.applyTheme(applied.theme, false);
    }
    if (opts.toast) {
      showSingleToast(opts.toast, 1600);
    }
    return applied;
  }

  // Expose unified apply hook
  S.applyAppearance = function (appearanceObj) {
    if (Engine && typeof Engine.apply === "function") {
      return Engine.apply(appearanceObj);
    }
    return appearanceObj;
  };

  function updateColorRowUI(part, hue, isDark) {
    const slider = document.getElementById("slider-color-" + part);
    const dot = document.getElementById("dot-color-" + part);
    const code = document.getElementById("val-color-" + part);
    const resetBtn = document.querySelector('.set-btn-icon-reset[data-reset-part="' + part + '"]');

    const isDefault = hue === null || hue === undefined;
    const displayHue = isDefault ? DEFAULT_PART_HUES[part] : hue;

    if (slider) slider.value = String(displayHue);
    if (resetBtn) resetBtn.disabled = isDefault;

    if (isDefault) {
      if (dot) dot.style.backgroundColor = isDark ? "#38bdf8" : "#1d4ed8";
      if (code) code.textContent = "Default";
    } else {
      const hex = Engine
        ? Engine.hslToHex(displayHue, isDark ? 82 : 76, isDark ? 64 : 48).toUpperCase()
        : "hsl(" + displayHue + ", 76%, 48%)";
      if (dot) dot.style.backgroundColor = hex;
      if (code) code.textContent = hex + " · " + displayHue + "°";
    }
  }

  function updateCustomBgPreviews(bgUrl) {
    const hasImg = Boolean(bgUrl);
    if (previewBgCustom) {
      previewBgCustom.classList.toggle("has-image", hasImg);
      previewBgCustom.style.backgroundImage = hasImg ? 'url("' + bgUrl + '")' : "";
    }
    if (bgCustomThumb) {
      bgCustomThumb.classList.toggle("has-image", hasImg);
      bgCustomThumb.style.backgroundImage = hasImg ? 'url("' + bgUrl + '")' : "";
    }
    if (btnBgRemove) {
      btnBgRemove.disabled = !hasImg || isUploadingBg;
    }
    if (bgDropTitle && !isUploadingBg) {
      bgDropTitle.textContent = hasImg
        ? "Custom background active — click or drop to replace"
        : "Drop an image here or click to upload";
    }
    if (bgDropSub && !isUploadingBg) {
      bgDropSub.textContent = "Supports JPG, PNG, or WebP · Up to 5 MB";
    }
  }

  function renderUI(app) {
    if (!app) return;
    const dark = isDarkActive(app);

    // 1. Theme & Font size
    themeRadios.forEach((r) => { r.checked = (r.value === app.theme); });
    sizeRadios.forEach((r) => { r.checked = (r.value === app.fontSize); });

    // 2. Color Customization rows
    let hasAnyCustomColor = false;
    PARTS.forEach((part) => {
      const val = app.colors ? app.colors[part] : null;
      if (val !== null && val !== undefined) hasAnyCustomColor = true;
      updateColorRowUI(part, val, dark);
    });
    if (btnResetAllColors) {
      btnResetAllColors.disabled = !hasAnyCustomColor;
      btnResetAllColors.style.opacity = hasAnyCustomColor ? "1" : "0.55";
    }

    // 3. Background Toggle & Mode Panels
    if (toggleBgImage) toggleBgImage.checked = Boolean(app.useBackgroundImage);
    if (bgSolidPanel) bgSolidPanel.hidden = Boolean(app.useBackgroundImage);
    if (bgImagePanel) bgImagePanel.hidden = !app.useBackgroundImage;

    // 4. Solid Color Mode UI
    const isSolidDefault = app.solidBgHue === null;
    const solidHueDisplay = isSolidDefault ? 220 : app.solidBgHue;
    if (sliderSolidHue) sliderSolidHue.value = String(solidHueDisplay);
    if (sliderSolidIntensity) sliderSolidIntensity.value = String(app.solidBgIntensity);
    if (valSolidIntensity) valSolidIntensity.textContent = app.solidBgIntensity + "%";
    if (valSolidHue) valSolidHue.textContent = isSolidDefault ? "Default" : solidHueDisplay + "°";

    const solidPreviewColor = Engine
      ? Engine.computeSolidBgColor(app.solidBgHue, app.solidBgIntensity, dark)
      : (dark ? "#030712" : "#f5f8ff");
    if (dotSolidBg) dotSolidBg.style.backgroundColor = solidPreviewColor;
    if (valSolidBg) {
      if (isSolidDefault) {
        valSolidBg.textContent = "Default";
      } else if (Engine) {
        const t = app.solidBgIntensity / 100;
        const hex = dark
          ? Engine.hslToHex(solidHueDisplay, 16 + t * 44, 5 + t * 14).toUpperCase()
          : Engine.hslToHex(solidHueDisplay, 18 + t * 52, 98 - t * 14).toUpperCase();
        valSolidBg.textContent = hex;
      }
    }

    // 5. Image Mode UI
    bgStyleRadios.forEach((r) => { r.checked = (r.value === app.backgroundStyle); });
    if (bgCustomUploadBox) {
      bgCustomUploadBox.hidden = app.backgroundStyle !== "custom";
    }
    updateCustomBgPreviews(app.backgroundUrl);

    if (sliderBgBlur) sliderBgBlur.value = String(app.backgroundBlur);
    if (valBgBlur) valBgBlur.textContent = app.backgroundBlur + "px";

    if (sliderBgOverlay) sliderBgOverlay.value = String(app.backgroundOverlay);
    if (valBgOverlay) valBgOverlay.textContent = app.backgroundOverlay + "%";
  }

  function updateCachedUserBackground(url) {
    try {
      const raw = localStorage.getItem("user");
      if (!raw) return;
      const u = JSON.parse(raw);
      u.background_url = url || null;
      localStorage.setItem("user", JSON.stringify(u));
    } catch (e) {}
  }

  async function uploadCustomBackground(file) {
    if (!file) return;
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      showSingleToast("Please choose a JPG, PNG, or WebP image.", 2600);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showSingleToast("Image must be 5 MB or smaller.", 2600);
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
      showSingleToast("Please sign in to upload a custom background.", 2600);
      return;
    }

    isUploadingBg = true;
    if (btnBgChange) btnBgChange.disabled = true;
    if (btnBgRemove) btnBgRemove.disabled = true;
    if (bgDropTitle) bgDropTitle.textContent = "Uploading image...";

    const formData = new FormData();
    formData.append("image", file);

    try {
      const res = await fetch("/api/users/background", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: formData
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.background_url) {
        throw new Error(data.error || "Failed to upload background image.");
      }

      updateCachedUserBackground(data.background_url);
      persistAppearance(
        (app) => {
          app.useBackgroundImage = true;
          app.backgroundStyle = "custom";
          app.backgroundUrl = data.background_url;
          return app;
        },
        { toast: "Custom background uploaded" }
      );
    } catch (err) {
      showSingleToast(err.message || "Failed to upload background image.", 2800);
    } finally {
      isUploadingBg = false;
      if (btnBgChange) btnBgChange.disabled = false;
      renderUI(getNormalizedAppearance());
      if (bgFileInput) bgFileInput.value = "";
    }
  }

  async function removeCustomBackground() {
    const token = localStorage.getItem("token");
    if (!token) return;

    isUploadingBg = true;
    if (btnBgRemove) btnBgRemove.disabled = true;
    if (btnBgChange) btnBgChange.disabled = true;
    if (bgDropTitle) bgDropTitle.textContent = "Removing image...";

    try {
      const res = await fetch("/api/users/background", {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove background image.");
      }

      updateCachedUserBackground(null);
      persistAppearance(
        (app) => {
          app.backgroundUrl = null;
          if (app.backgroundStyle === "custom") {
            app.backgroundStyle = "default";
          }
          return app;
        },
        { toast: "Custom background removed" }
      );
    } catch (err) {
      showSingleToast(err.message || "Failed to remove background image.", 2600);
    } finally {
      isUploadingBg = false;
      if (btnBgChange) btnBgChange.disabled = false;
      renderUI(getNormalizedAppearance());
    }
  }

  // --- EVENT LISTENERS ---

  // 1. Theme & Font size
  themeRadios.forEach((r) => {
    r.addEventListener("change", (e) => {
      persistAppearance(
        (app) => { app.theme = e.target.value; return app; },
        { syncThemeToggle: true, toast: "Theme updated" }
      );
    });
  });

  sizeRadios.forEach((r) => {
    r.addEventListener("change", (e) => {
      persistAppearance(
        (app) => { app.fontSize = e.target.value; return app; },
        { toast: "Font size updated" }
      );
    });
  });

  // 2. Color Customization sliders (live preview on input, toast on change)
  colorSliders.forEach((slider) => {
    const part = slider.dataset.part;
    slider.addEventListener("input", (e) => {
      const hue = parseInt(e.target.value, 10);
      persistAppearance((app) => {
        app.colors[part] = hue;
        return app;
      });
    });
    slider.addEventListener("change", () => {
      showSingleToast("Color preference saved", 1400);
    });
  });

  // Per-row Reset
  resetPartBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const part = btn.dataset.resetPart;
      persistAppearance(
        (app) => {
          app.colors[part] = null;
          return app;
        },
        { toast: "Reset to default color" }
      );
    });
  });

  // Reset all colors
  if (btnResetAllColors) {
    btnResetAllColors.addEventListener("click", () => {
      persistAppearance(
        (app) => {
          PARTS.forEach((p) => { app.colors[p] = null; });
          app.accentColor = "blue";
          return app;
        },
        { toast: "All custom colors reset" }
      );
    });
  }

  // 3. Background Toggle Switch
  if (toggleBgImage) {
    toggleBgImage.addEventListener("change", (e) => {
      const useImg = e.target.checked;
      persistAppearance(
        (app) => {
          app.useBackgroundImage = useImg;
          return app;
        },
        { toast: useImg ? "Background image enabled" : "Solid background enabled" }
      );
    });
  }

  // 4. Solid Background Controls
  if (sliderSolidHue) {
    sliderSolidHue.addEventListener("input", (e) => {
      const hue = parseInt(e.target.value, 10);
      persistAppearance((app) => {
        app.solidBgHue = hue;
        return app;
      });
    });
    sliderSolidHue.addEventListener("change", () => {
      showSingleToast("Background color saved", 1400);
    });
  }

  if (sliderSolidIntensity) {
    sliderSolidIntensity.addEventListener("input", (e) => {
      const intensity = parseInt(e.target.value, 10);
      persistAppearance((app) => {
        if (app.solidBgHue === null) app.solidBgHue = parseInt(sliderSolidHue?.value || "220", 10);
        app.solidBgIntensity = intensity;
        return app;
      });
    });
    sliderSolidIntensity.addEventListener("change", () => {
      showSingleToast("Background tint saved", 1400);
    });
  }

  if (btnResetSolidBg) {
    btnResetSolidBg.addEventListener("click", () => {
      persistAppearance(
        (app) => {
          app.solidBgHue = null;
          app.solidBgIntensity = 35;
          return app;
        },
        { toast: "Background color reset to default" }
      );
    });
  }

  // 5. Image Mode Presets (Default / Blurred / Custom Image)
  bgStyleRadios.forEach((r) => {
    r.addEventListener("change", (e) => {
      const style = e.target.value;
      persistAppearance(
        (app) => {
          app.useBackgroundImage = true;
          app.backgroundStyle = style;
          if (style === "default") {
            app.backgroundBlur = 0;
          } else if (style === "blurred" && app.backgroundBlur < 6) {
            app.backgroundBlur = 12;
          }
          return app;
        },
        { toast: "Background style updated" }
      );
    });
  });

  // 6. Blur & Overlay Sliders
  if (sliderBgBlur) {
    sliderBgBlur.addEventListener("input", (e) => {
      const px = parseInt(e.target.value, 10);
      persistAppearance((app) => {
        app.backgroundBlur = px;
        if (app.backgroundStyle !== "custom") {
          app.backgroundStyle = px > 0 ? "blurred" : "default";
        }
        return app;
      });
    });
    sliderBgBlur.addEventListener("change", () => {
      showSingleToast("Background blur saved", 1400);
    });
  }

  if (sliderBgOverlay) {
    sliderBgOverlay.addEventListener("input", (e) => {
      const pct = parseInt(e.target.value, 10);
      persistAppearance((app) => {
        app.backgroundOverlay = pct;
        return app;
      });
    });
    sliderBgOverlay.addEventListener("change", () => {
      showSingleToast("Overlay opacity saved", 1400);
    });
  }

  // 7. Custom Image Upload (Click, Change Button, Drag & Drop, Remove)
  function triggerFilePicker() {
    if (!isUploadingBg && bgFileInput) bgFileInput.click();
  }

  if (bgDropzone) {
    bgDropzone.addEventListener("click", triggerFilePicker);
    bgDropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        triggerFilePicker();
      }
    });
    bgDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      bgDropzone.classList.add("is-dragover");
    });
    bgDropzone.addEventListener("dragleave", () => {
      bgDropzone.classList.remove("is-dragover");
    });
    bgDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      bgDropzone.classList.remove("is-dragover");
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) {
        uploadCustomBackground(files[0]);
      }
    });
  }

  if (btnBgChange) {
    btnBgChange.addEventListener("click", triggerFilePicker);
  }

  if (bgFileInput) {
    bgFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        uploadCustomBackground(e.target.files[0]);
      }
    });
  }

  if (btnBgRemove) {
    btnBgRemove.addEventListener("click", removeCustomBackground);
  }

  // 8. Cross-tab & OS theme synchronization
  window.addEventListener("storage", (e) => {
    if (e.key === "lib95:settings:data") {
      const latest = getNormalizedAppearance();
      S.applyAppearance(latest);
      renderUI(latest);
    }
  });

  sysThemeMatcher.addEventListener("change", () => {
    const latest = getNormalizedAppearance();
    if (latest.theme === "auto") {
      S.applyAppearance(latest);
      renderUI(latest);
    }
  });

  // Init
  document.addEventListener("DOMContentLoaded", () => {
    const initial = getNormalizedAppearance();
    const applied = S.applyAppearance(initial);
    renderUI(applied);
  });
})();
