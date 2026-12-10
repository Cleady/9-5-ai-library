/**
 * File: js/study-comments.js
 * Module Discussion & Feedback cho Study Mode (9.5 AI CLUB)
 * - Bình luận theo từng câu hỏi (quizId + questionId)
 * - Autocomplete hashtag khi gõ '#' (hỗ trợ bàn phím ArrowUp/Down/Enter/Tab/Backspace)
 * - Gắn nhiều tag không trùng lặp, chặn hashtag không hợp lệ
 * - Trả lời lồng nhau (nested replies), Thích, Sửa, Xóa, Sắp xếp, Phân trang
 * - Xem nhanh trạng thái & hội thoại issue do chính mình báo cáo
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};

  var TAG_DEFS = [
    { name: 'report', label: '#report', desc: 'Report incorrect learning content', behavior: 'Creates issue' },
    { name: 'question', label: '#question', desc: 'Ask a question about the material', behavior: 'Discussion' },
    { name: 'typo', label: '#typo', desc: 'Report spelling or formatting errors', behavior: 'Creates issue' },
    { name: 'suggestion', label: '#suggestion', desc: 'Suggest improvements', behavior: 'Feedback' },
    { name: 'bug', label: '#bug', desc: 'Report technical problems', behavior: 'Creates issue' },
    { name: 'praise', label: '#praise', desc: 'Positive feedback', behavior: 'Discussion' }
  ];

  var ISSUE_TAGS = ['report', 'bug', 'typo'];

  var state = {
    context: null,
    sort: 'newest',
    page: 1,
    limit: 10,
    totalComments: 0,
    hasMore: false,
    comments: [],
    selectedTags: [],
    collapsed: false,
    loading: false,
    submitting: false,
    dropdownOpen: false,
    dropdownItems: [],
    dropdownIndex: 0,
    activeHashRange: null,
    openReplyForId: null,
    editingCommentId: null,
    requestSeq: 0
  };

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getCurrentUser() {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch (e) {
      return null;
    }
  }

  function getToken() {
    return localStorage.getItem('token') || '';
  }

  function formatRelativeTime(dateInput) {
    if (!dateInput) return '';
    var d = new Date(dateInput);
    if (isNaN(d.getTime())) return '';
    var diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 45) return 'Just now';
    if (diffSec < 90) return '1 min ago';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + ' min ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    if (diffSec < 2592000) return Math.floor(diffSec / 86400) + 'd ago';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatStatusLabel(status) {
    return String(status || 'open').replace(/_/g, ' ').toUpperCase();
  }

  function renderAvatarHtml(user, small) {
    var name = (user && (user.name || user.full_name || user.username)) || 'S';
    var initial = escapeHtml(String(name).charAt(0).toUpperCase());
    var cls = small ? 'sc-avatar sc-avatar-sm' : 'sc-avatar';
    var avatarUrl = user && (user.avatarUrl || user.avatar_url);
    if (avatarUrl) {
      var safeUrl = String(avatarUrl).replace(/["'()\\\n\r]/g, '');
      return '<span class="' + cls + '" style="background-image:url(\'' + safeUrl + '\')"></span>';
    }
    return '<span class="' + cls + '">' + initial + '</span>';
  }

  function renderRoleBadge(role) {
    if (!role || role === 'member') return '';
    var r = String(role).toLowerCase();
    return '<span class="sc-role-pill sc-role-pill--' + escapeHtml(r) + '">' + escapeHtml(r) + '</span>';
  }

  function showToast(msg) {
    if (window.Lib95 && window.Lib95.practice && window.Lib95.practice.core && typeof window.Lib95.practice.core.showToast === 'function') {
      window.Lib95.practice.core.showToast(msg);
    }
  }

  async function apiRequest(url, options) {
    var token = getToken();
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
      (options && options.headers) || {}
    );
    var res = await fetch(url, Object.assign({}, options || {}, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      throw new Error(data.error || ('Request failed (' + res.status + ')'));
    }
    return data;
  }

  function getRootEl() {
    return document.getElementById('sc-discussion-root');
  }

  function renderShell() {
    var root = getRootEl();
    if (!root) return;

    var user = getCurrentUser();
    var displayName = user
      ? (user.full_name || (user.username ? user.username.split('@')[0] : 'Student'))
      : 'Guest';
    var countLabel = state.totalComments === 1 ? '1 comment' : state.totalComments + ' comments';

    root.innerHTML =
      '<div class="sc-header">' +
        '<div class="sc-header-left">' +
          '<h2 class="sc-title">Discussion &amp; Feedback</h2>' +
          '<span class="sc-count-pill" id="sc-count-pill">' + escapeHtml(countLabel) + '</span>' +
        '</div>' +
        '<div class="sc-header-right">' +
          '<select class="sc-sort-select" id="sc-sort-select" aria-label="Sort comments">' +
            '<option value="newest"' + (state.sort === 'newest' ? ' selected' : '') + '>Newest first</option>' +
            '<option value="oldest"' + (state.sort === 'oldest' ? ' selected' : '') + '>Oldest first</option>' +
            '<option value="liked"' + (state.sort === 'liked' ? ' selected' : '') + '>Most liked</option>' +
          '</select>' +
          '<button type="button" class="sc-collapse-btn" id="sc-collapse-btn" aria-expanded="' + (!state.collapsed) + '">' +
            (state.collapsed ? 'Expand' : 'Collapse') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="sc-body" id="sc-body"' + (state.collapsed ? ' hidden' : '') + '>' +
        (user && getToken()
          ? '<div class="sc-composer" id="sc-composer">' +
              renderAvatarHtml(user, false) +
              '<div class="sc-composer-main">' +
                '<div class="sc-composer-user">' +
                  '<span class="sc-composer-name">' + escapeHtml(displayName) + ' ' + renderRoleBadge(user.role) + '</span>' +
                  '<span class="sc-composer-hint">Type <strong>#</strong> to tag (#report, #question, #typo, #bug, #suggestion, #praise)</span>' +
                '</div>' +
                '<div class="sc-selected-tags" id="sc-selected-tags"></div>' +
                '<textarea class="sc-textarea" id="sc-composer-input" placeholder="Write a comment or report an issue..." maxlength="2000"></textarea>' +
                '<div class="sc-tag-dropdown" id="sc-tag-dropdown" role="listbox" hidden></div>' +
                '<div id="sc-issue-notice" hidden></div>' +
                '<div class="sc-error-inline" id="sc-composer-error" hidden></div>' +
                '<div class="sc-composer-footer">' +
                  '<div class="sc-quick-tags" id="sc-quick-tags">' +
                    TAG_DEFS.map(function (t) {
                      return '<button type="button" class="sc-quick-tag-btn" data-add-tag="' + t.name + '">' + t.label + '</button>';
                    }).join('') +
                  '</div>' +
                  '<button type="button" class="sc-post-btn" id="sc-post-btn">Post Comment</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          : '<div class="sc-empty">Please <a href="/pages/auth/login.html" style="color:var(--color-primary);font-weight:600;">sign in</a> to join the discussion or report an issue.</div>'
        ) +
        '<div class="sc-list" id="sc-comment-list"></div>' +
        '<div class="sc-load-more-wrap" id="sc-load-more-wrap" hidden>' +
          '<button type="button" class="sc-load-more-btn" id="sc-load-more-btn">Load more comments</button>' +
        '</div>' +
      '</div>';

    bindShellEvents();
    renderSelectedTags();
    renderCommentList();
  }

  function renderSelectedTags() {
    var wrap = document.getElementById('sc-selected-tags');
    var notice = document.getElementById('sc-issue-notice');
    if (wrap) {
      wrap.innerHTML = state.selectedTags.map(function (tag) {
        return (
          '<span class="sc-tag sc-tag--' + escapeHtml(tag) + '">' +
            '#' + escapeHtml(tag) +
            '<button type="button" class="sc-tag-remove" data-remove-tag="' + escapeHtml(tag) + '" aria-label="Remove #' + escapeHtml(tag) + '">&times;</button>' +
          '</span>'
        );
      }).join('');

      wrap.querySelectorAll('[data-remove-tag]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          removeTag(btn.getAttribute('data-remove-tag'));
        });
      });
    }

    if (notice) {
      var hasIssueTag = state.selectedTags.some(function (t) { return ISSUE_TAGS.indexOf(t) !== -1; });
      var hasSuggestion = state.selectedTags.indexOf('suggestion') !== -1;
      if (hasIssueTag) {
        notice.className = 'sc-issue-notice';
        notice.textContent = 'This comment will automatically create 1 tracked issue in the Feedback Center for Staff & Admin review.';
        notice.hidden = false;
      } else if (hasSuggestion) {
        notice.className = 'sc-issue-notice is-suggestion';
        notice.textContent = 'This suggestion will be recorded in the Feedback Center for the team to review.';
        notice.hidden = false;
      } else {
        notice.hidden = true;
      }
    }
  }

  function addTag(tagName) {
    var clean = String(tagName || '').toLowerCase().replace(/^#/, '');
    var valid = TAG_DEFS.some(function (t) { return t.name === clean; });
    if (!valid) return false;
    if (state.selectedTags.indexOf(clean) !== -1) return false;
    state.selectedTags.push(clean);
    renderSelectedTags();
    return true;
  }

  function removeTag(tagName) {
    state.selectedTags = state.selectedTags.filter(function (t) { return t !== tagName; });
    renderSelectedTags();
  }

  function closeTagDropdown() {
    state.dropdownOpen = false;
    state.activeHashRange = null;
    var dd = document.getElementById('sc-tag-dropdown');
    if (dd) dd.hidden = true;
  }

  function renderTagDropdown() {
    var dd = document.getElementById('sc-tag-dropdown');
    if (!dd) return;
    if (!state.dropdownOpen || state.dropdownItems.length === 0) {
      dd.hidden = true;
      return;
    }

    dd.innerHTML = state.dropdownItems.map(function (t, idx) {
      var cls = 'sc-tag-option' + (idx === state.dropdownIndex ? ' is-highlighted' : '');
      return (
        '<button type="button" class="' + cls + '" data-pick-tag="' + t.name + '" role="option" aria-selected="' + (idx === state.dropdownIndex) + '">' +
          '<span class="sc-tag-option-left">' +
            '<span class="sc-tag sc-tag--' + t.name + '">' + t.label + '</span>' +
            '<span class="sc-tag-option-desc">' + escapeHtml(t.desc) + '</span>' +
          '</span>' +
          '<span class="sc-tag-option-behavior">' + escapeHtml(t.behavior) + '</span>' +
        '</button>'
      );
    }).join('');

    dd.hidden = false;
    dd.querySelectorAll('[data-pick-tag]').forEach(function (btn) {
      btn.addEventListener('mousedown', function (e) {
        e.preventDefault();
        selectTagFromDropdown(btn.getAttribute('data-pick-tag'));
      });
    });
  }

  function selectTagFromDropdown(tagName) {
    var input = document.getElementById('sc-composer-input');
    if (input && state.activeHashRange) {
      var val = input.value;
      var before = val.slice(0, state.activeHashRange.start);
      var after = val.slice(state.activeHashRange.end);
      input.value = (before + after).replace(/\s{2,}/g, ' ');
      var pos = before.length;
      input.setSelectionRange(pos, pos);
    }
    addTag(tagName);
    closeTagDropdown();
    if (input) input.focus();
  }

  function handleComposerInput(e) {
    var input = e.target;
    var caret = input.selectionStart || 0;
    var textBeforeCaret = input.value.slice(0, caret);
    var match = textBeforeCaret.match(/(?:^|\s)(#[a-zA-Z0-9_]*)$/);

    if (!match) {
      closeTagDropdown();
      return;
    }

    var token = match[1]; // ví dụ "#re"
    var query = token.slice(1).toLowerCase();
    var startPos = caret - token.length;
    var filtered = TAG_DEFS.filter(function (t) {
      return state.selectedTags.indexOf(t.name) === -1 && t.name.indexOf(query) === 0;
    });

    if (filtered.length === 0) {
      closeTagDropdown();
      return;
    }

    state.dropdownOpen = true;
    state.dropdownItems = filtered;
    state.dropdownIndex = 0;
    state.activeHashRange = { start: startPos, end: caret };
    renderTagDropdown();
  }

  function handleComposerKeydown(e) {
    var input = e.target;

    if (state.dropdownOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        state.dropdownIndex = (state.dropdownIndex + 1) % state.dropdownItems.length;
        renderTagDropdown();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        state.dropdownIndex = (state.dropdownIndex - 1 + state.dropdownItems.length) % state.dropdownItems.length;
        renderTagDropdown();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        var chosen = state.dropdownItems[state.dropdownIndex];
        if (chosen) selectTagFromDropdown(chosen.name);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeTagDropdown();
        return;
      }
    }

    // Backspace ở vị trí đầu chuỗi rỗng -> xóa tag chip cuối cùng
    if (e.key === 'Backspace' && input.selectionStart === 0 && input.selectionEnd === 0 && state.selectedTags.length > 0) {
      e.preventDefault();
      state.selectedTags.pop();
      renderSelectedTags();
    }
  }

  function validateInlineHashtags(text) {
    var matches = String(text || '').match(/(?:^|\s)#([a-zA-Z0-9_]+)/g) || [];
    var invalid = [];
    var validNames = TAG_DEFS.map(function (t) { return t.name; });
    for (var i = 0; i < matches.length; i++) {
      var tag = matches[i].trim().slice(1).toLowerCase();
      if (validNames.indexOf(tag) === -1) {
        invalid.push('#' + tag);
      }
    }
    return invalid;
  }

  function setComposerError(msg) {
    var el = document.getElementById('sc-composer-error');
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  async function submitNewComment() {
    if (state.submitting || !state.context) return;
    var input = document.getElementById('sc-composer-input');
    var btn = document.getElementById('sc-post-btn');
    if (!input) return;

    setComposerError('');
    var content = input.value.trim();
    if (content.length < 2) {
      setComposerError('Please enter at least 2 characters.');
      input.focus();
      return;
    }

    var invalidTags = validateInlineHashtags(content);
    if (invalidTags.length > 0) {
      setComposerError('Unsupported hashtag(s): ' + invalidTags.join(', ') + '. Allowed tags: #report, #question, #typo, #suggestion, #bug, #praise.');
      return;
    }

    state.submitting = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Posting...';
    }

    try {
      var payload = Object.assign({}, state.context, {
        content: content,
        tags: state.selectedTags.slice()
      });
      var data = await apiRequest('/api/study-comments', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      input.value = '';
      state.selectedTags = [];
      closeTagDropdown();
      renderSelectedTags();
      showToast(data.message || 'Comment posted.');

      state.page = 1;
      await fetchComments(false);
    } catch (err) {
      setComposerError(err.message || 'Failed to post comment.');
    } finally {
      state.submitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Post Comment';
      }
    }
  }

  function renderSingleCommentHtml(c, isReply) {
    var cls = isReply ? 'sc-reply-item' : 'sc-item';
    var hashTarget = window.location.hash === '#comment-' + c.id;
    if (hashTarget) cls += ' is-highlighted';

    var tagsHtml = (c.tags || []).map(function (t) {
      return '<span class="sc-tag sc-tag--' + escapeHtml(t) + '">#' + escapeHtml(t) + '</span>';
    }).join('');

    var issueChipHtml = '';
    if (c.linkedIssue) {
      issueChipHtml =
        '<button type="button" class="sc-issue-chip sc-issue-chip--' + escapeHtml(c.linkedIssue.status) + '" data-open-issue="' + c.linkedIssue.id + '" title="View issue status and thread">' +
          'Issue #' + c.linkedIssue.id + ' · ' + escapeHtml(formatStatusLabel(c.linkedIssue.status)) +
        '</button>';
    }

    var isEditing = state.editingCommentId === c.id;
    var bodyHtml = isEditing
      ? '<div class="sc-inline-form">' +
          '<textarea class="sc-textarea" id="sc-edit-input-' + c.id + '" maxlength="2000">' + escapeHtml(c.content) + '</textarea>' +
          '<div class="sc-inline-form-actions">' +
            '<button type="button" class="sc-btn-ghost" data-cancel-edit>Cancel</button>' +
            '<button type="button" class="sc-post-btn" data-save-edit="' + c.id + '">Save</button>' +
          '</div>' +
        '</div>'
      : '<p class="sc-content">' +
          (c.replyToName ? '<span class="sc-reply-mention">@' + escapeHtml(c.replyToName) + '</span>' : '') +
          escapeHtml(c.content) +
        '</p>';

    var replyFormHtml = '';
    if (state.openReplyForId === c.id && getToken()) {
      replyFormHtml =
        '<div class="sc-inline-form" id="sc-reply-form-' + c.id + '">' +
          '<textarea class="sc-textarea" id="sc-reply-input-' + c.id + '" placeholder="Write a reply to ' + escapeHtml(c.author.name) + '..." maxlength="2000"></textarea>' +
          '<div class="sc-inline-form-actions">' +
            '<button type="button" class="sc-btn-ghost" data-cancel-reply>Cancel</button>' +
            '<button type="button" class="sc-post-btn" data-submit-reply="' + c.id + '">Reply</button>' +
          '</div>' +
        '</div>';
    }

    var repliesHtml = '';
    if (!isReply && c.replies && c.replies.length > 0) {
      repliesHtml =
        '<div class="sc-replies">' +
          c.replies.map(function (rep) { return renderSingleCommentHtml(rep, true); }).join('') +
        '</div>';
    }

    return (
      '<article class="' + cls + '" id="comment-' + c.id + '">' +
        '<div class="sc-item-head">' +
          '<div class="sc-item-author">' +
            renderAvatarHtml(c.author, isReply) +
            '<div class="sc-author-meta">' +
              '<span class="sc-author-name">' + escapeHtml(c.author.name) + '</span>' +
              renderRoleBadge(c.author.role) +
              '<span class="sc-time">' + escapeHtml(formatRelativeTime(c.createdAt)) + (c.edited ? ' · edited' : '') + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        ((tagsHtml || issueChipHtml) ? '<div class="sc-item-tags">' + tagsHtml + issueChipHtml + '</div>' : '') +
        bodyHtml +
        '<div class="sc-actions">' +
          '<button type="button" class="sc-action-btn' + (c.likedByMe ? ' is-liked' : '') + '" data-like-id="' + c.id + '">' +
            '<span>' + (c.likedByMe ? '♥' : '♡') + '</span> ' +
            '<span class="sc-like-count">' + c.likeCount + '</span> ' + (c.likeCount === 1 ? 'Like' : 'Likes') +
          '</button>' +
          (getToken()
            ? '<button type="button" class="sc-action-btn" data-reply-id="' + c.id + '">Reply</button>'
            : '') +
          (c.canEdit
            ? '<button type="button" class="sc-action-btn" data-edit-id="' + c.id + '">Edit</button>'
            : '') +
          (c.canDelete
            ? '<button type="button" class="sc-action-btn sc-action-btn--danger" data-delete-id="' + c.id + '">Delete</button>'
            : '') +
        '</div>' +
        replyFormHtml +
        repliesHtml +
      '</article>'
    );
  }

  function renderCommentList() {
    var listEl = document.getElementById('sc-comment-list');
    var countPill = document.getElementById('sc-count-pill');
    var loadMoreWrap = document.getElementById('sc-load-more-wrap');

    if (countPill) {
      countPill.textContent = state.totalComments === 1 ? '1 comment' : state.totalComments + ' comments';
    }
    if (!listEl) return;

    if (state.loading && state.comments.length === 0) {
      listEl.innerHTML = '<div class="sc-empty">Loading discussion...</div>';
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      return;
    }

    if (state.comments.length === 0) {
      listEl.innerHTML = '<div class="sc-empty">No comments for this question yet. Start a discussion or report an issue with <strong>#report</strong>.</div>';
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      return;
    }

    listEl.innerHTML = state.comments.map(function (c) {
      return renderSingleCommentHtml(c, false);
    }).join('');

    if (loadMoreWrap) {
      loadMoreWrap.hidden = !state.hasMore;
    }

    bindCommentItemEvents(listEl);
  }

  function bindShellEvents() {
    var sortSelect = document.getElementById('sc-sort-select');
    var collapseBtn = document.getElementById('sc-collapse-btn');
    var input = document.getElementById('sc-composer-input');
    var postBtn = document.getElementById('sc-post-btn');
    var loadMoreBtn = document.getElementById('sc-load-more-btn');

    if (sortSelect) {
      sortSelect.addEventListener('change', function () {
        state.sort = sortSelect.value;
        state.page = 1;
        fetchComments(false);
      });
    }

    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        state.collapsed = !state.collapsed;
        var body = document.getElementById('sc-body');
        if (body) body.hidden = state.collapsed;
        collapseBtn.textContent = state.collapsed ? 'Expand' : 'Collapse';
        collapseBtn.setAttribute('aria-expanded', String(!state.collapsed));
      });
    }

    if (input) {
      input.addEventListener('input', handleComposerInput);
      input.addEventListener('keydown', handleComposerKeydown);
      input.addEventListener('blur', function () {
        setTimeout(closeTagDropdown, 150);
      });
    }

    if (postBtn) {
      postBtn.addEventListener('click', submitNewComment);
    }

    document.querySelectorAll('#sc-quick-tags [data-add-tag]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        addTag(btn.getAttribute('data-add-tag'));
        if (input) input.focus();
      });
    });

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', function () {
        state.page += 1;
        fetchComments(true);
      });
    }
  }

  function bindCommentItemEvents(listEl) {
    // Like
    listEl.querySelectorAll('[data-like-id]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!getToken()) {
          showToast('Please sign in to like comments.');
          return;
        }
        var id = parseInt(btn.getAttribute('data-like-id'), 10);
        try {
          await apiRequest('/api/study-comments/' + id + '/like', { method: 'POST' });
          await fetchComments(false, true);
        } catch (err) {
          showToast(err.message || 'Failed to update like.');
        }
      });
    });

    // Open reply box
    listEl.querySelectorAll('[data-reply-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = parseInt(btn.getAttribute('data-reply-id'), 10);
        state.openReplyForId = state.openReplyForId === id ? null : id;
        state.editingCommentId = null;
        renderCommentList();
        var replyInput = document.getElementById('sc-reply-input-' + id);
        if (replyInput) replyInput.focus();
      });
    });

    listEl.querySelectorAll('[data-cancel-reply]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.openReplyForId = null;
        renderCommentList();
      });
    });

    // Submit reply
    listEl.querySelectorAll('[data-submit-reply]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var parentId = parseInt(btn.getAttribute('data-submit-reply'), 10);
        var replyInput = document.getElementById('sc-reply-input-' + parentId);
        var content = replyInput ? replyInput.value.trim() : '';
        if (content.length < 2) {
          showToast('Reply must be at least 2 characters.');
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Replying...';
        try {
          var payload = Object.assign({}, state.context, {
            content: content,
            parentCommentId: parentId
          });
          await apiRequest('/api/study-comments', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
          state.openReplyForId = null;
          showToast('Reply posted.');
          await fetchComments(false, true);
        } catch (err) {
          showToast(err.message || 'Failed to post reply.');
          btn.disabled = false;
          btn.textContent = 'Reply';
        }
      });
    });

    // Edit
    listEl.querySelectorAll('[data-edit-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = parseInt(btn.getAttribute('data-edit-id'), 10);
        state.editingCommentId = id;
        state.openReplyForId = null;
        renderCommentList();
        var editInput = document.getElementById('sc-edit-input-' + id);
        if (editInput) editInput.focus();
      });
    });

    listEl.querySelectorAll('[data-cancel-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.editingCommentId = null;
        renderCommentList();
      });
    });

    listEl.querySelectorAll('[data-save-edit]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = parseInt(btn.getAttribute('data-save-edit'), 10);
        var editInput = document.getElementById('sc-edit-input-' + id);
        var content = editInput ? editInput.value.trim() : '';
        if (content.length < 2) {
          showToast('Comment must be at least 2 characters.');
          return;
        }
        btn.disabled = true;
        try {
          await apiRequest('/api/study-comments/' + id, {
            method: 'PUT',
            body: JSON.stringify({ content: content })
          });
          state.editingCommentId = null;
          showToast('Comment updated.');
          await fetchComments(false, true);
        } catch (err) {
          showToast(err.message || 'Failed to update comment.');
          btn.disabled = false;
        }
      });
    });

    // Delete
    listEl.querySelectorAll('[data-delete-id]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = parseInt(btn.getAttribute('data-delete-id'), 10);
        if (!window.confirm('Delete this comment?')) return;
        try {
          await apiRequest('/api/study-comments/' + id, { method: 'DELETE' });
          showToast('Comment deleted.');
          await fetchComments(false, true);
        } catch (err) {
          showToast(err.message || 'Failed to delete comment.');
        }
      });
    });

    // Open Issue Status Modal (hoặc đi tới Feedback Center nếu là Staff/Admin/Owner/Dev)
    listEl.querySelectorAll('[data-open-issue]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var issueId = parseInt(btn.getAttribute('data-open-issue'), 10);
        var user = getCurrentUser();
        if (user && ['owner', 'admin', 'staff', 'developer'].indexOf(user.role) !== -1) {
          window.location.href = '/pages/admin/admin.html#feedback-issue-' + issueId;
        } else {
          openStudentIssueModal(issueId);
        }
      });
    });
  }

  async function openStudentIssueModal(issueId) {
    var existing = document.getElementById('sc-issue-modal');
    if (existing) existing.remove();

    var backdrop = document.createElement('div');
    backdrop.id = 'sc-issue-modal';
    backdrop.className = 'sc-modal-backdrop';
    backdrop.innerHTML =
      '<div class="sc-modal-card">' +
        '<div class="sc-modal-head">' +
          '<h3 style="margin:0;font-size:17px;">Report #' + issueId + '</h3>' +
          '<button type="button" class="sc-modal-close" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div id="sc-issue-modal-body">Loading issue details...</div>' +
      '</div>';

    document.body.appendChild(backdrop);
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop || e.target.closest('.sc-modal-close')) {
        backdrop.remove();
      }
    });

    try {
      var data = await apiRequest('/api/feedback/issues/' + issueId, { method: 'GET' });
      var issue = data.issue;
      var msgs = data.messages || [];
      var ctx = issue.context || {};
      var resInfo = issue.resolution || null;
      var body = document.getElementById('sc-issue-modal-body');
      if (!body) return;

      var ctxParts = [];
      if (ctx.subjectName) ctxParts.push(ctx.subjectName);
      if (ctx.chapterName || ctx.quizTitle) ctxParts.push(ctx.chapterName || ctx.quizTitle);
      if (ctx.questionNumber) ctxParts.push('Question #' + ctx.questionNumber);

      var formatAbsDate = function (dt) {
        if (!dt) return '—';
        var d = new Date(dt);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleString('en-GB', {
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit'
        });
      };

      var resolutionHtml = '';
      if ((issue.status === 'resolved' || issue.status === 'closed') && (resInfo || issue.resolutionNote)) {
        var rName = (resInfo && resInfo.resolverName) ? resInfo.resolverName : 'Administrator';
        var rRole = (resInfo && resInfo.resolverRole) ? resInfo.resolverRole : 'staff';
        var rRoleCap = rRole.charAt(0).toUpperCase() + rRole.slice(1);
        var rTime = formatAbsDate((resInfo && resInfo.resolvedAt) || issue.resolvedAt);
        var rNote = (resInfo && resInfo.resolutionNote) || issue.resolutionNote || '—';

        resolutionHtml =
          '<div class="sc-resolution-box" id="sc-student-resolution-box">' +
            '<div class="sc-resolution-head">' +
              '<strong>✓ Resolution Information</strong>' +
              '<span class="sc-issue-chip sc-issue-chip--resolved">' + escapeHtml(formatStatusLabel(issue.status)) + '</span>' +
            '</div>' +
            '<div class="sc-resolution-meta">' +
              '<div><span>Resolved by:</span> <strong>' + escapeHtml(rName) + '</strong> ' + renderRoleBadge(rRole) + '</div>' +
              '<div><span>Date:</span> <strong>' + escapeHtml(rTime) + '</strong></div>' +
            '</div>' +
            '<div class="sc-resolution-note">"' + escapeHtml(rNote) + '"</div>' +
          '</div>';
      } else if (issue.resolutionNote) {
        resolutionHtml = '<div class="sc-issue-notice is-suggestion" style="margin-bottom:12px;"><strong>Note:</strong> ' + escapeHtml(issue.resolutionNote) + '</div>';
      }

      body.innerHTML =
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">' +
          '<span class="sc-tag sc-tag--' + escapeHtml(issue.issueType) + '">#' + escapeHtml(issue.issueType) + '</span>' +
          '<span class="sc-issue-chip sc-issue-chip--' + escapeHtml(issue.status) + '">' + escapeHtml(formatStatusLabel(issue.status)) + '</span>' +
          (ctxParts.length ? '<span style="font-size:12px;color:var(--color-text-muted);">' + escapeHtml(ctxParts.join(' · ')) + '</span>' : '') +
        '</div>' +
        '<p style="margin:0 0 6px;font-weight:700;font-size:14.5px;">' + escapeHtml(issue.title) + '</p>' +
        '<p style="margin:0 0 12px;font-size:13.5px;color:var(--color-text-muted);white-space:pre-wrap;">' + escapeHtml(issue.description) + '</p>' +
        resolutionHtml +
        '<h4 style="margin:12px 0 8px;font-size:13.5px;">Conversation (' + msgs.length + ')</h4>' +
        '<div class="sc-modal-thread">' +
          (msgs.length === 0
            ? '<div class="sc-empty" style="padding:12px;">No replies from the team yet.</div>'
            : msgs.map(function (m) {
                return (
                  '<div class="sc-modal-msg">' +
                    '<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;font-size:12px;">' +
                      '<strong>' + escapeHtml(m.author.name) + ' ' + renderRoleBadge(m.author.role) + '</strong>' +
                      '<span class="sc-time">' + escapeHtml(formatRelativeTime(m.createdAt)) + '</span>' +
                    '</div>' +
                    '<div style="white-space:pre-wrap;">' + escapeHtml(m.content) + '</div>' +
                  '</div>'
                );
              }).join('')) +
        '</div>' +
        (data.actionsAllowed && data.actionsAllowed.canReplyPublicly
          ? '<div class="sc-inline-form">' +
              '<textarea class="sc-textarea" id="sc-student-issue-reply" placeholder="Add more information for the team..." maxlength="2000"></textarea>' +
              '<div class="sc-inline-form-actions">' +
                '<button type="button" class="sc-post-btn" id="sc-student-issue-send">Send Reply</button>' +
              '</div>' +
            '</div>'
          : '');

      var sendBtn = document.getElementById('sc-student-issue-send');
      if (sendBtn) {
        sendBtn.addEventListener('click', async function () {
          var replyEl = document.getElementById('sc-student-issue-reply');
          var text = replyEl ? replyEl.value.trim() : '';
          if (text.length < 2) return;
          sendBtn.disabled = true;
          try {
            await apiRequest('/api/feedback/issues/' + issueId + '/messages', {
              method: 'POST',
              body: JSON.stringify({ content: text, isInternal: false })
            });
            showToast('Reply sent.');
            openStudentIssueModal(issueId);
          } catch (err) {
            showToast(err.message || 'Failed to send reply.');
            sendBtn.disabled = false;
          }
        });
      }
    } catch (err) {
      var bodyErr = document.getElementById('sc-issue-modal-body');
      if (bodyErr) {
        bodyErr.innerHTML = '<div class="sc-error-inline">' + escapeHtml(err.message || 'Failed to load issue.') + '</div>';
      }
    }
  }

  async function fetchComments(append, silent) {
    if (!state.context) return;
    var seq = ++state.requestSeq;
    if (!silent) {
      state.loading = true;
      renderCommentList();
    }

    try {
      var url =
        '/api/study-comments?quizId=' + encodeURIComponent(state.context.quizId) +
        '&questionId=' + encodeURIComponent(state.context.questionId) +
        '&sort=' + encodeURIComponent(state.sort) +
        '&page=' + encodeURIComponent(state.page) +
        '&limit=' + encodeURIComponent(state.limit);

      var data = await apiRequest(url, { method: 'GET' });
      if (seq !== state.requestSeq) return; // Tránh race condition khi đổi câu nhanh

      state.totalComments = Number(data.totalComments || 0);
      state.hasMore = Boolean(data.pagination && data.pagination.hasMore);
      if (append) {
        state.comments = state.comments.concat(data.comments || []);
      } else {
        state.comments = data.comments || [];
      }
      state.loading = false;
      renderCommentList();

      // Nếu URL có ?viewIssue=<id> (từ thông báo View Resolution), tự mở chi tiết báo cáo 1 lần
      if (!append && !state.autoOpenedIssue) {
        try {
          var qs = new URLSearchParams(window.location.search);
          var viewIssueId = parseInt(qs.get('viewIssue'), 10);
          if (viewIssueId && !isNaN(viewIssueId)) {
            state.autoOpenedIssue = true;
            openStudentIssueModal(viewIssueId);
          }
        } catch (e) {}
      }

      // Nếu URL có #comment-<id>, cuộn nhẹ tới bình luận đó
      if (!append && window.location.hash && window.location.hash.indexOf('#comment-') === 0) {
        var target = document.querySelector(window.location.hash);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    } catch (err) {
      if (seq !== state.requestSeq) return;
      state.loading = false;
      var listEl = document.getElementById('sc-comment-list');
      if (listEl) {
        listEl.innerHTML = '<div class="sc-empty">Could not load comments right now.</div>';
      }
    }
  }

  function loadForQuestion(context) {
    if (!context || !context.quizId || !context.questionId) return;
    var root = getRootEl();
    if (!root) return;

    var isSameQuestion =
      state.context &&
      Number(state.context.quizId) === Number(context.quizId) &&
      String(state.context.questionId) === String(context.questionId);

    state.context = context;
    if (!isSameQuestion) {
      state.page = 1;
      state.comments = [];
      state.selectedTags = [];
      state.openReplyForId = null;
      state.editingCommentId = null;
      closeTagDropdown();
      renderShell();
    }
    fetchComments(false);
  }

  window.Lib95.studyComments = {
    loadForQuestion: loadForQuestion,
    openStudentIssueModal: openStudentIssueModal
  };
})();
