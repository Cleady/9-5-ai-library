const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { recordLogin } = require('../utils/activityTracker');
const { getSettingValue } = require('./settingsController');
const { sendPasswordResetOtp } = require('../utils/mailer');
const { buildBannedPayload } = require('../middlewares/authMiddleware');

const MAX_OTP_ATTEMPTS = 5;

function hashOtp(otp) {
    return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function safeCompareHash(a, b) {
    const bufA = Buffer.from(String(a || ''), 'utf8');
    const bufB = Buffer.from(String(b || ''), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// --- 1. API ĐĂNG NHẬP ---
exports.login = async (req, res) => {
    const { username, password, name } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Please enter username and password' });
    }

    try {
        const [rows] = await db.query(
            'SELECT * FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM(?)) LIMIT 1',
            [username]
        );
        
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Account does not exist' });
        }

        const user = rows[0];

        // KIỂM TRA TRẠNG THÁI TÀI KHOẢN (Tính năng chờ duyệt)
        if (user.status === 'pending') {
            return res.status(403).json({ error: 'Your account is pending Administrator approval.' });
        }
        if (user.status === 'banned') {
            return res.status(403).json(buildBannedPayload(user));
        }

        // KIỂM TRA MẬT KHẨU
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Incorrect password' });
        }

        // TẠO TOKEN - thời hạn phiên đăng nhập theo cấu hình hệ thống
        const sessionDays = await getSettingValue('session_days', '1');
        const daysInt = parseInt(sessionDays, 10);
        const expiresIn = [1, 7, 30].includes(daysInt) ? `${daysInt}d` : '1d';

        const payload = {
            id: user.id,
            username: user.username,
            full_name: user.full_name,
            role: user.role,
            status: user.status
        };

        const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn });

        // Ghi nhận mốc đăng nhập và hoạt động ngày hôm nay
        await recordLogin(user.id);

        res.json({
            message: 'Login successful',
            token: token,
            user: { ...payload, bio: user.bio, avatar_url: user.avatar_url, background_url: user.background_url || null }
        });

    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// --- 2. API ĐĂNG KÝ (CÓ THỂ CẦN PHÊ DUYỆT THEO CẤU HÌNH) ---
exports.register = async (req, res) => {
    const { username, password, name } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Please enter email and password' });
    }

    try {
        // 1. Kiểm tra cấu hình allow_registration
        const allowReg = await getSettingValue('allow_registration', 'true');
        if (allowReg === 'false') {
            return res.status(403).json({ error: 'New account registration is currently closed.' });
        }

        // 2. Kiểm tra độ dài mật khẩu tối thiểu
        const minLenStr = await getSettingValue('min_password_length', '6');
        const minLength = parseInt(minLenStr, 10) || 6;
        if (password.length < minLength) {
            return res.status(400).json({ error: `Password must be at least ${minLength} characters.` });
        }

        // Kiểm tra xem trùng lặp
        const [existingUser] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
        if (existingUser.length > 0) {
            return res.status(409).json({ error: 'This account already exists' });
        }

        // 3. Kiểm tra require_approval (true -> pending, false -> active)
        const reqApproval = await getSettingValue('require_approval', 'true');
        const initialStatus = reqApproval === 'false' ? 'active' : 'pending';

        // Băm mật khẩu
        const hashedPassword = await bcrypt.hash(password, 10);

        // Lưu vào DB: Role mặc định là 'member'
        await db.query(
            'INSERT INTO users (username, password_hash, role, status, full_name) VALUES (?, ?, ?, ?, ?)',
            [username, hashedPassword, 'member', initialStatus, name || null]
        );

        const successMsg = initialStatus === 'pending'
            ? 'Registration successful! Pending admin approval.'
            : 'Registration successful! You can log in now.';

        res.status(201).json({ 
            message: successMsg,
            status: initialStatus
        });

    } catch (error) {
        console.error("Registration error:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// --- 3. API QUÊN MẬT KHẨU: GỬI MÃ OTP QUA EMAIL ---
exports.forgotPassword = async (req, res) => {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!rawEmail || !emailRegex.test(rawEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const genericSuccess = {
        success: true,
        message: 'If an account exists with this email, a 6-digit OTP code has been sent to your inbox.'
    };

    try {
        const [rows] = await db.query(
            'SELECT id, username, full_name, status, ban_reason, banned_at FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM(?)) LIMIT 1',
            [rawEmail]
        );

        // Không tiết lộ email có tồn tại hay không
        if (rows.length === 0) {
            return res.json(genericSuccess);
        }

        const user = rows[0];
        if (user.status === 'banned') {
            return res.status(403).json(buildBannedPayload(user));
        }

        // Vô hiệu hóa các mã OTP cũ chưa dùng của user này
        await db.query(
            'UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
            [user.id]
        );

        // Tạo mã OTP ngẫu nhiên 6 chữ số và lưu bản hash SHA-256 (hết hạn sau 10 phút)
        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashOtp(otp);

        const [insertRes] = await db.query(
            `INSERT INTO password_reset_otps (user_id, email, otp_hash, attempts, expires_at)
             VALUES (?, ?, ?, 0, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [user.id, rawEmail, otpHash]
        );
        const createdOtpId = insertRes.insertId;

        // Gửi email OTP thực tế — KHÔNG nuốt lỗi; xóa bản ghi OTP vừa tạo nếu gửi thất bại
        try {
            await sendPasswordResetOtp(rawEmail, otp, user.full_name);
        } catch (mailErr) {
            console.error('[ForgotPassword][SMTP Error]', mailErr);
            await db.query('DELETE FROM password_reset_otps WHERE id = ?', [createdOtpId]).catch(() => {});
            return res.status(500).json({
                error: 'Unable to send OTP email right now. Please check email service configuration or try again later.'
            });
        }

        return res.json(genericSuccess);
    } catch (error) {
        console.error('[ForgotPassword][Error]', error);
        return res.status(500).json({
            error: 'Unable to send OTP email right now. Please check email service configuration or try again later.'
        });
    }
};

// --- 4. API XÁC THỰC MÃ OTP ---
exports.verifyOtp = async (req, res) => {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const rawOtp = req.body && req.body.otp ? String(req.body.otp).trim() : '';

    if (!rawEmail) {
        return res.status(400).json({ error: 'Email address is required for verification.' });
    }
    if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({ error: 'OTP code must be exactly 6 digits.' });
    }

    try {
        const [rows] = await db.query(
            `SELECT id, user_id, otp_hash, attempts, (expires_at > NOW()) AS is_valid_time
             FROM password_reset_otps
             WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND used_at IS NULL
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
            [rawEmail]
        );

        if (rows.length === 0) {
            return res.status(400).json({ error: 'Invalid or already used OTP code. Please request a new code.' });
        }

        const record = rows[0];

        // Chặn ngay nếu tài khoản vừa bị Ban sau khi nhận mã OTP
        const [uRows] = await db.query(
            'SELECT id, username, status, ban_reason, banned_at FROM users WHERE id = ? LIMIT 1',
            [record.user_id]
        );
        if (uRows.length > 0 && uRows[0].status === 'banned') {
            return res.status(403).json(buildBannedPayload(uRows[0]));
        }

        if (!record.is_valid_time) {
            return res.status(400).json({ error: 'OTP code has expired (10 minutes). Please request a new code.' });
        }

        if (record.attempts >= MAX_OTP_ATTEMPTS) {
            return res.status(429).json({ error: 'Too many failed OTP attempts (max 5). Please request a new code.' });
        }

        const submittedHash = hashOtp(rawOtp);
        if (!safeCompareHash(submittedHash, record.otp_hash)) {
            const newAttempts = record.attempts + 1;
            await db.query('UPDATE password_reset_otps SET attempts = ? WHERE id = ?', [newAttempts, record.id]);

            const remaining = MAX_OTP_ATTEMPTS - newAttempts;
            if (remaining <= 0) {
                return res.status(429).json({
                    error: 'Too many failed OTP attempts (max 5). Please request a new OTP code.'
                });
            }
            return res.status(400).json({
                error: `Incorrect OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            });
        }

        // OTP hợp lệ -> cấp JWT ngắn hạn (10 phút) dùng cho bước đặt lại mật khẩu
        const resetToken = jwt.sign(
            {
                userId: record.user_id,
                otpId: record.id,
                purpose: 'password_reset'
            },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
        );

        return res.json({
            success: true,
            message: 'OTP verified successfully.',
            resetToken
        });
    } catch (error) {
        console.error('Error verifying OTP:', error);
        return res.status(500).json({ error: 'Internal server error while verifying OTP.' });
    }
};

// --- 5. API ĐẶT LẠI MẬT KHẨU MỚI ---
exports.resetPassword = async (req, res) => {
    const resetToken = req.body && req.body.resetToken ? String(req.body.resetToken).trim() : '';
    const newPassword = req.body && req.body.newPassword ? String(req.body.newPassword) : '';

    if (!resetToken) {
        return res.status(400).json({ error: 'Invalid password reset session. Please verify your OTP again.' });
    }
    if (!newPassword) {
        return res.status(400).json({ error: 'Please enter a new password.' });
    }

    try {
        // 1. Xác thực resetToken
        let decoded;
        try {
            decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
        } catch (err) {
            return res.status(401).json({ error: 'Your password reset session has expired or is invalid. Please start again.' });
        }

        if (!decoded || decoded.purpose !== 'password_reset' || !decoded.userId || !decoded.otpId) {
            return res.status(401).json({ error: 'Invalid password reset token.' });
        }

        // 2. Validate độ dài mật khẩu giống luồng đăng ký/đổi mật khẩu
        const minLenStr = await getSettingValue('min_password_length', '6');
        const minLength = parseInt(minLenStr, 10) || 6;
        if (newPassword.length < minLength) {
            return res.status(400).json({ error: `New password must be at least ${minLength} characters long.` });
        }

        // 3. Kiểm tra bản ghi OTP chưa được sử dụng và chưa hết hạn
        const [otpRows] = await db.query(
            `SELECT id, user_id, used_at, (expires_at > NOW()) AS is_valid_time
             FROM password_reset_otps
             WHERE id = ? AND user_id = ?
             LIMIT 1`,
            [decoded.otpId, decoded.userId]
        );

        if (otpRows.length === 0 || otpRows[0].used_at !== null) {
            return res.status(400).json({ error: 'This OTP code has already been used or is no longer valid.' });
        }
        if (!otpRows[0].is_valid_time) {
            return res.status(400).json({ error: 'This OTP code has expired. Please request a new code.' });
        }

        // 4. Kiểm tra tài khoản người dùng
        const [userRows] = await db.query(
            'SELECT id, username, status, ban_reason, banned_at FROM users WHERE id = ? LIMIT 1',
            [decoded.userId]
        );
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'Account not found.' });
        }
        if (userRows[0].status === 'banned') {
            return res.status(403).json(buildBannedPayload(userRows[0]));
        }

        // 5. Hash mật khẩu mới, cập nhật DB và đánh dấu OTP đã dùng
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hashedPassword, decoded.userId]);
        await db.query('UPDATE password_reset_otps SET used_at = NOW() WHERE id = ?', [decoded.otpId]);

        return res.json({
            success: true,
            message: 'Password updated successfully! Redirecting to login...'
        });
    } catch (error) {
        console.error('Error resetting password:', error);
        return res.status(500).json({ error: 'Internal server error while resetting password.' });
    }
};




