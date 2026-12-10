/**
 * Notification Helper Utility (backend/utils/notify.js)
 * Cung cấp các hàm tạo thông báo đơn lẻ, phát sóng theo vai trò, và hook mở rộng gửi email.
 */
const db = require('../config/db');

/**
 * Extension hook sẵn sàng tích hợp gửi email thông báo (qua backend/utils/mailer.js)
 * Hiện tại để no-op an toàn để không gửi spam khi chưa bật email notification preference.
 */
async function dispatchEmailNotificationHook(_payload) {
  return { dispatched: false };
}

/**
 * Tạo 1 thông báo cho người dùng cụ thể (không tự thông báo cho chính mình)
 * Hỗ trợ cả cú pháp mới (refs object) và tương thích ngược (refs = postId)
 */
async function createNotification(userId, actorId, type, refs = {}) {
  const allowSelf = Boolean(refs && typeof refs === 'object' && refs.allowSelf);
  if (!userId || !actorId || (!allowSelf && Number(userId) === Number(actorId))) return;

  let postId = null;
  let lectureId = null;
  let resourceId = null;
  let issueId = null;
  let linkUrl = null;
  let meta = null;

  if (refs && typeof refs === 'object') {
    postId = refs.postId || refs.post_id || null;
    lectureId = refs.lectureId || refs.lecture_id || null;
    resourceId = refs.resourceId || refs.resource_id || null;
    issueId = refs.issueId || refs.issue_id || null;
    linkUrl = refs.linkUrl || refs.link_url || null;
    meta = refs.meta ? String(refs.meta).slice(0, 2000) : null;
  } else if (typeof refs === 'number' || typeof refs === 'string') {
    postId = refs;
  }

  try {
    // Chống spam like/unlike trên bài viết cộng đồng
    if (type === 'like' && postId) {
      const [existingLike] = await db.query(
        'SELECT id FROM community_notifications WHERE user_id = ? AND actor_id = ? AND type = "like" AND post_id = ? AND is_read = 0 LIMIT 1',
        [userId, actorId, postId]
      );
      if (existingLike.length > 0) {
        await db.query(
          'UPDATE community_notifications SET created_at = CURRENT_TIMESTAMP WHERE id = ?',
          [existingLike[0].id]
        );
        return;
      }
    }

    // Chống thông báo trùng lặp chưa đọc cho cùng (user, actor, type, issue_id, meta)
    if (issueId) {
      const [existingIssueNotif] = await db.query(
        `SELECT id FROM community_notifications
         WHERE user_id = ? AND actor_id = ? AND type = ? AND issue_id = ? AND COALESCE(meta, '') = COALESCE(?, '') AND is_read = 0
         LIMIT 1`,
        [userId, actorId, type, issueId, meta]
      );
      if (existingIssueNotif.length > 0) {
        await db.query(
          'UPDATE community_notifications SET created_at = CURRENT_TIMESTAMP, link_url = COALESCE(?, link_url) WHERE id = ?',
          [linkUrl, existingIssueNotif[0].id]
        );
        return;
      }
    }

    await db.query(
      `INSERT INTO community_notifications (user_id, actor_id, type, post_id, lecture_id, resource_id, issue_id, link_url, meta)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, actorId, type, postId, lectureId, resourceId, issueId, linkUrl, meta]
    );

    await dispatchEmailNotificationHook({ userId, actorId, type, issueId, linkUrl, meta });
  } catch (err) {
    console.error('Error in createNotification:', err.message);
  }
}

/**
 * Phát thông báo tới toàn bộ người dùng active trong hệ thống (trừ chính actorId)
 */
async function notifyAllActive(actorId, type, refs = {}) {
  if (!actorId) return;

  const postId = refs.postId || refs.post_id || null;
  const lectureId = refs.lectureId || refs.lecture_id || null;
  const resourceId = refs.resourceId || refs.resource_id || null;
  const issueId = refs.issueId || refs.issue_id || null;
  const linkUrl = refs.linkUrl || refs.link_url || null;
  const meta = refs.meta ? String(refs.meta).slice(0, 1000) : null;

  try {
    await db.query(`
      INSERT INTO community_notifications (user_id, actor_id, type, post_id, lecture_id, resource_id, issue_id, link_url, meta)
      SELECT id, ?, ?, ?, ?, ?, ?, ?, ?
      FROM users
      WHERE status = 'active' AND id != ?
    `, [actorId, type, postId, lectureId, resourceId, issueId, linkUrl, meta, actorId]);
  } catch (err) {
    console.error('Error in notifyAllActive:', err.message);
  }
}

/**
 * Phát thông báo tới danh sách vai trò cụ thể đang active (trừ actorId và danh sách excludeUserIds)
 * Tự động chống trùng lặp theo (user_id, type, issue_id) khi có issueId.
 */
async function notifyUsersByRoles(actorId, roles = ['owner', 'admin', 'staff'], type, refs = {}, excludeUserIds = []) {
  if (!actorId || !Array.isArray(roles) || roles.length === 0) return;

  const postId = refs.postId || refs.post_id || null;
  const lectureId = refs.lectureId || refs.lecture_id || null;
  const resourceId = refs.resourceId || refs.resource_id || null;
  const issueId = refs.issueId || refs.issue_id || null;
  const linkUrl = refs.linkUrl || refs.link_url || null;
  const meta = refs.meta ? String(refs.meta).slice(0, 1000) : null;

  const excluded = Array.from(new Set([Number(actorId), ...excludeUserIds.map(Number).filter(Boolean)]));
  const rolePlaceholders = roles.map(() => '?').join(',');
  const exclPlaceholders = excluded.map(() => '?').join(',');

  try {
    if (issueId) {
      await db.query(
        `INSERT INTO community_notifications (user_id, actor_id, type, post_id, lecture_id, resource_id, issue_id, link_url, meta)
         SELECT u.id, ?, ?, ?, ?, ?, ?, ?, ?
         FROM users u
         WHERE u.status = 'active'
           AND u.role IN (${rolePlaceholders})
           AND u.id NOT IN (${exclPlaceholders})
           AND NOT EXISTS (
             SELECT 1 FROM community_notifications cn
             WHERE cn.user_id = u.id AND cn.type = ? AND cn.issue_id = ?
           )`,
        [actorId, type, postId, lectureId, resourceId, issueId, linkUrl, meta, ...roles, ...excluded, type, issueId]
      );
    } else {
      await db.query(
        `INSERT INTO community_notifications (user_id, actor_id, type, post_id, lecture_id, resource_id, issue_id, link_url, meta)
         SELECT u.id, ?, ?, ?, ?, ?, ?, ?, ?
         FROM users u
         WHERE u.status = 'active'
           AND u.role IN (${rolePlaceholders})
           AND u.id NOT IN (${exclPlaceholders})`,
        [actorId, type, postId, lectureId, resourceId, issueId, linkUrl, meta, ...roles, ...excluded]
      );
    }
  } catch (err) {
    console.error('Error in notifyUsersByRoles:', err.message);
  }
}

/**
 * Phát thông báo tới ban quản trị (owner, admin, staff) đang active
 */
async function notifyStaffAdminOwner(actorId, type, refs = {}) {
  return notifyUsersByRoles(actorId, ['owner', 'admin', 'staff'], type, refs);
}

/**
 * Tự động phân loại và gửi thông báo khi có bài đăng mới trong Feed
 */
async function notifyNewPost(postId, authorId, authorRole) {
  if (!postId || !authorId) return;
  const isStaffOrHigher = ['owner', 'admin', 'staff'].includes(authorRole);
  if (isStaffOrHigher) {
    await notifyAllActive(authorId, 'post', { postId });
  } else {
    await notifyStaffAdminOwner(authorId, 'post', { postId });
  }
}

module.exports = {
  createNotification,
  notifyAllActive,
  notifyUsersByRoles,
  notifyStaffAdminOwner,
  notifyNewPost,
  dispatchEmailNotificationHook
};
