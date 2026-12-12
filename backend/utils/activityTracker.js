const db = require('../config/db');

// In-memory throttle map: tracks { ts, date } per userId (max 1 API write per 5 minutes per day)
const throttleMap = new Map();
const THROTTLE_MS = 5 * 60 * 1000; // 5 minutes
const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

// Periodic cleanup every 30 minutes to prevent memory leaks
setInterval(() => {
  const now = Date.now();
  for (const [userId, entry] of throttleMap.entries()) {
    const lastTime = typeof entry === 'number' ? entry : (entry && entry.ts ? entry.ts : 0);
    if (now - lastTime > THROTTLE_MS * 2) {
      throttleMap.delete(userId);
    }
  }
}, 30 * 60 * 1000).unref();

/**
 * Returns the current date string (YYYY-MM-DD) in Vietnam timezone (Asia/Ho_Chi_Minh, UTC+7).
 * Prevents midnight–07:00 date drift when the server or MySQL session runs in UTC.
 */
function getVietnamDateString(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VIETNAM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Idempotently records daily activity for a user on the current Vietnam date (UTC+7).
 * Returns the recorded YYYY-MM-DD date string.
 */
async function trackDailyActivity(userId) {
  if (!userId) return getVietnamDateString();
  const vnDate = getVietnamDateString();

  await db.query(`
    INSERT INTO user_activity_daily (user_id, activity_date, first_seen_at, last_seen_at, hits)
    VALUES (?, ?, NOW(), NOW(), 1)
    ON DUPLICATE KEY UPDATE
      last_seen_at = NOW(),
      hits = hits + 1
  `, [userId, vnDate]);

  throttleMap.set(Number(userId), { ts: Date.now(), date: vnDate });
  return vnDate;
}

/**
 * Records login activity (authController.login):
 * Updates users.last_login_at and upserts today's UTC+7 row in user_activity_daily.
 */
async function recordLogin(userId) {
  if (!userId) return;
  try {
    await db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [userId]);
    await trackDailyActivity(userId);
  } catch (error) {
    // Never interrupt primary login flow due to tracking errors
    console.error('Error in recordLogin (non-fatal):', error.message);
  }
}

/**
 * Records authenticated API activity (fire-and-forget inside verifyToken).
 * Tracks active accounts only, throttled to once per 5 minutes within the same UTC+7 day.
 */
function recordApiActivity(user) {
  if (!user || !user.id) return;
  if (user.status !== 'active') return;

  const userId = Number(user.id);
  const now = Date.now();
  const vnDate = getVietnamDateString();
  const last = throttleMap.get(userId);

  if (last && last.date === vnDate && (now - last.ts) < THROTTLE_MS) {
    return;
  }

  // Set throttle immediately to prevent concurrent duplicate writes
  throttleMap.set(userId, { ts: now, date: vnDate });

  setImmediate(async () => {
    try {
      await db.query(`
        INSERT INTO user_activity_daily (user_id, activity_date, first_seen_at, last_seen_at, hits)
        VALUES (?, ?, NOW(), NOW(), 1)
        ON DUPLICATE KEY UPDATE
          last_seen_at = NOW(),
          hits = hits + 1
      `, [userId, vnDate]);
    } catch (err) {
      console.error('Error in recordApiActivity (non-fatal):', err.message);
    }
  });
}

module.exports = {
  getVietnamDateString,
  trackDailyActivity,
  recordLogin,
  recordApiActivity,
  throttleMap,
  THROTTLE_MS
};
