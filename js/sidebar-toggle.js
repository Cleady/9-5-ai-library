/**
 * File: js/sidebar-toggle.js
 * Sidebar Toggle for 9.5 AI Club:
 * - Renders a clean glassmorphic toggle button inside `.topbar` to the left of `.search`.
 * - Never overlaps or hides the sidebar brand logo.
 * - Persists state in localStorage ('lib95:sidebar_collapsed').
 * - Supports Ctrl+B / Cmd+B shortcut.
 * - Hidden on mobile viewports (<= 768px).
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'lib95:sidebar_collapsed';
  var toggleBtn = null;

  var ICON_OPEN =
    '<svg class="sidebar-toggle-icon" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="3" width="18" height="18" rx="2.5"></rect>' +
    '<path d="M9 3v18"></path>' +
    '<path d="M15.5 9.5L13 12l2.5 2.5"></path>' +
    '</svg>';

  var ICON_COLLAPSED =
    '<svg class="sidebar-toggle-icon" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="3" width="18" height="18" rx="2.5"></rect>' +
    '<path d="M9 3v18"></path>' +
    '<path d="M13.5 9.5L16 12l-2.5 2.5"></path>' +
    '</svg>';

  function isMobile() {
    return window.innerWidth <= 768;
  }

  function updateButtonState(isCollapsed) {
    if (!toggleBtn) return;
    if (isCollapsed) {
      toggleBtn.setAttribute('aria-label', 'Expand sidebar');
      toggleBtn.setAttribute('title', 'Expand sidebar (Ctrl+B)');
      toggleBtn.setAttribute('aria-expanded', 'false');
      toggleBtn.innerHTML = ICON_COLLAPSED;
    } else {
      toggleBtn.setAttribute('aria-label', 'Collapse sidebar');
      toggleBtn.setAttribute('title', 'Collapse sidebar (Ctrl+B)');
      toggleBtn.setAttribute('aria-expanded', 'true');
      toggleBtn.innerHTML = ICON_OPEN;
    }
  }

  function toggleSidebar() {
    if (isMobile()) return;
    var html = document.documentElement;
    var isCollapsed = html.classList.toggle('sidebar-collapsed');

    try {
      localStorage.setItem(STORAGE_KEY, isCollapsed ? 'true' : 'false');
    } catch (e) {
      console.warn('sidebar-toggle: save error', e);
    }

    updateButtonState(isCollapsed);
  }

  function createToggleButton() {
    if (document.querySelector('.sidebar-toggle-btn')) return;

    var topbar = document.querySelector('.topbar');
    if (!topbar) return;

    toggleBtn = document.createElement('button');
    toggleBtn.className = 'sidebar-toggle-btn';
    toggleBtn.type = 'button';

    var sidebar = document.querySelector('.sidebar');
    if (sidebar) {
      if (!sidebar.id) sidebar.id = 'main-sidebar';
      toggleBtn.setAttribute('aria-controls', sidebar.id);
    }

    var isCollapsed = document.documentElement.classList.contains('sidebar-collapsed');
    updateButtonState(isCollapsed);

    toggleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleSidebar();
    });

    // Place toggle button immediately to the left of the search bar inside .topbar-left
    var existingLeft = topbar.querySelector('.topbar-left');
    var searchEl = topbar.querySelector('.search');

    if (existingLeft) {
      existingLeft.insertBefore(toggleBtn, existingLeft.firstChild);
    } else if (searchEl && searchEl.parentNode === topbar) {
      var leftGroup = document.createElement('div');
      leftGroup.className = 'topbar-left';
      topbar.insertBefore(leftGroup, searchEl);
      leftGroup.appendChild(toggleBtn);
      leftGroup.appendChild(searchEl);
    } else {
      topbar.insertBefore(toggleBtn, topbar.firstChild);
    }
  }

  function initKeyboardShortcut() {
    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        var activeEl = document.activeElement;
        if (activeEl) {
          var tag = activeEl.tagName ? activeEl.tagName.toLowerCase() : '';
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || activeEl.isContentEditable) {
            return;
          }
        }
        event.preventDefault();
        toggleSidebar();
      }
    });
  }

  function init() {
    var sidebar = document.querySelector('.sidebar');
    // Skip pages without a student sidebar or Admin page (which has its own toggle)
    if (!sidebar || document.querySelector('.admin-app')) return;

    createToggleButton();
    initKeyboardShortcut();

    // Enable smooth CSS transitions after initial paint to avoid FOUC jitter
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.documentElement.classList.add('sidebar-anim-ready');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
