/**
 * backend/services/chapterLearningService.js
 * Read-side of the Chapter-based Learning Engine (Phase 1).
 *
 * Visibility rules:
 *  - Members only receive rows with status = 'published'.
 *  - Staff / Admin / Owner also receive draft → approved rows (never archived), flagged with `status`,
 *    so they can preview content before it is published.
 */

const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { MODULES, normalizeTestSettings } = require('../utils/chapterItemSchema');

const JS_DIR = path.resolve(__dirname, '../../js');

const QUIZZES_INDEX_PATH = path.resolve(__dirname, '../data/quizzes-index.json');
const PREVIEW_STATUSES = ['draft', 'pending_review', 'approved', 'published'];
const HIDDEN_LECTURE_STATUSES = new Set(['draft', 'hidden', 'unpublished', 'deleted', 'archived']);

let quizCache = { mtime: -1, byId: new Map() };

function getQuizzesById() {
  try {
    const stat = fs.statSync(QUIZZES_INDEX_PATH);
    if (stat.mtimeMs !== quizCache.mtime) {
      const parsed = JSON.parse(fs.readFileSync(QUIZZES_INDEX_PATH, 'utf8'));
      const byId = new Map();
      for (const q of Array.isArray(parsed.quizzes) ? parsed.quizzes : []) {
        byId.set(Number(q.id), q);
      }
      quizCache = { mtime: stat.mtimeMs, byId };
    }
  } catch (err) {
    console.warn('[ChapterLearning] Unable to read quizzes-index.json:', err.message);
  }
  return quizCache.byId;
}

function isStaffOrHigher(user) {
  return Boolean(user && ['owner', 'admin', 'staff'].includes(String(user.role || '').toLowerCase()));
}

function visibleStatuses(user) {
  return isStaffOrHigher(user) ? PREVIEW_STATUSES : ['published'];
}

function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function mapChapterRow(row) {
  return {
    id: row.id,
    code: row.code,
    order: row.sort_order,
    titleEn: row.title_en,
    titleVi: row.title_vi,
    summary: row.summary || '',
    objectives: parseJsonSafe(row.objectives_json, []),
    status: row.status,
    updatedAt: row.updated_at || null
  };
}

function mapItemRow(row) {
  return {
    id: row.id,
    type: row.item_type,
    topicId: row.topic_id,
    order: row.sort_order,
    status: row.status,
    version: row.version,
    data: parseJsonSafe(row.payload, {}),
    source: {
      type: row.source_type,
      url: row.source_url || null,
      authorOrChannel: row.author_or_channel || null,
      license: row.license_note || null
    },
    updatedAt: row.updated_at || null
  };
}

function mapQuiz(quiz) {
  return {
    quizId: Number(quiz.id),
    practiceSubjectId: quiz.subjectId !== undefined && quiz.subjectId !== null ? Number(quiz.subjectId) : null,
    title: quiz.title,
    order: quiz.order,
    questionCount: Number(quiz.questionCount) || 0,
    durationMin: Number(quiz.durationMin) || 0,
    difficulty: quiz.difficulty || 'Medium'
  };
}

/** Static practice-bank file for a subject (e.g. /js/practice-data-mae101.js), loaded lazily by the Chapter Test. */
function quizBankScriptFor(courseCode) {
  const code = String(courseCode || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!code) return null;
  const file = `practice-data-${code}.js`;
  if (fs.existsSync(path.join(JS_DIR, file))) return `/js/${file}`;
  // Subjects without their own file (e.g. CSI106, PFP191) live in the shared practice bank
  return fs.existsSync(path.join(JS_DIR, 'practice-data.js')) ? '/js/practice-data.js' : null;
}

function mapAttemptRow(r) {
  return {
    id: r.id,
    chapterId: r.chapter_id,
    total: Number(r.total_questions),
    correct: Number(r.correct_count),
    scorePercent: Number(r.score_percent),
    passPercent: Number(r.pass_percent),
    passed: Boolean(Number(r.passed)),
    durationSec: Number(r.duration_sec),
    breakdown: parseJsonSafe(r.breakdown_json, []),
    createdAt: r.created_at
  };
}

/** Per-chapter progress of one user: { [chapterId]: { modules, lastModule, lastVisitedAt, bestScore, passed, attempts } } */
async function getUserProgressForChapters(userId, chapterIds) {
  const out = {};
  if (!userId || !chapterIds.length) return out;
  const [[progressRows], [attemptRows]] = await Promise.all([
    db.query('SELECT chapter_id, modules_json, last_module, last_visited_at FROM chapter_progress WHERE user_id = ? AND chapter_id IN (?)', [userId, chapterIds]),
    db.query(
      `SELECT chapter_id, COUNT(*) AS attempts, MAX(score_percent) AS best, MAX(passed) AS passed, MAX(created_at) AS last_at
       FROM chapter_test_attempts WHERE user_id = ? AND chapter_id IN (?) GROUP BY chapter_id`,
      [userId, chapterIds]
    )
  ]);
  const ensure = (id) => (out[id] = out[id] || { modules: [], lastModule: null, lastVisitedAt: null, bestScore: null, passed: false, attempts: 0, lastTestAt: null });
  for (const r of progressRows) {
    const p = ensure(r.chapter_id);
    p.modules = parseJsonSafe(r.modules_json, []);
    p.lastModule = r.last_module || null;
    p.lastVisitedAt = r.last_visited_at || null;
  }
  for (const r of attemptRows) {
    const p = ensure(r.chapter_id);
    p.bestScore = r.best === null ? null : Number(r.best);
    p.passed = Boolean(Number(r.passed));
    p.attempts = Number(r.attempts);
    p.lastTestAt = r.last_at || null;
  }
  return out;
}

/**
 * Subject-level profile. Returns null when the subject has no profile or it is switched off.
 */
async function getSubjectProfile(courseId) {
  if (!courseId) return null;
  const [rows] = await db.query(
    'SELECT course_id, enabled, overview_md, objectives_json, prerequisites_json, exam_info_md, exam_info_verified FROM subject_learning_profiles WHERE course_id = ? LIMIT 1',
    [courseId]
  );
  const row = rows[0];
  if (!row || !Number(row.enabled)) return null;
  return {
    enabled: true,
    overviewMd: row.overview_md || '',
    objectives: parseJsonSafe(row.objectives_json, []),
    prerequisites: parseJsonSafe(row.prerequisites_json, []),
    examInfoMd: Number(row.exam_info_verified) ? row.exam_info_md || '' : '',
    examInfoVerified: Boolean(Number(row.exam_info_verified))
  };
}

/**
 * Chapter list with per-chapter counts, used by Subject Overview / Chapters / Practice / Exam Prep.
 * Returns { enabled: false } if the subject has not opted in.
 */
async function getSubjectChapterLearning(courseId, user) {
  const profile = await getSubjectProfile(courseId);
  if (!profile) return { enabled: false };

  const statuses = visibleStatuses(user);
  const [chapterRows] = await db.query(
    `SELECT id, course_id, code, sort_order, title_en, title_vi, summary, objectives_json, status, updated_at
     FROM subject_chapters
     WHERE course_id = ? AND status IN (?)
     ORDER BY sort_order ASC, id ASC`,
    [courseId, statuses]
  );

  if (chapterRows.length === 0) {
    return { enabled: true, profile, chapters: [], formulas: [], canPreview: isStaffOrHigher(user) };
  }

  const chapterIds = chapterRows.map((c) => c.id);
  const [[topicRows], [itemCountRows], [quizMapRows], [moduleRows], [formulaRows]] = await Promise.all([
    db.query('SELECT chapter_id, COUNT(*) AS total FROM chapter_topics WHERE chapter_id IN (?) GROUP BY chapter_id', [chapterIds]),
    db.query(
      'SELECT chapter_id, item_type, COUNT(*) AS total FROM chapter_items WHERE chapter_id IN (?) AND status IN (?) GROUP BY chapter_id, item_type',
      [chapterIds, statuses]
    ),
    db.query('SELECT chapter_id, quiz_id, sort_order FROM chapter_quiz_map WHERE chapter_id IN (?) ORDER BY sort_order ASC', [chapterIds]),
    db.query('SELECT chapter_id, module_type, sort_order, enabled FROM chapter_modules WHERE chapter_id IN (?) ORDER BY sort_order ASC', [chapterIds]),
    db.query(
      `SELECT id, chapter_id, topic_id, item_type, sort_order, payload, source_type, source_url, author_or_channel, license_note, status, version, updated_at
       FROM chapter_items WHERE chapter_id IN (?) AND item_type = 'formula' AND status IN (?) ORDER BY chapter_id, sort_order, id`,
      [chapterIds, statuses]
    )
  ]);

  const quizzesById = getQuizzesById();
  const topicsByChapter = new Map(topicRows.map((r) => [r.chapter_id, Number(r.total)]));
  const itemsByChapter = new Map();
  for (const r of itemCountRows) {
    if (!itemsByChapter.has(r.chapter_id)) itemsByChapter.set(r.chapter_id, {});
    itemsByChapter.get(r.chapter_id)[r.item_type] = Number(r.total);
  }
  const quizzesByChapter = new Map();
  for (const r of quizMapRows) {
    const quiz = quizzesById.get(Number(r.quiz_id));
    if (!quiz) continue;
    if (!quizzesByChapter.has(r.chapter_id)) quizzesByChapter.set(r.chapter_id, []);
    quizzesByChapter.get(r.chapter_id).push(mapQuiz(quiz));
  }
  const modulesByChapter = new Map();
  for (const r of moduleRows) {
    if (!Number(r.enabled) || !MODULES[r.module_type]) continue;
    if (!modulesByChapter.has(r.chapter_id)) modulesByChapter.set(r.chapter_id, []);
    modulesByChapter.get(r.chapter_id).push(r.module_type);
  }

  const chapters = chapterRows.map((row) => {
    const counts = itemsByChapter.get(row.id) || {};
    const quizzes = quizzesByChapter.get(row.id) || [];
    const questionCount = quizzes.reduce((sum, q) => sum + q.questionCount, 0);
    const contentCount = Object.values(counts).reduce((a, b) => a + b, 0);
    return Object.assign(mapChapterRow(row), {
      modules: modulesByChapter.get(row.id) || [],
      counts: {
        topics: topicsByChapter.get(row.id) || 0,
        theory: counts.theory || 0,
        videos: counts.video || 0,
        vocabulary: counts.vocabulary || 0,
        formulas: counts.formula || 0,
        mistakes: counts.mistake || 0,
        examples: counts.example || 0,
        visuals: counts.visual || 0,
        codeItems: (counts.syntax || 0) + (counts.code_example || 0) + (counts.debug || 0) + (counts.predict || 0),
        challenges: counts.challenge || 0,
        quizzes: quizzes.length,
        questions: questionCount
      },
      contentState: contentCount > 0 ? 'ready' : quizzes.length > 0 ? 'practice_only' : 'empty',
      quizzes
    });
  });

  const chapterById = new Map(chapters.map((c) => [c.id, c]));
  const formulas = formulaRows.map((r) => {
    const ch = chapterById.get(r.chapter_id);
    return Object.assign(mapItemRow(r), {
      chapterId: r.chapter_id,
      chapterOrder: ch ? ch.order : null,
      chapterTitleEn: ch ? ch.titleEn : ''
    });
  });

  let progress = {};
  try {
    progress = await getUserProgressForChapters(user && user.id, chapterIds);
  } catch (err) {
    console.warn('[ChapterLearning] progress unavailable:', err.message);
  }

  return { enabled: true, profile, chapters, formulas, progress, canPreview: isStaffOrHigher(user) };
}

/**
 * Full chapter payload for the Chapter Learning page.
 * Returns null if the chapter does not exist or is not visible to this user.
 */
async function getChapterDetail(chapterId, user) {
  const statuses = visibleStatuses(user);
  const [chapterRows] = await db.query(
    `SELECT sc.id, sc.course_id, sc.code, sc.sort_order, sc.title_en, sc.title_vi, sc.summary, sc.objectives_json,
            sc.status, sc.updated_at, c.code AS course_code, c.title AS course_title, c.name AS course_name, c.status AS course_status
     FROM subject_chapters sc
     JOIN courses c ON c.id = sc.course_id
     WHERE sc.id = ? AND sc.status IN (?)
     LIMIT 1`,
    [chapterId, statuses]
  );
  const row = chapterRows[0];
  if (!row) return null;

  const profile = await getSubjectProfile(row.course_id);
  if (!profile) return null;

  const [[siblingRows], [topicRows], [moduleRows], [itemRows], [quizMapRows], [lectureRows]] = await Promise.all([
    db.query(
      'SELECT id, sort_order, title_en, title_vi, status FROM subject_chapters WHERE course_id = ? AND status IN (?) ORDER BY sort_order ASC, id ASC',
      [row.course_id, statuses]
    ),
    db.query('SELECT id, slug, sort_order, title_en, title_vi FROM chapter_topics WHERE chapter_id = ? ORDER BY sort_order ASC, id ASC', [row.id]),
    db.query('SELECT module_type, sort_order, enabled, settings_json FROM chapter_modules WHERE chapter_id = ? ORDER BY sort_order ASC', [row.id]),
    db.query(
      `SELECT id, chapter_id, topic_id, item_type, sort_order, payload, source_type, source_url, author_or_channel, license_note, status, version, updated_at
       FROM chapter_items WHERE chapter_id = ? AND status IN (?) ORDER BY sort_order ASC, id ASC`,
      [row.id, statuses]
    ),
    db.query('SELECT quiz_id FROM chapter_quiz_map WHERE chapter_id = ? ORDER BY sort_order ASC', [row.id]),
    // Existing LMS lectures are linked to a chapter by their chapter_order
    db.query(
      `SELECT id, title, duration_min, video_source, youtube_id, thumbnail_url, status
       FROM lectures WHERE course_id = ? AND chapter_order = ? ORDER BY id ASC`,
      [row.course_id, row.sort_order]
    )
  ]);

  const chapters = siblingRows.map((s) => ({
    id: s.id,
    order: s.sort_order,
    titleEn: s.title_en,
    titleVi: s.title_vi,
    status: s.status
  }));
  const idx = chapters.findIndex((c) => c.id === row.id);

  const items = itemRows.map(mapItemRow);
  const byType = (type) => items.filter((i) => i.type === type);

  const quizzesById = getQuizzesById();
  const quizzes = quizMapRows.map((r) => quizzesById.get(Number(r.quiz_id))).filter(Boolean).map(mapQuiz);

  const canPreview = isStaffOrHigher(user);
  const lectures = lectureRows
    .filter((l) => canPreview || !HIDDEN_LECTURE_STATUSES.has(String(l.status || 'active').toLowerCase()))
    .filter((l) => String(l.status || '').toLowerCase() !== 'deleted')
    .map((l) => ({
      id: l.id,
      title: l.title,
      durationMin: Number(l.duration_min) || 0,
      youtubeId: l.youtube_id || null,
      thumbnailUrl:
        l.thumbnail_url || (l.youtube_id ? `https://i.ytimg.com/vi/${encodeURIComponent(l.youtube_id)}/hqdefault.jpg` : null),
      watchUrl: `/pages/lectures/lecture.html?id=${encodeURIComponent(l.id)}`
    }));

  const content = {
    theory: byType('theory'),
    videos: byType('video'),
    lectures,
    vocabulary: byType('vocabulary'),
    formulas: byType('formula'),
    mistakes: byType('mistake'),
    examples: byType('example'),
    questions: byType('question'),
    references: byType('reference'),
    visuals: byType('visual'),
    syntax: byType('syntax'),
    codeExamples: byType('code_example'),
    debugging: byType('debug'),
    predictions: byType('predict'),
    challenges: byType('challenge'),
    quizzes
  };

  const testRow = moduleRows.find((m) => m.module_type === 'chapter_test');
  const testSettings = normalizeTestSettings(parseJsonSafe(testRow && testRow.settings_json, {}));
  const bankQuestionCount = testSettings.useQuizBank ? quizzes.reduce((sum, q) => sum + q.questionCount, 0) : 0;
  const chapterTest = {
    settings: testSettings,
    questionCount: content.questions.length,
    bankQuestionCount,
    poolSize: content.questions.length + bankQuestionCount,
    quizBankScript: testSettings.useQuizBank && quizzes.length ? quizBankScriptFor(row.course_code) : null
  };

  const countForModule = {
    theory: content.theory.length,
    videos: content.videos.length + content.lectures.length,
    vocabulary: content.vocabulary.length,
    cheatsheet: content.formulas.length,
    quick_reference: content.references.length + content.formulas.length,
    visual: content.visuals.length,
    converter: 0,
    syntax: content.syntax.length,
    code_examples: content.codeExamples.length,
    debugging: content.debugging.length,
    predict_output: content.predictions.length,
    challenges: content.challenges.length,
    mistakes: content.mistakes.length,
    examples: content.examples.length,
    practice: quizzes.length,
    chapter_test: chapterTest.poolSize
  };

  const modules = moduleRows
    .filter((m) => Number(m.enabled) && MODULES[m.module_type])
    .map((m) => ({
      type: m.module_type,
      labelEn: MODULES[m.module_type].labelEn,
      labelVi: MODULES[m.module_type].labelVi,
      count: countForModule[m.module_type] || 0
    }));

  return {
    subject: {
      code: row.course_code,
      name: row.course_title || row.course_name,
      courseId: row.course_id
    },
    chapter: mapChapterRow(row),
    nav: {
      prev: idx > 0 ? chapters[idx - 1] : null,
      next: idx >= 0 && idx < chapters.length - 1 ? chapters[idx + 1] : null
    },
    chapters,
    topics: topicRows.map((t) => ({ id: t.id, slug: t.slug, order: t.sort_order, titleEn: t.title_en, titleVi: t.title_vi })),
    modules,
    content,
    chapterTest,
    canPreview
  };
}

/** Same visibility rule as getChapterDetail, without loading the content. */
async function canSeeChapter(chapterId, user) {
  const [rows] = await db.query(
    `SELECT sc.id, sc.course_id FROM subject_chapters sc
     JOIN subject_learning_profiles p ON p.course_id = sc.course_id AND p.enabled = 1
     WHERE sc.id = ? AND sc.status IN (?) LIMIT 1`,
    [chapterId, visibleStatuses(user)]
  );
  return rows[0] || null;
}

async function getChapterTestSettings(chapterId) {
  const [rows] = await db.query("SELECT settings_json FROM chapter_modules WHERE chapter_id = ? AND module_type = 'chapter_test' LIMIT 1", [chapterId]);
  return normalizeTestSettings(parseJsonSafe(rows[0] && rows[0].settings_json, {}));
}

module.exports = {
  getSubjectChapterLearning,
  getChapterDetail,
  getUserProgressForChapters,
  canSeeChapter,
  getChapterTestSettings,
  mapAttemptRow,
  isStaffOrHigher
};
