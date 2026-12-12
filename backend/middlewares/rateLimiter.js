// Rate limiter đơn giản trong bộ nhớ (không cần cài thêm package bên thứ ba)
function createRateLimiter(options = {}) {
    const windowMs = options.windowMs || 15 * 60 * 1000; // Mặc định 15 phút
    const maxAttempts = options.maxAttempts || 10; // Tối đa 10 lần
    const message = options.message || 'Too many requests. Please try again in 15 minutes.';

    const store = new Map();

    // Dọn dẹp định kỳ để tránh rò rỉ bộ nhớ
    const cleanupInterval = setInterval(() => {
        const now = Date.now();
        for (const [key, record] of store.entries()) {
            if (now - record.firstAttempt > windowMs) {
                store.delete(key);
            }
        }
    }, 5 * 60 * 1000);
    if (cleanupInterval.unref) cleanupInterval.unref();

    return (req, res, next) => {
        const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
        const rawIdentifier =
            (req.user && req.user.id ? `uid:${req.user.id}` : null) ||
            (req.body && (req.body.username || req.body.email));
        const identifier = rawIdentifier ? String(rawIdentifier).trim().toLowerCase() : 'anonymous';
        const key = `${ip}_${identifier}`;

        const now = Date.now();
        let record = store.get(key);

        if (!record || (now - record.firstAttempt > windowMs)) {
            record = { count: 1, firstAttempt: now };
            store.set(key, record);
            return next();
        }

        if (record.count >= maxAttempts) {
            const retryAfterSec = Math.ceil((record.firstAttempt + windowMs - now) / 1000);
            res.setHeader('Retry-After', retryAfterSec);
            return res.status(429).json({ error: message, retryAfter: retryAfterSec });
        }

        record.count++;
        next();
    };
}

module.exports = {
    authRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many sign-in or sign-up attempts. Please try again in 15 minutes.'
    }),
    registerOtpRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 5,
        message: 'Too many verification code requests. Please try again in 15 minutes.'
    }),
    registerVerifyRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many verification attempts. Please try again in 15 minutes.'
    }),
    forgotPasswordRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 5,
        message: 'Too many OTP requests. Please try again in 15 minutes.'
    }),
    verifyOtpRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many OTP verification attempts. Please try again in 15 minutes.'
    }),
    resetPasswordRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many password reset attempts. Please try again in 15 minutes.'
    }),
    changePasswordOtpRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 5,
        message: 'Too many verification code requests. Please try again in 15 minutes.'
    }),
    changePasswordSubmitRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many password change attempts. Please try again in 15 minutes.'
    }),
    activationOtpRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 5,
        message: 'Too many activation code requests. Please try again in 15 minutes.'
    }),
    activationCompleteRateLimiter: createRateLimiter({
        windowMs: 15 * 60 * 1000,
        maxAttempts: 10,
        message: 'Too many activation attempts. Please try again in 15 minutes.'
    }),
    searchRateLimiter: createRateLimiter({
        windowMs: 60 * 1000,
        maxAttempts: 120,
        message: 'Too many search requests. Please try again in a moment.'
    }),
    commentRateLimiter: createRateLimiter({
        windowMs: 5 * 60 * 1000,
        maxAttempts: 20,
        message: 'You are commenting too quickly. Please wait a few minutes and try again.'
    }),
    feedbackWriteRateLimiter: createRateLimiter({
        windowMs: 5 * 60 * 1000,
        maxAttempts: 40,
        message: 'Too many feedback requests. Please wait a moment and try again.'
    }),
    createRateLimiter
};
