const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { createNotification } = require('../utils/notify');

const TARGET_TABLE_MAP = {
  post: 'community_posts',
  comment: 'community_comments',
  discussion: 'community_discussions',
  reply: 'community_discussion_replies'
};

// Helper: Chuyển đổi Date sang định dạng ISO có offset +07:00
function formatSaigonISO(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  const tzOffset = 7 * 60; // phút (+07:00)
  const localTime = new Date(d.getTime() + tzOffset * 60 * 1000);
  return localTime.toISOString().replace('Z', '+07:00');
}

function cleanText(val, maxLen = 1000) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

/**
 * Truy vấn thông tin chi tiết của đối tượng bị báo cáo (tác giả, vai trò tác giả, preview, trạng thái ẩn, post/discussion liên quan)
 */
async function loadTargetMeta(queryable, targetType, targetId) {
  const result = {
    exists: false,
    preview: '',
    isHidden: 0,
    authorId: null,
    authorName: 'Unknown',
    authorRole: 'member',
    relatedPostId: null,
    relatedDiscussionId: null
  };

  try {
    if (targetType === 'post') {
      const [rows] = await queryable.query(
        `SELECT p.id, p.content, p.is_hidden, p.user_id,
                COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS aname,
                u.role AS arole
         FROM community_posts p
         LEFT JOIN users u ON p.user_id = u.id
         WHERE p.id = ? LIMIT 1`,
        [targetId]
      );
      if (rows.length > 0) {
        result.exists = true;
        result.preview = rows[0].content ? rows[0].content.slice(0, 140) : '';
        result.isHidden = rows[0].is_hidden || 0;
        result.authorId = rows[0].user_id;
        result.authorName = rows[0].aname || 'User';
        result.authorRole = rows[0].arole || 'member';
        result.relatedPostId = rows[0].id;
      }
    } else if (targetType === 'comment') {
      const [rows] = await queryable.query(
        `SELECT c.id, c.post_id, c.content, c.is_hidden, c.user_id,
                COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS aname,
                u.role AS arole
         FROM community_comments c
         LEFT JOIN users u ON c.user_id = u.id
         WHERE c.id = ? LIMIT 1`,
        [targetId]
      );
      if (rows.length > 0) {
        result.exists = true;
        result.preview = rows[0].content ? rows[0].content.slice(0, 140) : '';
        result.isHidden = rows[0].is_hidden || 0;
        result.authorId = rows[0].user_id;
        result.authorName = rows[0].aname || 'User';
        result.authorRole = rows[0].arole || 'member';
        result.relatedPostId = rows[0].post_id || null;
      }
    } else if (targetType === 'discussion') {
      const [rows] = await queryable.query(
        `SELECT d.id, d.title AS content, d.is_hidden, d.user_id,
                COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS aname,
                u.role AS arole
         FROM community_discussions d
         LEFT JOIN users u ON d.user_id = u.id
         WHERE d.id = ? LIMIT 1`,
        [targetId]
      );
      if (rows.length > 0) {
        result.exists = true;
        result.preview = rows[0].content ? rows[0].content.slice(0, 140) : '';
        result.isHidden = rows[0].is_hidden || 0;
        result.authorId = rows[0].user_id;
        result.authorName = rows[0].aname || 'User';
        result.authorRole = rows[0].arole || 'member';
        result.relatedDiscussionId = rows[0].id;
      }
    } else if (targetType === 'reply') {
      const [rows] = await queryable.query(
        `SELECT r.id, r.discussion_id, r.content, r.is_hidden, r.user_id,
                COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS aname,
                u.role AS arole
         FROM community_discussion_replies r
         LEFT JOIN users u ON r.user_id = u.id
         WHERE r.id = ? LIMIT 1`,
        [targetId]
      );
      if (rows.length > 0) {
        result.exists = true;
        result.preview = rows[0].content ? rows[0].content.slice(0, 140) : '';
        result.isHidden = rows[0].is_hidden || 0;
        result.authorId = rows[0].user_id;
        result.authorName = rows[0].aname || 'User';
        result.authorRole = rows[0].arole || 'member';
        result.relatedDiscussionId = rows[0].discussion_id || null;
      }
    }
  } catch (err) {
    console.error('Error in loadTargetMeta:', err.message);
  }

  return result;
}

/**
 * Gửi thông báo kiểm duyệt (type = 'moderation') kèm JSON meta có cấu trúc tới Reporter / Author / Both (chống gửi trùng)
 */
async function dispatchModerationNotifications({
  moderatorId,
  moderatorRole,
  report,
  targetMeta,
  recipient,
  title,
  message,
  resolutionAction
}) {
  if (!recipient || recipient === 'none') return [];

  const recipientIds = new Set();
  if ((recipient === 'reporter' || recipient === 'both') && report.reporter_id) {
    recipientIds.add(Number(report.reporter_id));
  }
  if ((recipient === 'author' || recipient === 'both') && targetMeta.authorId) {
    recipientIds.add(Number(targetMeta.authorId));
  }

  if (recipientIds.size === 0) return [];

  const metaObj = {
    title: title || 'Moderation Notice',
    message: message,
    target_type: report.target_type,
    target_id: report.target_id,
    action: resolutionAction,
    report_id: report.id
  };

  let linkUrl = '/pages/community/community-notifications.html';
  if (resolutionAction !== 'remove') {
    if (targetMeta.relatedPostId) {
      linkUrl = `/pages/community/community-feed.html#post-${targetMeta.relatedPostId}`;
    } else if (targetMeta.relatedDiscussionId) {
      linkUrl = `/pages/community/discussion-detail.html?id=${targetMeta.relatedDiscussionId}`;
    }
  }

  const allowSelf = moderatorRole === 'owner' || moderatorRole === 'admin';
  const notifiedIds = [];

  for (const uid of recipientIds) {
    await createNotification(uid, moderatorId, 'moderation', {
      postId: targetMeta.relatedPostId || null,
      linkUrl,
      meta: JSON.stringify(metaObj),
      allowSelf
    });
    notifiedIds.push(uid);
  }

  return notifiedIds;
}

// 1. NGƯỜI DÙNG GỬI BÁO CÁO VI PHẠM (POST /api/community/report)
exports.createReport = async (req, res) => {
  const userId = req.user.id;
  const { targetType, targetId, reason, note } = req.body;

  if (req.user.status !== 'active') {
    return res.status(403).json({ error: 'Your account is not active.' });
  }

  const allowedTypes = ['post', 'comment', 'discussion', 'reply'];
  if (!targetType || !allowedTypes.includes(targetType)) {
    return res.status(400).json({ error: 'Invalid report target type (allowed: post, comment, discussion, reply).' });
  }

  const idNum = parseInt(targetId, 10);
  if (!idNum || isNaN(idNum)) {
    return res.status(400).json({ error: 'Invalid target content ID.' });
  }

  const allowedReasons = ['spam', 'harassment', 'inappropriate', 'misinformation', 'other'];
  if (!reason || !allowedReasons.includes(reason)) {
    return res.status(400).json({ error: 'Invalid report reason.' });
  }

  try {
    // 1. Giới hạn tần suất: tối đa 10 báo cáo / giờ / người dùng
    const [[{ recentReports }]] = await db.query(
      `SELECT COUNT(*) as recentReports FROM community_reports
       WHERE reporter_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)`,
      [userId]
    );
    if (recentReports >= 10) {
      return res.status(429).json({ error: 'You have submitted too many reports in the past hour. Please try again later.' });
    }

    // 2. Kiểm tra đối tượng tồn tại và lấy author_id
    const targetMeta = await loadTargetMeta(db, targetType, idNum);
    if (!targetMeta.exists) {
      return res.status(404).json({ error: 'The reported content does not exist or has been deleted.' });
    }

    // Chặn người dùng thường tự báo cáo chính mình
    if (Number(targetMeta.authorId) === Number(userId) && !['owner', 'admin'].includes(req.user.role)) {
      return res.status(400).json({ error: 'You cannot report your own content.' });
    }

    // 3. Lưu báo cáo vào community_reports
    const cleanNote = note ? String(note).slice(0, 500).trim() : null;
    const [result] = await db.query(
      `INSERT INTO community_reports (reporter_id, target_type, target_id, reason, note, status)
       VALUES (?, ?, ?, ?, ?, 'open')`,
      [userId, targetType, idNum, reason, cleanNote]
    );

    return res.status(201).json({
      success: true,
      message: 'Report submitted to the moderation team for review.',
      reportId: result.insertId
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'You have already reported this content.' });
    }
    console.error('Error in createReport:', error);
    return res.status(500).json({ error: 'Server error while submitting report' });
  }
};

// 2. STAFF/ADMIN/OWNER LẤY DANH SÁCH BÁO CÁO (GET /api/admin/reports)
exports.getReports = async (req, res) => {
  try {
    const status = req.query.status ? req.query.status.trim() : null;
    const targetType = req.query.type ? req.query.type.trim() : null;

    let page = parseInt(req.query.page, 10) || 1;
    if (page < 1) page = 1;
    let limit = parseInt(req.query.limit, 10) || 15;
    if (limit < 1) limit = 15;
    if (limit > 50) limit = 50;
    const offset = (page - 1) * limit;

    const whereConditions = [];
    const params = [];

    if (status && ['open', 'dismissed', 'actioned'].includes(status)) {
      whereConditions.push('r.status = ?');
      params.push(status);
    }
    if (targetType && ['post', 'comment', 'discussion', 'reply'].includes(targetType)) {
      whereConditions.push('r.target_type = ?');
      params.push(targetType);
    }

    const whereClause = whereConditions.length > 0 ? 'WHERE ' + whereConditions.join(' AND ') : '';

    const countSql = `SELECT COUNT(*) as total FROM community_reports r ${whereClause}`;
    const [[{ total }]] = await db.query(countSql, params);

    const dataSql = `
      SELECT r.id, r.reporter_id, r.target_type, r.target_id, r.reason, r.note,
             r.status, r.handled_by, r.handled_at, r.resolution_note, r.resolution_action, r.created_at,
             COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) as reporter_name,
             u.avatar_url as reporter_avatar,
             COALESCE(h.full_name, SUBSTRING_INDEX(h.username, '@', 1)) as handler_name,
             h.role as handler_role
      FROM community_reports r
      LEFT JOIN users u ON r.reporter_id = u.id
      LEFT JOIN users h ON r.handled_by = h.id
      ${whereClause}
      ORDER BY r.created_at DESC
      LIMIT ? OFFSET ?
    `;

    const [rows] = await db.query(dataSql, [...params, limit, offset]);

    const enrichedReports = await Promise.all(rows.map(async (rep) => {
      const targetMeta = await loadTargetMeta(db, rep.target_type, rep.target_id);

      return {
        id: rep.id,
        reporter: {
          id: rep.reporter_id,
          name: rep.reporter_name || 'User',
          avatarUrl: rep.reporter_avatar || null
        },
        targetType: rep.target_type,
        targetId: rep.target_id,
        targetPreview: targetMeta.preview,
        targetExists: targetMeta.exists,
        targetAuthor: {
          id: targetMeta.authorId,
          name: targetMeta.authorName,
          role: targetMeta.authorRole
        },
        relatedPostId: targetMeta.relatedPostId,
        relatedDiscussionId: targetMeta.relatedDiscussionId,
        isTargetHidden: Boolean(targetMeta.isHidden),
        reason: rep.reason,
        note: rep.note,
        status: rep.status,
        resolutionNote: rep.resolution_note || null,
        resolutionAction: rep.resolution_action || null,
        handlerName: rep.handler_name || null,
        handlerRole: rep.handler_role || null,
        handledAt: rep.handled_at ? formatSaigonISO(rep.handled_at) : null,
        createdAt: formatSaigonISO(rep.created_at)
      };
    }));

    return res.json({
      success: true,
      total: Number(total),
      page,
      limit,
      totalPages: Math.ceil(Number(total) / limit) || 1,
      reports: enrichedReports
    });
  } catch (error) {
    console.error('Error in getReports:', error);
    return res.status(500).json({ error: 'Server error while loading reports' });
  }
};

// 3. STAFF/ADMIN/OWNER XỬ LÝ BÁO CÁO (PUT /api/admin/reports/:id)
// action: remove (alias: hide) | dismiss | feedback | restore | delete
exports.handleReport = async (req, res) => {
  const reportId = parseInt(req.params.id, 10);
  const rawAction = cleanText(req.body && req.body.action, 30).toLowerCase();
  const action = rawAction === 'hide' ? 'remove' : rawAction;
  const moderatorId = req.user.id;
  const moderatorRole = String(req.user.role || 'staff').toLowerCase();

  if (!reportId || isNaN(reportId)) {
    return res.status(400).json({ error: 'Invalid report ID.' });
  }

  const allowedActions = ['remove', 'dismiss', 'feedback', 'restore', 'delete'];
  if (!action || !allowedActions.includes(action)) {
    return res.status(400).json({
      error: 'Invalid action (allowed: remove, dismiss, feedback, restore, delete).'
    });
  }

  const rawNote = req.body.resolutionNote !== undefined ? req.body.resolutionNote : req.body.message;
  const resolutionNote = cleanText(rawNote, 1200) || null;
  const rawRecipient = cleanText(req.body.notifyRecipient || req.body.recipient || 'none', 20).toLowerCase();
  const validRecipients = ['none', 'reporter', 'author', 'both'];
  const notifyRecipient = validRecipients.includes(rawRecipient) ? rawRecipient : 'none';
  const followUpAction = cleanText(req.body.followUpAction || 'keep_open', 20).toLowerCase();

  if (action === 'feedback') {
    if (!resolutionNote || resolutionNote.length < 2) {
      return res.status(400).json({ error: 'Please enter a feedback message for the user.' });
    }
    if (!['reporter', 'author', 'both'].includes(notifyRecipient)) {
      return res.status(400).json({ error: 'Please select a notification recipient (reporter, author, or both).' });
    }
    if (!['keep_open', 'dismiss', 'remove'].includes(followUpAction)) {
      return res.status(400).json({ error: 'Invalid follow-up action.' });
    }
  }

  if (action === 'delete' && !['owner', 'admin'].includes(moderatorRole)) {
    return res.status(403).json({ error: 'Only Admins or Owners can permanently delete content.' });
  }

  const connection = await db.getConnection();
  let report = null;
  let targetMeta = null;
  let effectiveResolutionAction = action;
  let responseMessage = 'Report processed successfully.';

  try {
    await connection.beginTransaction();

    const [repRows] = await connection.query(
      'SELECT * FROM community_reports WHERE id = ? FOR UPDATE',
      [reportId]
    );

    if (repRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: 'Report not found.' });
    }

    report = repRows[0];
    const targetTable = TARGET_TABLE_MAP[report.target_type];
    targetMeta = await loadTargetMeta(connection, report.target_type, report.target_id);

    // Bảo vệ bài viết của Owner khỏi thao tác gỡ/xóa bởi Staff (Admin và Owner xử lý được mọi báo cáo, kể cả bài của mình)
    const willRemoveTarget =
      action === 'remove' ||
      action === 'delete' ||
      (action === 'feedback' && followUpAction === 'remove');

    if (willRemoveTarget && moderatorRole === 'staff' && targetMeta.authorRole === 'owner') {
      await connection.rollback();
      return res.status(403).json({
        error: 'Staff cannot remove content authored by an Owner.'
      });
    }

    if (action === 'remove') {
      effectiveResolutionAction = 'remove';
      if (targetTable) {
        await connection.query(
          `UPDATE ${targetTable} SET is_hidden = 1, hidden_by = ?, hidden_at = NOW() WHERE id = ?`,
          [moderatorId, report.target_id]
        );
      }
      await connection.query(
        `UPDATE community_reports
         SET status = 'actioned', handled_by = ?, handled_at = NOW(), resolution_action = 'remove', resolution_note = ?
         WHERE (target_type = ? AND target_id = ? AND status = 'open') OR id = ?`,
        [moderatorId, resolutionNote, report.target_type, report.target_id, reportId]
      );
      responseMessage = 'Violating content hidden and report resolved.';
    } else if (action === 'dismiss') {
      effectiveResolutionAction = 'dismiss';
      await connection.query(
        `UPDATE community_reports
         SET status = 'dismissed', handled_by = ?, handled_at = NOW(), resolution_action = 'dismiss', resolution_note = ?
         WHERE id = ?`,
        [moderatorId, resolutionNote, reportId]
      );
      responseMessage = 'Report dismissed and content kept visible.';
    } else if (action === 'feedback') {
      if (followUpAction === 'remove') {
        effectiveResolutionAction = 'remove';
        if (targetTable) {
          await connection.query(
            `UPDATE ${targetTable} SET is_hidden = 1, hidden_by = ?, hidden_at = NOW() WHERE id = ?`,
            [moderatorId, report.target_id]
          );
        }
        await connection.query(
          `UPDATE community_reports
           SET status = 'actioned', handled_by = ?, handled_at = NOW(), resolution_action = 'remove', resolution_note = ?
           WHERE (target_type = ? AND target_id = ? AND status = 'open') OR id = ?`,
          [moderatorId, resolutionNote, report.target_type, report.target_id, reportId]
        );
        responseMessage = 'Feedback sent and violating content removed.';
      } else if (followUpAction === 'dismiss') {
        effectiveResolutionAction = 'dismiss';
        await connection.query(
          `UPDATE community_reports
           SET status = 'dismissed', handled_by = ?, handled_at = NOW(), resolution_action = 'dismiss', resolution_note = ?
           WHERE id = ?`,
          [moderatorId, resolutionNote, reportId]
        );
        responseMessage = 'Feedback sent and report dismissed.';
      } else {
        effectiveResolutionAction = 'feedback_only';
        await connection.query(
          `UPDATE community_reports
           SET handled_by = ?, handled_at = NOW(), resolution_action = 'feedback_only', resolution_note = ?
           WHERE id = ?`,
          [moderatorId, resolutionNote, reportId]
        );
        responseMessage = 'Feedback notification sent to the user (report kept open).';
      }
    } else if (action === 'restore') {
      effectiveResolutionAction = 'restore';
      if (targetTable) {
        await connection.query(
          `UPDATE ${targetTable} SET is_hidden = 0, hidden_by = NULL, hidden_at = NULL WHERE id = ?`,
          [report.target_id]
        );
      }
      await connection.query(
        `UPDATE community_reports
         SET status = 'dismissed', handled_by = ?, handled_at = NOW(), resolution_action = 'restore', resolution_note = ?
         WHERE id = ?`,
        [moderatorId, resolutionNote || 'Content was reviewed and restored by a moderator.', reportId]
      );
      responseMessage = 'Content restored to public view.';
    } else if (action === 'delete') {
      effectiveResolutionAction = 'delete';
      if (targetTable) {
        await connection.query(`DELETE FROM ${targetTable} WHERE id = ?`, [report.target_id]);
      }
      await connection.query(
        `UPDATE community_reports
         SET status = 'actioned', handled_by = ?, handled_at = NOW(), resolution_action = 'remove', resolution_note = ?
         WHERE target_type = ? AND target_id = ?`,
        [moderatorId, resolutionNote || 'Content permanently deleted.', report.target_type, report.target_id]
      );
      responseMessage = 'Violating content permanently deleted.';
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    console.error('Error in handleReport:', error);
    return res.status(500).json({ error: 'Server error while processing report' });
  } finally {
    connection.release();
  }

  // Gửi thông báo kiểm duyệt tới người dùng (sau khi commit DB)
  let notifiedUserIds = [];
  try {
    let notifMessage = resolutionNote;
    let notifTitle = 'Moderation Notice';

    if (effectiveResolutionAction === 'remove') {
      notifTitle = 'Moderation Notice — Content Removed';
      if (!notifMessage) {
        notifMessage = 'The reported content has been removed by our moderation team for violating community guidelines.';
      }
    } else if (effectiveResolutionAction === 'dismiss') {
      notifTitle = 'Moderation Team Response';
      if (!notifMessage) {
        notifMessage = 'Thank you for your report. After review, this content does not violate community guidelines.';
      }
    } else if (effectiveResolutionAction === 'restore') {
      notifTitle = 'Moderation Notice — Content Restored';
      if (!notifMessage) {
        notifMessage = 'Your content has been re-reviewed by our moderation team and restored to public view.';
      }
    } else if (effectiveResolutionAction === 'feedback_only') {
      notifTitle = 'Moderation Notice';
    }

    if (notifyRecipient !== 'none' && notifMessage) {
      notifiedUserIds = await dispatchModerationNotifications({
        moderatorId,
        moderatorRole,
        report,
        targetMeta,
        recipient: notifyRecipient,
        title: notifTitle,
        message: notifMessage,
        resolutionAction: effectiveResolutionAction
      });
    }
  } catch (notifErr) {
    console.warn('Warning sending moderation notification:', notifErr.message);
  }

  // Ghi nhận nhật ký quản trị (Audit Log) cho mọi thao tác
  const actionAuditMap = {
    dismiss: 'report.dismiss',
    remove: 'content.remove',
    feedback_only: 'report.feedback',
    restore: 'content.restore',
    delete: 'content.delete'
  };
  recordAudit({
    actorId: moderatorId,
    action: actionAuditMap[effectiveResolutionAction] || `report.${action}`,
    targetType: effectiveResolutionAction === 'dismiss' || effectiveResolutionAction === 'feedback_only' ? 'report' : report.target_type,
    targetId: effectiveResolutionAction === 'dismiss' || effectiveResolutionAction === 'feedback_only' ? reportId : report.target_id,
    details: {
      reportId,
      targetType: report.target_type,
      targetId: report.target_id,
      reason: report.reason,
      action,
      resolutionAction: effectiveResolutionAction,
      resolutionNote,
      notifyRecipient,
      notifiedUserIds
    },
    req
  });

  return res.json({
    success: true,
    message: responseMessage,
    resolutionAction: effectiveResolutionAction,
    resolutionNote,
    notifiedCount: notifiedUserIds.length
  });
};

// 4. ENDPOINT CHUYÊN BIỆT GỬI PHẢN HỒI QUA THÔNG BÁO (POST /api/admin/reports/:id/feedback)
exports.sendReportFeedback = async (req, res) => {
  req.body = Object.assign({}, req.body || {}, { action: 'feedback' });
  return exports.handleReport(req, res);
};
