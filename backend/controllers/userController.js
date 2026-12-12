const db = require('../config/db');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');
const { getSettingValue } = require('./settingsController');
const { getVietnamDateString, trackDailyActivity } = require('../utils/activityTracker');

const BG_UPLOAD_DIR = path.join(__dirname, '../../document/uploads/backgrounds');
const BG_URL_PREFIX = '/document/uploads/backgrounds/';
let bgColumnEnsured = false;

async function ensureBackgroundUrlColumn() {
    if (bgColumnEnsured) return;
    const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'background_url'
    `);
    if (cols.length === 0) {
        await db.query('ALTER TABLE users ADD COLUMN background_url VARCHAR(500) NULL DEFAULT NULL');
    }
    bgColumnEnsured = true;
}

function removeOldBackgroundFile(bgUrl) {
    if (!bgUrl || typeof bgUrl !== 'string' || !bgUrl.startsWith(BG_URL_PREFIX)) return;
    const filename = path.basename(bgUrl);
    if (!filename || filename === '.' || filename === '..') return;
    const filePath = path.join(BG_UPLOAD_DIR, filename);
    fs.unlink(filePath, (err) => {
        if (err && err.code !== 'ENOENT') {
            console.warn('Could not remove old background file:', err.message);
        }
    });
}

exports.updateProfile = async (req, res) => {
    const userId = req.user.id;
    const { full_name, bio, avatar_url } = req.body;

    try {
        await ensureBackgroundUrlColumn();
        await db.query(
            'UPDATE users SET full_name = ?, bio = ?, avatar_url = ? WHERE id = ?',
            [full_name, bio, avatar_url, userId]
        );
        
        const [rows] = await db.query('SELECT id, username, full_name, role, status, bio, avatar_url, background_url FROM users WHERE id = ?', [userId]);
        
        res.json({ message: 'Profile saved successfully!', user: rows[0] });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
};

exports.getMe = async (req, res) => {
    try {
        await ensureBackgroundUrlColumn();
        const [rows] = await db.query('SELECT id, username, full_name, role, status, bio, avatar_url, background_url FROM users WHERE id = ?', [req.user.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
        res.json({ user: rows[0] });
    } catch (error) {
        console.error("Error loading profile:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

function dateStrToUtcDayNumber(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

function resolveStreakTier(streakDays) {
    if (streakDays >= 100) return { tier: 'trophy', nextMilestone: null };
    if (streakDays >= 30) return { tier: 'crown', nextMilestone: 100 };
    if (streakDays >= 7) return { tier: 'flame', nextMilestone: 30 };
    return { tier: 'sprout', nextMilestone: 7 };
}

exports.getStreak = async (req, res) => {
    const userId = req.user.id;
    try {
        // 1. Idempotently record today's activity in Vietnam timezone (UTC+7)
        const serverDate = await trackDailyActivity(userId);
        const todayNum = dateStrToUtcDayNumber(serverDate) || dateStrToUtcDayNumber(getVietnamDateString());

        // 2. Fetch distinct active dates for this user
        const [rows] = await db.query(
            `SELECT DATE_FORMAT(activity_date, '%Y-%m-%d') AS d
             FROM user_activity_daily
             WHERE user_id = ?
             ORDER BY activity_date DESC`,
            [userId]
        );

        const daySet = new Set();
        for (const row of rows) {
            const num = dateStrToUtcDayNumber(row.d);
            if (num !== null) daySet.add(num);
        }
        if (todayNum !== null) {
            daySet.add(todayNum);
        }

        // 3. Calculate currentStreak counting consecutive days backward from today (UTC+7)
        let currentStreak = 0;
        let cursor = todayNum;
        while (cursor !== null && daySet.has(cursor)) {
            currentStreak += 1;
            cursor -= 1;
        }
        if (currentStreak === 0) currentStreak = 1;

        // 4. Calculate longestStreak across full history
        const sortedDays = Array.from(daySet).sort((a, b) => a - b);
        let longestStreak = 0;
        let run = 0;
        let prev = null;
        for (const dayNum of sortedDays) {
            if (prev !== null && dayNum === prev + 1) {
                run += 1;
            } else {
                run = 1;
            }
            if (run > longestStreak) longestStreak = run;
            prev = dayNum;
        }
        longestStreak = Math.max(longestStreak, currentStreak);

        const totalActiveDays = daySet.size;
        const { tier, nextMilestone } = resolveStreakTier(currentStreak);

        return res.json({
            currentStreak,
            longestStreak,
            totalActiveDays,
            tier,
            nextMilestone,
            serverDate
        });
    } catch (error) {
        console.error('Error calculating learning streak:', error);
        return res.status(500).json({ error: 'Server error while loading learning streak' });
    }
};

// Upload ảnh nền cá nhân (Custom Background)
exports.uploadBackground = async (req, res) => {
    const userId = req.user.id;
    if (!req.file) {
        return res.status(400).json({ error: 'No image file provided.' });
    }

    const newUrl = BG_URL_PREFIX + req.file.filename;

    try {
        await ensureBackgroundUrlColumn();
        const [rows] = await db.query('SELECT background_url FROM users WHERE id = ? LIMIT 1', [userId]);
        const oldUrl = rows.length > 0 ? rows[0].background_url : null;

        await db.query('UPDATE users SET background_url = ? WHERE id = ?', [newUrl, userId]);

        if (oldUrl && oldUrl !== newUrl) {
            removeOldBackgroundFile(oldUrl);
        }

        return res.json({
            success: true,
            message: 'Background image updated.',
            background_url: newUrl
        });
    } catch (error) {
        // Xóa file vừa tải lên nếu cập nhật DB thất bại
        removeOldBackgroundFile(newUrl);
        console.error('Error uploading background:', error);
        return res.status(500).json({ error: 'Failed to save background image.' });
    }
};

// Xóa ảnh nền cá nhân
exports.deleteBackground = async (req, res) => {
    const userId = req.user.id;

    try {
        await ensureBackgroundUrlColumn();
        const [rows] = await db.query('SELECT background_url FROM users WHERE id = ? LIMIT 1', [userId]);
        const oldUrl = rows.length > 0 ? rows[0].background_url : null;

        await db.query('UPDATE users SET background_url = NULL WHERE id = ?', [userId]);

        if (oldUrl) {
            removeOldBackgroundFile(oldUrl);
        }

        return res.json({
            success: true,
            message: 'Background image removed.',
            background_url: null
        });
    } catch (error) {
        console.error('Error removing background:', error);
        return res.status(500).json({ error: 'Failed to remove background image.' });
    }
};

// 1. Đổi mật khẩu tài khoản
exports.changePassword = async (req, res) => {
    const userId = req.user.id;
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password) {
        return res.status(400).json({ error: 'Please enter both your current password and new password' });
    }

    const minLenStr = await getSettingValue('min_password_length', '6');
    const minLength = parseInt(minLenStr, 10) || 6;
    if (new_password.length < minLength) {
        return res.status(400).json({ error: `New password must be at least ${minLength} characters` });
    }

    try {
        const [rows] = await db.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
        if (rows.length === 0) {
            return res.status(404).json({ error: 'User account not found' });
        }

        const isMatch = await bcrypt.compare(current_password, rows[0].password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Current password is incorrect' });
        }

        const newHash = await bcrypt.hash(new_password, 10);
        await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);

        res.json({ message: 'Password changed successfully!' });
    } catch (error) {
        console.error('Error changing password:', error);
        res.status(500).json({ error: 'Server error while changing password' });
    }
};

// 2. Xoá tài khoản người dùng
exports.deleteAccount = async (req, res) => {
    const userId = req.user.id;
    const { password, confirm_email, confirm_username } = req.body;

    const confirmationInput = (confirm_username || confirm_email || '').trim().toLowerCase();

    // Bắt buộc cả mật khẩu hiện tại VÀ chuỗi xác nhận tên đăng nhập
    if (!password || !confirmationInput) {
        return res.status(400).json({ error: 'Please enter your current password and username/email to confirm account deletion' });
    }

    try {
        const [rows] = await db.query('SELECT id, username, password_hash, role FROM users WHERE id = ?', [userId]);
        if (rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        const user = rows[0];

        // So khớp mật khẩu hiện tại bằng bcrypt
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Current password is incorrect' });
        }

        // So khớp tên đăng nhập
        if (confirmationInput !== user.username.toLowerCase()) {
            return res.status(400).json({ error: 'Confirmation username does not match' });
        }

        // Không thể xóa Owner cuối cùng của hệ thống
        if (user.role === 'owner') {
            const [[ownerCount]] = await db.query("SELECT COUNT(*) AS count FROM users WHERE role = 'owner' AND status = 'active'");
            if (ownerCount.count <= 1) {
                return res.status(403).json({ error: 'Cannot delete the sole Owner account' });
            }
        }

        await db.query('DELETE FROM users WHERE id = ?', [userId]);
        res.json({ success: true, message: 'Account permanently deleted' });
    } catch (error) {
        console.error('Error deleting account:', error);
        res.status(500).json({ error: 'Server error while deleting account' });
    }
};

// 3. Gửi hỗ trợ / báo lỗi
exports.submitSupportTicket = async (req, res) => {
    const userId = req.user ? req.user.id : null;
    const { type, subject, message, contact_email } = req.body;

    if (!subject || !message) {
        return res.status(400).json({ error: 'Please enter both a subject and message' });
    }

    try {
        await db.query(`
            CREATE TABLE IF NOT EXISTS support_tickets (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT,
                type VARCHAR(50) DEFAULT 'general',
                subject VARCHAR(255) NOT NULL,
                message TEXT NOT NULL,
                contact_email VARCHAR(255),
                status VARCHAR(20) DEFAULT 'open',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        await db.query(
            'INSERT INTO support_tickets (user_id, type, subject, message, contact_email) VALUES (?, ?, ?, ?, ?)',
            [userId, type || 'general', subject, message, contact_email || null]
        );

        res.json({ message: 'Support request submitted successfully. Our team has received it.' });
    } catch (error) {
        console.error('Error submitting support ticket:', error);
        res.status(500).json({ error: 'Server error while submitting support request' });
    }
};
