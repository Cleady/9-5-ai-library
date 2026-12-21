/**
 * js/chapter-learning-render.js
 * Shared helpers for the Chapter-based Learning UI (Subject Center tabs + Chapter page).
 *
 *  - escapeHtml(str)
 *  - renderMarkdown(md): small, safe Markdown subset (paragraphs, ### headings, lists, > quotes,
 *    **bold**, *italic*, `code`, [links](https://...)). Raw HTML is always escaped.
 *    LaTeX segments \( … \) and \[ … \] are protected from Markdown and left for MathJax.
 *  - typeset(el): asks MathJax to render maths inside `el` once MathJax has loaded.
 *  - progress helpers that read the existing practice progress stored in localStorage.
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var MATH_RE = /\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g;

  function renderInline(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (m, label, url) {
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
      });
  }

  function renderMarkdown(md) {
    var source = String(md || '').replace(/\r\n/g, '\n');
    if (!source.trim()) return '';

    // 1. Protect LaTeX so Markdown rules never touch it (e.g. * or _ inside formulas)
    var maths = [];
    source = source.replace(MATH_RE, function (m) {
      maths.push(m);
      return '\u0000' + (maths.length - 1) + '\u0000';
    });

    // 2. Escape everything else
    var escaped = escapeHtml(source);

    // 3. Block-level parsing
    var blocks = escaped.split(/\n{2,}/);
    var html = blocks.map(function (block) {
      var lines = block.split('\n').filter(function (l) { return l.trim() !== ''; });
      if (lines.length === 0) return '';

      if (lines.every(function (l) { return /^\s*[-*]\s+/.test(l); })) {
        return '<ul>' + lines.map(function (l) {
          return '<li>' + renderInline(l.replace(/^\s*[-*]\s+/, '')) + '</li>';
        }).join('') + '</ul>';
      }
      if (lines.every(function (l) { return /^\s*\d+[.)]\s+/.test(l); })) {
        return '<ol>' + lines.map(function (l) {
          return '<li>' + renderInline(l.replace(/^\s*\d+[.)]\s+/, '')) + '</li>';
        }).join('') + '</ol>';
      }
      if (lines.every(function (l) { return /^&gt;\s?/.test(l); })) {
        return '<blockquote>' + renderInline(lines.map(function (l) { return l.replace(/^&gt;\s?/, ''); }).join('<br>')) + '</blockquote>';
      }
      var heading = lines[0].match(/^(#{1,4})\s+(.*)$/);
      if (heading && lines.length === 1) {
        return '<h4 class="cl-md-heading">' + renderInline(heading[2]) + '</h4>';
      }
      return '<p>' + renderInline(lines.join('<br>')) + '</p>';
    }).join('');

    // 4. Restore LaTeX (escaped, MathJax reads text content)
    return html.replace(/\u0000(\d+)\u0000/g, function (m, i) {
      return escapeHtml(maths[Number(i)]);
    });
  }

  function typeset(el, attempt) {
    if (!el) return;
    var mj = window.MathJax;
    if (mj && typeof mj.typesetPromise === 'function') {
      var ready = mj.startup && mj.startup.promise ? mj.startup.promise : Promise.resolve();
      ready
        .then(function () {
          if (typeof mj.typesetClear === 'function') mj.typesetClear([el]);
          return mj.typesetPromise([el]);
        })
        .catch(function (err) {
          console.warn('[ChapterLearning] MathJax typeset failed:', err && err.message);
        });
      return;
    }
    // MathJax script is deferred: retry for a few seconds
    var n = attempt || 0;
    if (n < 40) {
      setTimeout(function () { typeset(el, n + 1); }, 150);
    }
  }

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  // Same rules as Subject Center: completed if there is a finished attempt, in-progress if answers saved
  function quizProgress(quizId, questionCount) {
    var attempts = readJson('lib95:practice:attempts', []);
    if (Array.isArray(attempts)) {
      var matched = attempts.filter(function (a) {
        return a && a.type === 'quiz' && Number(a.refId) === Number(quizId);
      });
      if (matched.length > 0) {
        var best = Math.max.apply(null, matched.map(function (a) { return Number(a.score) || 0; }));
        return { status: 'completed', bestScore: Math.round(best), percent: 100 };
      }
    }
    var inProg = readJson('lib95:practice:quiz-progress-' + quizId, null);
    if (inProg && Array.isArray(inProg.answers)) {
      var answered = inProg.answers.filter(function (a) {
        return a !== null && a !== undefined && (!Array.isArray(a) || a.length > 0);
      }).length;
      if (answered > 0) {
        var total = Number(questionCount) || inProg.answers.length;
        return { status: 'in-progress', bestScore: null, percent: total > 0 ? Math.min(100, Math.round((answered / total) * 100)) : 0 };
      }
    }
    return { status: 'not-started', bestScore: null, percent: 0 };
  }

  function quizHref(quizId, mode) {
    if (mode === 'study') return '/pages/practice/practice-quiz.html?quiz=' + encodeURIComponent(quizId) + '&mode=study';
    var prog = quizProgress(quizId, 0);
    return prog.status === 'in-progress'
      ? '/pages/practice/practice-quiz.html?quiz=' + encodeURIComponent(quizId)
      : '/pages/practice/practice-quiz-intro.html?quiz=' + encodeURIComponent(quizId);
  }

  var LAST_CHAPTER_KEY = 'lib95:chapters:last:';
  var VISITED_KEY = 'lib95:chapters:visited';

  function rememberChapter(subjectCode, chapterId) {
    try {
      localStorage.setItem(LAST_CHAPTER_KEY + String(subjectCode).toUpperCase(), String(chapterId));
      var visited = readJson(VISITED_KEY, []);
      if (!Array.isArray(visited)) visited = [];
      if (visited.indexOf(Number(chapterId)) === -1) visited.push(Number(chapterId));
      localStorage.setItem(VISITED_KEY, JSON.stringify(visited.slice(-500)));
    } catch (e) { /* storage unavailable */ }
  }

  function lastChapter(subjectCode) {
    try {
      var v = localStorage.getItem(LAST_CHAPTER_KEY + String(subjectCode).toUpperCase());
      return v ? Number(v) : null;
    } catch (e) {
      return null;
    }
  }

  function visitedChapters() {
    var v = readJson(VISITED_KEY, []);
    return Array.isArray(v) ? v.map(Number) : [];
  }

  var STATUS_LABELS = {
    draft: 'Draft · Nháp',
    pending_review: 'Pending review · Chờ duyệt',
    approved: 'Approved · Đã duyệt',
    published: 'Published',
    archived: 'Archived · Lưu trữ'
  };

  function statusBadge(status) {
    if (!status || status === 'published') return '';
    return '<span class="cl-status-badge cl-status-badge--' + escapeHtml(status) + '">' + escapeHtml(STATUS_LABELS[status] || status) + '</span>';
  }

  window.Lib95.chapterRender = {
    escapeHtml: escapeHtml,
    renderMarkdown: renderMarkdown,
    renderInline: function (text) { return renderMarkdown(text).replace(/^<p>|<\/p>$/g, ''); },
    typeset: typeset,
    quizProgress: quizProgress,
    quizHref: quizHref,
    rememberChapter: rememberChapter,
    lastChapter: lastChapter,
    visitedChapters: visitedChapters,
    statusBadge: statusBadge,
    chapterUrl: function (id, moduleType) {
      return '/pages/subjects/chapter.html?id=' + encodeURIComponent(id) + (moduleType ? '&m=' + encodeURIComponent(moduleType) : '');
    }
  };
})();
