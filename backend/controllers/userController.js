const db = require('../config/db');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getSettingValue } = require('./settingsController');
const { getVietnamDateString, trackDailyActivity } = require('../utils/activityTracker');
const { sendChangePasswordOtp } = require('../utils/mailer');

const CHANGE_PWD_OTP_PURPOSE = 'change_password';
const CHANGE_PWD_OTP_EXPIRES_MIN = 10;
const CHANGE_PWD_OTP_COOLDOWN_SEC = 60;
const MAX_CHANGE_PWD_OTP_ATTEMPTS = 5;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashOtp(otp) {
    return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function safeCompareHash(a, b) {
    const bufA = Buffer.from(String(a || ''), 'utf8');
    const bufB = Buffer.from(String(b || ''), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function maskEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return clean;
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    if (local.length <= 2) {
        return local.charAt(0) + '***' + domain;
    }
    return local.slice(0, 2) + '***' + domain;
}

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

// 1A. Yêu cầu gửi mã OTP xác nhận đổi mật khẩu (POST /api/users/change-password/request-otp)
exports.requestChangePasswordOtp = async (req, res) => {
    const userId = req.user.id;
    const body = req.body || {};
    const currentPassword = typeof body.current_password === 'string'
        ? body.current_password
        : (typeof body.currentPassword === 'string' ? body.currentPassword : '');
    const newPassword = typeof body.new_password === 'string'
        ? body.new_password
        : (typeof body.newPassword === 'string' ? body.newPassword : null);
    const confirmPassword = typeof body.confirm_password === 'string'
        ? body.confirm_password
        : (typeof body.confirmPassword === 'string' ? body.confirmPassword : null);

    if (!currentPassword) {
        return res.status(400).json({ error: 'Please enter your current password.' });
    }

    try {
        // Luôn lấy email và password_hash từ DB của user đang đăng nhập (không tin email từ client)
        const [rows] = await db.query(
            'SELECT id, username, full_name, password_hash FROM users WHERE id = ? LIMIT 1',
            [userId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: 'User account not found.' });
        }

        const user = rows[0];
        if (!user.password_hash || !String(user.password_hash).trim()) {
            return res.status(400).json({
                error: 'Your account uses external sign-in and does not have a local password to change.'
            });
        }

        const targetEmail = String(user.username || '').trim().toLowerCase();
        if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) {
            return res.status(400).json({
                error: 'No valid email address is associated with your account.'
            });
        }

        // Xác thực mật khẩu hiện tại TRƯỚC khi gửi OTP để chống spam mail
        const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Current password is incorrect.' });
        }

        // Nếu client gửi kèm mật khẩu mới ở Bước 1, kiểm tra hợp lệ trước khi gửi mail
        if (newPassword !== null) {
            const minLenStr = await getSettingValue('min_password_length', '6');
            const minLength = parseInt(minLenStr, 10) || 6;
            if (newPassword.length < minLength) {
                return res.status(400).json({ error: `New password must be at least ${minLength} characters.` });
            }
            if (newPassword === currentPassword) {
                return res.status(400).json({ error: 'New password must be different from your current password.' });
            }
            if (confirmPassword !== null && newPassword !== confirmPassword) {
                return res.status(400).json({ error: 'Confirmation password does not match.' });
            }
        }

        // Dọn OTP hết hạn
        await db.query('DELETE FROM user_action_otps WHERE expires_at < NOW()');

        // Kiểm tra cooldown 60 giây phía server
        const [recentRows] = await db.query(
            `SELECT id, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS elapsed_sec
             FROM user_action_otps
             WHERE user_id = ? AND purpose = ?
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
            [userId, CHANGE_PWD_OTP_PURPOSE]
        );
        if (recentRows.length > 0 && recentRows[0].elapsed_sec !== null && Number(recentRows[0].elapsed_sec) < CHANGE_PWD_OTP_COOLDOWN_SEC) {
            const retryAfter = Math.max(1, CHANGE_PWD_OTP_COOLDOWN_SEC - Number(recentRows[0].elapsed_sec));
            res.setHeader('Retry-After', retryAfter);
            return res.status(429).json({
                error: 'Please wait before requesting another verification code.',
                retryAfter
            });
        }

        // Vô hiệu hóa các mã OTP đổi mật khẩu cũ chưa dùng của user này
        await db.query(
            'UPDATE user_action_otps SET used_at = NOW() WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
            [userId, CHANGE_PWD_OTP_PURPOSE]
        );

        // Sinh OTP 6 chữ số ngẫu nhiên an toàn và lưu hash SHA-256 (hiệu lực 10 phút)
        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashOtp(otp);

        const [insertRes] = await db.query(
            `INSERT INTO user_action_otps (user_id, email, purpose, otp_hash, attempts, expires_at)
             VALUES (?, ?, ?, ?, 0, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
            [userId, targetEmail, CHANGE_PWD_OTP_PURPOSE, otpHash, CHANGE_PWD_OTP_EXPIRES_MIN]
        );
        const createdOtpId = insertRes.insertId;

        // Gửi email OTP — nếu SMTP lỗi thì xóa ngay bản ghi vừa tạo và trả 500
        try {
            await sendChangePasswordOtp(targetEmail, otp, user.full_name);
        } catch (mailErr) {
            console.error('[ChangePasswordOTP][SMTP Error]', mailErr);
            await db.query('DELETE FROM user_action_otps WHERE id = ?', [createdOtpId]).catch(() => {});
            return res.status(500).json({
                error: 'Unable to send verification email right now. Please try again later.'
            });
        }

        return res.json({
            success: true,
            maskedEmail: maskEmail(targetEmail),
            cooldownSeconds: CHANGE_PWD_OTP_COOLDOWN_SEC,
            expiresInMinutes: CHANGE_PWD_OTP_EXPIRES_MIN,
            message: 'Verification code sent to your email.'
        });
    } catch (error) {
        console.error('[ChangePasswordOTP][Error]', error);
        return res.status(500).json({ error: 'Server error while sending verification code.' });
    }
};

// 1B. Đổi mật khẩu tài khoản (Bắt buộc xác minh Email OTP — PUT/POST /api/users/change-password)
exports.changePassword = async (req, res) => {
    const userId = req.user.id;
    const body = req.body || {};
    const currentPassword = typeof body.current_password === 'string'
        ? body.current_password
        : (typeof body.currentPassword === 'string' ? body.currentPassword : '');
    const newPassword = typeof body.new_password === 'string'
        ? body.new_password
        : (typeof body.newPassword === 'string' ? body.newPassword : '');
    const confirmPassword = typeof body.confirm_password === 'string'
        ? body.confirm_password
        : (typeof body.confirmPassword === 'string' ? body.confirmPassword : null);
    const rawOtp = body.otp_code !== undefined
        ? body.otp_code
        : (body.otpCode !== undefined ? body.otpCode : body.otp);
    const otpCode = rawOtp !== undefined && rawOtp !== null ? String(rawOtp).trim() : '';

    if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Please enter both your current password and new password.' });
    }

    if (confirmPassword !== null && newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'Confirmation password does not match.' });
    }

    if (!/^\d{6}$/.test(otpCode)) {
        return res.status(400).json({
            error: 'Please enter the 6-digit email verification code.',
            code: 'OTP_REQUIRED'
        });
    }

    const minLenStr = await getSettingValue('min_password_length', '6');
    const minLength = parseInt(minLenStr, 10) || 6;
    if (newPassword.length < minLength) {
        return res.status(400).json({ error: `New password must be at least ${minLength} characters.` });
    }

    if (newPassword === currentPassword) {
        return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    try {
        const [rows] = await db.query(
            'SELECT id, password_hash FROM users WHERE id = ? LIMIT 1',
            [userId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: 'User account not found.' });
        }

        const user = rows[0];
        if (!user.password_hash || !String(user.password_hash).trim()) {
            return res.status(400).json({
                error: 'Your account uses external sign-in and does not have a local password to change.'
            });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Current password is incorrect.' });
        }

        // Xác minh OTP khớp đúng userId + purpose = 'change_password' + chưa hết hạn + chưa dùng
        const [otpRows] = await db.query(
            `SELECT id, otp_hash, attempts, (expires_at > NOW()) AS is_valid_time
             FROM user_action_otps
             WHERE user_id = ? AND purpose = ? AND used_at IS NULL
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
            [userId, CHANGE_PWD_OTP_PURPOSE]
        );

        if (otpRows.length === 0) {
            return res.status(400).json({
                error: 'No active verification code found. Please request a new code.'
            });
        }

        const otpRow = otpRows[0];
        if (!otpRow.is_valid_time) {
            await db.query('UPDATE user_action_otps SET used_at = NOW() WHERE id = ?', [otpRow.id]).catch(() => {});
            return res.status(400).json({
                error: 'Verification code has expired. Please request a new code.'
            });
        }

        if (otpRow.attempts >= MAX_CHANGE_PWD_OTP_ATTEMPTS) {
            await db.query('UPDATE user_action_otps SET used_at = NOW() WHERE id = ?', [otpRow.id]).catch(() => {});
            return res.status(429).json({
                error: 'Too many incorrect attempts. This verification code has been invalidated. Please request a new code.'
            });
        }

        if (!safeCompareHash(hashOtp(otpCode), otpRow.otp_hash)) {
            const newAttempts = otpRow.attempts + 1;
            if (newAttempts >= MAX_CHANGE_PWD_OTP_ATTEMPTS) {
                await db.query(
                    'UPDATE user_action_otps SET attempts = ?, used_at = NOW() WHERE id = ?',
                    [newAttempts, otpRow.id]
                );
                return res.status(429).json({
                    error: 'Too many incorrect attempts. This verification code has been invalidated. Please request a new code.'
                });
            }
            await db.query(
                'UPDATE user_action_otps SET attempts = ? WHERE id = ?',
                [newAttempts, otpRow.id]
            );
            const remaining = MAX_CHANGE_PWD_OTP_ATTEMPTS - newAttempts;
            return res.status(400).json({
                error: `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            });
        }

        // OTP hợp lệ -> cập nhật mật khẩu mới và vô hiệu hóa OTP trong MySQL Transaction (one-time use)
        const newHash = await bcrypt.hash(newPassword, 10);
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            await conn.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);
            await conn.query(
                'UPDATE user_action_otps SET used_at = NOW() WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
                [userId, CHANGE_PWD_OTP_PURPOSE]
            );
            await conn.commit();
        } catch (txErr) {
            await conn.rollback().catch(() => {});
            throw txErr;
        } finally {
            conn.release();
        }

        return res.json({
            success: true,
            message: 'Password changed successfully!'
        });
    } catch (error) {
        console.error('Error changing password:', error);
        return res.status(500).json({ error: 'Server error while changing password.' });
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
