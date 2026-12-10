/**
 * js/subject-theme.js
 * Module duy nhất (Single Source of Truth phía Frontend) quản lý Icon & Màu nền Pastel
 * cho tất cả môn học trên toàn hệ thống 9.5 AI Club.
 *
 * - Cung cấp ICON_PRESETS (11 icon chuẩn), COLOR_PRESETS (8 cặp pastel chuẩn)
 * - Ánh xạ ngược cả key mới ('chip', 'data', 'math_rose'...), legacy ('subject1-icon'..'subject9-icon')
 *   và mã môn ('CEA201', 'DBI202', 'PFP191', 'CSD203', 'CSI106', 'MAD101', 'MAE101', 'JPD113', 'AIG202c')
 * - Render đúng 1 khung tile (.subject-icon-tile) + 1 thẻ <img> (.subject-tile-img),
 *   xóa triệt để lỗi "hộp lồng hộp" (2 nền gradient đè nhau) và chỉ áp filter lên <img> (VD: MAE101).
 * - Hỗ trợ tải & cache metadata môn học từ GET /api/lms/courses để đồng bộ Home, Practice, Favorites, Resources.
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};

  var ICON_PRESETS = {
    chip:      { key: 'chip',      label: 'Hardware / Chip',      legacyAlias: 'subject1-icon', src: '/assets/icon/chip.png',                               filter: 'none' },
    math:      { key: 'math',      label: 'Mathematics',          legacyAlias: 'subject2-icon', src: '/assets/icon/math.png',                               filter: 'none' },
    program:   { key: 'program',   label: 'Programming',          legacyAlias: 'subject3-icon', src: '/assets/icon/program.png',                            filter: 'none' },
    data:      { key: 'data',      label: 'Database',             legacyAlias: 'subject4-icon', src: '/assets/icon/data.png',                               filter: 'none' },
    mas_green: { key: 'mas_green', label: 'Algorithms / Graph',   legacyAlias: 'subject5-icon', src: '/assets/icon/mas_green.png',                          filter: 'none' },
    soft:      { key: 'soft',      label: 'Computer Science',     legacyAlias: 'subject6-icon', src: '/assets/icon/soft.png',                               filter: 'none' },
    math_rose: { key: 'math_rose', label: 'Engineering Math',     legacyAlias: 'subject7-icon', src: '/assets/icon/math.png',                               filter: 'hue-rotate(65deg)' },
    japanese:  { key: 'japanese',  label: 'Japanese',             legacyAlias: 'subject8-icon', src: '/assets/icon/japanese_icon.png',                      filter: 'none' },
    ai:        { key: 'ai',        label: 'AI / Machine Learning',legacyAlias: 'subject9-icon', src: '/assets/icon/Better_Icon/artificial-intellegence.png', filter: 'none', scale: 0.78 },
    book:      { key: 'book',      label: 'General Subject',      legacyAlias: null,            src: '/assets/icon/book.png',                               filter: 'none' },
    mas:       { key: 'mas',       label: 'Statistics / Modeling',legacyAlias: null,            src: '/assets/icon/mas.png',                                filter: 'none' }
  };

  var ICON_PRESET_LIST = [
    ICON_PRESETS.chip,
    ICON_PRESETS.data,
    ICON_PRESETS.program,
    ICON_PRESETS.mas_green,
    ICON_PRESETS.soft,
    ICON_PRESETS.math,
    ICON_PRESETS.math_rose,
    ICON_PRESETS.japanese,
    ICON_PRESETS.ai,
    ICON_PRESETS.book,
    ICON_PRESETS.mas
  ];

  var LEGACY_ICON_MAP = {
    'subject1-icon': 'chip',
    'subject2-icon': 'math',
    'subject3-icon': 'program',
    'subject4-icon': 'data',
    'subject5-icon': 'mas_green',
    'subject6-icon': 'soft',
    'subject7-icon': 'math_rose',
    'subject8-icon': 'japanese',
    'subject9-icon': 'ai'
  };

  var COLOR_PRESETS = [
    { key: 'blue',   label: 'Blue',   from: '#dbeafe', to: '#bfdbfe' },
    { key: 'teal',   label: 'Teal',   from: '#ccfbf1', to: '#99f6e4' },
    { key: 'green',  label: 'Green',  from: '#dcfce7', to: '#bbf7d0' },
    { key: 'purple', label: 'Purple', from: '#ede9fe', to: '#ddd6fe' },
    { key: 'rose',   label: 'Rose',   from: '#ffe4e6', to: '#fecdd3' },
    { key: 'pink',   label: 'Pink',   from: '#fce7f3', to: '#fbcfe8' },
    { key: 'indigo', label: 'Indigo', from: '#e0e7ff', to: '#c7d2fe' },
    { key: 'amber',  label: 'Amber',  from: '#fef3c7', to: '#fde68a' }
  ];

  var CANONICAL_BY_CODE = {
    CEA201:  { icon: 'chip',      gradientFrom: '#dbeafe', gradientTo: '#bfdbfe' },
    DBI202:  { icon: 'data',      gradientFrom: '#ccfbf1', gradientTo: '#99f6e4' },
    PFP191:  { icon: 'program',   gradientFrom: '#dbeafe', gradientTo: '#bfdbfe' },
    CSD203:  { icon: 'mas_green', gradientFrom: '#dcfce7', gradientTo: '#bbf7d0' },
    CSI106:  { icon: 'soft',      gradientFrom: '#fce7f3', gradientTo: '#fbcfe8' },
    MAD101:  { icon: 'math',      gradientFrom: '#ede9fe', gradientTo: '#ddd6fe' },
    MAE101:  { icon: 'math_rose', gradientFrom: '#ffe4e6', gradientTo: '#fecdd3' },
    JPD113:  { icon: 'japanese',  gradientFrom: '#fce7f3', gradientTo: '#fbcfe8' },
    AIG202C: { icon: 'ai',        gradientFrom: '#e0e7ff', gradientTo: '#c7d2fe' }
  };

  function escapeAttr(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function normalizeCode(code) {
    return String(code || '').trim().replace(/\s+/g, '').toUpperCase();
  }

  function extractCode(input) {
    if (!input) return '';
    if (typeof input === 'string') return normalizeCode(input);
    // Trong practice-data.js, mã môn nằm ở `title` ('CEA201'), còn ở DB courses nằm ở `code` hoặc `name`
    var candidates = [input.code, input.subjectCode, input.subject, input.title, input.name];
    for (var i = 0; i < candidates.length; i++) {
      var c = normalizeCode(candidates[i]);
      if (c && CANONICAL_BY_CODE[c]) return c;
    }
    return normalizeCode(input.code || input.subjectCode || input.subject || input.name || input.title || '');
  }

  function normalizeIconKey(rawIcon, codeKey) {
    var s = String(rawIcon || '').trim();
    if (s && ICON_PRESETS[s]) return s;
    if (s && LEGACY_ICON_MAP[s]) {
      var mapped = LEGACY_ICON_MAP[s];
      if (s === 'subject1-icon' && codeKey && CANONICAL_BY_CODE[codeKey] && CANONICAL_BY_CODE[codeKey].icon !== 'chip') {
        return CANONICAL_BY_CODE[codeKey].icon;
      }
      return mapped;
    }
    // Hỗ trợ đường dẫn ảnh trực tiếp nếu truyền từ dữ liệu cũ
    if (s && s.indexOf('/assets/icon/') === 0) {
      for (var k in ICON_PRESETS) {
        if (ICON_PRESETS[k].src === s) return k;
      }
    }
    if (codeKey && CANONICAL_BY_CODE[codeKey]) {
      return CANONICAL_BY_CODE[codeKey].icon;
    }
    // Suy luận nhẹ theo tiền tố mã môn mới
    if (codeKey) {
      if (codeKey.indexOf('CSD') !== -1 || codeKey.indexOf('ALGO') !== -1) return 'mas_green';
      if (codeKey.indexOf('JPD') !== -1 || codeKey.indexOf('JAP') !== -1) return 'japanese';
      if (codeKey.indexOf('DBI') !== -1 || codeKey.indexOf('DB') !== -1 || codeKey.indexOf('DATA') !== -1) return 'data';
      if (codeKey.indexOf('PFP') !== -1 || codeKey.indexOf('PRO') !== -1 || codeKey.indexOf('PRJ') !== -1 || codeKey.indexOf('WEB') !== -1) return 'program';
      if (codeKey.indexOf('MAE') !== -1) return 'math_rose';
      if (codeKey.indexOf('MAD') !== -1 || codeKey.indexOf('MAS') !== -1 || codeKey.indexOf('MATH') !== -1) return 'math';
      if (codeKey.indexOf('CSI') !== -1 || codeKey.indexOf('SOFT') !== -1) return 'soft';
      if (codeKey.indexOf('AIG') !== -1 || codeKey.indexOf('AI') !== -1 || codeKey.indexOf('ML') !== -1) return 'ai';
      if (codeKey.indexOf('CEA') !== -1 || codeKey.indexOf('OSG') !== -1) return 'chip';
    }
    return 'book';
  }

  // Cache metadata lấy từ /api/lms/courses (dùng chung toàn trang)
  var cachedCourses = null;
  var cachedByCode = {};
  var coursesFetchPromise = null;

  function indexCourses(list) {
    cachedCourses = Array.isArray(list) ? list : [];
    cachedByCode = {};
    cachedCourses.forEach(function (c) {
      var ck = normalizeCode(c && (c.code || c.name));
      if (ck) cachedByCode[ck] = c;
    });
  }

  function fetchCourses(force) {
    if (!force && cachedCourses) return Promise.resolve(cachedCourses);
    if (!force && coursesFetchPromise) return coursesFetchPromise;

    var token = '';
    try { token = localStorage.getItem('token') || ''; } catch (e) {}
    if (!token) return Promise.resolve([]);

    coursesFetchPromise = fetch('/api/lms/courses', {
      headers: { 'Authorization': 'Bearer ' + token }
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.success && Array.isArray(data.courses)) {
          indexCourses(data.courses);
          return cachedCourses;
        }
        return [];
      })
      .catch(function () {
        return [];
      })
      .finally(function () {
        coursesFetchPromise = null;
      });

    return coursesFetchPromise;
  }

  /**
   * 1. resolve(subjectOrCode)
   * Trả về { iconKey, iconSrc, iconFilter, gradientFrom, gradientTo, code }
   */
  function resolve(subjectOrCode) {
    var obj = (subjectOrCode && typeof subjectOrCode === 'object') ? subjectOrCode : null;
    var codeKey = extractCode(subjectOrCode);
    var dbCourse = codeKey ? cachedByCode[codeKey] : null;
    var canonical = codeKey ? CANONICAL_BY_CODE[codeKey] : null;

    var rawIcon =
      (obj && obj.icon) ||
      (dbCourse && dbCourse.icon) ||
      (typeof subjectOrCode === 'string' && (ICON_PRESETS[subjectOrCode] || LEGACY_ICON_MAP[subjectOrCode]) ? subjectOrCode : '');

    var iconKey = normalizeIconKey(rawIcon, codeKey);
    var preset = ICON_PRESETS[iconKey] || ICON_PRESETS.book;

    var from =
      (obj && (obj.gradient_from || obj.gradientFrom)) ||
      (dbCourse && dbCourse.gradient_from) ||
      (canonical && canonical.gradientFrom) ||
      '#dbeafe';

    var to =
      (obj && (obj.gradient_to || obj.gradientTo)) ||
      (dbCourse && dbCourse.gradient_to) ||
      (canonical && canonical.gradientTo) ||
      '#bfdbfe';

    return {
      code: (obj && (obj.code || obj.subjectCode)) || (dbCourse && dbCourse.code) || codeKey,
      iconKey: iconKey,
      iconSrc: preset.src,
      iconFilter: preset.filter || 'none',
      iconScale: preset.scale || 1,
      gradientFrom: String(from).trim(),
      gradientTo: String(to).trim()
    };
  }

  /**
   * 2. renderTileHtml(subjectOrCode, options)
   * Render duy nhất 1 khung tile nền pastel + 1 thẻ <img> bên trong (0 chồng nền đôi).
   */
  function renderTileHtml(subjectOrCode, options) {
    var opts = options || {};
    var info = resolve(subjectOrCode);
    var extraClass = opts.className ? ' ' + opts.className : '';
    var imgClass = opts.imgClassName ? ' ' + opts.imgClassName : '';
    var tag = opts.tag || 'span';
    var alt = opts.alt !== undefined ? opts.alt : '';

    var tileStyles = [
      'display: inline-flex',
      'align-items: center',
      'justify-content: center',
      'line-height: 0',
      'background: linear-gradient(135deg, ' + info.gradientFrom + ', ' + info.gradientTo + ')'
    ];
    if (opts.size) {
      var sz = typeof opts.size === 'number' ? opts.size + 'px' : String(opts.size);
      tileStyles.push('width: ' + sz, 'height: ' + sz);
    }
    if (opts.radius) {
      var rad = typeof opts.radius === 'number' ? opts.radius + 'px' : String(opts.radius);
      tileStyles.push('border-radius: ' + rad);
    }

    var imgStyles = [
      'display: block',
      'object-fit: contain',
      'object-position: center'
    ];
    if (opts.imgSize) {
      var isz = typeof opts.imgSize === 'number' ? opts.imgSize + 'px' : String(opts.imgSize);
      imgStyles.push('width: ' + isz, 'height: ' + isz);
    }
    if (info.iconFilter && info.iconFilter !== 'none') {
      imgStyles.push('filter: ' + info.iconFilter);
    }
    if (info.iconScale && info.iconScale !== 1) {
      imgStyles.push('transform: scale(' + info.iconScale + ')');
    }

    var imgStyleAttr = imgStyles.length ? ' style="' + escapeAttr(imgStyles.join('; ')) + '"' : '';
    var ariaAttr = alt ? '' : ' aria-hidden="true"';

    return (
      '<' + tag + ' class="subject-icon-tile' + escapeAttr(extraClass) + '" style="' + escapeAttr(tileStyles.join('; ')) + '"' + ariaAttr + '>' +
        '<img class="subject-tile-img' + escapeAttr(imgClass) + '" src="' + escapeAttr(info.iconSrc) + '" alt="' + escapeAttr(alt) + '"' + imgStyleAttr + ' loading="lazy" />' +
      '</' + tag + '>'
    );
  }

  /**
   * Gộp metadata mới nhất từ bảng MySQL `courses` vào mảng `window.Lib95.practice.data.subjects`
   * (theo mã môn chuẩn hóa) để Home & Practice tự động cập nhật khi Admin đổi tên/icon/màu.
   */
  function syncPracticeSubjectsMetadata(courses) {
    if (!Array.isArray(courses) || courses.length === 0) return false;
    indexCourses(courses);

    var practiceData = window.Lib95 && window.Lib95.practice && window.Lib95.practice.data;
    if (!practiceData || !Array.isArray(practiceData.subjects)) return false;

    var changed = false;
    practiceData.subjects.forEach(function (sub) {
      var ck = normalizeCode(sub.title || sub.code || sub.name);
      var dbCourse = cachedByCode[ck];
      if (!dbCourse) return;

      var nextTitle = (dbCourse.title && normalizeCode(dbCourse.title) !== ck) ? dbCourse.title : sub.name;
      if (nextTitle && sub.name !== nextTitle) {
        sub.name = nextTitle;
        changed = true;
      }
      sub.code = dbCourse.code || sub.title;
      sub.term = dbCourse.term || sub.term || 'Term 2';
      sub.description = dbCourse.description || sub.description || '';
      sub.icon = dbCourse.icon || sub.icon;
      sub.gradientFrom = dbCourse.gradient_from || sub.gradientFrom;
      sub.gradientTo = dbCourse.gradient_to || sub.gradientTo;
      sub.status = dbCourse.status || 'active';
      sub.courseId = dbCourse.id;
      changed = true;
    });

    return changed;
  }

  window.Lib95.subjectTheme = {
    ICON_PRESETS: ICON_PRESETS,
    ICON_PRESET_LIST: ICON_PRESET_LIST,
    COLOR_PRESETS: COLOR_PRESETS,
    CANONICAL_BY_CODE: CANONICAL_BY_CODE,
    LEGACY_ICON_MAP: LEGACY_ICON_MAP,
    normalizeCode: normalizeCode,
    normalizeIconKey: normalizeIconKey,
    resolve: resolve,
    renderTileHtml: renderTileHtml,
    fetchCourses: fetchCourses,
    syncPracticeSubjectsMetadata: syncPracticeSubjectsMetadata,
    getCachedCourses: function () { return cachedCourses ? cachedCourses.slice() : []; },
    getCourseByCode: function (code) { return cachedByCode[normalizeCode(code)] || null; }
  };
})();
