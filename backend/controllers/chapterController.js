/**
 * backend/controllers/chapterController.js
 * Learner API for the Chapter-based Learning Engine.
 *   GET  /api/chapters/:id                → full chapter page payload (+ my progress & recent test attempts)
 *   POST /api/chapters/:id/progress       → remember that I opened a module of this chapter
 *   GET  /api/chapters/:id/test-attempts  → my Chapter Test history
 *   POST /api/chapters/:id/test-attempts  → save a finished Chapter Test
 * The subject-level chapter list is embedded in GET /api/subjects/:identifier (field `chapterLearning`).
 */

const db = require('../config/db');
const { MODULES } = require('../utils/chapterItemSchema');
const {
  getChapterDetail,
  getUserProgressForChapters,
  canSeeChapter,
  getChapterTestSettings,
  mapAttemptRow
} = require('../services/chapterLearningService');

const MAX_TEST_QUESTIONS = 200;
const MAX_BREAKDOWN = 60;

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function recentAttempts(userId, chapterId, limit) {
  const [rows] = await db.query(
    'SELECT * FROM chapter_test_attempts WHERE user_id = ? AND chapter_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [userId, chapterId, limit]
  );
  return rows.map(mapAttemptRow);
}

exports.getChapter = async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid chapter id.' });
  try {
    const detail = await getChapterDetail(id, req.user);
    if (!detail) {
      return res.status(404).json({ error: 'Chapter not found or not published yet.' });
    }
    let myProgress = null;
    try {
      const progress = await getUserProgressForChapters(req.user.id, [id]);
      myProgress = Object.assign(
        { modules: [], lastModule: null, bestScore: null, passed: false, attempts: 0 },
        progress[id] || {},
        { recentAttempts: await recentAttempts(req.user.id, id, 5) }
      );
    } catch (progressErr) {
      console.warn('[ChapterController] progress unavailable:', progressErr.message);
    }
    res.json(Object.assign({ success: true }, detail, { myProgress }));
  } catch (err) {
    console.error('[ChapterController] getChapter failed:', err);
    res.status(500).json({ error: 'Failed to load chapter.' });
  }
};

exports.saveProgress = async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid chapter id.' });
  const moduleType = String((req.body && req.body.module) || '');
  if (!MODULES[moduleType]) return res.status(400).json({ error: 'Unknown module.' });
  try {
    if (!(await canSeeChapter(id, req.user))) return res.status(404).json({ error: 'Chapter not found.' });
    const [[row]] = await db.query('SELECT modules_json FROM chapter_progress WHERE user_id = ? AND chapter_id = ?', [req.user.id, id]);
    let modules = [];
    try {
      modules = row && row.modules_json ? JSON.parse(row.modules_json) : [];
    } catch (e) {
      modules = [];
    }
    if (!Array.isArray(modules)) modules = [];
    if (!modules.includes(moduleType)) modules.push(moduleType);
    modules = modules.filter((m) => MODULES[m]);
    await db.query(
      `INSERT INTO chapter_progress (user_id, chapter_id, modules_json, last_module, first_visited_at, last_visited_at)
       VALUES (?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE modules_json = VALUES(modules_json), last_module = VALUES(last_module), last_visited_at = NOW()`,
      [req.user.id, id, JSON.stringify(modules), moduleType]
    );
    res.json({ success: true, modules, lastModule: moduleType });
  } catch (err) {
    console.error('[ChapterController] saveProgress failed:', err);
    res.status(500).json({ error: 'Failed to save progress.' });
  }
};

exports.listTestAttempts = async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid chapter id.' });
  try {
    if (!(await canSeeChapter(id, req.user))) return res.status(404).json({ error: 'Chapter not found.' });
    res.json({ success: true, attempts: await recentAttempts(req.user.id, id, 20) });
  } catch (err) {
    console.error('[ChapterController] listTestAttempts failed:', err);
    res.status(500).json({ error: 'Failed to load test history.' });
  }
};

function cleanBreakdown(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_BREAKDOWN).map((b) => {
    const total = Math.max(0, Math.min(MAX_TEST_QUESTIONS, parseInt(b && b.total, 10) || 0));
    const correct = Math.max(0, Math.min(total, parseInt(b && b.correct, 10) || 0));
    return {
      key: String((b && b.key) || '').slice(0, 80),
      label: String((b && b.label) || '').slice(0, 200),
      kind: ['topic', 'quiz'].includes(b && b.kind) ? b.kind : 'topic',
      correct,
      total
    };
  }).filter((b) => b.total > 0);
}

exports.saveTestAttempt = async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid chapter id.' });
  const b = req.body || {};
  const total = parseInt(b.total, 10);
  const correct = parseInt(b.correct, 10);
  if (!Number.isInteger(total) || total < 1 || total > MAX_TEST_QUESTIONS) {
    return res.status(400).json({ error: `"total" must be between 1 and ${MAX_TEST_QUESTIONS}.` });
  }
  if (!Number.isInteger(correct) || correct < 0 || correct > total) {
    return res.status(400).json({ error: '"correct" must be between 0 and total.' });
  }
  const durationSec = Math.max(0, Math.min(6 * 3600, parseInt(b.durationSec, 10) || 0));
  try {
    if (!(await canSeeChapter(id, req.user))) return res.status(404).json({ error: 'Chapter not found.' });
    // Pass mark always comes from the server-side chapter settings
    const settings = await getChapterTestSettings(id);
    const scorePercent = Math.round((correct / total) * 10000) / 100;
    const passed = scorePercent >= settings.passPercent;
    const [r] = await db.query(
      `INSERT INTO chapter_test_attempts (user_id, chapter_id, total_questions, correct_count, score_percent, pass_percent, passed, duration_sec, breakdown_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, id, total, correct, scorePercent, settings.passPercent, passed ? 1 : 0, durationSec, JSON.stringify(cleanBreakdown(b.breakdown))]
    );
    const [[row]] = await db.query('SELECT * FROM chapter_test_attempts WHERE id = ?', [r.insertId]);
    res.status(201).json({ success: true, attempt: mapAttemptRow(row) });
  } catch (err) {
    console.error('[ChapterController] saveTestAttempt failed:', err);
    res.status(500).json({ error: 'Failed to save test result.' });
  }
};
