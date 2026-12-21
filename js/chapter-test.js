/**
 * js/chapter-test.js
 * Chapter Test module of the Chapter Learning page.
 *
 * - Settings (questions per test, time limit, pass mark, use linked practice sets) come from the CMS
 *   via GET /api/chapters/:id → chapterTest.settings.
 * - Question pool = published "question" items of the chapter + (optionally) the questions of the practice
 *   sets linked to the chapter. The practice bank file (e.g. /js/practice-data-mae101.js) is loaded only
 *   when the learner starts a test, and Staff edits saved in /api/practice/overrides are applied.
 * - Graded in the browser like the rest of Practice; the result is saved with POST /api/chapters/:id/test-attempts
 *   (the server decides pass / fail from its own pass mark).
 * - After submitting: score, pass / fail, breakdown per topic / practice set and "what to review" links.
 * - An unfinished test survives a page reload (localStorage, per chapter).
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};
  var R = window.Lib95.chapterRender;
  if (!R) return;
  var esc = R.escapeHtml;

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var REVIEW_BELOW = 0.6; // groups under 60% correct are suggested for review
  var loadedScripts = {};

  var ctx = null; // { root, data, onSaved, gotoTopic }
  var session = null; // running or finished test
  var timer = null;

  function storageKey(chapterId) { return 'lib95:chapters:test:' + chapterId; }
  function token() { try { return localStorage.getItem('token') || ''; } catch (e) { return ''; } }

  function saveSession() {
    if (!session || session.phase !== 'running') return;
    try {
      localStorage.setItem(storageKey(session.chapterId), JSON.stringify({
        keys: session.questions.map(function (q) { return q.key; }),
        answers: session.answers,
        index: session.index,
        startedAt: session.startedAt,
        endTime: session.endTime
      }));
    } catch (e) { /* storage full or disabled */ }
  }

  function loadSaved(chapterId) {
    try {
      var raw = JSON.parse(localStorage.getItem(storageKey(chapterId)) || 'null');
      if (!raw || !Array.isArray(raw.keys) || !raw.keys.length) return null;
      if (raw.endTime && Date.now() > raw.endTime + 5 * 60 * 1000) return null; // expired long ago
      return raw;
    } catch (e) { return null; }
  }

  function clearSaved(chapterId) {
    try { localStorage.removeItem(storageKey(chapterId)); } catch (e) {}
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function loadScript(src) {
    if (loadedScripts[src]) return loadedScripts[src];
    loadedScripts[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { delete loadedScripts[src]; reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
    return loadedScripts[src];
  }

  /* ------------------------------------------------------------------ question pool */
  function ownQuestions(d) {
    var topicBySlug = {};
    (d.topics || []).forEach(function (t) { topicBySlug[t.slug] = t; });
    return (d.content.questions || []).map(function (it) {
      var p = it.data || {};
      var topic = p.topic_slug ? topicBySlug[p.topic_slug] : null;
      return {
        key: 'item-' + it.id,
        text: p.question || '',
        options: Array.isArray(p.options) ? p.options : [],
        correctIndex: Number(p.correct_index),
        explanation: p.explanation || '',
        group: topic
          ? { kind: 'topic', key: 'topic-' + topic.slug, label: topic.titleEn, slug: topic.slug }
          : { kind: 'topic', key: 'chapter', label: 'Chapter questions · Câu hỏi của chương' }
      };
    }).filter(function (q) { return q.text && q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length; });
  }

  function applyOverrides(questions, quizzes) {
    var t = token();
    if (!t || !quizzes.length) return Promise.resolve();
    var keys = quizzes.map(function (q) {
      return q.practiceSubjectId !== null && q.practiceSubjectId !== undefined
        ? 'sub_' + q.practiceSubjectId + '_quiz_' + q.quizId
        : 'quiz_' + q.quizId;
    });
    return fetch('/api/practice/overrides?quizKeys=' + encodeURIComponent(keys.join(',')), { headers: { Authorization: 'Bearer ' + t } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.overrides)) return;
        var byKey = {};
        data.overrides.forEach(function (ov) { byKey[ov.quizKey + '::' + ov.questionKey] = ov; });
        questions.forEach(function (q) {
          var ov = byKey[q.quizKey + '::q_' + q.id];
          if (!ov) return;
          if (typeof ov.questionText === 'string') q.text = ov.questionText;
          if (Array.isArray(ov.options)) q.options = ov.options.slice();
          var correct = Array.isArray(ov.correctAnswers) ? ov.correctAnswers.map(Number) : [];
          if (ov.questionType === 'multiple' || correct.length > 1) q.multiple = true;
          else if (correct.length === 1) q.correctIndex = correct[0];
          if (typeof ov.explanation === 'string') q.explanation = ov.explanation;
        });
      })
      .catch(function () { /* overrides are optional */ });
  }

  function bankQuestions(d) {
    var ct = d.chapterTest || {};
    var quizzes = (d.content.quizzes || []);
    if (!ct.settings || !ct.settings.useQuizBank || !ct.quizBankScript || !quizzes.length) return Promise.resolve([]);
    return loadScript(ct.quizBankScript).then(function () {
      var all = (window.Lib95.practice && window.Lib95.practice.data && window.Lib95.practice.data.questions) || [];
      var byQuiz = {};
      quizzes.forEach(function (q) { byQuiz[q.quizId] = q; });
      var list = all.filter(function (q) { return q && byQuiz[q.quizId]; }).map(function (q) {
        var quiz = byQuiz[q.quizId];
        return {
          id: q.id,
          quizKey: quiz.practiceSubjectId !== null && quiz.practiceSubjectId !== undefined ? 'sub_' + quiz.practiceSubjectId + '_quiz_' + quiz.quizId : 'quiz_' + quiz.quizId,
          key: 'bank-' + q.id,
          text: q.text || '',
          options: Array.isArray(q.options) ? q.options.slice() : [],
          correctIndex: Number(q.correctIndex),
          multiple: Boolean(q.multiple || (Array.isArray(q.correctIndices) && q.correctIndices.length > 1)),
          explanation: q.explanation || '',
          image: q.image || null,
          group: { kind: 'quiz', key: 'quiz-' + quiz.quizId, label: quiz.title, quizId: quiz.quizId }
        };
      });
      return applyOverrides(list, quizzes).then(function () {
        // The chapter test is single-answer only
        return list.filter(function (q) { return !q.multiple && q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length; });
      });
    });
  }

  function buildPool(d) {
    return bankQuestions(d).then(function (bank) { return ownQuestions(d).concat(bank); });
  }

  /* ------------------------------------------------------------------ flow */
  function start(resume) {
    var d = ctx.data;
    var settings = d.chapterTest.settings;
    ctx.root.innerHTML = '<div class="sub-inline-empty"><strong>Preparing your test…</strong><p>Đang chuẩn bị đề kiểm tra.</p></div>';
    buildPool(d).then(function (pool) {
      if (pool.length < 5) {
        ctx.root.innerHTML = '<div class="sub-inline-empty"><strong>Not enough questions yet</strong><p>Ngân hàng câu hỏi của chương mới có ' + pool.length + ' câu (cần ít nhất 5).</p></div>';
        return;
      }
      var byKey = {};
      pool.forEach(function (q) { byKey[q.key] = q; });
      var questions;
      var answers;
      var index = 0;
      var startedAt;
      var endTime;
      if (resume) {
        questions = resume.keys.map(function (k) { return byKey[k]; }).filter(Boolean);
        if (questions.length !== resume.keys.length) { resume = null; }
      }
      if (resume) {
        answers = resume.answers.slice(0, questions.length);
        while (answers.length < questions.length) answers.push(null);
        index = Math.min(resume.index || 0, questions.length - 1);
        startedAt = resume.startedAt;
        endTime = resume.endTime;
      } else {
        questions = shuffle(pool).slice(0, Math.min(settings.questionCount, pool.length));
        answers = questions.map(function () { return null; });
        startedAt = Date.now();
        endTime = settings.timeLimitMin > 0 ? startedAt + settings.timeLimitMin * 60 * 1000 : null;
      }
      session = {
        chapterId: d.chapter.id,
        phase: 'running',
        questions: questions,
        answers: answers,
        index: index,
        startedAt: startedAt,
        endTime: endTime
      };
      saveSession();
      draw();
    }).catch(function (err) {
      ctx.root.innerHTML = '<div class="sub-inline-empty"><strong>Could not prepare the test</strong><p>' + esc(err.message) + '</p></div>';
    });
  }

  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function tick() {
    if (!session || session.phase !== 'running' || !document.body.contains(ctx.root)) { stopTimer(); return; }
    var node = ctx.root.querySelector('[data-ct-timer]');
    if (!session.endTime) {
      if (node) node.textContent = fmtTime((Date.now() - session.startedAt) / 1000);
      return;
    }
    var left = (session.endTime - Date.now()) / 1000;
    if (node) {
      node.textContent = fmtTime(left);
      node.classList.toggle('is-low', left < 60);
    }
    if (left <= 0) {
      stopTimer();
      finish(true);
    }
  }

  function finish(timeUp) {
    stopTimer();
    var qs = session.questions;
    var correct = 0;
    var groups = {};
    var order = [];
    qs.forEach(function (q, i) {
      var ok = session.answers[i] === q.correctIndex;
      if (ok) correct++;
      var g = groups[q.group.key];
      if (!g) {
        g = groups[q.group.key] = { key: q.group.key, kind: q.group.kind, label: q.group.label, slug: q.group.slug || null, quizId: q.group.quizId || null, correct: 0, total: 0 };
        order.push(g);
      }
      g.total++;
      if (ok) g.correct++;
    });
    var durationSec = Math.round(((session.endTime && timeUp ? session.endTime : Date.now()) - session.startedAt) / 1000);
    var settings = ctx.data.chapterTest.settings;
    var percent = Math.round((correct / qs.length) * 10000) / 100;
    session.phase = 'result';
    session.result = {
      correct: correct,
      total: qs.length,
      percent: percent,
      passed: percent >= settings.passPercent,
      passPercent: settings.passPercent,
      durationSec: durationSec,
      timeUp: Boolean(timeUp),
      groups: order,
      saved: null
    };
    clearSaved(session.chapterId);
    draw();

    var t = token();
    fetch('/api/chapters/' + session.chapterId + '/test-attempts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({
        total: qs.length,
        correct: correct,
        durationSec: durationSec,
        breakdown: order.map(function (g) { return { key: g.key, label: g.label, kind: g.kind, correct: g.correct, total: g.total }; })
      })
    }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (data) {
        if (!session || session.phase !== 'result') return;
        session.result.saved = true;
        session.result.passed = data.attempt.passed;
        if (ctx.onSaved) ctx.onSaved(data.attempt);
        var note = ctx.root.querySelector('[data-ct-saved]');
        if (note) note.textContent = 'Kết quả đã được lưu vào tài khoản của bạn.';
      })
      .catch(function () {
        if (!session) return;
        session.result.saved = false;
        var note = ctx.root.querySelector('[data-ct-saved]');
        if (note) note.textContent = 'Không lưu được kết quả lên máy chủ (mất kết nối?). Điểm vẫn hiển thị ở đây.';
      });
  }

  /* ------------------------------------------------------------------ views */
  function introHtml() {
    var d = ctx.data;
    var ct = d.chapterTest;
    var st = ct.settings;
    var prog = d.myProgress || {};
    var attempts = prog.recentAttempts || [];
    var saved = loadSaved(d.chapter.id);
    var count = Math.min(st.questionCount, ct.poolSize);
    var enough = ct.poolSize >= 5;
    return (
      '<div class="cl-test-intro">' +
        '<div class="cl-test-facts">' +
          '<div><span>Questions</span><strong>' + count + '</strong></div>' +
          '<div><span>Time limit</span><strong>' + (st.timeLimitMin ? st.timeLimitMin + ' min' : 'None') + '</strong></div>' +
          '<div><span>Pass mark</span><strong>' + st.passPercent + '%</strong></div>' +
          '<div><span>Best score</span><strong>' + (prog.bestScore !== null && prog.bestScore !== undefined ? Math.round(prog.bestScore) + '%' : '–') + '</strong></div>' +
        '</div>' +
        '<p class="cl-muted">Đề được chọn ngẫu nhiên từ ' + ct.poolSize + ' câu của chương' +
          (ct.bankQuestionCount ? ' (gồm ' + ct.bankQuestionCount + ' câu từ các bộ đề luyện tập đã gắn)' : '') +
          '. Mỗi câu có một đáp án đúng. Nộp bài để xem điểm, lời giải và phần nên ôn lại.</p>' +
        (enough
          ? '<div class="cl-actions">' +
              (saved ? '<button type="button" class="sub-btn-primary" data-ct-resume>Continue unfinished test →</button><button type="button" class="sub-btn-soft" data-ct-start>Start a new test</button>'
                     : '<button type="button" class="sub-btn-primary" data-ct-start>Start chapter test →</button>') +
            '</div>'
          : '<div class="sub-inline-empty"><strong>Not enough questions yet</strong><p>Chương cần ít nhất 5 câu hỏi (câu hỏi của chương hoặc bộ đề luyện tập đã gắn).</p></div>') +
        (attempts.length
          ? '<h3 class="cl-test-subtitle">Your recent attempts · Lần làm gần đây</h3>' +
            '<ul class="cl-test-history">' + attempts.map(function (a) {
              return '<li><span class="cl-test-pill ' + (a.passed ? 'is-pass' : 'is-fail') + '">' + (a.passed ? 'Passed' : 'Not yet') + '</span>' +
                '<strong>' + Math.round(a.scorePercent) + '%</strong> <span class="cl-muted">' + a.correct + '/' + a.total + ' · ' + fmtTime(a.durationSec) + ' · ' + esc(new Date(a.createdAt).toLocaleString()) + '</span></li>';
            }).join('') + '</ul>'
          : '') +
      '</div>'
    );
  }

  function runnerHtml() {
    var s = session;
    var q = s.questions[s.index];
    var answered = s.answers.filter(function (a) { return a !== null; }).length;
    return (
      '<div class="cl-test-run">' +
        '<div class="cl-test-bar">' +
          '<span>Question <strong>' + (s.index + 1) + '</strong> / ' + s.questions.length + '</span>' +
          '<span class="cl-muted">' + answered + ' answered</span>' +
          '<span class="cl-test-timer" data-ct-timer aria-live="off">' + (s.endTime ? fmtTime((s.endTime - Date.now()) / 1000) : fmtTime((Date.now() - s.startedAt) / 1000)) + '</span>' +
        '</div>' +
        '<div class="cl-test-palette" aria-label="Questions">' + s.questions.map(function (_, i) {
          return '<button type="button" data-ct-goto="' + i + '" class="' + (i === s.index ? 'is-current ' : '') + (s.answers[i] !== null ? 'is-answered' : '') + '">' + (i + 1) + '</button>';
        }).join('') + '</div>' +
        '<article class="cl-test-question">' +
          '<div class="cl-md">' + R.renderMarkdown(q.text) + '</div>' +
          (q.image ? '<img class="cl-test-image" src="' + esc(q.image) + '" alt="">' : '') +
          '<div class="cl-test-options" role="radiogroup">' + q.options.map(function (o, i) {
            var chosen = s.answers[s.index] === i;
            return '<button type="button" role="radio" aria-checked="' + (chosen ? 'true' : 'false') + '" class="cl-test-option' + (chosen ? ' is-chosen' : '') + '" data-ct-answer="' + i + '">' +
              '<b>' + LETTERS[i] + '</b><span class="cl-md">' + R.renderInline(o) + '</span></button>';
          }).join('') + '</div>' +
        '</article>' +
        '<div class="cl-actions cl-test-nav">' +
          '<button type="button" class="sub-btn-soft" data-ct-prev' + (s.index === 0 ? ' disabled' : '') + '>← Previous</button>' +
          (s.index < s.questions.length - 1 ? '<button type="button" class="sub-btn-soft" data-ct-next>Next →</button>' : '') +
          '<button type="button" class="sub-btn-primary" data-ct-submit>Submit test</button>' +
        '</div>' +
      '</div>'
    );
  }

  function resultHtml() {
    var r = session.result;
    var weak = r.groups.filter(function (g) { return g.correct / g.total < REVIEW_BELOW; });
    function reviewLink(g) {
      if (g.kind === 'topic' && g.slug) return '<button type="button" class="sub-btn-soft" data-ct-topic="' + esc(g.slug) + '">Review theory →</button>';
      if (g.kind === 'quiz' && g.quizId) return '<a class="sub-btn-soft" href="' + esc(R.quizHref(g.quizId, 'study')) + '">Study this set →</a>';
      return '';
    }
    return (
      '<div class="cl-test-result">' +
        '<div class="cl-test-score ' + (r.passed ? 'is-pass' : 'is-fail') + '">' +
          '<strong>' + Math.round(r.percent) + '%</strong>' +
          '<div><p class="cl-test-verdict">' + (r.passed ? 'Passed · Đạt' : 'Not passed yet · Chưa đạt') + '</p>' +
          '<p class="cl-muted">' + r.correct + '/' + r.total + ' correct · pass mark ' + r.passPercent + '% · ' + fmtTime(r.durationSec) + (r.timeUp ? ' · time is up' : '') + '</p>' +
          '<p class="cl-small cl-muted" data-ct-saved>Đang lưu kết quả…</p></div>' +
        '</div>' +
        '<h3 class="cl-test-subtitle">Breakdown · Kết quả theo phần</h3>' +
        '<ul class="cl-test-breakdown">' + r.groups.map(function (g) {
          var pct = Math.round((g.correct / g.total) * 100);
          return '<li><span class="cl-test-bk-label">' + esc(g.label) + '</span>' +
            '<span class="cl-test-bk-bar"><i style="width:' + pct + '%"></i></span>' +
            '<span class="cl-test-bk-num">' + g.correct + '/' + g.total + '</span></li>';
        }).join('') + '</ul>' +
        (weak.length
          ? '<div class="cl-card cl-test-review"><h4 class="cl-card-title">What to review · Nên ôn lại</h4><ul>' +
              weak.map(function (g) { return '<li><span>' + esc(g.label) + ' <small class="cl-muted">(' + g.correct + '/' + g.total + ')</small></span>' + reviewLink(g) + '</li>'; }).join('') +
            '</ul></div>'
          : '<p class="cl-muted">Không có phần nào dưới 60%. Làm tốt lắm!</p>') +
        '<div class="cl-actions"><button type="button" class="sub-btn-primary" data-ct-again>Take another test</button>' +
          '<button type="button" class="sub-btn-soft" data-ct-toggle-review>Show answers &amp; explanations</button></div>' +
        '<ol class="cl-test-answers" hidden>' + session.questions.map(function (q, i) {
          var a = session.answers[i];
          var ok = a === q.correctIndex;
          return '<li class="' + (ok ? 'is-right' : 'is-wrong') + '">' +
            '<div class="cl-md">' + R.renderMarkdown(q.text) + '</div>' +
            '<p class="cl-small">' + (a === null ? '<b>Not answered</b>' : 'Your answer: <b>' + LETTERS[a] + '</b>') + ' · Correct: <b>' + LETTERS[q.correctIndex] + '</b> <span class="cl-md">' + R.renderInline(q.options[q.correctIndex]) + '</span></p>' +
            (q.explanation ? '<details><summary>Explanation · Lời giải</summary><div class="cl-md">' + R.renderMarkdown(q.explanation) + '</div></details>' : '') +
            '<p class="cl-small cl-muted">' + esc(q.group.label) + '</p>' +
          '</li>';
        }).join('') + '</ol>' +
      '</div>'
    );
  }

  function draw() {
    if (!ctx || !document.body.contains(ctx.root)) return;
    var html;
    if (session && session.chapterId === ctx.data.chapter.id && session.phase === 'running') html = runnerHtml();
    else if (session && session.chapterId === ctx.data.chapter.id && session.phase === 'result') html = resultHtml();
    else html = introHtml();
    ctx.root.innerHTML = html;
    R.typeset(ctx.root);
    stopTimer();
    if (session && session.phase === 'running') {
      timer = setInterval(tick, 1000);
      tick();
    }
  }

  function onClick(e) {
    var t = e.target;
    if (t.closest('[data-ct-start]')) { clearSaved(ctx.data.chapter.id); session = null; start(null); return; }
    if (t.closest('[data-ct-resume]')) { start(loadSaved(ctx.data.chapter.id)); return; }
    if (!session) return;
    var ans = t.closest('[data-ct-answer]');
    if (ans && session.phase === 'running') {
      session.answers[session.index] = Number(ans.getAttribute('data-ct-answer'));
      saveSession();
      draw();
      return;
    }
    var go = t.closest('[data-ct-goto]');
    if (go) { session.index = Number(go.getAttribute('data-ct-goto')); saveSession(); draw(); return; }
    if (t.closest('[data-ct-prev]')) { session.index = Math.max(0, session.index - 1); saveSession(); draw(); return; }
    if (t.closest('[data-ct-next]')) { session.index = Math.min(session.questions.length - 1, session.index + 1); saveSession(); draw(); return; }
    if (t.closest('[data-ct-submit]')) {
      var empty = session.answers.filter(function (a) { return a === null; }).length;
      if (empty && !window.confirm(empty + ' question(s) are not answered yet. Submit anyway?')) return;
      finish(false);
      return;
    }
    if (t.closest('[data-ct-again]')) { session = null; draw(); return; }
    var rv = t.closest('[data-ct-toggle-review]');
    if (rv) {
      var list = ctx.root.querySelector('.cl-test-answers');
      list.hidden = !list.hidden;
      rv.textContent = list.hidden ? 'Show answers & explanations' : 'Hide answers & explanations';
      if (!list.hidden) R.typeset(list);
      return;
    }
    var topic = t.closest('[data-ct-topic]');
    if (topic && ctx.gotoTopic) ctx.gotoTopic(topic.getAttribute('data-ct-topic'));
  }

  /**
   * Mount the module into `root`.
   * @param {HTMLElement} root
   * @param {{ data: object, onSaved?: function, gotoTopic?: function }} options
   */
  function mount(root, options) {
    if (ctx && ctx.root && ctx.root !== root) ctx.root.removeEventListener('click', onClick);
    ctx = { root: root, data: options.data, onSaved: options.onSaved, gotoTopic: options.gotoTopic };
    root.addEventListener('click', onClick);
    draw();
  }

  window.Lib95.chapterTest = { mount: mount };
})();
