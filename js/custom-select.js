/* ==========================================================================
   9.5 AI CLUB — SHARED CUSTOM SELECT COMPONENT (Progressive Enhancement)
   Wraps native <select> elements in-place with a theme-aware portal dropdown.
   Zero breaking changes to existing JS reading/writing select.value or listening
   to 'change' / 'input' / form.reset() / dynamically rendered <option>s.
   ========================================================================== */
(function () {
  'use strict';

  var CHEVRON_SVG =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<path d="M5.25 7.75L10 12.5L14.75 7.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var CHECK_SVG =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<path d="M4.5 10.5L8.25 14.25L15.75 6.25" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var instanceMap = new WeakMap();
  var activeInstance = null;
  var idCounter = 0;
  var docObserver = null;
  var globalListenersBound = false;

  var nativeValueDesc =
    typeof HTMLSelectElement !== 'undefined'
      ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
      : null;
  var nativeIndexDesc =
    typeof HTMLSelectElement !== 'undefined'
      ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')
      : null;
  var nativeDisabledDesc =
    typeof HTMLSelectElement !== 'undefined'
      ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'disabled')
      : null;

  function shouldSkip(select) {
    if (!select || select.tagName !== 'SELECT') return true;
    if (select.getAttribute('data-native-select') === 'true') return true;
    if (select.multiple) return true;
    if (select.size && select.size > 1) return true;
    if (instanceMap.has(select)) return true;
    return false;
  }

  function detectVariantClasses(select) {
    var classes = [];
    var cls = select.className || '';
    var inlineWidth = select.style && select.style.width;

    // Determine block (width: 100%) vs inline
    var isBlock =
      inlineWidth === '100%' ||
      /\b(admin-add-input|settings-select)\b/.test(cls) ||
      (/\bset-input\b/.test(cls) && !inlineWidth) ||
      Boolean(
        select.closest &&
          select.closest(
            '.lesson-form, .admin-ban-field, #modal-course, .com-form-group, .res-form-group, .form-group, .lms-form-group'
          )
      );

    if (isBlock) classes.push('csel-block');

    // Determine height/padding variant to match adjacent inputs
    if (/\badmin-add-input\b/.test(cls)) {
      classes.push('csel-size-admin-add');
    } else if (/\bsettings-select\b/.test(cls)) {
      classes.push('csel-size-settings');
    } else if (/\bset-input\b/.test(cls)) {
      classes.push('csel-size-set-input');
    } else if (select.id === 'edit-type' || (select.style && select.style.height === '44px')) {
      classes.push('csel-size-tall');
    } else if (
      /\b(fb-select|mod-select|lec-sort-select|his-select|fav-select|sub-select|sc-sort-select)\b/.test(cls) ||
      (select.closest && select.closest('.inline-tool'))
    ) {
      classes.push('csel-compact');
    }

    return classes;
  }

  function syncWrapperVisibility(inst) {
    var select = inst.select;
    var wrap = inst.wrap;
    if (select.hidden || select.style.display === 'none') {
      wrap.classList.add('is-hidden');
    } else {
      wrap.classList.remove('is-hidden');
    }
  }

  function syncTriggerState(inst) {
    var select = inst.select;
    var trigger = inst.trigger;
    var labelEl = inst.labelEl;

    syncWrapperVisibility(inst);

    var isDisabled = Boolean(select.disabled);
    trigger.disabled = isDisabled;
    trigger.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');

    var selectedOpt =
      select.selectedIndex >= 0 && select.options[select.selectedIndex]
        ? select.options[select.selectedIndex]
        : null;

    var text = selectedOpt ? selectedOpt.textContent.trim() : '';
    if (!text) {
      text = select.getAttribute('data-placeholder') || select.getAttribute('aria-label') || 'Select...';
      labelEl.classList.add('is-placeholder');
    } else {
      labelEl.classList.toggle('is-placeholder', selectedOpt.disabled && selectedOpt.value === '');
    }

    labelEl.textContent = text;
    trigger.title = text;

    var ariaLabel = select.getAttribute('aria-label');
    if (ariaLabel) {
      trigger.setAttribute('aria-label', ariaLabel);
    }

    if (inst.isOpen) {
      renderMenuOptions(inst);
      positionMenu(inst);
    }
  }

  function renderMenuOptions(inst) {
    var select = inst.select;
    var menu = inst.menu;
    menu.innerHTML = '';
    inst.optionEls = [];

    var children = select.children;
    var hasAny = false;

    function appendOptionEl(opt) {
      hasAny = true;
      var optEl = document.createElement('div');
      optEl.className = 'csel-option';
      optEl.setAttribute('role', 'option');
      optEl.dataset.value = opt.value;
      optEl.dataset.index = String(opt.index);

      var isSelected = opt.selected || opt.index === select.selectedIndex;
      var isDisabled = Boolean(opt.disabled || (opt.parentElement && opt.parentElement.disabled));

      optEl.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected) optEl.classList.add('is-selected');
      if (isDisabled) {
        optEl.classList.add('is-disabled');
        optEl.setAttribute('aria-disabled', 'true');
      }

      var textSpan = document.createElement('span');
      textSpan.className = 'csel-option-text';
      textSpan.textContent = opt.textContent.trim();

      var checkSpan = document.createElement('span');
      checkSpan.className = 'csel-option-check';
      checkSpan.innerHTML = CHECK_SVG;

      optEl.appendChild(textSpan);
      optEl.appendChild(checkSpan);

      optEl.addEventListener('mouseenter', function () {
        if (isDisabled) return;
        setFocusedOption(inst, inst.optionEls.indexOf(optEl), false);
      });

      optEl.addEventListener('mousedown', function (e) {
        // Prevent trigger blur before click fires
        e.preventDefault();
      });

      optEl.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (isDisabled) return;
        commitSelection(inst, opt.index);
      });

      menu.appendChild(optEl);
      inst.optionEls.push(optEl);
    }

    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.tagName === 'OPTGROUP') {
        var groupLabel = document.createElement('div');
        groupLabel.className = 'csel-group-label';
        groupLabel.textContent = child.label || '';
        menu.appendChild(groupLabel);
        var groupOpts = child.children;
        for (var j = 0; j < groupOpts.length; j++) {
          if (groupOpts[j].tagName === 'OPTION') {
            appendOptionEl(groupOpts[j]);
          }
        }
      } else if (child.tagName === 'OPTION') {
        appendOptionEl(child);
      }
    }

    if (!hasAny) {
      var empty = document.createElement('div');
      empty.className = 'csel-empty';
      empty.textContent = 'No options available';
      menu.appendChild(empty);
    }
  }

  function setFocusedOption(inst, listIdx, shouldScroll) {
    if (!inst.optionEls.length) return;
    for (var i = 0; i < inst.optionEls.length; i++) {
      inst.optionEls[i].classList.remove('is-focused');
    }
    if (listIdx < 0 || listIdx >= inst.optionEls.length) {
      inst.focusedIdx = -1;
      return;
    }
    inst.focusedIdx = listIdx;
    var el = inst.optionEls[listIdx];
    el.classList.add('is-focused');
    if (shouldScroll && el.scrollIntoView) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }

  function findNextEnabledIdx(inst, startIdx, step) {
    var len = inst.optionEls.length;
    if (!len) return -1;
    var idx = startIdx;
    for (var tries = 0; tries < len; tries++) {
      idx += step;
      if (idx < 0) idx = len - 1;
      if (idx >= len) idx = 0;
      if (!inst.optionEls[idx].classList.contains('is-disabled')) {
        return idx;
      }
    }
    return -1;
  }

  function positionMenu(inst) {
    var rect = inst.trigger.getBoundingClientRect();
    var menu = inst.menu;
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var margin = 8;
    var gap = 6;

    var minW = Math.max(rect.width, 150);
    var maxW = Math.max(150, vw - margin * 2);
    var menuW = Math.min(minW, maxW);

    menu.style.minWidth = menuW + 'px';
    menu.style.maxWidth = maxW + 'px';

    // Measure natural height after setting width
    var naturalH = Math.min(menu.scrollHeight || 220, 260);
    var spaceBelow = vh - rect.bottom - margin - gap;
    var spaceAbove = rect.top - margin - gap;

    var dropUp = spaceBelow < Math.min(naturalH, 180) && spaceAbove > spaceBelow;
    menu.classList.toggle('is-dropup', dropUp);

    var availH = dropUp ? spaceAbove : spaceBelow;
    var finalMaxH = Math.min(260, Math.max(110, availH));
    menu.style.maxHeight = finalMaxH + 'px';

    var renderedH = Math.min(menu.scrollHeight || naturalH, finalMaxH);
    var top = dropUp ? rect.top - renderedH - gap : rect.bottom + gap;
    if (top < margin) top = margin;

    var actualW = Math.max(menuW, menu.offsetWidth || menuW);
    var left = rect.left;
    if (left + actualW > vw - margin) {
      left = Math.max(margin, rect.right - actualW);
    }
    if (left < margin) left = margin;

    menu.style.top = Math.round(top) + 'px';
    menu.style.left = Math.round(left) + 'px';
  }

  function openMenu(inst) {
    if (inst.isOpen || inst.select.disabled) return;
    if (activeInstance && activeInstance !== inst) {
      closeMenu(activeInstance, false);
    }

    renderMenuOptions(inst);
    document.body.appendChild(inst.menu);

    inst.isOpen = true;
    activeInstance = inst;
    inst.wrap.classList.add('is-open');
    inst.trigger.setAttribute('aria-expanded', 'true');

    positionMenu(inst);

    // Highlight currently selected option
    var selectedListIdx = -1;
    for (var i = 0; i < inst.optionEls.length; i++) {
      if (inst.optionEls[i].classList.contains('is-selected')) {
        selectedListIdx = i;
        break;
      }
    }
    setFocusedOption(inst, selectedListIdx >= 0 ? selectedListIdx : findNextEnabledIdx(inst, -1, 1), true);

    // Trigger transition on next frame
    requestAnimationFrame(function () {
      if (inst.isOpen) {
        inst.menu.classList.add('is-open');
      }
    });
  }

  function closeMenu(inst, restoreFocus) {
    if (!inst || !inst.isOpen) return;
    inst.isOpen = false;
    if (activeInstance === inst) activeInstance = null;

    inst.wrap.classList.remove('is-open');
    inst.trigger.setAttribute('aria-expanded', 'false');
    inst.menu.classList.remove('is-open');

    var menuEl = inst.menu;
    setTimeout(function () {
      if (!inst.isOpen && menuEl.parentNode) {
        menuEl.parentNode.removeChild(menuEl);
      }
    }, 130);

    if (restoreFocus && inst.trigger && typeof inst.trigger.focus === 'function') {
      inst.trigger.focus();
    }
  }

  function commitSelection(inst, optionIndex) {
    var select = inst.select;
    var prevIndex = select.selectedIndex;

    if (nativeIndexDesc && nativeIndexDesc.set) {
      nativeIndexDesc.set.call(select, optionIndex);
    } else {
      select.selectedIndex = optionIndex;
    }

    syncTriggerState(inst);
    closeMenu(inst, true);

    if (prevIndex !== optionIndex) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function bindGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;

    document.addEventListener(
      'mousedown',
      function (e) {
        if (!activeInstance) return;
        if (
          activeInstance.wrap.contains(e.target) ||
          activeInstance.menu.contains(e.target)
        ) {
          return;
        }
        closeMenu(activeInstance, false);
      },
      true
    );

    document.addEventListener('keydown', function (e) {
      if (!activeInstance) return;
      var inst = activeInstance;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(inst, true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        var next = findNextEnabledIdx(inst, inst.focusedIdx, 1);
        if (next >= 0) setFocusedOption(inst, next, true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        var prev = findNextEnabledIdx(
          inst,
          inst.focusedIdx < 0 ? inst.optionEls.length : inst.focusedIdx,
          -1
        );
        if (prev >= 0) setFocusedOption(inst, prev, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        var first = findNextEnabledIdx(inst, -1, 1);
        if (first >= 0) setFocusedOption(inst, first, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        var last = findNextEnabledIdx(inst, inst.optionEls.length, -1);
        if (last >= 0) setFocusedOption(inst, last, true);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (inst.focusedIdx >= 0 && inst.optionEls[inst.focusedIdx]) {
          var optIdx = parseInt(inst.optionEls[inst.focusedIdx].dataset.index, 10);
          if (!isNaN(optIdx)) commitSelection(inst, optIdx);
        }
      } else if (e.key === 'Tab') {
        closeMenu(inst, false);
      }
    });

    window.addEventListener('resize', function () {
      if (activeInstance) closeMenu(activeInstance, false);
    });

    window.addEventListener(
      'scroll',
      function (e) {
        if (!activeInstance) return;
        if (e.target && activeInstance.menu.contains(e.target)) return;
        closeMenu(activeInstance, false);
      },
      true
    );
  }

  function enhance(select) {
    if (shouldSkip(select)) return null;
    if (!select.parentNode) return null;

    bindGlobalListeners();

    var menuId = 'csel-menu-' + ++idCounter;

    var wrap = document.createElement('div');
    wrap.className = 'csel-wrap';
    var variants = detectVariantClasses(select);
    for (var i = 0; i < variants.length; i++) {
      wrap.classList.add(variants[i]);
    }

    // Mirror layout-related inline styles from <select> to wrapper
    if (select.style.width) wrap.style.width = select.style.width;
    if (select.style.minWidth) wrap.style.minWidth = select.style.minWidth;
    if (select.style.maxWidth) wrap.style.maxWidth = select.style.maxWidth;
    if (select.style.flex) wrap.style.flex = select.style.flex;
    if (select.style.marginTop) wrap.style.marginTop = select.style.marginTop;
    if (select.style.marginBottom) wrap.style.marginBottom = select.style.marginBottom;

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'csel-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menuId);

    var labelEl = document.createElement('span');
    labelEl.className = 'csel-label';

    var chevronEl = document.createElement('span');
    chevronEl.className = 'csel-chevron';
    chevronEl.innerHTML = CHEVRON_SVG;

    trigger.appendChild(labelEl);
    trigger.appendChild(chevronEl);

    var menu = document.createElement('div');
    menu.className = 'csel-menu';
    menu.id = menuId;
    menu.setAttribute('role', 'listbox');

    // Insert wrapper in-place and move <select> inside
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(trigger);

    select.classList.add('csel-native-hidden');
    select.setAttribute('tabindex', '-1');
    select.setAttribute('aria-hidden', 'true');
    select.dataset.cselEnhanced = '1';

    var inst = {
      select: select,
      wrap: wrap,
      trigger: trigger,
      labelEl: labelEl,
      menu: menu,
      optionEls: [],
      focusedIdx: -1,
      isOpen: false,
      observer: null,
      refreshScheduled: false
    };

    instanceMap.set(select, inst);

    // Trigger interactions
    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (inst.isOpen) {
        closeMenu(inst, false);
      } else {
        openMenu(inst);
      }
    });

    trigger.addEventListener('keydown', function (e) {
      if (inst.isOpen) return; // Handled by document listener when open
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu(inst);
      }
    });

    // Clicking <label for="selectId"> focuses the native select -> redirect to trigger
    select.addEventListener('focus', function () {
      if (!select.disabled && trigger) {
        trigger.focus();
      }
    });

    // Keep in sync on native change events
    select.addEventListener('change', function () {
      syncTriggerState(inst);
    });

    // Keep in sync on parent form.reset()
    if (select.form) {
      select.form.addEventListener('reset', function () {
        setTimeout(function () {
          syncTriggerState(inst);
        }, 0);
      });
    }

    // Intercept programmatic select.value / selectedIndex / disabled mutations
    if (nativeValueDesc && nativeValueDesc.set && nativeValueDesc.get) {
      try {
        Object.defineProperty(select, 'value', {
          configurable: true,
          get: function () {
            return nativeValueDesc.get.call(this);
          },
          set: function (val) {
            nativeValueDesc.set.call(this, val);
            syncTriggerState(inst);
          }
        });
      } catch (_) {}
    }

    if (nativeIndexDesc && nativeIndexDesc.set && nativeIndexDesc.get) {
      try {
        Object.defineProperty(select, 'selectedIndex', {
          configurable: true,
          get: function () {
            return nativeIndexDesc.get.call(this);
          },
          set: function (val) {
            nativeIndexDesc.set.call(this, val);
            syncTriggerState(inst);
          }
        });
      } catch (_) {}
    }

    if (nativeDisabledDesc && nativeDisabledDesc.set && nativeDisabledDesc.get) {
      try {
        Object.defineProperty(select, 'disabled', {
          configurable: true,
          get: function () {
            return nativeDisabledDesc.get.call(this);
          },
          set: function (val) {
            nativeDisabledDesc.set.call(this, val);
            syncTriggerState(inst);
          }
        });
      } catch (_) {}
    }

    // Observe dynamic <option> / attribute mutations on the native <select>
    if (typeof MutationObserver !== 'undefined') {
      inst.observer = new MutationObserver(function () {
        if (inst.refreshScheduled) return;
        inst.refreshScheduled = true;
        Promise.resolve().then(function () {
          inst.refreshScheduled = false;
          syncTriggerState(inst);
        });
      });
      inst.observer.observe(select, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled', 'hidden', 'style', 'aria-label']
      });
    }

    syncTriggerState(inst);
    return inst;
  }

  function refresh(el) {
    if (!el) return;
    var select = typeof el === 'string' ? document.querySelector(el) : el;
    if (!select) return;
    var inst = instanceMap.get(select);
    if (inst) {
      syncTriggerState(inst);
    } else if (select.tagName === 'SELECT') {
      enhance(select);
    }
  }

  function initAll(root) {
    var scope = root || document;
    if (!scope || !scope.querySelectorAll) return;
    var selects = scope.querySelectorAll('select');
    for (var i = 0; i < selects.length; i++) {
      enhance(selects[i]);
    }
  }

  function startDocumentObserver() {
    if (docObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    docObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (!node || node.nodeType !== 1) continue;
          if (node.tagName === 'SELECT') {
            enhance(node);
          } else if (node.querySelectorAll) {
            var nested = node.querySelectorAll('select');
            for (var k = 0; k < nested.length; k++) {
              enhance(nested[k]);
            }
          }
        }
      }
    });
    docObserver.observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    initAll(document);
    startDocumentObserver();
  }

  // Export API on window.Lib95.customSelect and window.refreshCustomSelect
  window.Lib95 = window.Lib95 || {};
  window.Lib95.customSelect = {
    init: initAll,
    enhance: enhance,
    refresh: refresh
  };
  window.refreshCustomSelect = refresh;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
