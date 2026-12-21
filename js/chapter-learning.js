/**
 * js/chapter-learning.js
 * Chapter Learning page (/pages/subjects/chapter.html?id=<chapterId>&m=<module>)
 *
 * Layout (desktop): chapter list (left, collapsible) | active module content (middle) | "On this page" TOC (right).
 * Modules come from the chapter's configuration (GET /api/chapters/:id → modules[]), so each chapter
 * can enable / disable / reorder them from the CMS without changing this file.
 */
;(function () {
  'use strict';

  var R = window.Lib95 && window.Lib95.chapterRender;
  if (!R) return;
  var esc = R.escapeHtml;

  var NAV_COLLAPSED_KEY = 'lib95:chapters:navCollapsed';

  var MODULE_ICONS = {
    theory: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    videos: '<polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2"></rect>',
    vocabulary: '<path d="M4 7V4h16v3"></path><path d="M9 20h6"></path><path d="M12 4v16"></path>',
    cheatsheet: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="9" y1="13" x2="15" y2="13"></line><line x1="9" y1="17" x2="15" y2="17"></line>',
    quick_reference: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline>',
    mistakes: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>',
    examples: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>',
    practice: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>',
    chapter_test: '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
    visual: '<rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline>',
    converter: '<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>',
    syntax: '<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline>',
    code_examples: '<rect x="2" y="4" width="20" height="16" rx="2"></rect><polyline points="7 10 10 13 7 16"></polyline><line x1="12" y1="16" x2="17" y2="16"></line>',
    debugging: '<path d="M8 2l1.88 1.88"></path><path d="M14.12 3.88L16 2"></path><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"></path><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6z"></path><path d="M12 20v-9"></path>',
    predict_output: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>',
    challenges: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M4 22h16"></path><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"></path>'
  };

  var DEBUG_LABELS = { syntax: 'Syntax error', runtime: 'Runtime error', logic: 'Logic error' };

  var MISTAKE_LABELS = {
    concept: 'Concept · Khái niệm',
    calculation: 'Calculation · Tính toán',
    reading: 'Reading the question · Đọc đề',
    condition: 'Conditions · Điều kiện áp dụng'
  };

  var LEVEL_LABELS = { basic: 'Basic · Cơ bản', medium: 'Medium · Trung bình', advanced: 'Advanced · Nâng cao' };
  var KIND_LABELS = { definition: 'Definition', theorem: 'Theorem', note: 'Note', text: '' };

  var params = new URLSearchParams(window.location.search);
  var chapterId = parseInt(params.get('id'), 10);

  var state = {
    data: null,
    module: (params.get('m') || '').trim(),
    vocabQuery: '',
    vocabTopic: 'all',
    mistakeFilter: 'all',
    debugFilter: 'all',
    visualStep: {}
  };

  var el = {
    status: document.getElementById('cl-status'),
    statusTitle: document.getElementById('cl-status-title'),
    statusDesc: document.getElementById('cl-status-desc'),
    page: document.getElementById('cl-page'),
    crumbSubject: document.getElementById('cl-crumb-subject'),
    crumbChapter: document.getElementById('cl-crumb-chapter'),
    kicker: document.getElementById('cl-kicker'),
    title: document.getElementById('cl-title'),
    titleVi: document.getElementById('cl-title-vi'),
    summary: document.getElementById('cl-summary'),
    prev: document.getElementById('cl-prev'),
    next: document.getElementById('cl-next'),
    objectives: document.getElementById('cl-objectives'),
    objectivesList: document.getElementById('cl-objectives-list'),
    tabs: document.getElementById('cl-module-tabs'),
    layout: document.getElementById('cl-layout'),
    chapterNav: document.getElementById('cl-chapter-nav'),
    chapterList: document.getElementById('cl-chapter-list'),
    navOpen: document.getElementById('cl-chapter-nav-open'),
    navClose: document.getElementById('cl-chapter-nav-close'),
    body: document.getElementById('cl-module-body'),
    toc: document.getElementById('cl-toc'),
    tocList: document.getElementById('cl-toc-list')
  };

  /* ------------------------------------------------------------------ helpers */
  function showStatus(title, desc) {
    if (el.page) el.page.hidden = true;
    if (!el.status) return;
    el.status.hidden = false;
    el.statusTitle.textContent = title;
    el.statusDesc.textContent = desc || '';
  }

  function getToken() {
    try { return localStorage.getItem('token') || ''; } catch (e) { return ''; }
  }

  function icon(type) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (MODULE_ICONS[type] || '') + '</svg>';
  }

  function md(text) { return R.renderMarkdown(text); }

  function sourceLine(item) {
    var s = item.source || {};
    var parts = [];
    if (s.type === 'club') parts.push('CLB tự biên soạn');
    if (s.authorOrChannel && s.type !== 'club') parts.push(esc(s.authorOrChannel));
    if (s.url) parts.push('<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">Nguồn gốc ↗</a>');
    if (s.license) parts.push(esc(s.license));
    return parts.length ? '<p class="cl-source">Nguồn: ' + parts.join(' · ') + '</p>' : '';
  }

  function emptyState(title, text) {
    return '<div class="sub-inline-empty"><strong>' + esc(title) + '</strong><p>' + esc(text) + '</p></div>';
  }

  function slug(prefix, value) {
    return prefix + '-' + String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function setToc(entries) {
    if (!el.tocList) return;
    var empty = !entries || entries.length === 0;
    el.layout.classList.toggle('is-toc-empty', empty);
    if (empty) {
      el.toc.classList.add('is-empty');
      el.tocList.innerHTML = '';
      return;
    }
    el.toc.classList.remove('is-empty');
    el.tocList.innerHTML = entries.map(function (e) {
      return '<li class="cl-toc-item' + (e.level === 2 ? ' is-sub' : '') + '"><a href="#' + esc(e.id) + '" data-toc-target="' + esc(e.id) + '">' + e.label + '</a></li>';
    }).join('');
  }

  function topicById(id) {
    var topics = (state.data && state.data.topics) || [];
    for (var i = 0; i < topics.length; i++) if (topics[i].id === id) return topics[i];
    return null;
  }

  /* ------------------------------------------------------------------ module renderers */
  function renderTheory(content, topics) {
    var items = content.theory;
    if (items.length === 0) return { html: emptyState('Theory is being written', 'Phần lý thuyết của chương này đang được biên soạn.'), toc: [] };

    var groups = topics.map(function (t) { return { topic: t, items: [] }; });
    var other = { topic: null, items: [] };
    items.forEach(function (it) {
      var g = groups.find(function (x) { return x.topic.id === it.topicId; });
      (g || other).items.push(it);
    });
    if (other.items.length) groups.push(other);

    var toc = [];
    var html = groups.filter(function (g) { return g.items.length; }).map(function (g) {
      var tid = g.topic ? 'topic-' + g.topic.slug : 'topic-other';
      var label = g.topic ? esc(g.topic.titleEn) : 'Other';
      toc.push({ id: tid, label: label, level: 1 });
      return (
        '<section class="cl-topic" id="' + esc(tid) + '">' +
          '<h2 class="cl-topic-title">' + label + (g.topic && g.topic.titleVi ? ' <span class="cl-title-vi">· ' + esc(g.topic.titleVi) + '</span>' : '') + '</h2>' +
          g.items.map(function (it) {
            var bid = 'theory-' + it.id;
            toc.push({ id: bid, label: esc(it.data.heading), level: 2 });
            var kind = KIND_LABELS[it.data.kind] || '';
            return (
              '<article class="cl-block cl-block--' + esc(it.data.kind || 'text') + '" id="' + bid + '">' +
                '<header class="cl-block-head">' +
                  (kind ? '<span class="cl-kind-badge">' + esc(kind) + '</span>' : '') +
                  '<h3 class="cl-block-title">' + esc(it.data.heading) + '</h3>' +
                  R.statusBadge(it.status) +
                '</header>' +
                '<div class="cl-md">' + md(it.data.body_md) + '</div>' +
              '</article>'
            );
          }).join('') +
        '</section>'
      );
    }).join('');

    var sources = items.length ? sourceLine(items[0]) : '';
    return { html: html + sources, toc: toc };
  }

  function renderVideos(content) {
    var videos = content.videos;
    var lectures = content.lectures;
    if (videos.length === 0 && lectures.length === 0) {
      return { html: emptyState('No videos yet', 'Video bài giảng cho chương này sẽ được Ban Học thuật chọn lọc và gắn vào đây.'), toc: [] };
    }
    var toc = [];
    var html = '';
    if (videos.length) {
      toc.push({ id: 'videos-curated', label: 'Curated videos', level: 1 });
      html += '<h2 class="cl-topic-title" id="videos-curated">Curated videos · Video chọn lọc</h2><div class="cl-video-grid">' +
        videos.map(function (v) {
          var d = v.data;
          var thumb = d.youtube_id ? 'https://i.ytimg.com/vi/' + encodeURIComponent(d.youtube_id) + '/hqdefault.jpg' : '';
          var meta = [d.channel, d.duration_min ? d.duration_min + ' min' : '', d.language ? d.language.toUpperCase() : ''].filter(Boolean).join(' · ');
          return (
            '<article class="cl-video-card" data-video-id="' + v.id + '">' +
              '<div class="cl-video-frame" data-yt="' + esc(d.youtube_id || '') + '">' +
                (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy">' : '<div class="sub-video-thumb-fallback"></div>') +
              '</div>' +
              '<div class="cl-video-info">' +
                '<h4>' + esc(d.title) + R.statusBadge(v.status) + '</h4>' +
                (meta ? '<p class="cl-muted">' + esc(meta) + '</p>' : '') +
                (d.covers ? '<p class="cl-small">Covers: ' + esc(d.covers) + '</p>' : '') +
                '<div class="cl-actions">' +
                  (d.youtube_id ? '<button type="button" class="sub-btn-primary" data-play-yt="' + esc(d.youtube_id) + '">▶ Watch here</button>' : '') +
                  '<a class="sub-btn-soft" href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a>' +
                '</div>' +
              '</div>' +
            '</article>'
          );
        }).join('') + '</div>';
    }
    if (lectures.length) {
      toc.push({ id: 'videos-lectures', label: 'Club lectures', level: 1 });
      html += '<h2 class="cl-topic-title" id="videos-lectures">Club lectures · Bài giảng của CLB</h2><div class="cl-video-grid">' +
        lectures.map(function (l) {
          return (
            '<a class="cl-video-card cl-video-card--link" href="' + esc(l.watchUrl) + '">' +
              '<div class="cl-video-frame">' + (l.thumbnailUrl ? '<img src="' + esc(l.thumbnailUrl) + '" alt="" loading="lazy">' : '<div class="sub-video-thumb-fallback"></div>') + '</div>' +
              '<div class="cl-video-info"><h4>' + esc(l.title) + '</h4>' +
              (l.durationMin ? '<p class="cl-muted">' + l.durationMin + ' min</p>' : '') + '</div>' +
            '</a>'
          );
        }).join('') + '</div>';
    }
    return { html: html, toc: toc };
  }

  function renderVocabulary(content) {
    var all = content.vocabulary;
    if (all.length === 0) return { html: emptyState('No vocabulary yet', 'Từ vựng Anh–Việt của chương đang được biên soạn.'), toc: [] };
    var topicsUsed = [];
    all.forEach(function (v) {
      if (v.topicId && topicsUsed.indexOf(v.topicId) === -1) topicsUsed.push(v.topicId);
    });
    var q = state.vocabQuery.trim().toLowerCase();
    var list = all.filter(function (v) {
      if (state.vocabTopic !== 'all' && String(v.topicId) !== state.vocabTopic) return false;
      if (!q) return true;
      var d = v.data;
      return (d.term_en + ' ' + d.meaning_vi + ' ' + d.explanation).toLowerCase().indexOf(q) !== -1;
    });

    var toolbar =
      '<div class="cl-toolbar">' +
        '<div class="sub-inline-search"><input type="search" id="cl-vocab-search" placeholder="Search term or meaning…" value="' + esc(state.vocabQuery) + '" autocomplete="off" aria-label="Search vocabulary"></div>' +
        (topicsUsed.length
          ? '<select id="cl-vocab-topic" class="sub-select" aria-label="Filter by topic"><option value="all">All topics</option>' +
            topicsUsed.map(function (id) {
              var t = topicById(id);
              return '<option value="' + id + '"' + (String(id) === state.vocabTopic ? ' selected' : '') + '>' + esc(t ? t.titleEn : 'Topic ' + id) + '</option>';
            }).join('') + '</select>'
          : '') +
        '<span class="sub-count-pill">' + list.length + ' / ' + all.length + ' terms</span>' +
      '</div>';

    var rows = list.length
      ? '<div class="cl-vocab-list">' + list.map(function (v) {
          var d = v.data;
          return (
            '<article class="cl-vocab-item">' +
              '<div class="cl-vocab-term"><strong lang="en">' + esc(d.term_en) + '</strong><span>' + esc(d.meaning_vi) + '</span>' + R.statusBadge(v.status) + '</div>' +
              (d.explanation ? '<p class="cl-vocab-expl">' + esc(d.explanation) + '</p>' : '') +
              (d.example ? '<p class="cl-vocab-example" lang="en"><span>e.g.</span> ' + esc(d.example) + '</p>' : '') +
            '</article>'
          );
        }).join('') + '</div>'
      : emptyState('No matching terms', 'Thử từ khóa khác hoặc bỏ bộ lọc chủ đề.');

    return { html: toolbar + '<div id="cl-vocab-results">' + rows + '</div>', toc: [] };
  }

  function renderFormulas(content, moduleType) {
    var items = content.formulas;
    var refs = moduleType === 'quick_reference' ? (content.references || []) : [];
    if (refs.length) return renderReferences(refs, items, moduleType);
    if (items.length === 0) return { html: emptyState('No formulas yet', 'Bảng tổng hợp nhanh của chương đang được biên soạn.'), toc: [] };
    var groups = [];
    var byName = {};
    items.forEach(function (f) {
      var g = f.data.group || 'General';
      if (!byName[g]) { byName[g] = { name: g, items: [] }; groups.push(byName[g]); }
      byName[g].items.push(f);
    });
    var toc = [];
    var html =
      '<div class="cl-toolbar cl-no-print">' +
        '<p class="cl-muted">Công thức, điều kiện áp dụng và ví dụ ngắn, nhóm theo dạng bài.</p>' +
        '<button type="button" class="sub-btn-primary" id="cl-print-cheatsheet">⬇ Download PDF</button>' +
      '</div>' +
      '<h2 class="cl-print-title">' + esc(state.data.subject.code) + ' · Chapter ' + state.data.chapter.order + ' · ' + esc(state.data.chapter.titleEn) + ' – ' + (moduleType === 'quick_reference' ? 'Quick Reference' : 'Cheat Sheet') + '</h2>' +
      groups.map(function (g) {
        var gid = slug('formula', g.name);
        toc.push({ id: gid, label: esc(g.name), level: 1 });
        return (
          '<section class="cl-topic" id="' + esc(gid) + '">' +
            '<h2 class="cl-topic-title">' + esc(g.name) + '</h2>' +
            '<div class="cl-formula-grid">' +
              g.items.map(function (f) {
                var d = f.data;
                return (
                  '<article class="cl-formula-card">' +
                    '<h4>' + esc(d.name) + R.statusBadge(f.status) + '</h4>' +
                    '<div class="cl-formula-math">' + esc('\\[' + d.latex + '\\]') + '</div>' +
                    (d.conditions ? '<div class="cl-formula-row"><span>Conditions</span><div class="cl-md">' + md(d.conditions) + '</div></div>' : '') +
                    (d.example ? '<div class="cl-formula-row"><span>Example</span><div class="cl-md">' + md(d.example) + '</div></div>' : '') +
                  '</article>'
                );
              }).join('') +
            '</div>' +
          '</section>'
        );
      }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderMistakes(content) {
    var all = content.mistakes;
    if (all.length === 0) return { html: emptyState('No common mistakes yet', 'Các lỗi thường gặp của chương đang được tổng hợp.'), toc: [] };
    var cats = Object.keys(MISTAKE_LABELS).filter(function (c) { return all.some(function (m) { return m.data.category === c; }); });
    var list = state.mistakeFilter === 'all' ? all : all.filter(function (m) { return m.data.category === state.mistakeFilter; });
    var toc = [];
    var chips =
      '<div class="cl-chips" role="group" aria-label="Filter mistakes by type">' +
        '<button type="button" class="cl-chip' + (state.mistakeFilter === 'all' ? ' is-active' : '') + '" data-mistake-filter="all">All (' + all.length + ')</button>' +
        cats.map(function (c) {
          var n = all.filter(function (m) { return m.data.category === c; }).length;
          return '<button type="button" class="cl-chip' + (state.mistakeFilter === c ? ' is-active' : '') + '" data-mistake-filter="' + c + '">' + esc(MISTAKE_LABELS[c]) + ' (' + n + ')</button>';
        }).join('') +
      '</div>';
    var html = chips + list.map(function (m) {
      var d = m.data;
      var id = 'mistake-' + m.id;
      toc.push({ id: id, label: esc(d.title), level: 1 });
      return (
        '<article class="cl-mistake" id="' + id + '">' +
          '<header class="cl-block-head"><span class="cl-kind-badge cl-kind-badge--' + esc(d.category) + '">' + esc(MISTAKE_LABELS[d.category] || d.category) + '</span>' +
          '<h3 class="cl-block-title">' + esc(d.title) + '</h3>' + R.statusBadge(m.status) + '</header>' +
          '<div class="cl-mistake-compare">' +
            '<div class="cl-mistake-wrong"><span>✗ Sai</span><div class="cl-md">' + md(d.wrong) + '</div></div>' +
            '<div class="cl-mistake-right"><span>✓ Đúng</span><div class="cl-md">' + md(d.right) + '</div></div>' +
          '</div>' +
          (d.why ? '<p class="cl-mistake-note"><strong>Vì sao dễ sai:</strong> ' + R.renderInline(d.why) + '</p>' : '') +
          (d.avoid ? '<p class="cl-mistake-note"><strong>Cách phòng tránh:</strong> ' + R.renderInline(d.avoid) + '</p>' : '') +
        '</article>'
      );
    }).join('') + sourceLine(all[0]);
    return { html: html, toc: toc };
  }

  function renderExamples(content, topics) {
    var items = content.examples;
    if (items.length === 0) return { html: emptyState('No worked examples yet', 'Bài mẫu có lời giải từng bước đang được biên soạn.'), toc: [] };
    var toc = [];
    var html = '<p class="cl-muted">Hãy tự làm trước, sau đó mở gợi ý hoặc lời giải để đối chiếu.</p>' +
      items.map(function (ex, i) {
        var d = ex.data;
        var id = 'example-' + ex.id;
        toc.push({ id: id, label: 'Example ' + (i + 1) + ': ' + esc(d.title), level: 1 });
        var topic = null;
        if (d.topic_slug) topic = topics.find(function (t) { return t.slug === d.topic_slug; }) || null;
        return (
          '<article class="cl-example" id="' + id + '">' +
            '<header class="cl-block-head">' +
              '<span class="cl-kind-badge">Example ' + (i + 1) + '</span>' +
              '<h3 class="cl-block-title">' + esc(d.title) + '</h3>' +
              '<span class="cl-level cl-level--' + esc(d.level) + '">' + esc(LEVEL_LABELS[d.level] || d.level) + '</span>' +
              R.statusBadge(ex.status) +
            '</header>' +
            (d.kind ? '<p class="cl-small cl-muted">Dạng bài: ' + esc(d.kind) + '</p>' : '') +
            '<div class="cl-example-problem cl-md">' + md(d.problem) + '</div>' +
            '<div class="cl-actions">' +
              (d.hint ? '<button type="button" class="sub-btn-soft" data-toggle="hint-' + ex.id + '" aria-expanded="false">💡 Show hint</button>' : '') +
              '<button type="button" class="sub-btn-primary" data-toggle="sol-' + ex.id + '" aria-expanded="false">Show solution</button>' +
              (topic ? '<button type="button" class="sub-btn-soft" data-goto-topic="' + esc(topic.slug) + '">Review theory: ' + esc(topic.titleEn) + '</button>' : '') +
            '</div>' +
            (d.hint ? '<div class="cl-reveal cl-hint cl-md" id="hint-' + ex.id + '" hidden>' + md(d.hint) + '</div>' : '') +
            '<div class="cl-reveal cl-solution" id="sol-' + ex.id + '" hidden>' +
              '<ol class="cl-steps">' + d.solution_steps.map(function (s) { return '<li class="cl-md">' + md(s) + '</li>'; }).join('') + '</ol>' +
              '<div class="cl-answer"><span>Answer · Đáp án</span><div class="cl-md">' + md(d.answer) + '</div></div>' +
            '</div>' +
          '</article>'
        );
      }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  /* ------------------------------------------------------------------ Phase 5: CSI106 modules */
  function formulaCardHtml(f) {
    var d = f.data;
    return (
      '<article class="cl-formula-card">' +
        '<h4>' + esc(d.name) + R.statusBadge(f.status) + '</h4>' +
        '<div class="cl-formula-math">' + esc('\\[' + d.latex + '\\]') + '</div>' +
        (d.conditions ? '<div class="cl-formula-row"><span>Conditions</span><div class="cl-md">' + md(d.conditions) + '</div></div>' : '') +
        (d.example ? '<div class="cl-formula-row"><span>Example</span><div class="cl-md">' + md(d.example) + '</div></div>' : '') +
      '</article>'
    );
  }

  // Quick Reference: tables / short lists (reference items) + any formulas, printable like the cheat sheet
  function renderReferences(refs, formulas, moduleType) {
    var groups = [];
    var byName = {};
    refs.concat(formulas).forEach(function (it) {
      var g = it.data.group || 'General';
      if (!byName[g]) { byName[g] = { name: g, items: [] }; groups.push(byName[g]); }
      byName[g].items.push(it);
    });
    var toc = [];
    var html =
      '<div class="cl-toolbar cl-no-print">' +
        '<p class="cl-muted">Bảng tra cứu nhanh của chương: in ra hoặc lưu PDF để mang theo khi ôn.</p>' +
        '<button type="button" class="sub-btn-primary" id="cl-print-cheatsheet">⬇ Download PDF</button>' +
      '</div>' +
      '<h2 class="cl-print-title">' + esc(state.data.subject.code) + ' · Chapter ' + state.data.chapter.order + ' · ' + esc(state.data.chapter.titleEn) + ' – Quick Reference</h2>' +
      groups.map(function (g) {
        var gid = slug('ref', g.name);
        toc.push({ id: gid, label: esc(g.name), level: 1 });
        return (
          '<section class="cl-topic" id="' + esc(gid) + '">' +
            '<h2 class="cl-topic-title">' + esc(g.name) + '</h2>' +
            '<div class="cl-ref-grid">' +
              g.items.map(function (it) {
                if (it.type === 'formula') return formulaCardHtml(it);
                return '<article class="cl-ref-card"><h4>' + esc(it.data.title) + R.statusBadge(it.status) + '</h4><div class="cl-md">' + md(it.data.body_md) + '</div></article>';
              }).join('') +
            '</div>' +
          '</section>'
        );
      }).join('') + sourceLine(refs[0]);
    return { html: html, toc: toc };
  }

  function renderVisuals(content) {
    var items = content.visuals || [];
    if (items.length === 0) return { html: emptyState('No visual lessons yet', 'Hình minh họa và mô phỏng từng bước của chương đang được biên soạn.'), toc: [] };
    var toc = [];
    var html = items.map(function (it) {
      var d = it.data;
      var id = 'visual-' + it.id;
      toc.push({ id: id, label: esc(d.title), level: 1 });
      var steps = d.steps || [];
      var cur = Math.min(state.visualStep[it.id] || 0, Math.max(0, steps.length - 1));
      return (
        '<article class="cl-visual" id="' + id + '">' +
          '<header class="cl-block-head"><h3 class="cl-block-title">' + esc(d.title) + '</h3>' + R.statusBadge(it.status) + '</header>' +
          (d.image_url ? '<figure class="cl-visual-figure"><img src="' + esc(d.image_url) + '" alt="' + esc(d.alt || '') + '" loading="lazy"></figure>' : '') +
          (d.body_md ? '<div class="cl-md">' + md(d.body_md) + '</div>' : '') +
          (steps.length
            ? '<div class="cl-stepper" data-stepper="' + it.id + '">' +
                '<div class="cl-stepper-head"><strong>Step ' + (cur + 1) + ' / ' + steps.length + '</strong>' +
                  '<span class="cl-stepper-dots">' + steps.map(function (_, i) {
                    return '<button type="button" class="' + (i === cur ? 'is-current' : (i < cur ? 'is-done' : '')) + '" data-step-go="' + i + '" aria-label="Step ' + (i + 1) + '"></button>';
                  }).join('') + '</span></div>' +
                '<div class="cl-stepper-body cl-md">' + md(steps[cur]) + '</div>' +
                '<div class="cl-actions">' +
                  '<button type="button" class="sub-btn-soft" data-step-go="' + (cur - 1) + '"' + (cur === 0 ? ' disabled' : '') + '>← Previous</button>' +
                  '<button type="button" class="sub-btn-primary" data-step-go="' + (cur + 1) + '"' + (cur === steps.length - 1 ? ' disabled' : '') + '>Next step →</button>' +
                '</div>' +
              '</div>'
            : '') +
        '</article>'
      );
    }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderConverter() {
    if (!window.Lib95.numberConverter) return { html: emptyState('Converter unavailable', 'Không tải được công cụ đổi hệ cơ số.'), toc: [] };
    return {
      html:
        '<p class="cl-muted">Nhập một số, chọn hệ nguồn và hệ đích. Công cụ hiện từng bước: khai triển theo vị trí, chia liên tiếp, nhóm bit, và bù 2 cho số âm.</p>' +
        '<div id="cl-converter-root" class="cl-converter"></div>',
      toc: [],
      after: function () {
        window.Lib95.numberConverter.mount(document.getElementById('cl-converter-root'));
        R.typeset(el.body);
      }
    };
  }

  /* ------------------------------------------------------------------ Phase 5: PFP191 modules */
  function code(src, opts) { return R.codeBlock(src, opts); }

  function toggleBtn(targetId, show, hide, primary) {
    return '<button type="button" class="' + (primary ? 'sub-btn-primary' : 'sub-btn-soft') + '" data-toggle="' + targetId + '" data-label-show="' + esc(show) + '" data-label-hide="' + esc(hide) + '" aria-expanded="false">' + esc(show) + '</button>';
  }

  function renderSyntax(content) {
    var items = content.syntax || [];
    if (items.length === 0) return { html: emptyState('No syntax notes yet', 'Bảng cú pháp của chương đang được biên soạn.'), toc: [] };
    var groups = [];
    var byName = {};
    items.forEach(function (it) {
      var g = it.data.group || 'General';
      if (!byName[g]) { byName[g] = { name: g, items: [] }; groups.push(byName[g]); }
      byName[g].items.push(it);
    });
    var toc = [];
    var html =
      '<div class="cl-toolbar cl-no-print"><p class="cl-muted">Cú pháp hay dùng trong chương. Bấm Copy để chép code vào editor của bạn.</p>' +
      '<button type="button" class="sub-btn-primary" id="cl-print-cheatsheet">⬇ Download PDF</button></div>' +
      '<h2 class="cl-print-title">' + esc(state.data.subject.code) + ' · Chapter ' + state.data.chapter.order + ' · ' + esc(state.data.chapter.titleEn) + ' – Syntax Reference</h2>' +
      groups.map(function (g) {
        var gid = slug('syntax', g.name);
        toc.push({ id: gid, label: esc(g.name), level: 1 });
        return '<section class="cl-topic" id="' + esc(gid) + '"><h2 class="cl-topic-title">' + esc(g.name) + '</h2><div class="cl-syntax-grid">' +
          g.items.map(function (it) {
            var d = it.data;
            return '<article class="cl-syntax-card"><h4>' + esc(d.title) + R.statusBadge(it.status) + '</h4>' +
              code(d.code, { lang: d.language }) +
              (d.explanation_md ? '<div class="cl-md">' + md(d.explanation_md) + '</div>' : '') +
              (d.notes ? '<p class="cl-small cl-muted">⚠ ' + R.renderInline(d.notes) + '</p>' : '') +
            '</article>';
          }).join('') + '</div></section>';
      }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderCodeExamples(content) {
    var items = content.codeExamples || [];
    if (items.length === 0) return { html: emptyState('No code examples yet', 'Ví dụ code có giải thích của chương đang được biên soạn.'), toc: [] };
    var toc = [];
    var html = items.map(function (it, i) {
      var d = it.data;
      var id = 'code-' + it.id;
      toc.push({ id: id, label: 'Example ' + (i + 1) + ': ' + esc(d.title), level: 1 });
      return (
        '<article class="cl-example" id="' + id + '">' +
          '<header class="cl-block-head"><span class="cl-kind-badge">Example ' + (i + 1) + '</span><h3 class="cl-block-title">' + esc(d.title) + '</h3>' +
          '<span class="cl-level cl-level--' + esc(d.level) + '">' + esc(LEVEL_LABELS[d.level] || d.level) + '</span>' + R.statusBadge(it.status) + '</header>' +
          (d.problem_md ? '<div class="cl-md">' + md(d.problem_md) + '</div>' : '') +
          code(d.code, { lineNumbers: true }) +
          '<div class="cl-actions">' +
            (d.output ? toggleBtn('out-' + it.id, '▶ Show output', 'Hide output', true) : '') +
            (d.explanation_md ? toggleBtn('exp-' + it.id, 'Explain the code', 'Hide explanation') : '') +
          '</div>' +
          (d.output ? '<div class="cl-reveal" id="out-' + it.id + '" hidden><pre class="cl-output">' + esc(d.output) + '</pre></div>' : '') +
          (d.explanation_md ? '<div class="cl-reveal cl-md" id="exp-' + it.id + '" hidden>' + md(d.explanation_md) + '</div>' : '') +
        '</article>'
      );
    }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderDebugging(content) {
    var all = content.debugging || [];
    if (all.length === 0) return { html: emptyState('No debugging exercises yet', 'Bài tập tìm và sửa lỗi của chương đang được biên soạn.'), toc: [] };
    var cats = Object.keys(DEBUG_LABELS).filter(function (c) { return all.some(function (m) { return m.data.category === c; }); });
    var list = state.debugFilter === 'all' ? all : all.filter(function (m) { return m.data.category === state.debugFilter; });
    var toc = [];
    var chips =
      '<div class="cl-chips" role="group" aria-label="Filter by error type">' +
        '<button type="button" class="cl-chip' + (state.debugFilter === 'all' ? ' is-active' : '') + '" data-debug-filter="all">All (' + all.length + ')</button>' +
        cats.map(function (c) {
          var n = all.filter(function (m) { return m.data.category === c; }).length;
          return '<button type="button" class="cl-chip' + (state.debugFilter === c ? ' is-active' : '') + '" data-debug-filter="' + c + '">' + esc(DEBUG_LABELS[c]) + ' (' + n + ')</button>';
        }).join('') +
      '</div>';
    var html = chips + '<p class="cl-muted">Đọc code, tìm lỗi trước khi mở đáp án.</p>' + list.map(function (it) {
      var d = it.data;
      var id = 'debug-' + it.id;
      toc.push({ id: id, label: esc(d.title), level: 1 });
      return (
        '<article class="cl-example cl-debug" id="' + id + '">' +
          '<header class="cl-block-head"><span class="cl-kind-badge cl-kind-badge--' + esc(d.category) + '">' + esc(DEBUG_LABELS[d.category] || d.category) + '</span>' +
          '<h3 class="cl-block-title">' + esc(d.title) + '</h3>' + R.statusBadge(it.status) + '</header>' +
          code(d.buggy_code, { lineNumbers: true, title: 'Buggy code', className: 'cl-code--bug' }) +
          (d.error_message ? '<pre class="cl-output cl-output--error">' + esc(d.error_message) + '</pre>' : '') +
          '<div class="cl-actions">' + toggleBtn('fix-' + it.id, 'Show the fix', 'Hide the fix', true) + '</div>' +
          '<div class="cl-reveal" id="fix-' + it.id + '" hidden>' +
            code(d.fixed_code, { lineNumbers: true, title: 'Fixed code', className: 'cl-code--fix' }) +
            '<div class="cl-md">' + md(d.explanation_md) + '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('') + sourceLine(all[0]);
    return { html: html, toc: toc };
  }

  function normalizeOutput(s) {
    return String(s || '').replace(/\r\n/g, '\n').split('\n').map(function (l) { return l.replace(/\s+$/, ''); }).join('\n').trim();
  }

  function traceTable(text) {
    var lines = String(text || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length < 2) return '';
    var rows = lines.filter(function (l) { return !/^\|?\s*:?-{2,}/.test(l); }).map(function (l) {
      return l.replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
    });
    return '<div class="cl-table-wrap"><table class="cl-md-table cl-trace"><thead><tr>' + rows[0].map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.slice(1).map(function (r) { return '<tr>' + r.map(function (c) { return '<td><code>' + esc(c) + '</code></td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }

  function renderPredict(content) {
    var items = content.predictions || [];
    if (items.length === 0) return { html: emptyState('No predict-the-output exercises yet', 'Bài đoán kết quả chương trình đang được biên soạn.'), toc: [] };
    var toc = [];
    var html = '<p class="cl-muted">Đọc code, tự viết ra kết quả sẽ in ra màn hình, rồi bấm Check. Bảng trace cho thấy giá trị các biến qua từng bước.</p>' +
      items.map(function (it, i) {
        var d = it.data;
        var id = 'predict-' + it.id;
        toc.push({ id: id, label: 'Exercise ' + (i + 1) + ': ' + esc(d.title), level: 1 });
        return (
          '<article class="cl-example cl-predict" id="' + id + '" data-predict="' + it.id + '">' +
            '<header class="cl-block-head"><span class="cl-kind-badge">Exercise ' + (i + 1) + '</span><h3 class="cl-block-title">' + esc(d.title) + '</h3>' + R.statusBadge(it.status) + '</header>' +
            code(d.code, { lineNumbers: true }) +
            '<label class="cl-predict-label">Your answer · Kết quả bạn đoán<textarea rows="3" spellcheck="false" data-predict-input="' + it.id + '" placeholder="Viết chính xác những gì chương trình in ra…"></textarea></label>' +
            '<div class="cl-actions"><button type="button" class="sub-btn-primary" data-predict-check="' + it.id + '">Check</button>' +
              toggleBtn('ans-' + it.id, 'Show answer & trace', 'Hide answer') + '</div>' +
            '<p class="cl-predict-feedback" data-predict-feedback="' + it.id + '" aria-live="polite"></p>' +
            '<div class="cl-reveal" id="ans-' + it.id + '" hidden>' +
              '<div class="cl-answer"><span>Output</span><pre class="cl-output">' + esc(d.answer) + '</pre></div>' +
              (d.trace ? '<h4 class="cl-test-subtitle">Trace table</h4>' + traceTable(d.trace) : '') +
              (d.explanation_md ? '<div class="cl-md">' + md(d.explanation_md) + '</div>' : '') +
            '</div>' +
          '</article>'
        );
      }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderChallenges(content) {
    var items = content.challenges || [];
    if (items.length === 0) return { html: emptyState('No coding challenges yet', 'Thử thách lập trình của chương đang được biên soạn.'), toc: [] };
    var toc = [];
    var html = '<p class="cl-muted">Viết code trong editor của bạn (VS Code, Thonny…) và tự kiểm tra với các test case. Code Playground chạy code ngay trên web sẽ được bổ sung sau.</p>' +
      items.map(function (it, i) {
        var d = it.data;
        var id = 'challenge-' + it.id;
        toc.push({ id: id, label: 'Challenge ' + (i + 1) + ': ' + esc(d.title), level: 1 });
        return (
          '<article class="cl-example cl-challenge" id="' + id + '">' +
            '<header class="cl-block-head"><span class="cl-kind-badge">Challenge ' + (i + 1) + '</span><h3 class="cl-block-title">' + esc(d.title) + '</h3>' +
            '<span class="cl-level cl-level--' + esc(d.level) + '">' + esc(LEVEL_LABELS[d.level] || d.level) + '</span>' + R.statusBadge(it.status) + '</header>' +
            '<div class="cl-md">' + md(d.prompt_md) + '</div>' +
            (d.function_name ? '<p class="cl-small">Function: <code>' + esc(d.function_name) + '</code></p>' : '') +
            (d.starter_code ? code(d.starter_code, { title: 'Starter code' }) : '') +
            '<h4 class="cl-test-subtitle">Test cases</h4>' +
            '<div class="cl-table-wrap"><table class="cl-md-table cl-tests"><thead><tr><th>#</th><th>Input</th><th>Expected</th></tr></thead><tbody>' +
              d.tests.map(function (t, k) { return '<tr><td>' + (k + 1) + '</td><td><code>' + esc(t.input) + '</code></td><td><code>' + esc(t.expected) + '</code></td></tr>'; }).join('') +
            '</tbody></table></div>' +
            '<div class="cl-actions">' +
              (d.hints || []).map(function (h, k) { return toggleBtn('hint-' + it.id + '-' + k, '💡 Hint ' + (k + 1), 'Hide hint ' + (k + 1)); }).join('') +
              (d.solution_code ? toggleBtn('solc-' + it.id, 'Show solution', 'Hide solution', true) : '') +
            '</div>' +
            (d.hints || []).map(function (h, k) { return '<div class="cl-reveal cl-hint cl-md" id="hint-' + it.id + '-' + k + '" hidden>' + md(h) + '</div>'; }).join('') +
            (d.solution_code ? '<div class="cl-reveal" id="solc-' + it.id + '" hidden>' + code(d.solution_code, { title: 'Solution', lineNumbers: true }) + '</div>' : '') +
          '</article>'
        );
      }).join('') + sourceLine(items[0]);
    return { html: html, toc: toc };
  }

  function renderPractice(content) {
    var quizzes = content.quizzes;
    if (quizzes.length === 0) return { html: emptyState('No practice sets yet', 'Bài tập của chương sẽ xuất hiện khi ngân hàng câu hỏi được gắn vào chương.'), toc: [] };
    var total = quizzes.reduce(function (s, q) { return s + q.questionCount; }, 0);
    var done = quizzes.filter(function (q) { return R.quizProgress(q.quizId, q.questionCount).status === 'completed'; }).length;
    var html =
      '<div class="cl-toolbar"><p class="cl-muted">' + quizzes.length + ' practice sets · ' + total + ' questions · ' + done + ' completed. Chấm điểm sau khi nộp, có giải thích cho từng câu.</p></div>' +
      '<div class="sub-chapter-grid-full">' +
        quizzes.map(function (q) {
          var prog = R.quizProgress(q.quizId, q.questionCount);
          var badge = prog.status === 'completed'
            ? '<span class="sub-prac-badge sub-prac-badge--done">Best ' + prog.bestScore + '%</span>'
            : prog.status === 'in-progress'
              ? '<span class="sub-prac-badge sub-prac-badge--prog">In Progress ' + prog.percent + '%</span>'
              : '<span class="sub-prac-badge sub-prac-badge--avail">Available</span>';
          return (
            '<article class="sub-practice-full-card">' +
              '<div class="sub-practice-full-top"><h4 class="sub-practice-full-title">' + esc(q.title) + '</h4>' + badge + '</div>' +
              '<div class="cl-small cl-muted"><strong>' + q.questionCount + '</strong> questions · ' + (q.durationMin || '–') + ' min · ' + esc(q.difficulty) + '</div>' +
              '<div class="sub-practice-full-actions">' +
                '<a href="' + esc(R.quizHref(q.quizId)) + '" class="sub-btn-primary">' + (prog.status === 'in-progress' ? 'Continue →' : 'Start Practice →') + '</a>' +
                '<a href="' + esc(R.quizHref(q.quizId, 'study')) + '" class="sub-btn-soft">Study Mode</a>' +
              '</div>' +
            '</article>'
          );
        }).join('') +
      '</div>';
    return { html: html, toc: [] };
  }

  function renderChapterTest() {
    if (!window.Lib95.chapterTest || !state.data.chapterTest) {
      return { html: emptyState('Chapter test unavailable', 'Không tải được module kiểm tra chương.'), toc: [] };
    }
    return { html: '<div id="cl-test-root"></div>', toc: [], after: mountChapterTest };
  }

  function mountChapterTest() {
    var root = document.getElementById('cl-test-root');
    if (!root) return;
    window.Lib95.chapterTest.mount(root, {
      data: state.data,
      onSaved: function (attempt) {
        var p = state.data.myProgress = state.data.myProgress || { recentAttempts: [] };
        p.recentAttempts = [attempt].concat(p.recentAttempts || []).slice(0, 5);
        p.attempts = (p.attempts || 0) + 1;
        p.bestScore = p.bestScore === null || p.bestScore === undefined ? attempt.scorePercent : Math.max(p.bestScore, attempt.scorePercent);
        p.passed = Boolean(p.passed || attempt.passed);
      },
      gotoTopic: function (topicSlug) {
        state.module = 'theory';
        renderModule();
        var target = document.getElementById('topic-' + topicSlug);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  /* ------------------------------------------------------------------ server-side progress */
  var trackedModules = {};
  function trackProgress(moduleType) {
    if (!state.data || trackedModules[moduleType]) return;
    trackedModules[moduleType] = true;
    var token = getToken();
    if (!token) return;
    fetch('/api/chapters/' + state.data.chapter.id + '/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ module: moduleType })
    }).catch(function () { /* progress is best effort */ });
  }

  /* ------------------------------------------------------------------ module switching */
  function renderModule() {
    var d = state.data;
    var mod = d.modules.find(function (m) { return m.type === state.module; }) || d.modules[0];
    if (!mod) {
      el.body.innerHTML = emptyState('Nothing here yet', 'Chương này chưa bật module nào.');
      setToc([]);
      return;
    }
    state.module = mod.type;

    Array.prototype.forEach.call(el.tabs.querySelectorAll('[data-module]'), function (btn) {
      var active = btn.getAttribute('data-module') === mod.type;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    var out;
    switch (mod.type) {
      case 'theory': out = renderTheory(d.content, d.topics); break;
      case 'videos': out = renderVideos(d.content); break;
      case 'vocabulary': out = renderVocabulary(d.content); break;
      case 'cheatsheet':
      case 'quick_reference': out = renderFormulas(d.content, mod.type); break;
      case 'mistakes': out = renderMistakes(d.content); break;
      case 'examples': out = renderExamples(d.content, d.topics); break;
      case 'practice': out = renderPractice(d.content); break;
      case 'chapter_test': out = renderChapterTest(); break;
      case 'visual': out = renderVisuals(d.content); break;
      case 'converter': out = renderConverter(); break;
      case 'syntax': out = renderSyntax(d.content); break;
      case 'code_examples': out = renderCodeExamples(d.content); break;
      case 'debugging': out = renderDebugging(d.content); break;
      case 'predict_output': out = renderPredict(d.content); break;
      case 'challenges': out = renderChallenges(d.content); break;
      default: out = { html: '', toc: [] };
    }

    el.body.innerHTML =
      '<header class="cl-module-head"><span class="sub-panel-icon">' + icon(mod.type) + '</span>' +
      '<div><h2 class="cl-module-title">' + esc(mod.labelEn) + '</h2><p class="cl-muted">' + esc(mod.labelVi) + '</p></div></header>' +
      out.html;
    setToc(out.toc);
    bindModuleEvents();
    if (out.after) out.after();
    else R.typeset(el.body);
    trackProgress(mod.type);

    var url = new URL(window.location.href);
    url.searchParams.set('m', mod.type);
    window.history.replaceState(null, '', url.pathname + url.search);
  }

  function bindModuleEvents() {
    var vocabSearch = document.getElementById('cl-vocab-search');
    if (vocabSearch) {
      vocabSearch.addEventListener('input', function () {
        state.vocabQuery = vocabSearch.value || '';
        var pos = vocabSearch.selectionStart;
        renderModule();
        var again = document.getElementById('cl-vocab-search');
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
      });
    }
    var vocabTopic = document.getElementById('cl-vocab-topic');
    if (vocabTopic) {
      vocabTopic.addEventListener('change', function () {
        state.vocabTopic = vocabTopic.value || 'all';
        renderModule();
      });
    }

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-mistake-filter]'), function (btn) {
      btn.addEventListener('click', function () {
        state.mistakeFilter = btn.getAttribute('data-mistake-filter');
        renderModule();
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-toggle]'), function (btn) {
      btn.addEventListener('click', function () {
        var target = document.getElementById(btn.getAttribute('data-toggle'));
        if (!target) return;
        target.hidden = !target.hidden;
        btn.setAttribute('aria-expanded', target.hidden ? 'false' : 'true');
        if (btn.hasAttribute('data-label-show')) btn.textContent = target.hidden ? btn.getAttribute('data-label-show') : btn.getAttribute('data-label-hide');
        else if (/^sol-/.test(btn.getAttribute('data-toggle'))) btn.textContent = target.hidden ? 'Show solution' : 'Hide solution';
        if (/^hint-/.test(btn.getAttribute('data-toggle'))) btn.textContent = target.hidden ? '💡 Show hint' : '💡 Hide hint';
        if (!target.hidden) R.typeset(target);
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-goto-topic]'), function (btn) {
      btn.addEventListener('click', function () {
        var topicSlug = btn.getAttribute('data-goto-topic');
        state.module = 'theory';
        renderModule();
        var target = document.getElementById('topic-' + topicSlug);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-play-yt]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-play-yt');
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
        var frame = btn.closest('.cl-video-card').querySelector('.cl-video-frame');
        frame.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0" title="YouTube video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
        btn.hidden = true;
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-debug-filter]'), function (btn) {
      btn.addEventListener('click', function () {
        state.debugFilter = btn.getAttribute('data-debug-filter');
        renderModule();
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-step-go]'), function (btn) {
      btn.addEventListener('click', function () {
        var box = btn.closest('[data-stepper]');
        var itemId = box.getAttribute('data-stepper');
        state.visualStep[itemId] = Math.max(0, Number(btn.getAttribute('data-step-go')));
        var scrollY = window.scrollY;
        renderModule();
        window.scrollTo(0, scrollY);
      });
    });

    Array.prototype.forEach.call(el.body.querySelectorAll('[data-predict-check]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-predict-check');
        var item = (state.data.content.predictions || []).find(function (p) { return String(p.id) === id; });
        var input = el.body.querySelector('[data-predict-input="' + id + '"]');
        var fb = el.body.querySelector('[data-predict-feedback="' + id + '"]');
        if (!item || !input || !fb) return;
        if (!input.value.trim()) { fb.textContent = 'Hãy viết kết quả bạn đoán trước đã.'; fb.className = 'cl-predict-feedback'; return; }
        var ok = normalizeOutput(input.value) === normalizeOutput(item.data.answer);
        fb.textContent = ok ? '✓ Chính xác!' : '✗ Chưa đúng. Thử lần theo bảng trace hoặc mở đáp án.';
        fb.className = 'cl-predict-feedback ' + (ok ? 'is-right' : 'is-wrong');
      });
    });

    R.bindCopyButtons(el.body);

    var printBtn = document.getElementById('cl-print-cheatsheet');
    if (printBtn) {
      printBtn.addEventListener('click', function () {
        document.documentElement.classList.add('cl-printing');
        window.print();
      });
    }
  }

  window.addEventListener('afterprint', function () {
    document.documentElement.classList.remove('cl-printing');
  });

  /* ------------------------------------------------------------------ page shell */
  function renderShell() {
    var d = state.data;
    var ch = d.chapter;
    document.title = 'Chapter ' + ch.order + ': ' + ch.titleEn + ' – ' + d.subject.code + ' – 9.5 AI CLUB';

    var subjectHref = 'subjects.html?id=' + encodeURIComponent(d.subject.code) + '&tab=chapters';
    el.crumbSubject.href = subjectHref;
    el.crumbSubject.textContent = d.subject.code + ' · ' + d.subject.name;
    el.crumbChapter.textContent = 'Chapter ' + ch.order;
    el.kicker.innerHTML = 'Chapter ' + ch.order + ' · ' + esc(d.subject.code) + ' ' + R.statusBadge(ch.status);
    el.title.textContent = ch.titleEn;
    el.titleVi.textContent = ch.titleVi || '';
    el.summary.textContent = ch.summary || '';
    el.summary.hidden = !ch.summary;

    if (Array.isArray(ch.objectives) && ch.objectives.length) {
      el.objectives.hidden = false;
      el.objectivesList.innerHTML = ch.objectives.map(function (o) { return '<li>' + R.renderInline(o) + '</li>'; }).join('');
      R.typeset(el.objectivesList);
    } else {
      el.objectives.hidden = true;
    }

    function setNav(a, target, label) {
      if (!target) { a.hidden = true; return; }
      a.hidden = false;
      a.href = R.chapterUrl(target.id);
      a.title = 'Chapter ' + target.order + ': ' + target.titleEn;
      a.textContent = label;
    }
    setNav(el.prev, d.nav.prev, '← Chapter ' + (d.nav.prev ? d.nav.prev.order : ''));
    setNav(el.next, d.nav.next, 'Chapter ' + (d.nav.next ? d.nav.next.order : '') + ' →');

    el.chapterList.innerHTML = d.chapters.map(function (c) {
      var current = c.id === ch.id;
      return (
        '<li><a class="cl-chapter-link' + (current ? ' is-current' : '') + '" href="' + esc(R.chapterUrl(c.id)) + '"' + (current ? ' aria-current="page"' : '') + '>' +
          '<span class="cl-chapter-link-num">' + c.order + '</span>' +
          '<span class="cl-chapter-link-text">' + esc(c.titleEn) + (c.titleVi ? '<small>' + esc(c.titleVi) + '</small>' : '') + '</span>' +
        '</a></li>'
      );
    }).join('');

    el.tabs.innerHTML = d.modules.map(function (m) {
      return (
        '<button type="button" class="cl-module-tab" role="tab" aria-selected="false" data-module="' + esc(m.type) + '">' +
          icon(m.type) + '<span>' + esc(m.labelEn) + '</span>' +
          (m.count ? '<span class="cl-module-count">' + m.count + '</span>' : '') +
        '</button>'
      );
    }).join('');
    Array.prototype.forEach.call(el.tabs.querySelectorAll('[data-module]'), function (btn) {
      btn.addEventListener('click', function () {
        state.module = btn.getAttribute('data-module');
        renderModule();
        el.tabs.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    el.status.hidden = true;
    el.page.hidden = false;
  }

  function setNavCollapsed(collapsed, persist) {
    el.layout.classList.toggle('is-nav-collapsed', collapsed);
    el.navOpen.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (persist) {
      try { localStorage.setItem(NAV_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch (e) {}
    }
  }

  function initNavToggle() {
    var saved = null;
    try { saved = localStorage.getItem(NAV_COLLAPSED_KEY); } catch (e) {}
    var narrow = window.matchMedia('(max-width: 1280px)').matches;
    setNavCollapsed(saved === null ? narrow : saved === '1', false);
    el.navOpen.addEventListener('click', function () { setNavCollapsed(!el.layout.classList.contains('is-nav-collapsed'), true); });
    el.navClose.addEventListener('click', function () { setNavCollapsed(true, true); });
  }

  async function load() {
    if (!Number.isInteger(chapterId) || chapterId <= 0) {
      showStatus('Chapter not found', 'Đường dẫn chương không hợp lệ.');
      return;
    }
    var token = getToken();
    var res;
    try {
      res = await fetch('/api/chapters/' + chapterId, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
    } catch (e) {
      showStatus('Connection error', 'Không kết nối được máy chủ. Vui lòng thử lại.');
      return;
    }
    if (res.status === 401) {
      showStatus('Please sign in', 'Phiên đăng nhập đã hết hạn. Đang chuyển tới trang đăng nhập…');
      setTimeout(function () { window.location.href = '/pages/auth/login.html'; }, 900);
      return;
    }
    if (res.status === 404) {
      showStatus('Chapter not available', 'Chương này chưa được xuất bản hoặc không tồn tại.');
      return;
    }
    if (!res.ok) {
      showStatus('Could not load chapter', 'Máy chủ trả về lỗi HTTP ' + res.status + '.');
      return;
    }
    state.data = await res.json();
    R.rememberChapter(state.data.subject.code, state.data.chapter.id);
    renderShell();
    initNavToggle();
    renderModule();
  }

  load();
})();
