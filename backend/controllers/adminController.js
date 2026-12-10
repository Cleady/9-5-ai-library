const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { ROLE_HIERARCHY, VALID_ROLES } = require('../config/permissions');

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
