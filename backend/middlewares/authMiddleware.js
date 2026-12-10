const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { recordApiActivity } = require('../utils/activityTracker');

// Tạo payload chuẩn hóa khi tài khoản bị khóa (HTTP 403 ACCOUNT_BANNED)
function buildBannedPayload(user) {
    return {
        error: 'Your account has been banned.',
        code: 'ACCOUNT_BANNED',
        banned: true,
        ban_reason: user && user.ban_reason ? user.ban_reason : null,
        banned_at: user && user.banned_at ? user.banned_at : null,
        email: user && user.username ? user.username : null
    };
}
exports.buildBannedPayload = buildBannedPayload;

// Middleware xác thực xem user đã đăng nhập chưa và kiểm tra trạng thái tươi từ DB
exports.verifyToken = async (req, res, next) => {
    const token = req.headers['authorization'];

    if (!token) {
        return res.status(401).json({ error: 'Authentication required to perform this action' });
    }

    try {
        // Token thường gửi kèm chữ Bearer ở trước (VD: "Bearer asdfghjkl...")
        const tokenBody = token.startsWith('Bearer ') ? token.slice(7).trim() : (token.split(' ')[1] || token).trim();
        if (!tokenBody) {
            return res.status(401).json({ error: 'Authentication token is missing.' });
        }
        const decoded = jwt.verify(tokenBody, process.env.JWT_SECRET);
        
        // Kiểm tra trạng thái tươi từ CSDL: vô hiệu hóa ngay nếu tài khoản bị khóa hoặc xóa
        const [rows] = await db.query(
            'SELECT id, username, role, status, ban_reason, banned_at FROM users WHERE id = ?',
            [decoded.id]
        );
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Account no longer exists' });
        }

        const freshUser = rows[0];
        if (freshUser.status === 'banned') {
            return res.status(403).json(buildBannedPayload(freshUser));
        }

        // Gắn thông tin mới nhất vào req để các controller phía sau sử dụng
        req.user = {
            id: freshUser.id,
            username: freshUser.username,
            role: freshUser.role,
            status: freshUser.status
        };

        // Ghi nhận người dùng hoạt động (fire-and-forget, throttle 5 phút/người dùng)
        recordApiActivity(req.user);

        next();
    } catch (error) {
        return res.status(401).json({ error: 'Session is invalid or has expired' });
    }
};

// Middleware kiểm tra quyền Owner (Chủ sở hữu hệ thống)
exports.isOwner = (req, res, next) => {
    if (req.user && req.user.role === 'owner') {
        next();
    } else {
        res.status(403).json({ error: 'Only Owners can perform this action' });
    }
};

// Middleware kiểm tra quyền Admin hoặc Owner
exports.isAdminOrOwner = (req, res, next) => {
    if (req.user && (req.user.role === 'admin' || req.user.role === 'owner')) {
        next();
    } else {
        res.status(403).json({ error: 'Administrator permission is required for this action' });
    }
};

// Middleware kiểm tra quyền Staff, Admin hoặc Owner (dùng cho việc xem bảng)
exports.isStaffAdminOwner = (req, res, next) => {
    if (req.user && ['owner', 'admin', 'staff'].includes(req.user.role)) {
        next();
    } else {
        res.status(403).json({ error: 'You do not have permission to access the Admin Dashboard' });
    }
};

// Middleware kiểm tra quyền truy cập Feedback Center (Owner, Admin, Staff, Developer)
exports.isFeedbackStaff = (req, res, next) => {
    if (req.user && ['owner', 'admin', 'staff', 'developer'].includes(req.user.role)) {
        next();
    } else {
        res.status(403).json({ error: 'You do not have permission to access the Feedback Center' });
    }
};

// Middleware kiểm tra tài khoản không bị banned hoặc pending khi đăng bài / tương tác
exports.canWriteCommunity = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ error: 'Authentication required to perform this action' });
    }
    if (req.user.status === 'banned') {
        return res.status(403).json(buildBannedPayload(req.user));
    }
    if (req.user.status === 'pending') {
        return res.status(403).json({ error: 'Your account is pending approval' });
    }
    next();
};

// Middleware xác thực token không bắt buộc (Optional JWT Auth)
// Nếu request có gửi Bearer token thuộc tài khoản đã bị BANNED -> TUYỆT ĐỐI KHÔNG cho đi tiếp như khách, chặn 403 ACCOUNT_BANNED ngay lập tức!
exports.verifyOptionalToken = async (req, res, next) => {
    const token = req.headers['authorization'];
    req.user = null;

    if (!token) {
        return next();
    }

    let decoded = null;
    try {
        const tokenBody = token.startsWith('Bearer ') ? token.slice(7).trim() : (token.split(' ')[1] || token).trim();
        if (!tokenBody) return next();
        decoded = jwt.verify(tokenBody, process.env.JWT_SECRET);
    } catch (error) {
        // Token hết hạn hoặc không hợp lệ -> xử lý như khách
        req.user = null;
        return next();
    }

    try {
        const [rows] = await db.query(
            'SELECT id, username, role, status, ban_reason, banned_at FROM users WHERE id = ?',
            [decoded.id]
        );
        if (rows.length > 0) {
            const freshUser = rows[0];
            if (freshUser.status === 'banned') {
                return res.status(403).json(buildBannedPayload(freshUser));
            }
            req.user = {
                id: freshUser.id,
                username: freshUser.username,
                role: freshUser.role,
                status: freshUser.status
            };
        }
    } catch (dbError) {
        console.error('verifyOptionalToken DB error:', dbError);
        req.user = null;
    }
    return next();
};
