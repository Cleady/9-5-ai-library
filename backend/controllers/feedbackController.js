/**
 * File: backend/controllers/feedbackController.js
 * Trung tâm quản lý phản hồi & báo lỗi (Feedback Center) cho Staff, Admin, Developer và Owner.
 * Thực thi RBAC nghiêm ngặt phía backend, ghi activity logs & audit logs, và phát thông báo.
 */

const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { createNotification, notifyUsersByRoles } = require('../utils/notify');
const {
  FEEDBACK_ROLES,
  DEFAULT_FEEDBACK_CONFIG,
  getFeedbackPermissionConfig,
  resolveFeedbackPermissions,
  canUserViewIssue,
  canUserUpdateIssueStatus,
  canUserResolveIssue
} = require('../config/permissions');

const VALID_STATUSES = ['open', 'reviewing', 'in_progress', 'resolved', 'closed', 'rejected', 'duplicate'];
const VALID_TYPES = ['report', 'bug', 'typo', 'suggestion'];
const VALID_PRIORITIES = ['low', 'medium', 'high', 'critical'];
const VALID_RESOLVER_ROLES = ['staff', 'admin', 'owner', 'developer'];

function sanitizeText(val, maxLen = 2000) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function formatRoleLabel(role) {
  const r = String(role || 'staff').toLowerCase();
  return r.charAt(0).toUpperCase() + r.slice(1);
}

function buildStudentIssueLink(issue) {
  const baseUrl = issue.source_url
    || `/pages/practice/practice-quiz.html?quiz=${issue.quiz_id}&mode=study&question=${encodeURIComponent(issue.question_id || '')}`;
  const hashIdx = baseUrl.indexOf('#');
  const beforeHash = hashIdx >= 0 ? baseUrl.slice(0, hashIdx) : baseUrl;
  const hashPart = hashIdx >= 0 ? baseUrl.slice(hashIdx) : '';
  const sep = beforeHash.includes('?') ? '&' : '?';
  if (beforeHash.includes('viewIssue=')) return baseUrl;
  return `${beforeHash}${sep}viewIssue=${issue.id}${hashPart}`;
}

async function getAuthenticatedActorProfile(queryable, userId) {
  const [rows] = await queryable.query(
    'SELECT id, username, full_name, role, status FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (rows.length === 0) return null;
  const u = rows[0];
  return {
    id: u.id,
    username: u.username,
    displayName: u.full_name || (u.username ? u.username.split('@')[0] : 'Staff'),
    role: u.role
  };
}

function mapResolutionBlock(r) {
  const hasResolver = Boolean(r.resolved_by || r.resolver_name || r.resolved_at);
  if (!hasResolver && !r.resolution_note) return null;
  return {
    resolvedBy: r.resolved_by || null,
    resolverName: r.resolver_name || r.resolver_user_full_name || (r.resolver_user_username ? r.resolver_user_username.split('@')[0] : null),
    resolverRole: r.resolver_role || r.resolver_user_role || null,
    resolvedAt: r.resolved_at || null,
    resolutionNote: r.resolution_note || null
  };
}

/**
 * Xây dựng điều kiện WHERE giới hạn phạm vi xem issue của Developer ở tầng SQL
 */
function buildVisibilityClause(user, perms, alias = 'fi') {
  if (perms.canViewAllIssues) {
    return { sql: '1=1', params: [] };
  }
  if (user.role === 'developer') {
    if (perms.canViewUnassignedBugs) {
      return {
        sql: `(${alias}.assigned_to = ? OR (${alias}.issue_type = 'bug' AND ${alias}.assigned_to IS NULL))`,
        params: [user.id]
      };
    }
    return {
      sql: `${alias}.assigned_to = ?`,
      params: [user.id]
    };
  }
  return {
    sql: `${alias}.reporter_id = ?`,
    params: [user.id]
  };
}

// GET /api/feedback/permissions
exports.getPermissions = async (req, res) => {
  try {
    const config = await getFeedbackPermissionConfig(db);
    const permissions = resolveFeedbackPermissions(req.user.role, config);

    let assignees = [];
    if (permissions.canAccessFeedbackCenter) {
      const [staffRows] = await db.query(
        `SELECT id, username, full_name, role, avatar_url
         FROM users
         WHERE status = 'active' AND role IN ('owner', 'admin', 'staff', 'developer')
         ORDER BY FIELD(role, 'owner', 'admin', 'staff', 'developer'), full_name ASC, username ASC`
      );
      assignees = staffRows.map(u => ({
        id: u.id,
        name: u.full_name || (u.username ? u.username.split('@')[0] : 'Staff'),
        username: u.username,
        role: u.role,
        avatarUrl: u.avatar_url || null
      }));
    }

    return res.json({
      success: true,
      permissions,
      config: req.user.role === 'owner' ? config : undefined,
      assignees
    });
  } catch (error) {
    console.error('Error getPermissions:', error);
    return res.status(500).json({ error: 'Failed to load permissions.' });
  }
};

// GET /api/feedback/overview
exports.getOverview = async (req, res) => {
  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);
    const vis = buildVisibilityClause(req.user, perms, 'fi');

    // 1. Tổng hợp trạng thái
    const [[summaryRow]] = await db.query(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN fi.status = 'open' THEN 1 ELSE 0 END) AS open_count,
         SUM(CASE WHEN fi.status = 'reviewing' THEN 1 ELSE 0 END) AS reviewing_count,
         SUM(CASE WHEN fi.status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_count,
         SUM(CASE WHEN fi.status = 'resolved' THEN 1 ELSE 0 END) AS resolved_count,
         SUM(CASE WHEN fi.status = 'closed' THEN 1 ELSE 0 END) AS closed_count,
         SUM(CASE WHEN fi.status = 'rejected' THEN 1 ELSE 0 END) AS rejected_count,
         SUM(CASE WHEN fi.status = 'duplicate' THEN 1 ELSE 0 END) AS duplicate_count,
         AVG(CASE WHEN fi.resolved_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, fi.created_at, fi.resolved_at) ELSE NULL END) AS avg_resolve_min
       FROM feedback_issues fi
       WHERE ${vis.sql}`,
      vis.params
    );

    // 2. Phân bổ theo loại (Category)
    const [catRows] = await db.query(
      `SELECT fi.issue_type AS category, COUNT(*) AS count
       FROM feedback_issues fi
       WHERE ${vis.sql}
       GROUP BY fi.issue_type`,
      vis.params
    );

    // 3. Phân bổ theo mức độ ưu tiên
    const [prioRows] = await db.query(
      `SELECT fi.priority, COUNT(*) AS count
       FROM feedback_issues fi
       WHERE ${vis.sql}
       GROUP BY fi.priority`,
      vis.params
    );

    // 4. Xu hướng 14 ngày gần nhất
    const [trendRows] = await db.query(
      `SELECT DATE_FORMAT(fi.created_at, '%Y-%m-%d') AS day, COUNT(*) AS count
       FROM feedback_issues fi
       WHERE ${vis.sql} AND fi.created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
       GROUP BY DATE_FORMAT(fi.created_at, '%Y-%m-%d')
       ORDER BY day ASC`,
      vis.params
    );

    // 5. Top câu hỏi / bài học bị báo cáo nhiều nhất
    const [topReportedRows] = await db.query(
      `SELECT fi.subject_name, fi.chapter_name, fi.quiz_id, fi.quiz_title, fi.question_id, fi.question_number,
              MAX(fi.source_url) AS source_url,
              COUNT(*) AS report_count,
              SUM(CASE WHEN fi.status IN ('open', 'reviewing', 'in_progress') THEN 1 ELSE 0 END) AS active_count
       FROM feedback_issues fi
       WHERE ${vis.sql}
       GROUP BY fi.subject_name, fi.chapter_name, fi.quiz_id, fi.quiz_title, fi.question_id, fi.question_number
       ORDER BY report_count DESC, active_count DESC
       LIMIT 5`,
      vis.params
    );

    // 5b. Thống kê số báo cáo đã xử lý theo vai trò người xử lý (Staff / Admin / Owner / Developer)
    const [resolvedRoleRows] = await db.query(
      `SELECT fi.resolver_role AS role, COUNT(*) AS count
       FROM feedback_issues fi
       WHERE ${vis.sql} AND fi.status IN ('resolved', 'closed') AND fi.resolver_role IS NOT NULL
       GROUP BY fi.resolver_role`,
      vis.params
    );

    const byCategory = { report: 0, bug: 0, typo: 0, suggestion: 0 };
    for (const r of catRows) {
      if (r.category in byCategory) byCategory[r.category] = Number(r.count || 0);
    }

    const byPriority = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const r of prioRows) {
      if (r.priority in byPriority) byPriority[r.priority] = Number(r.count || 0);
    }

    const resolvedByRole = { staff: 0, admin: 0, owner: 0, developer: 0 };
    for (const r of resolvedRoleRows) {
      if (r.role in resolvedByRole) resolvedByRole[r.role] = Number(r.count || 0);
    }

    const avgMin = summaryRow.avg_resolve_min !== null && summaryRow.avg_resolve_min !== undefined
      ? Number(summaryRow.avg_resolve_min)
      : null;

    return res.json({
      success: true,
      metrics: {
        open: Number(summaryRow.open_count || 0),
        reviewing: Number(summaryRow.reviewing_count || 0),
        inProgress: Number(summaryRow.in_progress_count || 0),
        resolved: Number(summaryRow.resolved_count || 0),
        closed: Number(summaryRow.closed_count || 0),
        rejected: Number(summaryRow.rejected_count || 0),
        duplicate: Number(summaryRow.duplicate_count || 0),
        total: Number(summaryRow.total || 0),
        avgResolutionHours: avgMin !== null ? Math.round((avgMin / 60) * 10) / 10 : null
      },
      analytics: {
        byCategory,
        byPriority,
        resolvedByRole,
        byStatus: {
          open: Number(summaryRow.open_count || 0),
          reviewing: Number(summaryRow.reviewing_count || 0),
          in_progress: Number(summaryRow.in_progress_count || 0),
          resolved: Number(summaryRow.resolved_count || 0),
          closed: Number(summaryRow.closed_count || 0),
          rejected: Number(summaryRow.rejected_count || 0),
          duplicate: Number(summaryRow.duplicate_count || 0)
        },
        overTime: trendRows.map(r => ({ day: r.day, count: Number(r.count || 0) })),
        topReported: topReportedRows.map(r => ({
          subjectName: r.subject_name,
          chapterName: r.chapter_name,
          quizId: r.quiz_id,
          quizTitle: r.quiz_title,
          questionId: r.question_id,
          questionNumber: r.question_number,
          sourceUrl: r.source_url,
          reportCount: Number(r.report_count || 0),
          activeCount: Number(r.active_count || 0)
        }))
      }
    });
  } catch (error) {
    console.error('Error getOverview:', error);
    return res.status(500).json({ error: 'Failed to load Feedback Center overview.' });
  }
};

// GET /api/feedback/issues
exports.getIssues = async (req, res) => {
  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);
    const vis = buildVisibilityClause(req.user, perms, 'fi');

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const offset = (page - 1) * limit;

    const where = [vis.sql];
    const params = [...vis.params];

    const status = String(req.query.status || '').trim().toLowerCase();
    if (status && VALID_STATUSES.includes(status)) {
      where.push('fi.status = ?');
      params.push(status);
    }

    const type = String(req.query.type || '').trim().toLowerCase();
    if (type && VALID_TYPES.includes(type)) {
      where.push('fi.issue_type = ?');
      params.push(type);
    }

    const priority = String(req.query.priority || '').trim().toLowerCase();
    if (priority && VALID_PRIORITIES.includes(priority)) {
      where.push('fi.priority = ?');
      params.push(priority);
    }

    const assignedTo = String(req.query.assignedTo || '').trim();
    if (assignedTo === 'unassigned') {
      where.push('fi.assigned_to IS NULL');
    } else if (assignedTo === 'me') {
      where.push('fi.assigned_to = ?');
      params.push(req.user.id);
    } else if (assignedTo && !isNaN(parseInt(assignedTo, 10))) {
      where.push('fi.assigned_to = ?');
      params.push(parseInt(assignedTo, 10));
    }

    const resolvedByRole = String(req.query.resolvedByRole || '').trim().toLowerCase();
    if (resolvedByRole && VALID_RESOLVER_ROLES.includes(resolvedByRole)) {
      where.push("fi.status IN ('resolved', 'closed') AND fi.resolver_role = ?");
      params.push(resolvedByRole);
    }

    const resolvedById = String(req.query.resolvedBy || '').trim();
    if (resolvedById && !isNaN(parseInt(resolvedById, 10))) {
      where.push('fi.resolved_by = ?');
      params.push(parseInt(resolvedById, 10));
    }

    const subject = sanitizeText(req.query.subject, 150);
    if (subject) {
      where.push('(fi.subject_name = ? OR CAST(fi.subject_id AS CHAR) = ?)');
      params.push(subject, subject);
    }

    const chapter = sanitizeText(req.query.chapter, 255);
    if (chapter) {
      where.push('(fi.chapter_name = ? OR fi.quiz_title = ? OR fi.chapter_id = ?)');
      params.push(chapter, chapter, chapter);
    }

    const dateFrom = sanitizeText(req.query.dateFrom, 20);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      where.push('fi.created_at >= ?');
      params.push(`${dateFrom} 00:00:00`);
    }

    const dateTo = sanitizeText(req.query.dateTo, 20);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      where.push('fi.created_at <= ?');
      params.push(`${dateTo} 23:59:59`);
    }

    const q = sanitizeText(req.query.q, 150);
    if (q) {
      const idMatch = q.match(/^#?(\d+)$/);
      if (idMatch) {
        where.push('(fi.id = ? OR fi.title LIKE ? OR rep.full_name LIKE ? OR rep.username LIKE ?)');
        const like = `%${q}%`;
        params.push(parseInt(idMatch[1], 10), like, like, like);
      } else {
        const like = `%${q}%`;
        where.push('(fi.title LIKE ? OR fi.description LIKE ? OR rep.full_name LIKE ? OR rep.username LIKE ? OR fi.subject_name LIKE ? OR fi.quiz_title LIKE ?)');
        params.push(like, like, like, like, like, like);
      }
    }

    const sortParam = String(req.query.sort || 'unresolved_first').toLowerCase();
    let orderSql = "CASE WHEN fi.status IN ('open', 'reviewing', 'in_progress') THEN 0 ELSE 1 END ASC, FIELD(fi.status, 'open', 'reviewing', 'in_progress', 'resolved', 'closed', 'rejected', 'duplicate') ASC, fi.created_at DESC, fi.id DESC";
    if (sortParam === 'newest') orderSql = 'fi.created_at DESC, fi.id DESC';
    else if (sortParam === 'oldest') orderSql = 'fi.created_at ASC, fi.id ASC';
    else if (sortParam === 'updated') orderSql = 'fi.updated_at DESC, fi.id DESC';
    else if (sortParam === 'priority_desc') orderSql = "FIELD(fi.priority, 'critical', 'high', 'medium', 'low') ASC, fi.created_at DESC";
    else if (sortParam === 'priority_asc') orderSql = "FIELD(fi.priority, 'low', 'medium', 'high', 'critical') ASC, fi.created_at DESC";

    const whereSql = where.join(' AND ');

    const [[countRow]] = await db.query(
      `SELECT COUNT(*) AS total
       FROM feedback_issues fi
       JOIN users rep ON fi.reporter_id = rep.id
       WHERE ${whereSql}`,
      params
    );
    const total = Number(countRow.total || 0);

    const [rows] = await db.query(
      `SELECT fi.*,
              rep.full_name AS reporter_full_name, rep.username AS reporter_username, rep.avatar_url AS reporter_avatar, rep.role AS reporter_role,
              asg.full_name AS assignee_full_name, asg.username AS assignee_username, asg.avatar_url AS assignee_avatar, asg.role AS assignee_role,
              resu.full_name AS resolver_user_full_name, resu.username AS resolver_user_username, resu.role AS resolver_user_role,
              (SELECT COUNT(*) FROM feedback_issue_messages m WHERE m.issue_id = fi.id AND (m.is_internal = 0 OR ? = 1)) AS message_count
       FROM feedback_issues fi
       JOIN users rep ON fi.reporter_id = rep.id
       LEFT JOIN users asg ON fi.assigned_to = asg.id
       LEFT JOIN users resu ON fi.resolved_by = resu.id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
      [perms.canViewInternalNotes ? 1 : 0, ...params, limit, offset]
    );

    // Lấy danh sách môn học & chương hiện có để populate dropdown filter động
    const [subjectOpts] = await db.query(
      `SELECT DISTINCT fi.subject_name AS val FROM feedback_issues fi WHERE ${vis.sql} AND fi.subject_name IS NOT NULL AND fi.subject_name != '' ORDER BY val ASC`,
      vis.params
    );
    const [chapterOpts] = await db.query(
      `SELECT DISTINCT COALESCE(NULLIF(fi.chapter_name, ''), fi.quiz_title) AS val FROM feedback_issues fi WHERE ${vis.sql} AND COALESCE(NULLIF(fi.chapter_name, ''), fi.quiz_title) IS NOT NULL ORDER BY val ASC LIMIT 80`,
      vis.params
    );

    const issues = rows.map(r => ({
      id: r.id,
      sourceCommentId: r.source_comment_id,
      title: r.title,
      description: r.description,
      issueType: r.issue_type,
      priority: r.priority,
      status: r.status,
      subjectId: r.subject_id,
      subjectName: r.subject_name,
      lectureId: r.lecture_id,
      chapterId: r.chapter_id,
      chapterName: r.chapter_name,
      quizId: r.quiz_id,
      quizTitle: r.quiz_title,
      questionId: r.question_id,
      questionNumber: r.question_number,
      sourceUrl: r.source_url,
      resolutionNote: r.resolution_note,
      resolution: mapResolutionBlock(r),
      messageCount: Number(r.message_count || 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      resolvedAt: r.resolved_at,
      closedAt: r.closed_at,
      reporter: {
        id: r.reporter_id,
        name: r.reporter_full_name || (r.reporter_username ? r.reporter_username.split('@')[0] : 'Student'),
        username: r.reporter_username,
        avatarUrl: r.reporter_avatar || null,
        role: r.reporter_role || 'member'
      },
      assignee: r.assigned_to
        ? {
            id: r.assigned_to,
            name: r.assignee_full_name || (r.assignee_username ? r.assignee_username.split('@')[0] : 'Staff'),
            username: r.assignee_username,
            avatarUrl: r.assignee_avatar || null,
            role: r.assignee_role || 'staff'
          }
        : null
    }));

    return res.json({
      success: true,
      issues,
      filters: {
        subjects: subjectOpts.map(x => x.val).filter(Boolean),
        chapters: chapterOpts.map(x => x.val).filter(Boolean)
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (error) {
    console.error('Error getIssues:', error);
    return res.status(500).json({ error: 'Failed to load issues.' });
  }
};

// GET /api/feedback/issues/:id
exports.getIssueDetail = async (req, res) => {
  const issueId = parseInt(req.params.id, 10);
  if (!issueId || isNaN(issueId)) {
    return res.status(400).json({ error: 'Invalid issue ID.' });
  }

  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);

    const [rows] = await db.query(
      `SELECT fi.*,
              rep.full_name AS reporter_full_name, rep.username AS reporter_username, rep.avatar_url AS reporter_avatar, rep.role AS reporter_role,
              asg.full_name AS assignee_full_name, asg.username AS assignee_username, asg.avatar_url AS assignee_avatar, asg.role AS assignee_role,
              resu.full_name AS resolver_user_full_name, resu.username AS resolver_user_username, resu.role AS resolver_user_role
       FROM feedback_issues fi
       JOIN users rep ON fi.reporter_id = rep.id
       LEFT JOIN users asg ON fi.assigned_to = asg.id
       LEFT JOIN users resu ON fi.resolved_by = resu.id
       WHERE fi.id = ?
       LIMIT 1`,
      [issueId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Issue not found.' });
    }

    const issue = rows[0];
    if (!canUserViewIssue(req.user, issue, perms)) {
      return res.status(403).json({ error: 'You do not have permission to view this issue.' });
    }

    // Lấy tags của bình luận gốc (nếu có)
    let tags = [];
    if (issue.source_comment_id) {
      const [tagRows] = await db.query(
        'SELECT tag_name FROM study_comment_tags WHERE comment_id = ?',
        [issue.source_comment_id]
      );
      tags = tagRows.map(t => t.tag_name);
    }

    // Lấy tin nhắn hội thoại — LỌC TUYỆT ĐỐI internal notes khi người xem không có quyền
    const internalClause = perms.canViewInternalNotes ? '' : 'AND m.is_internal = 0';
    const [msgRows] = await db.query(
      `SELECT m.id, m.issue_id, m.user_id, m.content, m.is_internal, m.created_at, m.updated_at,
              u.full_name, u.username, u.avatar_url, u.role
       FROM feedback_issue_messages m
       JOIN users u ON m.user_id = u.id
       WHERE m.issue_id = ? ${internalClause}
       ORDER BY m.created_at ASC, m.id ASC`,
      [issueId]
    );

    // Lấy lịch sử hoạt động (ẩn internal_note khỏi member)
    const actClause = perms.canViewInternalNotes ? '' : "AND a.action != 'internal_note'";
    const [actRows] = await db.query(
      `SELECT a.id, a.action, a.old_value, a.new_value, a.note, a.created_at,
              u.id AS actor_id, u.full_name AS actor_full_name, u.username AS actor_username, u.role AS actor_role
       FROM feedback_issue_activity_logs a
       JOIN users u ON a.actor_id = u.id
       WHERE a.issue_id = ? ${actClause}
       ORDER BY a.created_at DESC, a.id DESC`,
      [issueId]
    );

    const canDeveloperEditThis = req.user.role === 'developer' && Number(issue.assigned_to) === Number(req.user.id);
    const isReporter = Number(issue.reporter_id) === Number(req.user.id);
    const isAlreadyResolved = ['resolved', 'closed'].includes(issue.status);
    const canMarkAsFixed = !isAlreadyResolved && canUserResolveIssue(req.user, issue, perms);

    return res.json({
      success: true,
      issue: {
        id: issue.id,
        sourceCommentId: issue.source_comment_id,
        title: issue.title,
        description: issue.description,
        issueType: issue.issue_type,
        tags,
        priority: issue.priority,
        status: issue.status,
        resolutionNote: issue.resolution_note,
        resolution: mapResolutionBlock(issue),
        context: {
          subjectId: issue.subject_id,
          subjectName: issue.subject_name,
          lectureId: issue.lecture_id,
          chapterId: issue.chapter_id,
          chapterName: issue.chapter_name,
          quizId: issue.quiz_id,
          quizTitle: issue.quiz_title,
          questionId: issue.question_id,
          questionNumber: issue.question_number,
          questionExcerpt: issue.question_excerpt,
          sourceUrl: issue.source_url
        },
        reporter: {
          id: issue.reporter_id,
          name: issue.reporter_full_name || (issue.reporter_username ? issue.reporter_username.split('@')[0] : 'Student'),
          username: issue.reporter_username,
          avatarUrl: issue.reporter_avatar || null,
          role: issue.reporter_role || 'member'
        },
        assignee: issue.assigned_to
          ? {
              id: issue.assigned_to,
              name: issue.assignee_full_name || (issue.assignee_username ? issue.assignee_username.split('@')[0] : 'Staff'),
              username: issue.assignee_username,
              avatarUrl: issue.assignee_avatar || null,
              role: issue.assignee_role || 'staff'
            }
          : null,
        createdAt: issue.created_at,
        updatedAt: issue.updated_at,
        resolvedAt: issue.resolved_at,
        closedAt: issue.closed_at
      },
      messages: msgRows.map(m => ({
        id: m.id,
        userId: m.user_id,
        content: m.content,
        isInternal: Boolean(m.is_internal),
        createdAt: m.created_at,
        author: {
          id: m.user_id,
          name: m.full_name || (m.username ? m.username.split('@')[0] : 'User'),
          avatarUrl: m.avatar_url || null,
          role: m.role || 'member'
        }
      })),
      activityLogs: actRows.map(a => ({
        id: a.id,
        action: a.action,
        oldValue: a.old_value,
        newValue: a.new_value,
        note: a.note,
        createdAt: a.created_at,
        actor: {
          id: a.actor_id,
          name: a.actor_full_name || (a.actor_username ? a.actor_username.split('@')[0] : 'System'),
          role: a.actor_role || 'member'
        }
      })),
      actionsAllowed: {
        canAssign: perms.canAssignIssues,
        canChangePriority: perms.canChangePriority,
        canChangeStatus: req.user.role === 'developer' ? canDeveloperEditThis : perms.canChangeStatus,
        canMarkAsFixed,
        canCorrectResolution: req.user.role === 'owner' && isAlreadyResolved,
        canAddInternalNote: req.user.role === 'developer' ? canDeveloperEditThis : perms.canAddInternalNotes,
        canReplyPublicly: isReporter || (req.user.role === 'developer' ? (canDeveloperEditThis && perms.canReplyPublicly) : perms.canReplyPublicly)
      }
    });
  } catch (error) {
    console.error('Error getIssueDetail:', error);
    return res.status(500).json({ error: 'Failed to load issue details.' });
  }
};

// PUT /api/feedback/issues/:id
exports.updateIssue = async (req, res) => {
  const issueId = parseInt(req.params.id, 10);
  if (!issueId || isNaN(issueId)) {
    return res.status(400).json({ error: 'Invalid issue ID.' });
  }

  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);

    const [rows] = await db.query('SELECT * FROM feedback_issues WHERE id = ? LIMIT 1', [issueId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Issue not found.' });
    }
    const issue = rows[0];

    if (!canUserViewIssue(req.user, issue, perms)) {
      return res.status(403).json({ error: 'You do not have permission to modify this issue.' });
    }

    const updates = [];
    const values = [];
    const logEntries = [];
    const notificationsToSend = [];

    const hasStatus = req.body.status !== undefined && req.body.status !== null && req.body.status !== '';
    const hasPriority = req.body.priority !== undefined && req.body.priority !== null && req.body.priority !== '';
    const hasAssignedTo = Object.prototype.hasOwnProperty.call(req.body, 'assignedTo');
    const hasResolutionNote = Object.prototype.hasOwnProperty.call(req.body, 'resolutionNote');

    // 1. Phân công / Đổi người phụ trách (chỉ Admin, Owner)
    let nextAssigneeId = issue.assigned_to;
    if (hasAssignedTo) {
      if (!perms.canAssignIssues) {
        return res.status(403).json({ error: 'Only Admin or Owner can assign or reassign issues.' });
      }
      const rawAssignee = req.body.assignedTo;
      if (rawAssignee === null || rawAssignee === '' || rawAssignee === 'unassigned') {
        nextAssigneeId = null;
      } else {
        const parsedId = parseInt(rawAssignee, 10);
        if (isNaN(parsedId)) {
          return res.status(400).json({ error: 'Invalid assignee user ID.' });
        }
        const [asgRows] = await db.query(
          'SELECT id, full_name, username, role, status FROM users WHERE id = ? LIMIT 1',
          [parsedId]
        );
        if (asgRows.length === 0 || asgRows[0].status !== 'active' || !FEEDBACK_ROLES.includes(asgRows[0].role)) {
          return res.status(400).json({ error: 'Assignee must be an active Staff, Developer, Admin, or Owner.' });
        }
        nextAssigneeId = parsedId;
      }

      if (Number(nextAssigneeId || 0) !== Number(issue.assigned_to || 0)) {
        updates.push('assigned_to = ?');
        values.push(nextAssigneeId);
        const actionName = issue.assigned_to ? 'reassigned' : 'assigned';
        logEntries.push({
          action: actionName,
          oldValue: issue.assigned_to ? String(issue.assigned_to) : 'unassigned',
          newValue: nextAssigneeId ? String(nextAssigneeId) : 'unassigned',
          note: null
        });
        if (nextAssigneeId) {
          notificationsToSend.push({
            userId: nextAssigneeId,
            type: 'feedback_assigned',
            linkUrl: `/pages/admin/admin.html#feedback-issue-${issueId}`,
            meta: `Assigned to you: Issue #${issueId} — ${issue.title}`
          });
        }
      }
    }

    // 2. Thay đổi mức ưu tiên (chỉ Admin, Owner)
    let nextPriority = issue.priority;
    if (hasPriority) {
      if (!perms.canChangePriority) {
        return res.status(403).json({ error: 'Only Admin or Owner can change issue priority.' });
      }
      const p = String(req.body.priority).trim().toLowerCase();
      if (!VALID_PRIORITIES.includes(p)) {
        return res.status(400).json({ error: 'Invalid priority value.' });
      }
      if (p !== issue.priority) {
        nextPriority = p;
        updates.push('priority = ?');
        values.push(p);
        logEntries.push({
          action: 'priority_changed',
          oldValue: issue.priority,
          newValue: p,
          note: null
        });

        // Thông báo cho người phụ trách khi ưu tiên thay đổi
        const targetAssignee = nextAssigneeId || issue.assigned_to;
        if (targetAssignee) {
          notificationsToSend.push({
            userId: targetAssignee,
            type: 'feedback_status',
            linkUrl: `/pages/admin/admin.html#feedback-issue-${issueId}`,
            meta: `Priority updated to ${p.toUpperCase()} on Issue #${issueId}`
          });
        }
        // Nếu nâng lên critical -> báo Owner nếu cấu hình bật
        if (p === 'critical' && config.owner_notify_critical) {
          notificationsToSend.push({
            roles: ['owner'],
            type: 'feedback_critical',
            linkUrl: `/pages/admin/admin.html#feedback-issue-${issueId}`,
            meta: `CRITICAL priority set on Issue #${issueId}: ${issue.title}`
          });
        }
      }
    }

    // 3. Thay đổi trạng thái workflow
    let nextStatus = issue.status;
    let resolvedAuditMeta = null;
    const isAdminCorrection = Boolean(req.body.adminCorrection) && req.user.role === 'owner';

    if (hasStatus) {
      const s = String(req.body.status).trim().toLowerCase();
      if (!VALID_STATUSES.includes(s)) {
        return res.status(400).json({ error: 'Invalid issue status.' });
      }
      if (!canUserUpdateIssueStatus(req.user, issue, s, perms)) {
        return res.status(403).json({ error: 'You do not have permission to set this status on this issue.' });
      }

      // Chống xử lý trùng lặp nếu issue đã được giải quyết
      if (s === 'resolved' && (issue.status === 'resolved' || issue.status === 'closed' || issue.resolved_by)) {
        if (!isAdminCorrection) {
          return res.status(409).json({
            error: 'This report has already been marked as resolved.',
            code: 'ALREADY_RESOLVED'
          });
        }
      }

      if (s !== issue.status) {
        if (s === 'resolved') {
          if (!canUserResolveIssue(req.user, issue, perms)) {
            return res.status(403).json({ error: 'You do not have permission to mark this report as fixed.' });
          }
          const incomingNote = hasResolutionNote ? sanitizeText(req.body.resolutionNote, 2000) : sanitizeText(issue.resolution_note, 2000);
          if (!incomingNote || incomingNote.length < 3) {
            return res.status(400).json({ error: 'Resolution note is required. Please describe what was fixed.' });
          }

          // Luôn lấy danh tính người xử lý trực tiếp từ phiên xác thực trong DB (không tin cậy payload client)
          const actorProfile = await getAuthenticatedActorProfile(db, req.user.id);
          if (!actorProfile) {
            return res.status(401).json({ error: 'Authenticated resolver account not found.' });
          }

          updates.push('resolved_by = ?');
          values.push(actorProfile.id);
          updates.push('resolver_name = ?');
          values.push(actorProfile.displayName);
          updates.push('resolver_role = ?');
          values.push(actorProfile.role);
          updates.push('resolved_at = NOW()');

          resolvedAuditMeta = {
            resolvedBy: actorProfile.id,
            resolverName: actorProfile.displayName,
            resolverRole: actorProfile.role,
            resolutionNote: incomingNote,
            previousStatus: issue.status,
            newStatus: 'resolved'
          };
        } else if (s === 'closed') {
          updates.push('closed_at = NOW()');
        }

        nextStatus = s;
        updates.push('status = ?');
        values.push(s);

        const noteSnippet = hasResolutionNote ? sanitizeText(req.body.resolutionNote, 450) : null;
        const actionType = s === 'resolved' ? 'resolved' : s === 'closed' ? 'closed' : 'status_changed';
        logEntries.push({
          action: actionType,
          oldValue: issue.status,
          newValue: s,
          note: noteSnippet
        });

        // Thông báo cho học viên báo cáo (reporter) kèm link trực tiếp tới chi tiết xử lý
        const studentLink = buildStudentIssueLink(issue);
        const qLabel = issue.question_number ? `#${issue.question_number}` : `#${issue.question_id || issueId}`;
        let notifType = 'feedback_status';
        let notifText = `Issue #${issueId} status changed to ${s.replace('_', ' ').toUpperCase()}`;
        if (s === 'resolved' && resolvedAuditMeta) {
          notifType = 'feedback_resolved';
          notifText =
            `Your report regarding Question ${qLabel} has been marked as fixed. ` +
            `Resolved by: ${resolvedAuditMeta.resolverName} (${formatRoleLabel(resolvedAuditMeta.resolverRole)}). ` +
            `Resolution: "${resolvedAuditMeta.resolutionNote}"`;
        } else if (s === 'rejected') {
          notifType = 'feedback_rejected';
          notifText = `Your report #${issueId} was marked as rejected${noteSnippet ? ': ' + noteSnippet : '.'}`;
        }

        notificationsToSend.push({
          userId: issue.reporter_id,
          type: notifType,
          linkUrl: studentLink,
          meta: notifText
        });
      }
    }

    // 4. Ghi chú giải quyết (resolution_note) — bảo vệ tính bất biến sau khi đã resolve
    if (hasResolutionNote) {
      const canEditNote =
        req.user.role === 'owner' ||
        req.user.role === 'admin' ||
        req.user.role === 'staff' ||
        (req.user.role === 'developer' && Number(issue.assigned_to) === Number(req.user.id));
      if (!canEditNote) {
        return res.status(403).json({ error: 'You do not have permission to update resolution note.' });
      }
      const cleanNote = sanitizeText(req.body.resolutionNote, 2000) || null;
      const alreadyHasImmutableResolution = Boolean(issue.resolved_by || issue.status === 'resolved' || issue.status === 'closed');

      if (alreadyHasImmutableResolution && cleanNote !== issue.resolution_note) {
        if (!isAdminCorrection) {
          return res.status(403).json({
            error: 'Resolution record is immutable after resolution. Only an Owner administrative correction may update it.'
          });
        }
        updates.push('resolution_note = ?');
        values.push(cleanNote);
        logEntries.push({
          action: 'resolution_corrected',
          oldValue: issue.resolution_note ? issue.resolution_note.slice(0, 200) : null,
          newValue: cleanNote ? cleanNote.slice(0, 200) : null,
          note: 'Administrative resolution correction by Owner'
        });
      } else if (cleanNote !== issue.resolution_note) {
        updates.push('resolution_note = ?');
        values.push(cleanNote);
      }
    }

    if (updates.length === 0) {
      return res.json({ success: true, message: 'No changes detected.' });
    }

    values.push(issueId);
    await db.query(`UPDATE feedback_issues SET ${updates.join(', ')} WHERE id = ?`, values);

    for (const log of logEntries) {
      await db.query(
        `INSERT INTO feedback_issue_activity_logs (issue_id, actor_id, action, old_value, new_value, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [issueId, req.user.id, log.action, log.oldValue, log.newValue, log.note]
      );
    }

    // Ghi audit log quản trị
    recordAudit({
      actorId: req.user.id,
      action: resolvedAuditMeta
        ? 'feedback.issue_resolved'
        : isAdminCorrection
          ? 'feedback.resolution_correction'
          : 'feedback.issue_update',
      targetType: 'feedback_issue',
      targetId: issueId,
      details: {
        status: nextStatus !== issue.status ? { old: issue.status, new: nextStatus } : undefined,
        priority: nextPriority !== issue.priority ? { old: issue.priority, new: nextPriority } : undefined,
        assignedTo: hasAssignedTo ? { old: issue.assigned_to, new: nextAssigneeId } : undefined,
        resolution: resolvedAuditMeta || undefined
      },
      req
    });

    // Phát thông báo sau khi cập nhật DB
    for (const n of notificationsToSend) {
      if (n.roles) {
        await notifyUsersByRoles(req.user.id, n.roles, n.type, {
          issueId,
          linkUrl: n.linkUrl,
          meta: n.meta
        });
      } else if (n.userId) {
        await createNotification(n.userId, req.user.id, n.type, {
          issueId,
          linkUrl: n.linkUrl,
          meta: n.meta
        });
      }
    }

    const [[freshRow]] = await db.query(
      `SELECT fi.*, resu.full_name AS resolver_user_full_name, resu.username AS resolver_user_username, resu.role AS resolver_user_role
       FROM feedback_issues fi
       LEFT JOIN users resu ON fi.resolved_by = resu.id
       WHERE fi.id = ? LIMIT 1`,
      [issueId]
    );

    return res.json({
      success: true,
      message: 'Issue updated successfully.',
      issue: {
        id: issueId,
        status: nextStatus,
        priority: nextPriority,
        assignedTo: nextAssigneeId,
        resolution: freshRow ? mapResolutionBlock(freshRow) : null
      }
    });
  } catch (error) {
    console.error('Error updateIssue:', error);
    return res.status(500).json({ error: 'Failed to update issue.' });
  }
};

// POST /api/feedback/issues/:id/resolve — Đánh dấu báo cáo đã xử lý ("Mark as Fixed")
// Tự động ghi danh tính người xử lý từ phiên xác thực, chống xử lý trùng lặp bằng transaction FOR UPDATE.
exports.resolveIssue = async (req, res) => {
  const issueId = parseInt(req.params.id, 10);
  if (!issueId || isNaN(issueId)) {
    return res.status(400).json({ error: 'Invalid issue ID.' });
  }

  const resolutionNote = sanitizeText(req.body && req.body.resolutionNote, 2000);
  if (!resolutionNote || resolutionNote.length < 3) {
    return res.status(400).json({
      error: 'Resolution note is required. Please describe what was fixed.',
      code: 'RESOLUTION_NOTE_REQUIRED'
    });
  }

  let conn;
  let committedIssue = null;
  let actorProfile = null;
  let previousStatus = null;

  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);

    conn = await db.getConnection();
    await conn.beginTransaction();

    // Khóa dòng dữ liệu để chống race-condition / duplicate resolution
    const [rows] = await conn.query(
      'SELECT * FROM feedback_issues WHERE id = ? LIMIT 1 FOR UPDATE',
      [issueId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Report not found.' });
    }
    const issue = rows[0];

    if (!canUserViewIssue(req.user, issue, perms) || !canUserResolveIssue(req.user, issue, perms)) {
      await conn.rollback();
      return res.status(403).json({ error: 'You do not have permission to mark this report as fixed.' });
    }

    if (issue.status === 'resolved' || issue.status === 'closed' || issue.resolved_by) {
      await conn.rollback();
      return res.status(409).json({
        error: 'This report has already been marked as resolved.',
        code: 'ALREADY_RESOLVED'
      });
    }

    // Luôn lấy danh tính & vai trò thật từ DB dựa theo phiên xác thực (TUYỆT ĐỐI không nhận từ client)
    actorProfile = await getAuthenticatedActorProfile(conn, req.user.id);
    if (!actorProfile) {
      await conn.rollback();
      return res.status(401).json({ error: 'Authenticated resolver account not found.' });
    }

    previousStatus = issue.status;

    await conn.query(
      `UPDATE feedback_issues
       SET status = 'resolved',
           resolution_note = ?,
           resolved_by = ?,
           resolver_name = ?,
           resolver_role = ?,
           resolved_at = NOW(),
           updated_at = NOW()
       WHERE id = ?`,
      [resolutionNote, actorProfile.id, actorProfile.displayName, actorProfile.role, issueId]
    );

    await conn.query(
      `INSERT INTO feedback_issue_activity_logs (issue_id, actor_id, action, old_value, new_value, note)
       VALUES (?, ?, 'resolved', ?, 'resolved', ?)`,
      [issueId, actorProfile.id, previousStatus, resolutionNote.slice(0, 500)]
    );

    const [updatedRows] = await conn.query('SELECT * FROM feedback_issues WHERE id = ? LIMIT 1', [issueId]);
    committedIssue = updatedRows[0];

    await conn.commit();
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (e) {}
    }
    console.error('Error resolveIssue:', error);
    return res.status(500).json({ error: 'Failed to mark report as fixed.' });
  } finally {
    if (conn) conn.release();
  }

  // Ghi nhật ký kiểm toán (Audit Log)
  recordAudit({
    actorId: actorProfile.id,
    action: 'feedback.issue_resolved',
    targetType: 'feedback_issue',
    targetId: issueId,
    details: {
      issueId,
      resolvedBy: actorProfile.id,
      resolverName: actorProfile.displayName,
      resolverRole: actorProfile.role,
      resolvedAt: committedIssue.resolved_at,
      previousStatus,
      newStatus: 'resolved',
      resolutionNote
    },
    req
  });

  // Gửi thông báo tức thì tới học viên đã gửi báo cáo gốc
  try {
    const studentLink = buildStudentIssueLink(committedIssue);
    const qLabel = committedIssue.question_number
      ? `#${committedIssue.question_number}`
      : `#${committedIssue.question_id || issueId}`;
    const roleLabel = formatRoleLabel(actorProfile.role);
    const notifMeta =
      `Your report regarding Question ${qLabel} has been marked as fixed. ` +
      `Resolved by: ${actorProfile.displayName} (${roleLabel}). ` +
      `Resolution: "${resolutionNote}"`;

    await createNotification(committedIssue.reporter_id, actorProfile.id, 'feedback_resolved', {
      issueId,
      linkUrl: studentLink,
      meta: notifMeta
    });
  } catch (notifErr) {
    console.warn('Notification dispatch warning (resolveIssue):', notifErr.message);
  }

  return res.json({
    success: true,
    message: `Report #${issueId} marked as fixed.`,
    issue: {
      id: committedIssue.id,
      status: committedIssue.status,
      previousStatus,
      resolution: {
        resolvedBy: committedIssue.resolved_by,
        resolverName: committedIssue.resolver_name,
        resolverRole: committedIssue.resolver_role,
        resolvedAt: committedIssue.resolved_at,
        resolutionNote: committedIssue.resolution_note
      }
    }
  });
};

// POST /api/feedback/issues/:id/messages
exports.addIssueMessage = async (req, res) => {
  const issueId = parseInt(req.params.id, 10);
  const content = sanitizeText(req.body.content, 2000);
  const isInternal = Boolean(req.body.isInternal);

  if (!issueId || isNaN(issueId)) {
    return res.status(400).json({ error: 'Invalid issue ID.' });
  }
  if (!content || content.length < 2) {
    return res.status(400).json({ error: 'Message content must be at least 2 characters.' });
  }

  try {
    const config = await getFeedbackPermissionConfig(db);
    const perms = resolveFeedbackPermissions(req.user.role, config);

    const [rows] = await db.query('SELECT * FROM feedback_issues WHERE id = ? LIMIT 1', [issueId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Issue not found.' });
    }
    const issue = rows[0];

    if (!canUserViewIssue(req.user, issue, perms)) {
      return res.status(403).json({ error: 'You do not have permission to access this issue.' });
    }

    const isReporter = Number(issue.reporter_id) === Number(req.user.id);
    const isDeveloperAssigned = req.user.role === 'developer' && Number(issue.assigned_to) === Number(req.user.id);

    if (isInternal) {
      const canNote = req.user.role === 'developer' ? isDeveloperAssigned : perms.canAddInternalNotes;
      if (!canNote) {
        return res.status(403).json({ error: 'You do not have permission to add internal notes.' });
      }
    } else {
      const canPublicReply =
        isReporter ||
        (req.user.role === 'developer' ? (isDeveloperAssigned && perms.canReplyPublicly) : perms.canReplyPublicly);
      if (!canPublicReply) {
        return res.status(403).json({ error: 'You do not have permission to reply publicly on this issue.' });
      }
    }

    const [insRes] = await db.query(
      `INSERT INTO feedback_issue_messages (issue_id, user_id, content, is_internal)
       VALUES (?, ?, ?, ?)`,
      [issueId, req.user.id, content, isInternal ? 1 : 0]
    );

    const actionType = isInternal ? 'internal_note' : (isReporter && !perms.canAccessFeedbackCenter ? 'reporter_reply' : 'staff_reply');
    await db.query(
      `INSERT INTO feedback_issue_activity_logs (issue_id, actor_id, action, old_value, new_value, note)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
      [issueId, req.user.id, actionType, isInternal ? 'Added an internal note' : content.slice(0, 140)]
    );

    await db.query('UPDATE feedback_issues SET updated_at = NOW() WHERE id = ?', [issueId]);

    // Phát thông báo
    const adminLink = `/pages/admin/admin.html#feedback-issue-${issueId}`;
    const studentLink = buildStudentIssueLink(issue);

    if (isInternal) {
      // Ghi chú nội bộ KHÔNG BAO GIỜ gửi cho học viên
      if (issue.assigned_to && Number(issue.assigned_to) !== Number(req.user.id)) {
        await createNotification(issue.assigned_to, req.user.id, 'feedback_reply', {
          issueId,
          linkUrl: adminLink,
          meta: `New internal note on Issue #${issueId}`
        });
      }
    } else if (isReporter && !perms.canAccessFeedbackCenter) {
      // Học viên phản hồi thêm -> báo cho assignee hoặc staff/admin/owner
      if (issue.assigned_to) {
        await createNotification(issue.assigned_to, req.user.id, 'feedback_reply', {
          issueId,
          linkUrl: adminLink,
          meta: `Student replied on Issue #${issueId}`
        });
      } else {
        await notifyUsersByRoles(req.user.id, ['owner', 'admin', 'staff'], 'feedback_reply', {
          issueId,
          linkUrl: adminLink,
          meta: `Student replied on Issue #${issueId}`
        });
      }
    } else {
      // Staff/Admin/Dev/Owner phản hồi công khai -> báo học viên
      await createNotification(issue.reporter_id, req.user.id, 'feedback_reply', {
        issueId,
        linkUrl: studentLink,
        meta: `Staff replied to your report #${issueId}: ${content.slice(0, 100)}`
      });
    }

    return res.status(201).json({
      success: true,
      message: isInternal ? 'Internal note added.' : 'Reply posted.',
      data: {
        id: insRes.insertId,
        issueId,
        content,
        isInternal
      }
    });
  } catch (error) {
    console.error('Error addIssueMessage:', error);
    return res.status(500).json({ error: 'Failed to send message.' });
  }
};

// GET /api/feedback/settings (Owner only)
exports.getFeedbackSettings = async (req, res) => {
  try {
    const config = await getFeedbackPermissionConfig(db);
    return res.json({ success: true, config });
  } catch (error) {
    console.error('Error getFeedbackSettings:', error);
    return res.status(500).json({ error: 'Failed to load feedback workflow settings.' });
  }
};

// PUT /api/feedback/settings (Owner only)
exports.updateFeedbackSettings = async (req, res) => {
  try {
    const allowedKeys = Object.keys(DEFAULT_FEEDBACK_CONFIG);
    const updated = {};

    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        const val = req.body[key] ? 'true' : 'false';
        await db.query(
          `INSERT INTO site_settings (setting_key, setting_value, updated_by)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
          [key, val, req.user.id]
        );
        updated[key] = val === 'true';
      }
    }

    recordAudit({
      actorId: req.user.id,
      action: 'feedback.settings_update',
      targetType: 'site_settings',
      targetId: null,
      details: updated,
      req
    });

    const config = await getFeedbackPermissionConfig(db);
    return res.json({ success: true, message: 'Workflow permissions saved.', config });
  } catch (error) {
    console.error('Error updateFeedbackSettings:', error);
    return res.status(500).json({ error: 'Failed to update feedback workflow settings.' });
  }
};
