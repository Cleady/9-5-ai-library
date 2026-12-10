/**
 * js/admin-moderation.js - Quản Lý Kiểm Duyệt Cộng Đồng (Community Moderation)
 * Hỗ trợ đầy đủ Staff, Admin và Owner: Gỡ bài, Bỏ qua, Phản hồi qua thông báo, và Khôi phục nội dung.
 */
(function () {
  'use strict';

  var state = {
    status: 'open', // 'open' | 'actioned' | 'dismissed' | '' (all)
    type: '',       // '' | 'post' | 'comment' | 'discussion' | 'reply'
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
    reports: [],
    loading: false,
    modalReport: null,
    modalMode: 'feedback', // 'remove' | 'dismiss' | 'feedback'
    submitting: false
  };

  function getAuthHeader() {
    var token = localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    return {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token
    };
  }

  // Đọc đúng key 'user' mà toàn hệ thống 9.5 AI Club đang dùng (fallback sang currentUser nếu có)
  function getCurrentUser() {
    try {
      var str =
        localStorage.getItem('user') ||
        sessionStorage.getItem('user') ||
        localStorage.getItem('currentUser') ||
        sessionStorage.getItem('currentUser');
      return str ? JSON.parse(str) : null;
    } catch (e) {
      return null;
    }
  }

  function canUserModerate(user) {
    if (!user || !user.role) return false;
    var role = String(user.role).trim().toLowerCase();
    return role === 'owner' || role === 'admin' || role === 'staff';
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, isError) {
    var existing = document.getElementById('mod-quick-toast');
    if (existing) existing.remove();

    var toast = document.createElement('div');
    toast.id = 'mod-quick-toast';
    toast.style.position = 'fixed';
    toast.style.bottom = '24px';
    toast.style.right = '24px';
    toast.style.zIndex = '99999';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '10px';
    toast.style.fontSize = '13.5px';
    toast.style.fontWeight = '600';
    toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.22)';
    toast.style.background = isError ? '#dc2626' : '#059669';
    toast.style.color = '#ffffff';
    toast.style.transition = 'opacity 0.25s ease';
    toast.textContent = msg;

    document.body.appendChild(toast);
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () { if (toast.parentNode) toast.remove(); }, 300);
    }, 3500);
  }

  function formatRelativeSaigon(dateStr) {
    if (!dateStr) return '';
    var date = new Date(dateStr);
    if (isNaN(date.getTime())) return '';
    var now = new Date();
    var diffMs = now.getTime() - date.getTime();
    var diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    var diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin + 'm ago';
    var diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return diffHours + 'h ago';
    var diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return diffDays + 'd ago';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  var REASON_LABELS = {
    spam: 'Spam',
    harassment: 'Harassment / Abuse',
    inappropriate: 'Inappropriate Content',
    misinformation: 'Misinformation',
    other: 'Other'
  };

  var TYPE_LABELS = {
    post: 'Post',
    comment: 'Comment',
    discussion: 'Discussion',
    reply: 'Reply'
  };

  var ICON_REMOVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  var ICON_DISMISS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>';
  var ICON_FEEDBACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var ICON_RESTORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>';

  function createActionButton(cls, iconSvg, label, title, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mod-btn ' + cls;
    btn.title = title;
    btn.innerHTML = iconSvg + '<span>' + escapeHtml(label) + '</span>';
    btn.addEventListener('click', onClick);
    return btn;
  }

  // Nạp danh sách báo cáo vi phạm từ backend API
  async function fetchReports() {
    var tbody = document.getElementById('moderation-table-body');
    var emptyEl = document.getElementById('moderation-empty-state');
    var loadingEl = document.getElementById('moderation-loading-state');

    if (!tbody) return;

    state.loading = true;
    if (loadingEl) loadingEl.style.display = 'block';
    if (emptyEl) emptyEl.style.display = 'none';

    try {
      var queryParams = ['page=' + state.page, 'limit=' + state.limit];
      if (state.status) queryParams.push('status=' + encodeURIComponent(state.status));
      if (state.type) queryParams.push('type=' + encodeURIComponent(state.type));

      var res = await fetch('/api/admin/reports?' + queryParams.join('&'), {
        headers: getAuthHeader()
      });

      if (res.status === 401) {
        window.location.href = '/pages/auth/login.html';
        return;
      }
      if (res.status === 403) {
        showToast('You do not have permission to view moderation reports.', true);
        return;
      }
      if (!res.ok) {
        throw new Error('Server error (' + res.status + ')');
      }

      var data = await res.json();
      state.reports = data.reports || [];
      state.total = data.total || 0;
      state.totalPages = data.totalPages || 1;

      renderReportsTable();
      updateBadgeCounts();
    } catch (err) {
      console.error('Failed to load moderation reports:', err);
      showToast('Unable to load moderation reports.', true);
    } finally {
      state.loading = false;
      if (loadingEl) loadingEl.style.display = 'none';
    }
  }

  // Cập nhật số lượng trên các tab
  async function updateBadgeCounts() {
    try {
      var [resOpen, resActioned, resDismissed] = await Promise.all([
        fetch('/api/admin/reports?status=open&limit=1', { headers: getAuthHeader() }),
        fetch('/api/admin/reports?status=actioned&limit=1', { headers: getAuthHeader() }),
        fetch('/api/admin/reports?status=dismissed&limit=1', { headers: getAuthHeader() })
      ]);

      if (resOpen.ok) {
        var dOpen = await resOpen.json();
        var badgeOpen = document.getElementById('mod-badge-open');
        if (badgeOpen) badgeOpen.textContent = dOpen.total || 0;
        var dashAttReports = document.getElementById('attention-reports-count');
        if (dashAttReports) dashAttReports.textContent = dOpen.total || 0;
      }
      if (resActioned.ok) {
        var dAct = await resActioned.json();
        var badgeAct = document.getElementById('mod-badge-actioned');
        if (badgeAct) badgeAct.textContent = dAct.total || 0;
      }
      if (resDismissed.ok) {
        var dDis = await resDismissed.json();
        var badgeDis = document.getElementById('mod-badge-dismissed');
        if (badgeDis) badgeDis.textContent = dDis.total || 0;
      }
    } catch (e) {}
  }

  // Render bảng báo cáo
  function renderReportsTable() {
    var tbody = document.getElementById('moderation-table-body');
    var emptyEl = document.getElementById('moderation-empty-state');
    var tableEl = document.getElementById('moderation-table-wrapper');
    var pageInfo = document.getElementById('mod-page-info');
    var prevBtn = document.getElementById('mod-prev-btn');
    var nextBtn = document.getElementById('mod-next-btn');

    if (!tbody) return;
    tbody.innerHTML = '';

    if (state.reports.length === 0) {
      if (tableEl) tableEl.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'block';
    } else {
      if (tableEl) tableEl.style.display = 'block';
      if (emptyEl) emptyEl.style.display = 'none';
    }

    var user = getCurrentUser();
    var canModerate = canUserModerate(user);

    state.reports.forEach(function (rep) {
      var tr = document.createElement('tr');
      tr.id = 'mod-row-' + rep.id;

      // Cột 1: Loại & Preview nội dung
      var tdTarget = document.createElement('td');
      var typeClass = rep.targetType || 'post';
      var typeLabel = TYPE_LABELS[rep.targetType] || rep.targetType;

      var targetWrap = document.createElement('div');
      targetWrap.className = 'mod-preview-wrap';

      var typeSpan = document.createElement('span');
      typeSpan.className = 'mod-badge-type ' + typeClass;
      typeSpan.textContent = typeLabel + ' #' + rep.targetId;
      targetWrap.appendChild(typeSpan);

      var pText = document.createElement('p');
      pText.className = 'mod-preview-text';
      if (rep.isTargetHidden) {
        var hiddenSpan = document.createElement('span');
        hiddenSpan.className = 'mod-hidden-tag';
        hiddenSpan.textContent = 'HIDDEN';
        pText.appendChild(hiddenSpan);
      }
      pText.appendChild(document.createTextNode(rep.targetPreview || 'Content preview unavailable'));
      targetWrap.appendChild(pText);
      tdTarget.appendChild(targetWrap);

      // Column 2: Author
      var tdAuthor = document.createElement('td');
      tdAuthor.textContent = (rep.targetAuthor && rep.targetAuthor.name) || 'Unknown';
      tdAuthor.style.fontWeight = '500';

      // Column 3: Reporter & Time
      var tdReporter = document.createElement('td');
      var rName = document.createElement('div');
      rName.textContent = (rep.reporter && rep.reporter.name) || 'User';
      rName.style.fontWeight = '500';
      var rTime = document.createElement('div');
      rTime.textContent = formatRelativeSaigon(rep.createdAt);
      rTime.style.fontSize = '11px';
      rTime.style.color = 'var(--text-secondary, #64748b)';
      tdReporter.append(rName, rTime);

      // Cột 4: Lý do & Ghi chú báo cáo
      var tdReason = document.createElement('td');
      var reasonSpan = document.createElement('span');
      reasonSpan.className = 'mod-badge-reason ' + rep.reason;
      reasonSpan.textContent = REASON_LABELS[rep.reason] || rep.reason;
      tdReason.appendChild(reasonSpan);

      if (rep.note) {
        var noteP = document.createElement('p');
        noteP.style.margin = '4px 0 0';
        noteP.style.fontSize = '12px';
        noteP.style.fontStyle = 'italic';
        noteP.style.color = 'var(--text-secondary, #64748b)';
        noteP.textContent = '“' + rep.note + '”';
        tdReason.appendChild(noteP);
      }

      // Cột 5: Trạng thái, Người xử lý & Ghi chú xử lý (resolution_note)
      var tdStatus = document.createElement('td');
      var statusSpan = document.createElement('span');
      statusSpan.className = 'mod-badge-status ' + rep.status;
      var statusTextMap = {
        open: 'Pending',
        actioned: 'Resolved (Hidden)',
        dismissed: rep.resolutionAction === 'restore' ? 'Restored' : 'Dismissed'
      };
      statusSpan.textContent = statusTextMap[rep.status] || rep.status;
      tdStatus.appendChild(statusSpan);

      if (rep.handlerName) {
        var hP = document.createElement('p');
        hP.style.margin = '3px 0 0';
        hP.style.fontSize = '11px';
        hP.style.color = 'var(--text-secondary, #64748b)';
        hP.textContent = 'By ' + rep.handlerName;
        tdStatus.appendChild(hP);
      }

      if (rep.resolutionNote) {
        var resNoteP = document.createElement('p');
        resNoteP.className = 'mod-resolution-note';
        resNoteP.title = rep.resolutionNote;
        resNoteP.textContent = 'Note: ' + rep.resolutionNote;
        tdStatus.appendChild(resNoteP);
      }

      // Column 6: Actions
      var tdActions = document.createElement('td');
      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'mod-actions-cell';

      if (!canModerate) {
        var noPerm = document.createElement('span');
        noPerm.style.fontSize = '12px';
        noPerm.style.color = '#94a3b8';
        noPerm.textContent = 'View only';
        actionsWrap.appendChild(noPerm);
      } else if (rep.status === 'open') {
        actionsWrap.append(
          createActionButton('mod-btn-remove', ICON_REMOVE, 'Remove Content', 'Hide violating content and close report', function () {
            openModModal(rep, 'remove');
          }),
          createActionButton('mod-btn-dismiss', ICON_DISMISS, 'Dismiss', 'Keep content visible and dismiss report', function () {
            openModModal(rep, 'dismiss');
          }),
          createActionButton('mod-btn-feedback', ICON_FEEDBACK, 'Send Feedback', 'Send a feedback notification to users', function () {
            openModModal(rep, 'feedback');
          })
        );
      } else {
        if (rep.isTargetHidden || rep.status === 'actioned') {
          actionsWrap.appendChild(
            createActionButton('mod-btn-restore', ICON_RESTORE, 'Restore', 'Restore visibility for hidden content', function () {
              handleRestore(rep);
            })
          );
        } else {
          actionsWrap.appendChild(
            createActionButton('mod-btn-remove', ICON_REMOVE, 'Remove Content', 'Hide violating content', function () {
              openModModal(rep, 'remove');
            })
          );
        }

        actionsWrap.appendChild(
          createActionButton('mod-btn-feedback', ICON_FEEDBACK, 'Send Feedback', 'Send an additional feedback notification', function () {
            openModModal(rep, 'feedback');
          })
        );
      }

      tdActions.appendChild(actionsWrap);
      tr.append(tdTarget, tdAuthor, tdReporter, tdReason, tdStatus, tdActions);
      tbody.appendChild(tr);
    });

    if (pageInfo) {
      pageInfo.textContent = 'Page ' + state.page + ' / ' + state.totalPages + ' (' + state.total + ' reports)';
    }
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= state.totalPages;
  }

  // === MODAL THAO TÁC KIỂM DUYỆT & PHẢN HỒI ===
  function openModModal(rep, mode) {
    var overlay = document.getElementById('mod-action-modal');
    if (!overlay || !rep) return;

    state.modalReport = rep;
    state.modalMode = mode;

    var titleEl = document.getElementById('mod-modal-title');
    var subEl = document.getElementById('mod-modal-sub');
    var summaryEl = document.getElementById('mod-modal-summary');
    var recipientGroup = document.getElementById('mod-recipient-group');
    var sameHint = document.getElementById('mod-same-user-hint');
    var notifyChecks = document.getElementById('mod-notify-checks');
    var chkAuthorWrap = document.getElementById('mod-chk-author-wrap');
    var chkAuthor = document.getElementById('mod-chk-notify-author');
    var chkReporter = document.getElementById('mod-chk-notify-reporter');
    var msgLabel = document.getElementById('mod-modal-message-label');
    var msgInput = document.getElementById('mod-modal-message');
    var followUpGroup = document.getElementById('mod-followup-group');
    var errEl = document.getElementById('mod-modal-error');
    var confirmBtn = document.getElementById('mod-modal-confirm');

    var typeLabel = TYPE_LABELS[rep.targetType] || rep.targetType;
    var authorName = (rep.targetAuthor && rep.targetAuthor.name) || 'Unknown';
    var reporterName = (rep.reporter && rep.reporter.name) || 'User';
    var samePerson = rep.reporter && rep.targetAuthor && Number(rep.reporter.id) === Number(rep.targetAuthor.id);

    if (summaryEl) {
      summaryEl.innerHTML =
        '<div><span class="mod-badge-type ' + escapeHtml(rep.targetType) + '">' + escapeHtml(typeLabel + ' #' + rep.targetId) + '</span> ' +
        '<span class="mod-badge-reason ' + escapeHtml(rep.reason) + '">' + escapeHtml(REASON_LABELS[rep.reason] || rep.reason) + '</span></div>' +
        '<div style="margin-top:6px;font-weight:500;">' + escapeHtml(rep.targetPreview || 'No preview available') + '</div>' +
        '<div class="mod-modal-summary-meta">' +
          '<span><strong>Author:</strong> ' + escapeHtml(authorName) + '</span>' +
          '<span><strong>Reporter:</strong> ' + escapeHtml(reporterName) + '</span>' +
        '</div>';
    }

    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (msgInput) msgInput.value = '';
    if (sameHint) sameHint.hidden = !samePerson;
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.classList.remove('is-danger', 'is-neutral');
    }

    if (mode === 'remove') {
      if (titleEl) titleEl.textContent = 'Confirm Content Removal';
      if (subEl) subEl.textContent = 'The content will be hidden from the community and related reports will be marked resolved.';
      if (recipientGroup) recipientGroup.hidden = true;
      if (notifyChecks) notifyChecks.hidden = false;
      if (chkAuthorWrap) chkAuthorWrap.style.display = 'inline-flex';
      if (chkAuthor) chkAuthor.checked = true;
      if (chkReporter) chkReporter.checked = true;
      if (followUpGroup) followUpGroup.hidden = true;
      if (msgLabel) msgLabel.textContent = 'Removal Reason / Notification Message (optional)';
      if (msgInput) msgInput.placeholder = 'Enter removal reason to record in moderation history and notify users...';
      if (confirmBtn) {
        confirmBtn.textContent = 'Confirm Removal';
        confirmBtn.classList.add('is-danger');
      }
    } else if (mode === 'dismiss') {
      if (titleEl) titleEl.textContent = 'Dismiss Report';
      if (subEl) subEl.textContent = 'The content will remain visible and this report will be marked dismissed.';
      if (recipientGroup) recipientGroup.hidden = true;
      if (notifyChecks) notifyChecks.hidden = false;
      if (chkAuthorWrap) chkAuthorWrap.style.display = 'none';
      if (chkAuthor) chkAuthor.checked = false;
      if (chkReporter) chkReporter.checked = false;
      if (followUpGroup) followUpGroup.hidden = true;
      if (msgLabel) msgLabel.textContent = 'Note / Brief Explanation for Reporter (optional)';
      if (msgInput) msgInput.placeholder = 'e.g., After review, this content does not violate community guidelines.';
      if (confirmBtn) {
        confirmBtn.textContent = 'Confirm Dismiss';
        confirmBtn.classList.add('is-neutral');
      }
    } else {
      // mode === 'feedback'
      if (titleEl) titleEl.textContent = 'Send Moderation Feedback';
      if (subEl) subEl.textContent = 'Compose a message from the moderation team sent directly to the user\'s notification bell.';
      if (recipientGroup) recipientGroup.hidden = false;
      if (notifyChecks) notifyChecks.hidden = true;
      if (followUpGroup) followUpGroup.hidden = false;
      if (msgLabel) msgLabel.innerHTML = 'Feedback Message <span style="color:#dc2626;">*</span>';
      if (msgInput) msgInput.placeholder = 'Enter your feedback message for the user...';

      var defaultRecip = overlay.querySelector('input[name="mod-recipient"][value="reporter"]');
      if (defaultRecip) defaultRecip.checked = true;
      var defaultFollow = overlay.querySelector('input[name="mod-followup"][value="keep_open"]');
      if (defaultFollow) defaultFollow.checked = true;

      if (confirmBtn) confirmBtn.textContent = 'Send Feedback';
    }

    overlay.hidden = false;
    setTimeout(function () { if (msgInput) msgInput.focus(); }, 30);
  }

  function closeModModal() {
    if (state.submitting) return;
    var overlay = document.getElementById('mod-action-modal');
    if (overlay) overlay.hidden = true;
    state.modalReport = null;
  }

  async function submitModModal() {
    if (!state.modalReport || state.submitting) return;

    var overlay = document.getElementById('mod-action-modal');
    var msgInput = document.getElementById('mod-modal-message');
    var errEl = document.getElementById('mod-modal-error');
    var confirmBtn = document.getElementById('mod-modal-confirm');
    var rep = state.modalReport;
    var mode = state.modalMode;
    var message = msgInput ? msgInput.value.trim() : '';

    var payload = {};
    var endpoint = '/api/admin/reports/' + rep.id;
    var method = 'PUT';

    if (mode === 'feedback') {
      if (message.length < 2) {
        if (errEl) {
          errEl.textContent = 'Please enter a feedback message before sending.';
          errEl.hidden = false;
        }
        if (msgInput) msgInput.focus();
        return;
      }
      var recEl = overlay.querySelector('input[name="mod-recipient"]:checked');
      var folEl = overlay.querySelector('input[name="mod-followup"]:checked');
      endpoint = '/api/admin/reports/' + rep.id + '/feedback';
      method = 'POST';
      payload = {
        message: message,
        recipient: recEl ? recEl.value : 'reporter',
        followUpAction: folEl ? folEl.value : 'keep_open'
      };
    } else if (mode === 'remove') {
      var chkAuthor = document.getElementById('mod-chk-notify-author');
      var chkReporter = document.getElementById('mod-chk-notify-reporter');
      var notifyAuthor = chkAuthor && chkAuthor.checked;
      var notifyReporter = chkReporter && chkReporter.checked;
      var notifyRec = (notifyAuthor && notifyReporter) ? 'both' : notifyAuthor ? 'author' : notifyReporter ? 'reporter' : 'none';
      payload = {
        action: 'remove',
        resolutionNote: message,
        notifyRecipient: notifyRec
      };
    } else if (mode === 'dismiss') {
      var chkRepOnly = document.getElementById('mod-chk-notify-reporter');
      var sendToRep = chkRepOnly && chkRepOnly.checked;
      payload = {
        action: 'dismiss',
        resolutionNote: message,
        notifyRecipient: sendToRep ? 'reporter' : 'none'
      };
    }

    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    state.submitting = true;
    var prevBtnText = confirmBtn ? confirmBtn.textContent : '';
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Processing...';
    }

    try {
      var res = await fetch(endpoint, {
        method: method,
        headers: getAuthHeader(),
        body: JSON.stringify(payload)
      });
      var data = await res.json().catch(function () { return {}; });

      if (!res.ok) {
        if (errEl) {
          errEl.textContent = data.error || 'Action failed. Please try again.';
          errEl.hidden = false;
        }
        return;
      }

      state.submitting = false;
      closeModModal();
      showToast(data.message || 'Action completed successfully!', false);
      await fetchReports();
    } catch (err) {
      if (errEl) {
        errEl.textContent = 'Server connection error. Please try again.';
        errEl.hidden = false;
      }
    } finally {
      state.submitting = false;
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = prevBtnText;
      }
    }
  }

  async function handleRestore(rep) {
    if (!window.confirm('Restore visibility for ' + (TYPE_LABELS[rep.targetType] || rep.targetType) + ' #' + rep.targetId + '?')) {
      return;
    }
    try {
      var res = await fetch('/api/admin/reports/' + rep.id, {
        method: 'PUT',
        headers: getAuthHeader(),
        body: JSON.stringify({
          action: 'restore',
          resolutionNote: 'Content was reviewed and restored to public view.',
          notifyRecipient: 'author'
        })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        showToast(data.error || 'Unable to restore content.', true);
        return;
      }
      showToast(data.message || 'Content restored successfully!', false);
      await fetchReports();
    } catch (err) {
      showToast('Network error while connecting to server.', true);
    }
  }

  // Khởi tạo các sự kiện và liên kết DOM
  function init() {
    var tabs = document.querySelectorAll('[data-mod-status]');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (t) {
          t.classList.remove('is-active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('is-active');
        tab.setAttribute('aria-selected', 'true');
        state.status = tab.dataset.modStatus;
        state.page = 1;
        fetchReports();
      });
    });

    var typeSelect = document.getElementById('mod-type-select');
    if (typeSelect) {
      typeSelect.addEventListener('change', function () {
        state.type = typeSelect.value;
        state.page = 1;
        fetchReports();
      });
    }

    var prevBtn = document.getElementById('mod-prev-btn');
    var nextBtn = document.getElementById('mod-next-btn');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (state.page > 1) { state.page--; fetchReports(); }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (state.page < state.totalPages) { state.page++; fetchReports(); }
      });
    }

    // Bind modal controls
    var overlay = document.getElementById('mod-action-modal');
    var closeBtn = document.getElementById('mod-modal-close');
    var cancelBtn = document.getElementById('mod-modal-cancel');
    var confirmBtn = document.getElementById('mod-modal-confirm');
    var msgInput = document.getElementById('mod-modal-message');

    if (closeBtn) closeBtn.addEventListener('click', closeModModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModModal);
    if (confirmBtn) confirmBtn.addEventListener('click', submitModModal);
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeModModal();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay && !overlay.hidden) {
        closeModModal();
      }
    });

    // Mẫu phản hồi nhanh
    document.querySelectorAll('.mod-template-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        if (!msgInput) return;
        msgInput.value = chip.getAttribute('data-template') || '';
        msgInput.focus();
      });
    });

    // Khi chọn hành động đi kèm trong mode Phản hồi -> đổi nhãn nút xác nhận cho rõ ràng
    document.querySelectorAll('input[name="mod-followup"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (state.modalMode !== 'feedback' || !confirmBtn) return;
        confirmBtn.classList.remove('is-danger', 'is-neutral');
        if (radio.value === 'remove') {
          confirmBtn.textContent = 'Send Feedback & Remove';
          confirmBtn.classList.add('is-danger');
        } else if (radio.value === 'dismiss') {
          confirmBtn.textContent = 'Send Feedback & Dismiss';
          confirmBtn.classList.add('is-neutral');
        } else {
          confirmBtn.textContent = 'Send Feedback';
        }
      });
    });

    // Khi bấm tab Kiểm duyệt cộng đồng trên sidebar hoặc Attention card
    document.querySelectorAll('[data-page-target="community"]').forEach(function (trigger) {
      trigger.addEventListener('click', function () {
        state.status = 'open';
        var openTab = document.querySelector('[data-mod-status="open"]');
        if (openTab) {
          tabs.forEach(function (t) {
            t.classList.remove('is-active');
            t.setAttribute('aria-selected', 'false');
          });
          openTab.classList.add('is-active');
          openTab.setAttribute('aria-selected', 'true');
        }
        fetchReports();
      });
    });

    // Tải lần đầu
    fetchReports();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
