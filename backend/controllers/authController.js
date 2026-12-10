const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { recordLogin } = require('../utils/activityTracker');
const { getSettingValue } = require('./settingsController');
const { sendPasswordResetOtp } = require('../utils/mailer');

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
        const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
        
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Account does not exist' });
        }

        const user = rows[0];

        // KIỂM TRA TRẠNG THÁI TÀI KHOẢN (Tính năng chờ duyệt)
        if (user.status === 'pending') {
            return res.status(403).json({ error: 'Your account is pending Administrator approval.' });
        }
        if (user.status === 'banned') {
            return res.status(403).json({ error: 'Your account has been banned.' });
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
            user: { ...payload, bio: user.bio, avatar_url: user.avatar_url }
        });

    } catch (error) {
        console.error("Lỗi đăng nhập:", error);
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
            return res.status(403).json({ error: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới.' });
        }

        // 2. Kiểm tra độ dài mật khẩu tối thiểu
        const minLenStr = await getSettingValue('min_password_length', '6');
        const minLength = parseInt(minLenStr, 10) || 6;
        if (password.length < minLength) {
            return res.status(400).json({ error: `Mật khẩu phải có tối thiểu ${minLength} ký tự.` });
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
        console.error("Lỗi đăng ký:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// --- 3. API QUÊN MẬT KHẨU: GỬI MÃ OTP QUA EMAIL ---
exports.forgotPassword = async (req, res) => {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!rawEmail || !emailRegex.test(rawEmail)) {
        return res.status(400).json({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' });
    }

    const genericSuccess = {
        success: true,
        message: 'Nếu email tồn tại trong hệ thống, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.'
    };

    try {
        const [rows] = await db.query(
            'SELECT id, username, full_name, status FROM users WHERE LOWER(username) = ? LIMIT 1',
            [rawEmail]
        );

        // Không tiết lộ email có tồn tại hay không
        if (rows.length === 0) {
            return res.json(genericSuccess);
        }

        const user = rows[0];
        if (user.status === 'banned') {
            return res.status(403).json({
                error: 'Tài khoản của bạn đã bị khóa (banned) và không thể đặt lại mật khẩu.'
            });
        }

        // Vô hiệu hóa các mã OTP cũ chưa dùng của user này
        await db.query(
            'UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
            [user.id]
        );

        // Tạo mã OTP ngẫu nhiên 6 chữ số và lưu bản hash SHA-256 (hết hạn sau 10 phút)
        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashOtp(otp);

        await db.query(
            `INSERT INTO password_reset_otps (user_id, email, otp_hash, attempts, expires_at)
             VALUES (?, ?, ?, 0, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [user.id, rawEmail, otpHash]
        );

        // Gửi email OTP (nếu thiếu cấu hình SMTP ở môi trường dev thì log cảnh báo, không crash)
        await sendPasswordResetOtp(rawEmail, otp, user.full_name);

        return res.json(genericSuccess);
    } catch (error) {
        console.error('Lỗi gửi OTP quên mật khẩu:', error);
        return res.status(500).json({ error: 'Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.' });
    }
};

// --- 4. API XÁC THỰC MÃ OTP ---
exports.verifyOtp = async (req, res) => {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const rawOtp = req.body && req.body.otp ? String(req.body.otp).trim() : '';

    if (!rawEmail) {
        return res.status(400).json({ error: 'Thiếu địa chỉ email xác thực.' });
    }
    if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({ error: 'Mã OTP phải gồm đúng 6 chữ số.' });
    }

    try {
        const [rows] = await db.query(
            `SELECT id, user_id, otp_hash, attempts, (expires_at > NOW()) AS is_valid_time
             FROM password_reset_otps
             WHERE LOWER(email) = ? AND used_at IS NULL
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
            [rawEmail]
        );

        if (rows.length === 0) {
            return res.status(400).json({ error: 'Mã OTP không tồn tại hoặc đã được sử dụng. Vui lòng yêu cầu mã mới.' });
        }

        const record = rows[0];

        if (!record.is_valid_time) {
            return res.status(400).json({ error: 'Mã OTP đã hết hạn (10 phút). Vui lòng gửi lại mã mới.' });
        }

        if (record.attempts >= MAX_OTP_ATTEMPTS) {
            return res.status(429).json({ error: 'Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới.' });
        }

        const submittedHash = hashOtp(rawOtp);
        if (!safeCompareHash(submittedHash, record.otp_hash)) {
            const newAttempts = record.attempts + 1;
            await db.query('UPDATE password_reset_otps SET attempts = ? WHERE id = ?', [newAttempts, record.id]);

            const remaining = MAX_OTP_ATTEMPTS - newAttempts;
            if (remaining <= 0) {
                return res.status(429).json({
                    error: 'Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã OTP mới.'
                });
            }
            return res.status(400).json({
                error: `Mã OTP không chính xác. Bạn còn ${remaining} lần thử.`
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
            message: 'Xác thực mã OTP thành công.',
            resetToken
        });
    } catch (error) {
        console.error('Lỗi xác thực OTP:', error);
        return res.status(500).json({ error: 'Lỗi máy chủ khi xác thực mã OTP.' });
    }
};

// --- 5. API ĐẶT LẠI MẬT KHẨU MỚI ---
exports.resetPassword = async (req, res) => {
    const resetToken = req.body && req.body.resetToken ? String(req.body.resetToken).trim() : '';
    const newPassword = req.body && req.body.newPassword ? String(req.body.newPassword) : '';

    if (!resetToken) {
        return res.status(400).json({ error: 'Phiên đặt lại mật khẩu không hợp lệ. Vui lòng xác thực lại OTP.' });
    }
    if (!newPassword) {
        return res.status(400).json({ error: 'Vui lòng nhập mật khẩu mới.' });
    }

    try {
        // 1. Xác thực resetToken
        let decoded;
        try {
            decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
        } catch (err) {
            return res.status(401).json({ error: 'Phiên đặt lại mật khẩu đã hết hạn hoặc không hợp lệ. Vui lòng thực hiện lại.' });
        }

        if (!decoded || decoded.purpose !== 'password_reset' || !decoded.userId || !decoded.otpId) {
            return res.status(401).json({ error: 'Token đặt lại mật khẩu không hợp lệ.' });
        }

        // 2. Validate độ dài mật khẩu giống luồng đăng ký/đổi mật khẩu
        const minLenStr = await getSettingValue('min_password_length', '6');
        const minLength = parseInt(minLenStr, 10) || 6;
        if (newPassword.length < minLength) {
            return res.status(400).json({ error: `Mật khẩu mới phải có tối thiểu ${minLength} ký tự.` });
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
            return res.status(400).json({ error: 'Mã OTP này đã được sử dụng hoặc không còn hiệu lực.' });
        }
        if (!otpRows[0].is_valid_time) {
            return res.status(400).json({ error: 'Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.' });
        }

        // 4. Kiểm tra tài khoản người dùng
        const [userRows] = await db.query('SELECT id, status FROM users WHERE id = ? LIMIT 1', [decoded.userId]);
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'Tài khoản không tồn tại.' });
        }
        if (userRows[0].status === 'banned') {
            return res.status(403).json({ error: 'Tài khoản của bạn đã bị khóa (banned).' });
        }

        // 5. Hash mật khẩu mới, cập nhật DB và đánh dấu OTP đã dùng
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hashedPassword, decoded.userId]);
        await db.query('UPDATE password_reset_otps SET used_at = NOW() WHERE id = ?', [decoded.otpId]);

        return res.json({
            success: true,
            message: 'Đặt lại mật khẩu thành công! Đang chuyển về trang đăng nhập...'
        });
    } catch (error) {
        console.error('Lỗi đặt lại mật khẩu:', error);
        return res.status(500).json({ error: 'Lỗi máy chủ khi đặt lại mật khẩu.' });
    }
};




