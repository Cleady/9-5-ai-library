/**
 * js/subjects.js
 * Split-View Subject Center module for 9.5 AI CLUB (/pages/subjects/subjects.html)
 *
 * Architecture:
 * - Vanilla JS IIFE under window.Lib95.subjects
 * - Secondary "All Subjects" sidebar populated dynamically from GET /api/subjects
 *   (derived automatically from quiz records grouped by normalized subject code + MySQL courses)
 * - Right workspace renders selected subject Hero Card, 3 Navigation Tabs
 *   (Lectures / Practice Quizzes / Resources), and live panels without page reload
 * - Reuses existing lecture player, practice/study mode, favorites API, and resource preview/download APIs
 * - Differentiates loading, empty database, auth/permission, 404/500, and network error states cleanly
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};
  window.Lib95.subjects = window.Lib95.subjects || {};

  var API_SUBJECTS = '/api/subjects';
  var API_FAVORITES = '/api/favorites/toggle';
  var API_RESOURCES = '/api/resources';

  var currentPreviewBlobUrl = null;
  var activePreviewResource = null;

  /* ========================================================================
     1. SHARED HELPERS
     ======================================================================== */
  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getToken() {
    try {
      return localStorage.getItem('token') || '';
    } catch (e) {
      return '';
    }
  }

  function showToast(message) {
    var el = document.getElementById('sub-toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(function () {
      el.classList.remove('is-visible');
    }, 2800);
  }

  async function apiRequest(url, options) {
    var opts = Object.assign({}, options || {});
    opts.headers = Object.assign({}, opts.headers || {});
    var token = getToken();
    if (token) {
      opts.headers['Authorization'] = 'Bearer ' + token;
    }
    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    var res;
    try {
      res = await fetch(url, opts);
    } catch (networkErr) {
      if (networkErr && networkErr.name === 'AbortError') throw networkErr;
      var errNet = new Error('Network error: unable to reach the server.');
      errNet.kind = 'network';
      throw errNet;
    }

    if (res.status === 401) {
      var errAuth = new Error('Please sign in to access Subject Center.');
      errAuth.kind = 'auth';
      errAuth.status = 401;
      showToast('Session expired. Redirecting to login…');
      setTimeout(function () {
        window.location.href = '/pages/auth/login.html';
      }, 900);
      throw errAuth;
    }

    if (res.status === 403) {
      var body403 = await res.clone().json().catch(function () { return {}; });
      var errPerm = new Error(body403.error || 'You do not have permission to access this content.');
      errPerm.kind = 'permission';
      errPerm.status = 403;
      errPerm.code = body403.code || '';
      throw errPerm;
    }

    return res;
  }

  function formatDurationBadge(min) {
    var m = Number(min) || 0;
    if (m <= 0) return 'Video';
    if (m < 60) return m + ':00';
    var h = Math.floor(m / 60);
    var rem = String(m % 60).padStart(2, '0');
    return h + ':' + rem + ':00';
  }

  function formatDurationText(min) {
    var m = Number(min) || 0;
    if (m <= 0) return 'Self-paced';
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    var rem = m % 60;
    return rem > 0 ? h + 'h ' + rem + 'm' : h + 'h';
  }

  function formatDate(isoStr) {
    if (!isoStr) return '';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function getFileBadgeModifier(ext) {
    var e = String(ext || '').toLowerCase();
    if (e === 'pdf') return 'pdf';
    if (e === 'doc' || e === 'docx' || e === 'txt' || e === 'md') return 'doc';
    if (e === 'ppt' || e === 'pptx') return 'ppt';
    if (e === 'xls' || e === 'xlsx' || e === 'csv') return 'xls';
    if (e === 'py' || e === 'ipynb' || e === 'js' || e === 'json' || e === 'sql') return 'code';
    if (e === 'zip' || e === 'rar' || e === '7z') return 'zip';
    if (e === 'mp4' || e === 'webm' || e === 'mov') return 'media';
    return 'default';
  }

  function renderSubjectTile(subj, className) {
    if (window.Lib95 && window.Lib95.subjectTheme && window.Lib95.subjectTheme.renderTileHtml) {
      return window.Lib95.subjectTheme.renderTileHtml(subj, { className: className || '' });
    }
    var src = (subj && subj.iconSrc) || '/assets/icon/book.png';
    var from = (subj && subj.gradientFrom) || '#dbeafe';
    var to = (subj && subj.gradientTo) || '#bfdbfe';
    var filterStyle = (subj && subj.iconFilter && subj.iconFilter !== 'none') ? ' style="filter:' + escapeHtml(subj.iconFilter) + '"' : '';
    return (
      '<span class="subject-icon-tile ' + escapeHtml(className || '') + '" style="background: linear-gradient(135deg, ' + escapeHtml(from) + ', ' + escapeHtml(to) + ');" aria-hidden="true">' +
        '<img class="subject-tile-img" src="' + escapeHtml(src) + '" alt=""' + filterStyle + ' loading="lazy" />' +
      '</span>'
    );
  }

  function stripVietnamese(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  /* ========================================================================
     2. EXISTING LEARNING PROGRESS REUSE (localStorage)
     ======================================================================== */
  function readJsonStorage(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function getLectureProgressLocal(lectureId) {
    if (!lectureId) return { status: 'not-started', percent: 0 };
    var strId = String(lectureId);
    var completedIds = readJsonStorage('lib95:lectures:completedIds', []);
    if (Array.isArray(completedIds) && completedIds.some(function (id) { return String(id) === strId; })) {
      return { status: 'completed', percent: 100 };
    }
    var watchPct = Number(readJsonStorage('lib95:lectures:watch:' + strId, 0)) || 0;
    if (watchPct >= 90) return { status: 'completed', percent: 100 };
    if (watchPct > 0) return { status: 'in-progress', percent: Math.min(99, Math.floor(watchPct)) };
    return { status: 'not-started', percent: 0 };
  }

  function getQuizProgressLocal(quizId, questionCount) {
    var attempts = readJsonStorage('lib95:practice:attempts', []);
    if (Array.isArray(attempts)) {
      var matched = attempts.filter(function (a) {
        return a && a.type === 'quiz' && Number(a.refId) === Number(quizId);
      });
      if (matched.length > 0) {
        var best = Math.max.apply(null, matched.map(function (a) { return Number(a.score) || 0; }));
        return { status: 'completed', bestScore: Math.round(best), percent: 100 };
      }
    }
    var inProg = readJsonStorage('lib95:practice:quiz-progress-' + quizId, null);
    if (inProg && Array.isArray(inProg.answers) && inProg.answers.length > 0) {
      var answered = inProg.answers.filter(function (a) {
        return a !== null && a !== undefined && (!Array.isArray(a) || a.length > 0);
      }).length;
      if (answered > 0) {
        var total = Number(questionCount) || inProg.answers.length;
        return {
          status: 'in-progress',
          bestScore: null,
          percent: total > 0 ? Math.min(100, Math.round((answered / total) * 100)) : 0
        };
      }
    }
    return { status: 'not-started', bestScore: null, percent: 0 };
  }

  /* ========================================================================
     3. SECURE RESOURCE PREVIEW & DOWNLOAD
     ======================================================================== */
  function revokePreviewUrl() {
    if (currentPreviewBlobUrl) {
      try { URL.revokeObjectURL(currentPreviewBlobUrl); } catch (e) {}
      currentPreviewBlobUrl = null;
    }
  }

  async function downloadResource(resItem) {
    if (!resItem) return;

    if (resItem.source === 'lecture' && resItem.url) {
      var aLec = document.createElement('a');
      aLec.href = resItem.url;
      aLec.download = resItem.originalName || resItem.title || 'resource';
      aLec.target = '_blank';
      aLec.rel = 'noopener noreferrer';
      document.body.appendChild(aLec);
      aLec.click();
      document.body.removeChild(aLec);
      showToast('Download started: ' + (resItem.originalName || resItem.title));
      return;
    }

    showToast('Preparing download…');
    try {
      var res = await apiRequest(API_RESOURCES + '/' + encodeURIComponent(resItem.id) + '/download');
      if (res.status === 404) {
        showToast('Resource file is no longer available on the server.');
        return;
      }
      if (!res.ok) {
        var errJson = await res.json().catch(function () { return {}; });
        showToast(errJson.error || 'Could not download this resource.');
        return;
      }

      var filename = resItem.originalName || (resItem.title + '.' + String(resItem.extension || 'file').toLowerCase());
      var disposition = res.headers.get('content-disposition');
      if (disposition && disposition.indexOf('filename') !== -1) {
        var match = disposition.match(/filename\*?=['"]?(?:UTF-8'')?([^'";\r\n]+)['"]?/i);
        if (match && match[1]) {
          try { filename = decodeURIComponent(match[1]); } catch (e) { filename = match[1]; }
        }
      }

      var blob = await res.blob();
      var blobUrl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 1500);
      showToast('Download started: ' + filename);
    } catch (err) {
      if (err && err.kind !== 'auth') {
        showToast(err.message || 'Download failed.');
      }
    }
  }

  async function openResourceViewer(resItem) {
    if (!resItem) return;

    if (resItem.source === 'lecture' && resItem.url) {
      window.open(resItem.url, '_blank', 'noopener,noreferrer');
      return;
    }

    var dialog = document.getElementById('sub-preview-dialog');
    var titleEl = document.getElementById('sub-dialog-title');
    var metaEl = document.getElementById('sub-dialog-meta');
    var bodyEl = document.getElementById('sub-dialog-body');
    if (!dialog || !bodyEl) return;

    revokePreviewUrl();
    activePreviewResource = resItem;

    if (titleEl) titleEl.textContent = resItem.title || 'Resource Preview';
    if (metaEl) {
      var parts = [resItem.extension || 'FILE', resItem.sizeLabel || ''];
      if (resItem.createdAt) parts.push('Uploaded ' + formatDate(resItem.createdAt));
      metaEl.textContent = parts.filter(Boolean).join(' · ');
    }

    bodyEl.innerHTML =
      '<div style="padding:36px 16px;text-align:center;color:#64748b;font-size:13.5px;">Loading secure preview…</div>';
    if (!dialog.open) dialog.showModal();

    var ext = String(resItem.extension || '').toLowerCase();
    try {
      var res = await apiRequest(API_RESOURCES + '/' + encodeURIComponent(resItem.id) + '/preview');
      if (!res.ok) {
        bodyEl.innerHTML =
          '<div class="sub-inline-empty">' +
            '<strong>Preview unavailable</strong>' +
            '<p>This resource cannot be previewed inline. Use the Download button to save the original file.</p>' +
          '</div>';
        return;
      }

      if (ext === 'pdf') {
        var blob = await res.blob();
        currentPreviewBlobUrl = URL.createObjectURL(blob);
        bodyEl.innerHTML = '';

        var bar = document.createElement('div');
        bar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:12px;';

        var info = document.createElement('span');
        info.style.cssText = 'font-size:12.5px;color:#64748b;';
        info.textContent = 'PDF Document (' + (resItem.sizeLabel || '') + ')';
        bar.appendChild(info);

        var openLink = document.createElement('a');
        openLink.href = currentPreviewBlobUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.className = 'sub-btn-soft';
        openLink.textContent = 'Open Full Screen ↗';
        bar.appendChild(openLink);
        bodyEl.appendChild(bar);

        var iframe = document.createElement('iframe');
        iframe.src = currentPreviewBlobUrl;
        iframe.className = 'sub-preview-iframe';
        iframe.title = resItem.title || 'PDF Preview';
        bodyEl.appendChild(iframe);
      } else if (['txt', 'md', 'csv', 'py', 'ipynb', 'json'].indexOf(ext) !== -1) {
        var text = await res.text();
        bodyEl.innerHTML = '';
        var pre = document.createElement('pre');
        pre.className = 'sub-preview-code';
        var code = document.createElement('code');
        code.textContent = text || '(Empty file)';
        pre.appendChild(code);
        bodyEl.appendChild(pre);
      } else {
        bodyEl.innerHTML = '';
        var box = document.createElement('div');
        box.className = 'sub-inline-empty';
        var st = document.createElement('strong');
        st.textContent = '.' + (resItem.extension || 'FILE') + ' requires download to open';
        box.appendChild(st);
        var p = document.createElement('p');
        p.textContent = 'Browser inline preview is not available for this format. Download the original file safely.';
        box.appendChild(p);
        var dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'sub-btn-primary';
        dlBtn.style.marginTop = '8px';
        dlBtn.textContent = 'Download Original File (' + (resItem.sizeLabel || resItem.extension) + ')';
        dlBtn.addEventListener('click', function () { downloadResource(resItem); });
        box.appendChild(dlBtn);
        bodyEl.appendChild(box);
      }
    } catch (err) {
      if (err && err.kind !== 'auth') {
        bodyEl.innerHTML =
          '<div class="sub-inline-empty"><strong>Preview failed</strong><p>Please try downloading the file directly.</p></div>';
      }
    }
  }

  /* ========================================================================
     4. SPLIT-VIEW SUBJECT CENTER CONTROLLER
     ======================================================================== */
  function initSubjectCenter() {
    var shell = document.getElementById('sub-split-shell');
    if (!shell) return;

    // Sidebar elements
    var pickerCountEl = document.getElementById('sub-picker-count');
    var pickerListEl = document.getElementById('sub-picker-list');
    var pickerEmptyEl = document.getElementById('sub-picker-empty');
    var pickerSearchInput = document.getElementById('sub-picker-search-input');
    var pickerSearchClear = document.getElementById('sub-picker-search-clear');
    var pickerClearBtn = document.getElementById('sub-picker-clear-btn');

    // Workspace & Status elements
    var statusBanner = document.getElementById('sub-status-banner');
    var statusTitle = document.getElementById('sub-status-title');
    var statusDesc = document.getElementById('sub-status-desc');
    var statusRetryBtn = document.getElementById('sub-status-retry-btn');
    var workspaceEl = document.getElementById('sub-active-workspace');

    // Hero elements
    var heroIconTile = document.getElementById('sub-hero-icon-tile');
    var heroTitle = document.getElementById('sub-hero-title');
    var heroCode = document.getElementById('sub-hero-code');
    var heroDesc = document.getElementById('sub-hero-desc');
    var heroStatLectures = document.getElementById('hero-stat-lectures');
    var heroStatQuestions = document.getElementById('hero-stat-questions');
    var heroStatDocs = document.getElementById('hero-stat-documents');
    var heroFavBtn = document.getElementById('sub-hero-fav-btn');
    var heroFavLabel = document.getElementById('sub-hero-fav-label');

    // Tabs & Panels
    var tabButtons = Array.prototype.slice.call(document.querySelectorAll('[data-sub-tab]'));
    var panelLectures = document.getElementById('sub-panel-lectures');
    var panelPractice = document.getElementById('sub-panel-practice');
    var panelResources = document.getElementById('sub-panel-resources');
    var panelOverview = document.getElementById('sub-panel-overview');
    var panelChapters = document.getElementById('sub-panel-chapters');
    var panelExamPrep = document.getElementById('sub-panel-examprep');
    var overviewBody = document.getElementById('sub-overview-body');
    var overviewActions = document.getElementById('sub-overview-actions');
    var chaptersBody = document.getElementById('sub-chapters-body');
    var chaptersCountPill = document.getElementById('sub-chapters-count-pill');
    var examPrepBody = document.getElementById('sub-examprep-body');
    var practiceChapterWrap = document.getElementById('sub-practice-chapter-filter-wrap');
    var practiceChapterSelect = document.getElementById('sub-practice-chapter-filter');
    var CL = window.Lib95.chapterRender || null;

    var lecturesCountPill = document.getElementById('sub-lectures-count-pill');
    var lecturesViewAll = document.getElementById('sub-lectures-viewall');
    var lecturesBody = document.getElementById('sub-lectures-body');

    var practiceCountPill = document.getElementById('sub-practice-count-pill');
    var practiceViewAll = document.getElementById('sub-practice-viewall');
    var practiceToolbar = document.getElementById('sub-practice-toolbar');
    var practiceSearchInput = document.getElementById('sub-practice-search');
    var practiceHubLink = document.getElementById('sub-practice-hub-link');
    var practiceBody = document.getElementById('sub-practice-body');

    var resourcesCountPill = document.getElementById('sub-resources-count-pill');
    var resourcesViewAll = document.getElementById('sub-resources-viewall');
    var resourcesToolbar = document.getElementById('sub-resources-toolbar');
    var resourcesSearchInput = document.getElementById('sub-res-search-input');
    var resourcesExtSelect = document.getElementById('sub-res-ext-filter');
    var resourcesChapterWrap = document.getElementById('sub-res-chapter-filter-wrap');
    var resourcesChapterSelect = document.getElementById('sub-res-chapter-filter');
    var resourcesBody = document.getElementById('sub-resources-body');

    // Dialog wiring
    var dialog = document.getElementById('sub-preview-dialog');
    var dialogCloseBtn = document.getElementById('sub-dialog-close-btn');
    var dialogDownloadBtn = document.getElementById('sub-dialog-download-btn');
    if (dialogCloseBtn && dialog) {
      dialogCloseBtn.addEventListener('click', function () { dialog.close(); });
    }
    if (dialog) {
      dialog.addEventListener('close', revokePreviewUrl);
      dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
    }
    if (dialogDownloadBtn) {
      dialogDownloadBtn.addEventListener('click', function () {
        if (activePreviewResource) downloadResource(activePreviewResource);
      });
    }

    // URL initial state
    var urlParams = new URLSearchParams(window.location.search);
    var requestedId = (urlParams.get('id') || urlParams.get('code') || urlParams.get('subject') || '').trim();
    var requestedTab = (urlParams.get('tab') || 'lectures').trim().toLowerCase();
    if (['lectures', 'practice', 'resources', 'overview', 'chapters', 'examprep'].indexOf(requestedTab) === -1) {
      requestedTab = 'lectures';
    }

    var state = {
      subjects: [],
      searchQuery: '',
      selectedCode: requestedId || null,
      activeTab: requestedTab,
      detailCache: {},
      currentDetail: null,
      detailController: null,
      practiceFilter: '',
      practiceChapter: 'all',
      resourceFilter: '',
      resourceExt: 'all',
      resourceChapter: 'all'
    };

    function syncUrl() {
      if (!window.history || !window.history.replaceState) return;
      var p = new URLSearchParams();
      if (state.selectedCode) p.set('id', state.selectedCode);
      if (state.activeTab && state.activeTab !== 'lectures') p.set('tab', state.activeTab);
      var qs = p.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
    }

    function showBanner(type, title, desc, showRetry) {
      if (workspaceEl) workspaceEl.hidden = true;
      if (!statusBanner) return;
      statusBanner.hidden = false;
      statusBanner.classList.toggle('is-empty', type === 'empty');
      if (statusTitle) statusTitle.textContent = title;
      if (statusDesc) statusDesc.textContent = desc;
      if (statusRetryBtn) statusRetryBtn.hidden = !showRetry;
    }

    function hideBanner() {
      if (statusBanner) statusBanner.hidden = true;
      if (workspaceEl) workspaceEl.hidden = false;
    }

    /* --- Secondary Sidebar Rendering --- */
    function getFilteredSubjects() {
      var q = stripVietnamese(state.searchQuery.trim());
      if (!q) return state.subjects;
      return state.subjects.filter(function (s) {
        return (
          stripVietnamese(s.code).indexOf(q) !== -1 ||
          stripVietnamese(s.name).indexOf(q) !== -1 ||
          stripVietnamese(s.description).indexOf(q) !== -1
        );
      });
    }

    function renderPickerList() {
      if (!pickerListEl) return;
      var list = getFilteredSubjects();
      if (pickerCountEl) pickerCountEl.textContent = String(state.subjects.length);

      if (state.subjects.length === 0) {
        pickerListEl.innerHTML = '';
        if (pickerEmptyEl) {
          pickerEmptyEl.hidden = false;
          var txt = document.getElementById('sub-picker-empty-text');
          if (txt) txt.textContent = 'No subjects available yet.';
          if (pickerClearBtn) pickerClearBtn.hidden = true;
        }
        return;
      }

      if (list.length === 0) {
        pickerListEl.innerHTML = '';
        if (pickerEmptyEl) {
          pickerEmptyEl.hidden = false;
          var txt2 = document.getElementById('sub-picker-empty-text');
          if (txt2) txt2.textContent = 'No subjects match "' + state.searchQuery + '".';
          if (pickerClearBtn) pickerClearBtn.hidden = false;
        }
        return;
      }

      if (pickerEmptyEl) pickerEmptyEl.hidden = true;

      pickerListEl.innerHTML = list.map(function (s) {
        var isSelected = state.selectedCode && s.code.toUpperCase() === state.selectedCode.toUpperCase();
        var lecLabel = Number(s.lectureCount || 0) + (s.lectureCount === 1 ? ' lecture' : ' lectures');
        var qLabel = Number(s.questionCount || 0) + (s.questionCount === 1 ? ' question' : ' questions');

        return (
          '<li>' +
            '<button type="button" class="sub-picker-item' + (isSelected ? ' is-selected' : '') + '" role="option" aria-selected="' + (isSelected ? 'true' : 'false') + '" data-subject-code="' + escapeHtml(s.code) + '">' +
              renderSubjectTile(s, 'sub-picker-icon-tile') +
              '<span class="sub-picker-item-body">' +
                '<span class="sub-picker-item-name" title="' + escapeHtml(s.name) + '">' + escapeHtml(s.name) + '</span>' +
                '<span class="sub-picker-item-top" style="margin-top:2px;">' +
                  '<span class="sub-picker-code">' + escapeHtml(s.code) + '</span>' +
                  '<span class="sub-picker-item-meta">' + escapeHtml(lecLabel + ' · ' + qLabel) + '</span>' +
                '</span>' +
              '</span>' +
              '<svg class="sub-picker-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<polyline points="9 18 15 12 9 6"></polyline>' +
              '</svg>' +
            '</button>' +
          '</li>'
        );
      }).join('');

      pickerListEl.querySelectorAll('.sub-picker-item').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var code = btn.getAttribute('data-subject-code');
          if (code) selectSubject(code);
        });
      });
    }

    /* --- Tab Visibility & Content Switching (Zero Page Reload) --- */
    // Chapter-based Learning is on when the subject opted in AND the user can see at least one chapter.
    function isChapterLearning(detail) {
      var cl = detail && detail.chapterLearning;
      return Boolean(CL && cl && cl.enabled && Array.isArray(cl.chapters) && cl.chapters.length > 0);
    }

    function applyActiveTab() {
      var chapterMode = isChapterLearning(state.currentDetail);
      var allowedTabs = chapterMode
        ? ['overview', 'chapters', 'practice', 'examprep', 'resources']
        : ['lectures', 'practice', 'resources'];
      if (allowedTabs.indexOf(state.activeTab) === -1) {
        state.activeTab = chapterMode ? 'overview' : 'lectures';
      }
      var tab = state.activeTab;

      tabButtons.forEach(function (btn) {
        var btnTab = btn.getAttribute('data-sub-tab');
        var isActive = btnTab === tab;
        btn.hidden = allowedTabs.indexOf(btnTab) === -1;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });

      if (chapterMode) {
        // Overview | Chapters | Practice | Exam Prep | Resources — one panel per tab
        if (panelOverview) panelOverview.hidden = tab !== 'overview';
        if (panelChapters) panelChapters.hidden = tab !== 'chapters';
        if (panelLectures) panelLectures.hidden = true;
        if (panelPractice) panelPractice.hidden = tab !== 'practice';
        if (panelExamPrep) panelExamPrep.hidden = tab !== 'examprep';
        if (panelResources) panelResources.hidden = tab !== 'resources';
      } else {
        if (panelOverview) panelOverview.hidden = true;
        if (panelChapters) panelChapters.hidden = true;
        if (panelExamPrep) panelExamPrep.hidden = true;
        // Default "lectures" tab matches reference screenshot: Lectures + Practice preview + Resources preview.
        // "practice" tab expands full Practice Quizzes view; "resources" tab expands full Resources view.
        if (panelLectures) panelLectures.hidden = tab !== 'lectures';
        if (panelPractice) panelPractice.hidden = tab === 'resources';
        if (panelResources) panelResources.hidden = tab === 'practice';
      }

      if (state.currentDetail) {
        if (chapterMode) {
          if (tab === 'overview') renderOverviewPanel(state.currentDetail);
          if (tab === 'chapters') renderChaptersPanel(state.currentDetail);
          if (tab === 'examprep') renderExamPrepPanel(state.currentDetail);
        } else {
          renderLecturesPanel(state.currentDetail);
        }
        renderPracticePanel(state.currentDetail);
        renderResourcesPanel(state.currentDetail);
      }

      syncUrl();
    }

    /* --- Hero Card Rendering --- */
    function renderHero(detail) {
      var subj = detail.subject;
      var stats = subj.stats || {};

      document.title = subj.name + ' (' + subj.code + ') – Subject Center – 9.5 AI CLUB';

      if (heroIconTile) {
        var resolved = (window.Lib95 && window.Lib95.subjectTheme)
          ? window.Lib95.subjectTheme.resolve(subj)
          : { iconSrc: subj.iconSrc || '/assets/icon/book.png', iconFilter: subj.iconFilter || 'none', gradientFrom: subj.gradientFrom || '#dbeafe', gradientTo: subj.gradientTo || '#bfdbfe' };
        heroIconTile.className = 'subject-icon-tile sub-hero-icon-tile';
        heroIconTile.style.background = 'linear-gradient(135deg, ' + resolved.gradientFrom + ', ' + resolved.gradientTo + ')';
        var heroImgStyles = [];
        if (resolved.iconFilter && resolved.iconFilter !== 'none') heroImgStyles.push('filter:' + resolved.iconFilter);
        if (resolved.iconScale && resolved.iconScale !== 1) heroImgStyles.push('transform:scale(' + resolved.iconScale + ')');
        var heroStyleAttr = heroImgStyles.length ? ' style="' + escapeHtml(heroImgStyles.join(';')) + '"' : '';
        heroIconTile.innerHTML = '<img class="subject-tile-img" src="' + escapeHtml(resolved.iconSrc) + '" alt=""' + heroStyleAttr + ' />';
      }
      if (heroTitle) heroTitle.textContent = subj.name;
      if (heroCode) heroCode.textContent = subj.code;
      if (heroDesc) heroDesc.textContent = subj.description || '';

      if (heroStatLectures) heroStatLectures.textContent = String(stats.lectureCount || 0);
      if (heroStatQuestions) heroStatQuestions.textContent = String(stats.questionCount || 0);
      if (heroStatDocs) heroStatDocs.textContent = String(stats.resourceCount || 0);

      function syncFavUI(isFav) {
        if (!heroFavBtn) return;
        heroFavBtn.classList.toggle('is-favorited', isFav);
        heroFavBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
        var svg = heroFavBtn.querySelector('svg');
        if (svg) svg.setAttribute('fill', isFav ? 'currentColor' : 'none');
        if (heroFavLabel) heroFavLabel.textContent = isFav ? 'Favorited' : 'Add to Favorites';
      }

      syncFavUI(Boolean(subj.favoritedByMe));

      if (heroFavBtn) {
        heroFavBtn.onclick = async function () {
          if (!subj.favoriteTarget) {
            showToast('Favorites are available once this subject is linked to LMS or Practice.');
            return;
          }
          heroFavBtn.disabled = true;
          try {
            var res = await apiRequest(API_FAVORITES, {
              method: 'POST',
              body: subj.favoriteTarget
            });
            var data = await res.json().catch(function () { return {}; });
            if (!res.ok) throw new Error(data.error || 'Could not update favorite status.');
            var nowFav = Boolean(data.favorited);
            subj.favoritedByMe = nowFav;
            var listMatch = state.subjects.find(function (s) { return s.code === subj.code; });
            if (listMatch) listMatch.favoritedByMe = nowFav;
            syncFavUI(nowFav);
            showToast(nowFav ? 'Added ' + subj.code + ' to Favorites.' : 'Removed ' + subj.code + ' from Favorites.');
          } catch (err) {
            if (err && err.kind !== 'auth') {
              showToast(err.message || 'Could not update favorites.');
            }
          } finally {
            heroFavBtn.disabled = false;
          }
        };
      }
    }

    /* --- Panel 1: Lectures (Horizontal Video Cards) --- */
    function renderLecturesPanel(detail) {
      if (!lecturesBody) return;
      var lectures = Array.isArray(detail.lectures) ? detail.lectures : [];
      var subj = detail.subject;

      if (lecturesCountPill) {
        lecturesCountPill.textContent = lectures.length + (lectures.length === 1 ? ' lecture' : ' lectures');
      }

      if (lecturesViewAll) {
        lecturesViewAll.href = subj.courseId
          ? '/pages/lectures/subject.html?id=' + encodeURIComponent(subj.courseId)
          : '/pages/lectures/lectures.html';
      }

      if (lectures.length === 0) {
        lecturesBody.innerHTML =
          '<div class="sub-inline-empty">' +
            '<strong>No video lectures uploaded yet</strong>' +
            '<p>Video lessons for ' + escapeHtml(subj.name) + ' (' + escapeHtml(subj.code) + ') will appear here automatically once published in Admin LMS.</p>' +
          '</div>';
        return;
      }

      var cardsHtml = lectures.map(function (lec) {
        var prog = getLectureProgressLocal(lec.id);
        var watchHref = '/pages/lectures/lecture.html?id=' + encodeURIComponent(lec.id);
        var doneBadge = prog.status === 'completed'
          ? '<span class="sub-video-done-pill">Completed</span>'
          : prog.status === 'in-progress'
            ? '<span class="sub-video-done-pill" style="background:rgba(29,78,216,0.9);">' + prog.percent + '%</span>'
            : '';

        var thumbHtml = lec.thumbnailUrl
          ? '<img src="' + escapeHtml(lec.thumbnailUrl) + '" alt="' + escapeHtml(lec.title) + '" loading="lazy" data-sub-vid-img="1" />' +
            '<div class="sub-video-thumb-fallback" style="display:none;"></div>'
          : '<div class="sub-video-thumb-fallback"></div>';

        return (
          '<a href="' + escapeHtml(watchHref) + '" class="sub-video-card" title="' + escapeHtml(lec.title) + '">' +
            '<div class="sub-video-thumb">' +
              thumbHtml +
              '<span class="sub-video-play-overlay" aria-hidden="true">' +
                '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>' +
              '</span>' +
              doneBadge +
              '<span class="sub-video-duration">' + escapeHtml(formatDurationBadge(lec.durationMin)) + '</span>' +
            '</div>' +
            '<div class="sub-video-info">' +
              '<div class="sub-video-title-row">' +
                '<h4 class="sub-video-title">' + escapeHtml(lec.title) + '</h4>' +
                '<svg class="sub-video-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>' +
              '</div>' +
              '<span class="sub-video-meta">Chapter ' + Number(lec.chapterOrder || 1) + ' · Lecture ' + Number(lec.indexInChapter || 1) + '</span>' +
            '</div>' +
          '</a>'
        );
      }).join('');

      lecturesBody.innerHTML = '<div class="sub-video-strip">' + cardsHtml + '</div>';

      lecturesBody.querySelectorAll('img[data-sub-vid-img]').forEach(function (img) {
        img.addEventListener('error', function () {
          img.style.display = 'none';
          if (img.nextElementSibling) img.nextElementSibling.style.display = 'flex';
        });
      });
    }

    /* --- Panel 2: Practice Quizzes (Compact Strip on Lectures Tab, Full Grid on Practice Tab) --- */
    function renderPracticePanel(detail) {
      if (!practiceBody) return;
      var chapters = Array.isArray(detail.practiceChapters) ? detail.practiceChapters : [];
      var subj = detail.subject;
      var stats = subj.stats || {};
      var isFullTab = state.activeTab === 'practice';

      if (practiceCountPill) {
        var unitLabel = isChapterLearning(detail)
          ? (chapters.length === 1 ? ' practice set' : ' practice sets')
          : (chapters.length === 1 ? ' chapter' : ' chapters');
        practiceCountPill.textContent =
          (isChapterLearning(detail) ? chapters.length : (stats.practiceChapterCount || chapters.length)) +
          unitLabel + ' · ' +
          (stats.questionCount || 0) + ' questions';
      }

      if (practiceViewAll) {
        practiceViewAll.hidden = isFullTab || chapters.length === 0;
      }

      if (practiceToolbar) {
        practiceToolbar.hidden = !isFullTab || chapters.length === 0;
      }

      if (practiceHubLink) {
        practiceHubLink.href = subj.practiceSubjectId
          ? '/pages/practice/practice-subject.html?subject=' + encodeURIComponent(subj.practiceSubjectId)
          : '/pages/practice/practice.html';
      }

      if (chapters.length === 0) {
        practiceBody.innerHTML =
          '<div class="sub-inline-empty">' +
            '<strong>No practice quizzes available yet</strong>' +
            '<p>Practice chapters for ' + escapeHtml(subj.code) + ' will appear automatically when quizzes with this subject code are added.</p>' +
          '</div>';
        return;
      }

      if (!isFullTab) {
        // Compact horizontal strip (4 chapters like reference screenshot)
        var previewChapters = chapters.slice(0, 4);
        practiceBody.innerHTML =
          '<div class="sub-chapter-strip">' +
            previewChapters.map(function (ch) {
              var prog = getQuizProgressLocal(ch.quizId, ch.questionCount);
              var href = prog.status === 'in-progress'
                ? '/pages/practice/practice-quiz.html?quiz=' + encodeURIComponent(ch.quizId)
                : '/pages/practice/practice-quiz-intro.html?quiz=' + encodeURIComponent(ch.quizId);
              var shortLabel = 'Chapter ' + Number(ch.order || 1);

              return (
                '<a href="' + escapeHtml(href) + '" class="sub-chapter-card" title="' + escapeHtml(ch.title) + '">' +
                  '<span class="sub-chapter-icon" aria-hidden="true">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                      '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>' +
                      '<path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>' +
                    '</svg>' +
                  '</span>' +
                  '<span class="sub-chapter-info">' +
                    '<span class="sub-chapter-title">' + escapeHtml(shortLabel) + '</span>' +
                    '<span class="sub-chapter-sub">' + Number(ch.questionCount || 0) + (ch.questionCount === 1 ? ' question' : ' questions') + '</span>' +
                  '</span>' +
                  '<svg class="sub-chapter-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>' +
                '</a>'
              );
            }).join('') +
          '</div>';
        return;
      }

      // Full Practice Quizzes Tab
      var q = stripVietnamese(state.practiceFilter.trim());
      var visible = q
        ? chapters.filter(function (ch) {
            return stripVietnamese(ch.title).indexOf(q) !== -1 || ('chapter ' + ch.order).indexOf(q) !== -1;
          })
        : chapters;

      // Chapter-based Learning: filter quizzes by syllabus chapter
      var chapterMode = isChapterLearning(detail);
      if (practiceChapterWrap) practiceChapterWrap.hidden = !chapterMode;
      if (chapterMode && practiceChapterSelect) {
        var clChapters = detail.chapterLearning.chapters;
        var prevChapter = state.practiceChapter;
        practiceChapterSelect.innerHTML = '<option value="all">All chapters</option>' +
          clChapters.map(function (c) {
            return '<option value="' + c.id + '">Chapter ' + c.order + ' · ' + escapeHtml(c.titleEn) + '</option>';
          }).join('');
        var hasPrev = clChapters.some(function (c) { return String(c.id) === String(prevChapter); });
        practiceChapterSelect.value = hasPrev ? String(prevChapter) : 'all';
        state.practiceChapter = practiceChapterSelect.value;
        if (state.practiceChapter !== 'all') {
          var selectedCh = clChapters.find(function (c) { return String(c.id) === state.practiceChapter; });
          var allowedQuizIds = (selectedCh && selectedCh.quizzes ? selectedCh.quizzes : []).map(function (qz) { return Number(qz.quizId); });
          visible = visible.filter(function (ch) { return allowedQuizIds.indexOf(Number(ch.quizId)) !== -1; });
        }
      }

      if (visible.length === 0) {
        practiceBody.innerHTML =
          '<div class="sub-inline-empty"><strong>No matching chapters</strong><p>Try a different chapter number or keyword.</p></div>';
        return;
      }

      practiceBody.innerHTML =
        '<div class="sub-chapter-grid-full">' +
          visible.map(function (ch) {
            var qCount = Number(ch.questionCount || 0);
            var prog = getQuizProgressLocal(ch.quizId, qCount);
            var badgeHtml = prog.status === 'completed'
              ? '<span class="sub-prac-badge sub-prac-badge--done">Best ' + prog.bestScore + '%</span>'
              : prog.status === 'in-progress'
                ? '<span class="sub-prac-badge sub-prac-badge--prog">In Progress ' + prog.percent + '%</span>'
                : '<span class="sub-prac-badge sub-prac-badge--avail">Available</span>';

            var startHref = prog.status === 'in-progress'
              ? '/pages/practice/practice-quiz.html?quiz=' + encodeURIComponent(ch.quizId)
              : '/pages/practice/practice-quiz-intro.html?quiz=' + encodeURIComponent(ch.quizId);
            var studyHref = '/pages/practice/practice-quiz.html?quiz=' + encodeURIComponent(ch.quizId) + '&mode=study';

            return (
              '<article class="sub-practice-full-card">' +
                '<div class="sub-practice-full-top">' +
                  '<h4 class="sub-practice-full-title">' + escapeHtml(ch.title) + '</h4>' +
                  badgeHtml +
                '</div>' +
                '<div style="font-size:12px;color:#64748b;">' +
                  '<strong style="color:inherit;">' + qCount + '</strong> ' + (qCount === 1 ? 'question' : 'questions') +
                  ' · ' + escapeHtml(formatDurationText(ch.durationMin)) +
                  ' · ' + escapeHtml(ch.difficulty || 'Medium') +
                '</div>' +
                '<div class="sub-practice-full-actions">' +
                  (qCount > 0
                    ? '<a href="' + escapeHtml(startHref) + '" class="sub-btn-primary">' + (prog.status === 'in-progress' ? 'Continue →' : 'Start Practice →') + '</a>' +
                      '<a href="' + escapeHtml(studyHref) + '" class="sub-btn-soft">Study Mode</a>'
                    : '<span style="font-size:12px;color:#64748b;">No questions yet</span>') +
                '</div>' +
              '</article>'
            );
          }).join('') +
        '</div>';
    }

    /* --- Panel 3: Related Resources (Compact 3-Col Strip on Default, Filterable Full Grid on Resources Tab) --- */
    function renderResourcesPanel(detail) {
      if (!resourcesBody) return;
      var allRes = Array.isArray(detail.resources) ? detail.resources : [];
      var subj = detail.subject;
      var isFullTab = state.activeTab === 'resources';

      if (resourcesCountPill) {
        resourcesCountPill.textContent = allRes.length + (allRes.length === 1 ? ' resource' : ' resources');
      }

      if (resourcesViewAll) {
        resourcesViewAll.hidden = isFullTab || allRes.length === 0;
      }

      if (resourcesToolbar) {
        resourcesToolbar.hidden = !isFullTab || allRes.length === 0;
      }

      // Sync file-type dropdown options
      if (resourcesExtSelect) {
        var exts = Array.from(new Set(allRes.map(function (r) { return String(r.extension || '').toUpperCase(); }).filter(Boolean))).sort();
        var prevVal = state.resourceExt;
        resourcesExtSelect.innerHTML = '<option value="all">All File Types</option>' +
          exts.map(function (ext) {
            return '<option value="' + escapeHtml(ext) + '">' + escapeHtml(ext) + '</option>';
          }).join('');
        resourcesExtSelect.value = exts.indexOf(prevVal) !== -1 ? prevVal : 'all';
        state.resourceExt = resourcesExtSelect.value;
      }

      // Chapter filter (subjects with chapter-based learning)
      var clChapters = isChapterLearning(detail) ? (detail.chapterLearning.chapters || []) : [];
      if (resourcesChapterWrap && resourcesChapterSelect) {
        resourcesChapterWrap.hidden = clChapters.length === 0;
        if (clChapters.length) {
          var prevCh = state.resourceChapter;
          resourcesChapterSelect.innerHTML = '<option value="all">All chapters</option>' +
            clChapters.map(function (c) {
              return '<option value="' + Number(c.order) + '">Chapter ' + Number(c.order) + ' · ' + escapeHtml(c.titleEn) + '</option>';
            }).join('');
          resourcesChapterSelect.value = clChapters.some(function (c) { return String(c.order) === String(prevCh); }) ? String(prevCh) : 'all';
        } else {
          resourcesChapterSelect.value = 'all';
        }
        state.resourceChapter = resourcesChapterSelect.value || 'all';
      }

      if (allRes.length === 0) {
        resourcesBody.innerHTML =
          '<div class="sub-inline-empty">' +
            '<strong>No related documents yet</strong>' +
            '<p>Uploaded notes, slides, and files associated with ' + escapeHtml(subj.code) + ' will appear here automatically.</p>' +
          '</div>';
        return;
      }

      var displayList = allRes;
      if (isFullTab) {
        var q = stripVietnamese(state.resourceFilter.trim());
        displayList = allRes.filter(function (r) {
          if (state.resourceExt !== 'all' && String(r.extension || '').toUpperCase() !== state.resourceExt) return false;
          if (state.resourceChapter !== 'all' && String(r.chapterOrder) !== String(state.resourceChapter)) return false;
          if (q) {
            var hay = stripVietnamese((r.title || '') + ' ' + (r.description || '') + ' ' + (r.originalName || ''));
            if (hay.indexOf(q) === -1) return false;
          }
          return true;
        });
      } else {
        displayList = allRes.slice(0, 6);
      }

      if (displayList.length === 0) {
        resourcesBody.innerHTML =
          '<div class="sub-inline-empty"><strong>No matching resources</strong><p>Try clearing your search keyword, chapter or file type filter.</p></div>';
        return;
      }

      resourcesBody.innerHTML =
        '<div class="sub-res-strip">' +
          displayList.map(function (r, idx) {
            var mod = getFileBadgeModifier(r.extension);
            var metaLine = [r.extension || 'FILE', r.sizeLabel || ''].filter(Boolean).join(' · ');

            return (
              '<article class="sub-res-card" data-res-open-idx="' + idx + '" tabindex="0" role="button" aria-label="Open ' + escapeHtml(r.title) + '">' +
                '<span class="sub-file-badge sub-file-badge--' + mod + '" aria-hidden="true">' + escapeHtml(r.extension || 'FILE') + '</span>' +
                '<div class="sub-res-info">' +
                  '<h4 class="sub-res-title" title="' + escapeHtml(r.title) + '">' + escapeHtml(r.title) + '</h4>' +
                  '<span class="sub-res-meta">' + escapeHtml(metaLine) + '</span>' +
                '</div>' +
                '<button type="button" class="sub-res-dl-btn" data-res-dl-idx="' + idx + '" title="Download ' + escapeHtml(r.originalName || r.title) + '" aria-label="Download ' + escapeHtml(r.title) + '">' +
                  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>' +
                    '<polyline points="7 10 12 15 17 10"></polyline>' +
                    '<line x1="12" y1="15" x2="12" y2="3"></line>' +
                  '</svg>' +
                '</button>' +
              '</article>'
            );
          }).join('') +
        '</div>';

      resourcesBody.querySelectorAll('[data-res-open-idx]').forEach(function (card) {
        function handleOpen(e) {
          if (e.target.closest('[data-res-dl-idx]')) return;
          var idx = parseInt(card.getAttribute('data-res-open-idx'), 10);
          if (displayList[idx]) openResourceViewer(displayList[idx]);
        }
        card.addEventListener('click', handleOpen);
        card.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            if (e.target.closest('[data-res-dl-idx]')) return;
            e.preventDefault();
            handleOpen(e);
          }
        });
      });

      resourcesBody.querySelectorAll('[data-res-dl-idx]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var idx = parseInt(btn.getAttribute('data-res-dl-idx'), 10);
          if (displayList[idx]) downloadResource(displayList[idx]);
        });
      });
    }

    /* --- Chapter-based Learning: Overview, Chapters, Exam Prep panels --- */
    function chapterTitleHtml(c) {
      return escapeHtml(c.titleEn) + (c.titleVi ? ' <span class="cl-title-vi">· ' + escapeHtml(c.titleVi) + '</span>' : '');
    }

    // Server-side progress (per account) merged with what this browser remembers
    function chapterProgress(c) {
      var cl = state.currentDetail && state.currentDetail.chapterLearning;
      var server = (cl && cl.progress && cl.progress[c.id]) || null;
      var localVisited = CL.visitedChapters().indexOf(Number(c.id)) !== -1;
      return {
        visited: localVisited || Boolean(server && server.modules && server.modules.length),
        bestScore: server && server.bestScore !== null && server.bestScore !== undefined ? Number(server.bestScore) : null,
        passed: Boolean(server && server.passed),
        attempts: server ? Number(server.attempts || 0) : 0,
        lastVisitedAt: server ? server.lastVisitedAt : null
      };
    }

    function lastChapterFromServer(chaptersList) {
      var best = null;
      chaptersList.forEach(function (c) {
        var p = chapterProgress(c);
        if (p.lastVisitedAt && (!best || new Date(p.lastVisitedAt) > new Date(best.at))) best = { id: c.id, at: p.lastVisitedAt };
      });
      return best ? best.id : null;
    }

    function testChip(p) {
      if (p.bestScore === null) return '';
      return '<span class="cl-progress-chip ' + (p.passed ? 'is-pass' : 'is-fail') + '">Test ' + Math.round(p.bestScore) + '%</span>';
    }

    function computeSubjectProgress(chaptersList) {
      var totalQuizzes = 0;
      var doneQuizzes = 0;
      chaptersList.forEach(function (c) {
        (c.quizzes || []).forEach(function (qz) {
          totalQuizzes++;
          if (CL.quizProgress(qz.quizId, qz.questionCount).status === 'completed') doneQuizzes++;
        });
      });
      var openedChapters = chaptersList.filter(function (c) { return chapterProgress(c).visited; }).length;
      var testable = chaptersList.filter(function (c) { return (c.modules || []).indexOf('chapter_test') !== -1; });
      var passedTests = testable.filter(function (c) { return chapterProgress(c).passed; }).length;
      return { totalQuizzes: totalQuizzes, doneQuizzes: doneQuizzes, openedChapters: openedChapters, testable: testable.length, passedTests: passedTests };
    }

    function renderOverviewPanel(detail) {
      if (!overviewBody) return;
      var subj = detail.subject;
      var cl = detail.chapterLearning;
      var profile = cl.profile || {};
      var chaptersList = cl.chapters || [];
      var lastId = CL.lastChapter(subj.code) || lastChapterFromServer(chaptersList);
      var lastCh = lastId ? chaptersList.find(function (c) { return Number(c.id) === Number(lastId); }) : null;
      var startCh = lastCh || chaptersList[0];
      var prog = computeSubjectProgress(chaptersList);
      var pct = prog.totalQuizzes > 0 ? Math.round((prog.doneQuizzes / prog.totalQuizzes) * 100) : 0;

      if (overviewActions) {
        overviewActions.innerHTML = startCh
          ? '<a class="sub-btn-primary" href="' + escapeHtml(CL.chapterUrl(startCh.id)) + '">' +
              (lastCh ? 'Continue · Chapter ' + Number(lastCh.order) : 'Start learning') + ' →</a>'
          : '';
      }

      function listHtml(items, emptyText) {
        if (!Array.isArray(items) || items.length === 0) return '<p class="cl-muted">' + escapeHtml(emptyText) + '</p>';
        return '<ul class="cl-check-list">' + items.map(function (it) { return '<li>' + CL.renderInline(it) + '</li>'; }).join('') + '</ul>';
      }

      var roadmap = chaptersList.map(function (c) {
        var cp = chapterProgress(c);
        var visited = cp.visited;
        return (
          '<li class="cl-roadmap-item' + (visited ? ' is-visited' : '') + '">' +
            '<span class="cl-roadmap-num">' + Number(c.order) + '</span>' +
            '<a class="cl-roadmap-link" href="' + escapeHtml(CL.chapterUrl(c.id)) + '">' +
              '<span class="cl-roadmap-title">' + chapterTitleHtml(c) + '</span>' +
              '<span class="cl-roadmap-meta">' +
                (c.counts.topics ? c.counts.topics + ' topics · ' : '') +
                c.counts.questions + ' questions' +
                CL.statusBadge(c.status) + testChip(cp) +
              '</span>' +
            '</a>' +
          '</li>'
        );
      }).join('');

      overviewBody.innerHTML =
        '<div class="cl-overview-grid">' +
          '<div class="cl-overview-main">' +
            (profile.overviewMd ? '<div class="cl-md">' + CL.renderMarkdown(profile.overviewMd) + '</div>' : '') +
            '<div class="cl-overview-cols">' +
              '<div class="cl-card"><h4 class="cl-card-title">Learning goals · Mục tiêu</h4>' + listHtml(profile.objectives, 'Chưa cập nhật mục tiêu môn học.') + '</div>' +
              '<div class="cl-card"><h4 class="cl-card-title">Prerequisites · Kiến thức cần có</h4>' + listHtml(profile.prerequisites, 'Chưa cập nhật kiến thức cần có.') + '</div>' +
            '</div>' +
          '</div>' +
          '<aside class="cl-card cl-progress-card">' +
            '<h4 class="cl-card-title">Your progress · Tiến độ</h4>' +
            '<div class="cl-progress-big">' + pct + '%</div>' +
            '<div class="cl-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
            '<p class="cl-muted">' + prog.doneQuizzes + '/' + prog.totalQuizzes + ' practice sets completed · ' + prog.openedChapters + '/' + chaptersList.length + ' chapters opened' +
              (prog.testable ? ' · ' + prog.passedTests + '/' + prog.testable + ' chapter tests passed' : '') + '</p>' +
            '<p class="cl-muted cl-small">Chương đã học và điểm kiểm tra chương được lưu theo tài khoản; tiến độ bộ đề luyện tập lưu trên trình duyệt này.</p>' +
            (startCh ? '<a class="sub-btn-primary cl-block-btn" href="' + escapeHtml(CL.chapterUrl(startCh.id)) + '">' + (lastCh ? 'Continue Chapter ' + Number(lastCh.order) : 'Start with Chapter ' + Number(startCh.order)) + ' →</a>' : '') +
          '</aside>' +
        '</div>' +
        '<div class="cl-card">' +
          '<h4 class="cl-card-title">Roadmap · Lộ trình ' + chaptersList.length + ' chương</h4>' +
          '<ol class="cl-roadmap">' + roadmap + '</ol>' +
        '</div>';

      CL.typeset(overviewBody);
    }

    function contentStateBadge(state) {
      if (state === 'ready') return '<span class="cl-state cl-state--ready">Lessons ready</span>';
      if (state === 'practice_only') return '<span class="cl-state cl-state--practice">Practice only</span>';
      return '<span class="cl-state cl-state--empty">In preparation</span>';
    }

    function renderChaptersPanel(detail) {
      if (!chaptersBody) return;
      var chaptersList = detail.chapterLearning.chapters || [];
      if (chaptersCountPill) chaptersCountPill.textContent = chaptersList.length + (chaptersList.length === 1 ? ' chapter' : ' chapters');

      chaptersBody.innerHTML =
        '<div class="cl-chapter-grid">' +
          chaptersList.map(function (c) {
            var n = c.counts || {};
            var meta = [];
            if (n.topics) meta.push(n.topics + (n.topics === 1 ? ' lesson' : ' lessons'));
            meta.push(n.questions + ' questions');
            if (n.examples) meta.push(n.examples + ' worked examples');
            if (n.videos) meta.push(n.videos + ' videos');
            var cp = chapterProgress(c);
            return (
              '<a class="cl-chapter-card' + (cp.visited ? ' is-visited' : '') + '" href="' + escapeHtml(CL.chapterUrl(c.id)) + '">' +
                '<div class="cl-chapter-card-top">' +
                  '<span class="cl-chapter-num">Chapter ' + Number(c.order) + '</span>' +
                  '<span class="cl-chapter-badges">' + CL.statusBadge(c.status) + contentStateBadge(c.contentState) + testChip(cp) + '</span>' +
                '</div>' +
                '<h4 class="cl-chapter-title">' + escapeHtml(c.titleEn) + '</h4>' +
                (c.titleVi ? '<p class="cl-chapter-title-vi">' + escapeHtml(c.titleVi) + '</p>' : '') +
                (c.summary ? '<p class="cl-chapter-summary">' + escapeHtml(c.summary) + '</p>' : '') +
                '<span class="cl-chapter-meta">' + escapeHtml(meta.join(' · ')) + '</span>' +
              '</a>'
            );
          }).join('') +
        '</div>';
    }

    function renderExamPrepPanel(detail) {
      if (!examPrepBody) return;
      var subj = detail.subject;
      var cl = detail.chapterLearning;
      var profile = cl.profile || {};
      var formulas = cl.formulas || [];

      var formulaHtml;
      if (formulas.length === 0) {
        formulaHtml = '<div class="sub-inline-empty"><strong>No formulas yet</strong><p>Công thức sẽ xuất hiện ở đây khi các chương có Cheat Sheet được duyệt.</p></div>';
      } else {
        var groups = [];
        var byChapter = {};
        formulas.forEach(function (f) {
          if (!byChapter[f.chapterId]) {
            byChapter[f.chapterId] = { chapterId: f.chapterId, order: f.chapterOrder, title: f.chapterTitleEn, items: [] };
            groups.push(byChapter[f.chapterId]);
          }
          byChapter[f.chapterId].items.push(f);
        });
        formulaHtml = groups.map(function (g) {
          return (
            '<div class="cl-exam-group">' +
              '<div class="cl-exam-group-head">' +
                '<h5>Chapter ' + Number(g.order) + ' · ' + escapeHtml(g.title) + '</h5>' +
                '<a class="sub-btn-soft" href="' + escapeHtml(CL.chapterUrl(g.chapterId, 'cheatsheet')) + '">Open cheat sheet →</a>' +
              '</div>' +
              '<div class="cl-formula-mini-grid">' +
                g.items.map(function (f) {
                  return '<div class="cl-formula-mini">' +
                    '<span class="cl-formula-mini-name">' + escapeHtml(f.data.name) + CL.statusBadge(f.status) + '</span>' +
                    '<div class="cl-formula-math">' + escapeHtml('\\[' + f.data.latex + '\\]') + '</div>' +
                  '</div>';
                }).join('') +
              '</div>' +
            '</div>'
          );
        }).join('');
      }

      var mockHref = subj.practiceSubjectId
        ? '/pages/practice/practice-subject.html?subject=' + encodeURIComponent(subj.practiceSubjectId) + '#mock-exam'
        : '/pages/practice/practice.html';

      var testable = (cl.chapters || []).filter(function (c) { return (c.modules || []).indexOf('chapter_test') !== -1; });
      var readinessHtml = '';
      if (testable.length) {
        var passedCount = testable.filter(function (c) { return chapterProgress(c).passed; }).length;
        readinessHtml =
          '<div class="cl-card">' +
            '<h4 class="cl-card-title">Readiness · Mức sẵn sàng theo chương (' + passedCount + '/' + testable.length + ' chapter tests passed)</h4>' +
            '<p class="cl-muted">Điểm cao nhất của bài kiểm tra từng chương. Ôn lại những chương chưa đạt trước khi làm đề thi thử.</p>' +
            '<ul class="cl-readiness">' + testable.map(function (c) {
              var p = chapterProgress(c);
              var pct = p.bestScore === null ? 0 : Math.round(p.bestScore);
              return '<li>' +
                '<span>Chapter ' + Number(c.order) + ' · ' + escapeHtml(c.titleEn) + ' ' + (p.bestScore === null ? '<span class="cl-progress-chip">Not taken</span>' : testChip(p)) + '</span>' +
                '<span class="cl-test-bk-bar"><i style="width:' + pct + '%"></i></span>' +
                '<a class="sub-btn-soft" href="' + escapeHtml(CL.chapterUrl(c.id, 'chapter_test')) + '">' + (p.bestScore === null ? 'Take test →' : (p.passed ? 'Retake' : 'Try again') + ' →') + '</a>' +
              '</li>';
            }).join('') + '</ul>' +
          '</div>';
      }

      examPrepBody.innerHTML =
        readinessHtml +
        '<div class="cl-card">' +
          '<h4 class="cl-card-title">Formula review · Ôn công thức toàn môn</h4>' +
          formulaHtml +
        '</div>' +
        '<div class="cl-overview-cols">' +
          '<div class="cl-card">' +
            '<h4 class="cl-card-title">Mock exam · Thi thử</h4>' +
            '<p class="cl-muted">Làm đề tổng hợp có tính giờ từ ngân hàng câu hỏi của môn, xem đáp án và lời giải sau khi nộp.</p>' +
            '<div class="cl-actions"><a class="sub-btn-primary" href="' + escapeHtml(mockHref) + '">Open mock exam →</a>' +
            '<button type="button" class="sub-btn-soft" data-cl-goto-tab="practice">Practice by chapter</button></div>' +
          '</div>' +
          '<div class="cl-card">' +
            '<h4 class="cl-card-title">Exam format · Cấu trúc thi</h4>' +
            (profile.examInfoVerified && profile.examInfoMd
              ? '<div class="cl-md">' + CL.renderMarkdown(profile.examInfoMd) + '</div>'
              : '<p class="cl-muted">Cấu trúc đề FE/PE chưa được Ban Học thuật xác minh nên chưa hiển thị ở đây.</p>') +
          '</div>' +
        '</div>';

      examPrepBody.querySelectorAll('[data-cl-goto-tab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.activeTab = btn.getAttribute('data-cl-goto-tab');
          applyActiveTab();
        });
      });

      CL.typeset(examPrepBody);
    }

    /* --- Select Subject & Fetch Detail --- */
    async function selectSubject(code, forceRefresh) {
      state.selectedCode = code;
      state.practiceFilter = '';
      state.practiceChapter = 'all';
      state.resourceFilter = '';
      state.resourceExt = 'all';
      state.resourceChapter = 'all';
      if (practiceSearchInput) practiceSearchInput.value = '';
      if (resourcesSearchInput) resourcesSearchInput.value = '';

      renderPickerList();
      syncUrl();
      hideBanner();

      var cacheKey = String(code).toUpperCase();
      if (!forceRefresh && state.detailCache[cacheKey]) {
        state.currentDetail = state.detailCache[cacheKey];
        renderHero(state.currentDetail);
        applyActiveTab();
        return;
      }

      // Lightweight loading feedback on hero & panels while fetching
      var summary = state.subjects.find(function (s) { return s.code.toUpperCase() === cacheKey; });
      if (summary) {
        if (heroTitle) heroTitle.textContent = summary.name;
        if (heroCode) heroCode.textContent = summary.code;
        if (heroDesc) heroDesc.textContent = summary.description || '';
        if (heroStatLectures) heroStatLectures.textContent = String(summary.lectureCount || 0);
        if (heroStatQuestions) heroStatQuestions.textContent = String(summary.questionCount || 0);
        if (heroStatDocs) heroStatDocs.textContent = String(summary.resourceCount || 0);
      }

      if (state.detailController) {
        try { state.detailController.abort(); } catch (e) {}
      }
      state.detailController = typeof AbortController !== 'undefined' ? new AbortController() : null;

      try {
        var res = await apiRequest(API_SUBJECTS + '/' + encodeURIComponent(code), {
          signal: state.detailController ? state.detailController.signal : undefined
        });

        if (res.status === 404) {
          var err404 = await res.json().catch(function () { return {}; });
          showBanner('empty', 'Subject Unavailable', err404.error || 'This subject is not currently available.', false);
          return;
        }
        if (!res.ok) {
          console.error('[Subjects][Diagnostics] Detail fetch failed:', res.status, code);
          showBanner('error', 'Failed to load subject details', 'The server returned HTTP ' + res.status + '. Please try again.', true);
          return;
        }

        var detail = await res.json();
        state.detailCache[cacheKey] = detail;
        state.currentDetail = detail;

        hideBanner();
        renderHero(detail);
        applyActiveTab();
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.kind === 'auth')) return;
        console.error('[Subjects][Diagnostics] Error loading subject detail:', err);
        if (err && err.kind === 'permission') {
          showBanner('error', 'Access Restricted', err.message || 'You do not have permission to view this subject.', false);
        } else {
          showBanner('error', 'Connection Error', 'Could not load subject details. Please check your connection and try again.', true);
        }
      }
    }

    /* --- Initial Subject Catalog Fetch --- */
    async function loadAllSubjects() {
      hideBanner();
      try {
        var res = await apiRequest(API_SUBJECTS);
        if (!res.ok) {
          var errPayload = await res.json().catch(function () { return null; });
          console.error('[Subjects][Diagnostics] GET /api/subjects failed:', {
            status: res.status,
            statusText: res.statusText,
            payload: errPayload
          });
          if (res.status === 404) {
            showBanner(
              'error',
              'Subject Center API Endpoint Not Found (404)',
              'The backend server does not have /api/subjects active yet. If you recently updated the code, please restart the backend server and click Retry.',
              true
            );
          } else {
            showBanner(
              'error',
              'Server Error (' + res.status + ')',
              (errPayload && errPayload.error) || 'An unexpected backend error occurred while retrieving subjects.',
              true
            );
          }
          if (pickerListEl) pickerListEl.innerHTML = '';
          return;
        }

        var data = await res.json();
        if (!data || !Array.isArray(data.subjects)) {
          console.error('[Subjects][Diagnostics] Unexpected API response shape:', data);
          showBanner('error', 'Invalid Server Response', 'The subject list payload format was unexpected. Please retry.', true);
          return;
        }

        state.subjects = data.subjects;
        renderPickerList();

        // Distinguish legitimate empty DB from an error!
        if (state.subjects.length === 0) {
          showBanner(
            'empty',
            'No Subjects Available Yet',
            'There are currently no published courses or practice quizzes in the database. Subjects will appear here automatically as soon as quizzes or courses are added.',
            false
          );
          return;
        }

        // Resolve initial subject: honor ?id= if valid, else select first subject
        var initial = null;
        if (state.selectedCode) {
          var targetUpper = state.selectedCode.toUpperCase();
          initial = state.subjects.find(function (s) {
            return s.code.toUpperCase() === targetUpper || String(s.courseId || '') === state.selectedCode;
          });
        }
        if (!initial) {
          initial = state.subjects[0];
        }

        await selectSubject(initial.code, true);
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.kind === 'auth')) return;
        console.error('[Subjects][Diagnostics] Failed to load subjects:', err);
        if (pickerListEl) pickerListEl.innerHTML = '';
        if (err && err.kind === 'permission') {
          showBanner('error', 'Access Restricted', err.message || 'You do not have permission to view subjects.', false);
        } else if (err && err.kind === 'network') {
          showBanner('error', 'Network Connection Error', 'Could not reach the server. Please check that the server is running and try again.', true);
        } else {
          showBanner('error', 'Could Not Load Subjects', 'An unexpected error occurred while loading Subject Center. Please try again.', true);
        }
      }
    }

    /* --- Event Listeners --- */
    if (pickerSearchInput) {
      pickerSearchInput.addEventListener('input', function () {
        state.searchQuery = pickerSearchInput.value || '';
        if (pickerSearchClear) pickerSearchClear.hidden = !state.searchQuery.trim();
        renderPickerList();
      });
    }

    function resetPickerSearch() {
      state.searchQuery = '';
      if (pickerSearchInput) pickerSearchInput.value = '';
      if (pickerSearchClear) pickerSearchClear.hidden = true;
      renderPickerList();
    }

    if (pickerSearchClear) pickerSearchClear.addEventListener('click', resetPickerSearch);
    if (pickerClearBtn) pickerClearBtn.addEventListener('click', resetPickerSearch);

    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-sub-tab');
        if (nextTab && nextTab !== state.activeTab) {
          state.activeTab = nextTab;
          applyActiveTab();
        }
      });
    });

    if (practiceViewAll) {
      practiceViewAll.addEventListener('click', function () {
        state.activeTab = 'practice';
        applyActiveTab();
      });
    }

    if (resourcesViewAll) {
      resourcesViewAll.addEventListener('click', function () {
        state.activeTab = 'resources';
        applyActiveTab();
      });
    }

    if (practiceSearchInput) {
      practiceSearchInput.addEventListener('input', function () {
        state.practiceFilter = practiceSearchInput.value || '';
        if (state.currentDetail) renderPracticePanel(state.currentDetail);
      });
    }

    if (practiceChapterSelect) {
      practiceChapterSelect.addEventListener('change', function () {
        state.practiceChapter = practiceChapterSelect.value || 'all';
        if (state.currentDetail) renderPracticePanel(state.currentDetail);
      });
    }

    if (resourcesSearchInput) {
      resourcesSearchInput.addEventListener('input', function () {
        state.resourceFilter = resourcesSearchInput.value || '';
        if (state.currentDetail) renderResourcesPanel(state.currentDetail);
      });
    }

    if (resourcesChapterSelect) {
      resourcesChapterSelect.addEventListener('change', function () {
        state.resourceChapter = resourcesChapterSelect.value || 'all';
        if (state.currentDetail) renderResourcesPanel(state.currentDetail);
      });
    }

    if (resourcesExtSelect) {
      resourcesExtSelect.addEventListener('change', function () {
        state.resourceExt = resourcesExtSelect.value || 'all';
        if (state.currentDetail) renderResourcesPanel(state.currentDetail);
      });
    }

    if (statusRetryBtn) {
      statusRetryBtn.addEventListener('click', function () {
        state.detailCache = {};
        loadAllSubjects();
      });
    }

    loadAllSubjects();
  }

  window.Lib95.subjects.init = initSubjectCenter;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSubjectCenter);
  } else {
    initSubjectCenter();
  }
})();
