/**
 * File: js/admin-feedback.js
 * Controller cho Feedback Center & Report Management trong Admin Dashboard (pages/admin/admin.html)
 * - Tổng quan KPI & phân tích thực tế từ DB
 * - Report Management: lọc nhanh theo trạng thái / Assigned to Me / Resolved by Role, ưu tiên báo cáo chưa xử lý
 * - Chi tiết Issue: Ngữ cảnh câu hỏi + Link trực tiếp, nút "Mark as Fixed" (kèm modal nhập Resolution Note bắt buộc),
 *   hiển thị thẻ "Resolution Information" bất biến, Hội thoại công khai & Ghi chú nội bộ, Lịch sử hoạt động
 * - Phân quyền UI khớp 100% với RBAC backend (Owner, Admin, Staff, Developer)
 */
(function () {
  'use strict';

  var panel = document.getElementById('page-feedback');
  if (!panel) return;

  var state = {
    initialized: false,
    permissions: null,
    config: null,
    assignees: [],
    page: 1,
    limit: 15,
    totalPages: 1,
    total: 0,
    filters: {
      q: '',
      status: '',
      type: '',
      priority: '',
      assignedTo: '',
      resolvedByRole: '',
      subject: '',
      chapter: '',
      dateFrom: '',
      dateTo: '',
      sort: 'unresolved_first'
    },
    activeIssueId: null,
    activeIssueData: null,
    replyMode: 'public',
    searchTimer: null
  };

  function getToken() {
    return localStorage.getItem('token') || '';
  }

  function getUser() {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { return null; }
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

  function formatDate(dt) {
    if (!dt) return '—';
    var d = new Date(dt);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function formatStatusLabel(status) {
    return String(status || 'open').replace(/_/g, ' ');
  }

  function formatRoleLabel(role) {
    if (!role) return '';
    var r = String(role).toLowerCase();
    return r.charAt(0).toUpperCase() + r.slice(1);
  }

  function toast(msg, type) {
    if (typeof window.showAdminToast === 'function') {
      window.showAdminToast(msg, type || 'info');
      return;
    }
    var prev = document.getElementById('fb-inline-toast');
    if (prev) prev.remove();
    var el = document.createElement('div');
    el.id = 'fb-inline-toast';
    el.style.cssText =
      'position:fixed;right:22px;bottom:22px;z-index:1600;padding:11px 16px;border-radius:12px;' +
      'font-size:13px;font-weight:600;color:#fff;box-shadow:0 12px 32px rgba(15,23,42,.28);' +
      'background:' + (type === 'error' ? 'rgba(220,38,38,.95)' : type === 'success' ? 'rgba(5,150,105,.95)' : 'rgba(15,23,42,.92)') + ';';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 3400);
  }

  async function apiFetch(url, options) {
    var token = getToken();
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
      (options && options.headers) || {}
    );
    var res = await fetch(url, Object.assign({}, options || {}, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      throw new Error(data.error || ('HTTP ' + res.status));
    }
    return data;
  }

  // Điều chỉnh sidebar Admin theo vai trò Developer (chỉ thấy Feedback Center)
  function applyDeveloperNavigationScope() {
    var user = getUser();
    if (!user || user.role !== 'developer') return;

    document.querySelectorAll('[data-page-target]').forEach(function (link) {
      if (link.dataset.pageTarget !== 'feedback') {
        var li = link.closest('li');
        if (li) li.style.display = 'none';
      }
    });

    activateFeedbackTab();
  }

  function activateFeedbackTab() {
    document.querySelectorAll('[data-page-target]').forEach(function (item) {
      var selected = item.dataset.pageTarget === 'feedback';
      item.classList.toggle('is-active', selected);
      if (selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-page-panel]').forEach(function (p) {
      var selected = p.dataset.pagePanel === 'feedback';
      p.hidden = !selected;
      p.classList.toggle('is-visible', selected);
    });
    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  async function loadPermissions() {
    var data = await apiFetch('/api/feedback/permissions', { method: 'GET' });
    state.permissions = data.permissions;
    state.config = data.config || null;
    state.assignees = data.assignees || [];

    var scopeBadge = document.getElementById('fb-role-scope-note');
    if (scopeBadge) {
      if (state.permissions && state.permissions.role === 'developer') {
        scopeBadge.textContent = 'Developer Scope: Assigned technical issues';
        scopeBadge.hidden = false;
      } else {
        scopeBadge.hidden = true;
      }
    }

    var btnOwnerCfg = document.getElementById('fb-btn-owner-settings');
    if (btnOwnerCfg) {
      btnOwnerCfg.hidden = !(state.permissions && state.permissions.canManageWorkflowSettings);
    }

    if (state.config) {
      var c1 = document.getElementById('fb-cfg-dev-reply');
      var c2 = document.getElementById('fb-cfg-dev-unassigned');
      var cDevRes = document.getElementById('fb-cfg-dev-resolve');
      var c3 = document.getElementById('fb-cfg-staff-resolve');
      var c4 = document.getElementById('fb-cfg-owner-critical');
      if (c1) c1.checked = Boolean(state.config.developer_can_reply_students);
      if (c2) c2.checked = Boolean(state.config.developer_can_view_unassigned_bugs);
      if (cDevRes) cDevRes.checked = Boolean(state.config.developer_can_resolve_issues);
      if (c3) c3.checked = Boolean(state.config.staff_can_resolve_issues);
      if (c4) c4.checked = Boolean(state.config.owner_notify_critical);
    }

    var assignSel = document.getElementById('fb-filter-assignee');
    if (assignSel) {
      var currentVal = assignSel.value;
      var html =
        '<option value="">All Assignees</option>' +
        '<option value="me">Assigned to me</option>' +
        '<option value="unassigned">Unassigned</option>';
      state.assignees.forEach(function (a) {
        html += '<option value="' + a.id + '">' + escapeHtml(a.name) + ' (' + escapeHtml(a.role) + ')</option>';
      });
      assignSel.innerHTML = html;
      assignSel.value = currentVal;
    }
  }

  async function loadOverview() {
    try {
      var data = await apiFetch('/api/feedback/overview', { method: 'GET' });
      var m = data.metrics || {};
      var an = data.analytics || {};

      var setTxt = function (id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = String(val);
      };

      setTxt('fb-kpi-open', m.open || 0);
      setTxt('fb-kpi-progress', (m.inProgress || 0) + (m.reviewing || 0));
      setTxt('fb-kpi-resolved', (m.resolved || 0) + (m.closed || 0));
      setTxt('fb-kpi-total', m.total || 0);
      setTxt('fb-kpi-progress-sub', (m.reviewing || 0) + ' reviewing · ' + (m.inProgress || 0) + ' in progress');
      setTxt('fb-kpi-avg-time', m.avgResolutionHours !== null && m.avgResolutionHours !== undefined
        ? 'Avg resolution: ' + m.avgResolutionHours + 'h'
        : 'Avg resolution: —');

      var catEl = document.getElementById('fb-analytics-categories');
      if (catEl && an.byCategory) {
        var cats = [
          { key: 'report', label: 'Report' },
          { key: 'bug', label: 'Bug' },
          { key: 'typo', label: 'Typo' },
          { key: 'suggestion', label: 'Suggestion' }
        ];
        catEl.innerHTML = cats.map(function (c) {
          return (
            '<div class="fb-cat-row">' +
              '<span class="fb-badge fb-type--' + c.key + '">' + c.label + '</span>' +
              '<strong>' + (an.byCategory[c.key] || 0) + '</strong>' +
            '</div>'
          );
        }).join('');
      }

      var trendEl = document.getElementById('fb-analytics-trend');
      if (trendEl) {
        var days = an.overTime || [];
        if (days.length === 0) {
          trendEl.innerHTML = '<div style="font-size:12px;color:var(--color-text-muted);padding:18px 0;">No reports in the last 14 days.</div>';
        } else {
          var maxCount = Math.max.apply(null, days.map(function (d) { return d.count; }).concat([1]));
          trendEl.innerHTML = days.map(function (d) {
            var h = Math.max(8, Math.round((d.count / maxCount) * 100));
            return (
              '<div class="fb-mini-bar-col" title="' + escapeHtml(d.day) + ': ' + d.count + ' report(s)">' +
                '<div class="fb-mini-bar" style="height:' + h + '%"></div>' +
              '</div>'
            );
          }).join('');
        }
      }

      var topEl = document.getElementById('fb-analytics-top');
      if (topEl) {
        var topList = an.topReported || [];
        if (topList.length === 0) {
          topEl.innerHTML = '<li style="font-size:12px;color:var(--color-text-muted);">No reported questions yet.</li>';
        } else {
          topEl.innerHTML = topList.map(function (item) {
            var label = (item.subjectName || 'Practice') + ' · ' + (item.questionNumber ? 'Q' + item.questionNumber : 'ID ' + item.questionId);
            var href = item.sourceUrl || '#';
            return (
              '<li class="fb-top-item">' +
                '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener" title="' + escapeHtml(item.quizTitle || label) + '">' + escapeHtml(label) + '</a>' +
                '<span class="fb-badge fb-status--open">' + item.reportCount + '</span>' +
              '</li>'
            );
          }).join('');
        }
      }
    } catch (err) {
      console.error('loadOverview error:', err);
    }
  }

  function syncQuickTabHighlight() {
    var tabs = document.querySelectorAll('#fb-quick-tabs .fb-quick-tab');
    var activeKey = 'all';
    if (state.filters.assignedTo === 'me' && !state.filters.status) {
      activeKey = 'assigned_me';
    } else if (state.filters.status && ['open', 'reviewing', 'in_progress', 'resolved', 'rejected'].indexOf(state.filters.status) !== -1) {
      activeKey = state.filters.status;
    }
    tabs.forEach(function (t) {
      var isAct = t.getAttribute('data-quick') === activeKey;
      t.classList.toggle('is-active', isAct);
      t.setAttribute('aria-selected', String(isAct));
    });
  }

  async function loadIssues() {
    var tbody = document.getElementById('fb-issues-tbody');
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--color-text-muted);">Loading reports...</td></tr>';
    }

    var params = new URLSearchParams();
    params.set('page', String(state.page));
    params.set('limit', String(state.limit));
    Object.keys(state.filters).forEach(function (k) {
      if (state.filters[k]) params.set(k, state.filters[k]);
    });

    try {
      var data = await apiFetch('/api/feedback/issues?' + params.toString(), { method: 'GET' });
      var issues = data.issues || [];
      var pag = data.pagination || { page: 1, totalPages: 1, total: 0 };
      state.total = pag.total;
      state.totalPages = pag.totalPages;

      if (data.filters) {
        populateDynamicSelect('fb-filter-subject', 'All Lectures / Subjects', data.filters.subjects || [], state.filters.subject);
        populateDynamicSelect('fb-filter-chapter', 'All Chapters', data.filters.chapters || [], state.filters.chapter);
      }

      if (!tbody) return;
      if (issues.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--color-text-muted);">No reports match the current filters.</td></tr>';
      } else {
        tbody.innerHTML = issues.map(function (it) {
          var srcParts = [];
          if (it.subjectName) srcParts.push(it.subjectName);
          if (it.chapterName) srcParts.push(it.chapterName);
          else if (it.chapterId) srcParts.push('Ch.' + it.chapterId);
          if (it.questionNumber) srcParts.push('Q#' + it.questionNumber);
          var sourceStr = srcParts.join(' / ') || (it.quizTitle || '—');

          var resObj = it.resolution || null;
          var resolvedByHtml = '<span style="color:var(--color-text-muted);">—</span>';
          if (resObj && resObj.resolverName) {
            var rRole = resObj.resolverRole || 'staff';
            var tip = 'Fixed by ' + resObj.resolverName + ' (' + formatRoleLabel(rRole) + ')' +
              (resObj.resolvedAt ? ' on ' + formatDate(resObj.resolvedAt) : '') +
              (resObj.resolutionNote ? '\nResolution: ' + resObj.resolutionNote : '');
            resolvedByHtml =
              '<span class="fb-resolver-cell" title="' + escapeHtml(tip) + '">' +
                '<strong>' + escapeHtml(resObj.resolverName) + '</strong>' +
                '<span class="fb-role-pill fb-role-pill--' + escapeHtml(rRole) + '">' + escapeHtml(formatRoleLabel(rRole)) + '</span>' +
              '</span>';
          }

          return (
            '<tr data-issue-id="' + it.id + '">' +
              '<td class="fb-issue-id">#' + it.id + '</td>' +
              '<td>' + escapeHtml(it.reporter ? it.reporter.name : '—') + '</td>' +
              '<td class="fb-issue-title-cell">' +
                '<span class="fb-issue-title-text" title="' + escapeHtml(it.title) + '">' + escapeHtml(it.title) + '</span>' +
                (it.description ? '<span class="fb-report-snippet" title="' + escapeHtml(it.description) + '">' + escapeHtml(it.description) + '</span>' : '') +
              '</td>' +
              '<td><span class="fb-badge fb-type--' + escapeHtml(it.issueType) + '">#' + escapeHtml(it.issueType) + '</span></td>' +
              '<td class="fb-issue-source" title="' + escapeHtml(sourceStr) + '">' + escapeHtml(sourceStr) + '</td>' +
              '<td>' +
                '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
                  '<span class="fb-badge fb-status--' + escapeHtml(it.status) + '">' + escapeHtml(formatStatusLabel(it.status)) + '</span>' +
                  '<span class="fb-badge fb-prio--' + escapeHtml(it.priority) + '" style="font-size:10px;">' + escapeHtml(it.priority) + '</span>' +
                '</div>' +
              '</td>' +
              '<td style="white-space:nowrap;font-size:12px;">' + escapeHtml(formatDate(it.createdAt)) + '</td>' +
              '<td>' + resolvedByHtml + '</td>' +
            '</tr>'
          );
        }).join('');

        tbody.querySelectorAll('tr[data-issue-id]').forEach(function (tr) {
          tr.addEventListener('click', function () {
            openIssueDetail(parseInt(tr.getAttribute('data-issue-id'), 10));
          });
        });
      }

      var infoEl = document.getElementById('fb-page-info');
      var prevBtn = document.getElementById('fb-page-prev');
      var nextBtn = document.getElementById('fb-page-next');
      if (infoEl) infoEl.textContent = 'Page ' + pag.page + ' of ' + pag.totalPages + ' (' + pag.total + ' total)';
      if (prevBtn) prevBtn.disabled = pag.page <= 1;
      if (nextBtn) nextBtn.disabled = pag.page >= pag.totalPages;
    } catch (err) {
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#dc2626;">' + escapeHtml(err.message) + '</td></tr>';
      }
    }
  }

  function populateDynamicSelect(id, placeholder, values, selected) {
    var sel = document.getElementById(id);
    if (!sel) return;
    var html = '<option value="">' + escapeHtml(placeholder) + '</option>';
    values.forEach(function (v) {
      html += '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>';
    });
    sel.innerHTML = html;
    sel.value = selected || '';
  }

  function getAllowedStatusesForRole(role, perms, currentStatus) {
    var all = [
      { val: 'open', label: 'Open' },
      { val: 'reviewing', label: 'Reviewing' },
      { val: 'in_progress', label: 'In Progress' },
      { val: 'resolved', label: 'Resolved' },
      { val: 'closed', label: 'Closed' },
      { val: 'rejected', label: 'Rejected' },
      { val: 'duplicate', label: 'Duplicate' }
    ];
    if (role === 'owner' || role === 'admin') return all;
    if (role === 'staff') {
      var allowed = perms && perms.canResolveIssues
        ? ['open', 'reviewing', 'in_progress', 'resolved', 'duplicate']
        : ['open', 'reviewing', 'in_progress'];
      return all.filter(function (s) { return allowed.indexOf(s.val) !== -1 || s.val === currentStatus; });
    }
    if (role === 'developer') {
      var devAllowed = perms && perms.canResolveIssues
        ? ['reviewing', 'in_progress', 'resolved']
        : ['reviewing', 'in_progress'];
      return all.filter(function (s) { return devAllowed.indexOf(s.val) !== -1 || s.val === currentStatus; });
    }
    return all.filter(function (s) { return s.val === currentStatus; });
  }

  // === MARK AS FIXED CONFIRMATION DIALOG ===
  function openResolveModal(issue) {
    var modal = document.getElementById('fb-resolve-modal');
    var ctxBox = document.getElementById('fb-resolve-context');
    var noteInput = document.getElementById('fb-resolve-note-input');
    var errBox = document.getElementById('fb-resolve-error');
    var confirmBtn = document.getElementById('fb-resolve-confirm-btn');
    if (!modal || !issue) return;

    var ctx = issue.context || {};
    var parts = [];
    if (ctx.subjectName) parts.push(ctx.subjectName);
    if (ctx.chapterName || ctx.quizTitle) parts.push(ctx.chapterName || ctx.quizTitle);
    if (ctx.questionNumber) parts.push('Question #' + ctx.questionNumber);

    if (ctxBox) {
      ctxBox.innerHTML =
        '<div><strong>Report #' + issue.id + '</strong> · ' + escapeHtml(issue.title) + '</div>' +
        '<div style="color:var(--color-text-muted);margin-top:3px;">Reporter: ' + escapeHtml(issue.reporter ? issue.reporter.name : 'Student') +
        (parts.length ? ' · ' + escapeHtml(parts.join(' · ')) : '') + '</div>';
    }
    if (noteInput) {
      noteInput.value = '';
    }
    if (errBox) {
      errBox.hidden = true;
      errBox.textContent = '';
    }
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Resolution';
    }

    modal.hidden = false;
    setTimeout(function () { if (noteInput) noteInput.focus(); }, 30);
  }

  function closeResolveModal() {
    var modal = document.getElementById('fb-resolve-modal');
    if (modal) modal.hidden = true;
  }

  async function confirmMarkAsFixed() {
    if (!state.activeIssueId) return;
    var noteInput = document.getElementById('fb-resolve-note-input');
    var errBox = document.getElementById('fb-resolve-error');
    var confirmBtn = document.getElementById('fb-resolve-confirm-btn');
    var note = noteInput ? noteInput.value.trim() : '';

    if (note.length < 3) {
      if (errBox) {
        errBox.textContent = 'Resolution note is required (at least 3 characters). Please describe what was fixed.';
        errBox.hidden = false;
      }
      if (noteInput) noteInput.focus();
      return;
    }

    if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Confirming...';
    }

    try {
      await apiFetch('/api/feedback/issues/' + state.activeIssueId + '/resolve', {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: note })
      });
      closeResolveModal();
      toast('Report #' + state.activeIssueId + ' marked as fixed & reporter notified.', 'success');
      await Promise.all([loadOverview(), loadIssues(), openIssueDetail(state.activeIssueId)]);
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || 'Failed to confirm resolution.';
        errBox.hidden = false;
      }
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Confirm Resolution';
      }
    }
  }

  async function openIssueDetail(issueId) {
    var modal = document.getElementById('fb-detail-modal');
    var body = document.getElementById('fb-detail-body');
    var titleEl = document.getElementById('fb-detail-heading');
    var topMarkBtn = document.getElementById('fb-topbar-mark-fixed');
    if (!modal || !body) return;

    state.activeIssueId = issueId;
    state.activeIssueData = null;
    state.replyMode = 'public';
    modal.hidden = false;
    if (topMarkBtn) topMarkBtn.hidden = true;
    if (titleEl) titleEl.textContent = 'Report #' + issueId;
    body.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--color-text-muted);">Loading report details...</div>';

    try {
      if (!state.permissions) await loadPermissions();
      var data = await apiFetch('/api/feedback/issues/' + issueId, { method: 'GET' });
      state.activeIssueData = data.issue;
      renderIssueDetail(data);
    } catch (err) {
      body.innerHTML = '<div style="grid-column:1/-1;padding:24px;color:#dc2626;">' + escapeHtml(err.message) + '</div>';
    }
  }

  function renderIssueDetail(data) {
    var body = document.getElementById('fb-detail-body');
    var titleEl = document.getElementById('fb-detail-heading');
    var topMarkBtn = document.getElementById('fb-topbar-mark-fixed');
    if (!body) return;

    var issue = data.issue;
    var ctx = issue.context || {};
    var msgs = data.messages || [];
    var logs = data.activityLogs || [];
    var allowed = data.actionsAllowed || {};
    var resInfo = issue.resolution || null;
    var user = getUser();
    var role = user ? user.role : 'member';
    var isResolvedOrClosed = issue.status === 'resolved' || issue.status === 'closed';

    if (titleEl) {
      titleEl.innerHTML =
        '<span class="fb-issue-id">Report #' + issue.id + '</span> ' +
        '<span class="fb-badge fb-type--' + escapeHtml(issue.issueType) + '">#' + escapeHtml(issue.issueType) + '</span> ' +
        '<span class="fb-badge fb-status--' + escapeHtml(issue.status) + '">' + escapeHtml(formatStatusLabel(issue.status)) + '</span> ' +
        '<span class="fb-badge fb-prio--' + escapeHtml(issue.priority) + '">' + escapeHtml(issue.priority) + '</span>';
    }

    if (topMarkBtn) {
      topMarkBtn.hidden = !allowed.canMarkAsFixed;
    }

    var tagsHtml = (issue.tags || []).map(function (t) {
      return '<span class="fb-badge fb-type--' + escapeHtml(t) + '">#' + escapeHtml(t) + '</span>';
    }).join(' ');

    var assigneeOpts = '<option value="unassigned">Unassigned</option>' + state.assignees.map(function (a) {
      var sel = issue.assignee && Number(issue.assignee.id) === Number(a.id) ? ' selected' : '';
      return '<option value="' + a.id + '"' + sel + '>' + escapeHtml(a.name) + ' (' + escapeHtml(a.role) + ')</option>';
    }).join('');

    var statusOpts = getAllowedStatusesForRole(role, state.permissions, issue.status).map(function (s) {
      var sel = s.val === issue.status ? ' selected' : '';
      return '<option value="' + s.val + '"' + sel + '>' + escapeHtml(s.label) + '</option>';
    }).join('');

    var prioOpts = ['low', 'medium', 'high', 'critical'].map(function (p) {
      var sel = p === issue.priority ? ' selected' : '';
      return '<option value="' + p + '"' + sel + '>' + p.charAt(0).toUpperCase() + p.slice(1) + '</option>';
    }).join('');

    var canReplyAny = allowed.canReplyPublicly || allowed.canAddInternalNote;
    if (!allowed.canReplyPublicly && allowed.canAddInternalNote) {
      state.replyMode = 'internal';
    }

    // Resolution Information Card (Section 5 — hiển thị trực tiếp khi báo cáo đã được giải quyết)
    var resolutionCardHtml = '';
    if (isResolvedOrClosed && (resInfo || issue.resolutionNote)) {
      var rName = (resInfo && resInfo.resolverName) ? resInfo.resolverName : 'Administrator';
      var rRole = (resInfo && resInfo.resolverRole) ? resInfo.resolverRole : 'staff';
      var rDate = (resInfo && resInfo.resolvedAt) ? formatDate(resInfo.resolvedAt) : formatDate(issue.resolvedAt);
      var rNote = (resInfo && resInfo.resolutionNote) ? resInfo.resolutionNote : (issue.resolutionNote || '—');

      resolutionCardHtml =
        '<div class="fb-resolution-card" id="fb-resolution-info-card">' +
          '<div class="fb-resolution-card-head">' +
            '<h4>✓ Resolution Information</h4>' +
            '<span class="fb-badge fb-status--' + escapeHtml(issue.status) + '">' + escapeHtml(formatStatusLabel(issue.status)) + '</span>' +
          '</div>' +
          '<div class="fb-resolution-grid">' +
            '<div><span style="color:var(--color-text-muted);font-size:11.5px;">Fixed by</span><br><strong>' + escapeHtml(rName) + '</strong></div>' +
            '<div><span style="color:var(--color-text-muted);font-size:11.5px;">Role</span><br><span class="fb-role-pill fb-role-pill--' + escapeHtml(rRole) + '">' + escapeHtml(formatRoleLabel(rRole)) + '</span></div>' +
            '<div style="grid-column:1/-1;"><span style="color:var(--color-text-muted);font-size:11.5px;">Resolved At</span><br><strong>' + escapeHtml(rDate) + '</strong></div>' +
          '</div>' +
          '<div class="fb-resolution-quote">' + escapeHtml(rNote) + '</div>' +
          '<div class="fb-resolution-immutable">🔒 Audited resolution record — preserved in system history.</div>' +
        '</div>';
    }

    body.innerHTML =
      /* LEFT COLUMN: Resolution Card (if resolved), Issue Info, Context, Conversation */
      '<div>' +
        resolutionCardHtml +
        '<div class="fb-detail-box">' +
          '<h4>Issue Information</h4>' +
          '<h3 style="margin:0 0 8px;font-size:16px;">' + escapeHtml(issue.title) + '</h3>' +
          '<p style="margin:0 0 10px;font-size:13.5px;line-height:1.55;white-space:pre-wrap;">' + escapeHtml(issue.description) + '</p>' +
          (tagsHtml ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">' + tagsHtml + '</div>' : '') +
          '<div style="font-size:12px;color:var(--color-text-muted);">Created: ' + escapeHtml(formatDate(issue.createdAt)) + ' · Updated: ' + escapeHtml(formatDate(issue.updatedAt)) +
            (issue.resolvedAt ? ' · Resolved: ' + escapeHtml(formatDate(issue.resolvedAt)) : '') +
          '</div>' +
        '</div>' +

        '<div class="fb-detail-box">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">' +
            '<h4 style="margin:0;">Learning Context</h4>' +
            (ctx.sourceUrl
              ? '<a class="fb-btn fb-btn-primary" style="padding:5px 11px;font-size:12px;" href="' + escapeHtml(ctx.sourceUrl) + '" target="_blank" rel="noopener">Open Original Question ↗</a>'
              : '') +
          '</div>' +
          '<div class="fb-context-grid">' +
            '<div><span style="color:var(--color-text-muted);font-size:12px;">Lecture / Subject:</span><br><strong>' + escapeHtml(ctx.subjectName || '—') + '</strong></div>' +
            '<div><span style="color:var(--color-text-muted);font-size:12px;">Chapter / Quiz:</span><br><strong>' + escapeHtml(ctx.chapterName || ctx.quizTitle || '—') + '</strong></div>' +
            '<div><span style="color:var(--color-text-muted);font-size:12px;">Question Number:</span><br><strong>' + (ctx.questionNumber ? 'Question #' + ctx.questionNumber : '—') + '</strong></div>' +
            '<div><span style="color:var(--color-text-muted);font-size:12px;">Question ID:</span><br><strong>' + escapeHtml(ctx.questionId || '—') + '</strong></div>' +
          '</div>' +
          (ctx.questionExcerpt ? '<div class="fb-context-excerpt">' + escapeHtml(ctx.questionExcerpt) + '</div>' : '') +
        '</div>' +

        '<div class="fb-detail-box">' +
          '<h4>Conversation (' + msgs.length + ')</h4>' +
          '<div class="fb-msg-list">' +
            (msgs.length === 0
              ? '<div style="font-size:13px;color:var(--color-text-muted);padding:8px 0;">No messages yet. Start the conversation or add an internal note.</div>'
              : msgs.map(function (m) {
                  return (
                    '<div class="fb-msg-item' + (m.isInternal ? ' is-internal' : '') + '">' +
                      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;font-size:12px;">' +
                        '<div><strong>' + escapeHtml(m.author.name) + '</strong> <span style="color:var(--color-text-muted);">(' + escapeHtml(m.author.role) + ')</span> ' +
                          (m.isInternal ? '<span class="fb-internal-badge">🔒 Internal Note</span>' : '') +
                        '</div>' +
                        '<span style="color:var(--color-text-muted);">' + escapeHtml(formatDate(m.createdAt)) + '</span>' +
                      '</div>' +
                      '<div style="white-space:pre-wrap;line-height:1.5;">' + escapeHtml(m.content) + '</div>' +
                    '</div>'
                  );
                }).join('')) +
          '</div>' +
          (canReplyAny
            ? '<div class="fb-reply-tabs">' +
                (allowed.canReplyPublicly
                  ? '<button type="button" class="fb-reply-tab' + (state.replyMode === 'public' ? ' is-active' : '') + '" data-mode="public">Public Reply (notifies student)</button>'
                  : '') +
                (allowed.canAddInternalNote
                  ? '<button type="button" class="fb-reply-tab' + (state.replyMode === 'internal' ? ' is-active' : '') + '" data-mode="internal">🔒 Internal Note (staff only)</button>'
                  : '') +
              '</div>' +
              '<textarea class="fb-textarea" id="fb-msg-input" placeholder="' + (state.replyMode === 'internal' ? 'Write an internal note visible only to staff...' : 'Write a reply to the student...') + '" maxlength="2000"></textarea>' +
              '<div style="display:flex;justify-content:flex-end;margin-top:8px;">' +
                '<button type="button" class="fb-btn fb-btn-primary" id="fb-msg-send-btn">' + (state.replyMode === 'internal' ? 'Add Internal Note' : 'Send Public Reply') + '</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>' +

      /* RIGHT COLUMN: Primary Mark as Fixed Action, Reporter, Workflow, Activity History */
      '<div>' +
        (allowed.canMarkAsFixed
          ? '<div class="fb-detail-box" style="border-color:rgba(16,185,129,0.35);">' +
              '<h4 style="color:#059669;">Resolution Action</h4>' +
              '<p style="margin:0 0 10px;font-size:12.5px;color:var(--color-text-muted);line-height:1.45;">Confirm once the issue is fixed. A resolution note is required and the reporter will be notified immediately.</p>' +
              '<button type="button" class="fb-btn fb-btn-success" style="width:100%;" id="fb-btn-mark-fixed">✓ Mark as Fixed</button>' +
            '</div>'
          : '') +

        '<div class="fb-detail-box">' +
          '<h4>Reporter</h4>' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<div style="width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-weight:700;color:#fff;background:linear-gradient(135deg,#3b82f6,#1d4ed8);background-size:cover;background-position:center;' +
              (issue.reporter.avatarUrl ? 'background-image:url(\'' + String(issue.reporter.avatarUrl).replace(/["'()\\\n\r]/g, '') + '\');' : '') + '">' +
              (issue.reporter.avatarUrl ? '' : escapeHtml(issue.reporter.name.charAt(0).toUpperCase())) +
            '</div>' +
            '<div>' +
              '<div style="font-weight:700;font-size:13.5px;">' + escapeHtml(issue.reporter.name) + '</div>' +
              '<div style="font-size:12px;color:var(--color-text-muted);">ID #' + issue.reporter.id + ' · ' + escapeHtml(issue.reporter.username || '') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="fb-detail-box">' +
          '<h4>Workflow &amp; Assignment</h4>' +
          '<div class="fb-field-group">' +
            '<label for="fb-edit-status">Status</label>' +
            '<select id="fb-edit-status" class="fb-select"' + (allowed.canChangeStatus ? '' : ' disabled') + '>' + statusOpts + '</select>' +
          '</div>' +
          '<div class="fb-field-group">' +
            '<label for="fb-edit-priority">Priority</label>' +
            '<select id="fb-edit-priority" class="fb-select"' + (allowed.canChangePriority ? '' : ' disabled') + '>' + prioOpts + '</select>' +
          '</div>' +
          '<div class="fb-field-group">' +
            '<label for="fb-edit-assignee">Assignee</label>' +
            '<select id="fb-edit-assignee" class="fb-select"' + (allowed.canAssign ? '' : ' disabled') + '>' + assigneeOpts + '</select>' +
          '</div>' +
          ((allowed.canChangeStatus || allowed.canAssign || allowed.canChangePriority)
            ? '<button type="button" class="fb-btn fb-btn-primary" style="width:100%;" id="fb-save-issue-btn">Save Workflow Changes</button>'
            : '<div style="font-size:12px;color:var(--color-text-muted);">Read-only view based on your current permissions.</div>') +
        '</div>' +

        '<div class="fb-detail-box">' +
          '<h4>Activity History (' + logs.length + ')</h4>' +
          '<ul class="fb-activity-list">' +
            (logs.length === 0
              ? '<li style="font-size:12px;color:var(--color-text-muted);">No activity recorded yet.</li>'
              : logs.map(function (l) {
                  var change = (l.oldValue || l.newValue) ? (' (' + escapeHtml(l.oldValue || '—') + ' → ' + escapeHtml(l.newValue || '—') + ')') : '';
                  return (
                    '<li class="fb-activity-item">' +
                      '<strong>' + escapeHtml(l.actor.name) + '</strong> <span style="color:var(--color-text-muted);">(' + escapeHtml(formatRoleLabel(l.actor.role)) + ')</span> · ' + escapeHtml(l.action.replace(/_/g, ' ')) + change +
                      (l.note ? '<div style="color:var(--color-text-muted);margin-top:2px;">' + escapeHtml(l.note) + '</div>' : '') +
                      '<div style="font-size:11px;color:var(--color-text-muted);">' + escapeHtml(formatDate(l.createdAt)) + '</div>' +
                    '</li>'
                  );
                }).join('')) +
          '</ul>' +
        '</div>' +
      '</div>';

    // Bind Mark as Fixed button inside detail view
    var markBtn = document.getElementById('fb-btn-mark-fixed');
    if (markBtn) {
      markBtn.addEventListener('click', function () {
        openResolveModal(issue);
      });
    }

    // Bind reply mode tabs
    body.querySelectorAll('.fb-reply-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        state.replyMode = tab.getAttribute('data-mode');
        body.querySelectorAll('.fb-reply-tab').forEach(function (t) {
          t.classList.toggle('is-active', t === tab);
        });
        var msgInput = document.getElementById('fb-msg-input');
        var sendBtn = document.getElementById('fb-msg-send-btn');
        if (msgInput) {
          msgInput.placeholder = state.replyMode === 'internal'
            ? 'Write an internal note visible only to staff...'
            : 'Write a reply to the student...';
        }
        if (sendBtn) {
          sendBtn.textContent = state.replyMode === 'internal' ? 'Add Internal Note' : 'Send Public Reply';
        }
      });
    });

    // Save workflow changes (nếu chọn chuyển sang Resolved -> mở modal Mark as Fixed để bắt buộc nhập Resolution Note!)
    var saveBtn = document.getElementById('fb-save-issue-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', async function () {
        var nextStatus = allowed.canChangeStatus ? document.getElementById('fb-edit-status').value : issue.status;
        if (nextStatus === 'resolved' && issue.status !== 'resolved') {
          openResolveModal(issue);
          return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        try {
          var payload = {};
          if (allowed.canChangeStatus && nextStatus !== issue.status) payload.status = nextStatus;
          if (allowed.canChangePriority) payload.priority = document.getElementById('fb-edit-priority').value;
          if (allowed.canAssign) payload.assignedTo = document.getElementById('fb-edit-assignee').value;

          await apiFetch('/api/feedback/issues/' + issue.id, {
            method: 'PUT',
            body: JSON.stringify(payload)
          });
          toast('Report #' + issue.id + ' updated.', 'success');
          await Promise.all([loadOverview(), loadIssues(), openIssueDetail(issue.id)]);
        } catch (err) {
          toast(err.message || 'Failed to update report.', 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Workflow Changes';
        }
      });
    }

    var sendBtn = document.getElementById('fb-msg-send-btn');
    if (sendBtn) {
      sendBtn.addEventListener('click', async function () {
        var msgInput = document.getElementById('fb-msg-input');
        var text = msgInput ? msgInput.value.trim() : '';
        if (text.length < 2) {
          toast('Message must be at least 2 characters.', 'error');
          return;
        }
        sendBtn.disabled = true;
        try {
          await apiFetch('/api/feedback/issues/' + issue.id + '/messages', {
            method: 'POST',
            body: JSON.stringify({
              content: text,
              isInternal: state.replyMode === 'internal'
            })
          });
          toast(state.replyMode === 'internal' ? 'Internal note added.' : 'Reply sent to student.', 'success');
          await Promise.all([loadIssues(), openIssueDetail(issue.id)]);
        } catch (err) {
          toast(err.message || 'Failed to send message.', 'error');
          sendBtn.disabled = false;
        }
      });
    }
  }

  function closeIssueDetail() {
    var modal = document.getElementById('fb-detail-modal');
    if (modal) modal.hidden = true;
    closeResolveModal();
    state.activeIssueId = null;
    state.activeIssueData = null;
  }

  async function refreshAll() {
    if (!state.initialized) {
      state.initialized = true;
      await loadPermissions();
    }
    await Promise.all([loadOverview(), loadIssues()]);
  }

  function bindControls() {
    var refreshBtn = document.getElementById('fb-btn-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', refreshAll);

    var ownerCfgBtn = document.getElementById('fb-btn-owner-settings');
    var ownerCfgBox = document.getElementById('fb-owner-settings');
    if (ownerCfgBtn && ownerCfgBox) {
      ownerCfgBtn.addEventListener('click', function () {
        ownerCfgBox.hidden = !ownerCfgBox.hidden;
      });
    }

    var savePermBtn = document.getElementById('fb-btn-save-perms');
    if (savePermBtn) {
      savePermBtn.addEventListener('click', async function () {
        savePermBtn.disabled = true;
        try {
          var devResEl = document.getElementById('fb-cfg-dev-resolve');
          await apiFetch('/api/feedback/settings', {
            method: 'PUT',
            body: JSON.stringify({
              developer_can_reply_students: document.getElementById('fb-cfg-dev-reply').checked,
              developer_can_view_unassigned_bugs: document.getElementById('fb-cfg-dev-unassigned').checked,
              developer_can_resolve_issues: devResEl ? devResEl.checked : true,
              staff_can_resolve_issues: document.getElementById('fb-cfg-staff-resolve').checked,
              owner_notify_critical: document.getElementById('fb-cfg-owner-critical').checked
            })
          });
          toast('Feedback workflow permissions updated.', 'success');
          await loadPermissions();
        } catch (err) {
          toast(err.message || 'Failed to save permissions.', 'error');
        } finally {
          savePermBtn.disabled = false;
        }
      });
    }

    // Quick status tabs (Report Management)
    document.querySelectorAll('#fb-quick-tabs .fb-quick-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var key = tab.getAttribute('data-quick');
        var statusSel = document.getElementById('fb-filter-status');
        var assignSel = document.getElementById('fb-filter-assignee');

        if (key === 'all') {
          state.filters.status = '';
          state.filters.assignedTo = '';
        } else if (key === 'assigned_me') {
          state.filters.status = '';
          state.filters.assignedTo = 'me';
        } else {
          state.filters.status = key;
          state.filters.assignedTo = '';
        }

        if (statusSel) statusSel.value = state.filters.status;
        if (assignSel) assignSel.value = state.filters.assignedTo;
        state.page = 1;
        syncQuickTabHighlight();
        loadIssues();
      });
    });

    var searchInput = document.getElementById('fb-filter-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        clearTimeout(state.searchTimer);
        state.searchTimer = setTimeout(function () {
          state.filters.q = searchInput.value.trim();
          state.page = 1;
          loadIssues();
        }, 280);
      });
    }

    var selectBindings = [
      ['fb-filter-status', 'status'],
      ['fb-filter-type', 'type'],
      ['fb-filter-priority', 'priority'],
      ['fb-filter-assignee', 'assignedTo'],
      ['fb-filter-resolved-role', 'resolvedByRole'],
      ['fb-filter-subject', 'subject'],
      ['fb-filter-chapter', 'chapter'],
      ['fb-filter-date-from', 'dateFrom'],
      ['fb-filter-date-to', 'dateTo'],
      ['fb-filter-sort', 'sort']
    ];
    selectBindings.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (!el) return;
      el.addEventListener('change', function () {
        state.filters[pair[1]] = el.value;
        state.page = 1;
        syncQuickTabHighlight();
        loadIssues();
      });
    });

    var clearBtn = document.getElementById('fb-btn-clear-filters');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        state.filters = {
          q: '', status: '', type: '', priority: '', assignedTo: '', resolvedByRole: '',
          subject: '', chapter: '', dateFrom: '', dateTo: '', sort: 'unresolved_first'
        };
        state.page = 1;
        if (searchInput) searchInput.value = '';
        selectBindings.forEach(function (pair) {
          var el = document.getElementById(pair[0]);
          if (el) el.value = pair[1] === 'sort' ? 'unresolved_first' : '';
        });
        syncQuickTabHighlight();
        loadIssues();
      });
    }

    var prevBtn = document.getElementById('fb-page-prev');
    var nextBtn = document.getElementById('fb-page-next');
    if (prevBtn) prevBtn.addEventListener('click', function () { if (state.page > 1) { state.page--; loadIssues(); } });
    if (nextBtn) nextBtn.addEventListener('click', function () { if (state.page < state.totalPages) { state.page++; loadIssues(); } });

    // Topbar Mark as Fixed button
    var topMarkBtn = document.getElementById('fb-topbar-mark-fixed');
    if (topMarkBtn) {
      topMarkBtn.addEventListener('click', function () {
        if (state.activeIssueData) openResolveModal(state.activeIssueData);
      });
    }

    // Resolve confirmation dialog bindings
    var resModal = document.getElementById('fb-resolve-modal');
    var resClose = document.getElementById('fb-resolve-close');
    var resCancel = document.getElementById('fb-resolve-cancel-btn');
    var resConfirm = document.getElementById('fb-resolve-confirm-btn');
    var resNoteInput = document.getElementById('fb-resolve-note-input');
    if (resClose) resClose.addEventListener('click', closeResolveModal);
    if (resCancel) resCancel.addEventListener('click', closeResolveModal);
    if (resConfirm) resConfirm.addEventListener('click', confirmMarkAsFixed);
    if (resModal) {
      resModal.addEventListener('click', function (e) {
        if (e.target === resModal) closeResolveModal();
      });
    }
    document.querySelectorAll('.fb-resolve-preset').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!resNoteInput) return;
        resNoteInput.value = btn.getAttribute('data-note') || '';
        resNoteInput.focus();
      });
    });

    // Detail modal close
    var modal = document.getElementById('fb-detail-modal');
    var closeBtn = document.getElementById('fb-detail-close');
    if (closeBtn) closeBtn.addEventListener('click', closeIssueDetail);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeIssueDetail();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (resModal && !resModal.hidden) {
          closeResolveModal();
        } else if (modal && !modal.hidden) {
          closeIssueDetail();
        }
      }
    });

    // Khi bấm tab Feedback Center trên sidebar Admin
    var navLink = document.querySelector('[data-page-target="feedback"]');
    if (navLink) {
      navLink.addEventListener('click', function () {
        refreshAll();
      });
    }
  }

  function handleHashNavigation() {
    var hash = window.location.hash || '';
    var issueMatch = hash.match(/^#feedback-issue-(\d+)$/);
    if (issueMatch) {
      activateFeedbackTab();
      refreshAll().then(function () {
        openIssueDetail(parseInt(issueMatch[1], 10));
      });
    } else if (hash === '#page-feedback') {
      activateFeedbackTab();
      refreshAll();
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindControls();
    applyDeveloperNavigationScope();
    handleHashNavigation();

    var user = getUser();
    if (user && user.role === 'developer') {
      refreshAll();
    }
  });

  window.addEventListener('hashchange', handleHashNavigation);
})();
