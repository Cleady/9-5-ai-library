/**
 * =====================================================================
 * admin-lms.js — Quản lý LMS (Courses, Lectures, Materials, Overview)
 * =====================================================================
 * Dành riêng cho Owner, Admin và Staff.
 * Cho phép tạo môn học, tải lên video, soạn Overview (Feynman & KaTeX),
 * và đính kèm tài liệu học tập kết nối trực tiếp với Backend API.
 * =====================================================================
 */
document.addEventListener('DOMContentLoaded', function () {
  'use strict';

  // 1. KIỂM TRA QUYỀN
  var token = localStorage.getItem('token');
  var userStr = localStorage.getItem('user');
  var currentUser = null;
  try {
    currentUser = JSON.parse(userStr);
  } catch (e) {}

  if (!currentUser || !['owner', 'admin', 'staff'].includes(currentUser.role)) {
    // Member không có quyền quản lý
    return;
  }

  // Helper Headers với Authorization
  function getHeaders() {
    return {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (token || '')
    };
  }

  // State
  var allCourses = [];
  var selectedCourseId = null;
  var currentLectures = [];
  var localVideos = [];
  var currentResources = [];
  var isEditingLecture = false;

  // DOM Elements - Courses
  var courseTbody = document.getElementById('lms-course-tbody');
  var courseSearchInput = document.getElementById('lms-course-search');
  var courseCountBadge = document.getElementById('lms-course-count-badge');
  var btnOpenCreateCourse = document.getElementById('lms-btn-open-create-course');
  var btnSyncCourses = document.getElementById('lms-btn-sync-courses');

  // Modal Course Elements
  var modalCourse = document.getElementById('modal-course');
  var modalCourseTitle = document.getElementById('modal-course-title');
  var modalCourseForm = document.getElementById('modal-course-form');
  var modalCourseClose = document.getElementById('modal-course-close');
  var modalCourseCancel = document.getElementById('modal-course-btn-cancel');
  var modalCourseSave = document.getElementById('modal-course-btn-save');
  var inputCourseId = document.getElementById('modal-course-id');
  var inputCourseIcon = document.getElementById('modal-course-icon');
  var inputCourseCode = document.getElementById('modal-course-code');
  var inputCourseTerm = document.getElementById('modal-course-term');
  var inputCourseStatus = document.getElementById('modal-course-status');
  var inputCourseTitle = document.getElementById('modal-course-title-input');
  var inputCourseDesc = document.getElementById('modal-course-desc');
  var inputCourseGradFrom = document.getElementById('modal-course-grad-from');
  var inputCourseGradTo = document.getElementById('modal-course-grad-to');
  var iconPickerGrid = document.getElementById('modal-course-icon-grid');
  var colorPresetsRow = document.getElementById('modal-course-color-presets');
  var previewTileEl = document.getElementById('modal-course-preview-tile');
  var previewCodeEl = document.getElementById('modal-course-preview-code');
  var previewTermEl = document.getElementById('modal-course-preview-term');
  var previewStatusEl = document.getElementById('modal-course-preview-status');
  var previewTitleEl = document.getElementById('modal-course-preview-title');

  // DOM Elements - Lectures & Editor
  var selectCourseFilter = document.getElementById('lms-course-filter-select');
  var currentCourseLabel = document.getElementById('lms-current-course-label');
  var lectureListEl = document.getElementById('lms-lecture-list');
  var btnNewLectureForCourse = document.getElementById('lms-btn-new-lecture-for-course');

  var editorTitle = document.getElementById('lms-editor-title');
  var editorSub = document.getElementById('lms-editor-sub');
  var btnResetForm = document.getElementById('lms-btn-reset-form');
  var btnCancelEdit = document.getElementById('lms-btn-cancel-edit');
  var btnSaveLecture = document.getElementById('lms-btn-save-lecture');

  var inputLecId = document.getElementById('lms-lec-id');
  var selectLecCourse = document.getElementById('lms-lec-course-select');
  var inputLecOrder = document.getElementById('lms-lec-order');
  var inputLecTitle = document.getElementById('lms-lec-title');
  var inputLecDuration = document.getElementById('lms-lec-duration');
  var durationAutoBadge = document.getElementById('lms-duration-auto-badge');
  var durationText = document.getElementById('lms-duration-text');
  var inputLecVideoUrl = document.getElementById('lms-lec-video-url');
  var selectLecVideoDetected = document.getElementById('lms-lec-video-detected');
  var inputLecDesc = document.getElementById('lms-lec-desc');
  var inputLecTakeaways = document.getElementById('lms-lec-takeaways');
  var inputLecOverview = document.getElementById('lms-lec-overview');
  var previewLecOverview = document.getElementById('lms-lec-overview-preview');
  var btnFeynmanTemplate = document.getElementById('lms-btn-feynman-template');
  var btnPreviewOverview = document.getElementById('lms-btn-preview-overview');
  var resourcesContainer = document.getElementById('lms-lec-resources-container');
  var btnAddResource = document.getElementById('lms-btn-add-resource');

  // Video Upload Elements
  var videoUploadArea = document.getElementById('lms-video-upload-area');
  var videoFileInput = document.getElementById('lms-video-file-input');
  var videoEmptyState = document.getElementById('lms-video-upload-empty');
  var videoSelectedState = document.getElementById('lms-video-upload-selected');
  var videoDisplayName = document.getElementById('lms-video-display-name');
  var videoDisplaySize = document.getElementById('lms-video-display-size');
  var videoDisplayDur = document.getElementById('lms-video-display-dur');
  var videoProgress = document.getElementById('lms-video-upload-progress');
  var uploadPercentText = document.getElementById('lms-upload-percent-text');
  var uploadPercentBar = document.getElementById('lms-upload-percent-bar');
  var btnChangeVideo = document.getElementById('lms-btn-change-video');
  var btnRemoveVideo = document.getElementById('lms-btn-remove-video');
  var videoPreview = document.getElementById('lms-video-preview');

  // Video Source Tabs & YouTube Elements
  var inputLecVideoSource = document.getElementById('lms-lec-video-source');
  var inputLecYoutubeId = document.getElementById('lms-lec-youtube-id');
  var tabSourceFile = document.getElementById('lms-tab-source-file');
  var tabSourceLocal = document.getElementById('lms-tab-source-local');
  var tabSourceYoutube = document.getElementById('lms-tab-source-youtube');
  var panelSourceFile = document.getElementById('lms-source-panel-file');
  var panelSourceLocal = document.getElementById('lms-source-panel-local');
  var panelSourceYoutube = document.getElementById('lms-source-panel-youtube');
  var inputYtUrl = document.getElementById('lms-lec-youtube-url');
  var btnCheckYt = document.getElementById('lms-btn-check-youtube');
  var ytStatusContainer = document.getElementById('lms-yt-status-container');
  var ytPreviewCard = document.getElementById('lms-yt-preview-card');
  var ytPreviewThumb = document.getElementById('lms-yt-preview-thumb');
  var ytPreviewTitle = document.getElementById('lms-yt-preview-title');
  var ytPreviewAuthor = document.getElementById('lms-yt-preview-author');
  var ytPreviewLink = document.getElementById('lms-yt-preview-link');
  var btnApplyYtTitle = document.getElementById('lms-btn-apply-yt-title');
  var currentVideoSource = 'file'; // 'file' | 'local' | 'youtube'
  var ytDebounceTimer = null;
  var currentYtTitle = '';

  // Mẫu bài giảng Feynman chuẩn có KaTeX
  var FEYNMAN_TEMPLATE = `<div class="lec-feynman-container">
  <div class="lec-feynman-banner">
    <div class="lec-feynman-tag"><span class="lec-tag-icon">⚡</span> FEYNMAN METHOD · CORE CONCEPTS</div>
    <h2 class="lec-feynman-headline">LECTURE: [CHAPTER / TOPIC TITLE]</h2>
    <p class="lec-feynman-desc">Brief overview of learning objectives: fundamental principles, mathematical formulas, and practical applications.</p>
  </div>

  <!-- SECTION 1 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">1</span>
      <div>
        <h3 class="lec-section-title">Foundational Concept</h3>
        <p class="lec-section-subtitle">Core idea explained clearly and intuitively</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-concept-box">
        <h4>💡 Key Concept</h4>
        <p>Explain the concept intuitively. Write math expressions using $ or $$ delimiters:</p>
      </div>
      <div class="lec-formula-card">
        <span class="lec-formula-label">General Formula:</span>
        <div class="lec-math-display">
          $$N = \\sum_{i=-\\infty}^{+\\infty} a_i \\times r^i$$
        </div>
      </div>
    </div>
  </section>

  <!-- SECTION 2 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">2</span>
      <div>
        <h3 class="lec-section-title">Step-by-Step Procedure &amp; Algorithm</h3>
        <p class="lec-section-subtitle">How to apply the method to solve problems</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-algorithm-grid">
        <div class="lec-algo-card">
          <h4>Step 1: Repeated Division</h4>
          <ol>
            <li>Repeatedly divide by radix $r$.</li>
            <li>Record the remainder at each iteration.</li>
            <li><strong>Read result:</strong> From bottom to top.</li>
          </ol>
        </div>
        <div class="lec-algo-card">
          <h4>Step 2: Group Bits</h4>
          <ol>
            <li>Group every 4 binary bits into 1 hexadecimal digit.</li>
            <li>Map each group using the conversion table.</li>
          </ol>
        </div>
      </div>
    </div>
  </section>
</div>`;

  // Toast thông báo
  function showToast(msg, type) {
    var toast = document.createElement('div');
    toast.style.position = 'fixed';
    toast.style.bottom = '24px';
    toast.style.right = '24px';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '10px';
    toast.style.color = '#fff';
    toast.style.fontWeight = '600';
    toast.style.fontSize = '14px';
    toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.18)';
    toast.style.zIndex = '99999';
    toast.style.transition = 'all .3s ease';
    toast.style.background = type === 'error' ? '#ef4444' : '#10b981';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(function () { toast.remove(); }, 300);
    }, 2800);
  }

  // =====================================================================
  // 2. KHÓA HỌC (COURSES) — ĐỒNG BỘ ICON & PRESET MÀU CHUẨN
  // =====================================================================
  function getThemeApi() {
    return (window.Lib95 && window.Lib95.subjectTheme) || null;
  }

  function renderAdminCourseTile(c, size, imgSize) {
    var api = getThemeApi();
    if (api && api.renderTileHtml) {
      return api.renderTileHtml(c, { size: size || 40, imgSize: imgSize || 29, radius: 10 });
    }
    var grad = 'linear-gradient(135deg, ' + (c.gradient_from || '#dbeafe') + ', ' + (c.gradient_to || '#bfdbfe') + ')';
    var tilePx = size || 40;
    var imgPx = imgSize || 29;
    return '<span class="subject-icon-tile" style="display:inline-flex;align-items:center;justify-content:center;line-height:0;width:' + tilePx + 'px;height:' + tilePx + 'px;border-radius:10px;background:' + grad + ';"><img class="subject-tile-img" src="/assets/icon/book.png" alt="" style="display:block;object-fit:contain;object-position:center;width:' + imgPx + 'px;height:' + imgPx + 'px;" /></span>';
  }

  function formatStatusBadge(status) {
    var st = String(status || 'active').toLowerCase();
    if (st === 'draft') return '<span class="status draft">Draft</span>';
    if (st === 'hidden') return '<span class="status hidden-status">Hidden</span>';
    return '<span class="status active">Active</span>';
  }

  function loadCourses() {
    fetch('/api/lms/courses?includeAll=1', { headers: getHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.success && Array.isArray(data.courses)) {
          allCourses = data.courses;
          renderCourses(allCourses);
          populateCourseSelects(allCourses);

          if (!selectedCourseId && allCourses.length > 0) {
            selectCourse(allCourses[0].id);
          } else if (selectedCourseId) {
            loadLectures(selectedCourseId);
          }
        }
      })
      .catch(function (err) {
        console.error('Failed to load courses:', err);
        if (courseTbody) {
          courseTbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:red;">Server connection error while loading courses</td></tr>';
        }
      });
  }

  if (btnSyncCourses) {
    btnSyncCourses.addEventListener('click', function () {
      btnSyncCourses.disabled = true;
      var oldText = btnSyncCourses.textContent;
      btnSyncCourses.textContent = '⏳ Syncing...';

      fetch('/api/lms/courses/sync', {
        method: 'POST',
        headers: getHeaders()
      })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data.success) {
            showToast(data.message || 'Subjects synced successfully!');
            loadCourses();
          } else {
            showToast(data.error || 'Unable to sync subjects', 'error');
          }
        })
        .catch(function (err) {
          console.error(err);
          showToast('Connection error while syncing subjects', 'error');
        })
        .finally(function () {
          btnSyncCourses.disabled = false;
          btnSyncCourses.textContent = oldText;
        });
    });
  }

  function renderCourses(courses) {
    if (!courseTbody) return;
    if (courses.length === 0) {
      courseTbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 24px;">No courses found. Click "🔄 Sync Subjects" or "+ Add Course"!</td></tr>';
      if (courseCountBadge) courseCountBadge.textContent = '0 courses';
      return;
    }

    if (courseCountBadge) courseCountBadge.textContent = courses.length + (courses.length === 1 ? ' course' : ' courses');

    var html = '';
    courses.forEach(function (c) {
      var isCurrent = selectedCourseId === c.id;
      var lecCount = Number(c.lecture_count) || 0;
      var quizCount = Number(c.quiz_count) || 0;
      var questionCount = Number(c.question_count) || 0;
      var resCount = Number(c.resource_count) || 0;

      html +=
        '<tr style="' + (isCurrent ? 'background: rgba(29, 78, 216, 0.05);' : '') + '">' +
          '<td>' +
            '<div style="display: flex; align-items: center; gap: 11px;">' +
              renderAdminCourseTile(c, 40, 29) +
              '<span class="lms-course-code" style="font-weight: 700; font-size: 13.5px; letter-spacing: -0.1px;">' + c.code + '</span>' +
            '</div>' +
          '</td>' +
          '<td>' +
            '<strong>' + c.title + '</strong>' +
            (c.description ? '<small class="lms-course-desc">' + (c.description.length > 65 ? c.description.substring(0, 65) + '...' : c.description) + '</small>' : '') +
          '</td>' +
          '<td><span class="tag">' + (c.term || 'Term 2') + '</span></td>' +
          '<td>' +
            '<div class="lms-stat-pills">' +
              '<span class="lms-stat-pill" title="Number of video lectures"><strong>' + lecCount + '</strong> ' + (lecCount === 1 ? 'Lecture' : 'Lectures') + '</span>' +
              '<span class="lms-stat-pill" title="' + questionCount + ' practice questions"><strong>' + quizCount + '</strong> ' + (quizCount === 1 ? 'Quiz' : 'Quizzes') + '</span>' +
              '<span class="lms-stat-pill" title="Linked learning resources"><strong>' + resCount + '</strong> ' + (resCount === 1 ? 'Resource' : 'Resources') + '</span>' +
            '</div>' +
          '</td>' +
          '<td>' + formatStatusBadge(c.status) + '</td>' +
          '<td style="text-align: right;">' +
            '<div style="display: inline-flex; gap: 6px;">' +
              '<button type="button" class="mini-select lms-action-view" data-id="' + c.id + '" title="View lecture list" style="cursor: pointer; background: rgba(29,78,216,0.08); color: var(--color-primary); font-weight: 600;">📖 Lectures</button>' +
              '<button type="button" class="mini-select lms-action-edit" data-id="' + c.id + '" title="Edit course" style="cursor: pointer;">✏️</button>' +
              '<button type="button" class="mini-select lms-action-del" data-id="' + c.id + '" title="Delete course" style="cursor: pointer; color: #ef4444;">🗑️</button>' +
            '</div>' +
          '</td>' +
        '</tr>';
    });

    courseTbody.innerHTML = html;

    courseTbody.querySelectorAll('.lms-action-view').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectCourse(parseInt(btn.getAttribute('data-id'), 10));
      });
    });

    courseTbody.querySelectorAll('.lms-action-edit').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openEditCourseModal(parseInt(btn.getAttribute('data-id'), 10));
      });
    });

    courseTbody.querySelectorAll('.lms-action-del').forEach(function (btn) {
      btn.addEventListener('click', function () {
        deleteCourse(parseInt(btn.getAttribute('data-id'), 10));
      });
    });
  }

  function populateCourseSelects(courses) {
    var opts = '';
    courses.forEach(function (c) {
      opts += '<option value="' + c.id + '">' + c.code + ' – ' + c.title + '</option>';
    });

    if (selectCourseFilter) selectCourseFilter.innerHTML = opts;
    if (selectLecCourse) selectLecCourse.innerHTML = opts;

    if (selectedCourseId) {
      if (selectCourseFilter) selectCourseFilter.value = selectedCourseId;
      if (selectLecCourse) selectLecCourse.value = selectedCourseId;
    }
  }

  function selectCourse(courseId) {
    selectedCourseId = courseId;
    var course = allCourses.find(function (c) { return c.id === courseId; });
    if (course) {
      if (currentCourseLabel) currentCourseLabel.textContent = 'Viewing: ' + course.code + ' – ' + course.title;
      if (selectCourseFilter) selectCourseFilter.value = courseId;
      if (selectLecCourse) selectLecCourse.value = courseId;
    }
    renderCourses(allCourses);
    loadLectures(courseId);
    resetLectureForm();
  }

  if (selectCourseFilter) {
    selectCourseFilter.addEventListener('change', function () {
      selectCourse(parseInt(selectCourseFilter.value, 10));
    });
  }

  // Tìm kiếm môn học
  if (courseSearchInput) {
    courseSearchInput.addEventListener('input', function () {
      var query = courseSearchInput.value.toLowerCase().trim();
      var filtered = allCourses.filter(function (c) {
        return c.code.toLowerCase().indexOf(query) !== -1 || c.title.toLowerCase().indexOf(query) !== -1;
      });
      renderCourses(filtered);
    });
  }

  // --- Icon Picker, Color Presets & Live Preview trong Modal Course ---
  function initCourseVisualPickers() {
    var api = getThemeApi();
    if (!api) return;

    if (iconPickerGrid && iconPickerGrid.children.length === 0) {
      iconPickerGrid.innerHTML = api.ICON_PRESET_LIST.map(function (item) {
        var filterStyle = (item.filter && item.filter !== 'none') ? ' style="filter:' + item.filter + '"' : '';
        return (
          '<button type="button" class="lms-icon-option" data-icon-key="' + item.key + '" title="' + item.label + '">' +
            '<img src="' + item.src + '" alt="' + item.label + '"' + filterStyle + ' />' +
            '<span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + item.key + '</span>' +
          '</button>'
        );
      }).join('');

      iconPickerGrid.querySelectorAll('.lms-icon-option').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (inputCourseIcon) inputCourseIcon.value = btn.getAttribute('data-icon-key');
          syncVisualSelectionUI();
          updateCourseModalPreview();
        });
      });
    }

    if (colorPresetsRow && colorPresetsRow.children.length === 0) {
      colorPresetsRow.innerHTML = api.COLOR_PRESETS.map(function (cp) {
        return (
          '<button type="button" class="lms-color-swatch" data-from="' + cp.from + '" data-to="' + cp.to + '" ' +
          'title="' + cp.label + ' (' + cp.from + ' → ' + cp.to + ')" ' +
          'style="background: linear-gradient(135deg, ' + cp.from + ', ' + cp.to + ');"></button>'
        );
      }).join('');

      colorPresetsRow.querySelectorAll('.lms-color-swatch').forEach(function (sw) {
        sw.addEventListener('click', function () {
          if (inputCourseGradFrom) inputCourseGradFrom.value = sw.getAttribute('data-from');
          if (inputCourseGradTo) inputCourseGradTo.value = sw.getAttribute('data-to');
          syncVisualSelectionUI();
          updateCourseModalPreview();
        });
      });
    }
  }

  function syncVisualSelectionUI() {
    var curIcon = (inputCourseIcon && inputCourseIcon.value) || 'book';
    var curFrom = (inputCourseGradFrom && inputCourseGradFrom.value || '').toLowerCase();
    var curTo = (inputCourseGradTo && inputCourseGradTo.value || '').toLowerCase();

    if (iconPickerGrid) {
      iconPickerGrid.querySelectorAll('.lms-icon-option').forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.getAttribute('data-icon-key') === curIcon);
      });
    }
    if (colorPresetsRow) {
      colorPresetsRow.querySelectorAll('.lms-color-swatch').forEach(function (sw) {
        var match = (sw.getAttribute('data-from') || '').toLowerCase() === curFrom &&
                    (sw.getAttribute('data-to') || '').toLowerCase() === curTo;
        sw.classList.toggle('is-selected', match);
      });
    }
  }

  function updateCourseModalPreview() {
    var codeVal = (inputCourseCode && inputCourseCode.value.trim()) || 'CODE101';
    var titleVal = (inputCourseTitle && inputCourseTitle.value.trim()) || 'Course Title Preview';
    var termVal = (inputCourseTerm && inputCourseTerm.value) || 'Term 2';
    var statusVal = (inputCourseStatus && inputCourseStatus.value) || 'active';
    var iconVal = (inputCourseIcon && inputCourseIcon.value) || 'book';
    var fromVal = (inputCourseGradFrom && inputCourseGradFrom.value) || '#dbeafe';
    var toVal = (inputCourseGradTo && inputCourseGradTo.value) || '#bfdbfe';

    if (previewTileEl) {
      previewTileEl.innerHTML = renderAdminCourseTile({
        code: codeVal,
        icon: iconVal,
        gradient_from: fromVal,
        gradient_to: toVal
      }, 52, 38);
    }
    if (previewCodeEl) previewCodeEl.textContent = codeVal;
    if (previewTitleEl) previewTitleEl.textContent = titleVal;
    if (previewTermEl) previewTermEl.textContent = termVal;
    if (previewStatusEl) {
      previewStatusEl.className = 'status ' + (statusVal === 'draft' ? 'draft' : (statusVal === 'hidden' ? 'hidden-status' : 'active'));
      previewStatusEl.textContent = statusVal === 'draft' ? 'Draft' : (statusVal === 'hidden' ? 'Hidden' : 'Active');
    }
  }

  [inputCourseCode, inputCourseTitle, inputCourseTerm, inputCourseStatus, inputCourseGradFrom, inputCourseGradTo].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () {
      syncVisualSelectionUI();
      updateCourseModalPreview();
    });
    el.addEventListener('change', function () {
      syncVisualSelectionUI();
      updateCourseModalPreview();
    });
  });

  // Modal Tạo / Sửa môn học
  function openCreateCourseModal() {
    initCourseVisualPickers();
    inputCourseId.value = '';
    inputCourseCode.value = '';
    inputCourseTitle.value = '';
    inputCourseDesc.value = '';
    inputCourseTerm.value = 'Term 2';
    if (inputCourseStatus) inputCourseStatus.value = 'active';
    if (inputCourseIcon) inputCourseIcon.value = 'book';
    inputCourseGradFrom.value = '#dbeafe';
    inputCourseGradTo.value = '#bfdbfe';
    modalCourseTitle.textContent = 'Add New Course';
    syncVisualSelectionUI();
    updateCourseModalPreview();
    modalCourse.style.display = 'flex';
  }

  function openEditCourseModal(courseId) {
    initCourseVisualPickers();
    var course = allCourses.find(function (c) { return c.id === courseId; });
    if (!course) return;

    var api = getThemeApi();
    var resolved = api ? api.resolve(course) : {
      iconKey: course.icon || 'book',
      gradientFrom: course.gradient_from || '#dbeafe',
      gradientTo: course.gradient_to || '#bfdbfe'
    };

    inputCourseId.value = course.id;
    inputCourseCode.value = course.code;
    inputCourseTitle.value = course.title;
    inputCourseDesc.value = course.description || '';
    inputCourseTerm.value = course.term || 'Term 2';
    if (inputCourseStatus) inputCourseStatus.value = (course.status || 'active').toLowerCase();
    if (inputCourseIcon) inputCourseIcon.value = resolved.iconKey;
    inputCourseGradFrom.value = resolved.gradientFrom;
    inputCourseGradTo.value = resolved.gradientTo;
    modalCourseTitle.textContent = 'Edit Course: ' + course.code;
    syncVisualSelectionUI();
    updateCourseModalPreview();
    modalCourse.style.display = 'flex';
  }

  function closeCourseModal() {
    modalCourse.style.display = 'none';
  }

  if (btnOpenCreateCourse) btnOpenCreateCourse.addEventListener('click', openCreateCourseModal);
  if (modalCourseClose) modalCourseClose.addEventListener('click', closeCourseModal);
  if (modalCourseCancel) modalCourseCancel.addEventListener('click', closeCourseModal);

  if (modalCourseSave) {
    modalCourseSave.addEventListener('click', function () {
      var id = inputCourseId.value;
      var code = inputCourseCode.value.trim();
      var title = inputCourseTitle.value.trim();
      var term = inputCourseTerm.value.trim();
      var desc = inputCourseDesc.value.trim();
      var icon = (inputCourseIcon && inputCourseIcon.value) || 'book';
      var status = (inputCourseStatus && inputCourseStatus.value) || 'active';
      var gradFrom = inputCourseGradFrom.value;
      var gradTo = inputCourseGradTo.value;

      if (!code || !title) {
        alert('Please enter both Subject Code and Course Title.');
        return;
      }

      var payload = {
        code: code,
        name: code,
        title: title,
        term: term,
        description: desc,
        icon: icon,
        gradient_from: gradFrom,
        gradient_to: gradTo,
        status: status
      };

      var url = id ? '/api/lms/courses/' + id : '/api/lms/courses';
      var method = id ? 'PUT' : 'POST';

      fetch(url, {
        method: method,
        headers: getHeaders(),
        body: JSON.stringify(payload)
      })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.success) {
          showToast(id ? 'Course updated successfully!' : 'New course created successfully!');
          closeCourseModal();
          loadCourses();
        } else {
          alert('Error: ' + (data.error || 'Unable to save course'));
        }
      })
      .catch(function (err) {
        console.error(err);
        alert('Connection error while saving course');
      });
    });
  }

  function deleteCourse(courseId) {
    var course = allCourses.find(function (c) { return c.id === courseId; });
    if (!confirm('Are you sure you want to delete "' + (course ? course.code : courseId) + '" and all of its lectures?')) {
      return;
    }

    fetch('/api/lms/courses/' + courseId, {
      method: 'DELETE',
      headers: getHeaders()
    })
    .then(function (res) { return res.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('Course deleted successfully!');
        if (selectedCourseId === courseId) selectedCourseId = null;
        loadCourses();
      } else {
        alert('Error: ' + (data.error || 'Unable to delete course'));
      }
    })
    .catch(function (err) {
      console.error(err);
      alert('Connection error while deleting course');
    });
  }

  function formatSeconds(sec) {
    if (!sec || isNaN(sec)) return '';
    var totalSec = Math.round(sec);
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    if (m > 0 && s > 0) return m + ' min ' + (s < 10 ? '0' + s : s) + ' sec';
    if (m > 0) return m + ' min';
    return s + ' sec';
  }

  function updateDurationUI(durationMin, formattedText, isAuto) {
    if (inputLecDuration) {
      inputLecDuration.value = durationMin || 0;
    }
    if (!durationAutoBadge || !durationText) return;

    if (!durationMin || durationMin <= 0) {
      durationAutoBadge.style.background = '#f1f5f9';
      durationAutoBadge.style.color = '#64748b';
      durationAutoBadge.style.borderColor = '#e2e8f0';
      durationText.textContent = 'Auto-detected when video is added';
      if (videoDisplayDur) videoDisplayDur.textContent = '--';
    } else {
      durationAutoBadge.style.background = '#ecfdf5';
      durationAutoBadge.style.color = '#059669';
      durationAutoBadge.style.borderColor = '#a7f3d0';
      var label = formattedText || (durationMin + ' min');
      durationText.textContent = label + (isAuto ? ' (Auto)' : '');
      if (videoDisplayDur) videoDisplayDur.textContent = label;
    }
  }

  function setVideoAssigned(url, displayName, sizeText, durationMin, formattedText) {
    if (inputLecVideoUrl) inputLecVideoUrl.value = url || '';
    if (videoDisplayName) videoDisplayName.textContent = displayName || 'lecture_video.mp4';
    if (videoDisplaySize) videoDisplaySize.textContent = sizeText || 'Video file';

    if (durationMin && durationMin > 0) {
      updateDurationUI(durationMin, formattedText, true);
    }

    if (videoPreview) {
      if (url) {
        videoPreview.src = url;
        videoPreview.style.display = 'block';
      } else {
        videoPreview.src = '';
        videoPreview.style.display = 'none';
      }
    }

    if (videoEmptyState) videoEmptyState.style.display = 'none';
    if (videoSelectedState) videoSelectedState.style.display = 'flex';
    if (videoProgress) videoProgress.style.display = 'none';

    // Đồng bộ với dropdown detected nếu khớp
    if (selectLecVideoDetected && url) {
      selectLecVideoDetected.value = url;
    }
  }

  function clearVideoAssigned() {
    if (inputLecVideoUrl) inputLecVideoUrl.value = '';
    if (videoFileInput) videoFileInput.value = '';
    if (videoPreview) {
      videoPreview.src = '';
      videoPreview.style.display = 'none';
    }
    if (videoEmptyState) videoEmptyState.style.display = 'flex';
    if (videoSelectedState) videoSelectedState.style.display = 'none';
    if (videoProgress) videoProgress.style.display = 'none';
    if (selectLecVideoDetected) selectLecVideoDetected.value = '';
    updateDurationUI(0, '', false);
  }

  function handleUploadVideoFile(file) {
    if (!file) return;

    var detectedMins = 0;
    var detectedFmt = '';

    // 1. Tự động kiểm tra thời lượng video ngay trên trình duyệt bằng HTMLVideoElement
    try {
      var tempVideo = document.createElement('video');
      tempVideo.preload = 'metadata';
      tempVideo.src = URL.createObjectURL(file);
      tempVideo.onloadedmetadata = function () {
        var durSec = tempVideo.duration;
        if (durSec && !isNaN(durSec)) {
          detectedMins = Math.ceil(durSec / 60);
          detectedFmt = formatSeconds(durSec);
          updateDurationUI(detectedMins, detectedFmt, true);
          if (videoDisplayDur) videoDisplayDur.textContent = detectedFmt;
        }
      };
    } catch (e) {}

    // Gợi ý tên bài giảng nếu chưa nhập
    if (inputLecTitle && !inputLecTitle.value.trim()) {
      var cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
      inputLecTitle.value = cleanTitle;
    }

    var sizeMB = (file.size / (1024 * 1024)).toFixed(1) + ' MB';

    // 2. Upload file lên backend
    if (videoEmptyState) videoEmptyState.style.display = 'none';
    if (videoSelectedState) videoSelectedState.style.display = 'none';
    if (videoProgress) videoProgress.style.display = 'block';
    if (uploadPercentBar) uploadPercentBar.style.width = '0%';
    if (uploadPercentText) uploadPercentText.textContent = '0%';

    var formData = new FormData();
    formData.append('video', file);

    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/lms/upload-video', true);
    if (token) {
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    }

    xhr.upload.onprogress = function (e) {
      if (e.lengthComputable) {
        var pct = Math.round((e.loaded / e.total) * 100);
        if (uploadPercentBar) uploadPercentBar.style.width = pct + '%';
        if (uploadPercentText) uploadPercentText.textContent = pct + '%';
      }
    };

    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          var resp = JSON.parse(xhr.responseText);
          if (resp.success) {
            var finalMin = resp.duration_min || detectedMins || 1;
            var finalFmt = resp.formatted_duration || detectedFmt || (finalMin + ' min');
            setVideoAssigned(resp.url, resp.filename || file.name, resp.size || sizeMB, finalMin, finalFmt);
            showToast('Video uploaded successfully! Detected duration: ' + finalFmt);
            loadLocalVideos();
          } else {
            alert('Upload error: ' + (resp.error || 'Failed'));
            clearVideoAssigned();
          }
        } catch (err) {
          alert('Invalid server response while uploading video');
          clearVideoAssigned();
        }
      } else {
        alert('Video upload failed (status ' + xhr.status + ')');
        clearVideoAssigned();
      }
    };

    xhr.onerror = function () {
      alert('Network error while uploading video');
      clearVideoAssigned();
    };

    xhr.send(formData);
  }

  // Click vào vùng Upload Area
  if (videoUploadArea) {
    videoUploadArea.addEventListener('click', function (e) {
      if (e.target.closest('#lms-btn-remove-video') || e.target.closest('#lms-btn-change-video') || e.target.closest('#lms-video-preview')) return;
      if (videoFileInput) videoFileInput.click();
    });

    videoUploadArea.addEventListener('dragover', function (e) {
      e.preventDefault();
      videoUploadArea.style.borderColor = 'var(--color-primary)';
      videoUploadArea.style.background = 'rgba(29, 78, 216, 0.08)';
    });

    ['dragleave', 'dragend'].forEach(function (ev) {
      videoUploadArea.addEventListener(ev, function () {
        videoUploadArea.style.borderColor = '#93c5fd';
        videoUploadArea.style.background = 'rgba(59,130,246,0.03)';
      });
    });

    videoUploadArea.addEventListener('drop', function (e) {
      e.preventDefault();
      videoUploadArea.style.borderColor = '#93c5fd';
      videoUploadArea.style.background = 'rgba(59,130,246,0.03)';
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleUploadVideoFile(e.dataTransfer.files[0]);
      }
    });
  }

  if (videoFileInput) {
    videoFileInput.addEventListener('change', function () {
      if (videoFileInput.files && videoFileInput.files.length > 0) {
        handleUploadVideoFile(videoFileInput.files[0]);
      }
    });
  }

  if (btnRemoveVideo) {
    btnRemoveVideo.addEventListener('click', function (e) {
      e.stopPropagation();
      clearVideoAssigned();
    });
  }

  if (btnChangeVideo) {
    btnChangeVideo.addEventListener('click', function (e) {
      e.stopPropagation();
      if (videoFileInput) videoFileInput.click();
    });
  }

  // =====================================================================
  // 3.1. QUẢN LÝ NGUỒN VIDEO (TABS: FILE / LOCAL / YOUTUBE)
  // =====================================================================
  function setVideoSourceTab(source) {
    currentVideoSource = source;
    if (inputLecVideoSource) {
      inputLecVideoSource.value = (source === 'youtube') ? 'youtube' : 'file';
    }

    var tabs = [
      { btn: tabSourceFile, panel: panelSourceFile, key: 'file' },
      { btn: tabSourceLocal, panel: panelSourceLocal, key: 'local' },
      { btn: tabSourceYoutube, panel: panelSourceYoutube, key: 'youtube' }
    ];

    tabs.forEach(function (t) {
      if (t.btn) {
        if (t.key === source) {
          t.btn.classList.add('is-active');
          t.btn.setAttribute('aria-selected', 'true');
        } else {
          t.btn.classList.remove('is-active');
          t.btn.setAttribute('aria-selected', 'false');
        }
      }
      if (t.panel) {
        t.panel.style.display = (t.key === source) ? 'block' : 'none';
      }
    });
  }

  if (tabSourceFile) {
    tabSourceFile.addEventListener('click', function () { setVideoSourceTab('file'); });
  }
  if (tabSourceLocal) {
    tabSourceLocal.addEventListener('click', function () { setVideoSourceTab('local'); });
  }
  if (tabSourceYoutube) {
    tabSourceYoutube.addEventListener('click', function () { setVideoSourceTab('youtube'); });
  }

  function setYtStatus(type, message) {
    if (!ytStatusContainer) return;
    ytStatusContainer.className = 'lms-yt-status-badge ' + (type ? ('is-' + type) : '');
    ytStatusContainer.textContent = message || '';
  }

  function handleCheckYouTube() {
    if (!inputYtUrl) return;
    var raw = inputYtUrl.value.trim();
    if (!raw) {
      setYtStatus('', '');
      if (ytPreviewCard) ytPreviewCard.style.display = 'none';
      if (inputLecYoutubeId) inputLecYoutubeId.value = '';
      return;
    }

    if (!window.Lib95 || !window.Lib95.youtube) {
      setYtStatus('error', '⚠️ YouTube helper library is not loaded');
      return;
    }

    var ytId = window.Lib95.youtube.extractYouTubeId(raw);
    if (!ytId) {
      setYtStatus('error', '⚠️ Invalid YouTube URL. Only youtube.com and youtu.be links are supported.');
      if (ytPreviewCard) ytPreviewCard.style.display = 'none';
      if (inputLecYoutubeId) inputLecYoutubeId.value = '';
      return;
    }

    setYtStatus('loading', '⏳ Checking video and detecting duration...');

    var canonicalUrl = window.Lib95.youtube.canonicalWatchUrl(ytId);
    var thumbUrl = window.Lib95.youtube.thumbnailUrl(ytId);

    // Fetch oEmbed info from backend proxy
    fetch('/api/lms/youtube-info?url=' + encodeURIComponent(canonicalUrl), {
      headers: getHeaders()
    })
    .then(function (res) {
      return res.json().then(function (data) {
        return { status: res.status, data: data };
      });
    })
    .then(function (result) {
      if (result.status === 200 && result.data) {
        var info = result.data;
        currentYtTitle = info.title || '';
        if (inputLecYoutubeId) inputLecYoutubeId.value = info.youtubeId;
        if (inputLecVideoUrl) inputLecVideoUrl.value = info.canonicalUrl;

        // Display preview card safely using textContent and setAttribute
        if (ytPreviewThumb) {
          ytPreviewThumb.src = info.thumbnailUrl || thumbUrl;
          ytPreviewThumb.alt = info.title || 'YouTube Video';
        }
        if (ytPreviewTitle) {
          ytPreviewTitle.textContent = info.title || ('Video #' + info.youtubeId);
        }
        if (ytPreviewAuthor) {
          ytPreviewAuthor.textContent = 'Channel: ' + (info.authorName || 'YouTube');
        }
        if (ytPreviewLink) {
          ytPreviewLink.href = info.canonicalUrl;
        }
        if (ytPreviewCard) {
          ytPreviewCard.style.display = 'flex';
        }

        if (inputLecTitle && !inputLecTitle.value.trim() && info.title) {
          inputLecTitle.value = info.title;
        }

        setYtStatus('success', '✓ Valid video: ' + (info.title || info.youtubeId));

        window.Lib95.youtube.detectDuration(info.youtubeId, { timeoutMs: 8000 })
          .then(function (mins) {
            if (mins && mins > 0) {
              updateDurationUI(mins, mins + ' min', true);
              if (inputLecDuration) inputLecDuration.value = mins;
              setYtStatus('success', '✓ Detected: ' + (info.title || info.youtubeId) + ' (' + mins + ' min)');
            } else {
              var fallbackMin = parseInt(inputLecDuration.value, 10) || 15;
              updateDurationUI(fallbackMin, fallbackMin + ' min', false);
              setYtStatus('success', '✓ Valid video. Please verify the lecture duration above.');
            }
          })
          .catch(function () {
            var fallbackMin = parseInt(inputLecDuration.value, 10) || 15;
            updateDurationUI(fallbackMin, fallbackMin + ' min', false);
          });

      } else {
        var errCode = result.data ? result.data.code : '';
        var errMsg = result.data ? result.data.error : 'Failed to verify YouTube URL';
        if (errCode === 'EMBED_DISABLED') {
          setYtStatus('error', '⚠️ This video is private or embedding is disabled by the owner.');
        } else if (errCode === 'NOT_FOUND') {
          setYtStatus('error', '⚠️ Video not found or has been removed from YouTube.');
        } else {
          setYtStatus('error', '⚠️ ' + errMsg);
        }
        if (ytPreviewCard) ytPreviewCard.style.display = 'none';
        if (inputLecYoutubeId) inputLecYoutubeId.value = '';
      }
    })
    .catch(function (err) {
      setYtStatus('error', '⚠️ Unable to connect to verify YouTube URL.');
    });
  }

  if (inputYtUrl) {
    inputYtUrl.addEventListener('input', function () {
      clearTimeout(ytDebounceTimer);
      ytDebounceTimer = setTimeout(handleCheckYouTube, 600);
    });
    inputYtUrl.addEventListener('paste', function () {
      setTimeout(handleCheckYouTube, 100);
    });
  }

  if (btnCheckYt) {
    btnCheckYt.addEventListener('click', function () {
      clearTimeout(ytDebounceTimer);
      handleCheckYouTube();
    });
  }

  if (btnApplyYtTitle) {
    btnApplyYtTitle.addEventListener('click', function () {
      if (currentYtTitle && inputLecTitle) {
        inputLecTitle.value = currentYtTitle;
        showToast('Applied YouTube video title!');
      }
    });
  }

  if (inputLecDuration) {
    inputLecDuration.addEventListener('input', function () {
      var val = parseInt(inputLecDuration.value, 10);
      if (val && val > 0 && durationAutoBadge && durationText) {
        durationAutoBadge.style.background = '#f1f5f9';
        durationAutoBadge.style.color = '#334155';
        durationAutoBadge.style.borderColor = '#cbd5e1';
        durationText.textContent = val + ' min (Manual)';
      }
    });
  }

  function loadLectures(courseId) {
    if (!courseId) return;
    fetch('/api/lms/courses/' + courseId + '/lectures', { headers: getHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.success) {
          currentLectures = data.lectures || [];
          renderLectures(currentLectures);
        }
      })
      .catch(function (err) {
        console.error('Failed to load lectures:', err);
      });
  }

  function renderLectures(lectures) {
    if (!lectureListEl) return;
    if (lectures.length === 0) {
      lectureListEl.innerHTML = '<li style="color: #64748b; padding: 12px 0;">This course has no lectures yet. Use the form on the left to add one!</li>';
      return;
    }

    var html = '';
    lectures.forEach(function (l) {
      var isCurrent = isEditingLecture && parseInt(inputLecId.value, 10) === l.id;
      var ytBadge = (l.video_source === 'youtube' || l.youtube_id) ? '<span class="tag" style="background: rgba(239, 68, 68, 0.1); color: #dc2626; font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 4px; margin-left: 6px;">YouTube</span>' : '';
      html +=
        '<li style="' + (isCurrent ? 'background: rgba(29, 78, 216, 0.06); border-radius: 8px;' : '') + '">' +
          '<span><strong>' + l.chapter_order + '.</strong> ' + l.title + ytBadge + '</span>' +
          '<time>' + l.duration_min + 'm</time>' +
          '<div style="display: flex; gap: 4px;">' +
            '<button type="button" class="lms-btn-edit-lec" data-id="' + l.id + '" title="Edit lecture" style="cursor: pointer;">✎</button>' +
            '<button type="button" class="lms-btn-del-lec" data-id="' + l.id + '" title="Delete lecture" style="cursor: pointer; color: #ef4444;">✕</button>' +
          '</div>' +
        '</li>';
    });

    lectureListEl.innerHTML = html;

    // Gắn sự kiện sửa / xóa
    lectureListEl.querySelectorAll('.lms-btn-edit-lec').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = parseInt(btn.getAttribute('data-id'), 10);
        editLecture(id);
      });
    });

    lectureListEl.querySelectorAll('.lms-btn-del-lec').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = parseInt(btn.getAttribute('data-id'), 10);
        deleteLecture(id);
      });
    });
  }

  // =====================================================================
  // 5. FORM THÊM / SỬA BÀI GIẢNG
  // =====================================================================
  if (inputLecOrder) {
    inputLecOrder.addEventListener('input', function () {
      var val = parseInt(inputLecOrder.value, 10);
      var curLecId = inputLecId.value ? parseInt(inputLecId.value, 10) : null;
      var isDuplicate = currentLectures.some(function (l) {
        return l.chapter_order === val && l.id !== curLecId;
      });
      var warnEl = document.getElementById('lms-lec-order-warn');
      if (isDuplicate) {
        if (!warnEl) {
          warnEl = document.createElement('div');
          warnEl.id = 'lms-lec-order-warn';
          warnEl.style.cssText = 'color: #d97706; font-size: 11px; margin-top: 4px; font-weight: 500;';
          inputLecOrder.parentNode.appendChild(warnEl);
        }
        warnEl.textContent = '⚠️ Chapter order ' + val + ' already exists in this course. Items will remain consistently ordered by ID.';
      } else if (warnEl) {
        warnEl.remove();
      }
    });
  }

  function resetLectureForm() {
    isEditingLecture = false;
    inputLecId.value = '';
    inputLecTitle.value = '';
    inputLecOrder.value = (currentLectures.length + 1) || 1;
    var warnEl = document.getElementById('lms-lec-order-warn');
    if (warnEl) warnEl.remove();
    inputLecDuration.value = 15;
    inputLecDesc.value = '';
    inputLecTakeaways.value = '';
    inputLecOverview.value = '';
    clearVideoAssigned();
    updateDurationUI(0, '', false);
    currentResources = [];
    renderResources();

    // Reset YouTube & Source Tabs
    if (inputYtUrl) inputYtUrl.value = '';
    if (inputLecYoutubeId) inputLecYoutubeId.value = '';
    currentYtTitle = '';
    setYtStatus('', '');
    if (ytPreviewCard) ytPreviewCard.style.display = 'none';
    setVideoSourceTab('file');

    if (editorTitle) editorTitle.textContent = 'Add New Lecture';
    if (editorSub) editorSub.textContent = 'Enter chapter details, video source, and lecture overview';
    if (btnCancelEdit) btnCancelEdit.style.display = 'none';
    if (btnSaveLecture) btnSaveLecture.textContent = '💾 Save Lecture';
    if (previewLecOverview) previewLecOverview.style.display = 'none';
    renderLectures(currentLectures);
  }

  if (btnResetForm) btnResetForm.addEventListener('click', resetLectureForm);
  if (btnNewLectureForCourse) btnNewLectureForCourse.addEventListener('click', resetLectureForm);
  if (btnCancelEdit) btnCancelEdit.addEventListener('click', resetLectureForm);

  function editLecture(lectureId) {
    fetch('/api/lms/lectures/' + lectureId, { headers: getHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.success || !data.lecture) return;
        var l = data.lecture;

        isEditingLecture = true;
        inputLecId.value = l.id;
        selectLecCourse.value = l.course_id;
        inputLecOrder.value = l.chapter_order;
        inputLecTitle.value = l.title;
        inputLecDuration.value = l.duration_min || 1;
        inputLecDesc.value = l.description || '';

        var isYoutube = (l.video_source === 'youtube') || Boolean(l.youtube_id);

        if (isYoutube) {
          setVideoSourceTab('youtube');
          var ytId = l.youtube_id || (window.Lib95 && window.Lib95.youtube ? window.Lib95.youtube.extractYouTubeId(l.video_url) : '');
          var canonical = l.video_url || (window.Lib95 && window.Lib95.youtube ? window.Lib95.youtube.canonicalWatchUrl(ytId) : '');
          if (inputYtUrl) inputYtUrl.value = canonical;
          if (inputLecVideoUrl) inputLecVideoUrl.value = canonical;
          if (inputLecYoutubeId) inputLecYoutubeId.value = ytId || '';

          // Display YouTube preview card safely
          var thumb = l.thumbnail_url || (window.Lib95 && window.Lib95.youtube ? window.Lib95.youtube.thumbnailUrl(ytId) : '');
          if (ytPreviewThumb) {
            ytPreviewThumb.src = thumb;
            ytPreviewThumb.alt = l.title;
          }
          if (ytPreviewTitle) {
            ytPreviewTitle.textContent = l.title;
          }
          if (ytPreviewAuthor) {
            ytPreviewAuthor.textContent = 'Source: YouTube' + (ytId ? (' (' + ytId + ')') : '');
          }
          if (ytPreviewLink) {
            ytPreviewLink.href = canonical;
          }
          if (ytPreviewCard) {
            ytPreviewCard.style.display = 'flex';
          }
          currentYtTitle = l.title;
          setYtStatus('success', '✓ This lecture uses a YouTube video');
          var savedMin = l.duration_min || 1;
          updateDurationUI(savedMin, savedMin + ' min', false);
        } else {
          // File-based lecture
          var isLocalVideo = false;
          if (localVideos && localVideos.some(function (v) { return v.url === l.video_url; })) {
            isLocalVideo = true;
          }

          if (isLocalVideo) {
            setVideoSourceTab('local');
            if (selectLecVideoDetected) selectLecVideoDetected.value = l.video_url;
          } else {
            setVideoSourceTab('file');
          }

          if (l.video_url) {
            var fName = decodeURIComponent(l.video_url.split('/').pop() || 'Video.mp4');
            var savedMin = l.duration_min || 1;
            setVideoAssigned(l.video_url, fName, 'Stored on server', savedMin, savedMin + ' min');
            updateDurationUI(savedMin, savedMin + ' min', false);
          } else {
            clearVideoAssigned();
          }
        }

        // Takeaways
        if (Array.isArray(l.key_takeaways)) {
          inputLecTakeaways.value = l.key_takeaways.join('\n');
        } else if (typeof l.key_takeaways === 'string') {
          try {
            var parsed = JSON.parse(l.key_takeaways);
            inputLecTakeaways.value = Array.isArray(parsed) ? parsed.join('\n') : l.key_takeaways;
          } catch (e) {
            inputLecTakeaways.value = l.key_takeaways;
          }
        } else {
          inputLecTakeaways.value = '';
        }

        inputLecOverview.value = l.overview_html || '';

        // Resources
        currentResources = Array.isArray(l.resources) ? l.resources : [];
        renderResources();

        if (editorTitle) editorTitle.textContent = 'Edit Lecture: ' + l.title;
        if (editorSub) editorSub.textContent = 'Editing Lecture ID #' + l.id;
        if (btnCancelEdit) btnCancelEdit.style.display = 'inline-block';
        if (btnSaveLecture) btnSaveLecture.textContent = '💾 Update Lecture';

        var formCard = document.querySelector('.editor-panel');
        if (formCard) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });

        renderLectures(currentLectures);
      })
      .catch(function (err) {
        console.error('Failed to load lecture details:', err);
      });
  }

  function deleteLecture(lectureId) {
    if (!confirm('Are you sure you want to delete this lecture?')) return;
    fetch('/api/lms/lectures/' + lectureId, {
      method: 'DELETE',
      headers: getHeaders()
    })
    .then(function (res) { return res.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('Lecture deleted successfully!');
        if (isEditingLecture && parseInt(inputLecId.value, 10) === lectureId) {
          resetLectureForm();
        }
        loadCourses();
        loadLectures(selectedCourseId);
      } else {
        alert('Error: ' + (data.error || 'Unable to delete lecture'));
      }
    })
    .catch(function (err) {
      console.error(err);
      alert('Connection error while deleting lecture');
    });
  }

  if (btnSaveLecture) {
    btnSaveLecture.addEventListener('click', function () {
      var courseId = parseInt(selectLecCourse.value, 10);
      var title = inputLecTitle.value.trim();
      var order = parseInt(inputLecOrder.value, 10) || 1;
      var duration = parseInt(inputLecDuration.value, 10) || 1;
      var desc = inputLecDesc.value.trim();
      var overview = inputLecOverview.value.trim();

      if (!courseId) {
        alert('Please select a course for this lecture.');
        return;
      }
      if (!title) {
        alert('Please enter a lecture or chapter title.');
        return;
      }

      var finalSource = inputLecVideoSource ? inputLecVideoSource.value : 'file';
      var videoUrl = '';
      var youtubeId = null;

      if (finalSource === 'youtube') {
        var ytInput = inputYtUrl ? inputYtUrl.value.trim() : '';
        var rawUrl = inputLecVideoUrl.value.trim() || ytInput;
        if (!window.Lib95 || !window.Lib95.youtube) {
          alert('YouTube helper library is not ready.');
          return;
        }
        youtubeId = inputLecYoutubeId ? inputLecYoutubeId.value.trim() : '';
        if (!youtubeId) {
          youtubeId = window.Lib95.youtube.extractYouTubeId(rawUrl);
        }
        if (!youtubeId) {
          alert('Please enter a valid YouTube URL.');
          if (inputYtUrl) inputYtUrl.focus();
          return;
        }
        videoUrl = window.Lib95.youtube.canonicalWatchUrl(youtubeId);
        if (!duration || duration < 1) {
          alert('Please enter a valid lecture duration (minutes >= 1).');
          if (inputLecDuration) inputLecDuration.focus();
          return;
        }
      } else {
        if (currentVideoSource === 'local' && selectLecVideoDetected && selectLecVideoDetected.value) {
          videoUrl = selectLecVideoDetected.value;
        } else {
          videoUrl = inputLecVideoUrl ? inputLecVideoUrl.value.trim() : '';
        }

        if (!videoUrl) {
          alert('Please upload or select a video for this lecture.');
          return;
        }
      }

      // Tách takeaways theo từng dòng
      var takeaways = inputLecTakeaways.value
        .split('\n')
        .map(function (s) { return s.trim(); })
        .filter(function (s) { return s.length > 0; });

      var payload = {
        course_id: courseId,
        title: title,
        chapter_order: order,
        type: 'video',
        duration_min: duration,
        video_source: finalSource,
        video_url: videoUrl,
        youtube_id: youtubeId,
        description: desc,
        key_takeaways: takeaways,
        overview_html: overview,
        resources: currentResources
      };

      var lecId = inputLecId.value;
      var url = lecId ? '/api/lms/lectures/' + lecId : '/api/lms/courses/' + courseId + '/lectures';
      var method = lecId ? 'PUT' : 'POST';


      fetch(url, {
        method: method,
        headers: getHeaders(),
        body: JSON.stringify(payload)
      })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.success) {
          showToast(lecId ? 'Lecture updated successfully!' : 'New lecture created successfully!');
          resetLectureForm();
          loadCourses();
          loadLectures(courseId);
        } else {
          alert('Error: ' + (data.error || 'Unable to save lecture'));
        }
      })
      .catch(function (err) {
        console.error(err);
        alert('Connection error while saving lecture');
      });
    });
  }

  function loadLocalVideos() {
    fetch('/api/lms/browse-videos', { headers: getHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.success && Array.isArray(data.videos)) {
          localVideos = data.videos;
          var opts = '<option value="">-- Select an existing video in document/Lectures/ --</option>';
          localVideos.forEach(function (v) {
            var durLabel = v.formatted_duration ? (' · ' + v.formatted_duration) : '';
            opts += '<option value="' + v.url + '">' + v.name + ' (' + v.size + durLabel + ')</option>';
          });
          if (selectLecVideoDetected) selectLecVideoDetected.innerHTML = opts;
        }
      })
      .catch(function (err) {
        console.warn('Error browsing videos:', err);
      });
  }

  if (selectLecVideoDetected) {
    selectLecVideoDetected.addEventListener('change', function () {
      var val = selectLecVideoDetected.value;
      if (val) {
        var matched = localVideos.find(function (v) { return v.url === val; });
        var displayName = matched ? matched.name : val.split('/').pop();
        var size = matched ? matched.size : 'Available';
        var preMin = matched && matched.duration_min ? matched.duration_min : 0;
        var preFmt = matched && matched.formatted_duration ? matched.formatted_duration : '';

        if (preMin > 0) {
          updateDurationUI(preMin, preFmt, true);
          setVideoAssigned(val, displayName, size, preMin, preFmt);
        } else {
          setVideoAssigned(val, displayName, size, 0, '');
        }

        // Nhận diện thời lượng video bằng in-memory video để lấy thời lượng chính xác
        try {
          var v = document.createElement('video');
          v.preload = 'metadata';
          v.src = val;
          v.onloadedmetadata = function () {
            if (v.duration && !isNaN(v.duration)) {
              var mins = Math.ceil(v.duration / 60);
              var fmt = formatSeconds(v.duration);
              updateDurationUI(mins, fmt, true);
              if (videoDisplayDur) videoDisplayDur.textContent = fmt;
            }
          };
        } catch (e) {}

        if (!inputLecTitle.value) {
          inputLecTitle.value = displayName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
        }
      } else {
        clearVideoAssigned();
      }
    });
  }

  // =====================================================================
  // 7. TIỆN ÍCH OVERVIEW: CHÈN MẪU FEYNMAN & XEM TRƯỚC KATEX
  // =====================================================================
  if (btnFeynmanTemplate) {
    btnFeynmanTemplate.addEventListener('click', function () {
      if (inputLecOverview.value.trim().length > 0) {
        if (!confirm('Current content will be replaced with the Feynman lecture template. Continue?')) {
          return;
        }
      }
      inputLecOverview.value = FEYNMAN_TEMPLATE;
      showToast('Inserted Feynman template successfully!');
    });
  }

  if (btnPreviewOverview) {
    btnPreviewOverview.addEventListener('click', function () {
      if (previewLecOverview.style.display === 'none') {
        previewLecOverview.innerHTML = inputLecOverview.value || '<p><i>No content to preview yet.</i></p>';
        previewLecOverview.style.display = 'block';
        btnPreviewOverview.textContent = '✕ Close Preview';

        if (window.renderMathInElement) {
          try {
            window.renderMathInElement(previewLecOverview, {
              delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '$', right: '$', display: false },
                { left: '\\(', right: '\\)', display: false },
                { left: '\\[', right: '\\]', display: true }
              ],
              throwOnError: false
            });
          } catch (e) {
            console.warn('KaTeX preview warning:', e);
          }
        }
      } else {
        previewLecOverview.style.display = 'none';
        btnPreviewOverview.textContent = '👁️ Preview KaTeX';
      }
    });
  }

  function renderResources() {
    if (!resourcesContainer) return;
    if (currentResources.length === 0) {
      resourcesContainer.innerHTML = '<p style="color: #64748b; font-size: 13px; margin: 0;">No attached resources yet.</p>';
      return;
    }

    var html = '';
    currentResources.forEach(function (r, idx) {
      html +=
        '<div class="lms-attached-resource" style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; border-radius: 8px; margin-bottom: 6px; font-size: 13px;">' +
          '<div>' +
            '<span class="tag" style="text-transform: uppercase; font-size: 10px; margin-right: 6px;">' + (r.type || 'PDF') + '</span>' +
            '<strong>' + r.title + '</strong> ' +
            '<small style="color: #64748b;">(' + (r.size || '1.0 MB') + ')</small>' +
          '</div>' +
          '<button type="button" class="mini-select lms-btn-remove-res" data-idx="' + idx + '" style="color: #ef4444; border: none; cursor: pointer;">✕</button>' +
        '</div>';
    });

    resourcesContainer.innerHTML = html;

    resourcesContainer.querySelectorAll('.lms-btn-remove-res').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-idx'), 10);
        currentResources.splice(idx, 1);
        renderResources();
      });
    });
  }

  if (btnAddResource) {
    btnAddResource.addEventListener('click', function () {
      var title = prompt('Enter attached resource title:', 'Chapter Summary Notes');
      if (!title) return;
      var url = prompt('Enter download URL or file path:', '#');
      if (!url) return;
      var type = prompt('File type (pdf, mp4, zip, docx):', 'pdf') || 'pdf';
      var size = prompt('Display size (e.g., 1.5 MB):', '1.5 MB') || '1.0 MB';

      currentResources.push({
        title: title.trim(),
        url: url.trim(),
        type: type.trim().toLowerCase(),
        size: size.trim()
      });
      renderResources();
    });
  }

  // =====================================================================
  // 9. KHỞI CHẠY BAN ĐẦU
  // =====================================================================
  loadCourses();
  loadLocalVideos();
});
