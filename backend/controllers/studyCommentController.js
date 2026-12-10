/**
 * File: backend/controllers/studyCommentController.js
 * Xử lý Discussion & Feedback trong Study Mode:
 * - CRUD bình luận theo ngữ cảnh câu hỏi (quizId + questionId)
 * - Trả lời lồng nhau (nested replies, tối đa 2 tầng hiển thị)
 * - Thích bình luận (chống trùng bằng UNIQUE)
 * - Tự động tạo 1 Feedback Issue duy nhất trong Transaction khi chứa hashtag #report, #bug, #typo, #suggestion
 */

const db = require('../config/db');
const { createNotification, notifyUsersByRoles } = require('../utils/notify');
const { FEEDBACK_ROLES, getFeedbackPermissionConfig } = require('../config/permissions');

const ALLOWED_TAGS = ['report', 'question', 'typo', 'suggestion', 'bug', 'praise'];
const ISSUE_CREATING_PRIORITY = ['bug', 'report', 'typo', 'suggestion']; // Thứ tự ưu tiên chọn loại issue nếu chọn nhiều tag

function sanitizeText(val, maxLen = 2000) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function extractValidTags(explicitTags, content) {
  const tagSet = new Set();

  if (Array.isArray(explicitTags)) {
    for (const raw of explicitTags) {
      const cleaned = String(raw || '').trim().toLowerCase().replace(/^#/, '');
      if (ALLOWED_TAGS.includes(cleaned)) {
        tagSet.add(cleaned);
      }
    }
  }

  // Cũng quét hashtag hợp lệ nằm trong nội dung text (không chấp nhận hashtag lạ)
  const matches = String(content || '').match(/(^|\s)#([a-zA-Z0-9_]+)/g) || [];
  for (const m of matches) {
    const cleaned = m.trim().slice(1).toLowerCase();
    if (ALLOWED_TAGS.includes(cleaned)) {
      tagSet.add(cleaned);
    }
  }

  return Array.from(tagSet);
}

function determineIssueType(tags) {
  for (const candidate of ISSUE_CREATING_PRIORITY) {
    if (tags.includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

function defaultPriorityForType(issueType) {
  if (issueType === 'bug') return 'high';
  if (issueType === 'report') return 'medium';
  return 'low'; // typo | suggestion
}

function buildIssueTitle(context, issueType, content) {
  const subjectPart = context.subjectName ? context.subjectName : (context.quizTitle || `Quiz #${context.quizId}`);
  const qPart = context.questionNumber ? `Q${context.questionNumber}` : `ID ${context.questionId}`;
  const cleanBody = String(content || '')
    .replace(/#[a-zA-Z0-9_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const snippet = cleanBody ? (cleanBody.length > 90 ? cleanBody.slice(0, 87) + '...' : cleanBody) : `New ${issueType} report`;
  return `[${subjectPart} · ${qPart}] ${snippet}`.slice(0, 250);
}

function buildQuestionSourceUrl(quizId, questionId, commentId) {
  const base = `/pages/practice/practice-quiz.html?quiz=${encodeURIComponent(quizId)}&mode=study&question=${encodeURIComponent(questionId)}`;
  return commentId ? `${base}#comment-${commentId}` : base;
}

// GET /api/study-comments?quizId=&questionId=&sort=newest|oldest|liked&page=1&limit=10
exports.getQuestionComments = async (req, res) => {
  const quizId = parseInt(req.query.quizId, 10);
  const questionId = sanitizeText(req.query.questionId, 64);
  const sort = ['newest', 'oldest', 'liked'].includes(String(req.query.sort || '').toLowerCase())
    ? String(req.query.sort).toLowerCase()
    : 'newest';
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const offset = (page - 1) * limit;

  if (!quizId || isNaN(quizId) || !questionId) {
    return res.status(400).json({ error: 'quizId and questionId are required.' });
  }

  const viewerId = req.user ? Number(req.user.id) : null;
  const viewerRole = req.user ? req.user.role : 'guest';
  const isFeedbackStaff = FEEDBACK_ROLES.includes(viewerRole);
  const isAdminOrOwner = viewerRole === 'admin' || viewerRole === 'owner';

  try {
    // 1. Tổng số bình luận (bao gồm cả reply chưa bị xóa) & tổng số top-level
    const [[totals]] = await db.query(
      `SELECT
         COUNT(*) AS totalAll,
         SUM(CASE WHEN parent_comment_id IS NULL THEN 1 ELSE 0 END) AS totalTopLevel
       FROM study_comments
       WHERE quiz_id = ? AND question_id = ? AND deleted_at IS NULL`,
      [quizId, questionId]
    );

    const totalAll = Number(totals.totalAll || 0);
    const totalTopLevel = Number(totals.totalTopLevel || 0);

    // 2. Lấy danh sách top-level comments có phân trang & sắp xếp
    let orderSql = 'c.created_at DESC, c.id DESC';
    if (sort === 'oldest') orderSql = 'c.created_at ASC, c.id ASC';
    if (sort === 'liked') orderSql = 'like_count DESC, c.created_at DESC';

    const [topRows] = await db.query(
      `SELECT c.id, c.user_id, c.quiz_id, c.question_id, c.question_number, c.parent_comment_id, c.root_comment_id,
              c.content, c.created_at, c.updated_at,
              u.full_name, u.username, u.avatar_url, u.role,
              (SELECT COUNT(*) FROM study_comment_likes l WHERE l.comment_id = c.id) AS like_count,
              ${viewerId ? 'EXISTS(SELECT 1 FROM study_comment_likes l2 WHERE l2.comment_id = c.id AND l2.user_id = ?) AS liked_by_me,' : '0 AS liked_by_me,'}
              fi.id AS issue_id, fi.status AS issue_status, fi.issue_type, fi.priority AS issue_priority, fi.reporter_id AS issue_reporter_id
       FROM study_comments c
       JOIN users u ON c.user_id = u.id
       LEFT JOIN feedback_issues fi ON fi.source_comment_id = c.id
       WHERE c.quiz_id = ? AND c.question_id = ? AND c.parent_comment_id IS NULL AND c.deleted_at IS NULL
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
      viewerId ? [viewerId, quizId, questionId, limit, offset] : [quizId, questionId, limit, offset]
    );

    if (topRows.length === 0) {
      return res.json({
        success: true,
        comments: [],
        totalComments: totalAll,
        pagination: { page, limit, totalTopLevel, hasMore: false }
      });
    }

    const topIds = topRows.map(r => r.id);
    const topPlaceholders = topIds.map(() => '?').join(',');

    // 3. Lấy toàn bộ replies thuộc các root comments trên
    const [replyRows] = await db.query(
      `SELECT c.id, c.user_id, c.quiz_id, c.question_id, c.parent_comment_id, c.root_comment_id,
              c.content, c.created_at, c.updated_at,
              u.full_name, u.username, u.avatar_url, u.role,
              pu.full_name AS parent_author_full_name, pu.username AS parent_author_username,
              (SELECT COUNT(*) FROM study_comment_likes l WHERE l.comment_id = c.id) AS like_count,
              ${viewerId ? 'EXISTS(SELECT 1 FROM study_comment_likes l2 WHERE l2.comment_id = c.id AND l2.user_id = ?) AS liked_by_me,' : '0 AS liked_by_me,'}
              fi.id AS issue_id, fi.status AS issue_status, fi.issue_type, fi.priority AS issue_priority, fi.reporter_id AS issue_reporter_id
       FROM study_comments c
       JOIN users u ON c.user_id = u.id
       LEFT JOIN study_comments pc ON c.parent_comment_id = pc.id
       LEFT JOIN users pu ON pc.user_id = pu.id
       LEFT JOIN feedback_issues fi ON fi.source_comment_id = c.id
       WHERE c.root_comment_id IN (${topPlaceholders}) AND c.deleted_at IS NULL
       ORDER BY c.created_at ASC, c.id ASC`,
      viewerId ? [viewerId, ...topIds] : topIds
    );

    // 4. Lấy tất cả tags cho top-level và replies
    const allIds = [...topIds, ...replyRows.map(r => r.id)];
    const tagMap = {};
    if (allIds.length > 0) {
      const idPlaceholders = allIds.map(() => '?').join(',');
      const [tagRows] = await db.query(
        `SELECT comment_id, tag_name FROM study_comment_tags WHERE comment_id IN (${idPlaceholders})`,
        allIds
      );
      for (const tr of tagRows) {
        if (!tagMap[tr.comment_id]) tagMap[tr.comment_id] = [];
        tagMap[tr.comment_id].push(tr.tag_name);
      }
    }

    function formatRow(row, isReply) {
      const displayName = row.full_name || (row.username ? row.username.split('@')[0] : 'Student');
      const isAuthor = viewerId !== null && Number(row.user_id) === viewerId;
      const canSeeIssue = Boolean(
        row.issue_id && (isFeedbackStaff || (viewerId !== null && Number(row.issue_reporter_id) === viewerId))
      );

      let replyToName = null;
      if (isReply && row.parent_comment_id && Number(row.parent_comment_id) !== Number(row.root_comment_id)) {
        replyToName = row.parent_author_full_name || (row.parent_author_username ? row.parent_author_username.split('@')[0] : null);
      }

      return {
        id: row.id,
        userId: row.user_id,
        parentCommentId: row.parent_comment_id,
        rootCommentId: row.root_comment_id,
        replyToName,
        content: row.content,
        tags: tagMap[row.id] || [],
        likeCount: Number(row.like_count || 0),
        likedByMe: Boolean(row.liked_by_me),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        edited: Boolean(row.updated_at && row.created_at && new Date(row.updated_at).getTime() - new Date(row.created_at).getTime() > 2000),
        canEdit: isAuthor || isAdminOrOwner,
        canDelete: isAuthor || isAdminOrOwner,
        author: {
          id: row.user_id,
          name: displayName,
          avatarUrl: row.avatar_url || null,
          role: row.role || 'member'
        },
        linkedIssue: canSeeIssue
          ? {
              id: row.issue_id,
              status: row.issue_status,
              issueType: row.issue_type,
              priority: row.issue_priority
            }
          : null
      };
    }

    const repliesByRoot = {};
    for (const r of replyRows) {
      const key = r.root_comment_id || r.parent_comment_id;
      if (!repliesByRoot[key]) repliesByRoot[key] = [];
      repliesByRoot[key].push(formatRow(r, true));
    }

    const comments = topRows.map(row => {
      const item = formatRow(row, false);
      item.replies = repliesByRoot[row.id] || [];
      return item;
    });

    return res.json({
      success: true,
      comments,
      totalComments: totalAll,
      pagination: {
        page,
        limit,
        totalTopLevel,
        hasMore: offset + topRows.length < totalTopLevel
      }
    });
  } catch (error) {
    console.error('Error getQuestionComments:', error);
    return res.status(500).json({ error: 'Failed to load comments.' });
  }
};

// POST /api/study-comments
exports.createQuestionComment = async (req, res) => {
  const userId = req.user.id;
  const quizId = parseInt(req.body.quizId, 10);
  const questionId = sanitizeText(req.body.questionId, 64);
  const questionNumber = req.body.questionNumber ? parseInt(req.body.questionNumber, 10) : null;
  const subjectId = req.body.subjectId ? parseInt(req.body.subjectId, 10) : null;
  const lectureId = req.body.lectureId ? parseInt(req.body.lectureId, 10) : null;
  const chapterId = sanitizeText(req.body.chapterId, 100) || null;
  const subjectName = sanitizeText(req.body.subjectName, 150) || null;
  const chapterName = sanitizeText(req.body.chapterName, 255) || null;
  const quizTitle = sanitizeText(req.body.quizTitle, 255) || null;
  const questionExcerpt = sanitizeText(req.body.questionExcerpt, 600) || null;
  const contextMode = sanitizeText(req.body.contextMode || 'study', 30) || 'study';
  const parentCommentId = req.body.parentCommentId ? parseInt(req.body.parentCommentId, 10) : null;
  const content = sanitizeText(req.body.content, 2000);

  if (!quizId || isNaN(quizId) || !questionId) {
    return res.status(400).json({ error: 'Missing quiz or question context.' });
  }
  if (!content || content.length < 2) {
    return res.status(400).json({ error: 'Comment must be at least 2 characters.' });
  }

  // Kiểm tra hashtag hợp lệ (ngăn các hashtag không được hỗ trợ khi gửi trong mảng tags)
  if (Array.isArray(req.body.tags)) {
    for (const rawTag of req.body.tags) {
      const cleaned = String(rawTag || '').trim().toLowerCase().replace(/^#/, '');
      if (cleaned && !ALLOWED_TAGS.includes(cleaned)) {
        return res.status(400).json({ error: `Unsupported tag: #${cleaned}` });
      }
    }
  }

  const tags = extractValidTags(req.body.tags, content);

  // Chống double-submit nội dung y hệt trong vòng 15 giây
  try {
    const [recentDup] = await db.query(
      `SELECT id FROM study_comments
       WHERE user_id = ? AND quiz_id = ? AND question_id = ? AND content = ?
         AND deleted_at IS NULL AND created_at > DATE_SUB(NOW(), INTERVAL 15 SECOND)
       LIMIT 1`,
      [userId, quizId, questionId, content]
    );
    if (recentDup.length > 0) {
      return res.status(409).json({ error: 'Duplicate comment detected. Please wait a moment before posting again.' });
    }
  } catch (dupErr) {
    console.error('Duplicate check error:', dupErr);
  }

  let conn;
  let createdCommentId = null;
  let createdIssue = null;
  let parentAuthorId = null;
  let rootCommentId = null;

  try {
    conn = await db.getConnection();
    await conn.beginTransaction();

    // Nếu là reply -> xác nhận comment cha thuộc đúng quiz & question, giới hạn độ sâu lưu về root_comment_id
    if (parentCommentId) {
      const [parentRows] = await conn.query(
        'SELECT id, user_id, root_comment_id, quiz_id, question_id FROM study_comments WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        [parentCommentId]
      );
      if (parentRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Parent comment not found.' });
      }
      const parent = parentRows[0];
      if (Number(parent.quiz_id) !== quizId || String(parent.question_id) !== questionId) {
        await conn.rollback();
        return res.status(400).json({ error: 'Reply does not match the parent question context.' });
      }
      parentAuthorId = parent.user_id;
      rootCommentId = parent.root_comment_id || parent.id;
    }

    // 1. Tạo bình luận
    const [insRes] = await conn.query(
      `INSERT INTO study_comments
         (user_id, subject_id, lecture_id, chapter_id, quiz_id, question_id, question_number, parent_comment_id, root_comment_id, content, context_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, subjectId, lectureId, chapterId, quizId, questionId, questionNumber, parentCommentId, rootCommentId, content, contextMode]
    );
    createdCommentId = insRes.insertId;

    // 2. Lưu các tag hợp lệ (deduplicated)
    for (const tag of tags) {
      await conn.query(
        'INSERT IGNORE INTO study_comment_tags (comment_id, tag_name) VALUES (?, ?)',
        [createdCommentId, tag]
      );
    }

    // 3. Tự động tạo DUY NHẤT 1 Feedback Issue nếu có #bug, #report, #typo, hoặc #suggestion
    const issueType = determineIssueType(tags);
    if (issueType) {
      const priority = defaultPriorityForType(issueType);
      const title = buildIssueTitle({ subjectName, quizTitle, quizId, questionNumber, questionId }, issueType, content);
      const sourceUrl = buildQuestionSourceUrl(quizId, questionId, createdCommentId);

      const [issueRes] = await conn.query(
        `INSERT INTO feedback_issues
           (source_comment_id, reporter_id, subject_id, subject_name, lecture_id, chapter_id, chapter_name,
            quiz_id, quiz_title, question_id, question_number, question_excerpt, source_url,
            title, description, issue_type, priority, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
        [
          createdCommentId,
          userId,
          subjectId,
          subjectName,
          lectureId,
          chapterId,
          chapterName,
          quizId,
          quizTitle,
          questionId,
          questionNumber,
          questionExcerpt,
          sourceUrl,
          title,
          content,
          issueType,
          priority
        ]
      );

      const issueId = issueRes.insertId;
      await conn.query(
        `INSERT INTO feedback_issue_activity_logs (issue_id, actor_id, action, old_value, new_value, note)
         VALUES (?, ?, 'created', NULL, 'open', ?)`,
        [issueId, userId, `Created automatically from Study Mode comment (${tags.map(t => '#' + t).join(', ')})`]
      );

      createdIssue = {
        id: issueId,
        title,
        issueType,
        priority,
        status: 'open'
      };
    }

    await conn.commit();
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (e) {}
    }
    console.error('Error createQuestionComment:', error);
    return res.status(500).json({ error: 'Failed to post comment.' });
  } finally {
    if (conn) conn.release();
  }

  // 4. Phát thông báo bất đồng bộ (sau khi commit thành công)
  try {
    const commentLink = buildQuestionSourceUrl(quizId, questionId, createdCommentId);

    if (parentAuthorId && Number(parentAuthorId) !== Number(userId)) {
      await createNotification(parentAuthorId, userId, 'study_reply', {
        linkUrl: commentLink,
        meta: `Replied to your comment on ${quizTitle || 'Study Mode'}`
      });
    }

    if (createdIssue) {
      const issueLink = `/pages/admin/admin.html#feedback-issue-${createdIssue.id}`;
      let reporterDisplay = req.user.username ? req.user.username.split('@')[0] : 'Student';
      try {
        const [uRows] = await db.query('SELECT full_name, username FROM users WHERE id = ? LIMIT 1', [userId]);
        if (uRows.length > 0) {
          reporterDisplay = uRows[0].full_name || (uRows[0].username ? uRows[0].username.split('@')[0] : reporterDisplay);
        }
      } catch (e) {}

      const lectureLabel = subjectName || 'Study Mode';
      const chapterLabel = chapterName || quizTitle || (chapterId ? `Chapter ${chapterId}` : `Quiz #${quizId}`);
      const qLabel = questionNumber ? `#${questionNumber}` : `#${questionId}`;
      const submittedStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

      const richMeta =
        `New Report Received — Reporter: ${reporterDisplay} | Type: #${createdIssue.issueType} | ` +
        `Lecture: ${lectureLabel} | Chapter: ${chapterLabel} | Question: ${qLabel} | Submitted: ${submittedStr}`;

      await notifyUsersByRoles(
        userId,
        ['owner', 'admin', 'staff'],
        'feedback_new',
        {
          issueId: createdIssue.id,
          linkUrl: issueLink,
          meta: richMeta
        }
      );

      if (createdIssue.priority === 'critical') {
        const cfg = await getFeedbackPermissionConfig(db);
        if (cfg.owner_notify_critical) {
          await notifyUsersByRoles(
            userId,
            ['owner'],
            'feedback_critical',
            {
              issueId: createdIssue.id,
              linkUrl: issueLink,
              meta: `CRITICAL issue #${createdIssue.id} from ${reporterDisplay} (${lectureLabel} · ${qLabel}): ${createdIssue.title}`
            }
          );
        }
      }
    }
  } catch (notifErr) {
    console.warn('Notification dispatch warning (studyComment):', notifErr.message);
  }

  return res.status(201).json({
    success: true,
    message: createdIssue
      ? (createdIssue.issueType === 'suggestion'
          ? `Comment posted & recorded as feedback #${createdIssue.id}.`
          : `Comment posted & issue #${createdIssue.id} created for review.`)
      : 'Comment posted.',
    commentId: createdCommentId,
    tags,
    issue: createdIssue
  });
};

// PUT /api/study-comments/:id
exports.updateQuestionComment = async (req, res) => {
  const commentId = parseInt(req.params.id, 10);
  const content = sanitizeText(req.body.content, 2000);

  if (!commentId || isNaN(commentId)) {
    return res.status(400).json({ error: 'Invalid comment ID.' });
  }
  if (!content || content.length < 2) {
    return res.status(400).json({ error: 'Comment must be at least 2 characters.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT id, user_id FROM study_comments WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [commentId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Comment not found.' });
    }

    const isAuthor = Number(rows[0].user_id) === Number(req.user.id);
    const isAdminOrOwner = req.user.role === 'admin' || req.user.role === 'owner';
    if (!isAuthor && !isAdminOrOwner) {
      return res.status(403).json({ error: 'You do not have permission to edit this comment.' });
    }

    await db.query('UPDATE study_comments SET content = ? WHERE id = ?', [content, commentId]);
    return res.json({ success: true, message: 'Comment updated.', content });
  } catch (error) {
    console.error('Error updateQuestionComment:', error);
    return res.status(500).json({ error: 'Failed to update comment.' });
  }
};

// DELETE /api/study-comments/:id (soft delete)
exports.deleteQuestionComment = async (req, res) => {
  const commentId = parseInt(req.params.id, 10);
  if (!commentId || isNaN(commentId)) {
    return res.status(400).json({ error: 'Invalid comment ID.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT id, user_id FROM study_comments WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [commentId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Comment not found.' });
    }

    const isAuthor = Number(rows[0].user_id) === Number(req.user.id);
    const isAdminOrOwner = req.user.role === 'admin' || req.user.role === 'owner';
    if (!isAuthor && !isAdminOrOwner) {
      return res.status(403).json({ error: 'You do not have permission to delete this comment.' });
    }

    await db.query('UPDATE study_comments SET deleted_at = NOW() WHERE id = ?', [commentId]);
    return res.json({ success: true, message: 'Comment deleted.' });
  } catch (error) {
    console.error('Error deleteQuestionComment:', error);
    return res.status(500).json({ error: 'Failed to delete comment.' });
  }
};

// POST /api/study-comments/:id/like
exports.toggleCommentLike = async (req, res) => {
  const commentId = parseInt(req.params.id, 10);
  const userId = req.user.id;
  if (!commentId || isNaN(commentId)) {
    return res.status(400).json({ error: 'Invalid comment ID.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT id, user_id, quiz_id, question_id FROM study_comments WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [commentId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Comment not found.' });
    }

    const [existing] = await db.query(
      'SELECT id FROM study_comment_likes WHERE comment_id = ? AND user_id = ? LIMIT 1',
      [commentId, userId]
    );

    let liked = false;
    if (existing.length > 0) {
      await db.query('DELETE FROM study_comment_likes WHERE id = ?', [existing[0].id]);
      liked = false;
    } else {
      await db.query('INSERT IGNORE INTO study_comment_likes (comment_id, user_id) VALUES (?, ?)', [commentId, userId]);
      liked = true;

      if (Number(rows[0].user_id) !== Number(userId)) {
        await createNotification(rows[0].user_id, userId, 'study_like', {
          linkUrl: buildQuestionSourceUrl(rows[0].quiz_id, rows[0].question_id, commentId),
          meta: 'Liked your comment in Study Mode'
        });
      }
    }

    const [[cnt]] = await db.query(
      'SELECT COUNT(*) AS count FROM study_comment_likes WHERE comment_id = ?',
      [commentId]
    );

    return res.json({
      success: true,
      liked,
      likeCount: Number(cnt.count || 0)
    });
  } catch (error) {
    console.error('Error toggleCommentLike:', error);
    return res.status(500).json({ error: 'Failed to toggle like.' });
  }
};

// GET /api/study-comments/my-reports (Học viên xem trạng thái các báo cáo của chính mình)
exports.getMyReports = async (req, res) => {
  const userId = req.user.id;
  try {
    const [rows] = await db.query(
      `SELECT id, title, description, issue_type, priority, status, subject_name, chapter_name, quiz_id, quiz_title,
              question_id, question_number, source_url, resolution_note, resolved_by, resolver_name, resolver_role,
              created_at, updated_at, resolved_at
       FROM feedback_issues
       WHERE reporter_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );

    return res.json({ success: true, reports: rows });
  } catch (error) {
    console.error('Error getMyReports:', error);
    return res.status(500).json({ error: 'Failed to load your reports.' });
  }
};
