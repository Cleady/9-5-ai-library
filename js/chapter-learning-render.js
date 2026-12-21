/**
 * js/chapter-learning-render.js
 * Shared helpers for the Chapter-based Learning UI (Subject Center tabs + Chapter page).
 *
 *  - escapeHtml(str)
 *  - renderMarkdown(md): small, safe Markdown subset (paragraphs, ### headings, lists, > quotes,
 *    **bold**, *italic*, `code`, [links](https://...), ``` fenced code ```, | pipe | tables |).
 *    Raw HTML is always escaped.
 *  - highlightCode(code, lang) / codeBlock(code, opts): Python-aware syntax highlighting + copy button.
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

  /* ------------------------------------------------------------------ code highlighting */
  var PY_KEYWORDS = ('False None True and as assert async await break class continue def del elif else except finally for from ' +
    'global if import in is lambda nonlocal not or pass raise return try while with yield match case').split(' ');
  var PY_BUILTINS = ('print input len range int float str bool list dict set tuple type isinstance enumerate zip map filter sorted ' +
    'reversed sum min max abs round open super object Exception ValueError TypeError IndexError KeyError ZeroDivisionError ' +
    'NameError AttributeError StopIteration self').split(' ');
  var PY_TOKEN_RE = /(#[^\n]*)|((?:[rRbBuUfF]{1,2})?(?:'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"))|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)/g;

  function highlightCode(code, lang) {
    var src = String(code === null || code === undefined ? '' : code).replace(/\r\n/g, '\n');
    var language = String(lang || 'python').toLowerCase();
    if (language !== 'python' && language !== 'py') return escapeHtml(src);
    var out = '';
    var last = 0;
    var m;
    PY_TOKEN_RE.lastIndex = 0;
    while ((m = PY_TOKEN_RE.exec(src)) !== null) {
      out += escapeHtml(src.slice(last, m.index));
      var tok = m[0];
      var cls = null;
      if (m[1]) cls = 'com';
      else if (m[2]) cls = 'str';
      else if (m[3]) cls = 'num';
      else if (m[4]) {
        if (PY_KEYWORDS.indexOf(tok) !== -1) cls = 'kw';
        else if (PY_BUILTINS.indexOf(tok) !== -1) cls = 'bi';
        else if (src.charAt(PY_TOKEN_RE.lastIndex) === '(') cls = 'fn';
      }
      out += cls ? '<span class="cl-tok-' + cls + '">' + escapeHtml(tok) + '</span>' : escapeHtml(tok);
      last = PY_TOKEN_RE.lastIndex;
    }
    return out + escapeHtml(src.slice(last));
  }

  /**
   * Code block with optional line numbers and a copy button (button wiring: bindCopyButtons(root)).
   * opts: { lang, title, lineNumbers, copy (default true), className }
   */
  function codeBlock(code, opts) {
    opts = opts || {};
    var src = String(code || '').replace(/\r\n/g, '\n').replace(/^\s*\n/, '').replace(/\n+$/, '');
    var body = highlightCode(src, opts.lang || 'python');
    if (opts.lineNumbers) {
      body = body.split('\n').map(function (line, i) {
        return '<span class="cl-code-line"><span class="cl-code-ln">' + (i + 1) + '</span>' + (line || ' ') + '</span>';
      }).join('');
    }
    var lang = String(opts.lang || 'python');
    return (
      '<div class="cl-code' + (opts.className ? ' ' + escapeHtml(opts.className) : '') + '">' +
        '<div class="cl-code-head"><span>' + escapeHtml(opts.title || lang) + '</span>' +
          (opts.copy === false ? '' : '<button type="button" class="cl-code-copy" data-copy-code>Copy</button>') +
        '</div>' +
        '<pre><code class="cl-code-body' + (opts.lineNumbers ? ' has-ln' : '') + '" data-raw="' + escapeHtml(src) + '">' + body + '</code></pre>' +
      '</div>'
    );
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy failed')); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  function bindCopyButtons(root) {
    if (!root || root.__clCopyBound) return;
    root.__clCopyBound = true;
    root.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-copy-code]');
      if (!btn) return;
      var codeEl = btn.closest('.cl-code').querySelector('[data-raw]');
      copyText(codeEl ? codeEl.getAttribute('data-raw') : '').then(function () {
        btn.textContent = 'Copied ✓';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1400);
      }).catch(function () { btn.textContent = 'Press Ctrl+C'; });
    });
  }

  function renderTable(lines) {
    var rows = lines.map(function (l) {
      return l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
    });
    var hasHeader = rows.length > 1 && rows[1].every(function (c) { return /^:?-{2,}:?$/.test(c); });
    var head = hasHeader ? rows[0] : null;
    var body = hasHeader ? rows.slice(2) : rows;
    return '<div class="cl-table-wrap"><table class="cl-md-table">' +
      (head ? '<thead><tr>' + head.map(function (c) { return '<th>' + renderInlineText(c) + '</th>'; }).join('') + '</tr></thead>' : '') +
      '<tbody>' + body.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + renderInlineText(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>' +
    '</table></div>';
  }

  function renderInlineText(text) { return renderInline(text); }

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

    // 0. Fenced code blocks are taken out first (no Markdown / LaTeX inside code)
    var fences = [];
    source = source.replace(/```([A-Za-z0-9_+-]*)[ \t]*\n?([\s\S]*?)```/g, function (m, lang, code) {
      fences.push({ lang: lang || 'python', code: code });
      return '\n\n\u0001' + (fences.length - 1) + '\u0001\n\n';
    });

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

      var fence = lines.length === 1 && lines[0].match(/^\u0001(\d+)\u0001$/);
      if (fence) {
        var f = fences[Number(fence[1])];
        return codeBlock(f.code, { lang: f.lang });
      }
      if (lines.length >= 2 && lines.every(function (l) { return /^\s*\|.*\|\s*$/.test(l); })) {
        return renderTable(lines);
      }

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
    highlightCode: highlightCode,
    codeBlock: codeBlock,
    bindCopyButtons: bindCopyButtons,
    renderTable: renderTable,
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
