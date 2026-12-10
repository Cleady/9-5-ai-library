/**
 * =====================================================================
 * practice-question-editor.js — Inline Question Editor (.tex Sync)
 * =====================================================================
 * Dành riêng cho Staff / Admin / Owner trên Study Mode, Quiz Run,
 * Mock Exam & Review Answers:
 *  - Nút cây bút chì ở góc phải trên khung câu hỏi
 *  - Tạm khóa toàn bộ phím tắt làm bài khi modal mở
 *  - Live LaTeX Preview (MathJax) tự động cập nhật ngay khi gõ (debounce)
 *  - Kiểm tra cân bằng dấu ngoặc { }, $, $$, \( \), \[ \] trước khi lưu
 *  - Gọi PUT /api/practice/questions ghi trực tiếp vào file .tex gốc
 *    & tự động rebuild js/practice-data*.js + quizzes-index.json
 *
 * Export: window.Lib95.practice.editor
 * =====================================================================
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};
  window.Lib95.practice = window.Lib95.practice || {};

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var MIN_OPTIONS = 2;
  var MAX_OPTIONS = 8;
  var ALLOWED_ROLES = ['owner', 'admin', 'staff'];

  var activeOverlay = null;
  var isSaving = false;
  var previousBodyOverflow = '';

  /* ====== PHÂN QUYỀN ====== */
  function getCurrentUser() {
    try {
      var raw = localStorage.getItem('user');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function canEdit() {
    var token = localStorage.getItem('token');
    if (!token) return false;
    var user = getCurrentUser();
    if (!user || !user.role) return false;
    return ALLOWED_ROLES.indexOf(String(user.role).toLowerCase()) !== -1;
  }

  function isOpen() {
    return Boolean(activeOverlay);
  }

  /* ====== TIỆN ÍCH ====== */
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function autoResizeTextarea(ta, minH, maxH) {
    if (!ta) return;
    ta.style.height = 'auto';
    var floorH = minH || 38;
    var ceilH = maxH || 240;
    var nextH = Math.max(floorH, Math.min(ceilH, ta.scrollHeight));
    ta.style.height = nextH + 'px';
  }

  function arraysEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function getQuestionType(q) {
    var practiceNS = window.Lib95.practice || {};
    var isMulti = practiceNS.isMultiQuestion
      ? practiceNS.isMultiQuestion(q)
      : Boolean(q && (q.multiple === true || (Array.isArray(q.correctIndices) && q.correctIndices.length > 1)));
    return isMulti ? 'multiple' : 'single';
  }

  function getQuestionCorrectAnswers(q) {
    if (!q) return [0];
    var isMulti = getQuestionType(q) === 'multiple';
    if (isMulti && Array.isArray(q.correctIndices) && q.correctIndices.length > 0) {
      return q.correctIndices.slice().sort(function (a, b) { return a - b; });
    }
    if (typeof q.correctIndex === 'number' && q.correctIndex >= 0) {
      return [q.correctIndex];
    }
    return [0];
  }

  /**
   * Kiểm tra cân bằng dấu ngoặc nhọn { }, dấu $, $$, \( \), \[ \] phía client
   * (bỏ qua khối code ```...``` và `...`) để cảnh báo sớm ngay khi Staff đang gõ.
   */
  function checkLatexBalance(text, fieldLabel) {
    if (!text) return null;
    var s = String(text)
      .replace(/```[a-z0-9_-]*\n?[\s\S]*?```/g, ' ')
      .replace(/`[^`\n]+`/g, ' ');

    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '\\' && i + 1 < s.length) {
        i++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth < 0) return 'Extra closing "}" in ' + fieldLabel + '.';
      }
    }
    if (depth > 0) return 'Missing ' + depth + ' closing "}" in ' + fieldLabel + '.';

    var noEsc = s.replace(/\\\$/g, '  ');
    var dbl = noEsc.match(/\$\$/g) || [];
    if (dbl.length % 2 !== 0) return 'Unclosed "$$" display math in ' + fieldLabel + '.';
    var withoutDbl = noEsc.replace(/\$\$[\s\S]*?\$\$/g, ' ');
    var sgl = withoutDbl.match(/\$/g) || [];
    if (sgl.length % 2 !== 0) return 'Unclosed "$" math delimiter in ' + fieldLabel + ' (use "\\$" for a literal dollar sign).';

    var oIn = (s.match(/\\\(/g) || []).length;
    var cIn = (s.match(/\\\)/g) || []).length;
    if (oIn !== cIn) return 'Unbalanced "\\( ... \\)" in ' + fieldLabel + '.';

    var oDis = (s.match(/\\\[/g) || []).length;
    var cDis = (s.match(/\\\]/g) || []).length;
    if (oDis !== cDis) return 'Unbalanced "\\[ ... \\]" in ' + fieldLabel + '.';

    return null;
  }

  /**
   * Chuẩn hóa $...$ / $$...$$ sang \(...\) / \[...\] CHỈ dùng cho khung Live Preview
   * (khớp đúng hành vi chuyển đổi của build_subject_quiz.js để MathJax render tức thì).
   */
  function normalizePreviewMath(str) {
    if (!str) return '';
    var codeHold = [];
    var s = String(str).replace(/```[a-z0-9_-]*\n?[\s\S]*?```|`[^`\n]+`/g, function (m) {
      var token = '__PREV_CODE_' + codeHold.length + '__';
      codeHold.push(m);
      return token;
    });

    s = s.replace(/\\\$/g, '__PREV_LIT_DOLLAR__');
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, function (_, inner) {
      return '\\[' + inner.trim() + '\\]';
    });
    s = s.replace(/\$([^$\n\r]+)\$/g, function (m, inner) {
      if (/^\d[\d,.]*$/.test(inner.trim())) return m;
      return '\\(' + inner.trim() + '\\)';
    });
    s = s.replace(/__PREV_LIT_DOLLAR__/g, '$');
    s = s.replace(/__PREV_CODE_(\d+)__/g, function (_, idx) {
      return codeHold[parseInt(idx, 10)];
    });
    return s;
  }

  /* ====== RENDER NÚT BÚT CHÌ Ở GÓC PHẢI TRÊN THẺ CÂU HỎI ====== */
  function renderEditButtonHtml(q, extraAttrs) {
    if (!canEdit() || !q) return '';

    var pencilSvg =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M12 20h9"/>' +
        '<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>' +
      '</svg>';

    return (
      '<div class="prc-q-card-tools">' +
        '<button type="button" class="prc-q-edit-btn" data-edit-question-id="' + escapeHtml(String(q.id)) + '"' + (extraAttrs ? ' ' + extraAttrs : '') + ' title="Edit question (.tex)" aria-label="Edit question (.tex)">' +
          pencilSvg +
        '</button>' +
      '</div>'
    );
  }

  /* ====== ĐÓNG MODAL ====== */
  function closeEditor() {
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
    document.body.style.overflow = previousBodyOverflow;
    isSaving = false;
  }

  /* ====== MỞ MODAL CHỈNH SỬA CÂU HỎI (.tex) ====== */
  function open(question, options) {
    if (!canEdit() || !question) return;
    options = options || {};

    var core = window.Lib95.practice.core;
    if (!core) return;

    closeEditor();

    var keys = core.getQuestionOverrideKeys(question);
    var initialType = getQuestionType(question);
    var initialCorrect = getQuestionCorrectAnswers(question);
    var initialOptions = Array.isArray(question.options) ? question.options.slice() : ['', ''];

    var draft = {
      questionType: initialType,
      questionText: typeof question.text === 'string' ? question.text : '',
      options: initialOptions.slice(),
      correctAnswers: initialCorrect.slice(),
      explanation: typeof question.explanation === 'string' ? question.explanation : ''
    };

    var previewTimer = null;

    var contextBits = [];
    if (options.questionNumber) contextBits.push('Question #' + options.questionNumber);
    if (options.quizTitle) contextBits.push(options.quizTitle);
    contextBits.push(keys.quizKey + ' / ' + keys.questionKey);

    previousBodyOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';

    var overlay = document.createElement('div');
    overlay.className = 'prc-qe-overlay';
    overlay.id = 'prc-q-editor-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'prc-qe-title');

    overlay.innerHTML =
      '<div class="prc-qe-modal prc-qe-modal--split">' +
        /* Header */
        '<div class="prc-qe-header">' +
          '<div class="prc-qe-header-main">' +
            '<div class="prc-qe-title-row">' +
              '<span class="prc-qe-title-icon" aria-hidden="true">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                  '<path d="M12 20h9"/>' +
                  '<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>' +
                '</svg>' +
              '</span>' +
              '<h2 class="prc-qe-title" id="prc-qe-title">Edit Question (.tex)</h2>' +
              '<span class="prc-q-edited-badge"><span class="prc-q-edited-dot"></span>Direct .tex Sync</span>' +
            '</div>' +
            '<p class="prc-qe-subtitle">' + escapeHtml(contextBits.join(' · ')) + '</p>' +
          '</div>' +

          '<div class="prc-qe-header-right">' +
            '<button type="button" class="prc-qe-close-btn" id="prc-qe-close-btn" title="Close (Esc)" aria-label="Close editor">' +
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +

        /* Body: Split view (Editor bên trái + Live LaTeX Preview bên phải) */
        '<div class="prc-qe-body prc-qe-body--split">' +
          '<div class="prc-qe-col-editor">' +
            '<div class="prc-qe-error" id="prc-qe-error" role="alert" hidden></div>' +

            /* 1. Question Type */
            '<div class="prc-qe-field">' +
              '<label class="prc-qe-label">Question Type</label>' +
              '<div class="prc-qe-type-group" role="radiogroup" aria-label="Question type">' +
                '<label class="prc-qe-type-card' + (draft.questionType === 'single' ? ' is-selected' : '') + '">' +
                  '<input type="radio" name="prc-qe-type" value="single"' + (draft.questionType === 'single' ? ' checked' : '') + ' />' +
                  '<span class="prc-qe-type-radio" aria-hidden="true"></span>' +
                  '<span class="prc-qe-type-copy">' +
                    '<strong>Single choice</strong>' +
                    '<small>Only 1 correct answer</small>' +
                  '</span>' +
                '</label>' +
                '<label class="prc-qe-type-card' + (draft.questionType === 'multiple' ? ' is-selected' : '') + '">' +
                  '<input type="radio" name="prc-qe-type" value="multiple"' + (draft.questionType === 'multiple' ? ' checked' : '') + ' />' +
                  '<span class="prc-qe-type-radio" aria-hidden="true"></span>' +
                  '<span class="prc-qe-type-copy">' +
                    '<strong>Multiple choice</strong>' +
                    '<small>Select 1 or more correct answers</small>' +
                  '</span>' +
                '</label>' +
              '</div>' +
            '</div>' +

            /* 2. Question Content (LaTeX) */
            '<div class="prc-qe-field">' +
              '<div class="prc-qe-label-row">' +
                '<label class="prc-qe-label" for="prc-qe-question-text">Question Content (LaTeX)</label>' +
                '<span class="prc-qe-hint">Supports <code>\\( ... \\)</code>, <code>$...$</code>, <code>\\[ ... \\]</code> &amp; code blocks</span>' +
              '</div>' +
              '<textarea id="prc-qe-question-text" class="prc-qe-textarea" rows="3" placeholder="Enter question text...">' + escapeHtml(draft.questionText) + '</textarea>' +
            '</div>' +

            /* 3. Dynamic Answer Options */
            '<div class="prc-qe-field">' +
              '<div class="prc-qe-label-row">' +
                '<label class="prc-qe-label">Answer Options <span class="prc-qe-count-pill" id="prc-qe-opt-count"></span></label>' +
                '<span class="prc-qe-hint" id="prc-qe-correct-hint"></span>' +
              '</div>' +
              '<div class="prc-qe-options-list" id="prc-qe-options-list"></div>' +
              '<div class="prc-qe-options-footer">' +
                '<button type="button" class="prc-qe-add-opt-btn" id="prc-qe-add-opt-btn">' +
                  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
                  'Add option' +
                '</button>' +
              '</div>' +
            '</div>' +

            /* 4. Explanation (LaTeX - Optional) */
            '<div class="prc-qe-field">' +
              '<div class="prc-qe-label-row">' +
                '<label class="prc-qe-label" for="prc-qe-explanation">Explanation <span class="prc-qe-optional">(LaTeX · Optional)</span></label>' +
                '<span class="prc-qe-hint">Shown after Check Answer / Show Answer</span>' +
              '</div>' +
              '<textarea id="prc-qe-explanation" class="prc-qe-textarea" rows="3" placeholder="Add explanation or solution steps...">' + escapeHtml(draft.explanation) + '</textarea>' +
            '</div>' +
          '</div>' +

          /* Live LaTeX Preview Column (cập nhật tự động ngay khi gõ) */
          '<aside class="prc-qe-col-preview" aria-label="Live LaTeX Preview">' +
            '<div class="prc-qe-preview-head">' +
              '<span class="prc-qe-preview-title">Live LaTeX Preview</span>' +
              '<span class="prc-qe-latex-badge is-ok" id="prc-qe-latex-status">LaTeX OK</span>' +
            '</div>' +
            '<div class="prc-qe-latex-warn" id="prc-qe-latex-warn" hidden></div>' +
            '<div class="prc-qe-preview-card" id="prc-qe-preview-card"></div>' +
          '</aside>' +
        '</div>' +

        /* Footer */
        '<div class="prc-qe-footer">' +
          '<div class="prc-qe-footer-left">' +
            '<span class="prc-qe-footer-note">Updates source <code>.tex</code> directly and automatically rebuilds quiz data.</span>' +
          '</div>' +
          '<div class="prc-qe-footer-right">' +
            '<button type="button" class="prc-qe-btn prc-qe-btn-cancel" id="prc-qe-cancel-btn">Cancel</button>' +
            '<button type="button" class="prc-qe-btn prc-qe-btn-save" id="prc-qe-save-btn">Save to .tex</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    activeOverlay = overlay;

    /* Chặn toàn bộ sự kiện bàn phím lan ra ngoài modal làm nhảy phím tắt quiz */
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!isSaving) closeEditor();
        return;
      }
      e.stopPropagation();
    });

    /* DOM references */
    var errEl = overlay.querySelector('#prc-qe-error');
    var qTextEl = overlay.querySelector('#prc-qe-question-text');
    var expEl = overlay.querySelector('#prc-qe-explanation');
    var optionsListEl = overlay.querySelector('#prc-qe-options-list');
    var optCountEl = overlay.querySelector('#prc-qe-opt-count');
    var correctHintEl = overlay.querySelector('#prc-qe-correct-hint');
    var addOptBtn = overlay.querySelector('#prc-qe-add-opt-btn');
    var saveBtn = overlay.querySelector('#prc-qe-save-btn');
    var cancelBtn = overlay.querySelector('#prc-qe-cancel-btn');
    var closeBtn = overlay.querySelector('#prc-qe-close-btn');
    var previewCardEl = overlay.querySelector('#prc-qe-preview-card');
    var latexStatusEl = overlay.querySelector('#prc-qe-latex-status');
    var latexWarnEl = overlay.querySelector('#prc-qe-latex-warn');

    function showError(msg) {
      if (!errEl) return;
      if (!msg) {
        errEl.hidden = true;
        errEl.textContent = '';
      } else {
        errEl.textContent = msg;
        errEl.hidden = false;
        errEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    function updateCorrectHint() {
      if (!correctHintEl) return;
      if (draft.questionType === 'single') {
        correctHintEl.textContent = 'Select 1 correct answer';
      } else {
        var cnt = draft.correctAnswers.length;
        correctHintEl.textContent = cnt > 0
          ? (cnt + ' correct answer' + (cnt > 1 ? 's' : '') + ' selected')
          : 'Check all correct answers';
      }
    }

    function collectLatexWarning() {
      var err = checkLatexBalance(draft.questionText, 'Question content');
      if (err) return err;
      for (var i = 0; i < draft.options.length; i++) {
        err = checkLatexBalance(draft.options[i], 'Option ' + (LETTERS[i] || (i + 1)));
        if (err) return err;
      }
      if (draft.explanation) {
        err = checkLatexBalance(draft.explanation, 'Explanation');
        if (err) return err;
      }
      return null;
    }

    function renderLivePreviewNow() {
      if (!previewCardEl) return;

      var latexErr = collectLatexWarning();
      if (latexStatusEl) {
        latexStatusEl.textContent = latexErr ? 'LaTeX Warning' : 'LaTeX OK';
        latexStatusEl.classList.toggle('is-warn', Boolean(latexErr));
        latexStatusEl.classList.toggle('is-ok', !latexErr);
      }
      if (latexWarnEl) {
        if (latexErr) {
          latexWarnEl.textContent = latexErr;
          latexWarnEl.hidden = false;
        } else {
          latexWarnEl.textContent = '';
          latexWarnEl.hidden = true;
        }
      }

      var practiceNS = window.Lib95.practice || {};
      var formatMath = practiceNS.formatMathText || function (s) { return escapeHtml(s || ''); };
      var renderBody = practiceNS.renderQuestionBody;
      var typeset = practiceNS.typesetMath;

      var normQuestion = normalizePreviewMath(draft.questionText);
      var normExplanation = normalizePreviewMath(draft.explanation);

      var previewQuestion = Object.assign({}, question, {
        text: normQuestion,
        options: draft.options.map(normalizePreviewMath),
        multiple: draft.questionType === 'multiple',
        correctIndex: draft.correctAnswers.length > 0 ? draft.correctAnswers[0] : 0,
        correctIndices: draft.questionType === 'multiple' ? draft.correctAnswers.slice() : undefined,
        explanation: normExplanation
      });

      var isMulti = draft.questionType === 'multiple';
      var labelHtml = isMulti
        ? '<p class="prc-question-label prc-label-multi"><span class="prc-badge-multi">Multiple select</span> (Select all that apply)</p>'
        : '<p class="prc-question-label">Multiple choice</p>';

      var bodyHtml = normQuestion.trim()
        ? (renderBody ? renderBody(previewQuestion, formatMath) : '<div class="prc-question-text">' + formatMath(normQuestion) + '</div>')
        : '<div class="prc-question-text" style="opacity:0.5;font-style:italic;">(Question content is empty)</div>';

      var optsHtml = '<ul class="prc-options-list' + (isMulti ? ' prc-options-list-multi' : '') + ' prc-qe-preview-options">';
      for (var i = 0; i < draft.options.length; i++) {
        var isCorrect = draft.correctAnswers.indexOf(i) !== -1;
        var normOpt = normalizePreviewMath(draft.options[i]);
        var optText = normOpt.trim()
          ? formatMath(normOpt)
          : '<em style="opacity:0.5;">(Empty option)</em>';
        optsHtml +=
          '<li class="prc-option' + (isMulti ? ' prc-option-multi' : '') + (isCorrect ? ' prc-option-correct' : '') + '">' +
            '<div class="prc-option-label" style="cursor:default;">' +
              '<span class="prc-option-letter">' + (LETTERS[i] || (i + 1)) + '</span>' +
              '<span class="prc-option-text">' + optText + '</span>' +
              (isCorrect ? '<span class="prc-qe-preview-correct-tag">Correct</span>' : '') +
            '</div>' +
          '</li>';
      }
      optsHtml += '</ul>';

      var expHtml = '';
      if (normExplanation.trim()) {
        expHtml =
          '<div class="prc-review-explanation" style="margin-top:12px;">' +
            '<strong>Explanation:</strong>' +
            '<div style="margin-top:6px;">' + formatMath(normExplanation, true) + '</div>' +
          '</div>';
      }

      previewCardEl.innerHTML = labelHtml + bodyHtml + optsHtml + expHtml;

      if (typeset) {
        typeset(previewCardEl);
      }
    }

    function schedulePreview() {
      if (previewTimer) clearTimeout(previewTimer);
      previewTimer = setTimeout(renderLivePreviewNow, 160);
    }

    /* Render danh sách đáp án động */
    function renderOptionsRows(focusIndex) {
      if (!optionsListEl) return;

      var isMultiple = draft.questionType === 'multiple';
      var inputType = isMultiple ? 'checkbox' : 'radio';
      var canDelete = draft.options.length > MIN_OPTIONS;

      if (optCountEl) {
        optCountEl.textContent = draft.options.length + ' / ' + MAX_OPTIONS;
      }
      updateCorrectHint();

      if (addOptBtn) {
        addOptBtn.disabled = draft.options.length >= MAX_OPTIONS;
        addOptBtn.title = draft.options.length >= MAX_OPTIONS ? 'Maximum 8 options allowed' : 'Add a new answer option';
      }

      var html = '';
      for (var i = 0; i < draft.options.length; i++) {
        var letter = LETTERS[i] || String(i + 1);
        var isCorrect = draft.correctAnswers.indexOf(i) !== -1;
        html +=
          '<div class="prc-qe-opt-row' + (isCorrect ? ' is-correct' : '') + '" data-opt-index="' + i + '">' +
            '<label class="prc-qe-opt-toggle" title="' + (isCorrect ? 'Marked as correct' : 'Mark as correct') + '">' +
              '<input type="' + inputType + '" name="prc-qe-correct" class="prc-qe-opt-check" value="' + i + '"' + (isCorrect ? ' checked' : '') + ' aria-label="Mark option ' + letter + ' as correct" />' +
              '<span class="prc-qe-opt-indicator' + (isMultiple ? ' is-multi' : ' is-single') + '" aria-hidden="true">' +
                '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' +
              '</span>' +
            '</label>' +
            '<span class="prc-qe-opt-letter">' + letter + '</span>' +
            '<textarea class="prc-qe-opt-input" rows="1" data-opt-input="' + i + '" placeholder="Option ' + letter + ' text...">' + escapeHtml(draft.options[i]) + '</textarea>' +
            '<button type="button" class="prc-qe-opt-del" data-opt-del="' + i + '"' + (canDelete ? '' : ' disabled') + ' title="' + (canDelete ? 'Remove option ' + letter : 'At least 2 options are required') + '" aria-label="Remove option ' + letter + '">' +
              '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>' +
            '</button>' +
          '</div>';
      }

      optionsListEl.innerHTML = html;

      optionsListEl.querySelectorAll('.prc-qe-opt-input').forEach(function (ta) {
        autoResizeTextarea(ta, 38, 180);
        ta.addEventListener('input', function () {
          var idx = parseInt(ta.getAttribute('data-opt-input'), 10);
          draft.options[idx] = ta.value;
          autoResizeTextarea(ta, 38, 180);
          showError('');
          schedulePreview();
        });
      });

      optionsListEl.querySelectorAll('.prc-qe-opt-check').forEach(function (inp) {
        inp.addEventListener('change', function () {
          var idx = parseInt(inp.value, 10);
          if (draft.questionType === 'single') {
            draft.correctAnswers = [idx];
          } else {
            var pos = draft.correctAnswers.indexOf(idx);
            if (inp.checked && pos === -1) {
              draft.correctAnswers.push(idx);
              draft.correctAnswers.sort(function (a, b) { return a - b; });
            } else if (!inp.checked && pos !== -1) {
              draft.correctAnswers.splice(pos, 1);
            }
          }
          showError('');
          optionsListEl.querySelectorAll('.prc-qe-opt-row').forEach(function (row) {
            var rIdx = parseInt(row.getAttribute('data-opt-index'), 10);
            var active = draft.correctAnswers.indexOf(rIdx) !== -1;
            row.classList.toggle('is-correct', active);
            var toggleLabel = row.querySelector('.prc-qe-opt-toggle');
            if (toggleLabel) toggleLabel.title = active ? 'Marked as correct' : 'Mark as correct';
          });
          updateCorrectHint();
          renderLivePreviewNow();
        });
      });

      optionsListEl.querySelectorAll('.prc-qe-opt-del').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (draft.options.length <= MIN_OPTIONS) return;
          var idx = parseInt(btn.getAttribute('data-opt-del'), 10);
          draft.options.splice(idx, 1);

          var nextCorrect = [];
          for (var c = 0; c < draft.correctAnswers.length; c++) {
            var val = draft.correctAnswers[c];
            if (val < idx) nextCorrect.push(val);
            else if (val > idx) nextCorrect.push(val - 1);
          }
          draft.correctAnswers = nextCorrect;
          renderOptionsRows();
          renderLivePreviewNow();
        });
      });

      if (typeof focusIndex === 'number') {
        var targetInput = optionsListEl.querySelector('[data-opt-input="' + focusIndex + '"]');
        if (targetInput) {
          targetInput.focus();
          targetInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }

    /* Đổi loại câu hỏi Single / Multiple */
    overlay.querySelectorAll('input[name="prc-qe-type"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        draft.questionType = radio.value === 'multiple' ? 'multiple' : 'single';
        if (draft.questionType === 'single' && draft.correctAnswers.length > 1) {
          draft.correctAnswers = [draft.correctAnswers[0]];
        }
        overlay.querySelectorAll('.prc-qe-type-card').forEach(function (card) {
          var inp = card.querySelector('input');
          card.classList.toggle('is-selected', Boolean(inp && inp.checked));
        });
        showError('');
        renderOptionsRows();
        renderLivePreviewNow();
      });
    });

    /* Auto-resize và live-sync cho Question Content & Explanation */
    autoResizeTextarea(qTextEl, 86, 260);
    autoResizeTextarea(expEl, 86, 260);

    qTextEl.addEventListener('input', function () {
      draft.questionText = qTextEl.value;
      autoResizeTextarea(qTextEl, 86, 260);
      showError('');
      schedulePreview();
    });
    expEl.addEventListener('input', function () {
      draft.explanation = expEl.value;
      autoResizeTextarea(expEl, 86, 260);
      showError('');
      schedulePreview();
    });

    /* Nút + Add option */
    addOptBtn.addEventListener('click', function () {
      if (draft.options.length >= MAX_OPTIONS) return;
      draft.options.push('');
      showError('');
      renderOptionsRows(draft.options.length - 1);
      renderLivePreviewNow();
    });

    /* Validate trước khi gửi API */
    function validateDraft() {
      var trimmedQ = draft.questionText.trim();
      if (!trimmedQ) return 'Question content cannot be empty.';
      if (draft.options.length < MIN_OPTIONS || draft.options.length > MAX_OPTIONS) {
        return 'Please provide between ' + MIN_OPTIONS + ' and ' + MAX_OPTIONS + ' options.';
      }
      for (var i = 0; i < draft.options.length; i++) {
        if (!draft.options[i] || !draft.options[i].trim()) {
          return 'Option ' + (LETTERS[i] || (i + 1)) + ' cannot be empty.';
        }
      }
      if (!draft.correctAnswers || draft.correctAnswers.length === 0) {
        return 'Please mark at least one option as the correct answer.';
      }
      if (draft.questionType === 'single' && draft.correctAnswers.length !== 1) {
        return 'Single choice questions must have exactly one correct answer.';
      }
      var latexErr = collectLatexWarning();
      if (latexErr) return latexErr;
      return null;
    }

    /* Lưu trực tiếp vào file .tex & rebuild (PUT /api/practice/questions) */
    saveBtn.addEventListener('click', function () {
      if (isSaving) return;

      var validationErr = validateDraft();
      if (validationErr) {
        showError(validationErr);
        return;
      }

      isSaving = true;
      showError('');
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving & rebuilding...';
      cancelBtn.disabled = true;

      var payload = {
        quizKey: keys.quizKey,
        questionKey: keys.questionKey,
        questionText: draft.questionText.trim(),
        questionType: draft.questionType,
        options: draft.options.map(function (o) { return o.trim(); }),
        correctAnswers: draft.correctAnswers.slice().sort(function (a, b) { return a - b; }),
        explanation: draft.explanation.trim()
      };

      var token = localStorage.getItem('token') || '';
      fetch('/api/practice/questions', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify(payload)
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok || !data.success) {
              throw new Error(data.error || 'Failed to save question to .tex.');
            }
            return data;
          });
        })
        .then(function (data) {
          var updated = data.question || {};
          var nextOptions = Array.isArray(updated.options) ? updated.options.slice() : payload.options.slice();
          var nextIsMulti = Boolean(updated.multiple === true || (Array.isArray(updated.correctIndices) && updated.correctIndices.length > 1));
          var nextType = nextIsMulti ? 'multiple' : 'single';
          var nextCorrect = nextIsMulti
            ? (updated.correctIndices || payload.correctAnswers).slice().sort(function (a, b) { return a - b; })
            : [typeof updated.correctIndex === 'number' ? updated.correctIndex : payload.correctAnswers[0]];

          var optionsChanged = !arraysEqual(initialOptions, nextOptions);
          var typeChanged = initialType !== nextType;
          var correctChanged = !arraysEqual(initialCorrect, nextCorrect);

          /* Cập nhật trực tiếp object câu hỏi trong bộ nhớ đang load */
          question.text = typeof updated.text === 'string' ? updated.text : payload.questionText;
          question.options = nextOptions;
          question.correctIndex = nextCorrect[0];
          if (nextIsMulti) {
            question.multiple = true;
            question.correctIndices = nextCorrect.slice();
          } else {
            delete question.multiple;
            delete question.correctIndices;
          }
          question.explanation = typeof updated.explanation === 'string' ? updated.explanation : payload.explanation;
          if (updated.diagrams) question.diagrams = updated.diagrams;
          delete question._override;

          closeEditor();
          core.showToast(data.message || 'Saved to .tex and rebuilt successfully.');

          if (typeof options.onSaved === 'function') {
            options.onSaved(question, {
              optionsChanged: optionsChanged,
              typeChanged: typeChanged,
              correctChanged: correctChanged
            });
          }
        })
        .catch(function (err) {
          isSaving = false;
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save to .tex';
          cancelBtn.disabled = false;
          showError(err.message || 'Could not save question to .tex.');
          core.showToast(err.message || 'Failed to save question.');
        });
    });

    /* Đóng modal */
    cancelBtn.addEventListener('click', function () {
      if (!isSaving) closeEditor();
    });
    closeBtn.addEventListener('click', function () {
      if (!isSaving) closeEditor();
    });
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay && !isSaving) closeEditor();
    });

    /* Khởi tạo danh sách đáp án + render Live Preview ban đầu */
    renderOptionsRows();
    renderLivePreviewNow();
    setTimeout(function () {
      if (qTextEl) qTextEl.focus();
    }, 30);
  }

  window.Lib95.practice.editor = {
    canEdit: canEdit,
    isOpen: isOpen,
    renderEditButtonHtml: renderEditButtonHtml,
    open: open,
    close: closeEditor
  };
})();
