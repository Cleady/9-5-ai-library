/**
 * js/admin-chapters.js
 * Admin → "Chapter Content": CMS for the Chapter-based Learning Engine.
 *
 * - Pick a subject, manage its chapters (create, rename, reorder, workflow status).
 * - Per chapter: details, module switches & order, topics, content items, linked practice sets.
 * - Content editor with per-type fields, source / licence fields and a live Markdown + LaTeX preview.
 * - Workflow: draft → pending_review → approved → published → archived.
 *   Staff/Developer write and submit; Admin/Owner approve, publish, unpublish, archive.
 * All data goes through /api/cms (see backend/routes/chapterCmsRoutes.js).
 */
document.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var R = window.Lib95 && window.Lib95.chapterRender;
  var root = document.getElementById('page-chapters');
  if (!R || !root) return;

  var user = null;
  try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) {}
  if (!user || ['owner', 'admin', 'staff', 'developer'].indexOf(String(user.role || '').toLowerCase()) === -1) {
    var navLink = document.querySelector('[data-page-target="chapters"]');
    if (navLink) navLink.closest('li').hidden = true;
    return;
  }

  var esc = R.escapeHtml;
  var API = '/api/cms';

  var STATUS_LABEL = {
    draft: 'Draft · Nháp',
    pending_review: 'Pending review · Chờ duyệt',
    approved: 'Approved · Đã duyệt',
    published: 'Published · Đã xuất bản',
    archived: 'Archived · Lưu trữ'
  };

  var TYPE_LABEL = {
    theory: 'Theory',
    video: 'Video',
    vocabulary: 'Vocabulary',
    formula: 'Formula',
    mistake: 'Mistake',
    example: 'Worked example'
  };

  var FIELDS = {
    theory: [
      { k: 'heading', label: 'Heading · Tiêu đề mục', req: true },
      { k: 'kind', label: 'Block type', type: 'select', options: [['text', 'Text'], ['definition', 'Definition · Định nghĩa'], ['theorem', 'Theorem · Định lý'], ['note', 'Note · Ghi chú']] },
      { k: 'body_md', label: 'Content · Nội dung (Markdown, công thức trong \\( \\) hoặc \\[ \\])', type: 'textarea', rows: 12, req: true, md: true }
    ],
    video: [
      { k: 'title', label: 'Video title', req: true },
      { k: 'url', label: 'Video URL (YouTube or other https link)', req: true },
      { k: 'channel', label: 'Channel / author' },
      { k: 'duration_min', label: 'Duration (minutes)', type: 'number' },
      { k: 'language', label: 'Language', type: 'select', options: [['vi', 'Tiếng Việt'], ['en', 'English']] },
      { k: 'covers', label: 'Covers which part of the chapter' }
    ],
    vocabulary: [
      { k: 'term_en', label: 'English term', req: true },
      { k: 'meaning_vi', label: 'Nghĩa tiếng Việt', req: true },
      { k: 'explanation', label: 'Short explanation · Giải thích', type: 'textarea', rows: 3 },
      { k: 'example', label: 'Example in exam context', type: 'textarea', rows: 3 }
    ],
    formula: [
      { k: 'group', label: 'Group · Nhóm (dạng bài)' },
      { k: 'name', label: 'Formula name', req: true },
      { k: 'latex', label: 'LaTeX only, no \\( \\) delimiters', type: 'textarea', rows: 3, req: true, latex: true },
      { k: 'conditions', label: 'Conditions · Điều kiện áp dụng (Markdown)', type: 'textarea', rows: 2, md: true },
      { k: 'example', label: 'Short example (Markdown)', type: 'textarea', rows: 2, md: true }
    ],
    mistake: [
      { k: 'category', label: 'Mistake type', type: 'select', options: [['concept', 'Concept · Khái niệm'], ['calculation', 'Calculation · Tính toán'], ['reading', 'Reading the question · Đọc đề'], ['condition', 'Conditions · Điều kiện áp dụng']] },
      { k: 'title', label: 'Title', req: true },
      { k: 'wrong', label: '✗ Wrong way · Cách sai (Markdown)', type: 'textarea', rows: 3, req: true, md: true },
      { k: 'right', label: '✓ Right way · Cách đúng (Markdown)', type: 'textarea', rows: 3, req: true, md: true },
      { k: 'why', label: 'Why it happens · Vì sao dễ sai', type: 'textarea', rows: 2, md: true },
      { k: 'avoid', label: 'How to avoid · Cách phòng tránh', type: 'textarea', rows: 2, md: true }
    ],
    example: [
      { k: 'title', label: 'Title', req: true },
      { k: 'kind', label: 'Problem type · Dạng bài' },
      { k: 'level', label: 'Level', type: 'select', options: [['basic', 'Basic · Cơ bản'], ['medium', 'Medium · Trung bình'], ['advanced', 'Advanced · Nâng cao']] },
      { k: 'topic_slug', label: 'Linked theory topic', type: 'topic-slug' },
      { k: 'problem', label: 'Problem · Đề bài (Markdown)', type: 'textarea', rows: 4, req: true, md: true },
      { k: 'hint', label: 'Hint · Gợi ý', type: 'textarea', rows: 2, md: true },
      { k: 'solution_steps', label: 'Solution steps · Lời giải (one step per line)', type: 'textarea', rows: 6, req: true, steps: true },
      { k: 'answer', label: 'Final answer · Đáp án', type: 'textarea', rows: 2, req: true, md: true }
    ]
  };

  var el = {
    subjectSelect: document.getElementById('cms-subject-select'),
    profileBtn: document.getElementById('cms-btn-profile'),
    viewSite: document.getElementById('cms-btn-view-site'),
    roleNote: document.getElementById('cms-role-note'),
    chapterCount: document.getElementById('cms-chapter-count'),
    chapterList: document.getElementById('cms-chapter-list'),
    newChapterBtn: document.getElementById('cms-btn-new-chapter'),
    editor: document.getElementById('cms-editor')
  };

  var state = {
    loaded: false,
    canReview: false,
    subjects: [],
    courseId: null,
    subject: null,
    chapterId: null,
    chapter: null,
    tab: 'content',
    itemType: 'theory',
    editing: null, // null | { item: {...} | null (new) }
    mode: 'chapter' // chapter | profile | new-chapter
  };

  /* ------------------------------------------------------------------ utils */
  function api(method, url, body) {
    var opts = { method: method, headers: { Authorization: 'Bearer ' + (localStorage.getItem('token') || '') } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(API + url, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || ('HTTP ' + res.status));
          err.errors = data.errors || [];
          throw err;
        }
        return data;
      });
    });
  }

  var toastTimer = null;
  function toast(msg, isError) {
    var t = document.getElementById('cms-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'cms-toast';
      t.className = 'cms-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.toggle('is-error', Boolean(isError));
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-visible'); }, 3200);
  }

  function statusBadge(status) {
    return '<span class="cms-status cms-status--' + esc(status) + '">' + esc(STATUS_LABEL[status] || status) + '</span>';
  }

  function canEdit(status) {
    if (status === 'archived') return false;
    return state.canReview || status === 'draft' || status === 'pending_review';
  }

  // Buttons for the next workflow steps this user may take
  function workflowActions(status) {
    var a = [];
    if (state.canReview) {
      if (status === 'draft') a.push(['pending_review', 'Submit for review', 'soft'], ['archived', 'Archive', 'ghost']);
      if (status === 'pending_review') a.push(['approved', '✓ Approve', 'primary'], ['draft', 'Send back to draft', 'ghost']);
      if (status === 'approved') a.push(['published', 'Publish', 'primary'], ['draft', 'Back to draft', 'ghost']);
      if (status === 'published') a.push(['approved', 'Unpublish', 'soft'], ['archived', 'Archive', 'ghost']);
      if (status === 'archived') a.push(['draft', 'Restore to draft', 'soft']);
    } else {
      if (status === 'draft') a.push(['pending_review', 'Submit for review', 'primary']);
      if (status === 'pending_review') a.push(['draft', 'Withdraw to draft', 'ghost']);
    }
    return a;
  }

  function actionButtons(status, attr, id) {
    return workflowActions(status).map(function (x) {
      return '<button type="button" class="cms-btn cms-btn--' + x[2] + '" ' + attr + '="' + esc(x[0]) + '" data-id="' + esc(id) + '">' + esc(x[1]) + '</button>';
    }).join('');
  }

  function typeset(node) {
    if (typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(node, {
        delimiters: [
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false }
        ],
        throwOnError: false
      });
    } catch (e) { /* preview only */ }
  }

  function linesToList(value) {
    return String(value || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function itemSummary(item) {
    var p = item.payload || {};
    switch (item.type) {
      case 'theory': return p.heading;
      case 'video': return p.title;
      case 'vocabulary': return p.term_en + ' — ' + p.meaning_vi;
      case 'formula': return (p.group ? p.group + ' · ' : '') + p.name;
      case 'mistake': return p.title;
      case 'example': return p.title;
      default: return '#' + item.id;
    }
  }

  function swap(arr, i, j) {
    if (j < 0 || j >= arr.length) return false;
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    return true;
  }

  /* ------------------------------------------------------------------ loading */
  function loadSubjects() {
    return api('GET', '/meta').then(function (meta) {
      state.canReview = meta.permissions.canReview;
      el.roleNote.innerHTML = state.canReview
        ? '<strong>Reviewer mode.</strong> Bạn có thể duyệt, xuất bản, thu hồi và lưu trữ nội dung.'
        : '<strong>Editor mode.</strong> Bạn soạn và gửi duyệt; Admin/Owner sẽ duyệt và xuất bản.';
      return api('GET', '/subjects');
    }).then(function (data) {
      state.subjects = data.subjects;
      el.subjectSelect.innerHTML = data.subjects.map(function (s) {
        var tag = s.enabled ? ' · ON' : '';
        var pending = s.pendingCount ? ' · ' + s.pendingCount + ' pending' : '';
        return '<option value="' + s.courseId + '">' + esc(s.code + ' – ' + s.name + tag + pending) + '</option>';
      }).join('');
      var first = data.subjects.find(function (s) { return s.enabled; }) || data.subjects[0];
      if (first) {
        el.subjectSelect.value = String(first.courseId);
        return loadSubject(first.courseId);
      }
    }).catch(function (err) {
      el.editor.innerHTML = '<div class="cms-empty">Không tải được dữ liệu: ' + esc(err.message) + '</div>';
    });
  }

  function loadSubject(courseId, keepChapter) {
    state.courseId = Number(courseId);
    return api('GET', '/subjects/' + courseId).then(function (data) {
      state.subject = data;
      el.viewSite.href = '/pages/subjects/subjects.html?id=' + encodeURIComponent(data.subject.code);
      renderChapterList();
      if (keepChapter && state.chapterId && data.chapters.some(function (c) { return c.id === state.chapterId; })) return;
      state.chapterId = null;
      state.chapter = null;
      state.mode = 'chapter';
      if (data.chapters.length) {
        return loadChapter(data.chapters[0].id);
      }
      el.editor.innerHTML = '<div class="cms-empty">Môn này chưa có chương nào. Bấm “＋ New” để tạo chương đầu tiên.</div>';
    });
  }

  function loadChapter(id) {
    state.chapterId = Number(id);
    state.mode = 'chapter';
    return api('GET', '/chapters/' + id).then(function (data) {
      state.chapter = data;
      state.editing = null;
      renderChapterList();
      renderEditor();
    }).catch(function (err) { toast(err.message, true); });
  }

  function refreshChapter() {
    return Promise.all([loadSubject(state.courseId, true), state.chapterId ? loadChapter(state.chapterId) : null]);
  }

  /* ------------------------------------------------------------------ chapter list */
  function renderChapterList() {
    var chapters = (state.subject && state.subject.chapters) || [];
    el.chapterCount.textContent = chapters.length + (chapters.length === 1 ? ' chapter' : ' chapters') + (state.subject && state.subject.profile.enabled ? ' · chapter learning ON' : ' · chapter learning OFF');
    el.chapterList.innerHTML = chapters.map(function (c, i) {
      return (
        '<li class="cms-chapter-row' + (c.id === state.chapterId && state.mode === 'chapter' ? ' is-active' : '') + '">' +
          '<button type="button" class="cms-chapter-open" data-open-chapter="' + c.id + '">' +
            '<span class="cms-chapter-num">' + c.order + '</span>' +
            '<span class="cms-chapter-text"><strong>' + esc(c.titleEn) + '</strong>' +
              '<small>' + statusBadge(c.status) + ' ' + c.itemCount + ' items' + (c.pendingCount ? ' · <b>' + c.pendingCount + ' pending</b>' : '') + '</small>' +
            '</span>' +
          '</button>' +
          '<span class="cms-move">' +
            '<button type="button" title="Move up" data-move-chapter="' + i + '" data-dir="-1"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button type="button" title="Move down" data-move-chapter="' + i + '" data-dir="1"' + (i === chapters.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '</span>' +
        '</li>'
      );
    }).join('');
  }

  el.chapterList.addEventListener('click', function (e) {
    var open = e.target.closest('[data-open-chapter]');
    if (open) { loadChapter(open.getAttribute('data-open-chapter')); return; }
    var move = e.target.closest('[data-move-chapter]');
    if (move) {
      var ids = state.subject.chapters.map(function (c) { return c.id; });
      var i = Number(move.getAttribute('data-move-chapter'));
      if (!swap(ids, i, i + Number(move.getAttribute('data-dir')))) return;
      api('PUT', '/subjects/' + state.courseId + '/chapter-order', { ids: ids })
        .then(function () { toast('Chapter order saved.'); return loadSubject(state.courseId, true); })
        .catch(function (err) { toast(err.message, true); });
    }
  });

  /* ------------------------------------------------------------------ editor shell */
  function renderEditor() {
    var d = state.chapter;
    if (!d) return;
    var ch = d.chapter;
    var tabs = [
      ['content', 'Content · Nội dung'],
      ['details', 'Details · Thông tin'],
      ['modules', 'Modules'],
      ['topics', 'Topics · Chủ đề'],
      ['practice', 'Practice sets']
    ];
    el.editor.innerHTML =
      '<div class="cms-editor-head">' +
        '<div>' +
          '<p class="cms-kicker">Chapter ' + ch.order + ' · ' + esc(ch.code) + ' ' + statusBadge(ch.status) + '</p>' +
          '<h2 class="cms-editor-title">' + esc(ch.titleEn) + '</h2>' +
          (ch.titleVi ? '<p class="cms-muted">' + esc(ch.titleVi) + '</p>' : '') +
        '</div>' +
        '<div class="cms-actions">' +
          actionButtons(ch.status, 'data-chapter-status', ch.id) +
          '<a class="cms-btn cms-btn--ghost" target="_blank" rel="noopener" href="' + esc(R.chapterUrl(ch.id)) + '">Preview ↗</a>' +
          (state.canReview && (ch.status === 'draft' || ch.status === 'archived') ? '<button type="button" class="cms-btn cms-btn--danger" data-delete-chapter="' + ch.id + '">Delete</button>' : '') +
        '</div>' +
      '</div>' +
      '<p class="cms-muted cms-small">Chương chỉ hiện cho thành viên khi <b>chương</b> đã xuất bản; mỗi mục nội dung cũng cần được xuất bản riêng.</p>' +
      '<nav class="cms-tabs" role="tablist">' +
        tabs.map(function (t) {
          return '<button type="button" role="tab" class="cms-tab' + (state.tab === t[0] ? ' is-active' : '') + '" data-cms-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
        }).join('') +
      '</nav>' +
      '<div id="cms-tab-body" class="cms-tab-body"></div>';

    var body = document.getElementById('cms-tab-body');
    if (state.tab === 'details') renderDetails(body);
    else if (state.tab === 'modules') renderModules(body);
    else if (state.tab === 'topics') renderTopics(body);
    else if (state.tab === 'practice') renderPracticeSets(body);
    else renderContent(body);
  }

  el.editor.addEventListener('click', function (e) {
    var tab = e.target.closest('[data-cms-tab]');
    if (tab) { state.tab = tab.getAttribute('data-cms-tab'); state.editing = null; renderEditor(); return; }

    var chStatus = e.target.closest('[data-chapter-status]');
    if (chStatus) {
      var to = chStatus.getAttribute('data-chapter-status');
      if (to === 'published' && !confirm('Publish this chapter? Members will see it together with its published content.')) return;
      api('POST', '/chapters/' + state.chapterId + '/status', { status: to })
        .then(function () { toast('Chapter moved to ' + (STATUS_LABEL[to] || to) + '.'); return refreshChapter(); })
        .catch(function (err) { toast(err.message, true); });
      return;
    }

    var del = e.target.closest('[data-delete-chapter]');
    if (del) {
      if (!confirm('Delete this chapter and all of its content? This cannot be undone.')) return;
      api('DELETE', '/chapters/' + state.chapterId)
        .then(function () { toast('Chapter deleted.'); state.chapterId = null; return loadSubject(state.courseId); })
        .catch(function (err) { toast(err.message, true); });
    }
  });

  /* ------------------------------------------------------------------ details tab */
  function renderDetails(body) {
    var ch = state.chapter.chapter;
    var editable = canEdit(ch.status);
    body.innerHTML =
      (editable ? '' : '<div class="cms-lock">Chương đã được duyệt/xuất bản. Chỉ Admin/Owner mới sửa được, hoặc đưa về Nháp trước.</div>') +
      '<form class="lesson-form cms-form" id="cms-details-form">' +
        '<div class="cms-grid-2">' +
          '<label>English title<input name="titleEn" required maxlength="255" value="' + esc(ch.titleEn) + '"></label>' +
          '<label>Tên tiếng Việt<input name="titleVi" maxlength="255" value="' + esc(ch.titleVi) + '"></label>' +
        '</div>' +
        '<label>Summary · Mô tả ngắn<textarea name="summary" rows="3">' + esc(ch.summary) + '</textarea></label>' +
        '<label>Learning objectives · Mục tiêu (one per line)<textarea name="objectives" rows="5">' + esc((ch.objectives || []).join('\n')) + '</textarea></label>' +
        '<div class="cms-actions"><button type="submit" class="button-primary"' + (editable ? '' : ' disabled') + '>Save details</button></div>' +
      '</form>';
    body.querySelector('#cms-details-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      api('PUT', '/chapters/' + state.chapterId, {
        titleEn: f.titleEn.value,
        titleVi: f.titleVi.value,
        summary: f.summary.value,
        objectives: linesToList(f.objectives.value)
      }).then(function () { toast('Chapter details saved.'); return refreshChapter(); })
        .catch(function (err) { toast(err.message, true); });
    });
  }

  /* ------------------------------------------------------------------ modules tab */
  function renderModules(body) {
    var mods = state.chapter.modules.slice();
    function draw() {
      body.innerHTML =
        '<p class="cms-muted">Bật/tắt và sắp xếp các module hiển thị trên trang chương. Module tắt sẽ bị ẩn với người học.</p>' +
        '<ol class="cms-module-list">' +
          mods.map(function (m, i) {
            return (
              '<li class="cms-module-row' + (m.enabled ? '' : ' is-off') + '">' +
                '<label class="cms-switch"><input type="checkbox" data-mod-toggle="' + i + '"' + (m.enabled ? ' checked' : '') + '><span></span></label>' +
                '<span class="cms-module-name"><strong>' + esc(m.labelEn) + '</strong> <small>' + esc(m.labelVi) + '</small></span>' +
                '<span class="cms-move">' +
                  '<button type="button" data-mod-move="' + i + '" data-dir="-1"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
                  '<button type="button" data-mod-move="' + i + '" data-dir="1"' + (i === mods.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '</span>' +
              '</li>'
            );
          }).join('') +
        '</ol>' +
        '<div class="cms-actions"><button type="button" class="button-primary" id="cms-save-modules">Save modules</button></div>';
    }
    draw();
    body.addEventListener('change', function (e) {
      var t = e.target.closest('[data-mod-toggle]');
      if (t) { mods[Number(t.getAttribute('data-mod-toggle'))].enabled = t.checked; draw(); }
    });
    body.addEventListener('click', function (e) {
      var mv = e.target.closest('[data-mod-move]');
      if (mv) {
        var i = Number(mv.getAttribute('data-mod-move'));
        if (swap(mods, i, i + Number(mv.getAttribute('data-dir')))) draw();
        return;
      }
      if (e.target.id === 'cms-save-modules') {
        api('PUT', '/chapters/' + state.chapterId + '/modules', { modules: mods.map(function (m) { return { type: m.type, enabled: m.enabled }; }) })
          .then(function () { toast('Modules saved.'); return loadChapter(state.chapterId); })
          .catch(function (err) { toast(err.message, true); });
      }
    });
  }

  /* ------------------------------------------------------------------ topics tab */
  function renderTopics(body) {
    var topics = state.chapter.topics;
    body.innerHTML =
      '<p class="cms-muted">Chủ đề dùng để chia phần lý thuyết, tạo mục lục và liên kết bài mẫu với lý thuyết.</p>' +
      '<ol class="cms-topic-list">' +
        topics.map(function (t, i) {
          return (
            '<li class="cms-topic-row" data-topic-id="' + t.id + '">' +
              '<input aria-label="English title" value="' + esc(t.titleEn) + '" data-f="titleEn">' +
              '<input aria-label="Tên tiếng Việt" value="' + esc(t.titleVi) + '" data-f="titleVi">' +
              '<span class="cms-move">' +
                '<button type="button" data-topic-move="' + i + '" data-dir="-1"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button type="button" data-topic-move="' + i + '" data-dir="1"' + (i === topics.length - 1 ? ' disabled' : '') + '>↓</button>' +
              '</span>' +
              '<button type="button" class="cms-btn cms-btn--soft" data-topic-save="' + t.id + '">Save</button>' +
              '<button type="button" class="cms-btn cms-btn--danger" data-topic-delete="' + t.id + '">Delete</button>' +
            '</li>'
          );
        }).join('') +
      '</ol>' +
      '<form class="cms-topic-row cms-topic-new" id="cms-topic-new">' +
        '<input name="titleEn" placeholder="New topic (English)" required>' +
        '<input name="titleVi" placeholder="Tên tiếng Việt">' +
        '<button type="submit" class="button-primary">＋ Add topic</button>' +
      '</form>';

    body.querySelector('#cms-topic-new').addEventListener('submit', function (e) {
      e.preventDefault();
      api('POST', '/chapters/' + state.chapterId + '/topics', { titleEn: e.target.titleEn.value, titleVi: e.target.titleVi.value })
        .then(function () { toast('Topic added.'); return loadChapter(state.chapterId); })
        .catch(function (err) { toast(err.message, true); });
    });

    body.addEventListener('click', function (e) {
      var save = e.target.closest('[data-topic-save]');
      if (save) {
        var row = save.closest('[data-topic-id]');
        api('PUT', '/topics/' + save.getAttribute('data-topic-save'), {
          titleEn: row.querySelector('[data-f="titleEn"]').value,
          titleVi: row.querySelector('[data-f="titleVi"]').value
        }).then(function () { toast('Topic saved.'); return loadChapter(state.chapterId); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      var del = e.target.closest('[data-topic-delete]');
      if (del) {
        if (!confirm('Delete this topic? Content linked to it stays, but loses its topic.')) return;
        api('DELETE', '/topics/' + del.getAttribute('data-topic-delete'))
          .then(function () { toast('Topic deleted.'); return loadChapter(state.chapterId); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      var mv = e.target.closest('[data-topic-move]');
      if (mv) {
        var ids = topics.map(function (t) { return t.id; });
        var i = Number(mv.getAttribute('data-topic-move'));
        if (!swap(ids, i, i + Number(mv.getAttribute('data-dir')))) return;
        api('PUT', '/chapters/' + state.chapterId + '/topic-order', { ids: ids })
          .then(function () { return loadChapter(state.chapterId); })
          .catch(function (err) { toast(err.message, true); });
      }
    });
  }

  /* ------------------------------------------------------------------ practice sets tab */
  function renderPracticeSets(body) {
    var d = state.chapter;
    var selected = d.quizIds.map(Number);
    body.innerHTML =
      '<p class="cms-muted">Chọn các bộ đề trong ngân hàng câu hỏi của môn sẽ hiện ở module Practice của chương này.</p>' +
      (d.subjectQuizzes.length === 0
        ? '<div class="cms-empty">Môn này chưa có bộ đề nào trong ngân hàng câu hỏi.</div>'
        : '<div class="cms-quiz-list">' +
            d.subjectQuizzes.map(function (q) {
              return '<label class="cms-quiz-row"><input type="checkbox" value="' + q.quizId + '"' + (selected.indexOf(Number(q.quizId)) !== -1 ? ' checked' : '') + '>' +
                '<span>' + esc(q.title) + '</span><small>' + Number(q.questionCount || 0) + ' questions</small></label>';
            }).join('') +
          '</div>' +
          '<div class="cms-actions"><button type="button" class="button-primary" id="cms-save-quizzes">Save practice sets</button></div>');
    var btn = body.querySelector('#cms-save-quizzes');
    if (btn) {
      btn.addEventListener('click', function () {
        var ids = Array.prototype.map.call(body.querySelectorAll('.cms-quiz-row input:checked'), function (i) { return Number(i.value); });
        api('PUT', '/chapters/' + state.chapterId + '/quizzes', { quizIds: ids })
          .then(function () { toast('Practice sets saved.'); return refreshChapter(); })
          .catch(function (err) { toast(err.message, true); });
      });
    }
  }

  /* ------------------------------------------------------------------ content tab */
  function renderContent(body) {
    if (state.editing) { renderItemForm(body); return; }
    var items = state.chapter.items;
    var counts = {};
    items.forEach(function (it) { counts[it.type] = (counts[it.type] || 0) + 1; });
    var list = items.filter(function (it) { return it.type === state.itemType; });
    var statusCount = function (s) { return items.filter(function (it) { return it.status === s; }).length; };
    var topicName = function (id) {
      var t = state.chapter.topics.find(function (x) { return x.id === id; });
      return t ? t.titleEn : '';
    };

    var bulk = [];
    if (statusCount('draft')) bulk.push(['draft', 'pending_review', 'Submit all drafts (' + statusCount('draft') + ')']);
    if (state.canReview && statusCount('pending_review')) bulk.push(['pending_review', 'approved', 'Approve all pending (' + statusCount('pending_review') + ')']);
    if (state.canReview && statusCount('approved')) bulk.push(['approved', 'published', 'Publish all approved (' + statusCount('approved') + ')']);

    body.innerHTML =
      '<div class="cms-type-bar">' +
        Object.keys(TYPE_LABEL).map(function (t) {
          return '<button type="button" class="cms-chip' + (state.itemType === t ? ' is-active' : '') + '" data-item-type="' + t + '">' + esc(TYPE_LABEL[t]) + ' <b>' + (counts[t] || 0) + '</b></button>';
        }).join('') +
      '</div>' +
      '<div class="cms-content-toolbar">' +
        '<button type="button" class="button-primary" data-new-item>＋ Add ' + esc(TYPE_LABEL[state.itemType].toLowerCase()) + '</button>' +
        '<span class="cms-actions">' + bulk.map(function (b) {
          return '<button type="button" class="cms-btn cms-btn--soft" data-bulk-from="' + b[0] + '" data-bulk-to="' + b[1] + '">' + esc(b[2]) + '</button>';
        }).join('') + '</span>' +
      '</div>' +
      (list.length === 0
        ? '<div class="cms-empty">Chưa có mục ' + esc(TYPE_LABEL[state.itemType]) + ' nào trong chương này.</div>'
        : '<ol class="cms-item-list">' + list.map(function (it, i) {
            return (
              '<li class="cms-item-row">' +
                '<span class="cms-move">' +
                  '<button type="button" data-item-move="' + i + '" data-dir="-1"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
                  '<button type="button" data-item-move="' + i + '" data-dir="1"' + (i === list.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '</span>' +
                '<div class="cms-item-main">' +
                  '<strong>' + esc(itemSummary(it)) + '</strong>' +
                  '<small>' + statusBadge(it.status) +
                    (it.topicId ? ' · ' + esc(topicName(it.topicId)) : '') +
                    ' · v' + it.version +
                    (it.ownerName ? ' · by ' + esc(it.ownerName) : '') +
                    (it.reviewerName ? ' · reviewed by ' + esc(it.reviewerName) : '') +
                    ' · source: ' + esc(it.source.type === 'club' ? 'CLB tự biên soạn' : (it.source.authorOrChannel || it.source.url || it.source.type)) +
                  '</small>' +
                '</div>' +
                '<div class="cms-actions">' +
                  (canEdit(it.status) ? '<button type="button" class="cms-btn cms-btn--soft" data-edit-item="' + it.id + '">Edit</button>' : '') +
                  actionButtons(it.status, 'data-item-status', it.id) +
                  '<button type="button" class="cms-btn cms-btn--danger" data-delete-item="' + it.id + '" title="Delete">✕</button>' +
                '</div>' +
              '</li>'
            );
          }).join('') + '</ol>');

    body.onclick = function (e) {
      var typeBtn = e.target.closest('[data-item-type]');
      if (typeBtn) { state.itemType = typeBtn.getAttribute('data-item-type'); renderContent(body); return; }
      if (e.target.closest('[data-new-item]')) { state.editing = { item: null }; renderContent(body); return; }
      var edit = e.target.closest('[data-edit-item]');
      if (edit) {
        var item = items.find(function (x) { return String(x.id) === edit.getAttribute('data-edit-item'); });
        state.editing = { item: item };
        renderContent(body);
        return;
      }
      var st = e.target.closest('[data-item-status]');
      if (st) {
        api('POST', '/items/' + st.getAttribute('data-id') + '/status', { status: st.getAttribute('data-item-status') })
          .then(function () { toast('Status updated.'); return refreshChapter(); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      var bulkBtn = e.target.closest('[data-bulk-from]');
      if (bulkBtn) {
        var to = bulkBtn.getAttribute('data-bulk-to');
        if (to === 'published' && !confirm('Publish all approved items of this chapter?')) return;
        api('POST', '/chapters/' + state.chapterId + '/items-status', { from: bulkBtn.getAttribute('data-bulk-from'), to: to })
          .then(function (r) { toast(r.count + ' item(s) updated.'); return refreshChapter(); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      var del = e.target.closest('[data-delete-item]');
      if (del) {
        if (!confirm('Delete this content item?')) return;
        api('DELETE', '/items/' + del.getAttribute('data-delete-item'))
          .then(function () { toast('Item deleted.'); return refreshChapter(); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      var mv = e.target.closest('[data-item-move]');
      if (mv) {
        var ids = list.map(function (x) { return x.id; });
        var i = Number(mv.getAttribute('data-item-move'));
        if (!swap(ids, i, i + Number(mv.getAttribute('data-dir')))) return;
        api('PUT', '/chapters/' + state.chapterId + '/item-order', { ids: ids })
          .then(function () { return loadChapter(state.chapterId); })
          .catch(function (err) { toast(err.message, true); });
      }
    };
  }

  /* ------------------------------------------------------------------ item form + live preview */
  function fieldHtml(f, value) {
    var v = value === undefined || value === null ? '' : value;
    var req = f.req ? ' required' : '';
    var label = esc(f.label) + (f.req ? ' <span class="cms-req">*</span>' : '');
    if (f.type === 'textarea') {
      return '<label>' + label + '<textarea name="' + f.k + '" rows="' + (f.rows || 3) + '"' + req + (f.md || f.latex || f.steps ? ' class="cms-mono"' : '') + '>' + esc(v) + '</textarea></label>';
    }
    if (f.type === 'select') {
      return '<label>' + label + '<select name="' + f.k + '">' + f.options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (String(v) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select></label>';
    }
    if (f.type === 'topic-slug') {
      return '<label>' + label + '<select name="' + f.k + '"><option value="">— none —</option>' + state.chapter.topics.map(function (t) {
        return '<option value="' + esc(t.slug) + '"' + (v === t.slug ? ' selected' : '') + '>' + esc(t.titleEn) + '</option>';
      }).join('') + '</select></label>';
    }
    return '<label>' + label + '<input name="' + f.k + '" type="' + (f.type === 'number' ? 'number' : 'text') + '" value="' + esc(v) + '"' + req + '></label>';
  }

  function readPayload(form, type) {
    var p = {};
    FIELDS[type].forEach(function (f) {
      var input = form.elements[f.k];
      if (!input) return;
      p[f.k] = f.steps ? linesToList(input.value) : input.value;
    });
    return p;
  }

  function renderPreview(form, type, target) {
    var p = readPayload(form, type);
    var html = '';
    FIELDS[type].forEach(function (f) {
      var v = p[f.k];
      if (!v || (Array.isArray(v) && !v.length)) return;
      var inner;
      if (f.latex) inner = R.renderMarkdown('\\[' + v + '\\]');
      else if (f.steps) inner = '<ol>' + v.map(function (s) { return '<li>' + R.renderMarkdown(s) + '</li>'; }).join('') + '</ol>';
      else if (f.md) inner = R.renderMarkdown(v);
      else inner = '<p>' + esc(v) + '</p>';
      html += '<div class="cms-preview-field"><span>' + esc(f.label.split(' (')[0]) + '</span><div class="cl-md">' + inner + '</div></div>';
    });
    target.innerHTML = html || '<p class="cms-muted">Xem trước sẽ hiện ở đây khi bạn nhập nội dung.</p>';
    typeset(target);
  }

  function renderItemForm(body) {
    var item = state.editing.item;
    var type = item ? item.type : state.itemType;
    var p = item ? item.payload : {};
    var src = item ? item.source : { type: 'club' };
    var topics = state.chapter.topics;

    body.onclick = null;
    body.innerHTML =
      '<div class="cms-form-head">' +
        '<h3>' + (item ? 'Edit ' : 'New ') + esc(TYPE_LABEL[type].toLowerCase()) + (item ? ' <small>v' + item.version + ' · ' + statusBadge(item.status) + '</small>' : '') + '</h3>' +
        '<button type="button" class="cms-btn cms-btn--ghost" id="cms-cancel-item">← Back to list</button>' +
      '</div>' +
      (item && state.canReview && ['approved', 'published'].indexOf(item.status) !== -1
        ? '<div class="cms-lock">Mục này đang ' + esc(STATUS_LABEL[item.status]) + '. Lưu thay đổi sẽ áp dụng ngay và tăng phiên bản.</div>' : '') +
      '<div class="cms-item-editor">' +
        '<form class="lesson-form cms-form" id="cms-item-form" novalidate>' +
          '<div class="cms-errors" id="cms-item-errors" hidden></div>' +
          (type === 'example' ? '' :
            '<label>Topic · Chủ đề<select name="topicId"><option value="">— none —</option>' + topics.map(function (t) {
              return '<option value="' + t.id + '"' + (item && item.topicId === t.id ? ' selected' : '') + '>' + esc(t.titleEn) + '</option>';
            }).join('') + '</select></label>') +
          FIELDS[type].map(function (f) {
            var v = p[f.k];
            if (f.steps && Array.isArray(v)) v = v.join('\n');
            return fieldHtml(f, v);
          }).join('') +
          '<fieldset class="cms-source"><legend>Source · Nguồn</legend>' +
            '<div class="cms-grid-2">' +
              '<label>Source type<select name="source_type">' +
                [['club', 'CLB tự biên soạn'], ['external', 'External link · Nguồn ngoài'], ['licensed', 'Licensed / permitted · Được cấp phép']].map(function (o) {
                  return '<option value="' + o[0] + '"' + (src.type === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
                }).join('') + '</select></label>' +
              '<label>Author / channel<input name="author_or_channel" value="' + esc(src.authorOrChannel || '') + '"></label>' +
            '</div>' +
            '<label>Original link<input name="source_url" placeholder="https://…" value="' + esc(src.url || '') + '"></label>' +
            '<label>Licence / permission note<input name="license_note" value="' + esc(src.license || '') + '"></label>' +
          '</fieldset>' +
          '<div class="cms-actions"><button type="submit" class="button-primary">' + (item ? 'Save changes' : 'Create as draft') + '</button></div>' +
        '</form>' +
        '<aside class="cms-preview"><p class="cms-preview-title">Live preview</p><div id="cms-item-preview"></div></aside>' +
      '</div>';

    var form = body.querySelector('#cms-item-form');
    var preview = body.querySelector('#cms-item-preview');
    var errorsBox = body.querySelector('#cms-item-errors');
    var timer = null;
    renderPreview(form, type, preview);
    form.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { renderPreview(form, type, preview); }, 250);
    });

    body.querySelector('#cms-cancel-item').addEventListener('click', function () {
      state.editing = null;
      renderContent(body);
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = readPayload(form, type);
      var topicSlug = payload.topic_slug;
      var topicId = form.elements.topicId ? form.elements.topicId.value : '';
      if (type === 'example' && topicSlug) {
        var t = topics.find(function (x) { return x.slug === topicSlug; });
        topicId = t ? t.id : '';
      }
      var bodyData = {
        type: type,
        topicId: topicId || null,
        payload: payload,
        source_type: form.elements.source_type.value,
        author_or_channel: form.elements.author_or_channel.value,
        source_url: form.elements.source_url.value,
        license_note: form.elements.license_note.value
      };
      var req = item ? api('PUT', '/items/' + item.id, bodyData) : api('POST', '/chapters/' + state.chapterId + '/items', bodyData);
      req.then(function () {
        toast(item ? 'Changes saved.' : 'Draft created.');
        state.editing = null;
        return refreshChapter();
      }).catch(function (err) {
        errorsBox.hidden = false;
        errorsBox.innerHTML = '<strong>' + esc(err.message) + '</strong>' +
          (err.errors && err.errors.length ? '<ul>' + err.errors.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '');
        errorsBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });
  }

  /* ------------------------------------------------------------------ new chapter + subject overview */
  el.newChapterBtn.addEventListener('click', function () {
    if (!state.courseId) return;
    state.mode = 'new-chapter';
    renderChapterList();
    el.editor.innerHTML =
      '<div class="cms-form-head"><h3>New chapter</h3></div>' +
      '<form class="lesson-form cms-form" id="cms-new-chapter">' +
        '<div class="cms-grid-2">' +
          '<label>English title <span class="cms-req">*</span><input name="titleEn" required maxlength="255"></label>' +
          '<label>Tên tiếng Việt<input name="titleVi" maxlength="255"></label>' +
        '</div>' +
        '<label>Summary · Mô tả ngắn<textarea name="summary" rows="3"></textarea></label>' +
        '<p class="cms-muted cms-small">Chương mới được thêm vào cuối danh sách ở trạng thái Nháp, với bộ module mặc định của môn Toán.</p>' +
        '<div class="cms-actions"><button type="submit" class="button-primary">Create chapter</button></div>' +
      '</form>';
    el.editor.querySelector('#cms-new-chapter').addEventListener('submit', function (e) {
      e.preventDefault();
      api('POST', '/subjects/' + state.courseId + '/chapters', {
        titleEn: e.target.titleEn.value,
        titleVi: e.target.titleVi.value,
        summary: e.target.summary.value
      }).then(function (r) {
        toast('Chapter created.');
        state.tab = 'details';
        return loadSubject(state.courseId, true).then(function () { return loadChapter(r.id); });
      }).catch(function (err) { toast(err.message, true); });
    });
  });

  el.profileBtn.addEventListener('click', function () {
    if (!state.subject) return;
    state.mode = 'profile';
    renderChapterList();
    var pr = state.subject.profile;
    var locked = !state.canReview;
    el.editor.innerHTML =
      '<div class="cms-form-head"><h3>Subject overview · ' + esc(state.subject.subject.code) + '</h3></div>' +
      (locked ? '<div class="cms-lock">Chỉ Admin/Owner mới thay đổi được phần tổng quan môn học và công tắc bật/tắt.</div>' : '') +
      '<form class="lesson-form cms-form" id="cms-profile-form">' +
        '<label class="cms-inline-check"><input type="checkbox" name="enabled"' + (pr.enabled ? ' checked' : '') + '> Turn on chapter-based learning for this subject</label>' +
        '<label>Overview (Markdown)<textarea name="overviewMd" rows="6" class="cms-mono">' + esc(pr.overviewMd) + '</textarea></label>' +
        '<div class="cms-grid-2">' +
          '<label>Learning goals (one per line)<textarea name="objectives" rows="6">' + esc(pr.objectives.join('\n')) + '</textarea></label>' +
          '<label>Prerequisites (one per line)<textarea name="prerequisites" rows="6">' + esc(pr.prerequisites.join('\n')) + '</textarea></label>' +
        '</div>' +
        '<label>Exam format · Cấu trúc thi (Markdown)<textarea name="examInfoMd" rows="5" class="cms-mono">' + esc(pr.examInfoMd) + '</textarea></label>' +
        '<label class="cms-inline-check"><input type="checkbox" name="examInfoVerified"' + (pr.examInfoVerified ? ' checked' : '') + '> Exam format verified by the Academic team (only then it is shown)</label>' +
        '<div class="cms-actions"><button type="submit" class="button-primary"' + (locked ? ' disabled' : '') + '>Save overview</button></div>' +
      '</form>';
    el.editor.querySelector('#cms-profile-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      api('PUT', '/subjects/' + state.courseId + '/profile', {
        enabled: f.enabled.checked,
        overviewMd: f.overviewMd.value,
        objectives: linesToList(f.objectives.value),
        prerequisites: linesToList(f.prerequisites.value),
        examInfoMd: f.examInfoMd.value,
        examInfoVerified: f.examInfoVerified.checked
      }).then(function () {
        toast('Subject overview saved.');
        return loadSubject(state.courseId, true);
      }).catch(function (err) { toast(err.message, true); });
    });
  });

  el.subjectSelect.addEventListener('change', function () {
    loadSubject(el.subjectSelect.value).catch(function (err) { toast(err.message, true); });
  });

  // Load lazily the first time the page is opened
  function ensureLoaded() {
    if (state.loaded) return;
    state.loaded = true;
    loadSubjects();
  }
  document.querySelectorAll('[data-page-target="chapters"]').forEach(function (a) {
    a.addEventListener('click', ensureLoaded);
  });
  if (!root.hidden || window.location.hash === '#page-chapters') {
    if (window.location.hash === '#page-chapters') {
      var link = document.querySelector('[data-page-target="chapters"]');
      if (link) link.click();
    }
    ensureLoaded();
  }
});
