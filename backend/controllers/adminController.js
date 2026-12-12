const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { ROLE_HIERARCHY, VALID_ROLES } = require('../config/permissions');

const UPLOADS_ROOT = path.resolve(__dirname, '../../document/uploads');
const UPLOADS_URL_PREFIX = '/document/uploads/';

/**
 * Safely deletes a user-uploaded file inside /document/uploads/ (never touches default /assets/ or external URLs).
 */
async function safeDeleteUploadedFile(fileUrl) {
    if (!fileUrl || typeof fileUrl !== 'string') return;
    const trimmed = fileUrl.trim();
    if (!trimmed.startsWith(UPLOADS_URL_PREFIX)) return;

    // Strip query string / hash if present
    const cleanUrl = trimmed.split('?')[0].split('#')[0];
    const relPath = cleanUrl.slice(UPLOADS_URL_PREFIX.length);
    if (!relPath || relPath.includes('\0')) return;

    const resolved = path.resolve(UPLOADS_ROOT, relPath);
    if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) {
        return; // Prevent path traversal outside document/uploads
    }

    try {
        await fs.promises.unlink(resolved);
    } catch (err) {
        if (err && err.code !== 'ENOENT') {
            console.warn('Could not delete user uploaded file:', resolved, err.message);
        }
    }
}

/**
 * Runs a query inside a transaction while gracefully skipping optional missing tables/columns.
 */
async function safeTxQuery(conn, sql, params) {
    try {
        return await conn.query(sql, params);
    } catch (err) {
        if (err && (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR')) {
            return null;
        }
        throw err;
    }
}

exports.getAllUsers = async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT id, username, full_name, role, status, avatar_url, ban_reason, banned_at, banned_by, created_at FROM users ORDER BY created_at DESC'
        );
        res.json({ users: rows });
    } catch (error) {
        console.error("Error getting user list:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.updateUser = async (req, res) => {
    const targetUserId = parseInt(req.params.id, 10);
    const { status, role, ban_reason } = req.body || {};

    if (isNaN(targetUserId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
    }
    
    // 1. Ngăn không cho tự sửa status hoặc role của chính mình
    if (req.user.id === targetUserId) {
        return res.status(403).json({ error: 'You cannot change your own role or status' });
    }

    try {
        // 2. Lấy vai trò mục tiêu TỪ DATABASE, không tin cậy request payload
        const [targetRows] = await db.query(
            'SELECT id, role, status, username, full_name, ban_reason, banned_at FROM users WHERE id = ?',
            [targetUserId]
        );
        if (targetRows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        const oldUser = targetRows[0];

        const actorRole = req.user.role || 'member';
        const actorScore = ROLE_HIERARCHY[actorRole] || 0;
        const targetScore = ROLE_HIERARCHY[oldUser.role] || 1;

        // 3. Quy tắc phân cấp: Chỉ được tác động lên người có cấp THẤP HƠN mình
        if (actorScore <= targetScore) {
            return res.status(403).json({
                error: 'You can only manage users with a lower role level'
            });
        }

        // 4. Quy tắc gán vai trò: Chỉ được gán role thấp hơn cấp mình
        if (role) {
            if (!VALID_ROLES.includes(role)) {
                return res.status(400).json({ error: 'Invalid user role' });
            }
            const newRoleScore = ROLE_HIERARCHY[role] || 0;
            if (newRoleScore >= actorScore) {
                return res.status(403).json({
                    error: 'Cannot assign a role equal to or higher than your own'
                });
            }
        }

        // 5. Kiểm tra status hợp lệ
        if (status) {
            const validStatuses = ['active', 'pending', 'banned'];
            if (!validStatuses.includes(status)) {
                return res.status(400).json({ error: 'Invalid user status' });
            }
        }

        // 6. Bảo vệ Owner cuối cùng của hệ thống
        if (oldUser.role === 'owner') {
            const [[ownerCount]] = await db.query("SELECT COUNT(*) AS count FROM users WHERE role = 'owner' AND status = 'active'");
            if (ownerCount.count <= 1) {
                if ((role && role !== 'owner') || (status && status !== 'active')) {
                    return res.status(403).json({
                        error: 'Cannot demote or ban the last remaining Owner'
                    });
                }
            }
        }

        const cleanBanReason = typeof ban_reason === 'string'
            ? (ban_reason.trim().slice(0, 500) || null)
            : null;

        const updates = [];
        const values = [];

        if (status) {
            updates.push('status = ?');
            values.push(status);

            if (status === 'banned') {
                updates.push('ban_reason = ?');
                values.push(cleanBanReason);
                updates.push('banned_at = NOW()');
                updates.push('banned_by = ?');
                values.push(req.user.id);
            } else if (status === 'active') {
                updates.push('ban_reason = NULL');
                updates.push('banned_at = NULL');
                updates.push('banned_by = NULL');
            }
        }
        if (role) {
            updates.push('role = ?');
            values.push(role);
        }

        if (updates.length === 0) return res.status(400).json({ error: 'No data to update' });

        values.push(targetUserId);

        await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);

        const [updatedRows] = await db.query(
            'SELECT id, username, full_name, role, status, avatar_url, ban_reason, banned_at, banned_by, created_at FROM users WHERE id = ?',
            [targetUserId]
        );

        let auditAction = 'user.status_change';
        if (role && status) {
            auditAction = 'user.update';
        } else if (role) {
            auditAction = 'user.role_change';
        } else if (status === 'banned') {
            auditAction = 'user.ban';
        } else if (status === 'active' && oldUser.status === 'banned') {
            auditAction = 'user.unban';
        }

        // Ghi nhật ký quản trị (kèm ban_reason đầy đủ)
        recordAudit({
            actorId: req.user.id,
            action: auditAction,
            targetType: 'user',
            targetId: targetUserId,
            details: {
                targetUsername: oldUser ? oldUser.username : null,
                oldRole: oldUser ? oldUser.role : undefined,
                newRole: role || undefined,
                oldStatus: oldUser ? oldUser.status : undefined,
                newStatus: status || undefined,
                ban_reason: status === 'banned' ? cleanBanReason : undefined,
                previous_ban_reason: status === 'active' && oldUser.ban_reason ? oldUser.ban_reason : undefined
            },
            req
        });

        res.json({
            message: 'Update successful',
            user: updatedRows[0] || null
        });

    } catch (error) {
        console.error("Error updating user:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

exports.deleteBannedUser = async (req, res) => {
    const targetUserId = parseInt(req.params.id, 10);

    if (isNaN(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
    }

    // 1. Prevent self-deletion
    if (Number(req.user.id) === targetUserId) {
        return res.status(403).json({ error: 'You cannot delete your own account.' });
    }

    let conn = null;
    try {
        // 2. Fetch fresh target user record from database
        let targetRows;
        try {
            [targetRows] = await db.query(
                'SELECT id, username, full_name, role, status, avatar_url, background_url, ban_reason FROM users WHERE id = ?',
                [targetUserId]
            );
        } catch (colErr) {
            if (colErr && colErr.code === 'ER_BAD_FIELD_ERROR') {
                [targetRows] = await db.query(
                    'SELECT id, username, full_name, role, status, avatar_url, ban_reason FROM users WHERE id = ?',
                    [targetUserId]
                );
            } else {
                throw colErr;
            }
        }

        if (!targetRows || targetRows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const target = targetRows[0];

        // 3. Enforce strict safety & hierarchy rules
        if (target.role === 'owner') {
            return res.status(403).json({ error: 'Owner accounts cannot be permanently deleted.' });
        }

        if (target.username && target.username.endsWith('@internal.edu.vn')) {
            return res.status(403).json({ error: 'Internal system accounts cannot be permanently deleted.' });
        }

        const actorRole = req.user.role || 'member';
        const actorScore = ROLE_HIERARCHY[actorRole] || 0;
        const targetScore = ROLE_HIERARCHY[target.role || 'member'] || 1;

        if (actorScore <= targetScore) {
            return res.status(403).json({
                error: 'You can only permanently delete users with a lower role level.'
            });
        }

        if (target.status !== 'banned') {
            return res.status(400).json({
                error: 'Only banned accounts can be permanently deleted. Please ban the user first.'
            });
        }

        // 4. Execute full relational cleanup inside a single MySQL transaction
        conn = await db.getConnection();
        await conn.beginTransaction();

        // 4a. Null out historical / administrative references so shared records remain intact
        const nullifyQueries = [
            ['UPDATE resources SET user_id = NULL WHERE user_id = ?', [targetUserId]],
            ['UPDATE practice_question_overrides SET updated_by = NULL WHERE updated_by = ?', [targetUserId]],
            ['UPDATE site_settings SET updated_by = NULL WHERE updated_by = ?', [targetUserId]],
            ['UPDATE users SET banned_by = NULL WHERE banned_by = ?', [targetUserId]],
            ['UPDATE community_reports SET handled_by = NULL WHERE handled_by = ?', [targetUserId]],
            ['UPDATE community_posts SET pinned_by = NULL WHERE pinned_by = ?', [targetUserId]],
            ['UPDATE community_posts SET hidden_by = NULL WHERE hidden_by = ?', [targetUserId]],
            ['UPDATE community_comments SET hidden_by = NULL WHERE hidden_by = ?', [targetUserId]],
            ['UPDATE community_discussions SET hidden_by = NULL WHERE hidden_by = ?', [targetUserId]],
            ['UPDATE community_discussion_replies SET hidden_by = NULL WHERE hidden_by = ?', [targetUserId]],
            ['UPDATE feedback_issues SET assigned_to = NULL WHERE assigned_to = ?', [targetUserId]],
            ['UPDATE feedback_issues SET resolved_by = NULL WHERE resolved_by = ?', [targetUserId]]
        ];

        for (const [sql, params] of nullifyQueries) {
            await safeTxQuery(conn, sql, params);
        }

        // Handle community_groups.created_by (SET NULL if nullable, else transfer ownership to acting admin/owner)
        try {
            await safeTxQuery(conn, 'UPDATE community_groups SET created_by = NULL WHERE created_by = ?', [targetUserId]);
        } catch (groupErr) {
            if (groupErr && groupErr.code === 'ER_BAD_NULL_ERROR') {
                await safeTxQuery(conn, 'UPDATE community_groups SET created_by = ? WHERE created_by = ?', [req.user.id, targetUserId]);
            } else {
                throw groupErr;
            }
        }

        // Handle audit_logs.actor_id (SET NULL if migrated nullable, else delete legacy rows)
        try {
            await safeTxQuery(conn, 'UPDATE audit_logs SET actor_id = NULL WHERE actor_id = ?', [targetUserId]);
        } catch (auditErr) {
            if (auditErr && auditErr.code === 'ER_BAD_NULL_ERROR') {
                await safeTxQuery(conn, 'DELETE FROM audit_logs WHERE actor_id = ?', [targetUserId]);
            } else {
                throw auditErr;
            }
        }

        // 4b. Delete user-owned personal data, notifications, comments, posts, discussions, reports & feedback
        const deleteQueries = [
            ['DELETE FROM user_activity_daily WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM user_favorites WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM resource_favorites WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM password_reset_otps WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM support_tickets WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_notifications WHERE user_id = ? OR actor_id = ?', [targetUserId, targetUserId]],
            ['DELETE FROM community_likes WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_poll_votes WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_group_members WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_reports WHERE reporter_id = ?', [targetUserId]],
            ['DELETE FROM community_comments WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_discussion_replies WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_posts WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM community_discussions WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM lecture_comments WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM study_comment_likes WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM feedback_issue_activity_logs WHERE actor_id = ?', [targetUserId]],
            ['DELETE FROM feedback_issue_messages WHERE user_id = ?', [targetUserId]],
            ['DELETE FROM feedback_issues WHERE reporter_id = ?', [targetUserId]],
            ['DELETE FROM study_comments WHERE user_id = ?', [targetUserId]]
        ];

        for (const [sql, params] of deleteQueries) {
            await safeTxQuery(conn, sql, params);
        }

        // 4c. Delete user row itself and commit
        const [delResult] = await conn.query('DELETE FROM users WHERE id = ?', [targetUserId]);
        if (!delResult || delResult.affectedRows === 0) {
            await conn.rollback();
            return res.status(404).json({ error: 'User not found.' });
        }

        await conn.commit();
        conn.release();
        conn = null;

        // 5. Clean up local uploaded avatar / background files on disk (non-fatal)
        await safeDeleteUploadedFile(target.avatar_url);
        await safeDeleteUploadedFile(target.background_url);

        // 6. Record administrative audit trail
        recordAudit({
            actorId: req.user.id,
            action: 'user.delete_permanent',
            targetType: 'user',
            targetId: target.id,
            details: {
                username: target.username,
                full_name: target.full_name,
                role: target.role,
                ban_reason: target.ban_reason || null
            },
            req
        });

        return res.json({
            success: true,
            message: 'User account permanently deleted.'
        });
    } catch (error) {
        if (conn) {
            try {
                await conn.rollback();
            } catch (rbErr) {
                console.error('Rollback error in deleteBannedUser:', rbErr.message);
            }
            conn.release();
        }
        console.error('Error permanently deleting banned user:', error);
        return res.status(500).json({ error: 'Failed to permanently delete user account.' });
    }
};
