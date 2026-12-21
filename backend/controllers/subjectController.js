/**
 * backend/controllers/subjectController.js
 * Unified Subject Center API for 9.5 AI CLUB.
 *
 * Key design principles:
 * - Zero hardcoded subject lists or invented names.
 * - Automatically derives subjects from existing quiz records using GROUP BY normalized_subject_code
 *   (from backend/data/quizzes-index.json, refreshed automatically via file mtime) reconciled with
 *   MySQL `courses`, `lectures`, `lecture_resources`, `resources`, `user_favorites`, and `resource_favorites`.
 * - Enforces publication visibility (unpublished/draft/hidden courses & lectures excluded from students).
 * - Deduplicates chapter counts, quiz question counts, and related resources cleanly.
 */

const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { removeVietnameseAccents } = require('../utils/vietnamese');
const {
  ICON_PRESETS,
  getCanonicalSubject,
  normalizeIconKey
} = require('../config/subjectPresets');
const { getSubjectChapterLearning } = require('../services/chapterLearningService');

const QUIZZES_INDEX_PATH = path.resolve(__dirname, '../data/quizzes-index.json');
let cachedQuizzesIndex = { generatedAt: null, subjects: [], quizzes: [] };
let lastQuizzesMtime = -1;

const UNPUBLISHED_COURSE_STATUSES = new Set([
  'draft',
  'hidden',
  'unpublished',
  'inactive',
  'archived',
  'deleted'
]);

const UNPUBLISHED_LECTURE_STATUSES = new Set([
  'draft',
  'hidden',
  'unpublished',
  'deleted',
  'archived'
]);

function getQuizzesIndex() {
  try {
    if (fs.existsSync(QUIZZES_INDEX_PATH)) {
      const stats = fs.statSync(QUIZZES_INDEX_PATH);
      if (stats.mtimeMs !== lastQuizzesMtime) {
        const raw = fs.readFileSync(QUIZZES_INDEX_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        cachedQuizzesIndex = {
          generatedAt: parsed.generatedAt || null,
          subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
          quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : []
        };
        lastQuizzesMtime = stats.mtimeMs;
      }
    } else {
      cachedQuizzesIndex = { generatedAt: null, subjects: [], quizzes: [] };
      lastQuizzesMtime = -1;
    }
  } catch (err) {
    console.error('[SubjectController] Failed reading quizzes-index.json:', err.message);
  }
  return cachedQuizzesIndex;
}

function isStaffOrHigher(user) {
  return Boolean(user && ['owner', 'admin', 'staff'].includes(String(user.role || '').toLowerCase()));
}

function isCourseVisible(course, includeUnpublished) {
  if (!course) return true;
  const st = String(course.status || 'active').trim().toLowerCase();
  if (st === 'deleted') return false;
  if (!includeUnpublished && UNPUBLISHED_COURSE_STATUSES.has(st)) {
    return false;
  }
  return true;
}

function isLectureVisible(lecture, includeUnpublished) {
  if (!lecture) return false;
  const st = String(lecture.status || 'active').trim().toLowerCase();
  if (st === 'deleted') return false;
  if (!includeUnpublished && UNPUBLISHED_LECTURE_STATUSES.has(st)) {
    return false;
  }
  return true;
}

function normalizeCode(code) {
  return String(code || '').trim().replace(/\s+/g, '').toUpperCase();
}

function normalizeText(text) {
  return removeVietnameseAccents(String(text || '').trim().toLowerCase()).replace(/\s+/g, ' ');
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatSizeLabel(bytes) {
  const num = Number(bytes);
  if (!num || isNaN(num) || num <= 0) return '0 KB';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function inferExtensionFromUrlOrType(url, fallbackType) {
  if (url && typeof url === 'string') {
    const clean = url.split('?')[0].split('#')[0];
    const ext = path.extname(clean).replace('.', '').toUpperCase();
    if (ext && ext.length <= 8) return ext;
  }
  if (fallbackType) {
    return String(fallbackType).trim().toUpperCase().slice(0, 8);
  }
  return 'FILE';
}

function isSafeExternalOrRelativeUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === '#') return false;
  if (trimmed.startsWith('/')) return true;
  return /^https?:\/\//i.test(trimmed);
}

/**
 * Determine whether a row from `resources` belongs to a given subject.
 * Matches exact subject code/title/name, or standalone code token in subject/title/original_name.
 */
function resourceMatchesSubject(resource, subjectMeta) {
  if (!resource || !subjectMeta) return false;
  const codeUpper = normalizeCode(subjectMeta.code);
  const resSubjectNorm = normalizeText(resource.subject);
  const candidateNames = new Set(
    [subjectMeta.code, subjectMeta.name, subjectMeta.courseTitle, subjectMeta.quizSubjectName]
      .filter(Boolean)
      .map(normalizeText)
  );

  if (resSubjectNorm && candidateNames.has(resSubjectNorm)) {
    return true;
  }

  if (codeUpper.length >= 3) {
    const tokenRegex = new RegExp(`(^|[^A-Z0-9])${escapeRegExp(codeUpper)}([^A-Z0-9]|$)`, 'i');
    if (
      tokenRegex.test(String(resource.subject || '')) ||
      tokenRegex.test(String(resource.title || '')) ||
      tokenRegex.test(String(resource.original_name || ''))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * GROUP BY normalized_subject_code across existing quizzes (and quiz subject metadata).
 * Any quiz carrying a new `subjectCode` (even without an entry in `subjects[]` or MySQL `courses`)
 * automatically generates a grouped subject entry.
 */
function groupQuizzesBySubjectCode(quizzesIndex) {
  const subjectMetaById = new Map();
  const subjectMetaByCode = new Map();

  for (const ps of quizzesIndex.subjects || []) {
    if (ps && ps.id !== undefined && ps.id !== null) {
      subjectMetaById.set(Number(ps.id), ps);
    }
    const ck = normalizeCode(ps && (ps.code || ps.title));
    if (ck) {
      subjectMetaByCode.set(ck, ps);
    }
  }

  const groups = new Map();

  function ensureGroup(rawCode, fallbackName, fallbackSubjectId, fallbackIcon) {
    const codeKey = normalizeCode(rawCode);
    if (!codeKey) return null;
    if (!groups.has(codeKey)) {
      const meta = subjectMetaByCode.get(codeKey) || (fallbackSubjectId ? subjectMetaById.get(Number(fallbackSubjectId)) : null);
      groups.set(codeKey, {
        code: String(rawCode).trim(),
        codeKey,
        practiceSubjectId: meta ? Number(meta.id) : (fallbackSubjectId ? Number(fallbackSubjectId) : null),
        quizSubjectName: String((meta && meta.name) || fallbackName || '').trim(),
        icon: String((meta && meta.icon) || fallbackIcon || '').trim(),
        quizzes: [],
        seenQuizIds: new Set()
      });
    } else {
      const g = groups.get(codeKey);
      if (!g.quizSubjectName && fallbackName) g.quizSubjectName = String(fallbackName).trim();
      if (!g.practiceSubjectId && fallbackSubjectId) g.practiceSubjectId = Number(fallbackSubjectId);
      if (!g.icon && fallbackIcon) g.icon = String(fallbackIcon).trim();
    }
    return groups.get(codeKey);
  }

  // Primary automatic grouping from quiz records (GROUP BY normalized_subject_code)
  for (const q of quizzesIndex.quizzes || []) {
    if (!q) continue;
    const subMeta = q.subjectId !== undefined && q.subjectId !== null ? subjectMetaById.get(Number(q.subjectId)) : null;
    const rawCode = String(q.subjectCode || (subMeta && (subMeta.code || subMeta.title)) || '').trim();
    if (!rawCode) continue;

    // Exclude explicitly deleted/unpublished quiz records if status exists on quiz
    const qStatus = String(q.status || 'active').trim().toLowerCase();
    if (UNPUBLISHED_COURSE_STATUSES.has(qStatus)) continue;

    const grp = ensureGroup(
      rawCode,
      q.subjectName || (subMeta && subMeta.name) || '',
      q.subjectId || (subMeta && subMeta.id) || null,
      q.icon || (subMeta && subMeta.icon) || ''
    );
    if (!grp) continue;

    // Avoid counting duplicate quiz IDs in the same group
    const quizUniqueKey = q.id !== undefined && q.id !== null ? `id:${q.id}` : `title:${q.order || 0}:${q.title || ''}`;
    if (grp.seenQuizIds.has(quizUniqueKey)) continue;
    grp.seenQuizIds.add(quizUniqueKey);

    grp.quizzes.push({
      id: q.id,
      subjectId: q.subjectId || grp.practiceSubjectId,
      subjectCode: grp.code,
      title: q.title || `Chapter ${q.order || grp.quizzes.length + 1}`,
      order: Number(q.order) || grp.quizzes.length + 1,
      questionCount: Math.max(0, Number(q.questionCount) || 0),
      durationMin: Number(q.durationMin) || Math.max(5, Math.round((Number(q.questionCount) || 0) * 1.5)),
      difficulty: q.difficulty || 'Medium'
    });
  }

  // Also ensure declared practice subjects with 0 quizzes yet are not lost
  for (const ps of quizzesIndex.subjects || []) {
    if (!ps) continue;
    const rawCode = String(ps.code || ps.title || '').trim();
    if (!rawCode) continue;
    ensureGroup(rawCode, ps.name || '', ps.id || null, ps.icon || '');
  }

  // Sort quizzes inside each group by chapter order
  for (const grp of groups.values()) {
    grp.quizzes.sort((a, b) => (a.order - b.order) || (Number(a.id || 0) - Number(b.id || 0)));
  }

  return groups;
}

/**
 * Resolve subject metadata using Section 7.3 priority:
 * 1. Existing MySQL `courses` record
 * 2. Quiz record / quiz subject metadata
 * 3. Related resource metadata (if descriptive)
 * 4. Neutral fallback using subject code (never inventing fake subject names)
 */
function resolveSubjectMetadata(codeKey, course, quizGroup, matchedResources) {
  const canonicalCode = String(
    (course && (course.code || course.name)) ||
    (quizGroup && quizGroup.code) ||
    codeKey
  ).trim();

  // Priority 1: MySQL courses record
  let displayName = '';
  if (course) {
    if (course.title && normalizeCode(course.title) !== codeKey) {
      displayName = course.title.trim();
    } else if (course.name && normalizeCode(course.name) !== codeKey) {
      displayName = course.name.trim();
    }
  }

  // Priority 2: Quiz metadata
  if (!displayName && quizGroup && quizGroup.quizSubjectName && normalizeCode(quizGroup.quizSubjectName) !== codeKey) {
    displayName = quizGroup.quizSubjectName.trim();
  }

  // Priority 3: Related resource subject label (only if more descriptive than raw code)
  if (!displayName && Array.isArray(matchedResources)) {
    for (const r of matchedResources) {
      const s = String(r.subject || '').trim();
      if (s && normalizeCode(s) !== codeKey && s.toLowerCase() !== 'chung' && s.toLowerCase() !== 'general') {
        displayName = s;
        break;
      }
    }
  }

  // Priority 4: Neutral fallback
  const hasResolvedName = Boolean(displayName);
  if (!displayName) {
    displayName = canonicalCode;
  }

  const description = String(
    (course && course.description) ||
    (hasResolvedName
      ? `Explore video lectures, chapter-based practice quizzes, and learning documents for ${displayName} (${canonicalCode}).`
      : `Academic subject ${canonicalCode} — video lectures, chapter practice quizzes, and learning resources.`)
  ).trim();

  const canonical = getCanonicalSubject(codeKey);
  const rawIcon = (course && course.icon) || (quizGroup && quizGroup.icon) || '';
  const icon = normalizeIconKey(rawIcon, codeKey);
  const iconPreset = ICON_PRESETS[icon] || ICON_PRESETS.book;

  const gradientFrom =
    (course && course.gradient_from && String(course.gradient_from).trim()) ||
    (canonical && canonical.gradient_from) ||
    '#dbeafe';
  const gradientTo =
    (course && course.gradient_to && String(course.gradient_to).trim()) ||
    (canonical && canonical.gradient_to) ||
    '#bfdbfe';

  return {
    code: canonicalCode,
    name: displayName,
    hasResolvedName,
    term: String((course && course.term) || (canonical && canonical.term) || 'Term 2').trim(),
    description,
    icon,
    iconSrc: iconPreset.src,
    iconFilter: iconPreset.filter || 'none',
    gradientFrom,
    gradientTo
  };
}

/**
 * Build unified subject records by reconciling grouped quizzes + MySQL `courses`.
 */
function buildUnifiedSubjects({
  courses,
  lectures,
  libraryResources,
  lectureResources,
  quizzesIndex,
  favCourseIds,
  favPracticeIds,
  includeUnpublished
}) {
  const quizGroupsByCode = groupQuizzesBySubjectCode(quizzesIndex);

  const courseByCode = new Map();
  const hiddenCodes = new Set();

  for (const course of courses || []) {
    const codeKey = normalizeCode(course.code || course.name);
    if (!codeKey) continue;
    if (!isCourseVisible(course, includeUnpublished)) {
      hiddenCodes.add(codeKey);
      continue;
    }
    courseByCode.set(codeKey, course);
  }

  // Group visible lectures by course_id
  const visibleLecturesByCourseId = new Map();
  const visibleLectureIds = new Set();
  for (const lec of lectures || []) {
    if (!isLectureVisible(lec, includeUnpublished)) continue;
    visibleLectureIds.add(lec.id);
    if (!visibleLecturesByCourseId.has(lec.course_id)) {
      visibleLecturesByCourseId.set(lec.course_id, []);
    }
    visibleLecturesByCourseId.get(lec.course_id).push(lec);
  }

  // Group lecture_resources by course_id (only visible lectures with safe non-placeholder URLs)
  const lectureResourcesByCourseId = new Map();
  for (const lr of lectureResources || []) {
    if (!visibleLectureIds.has(lr.lecture_id)) continue;
    if (!isSafeExternalOrRelativeUrl(lr.url)) continue;
    if (!lectureResourcesByCourseId.has(lr.course_id)) {
      lectureResourcesByCourseId.set(lr.course_id, []);
    }
    lectureResourcesByCourseId.get(lr.course_id).push(lr);
  }

  // Union of distinct normalized subject codes from Quizzes (primary) + visible Courses
  const allCodeKeys = new Set();
  for (const ck of quizGroupsByCode.keys()) {
    if (!hiddenCodes.has(ck)) allCodeKeys.add(ck);
  }
  for (const ck of courseByCode.keys()) {
    if (!hiddenCodes.has(ck)) allCodeKeys.add(ck);
  }

  const subjects = [];

  for (const codeKey of allCodeKeys) {
    const course = courseByCode.get(codeKey) || null;
    const quizGroup = quizGroupsByCode.get(codeKey) || null;
    const practiceQuizzes = quizGroup ? quizGroup.quizzes : [];
    const courseLectures = course ? (visibleLecturesByCourseId.get(course.id) || []) : [];

    // Pre-match library resources using initial identity
    const preliminaryMeta = {
      code: (course && course.code) || (quizGroup && quizGroup.code) || codeKey,
      name: (course && (course.title || course.name)) || (quizGroup && quizGroup.quizSubjectName) || codeKey,
      courseTitle: course ? (course.title || '') : '',
      quizSubjectName: quizGroup ? (quizGroup.quizSubjectName || '') : ''
    };

    const matchedLibResources = [];
    const seenLibIds = new Set();
    for (const r of libraryResources || []) {
      if (seenLibIds.has(r.id)) continue;
      if (resourceMatchesSubject(r, preliminaryMeta)) {
        seenLibIds.add(r.id);
        matchedLibResources.push(r);
      }
    }

    const meta = resolveSubjectMetadata(codeKey, course, quizGroup, matchedLibResources);

    // Distinct chapter counts (deduplicated)
    const lectureChapterSet = new Set();
    let latestTs = course && course.created_at ? new Date(course.created_at).getTime() : 0;
    if (!latestTs && quizzesIndex.generatedAt) {
      latestTs = new Date(quizzesIndex.generatedAt).getTime() || 0;
    }

    for (const lec of courseLectures) {
      lectureChapterSet.add(Math.max(1, parseInt(lec.chapter_order, 10) || 1));
      if (lec.created_at) {
        const ts = new Date(lec.created_at).getTime();
        if (ts > latestTs) latestTs = ts;
      }
    }

    const practiceChapterSet = new Set();
    let questionCount = 0;
    for (const q of practiceQuizzes) {
      practiceChapterSet.add(q.order || q.id);
      questionCount += Number(q.questionCount) || 0;
    }

    const unifiedChapterSet = new Set([...lectureChapterSet, ...practiceChapterSet]);

    // Deduplicated lecture resources
    const courseLecRes = course ? (lectureResourcesByCourseId.get(course.id) || []) : [];
    const seenLecResKeys = new Set();
    let uniqueLecResCount = 0;
    for (const lr of courseLecRes) {
      const key = `${normalizeText(lr.title)}|${String(lr.url || '').trim()}`;
      if (!seenLecResKeys.has(key)) {
        seenLecResKeys.add(key);
        uniqueLecResCount++;
      }
    }

    for (const r of matchedLibResources) {
      const ts = new Date(r.updated_at || r.created_at || 0).getTime();
      if (ts > latestTs) latestTs = ts;
    }

    const courseId = course ? course.id : null;
    const practiceSubjectId = quizGroup ? quizGroup.practiceSubjectId : null;

    const favoritedByMe = Boolean(
      (courseId && favCourseIds.has(Number(courseId))) ||
      (practiceSubjectId && favPracticeIds.has(Number(practiceSubjectId)))
    );

    const favoriteTarget = courseId
      ? { type: 'lecture_course', id: Number(courseId) }
      : practiceSubjectId
        ? { type: 'practice_subject', id: Number(practiceSubjectId) }
        : null;

    subjects.push({
      id: meta.code,
      code: meta.code,
      name: meta.name,
      hasResolvedName: meta.hasResolvedName,
      term: meta.term,
      description: meta.description,
      icon: meta.icon,
      iconSrc: meta.iconSrc,
      iconFilter: meta.iconFilter,
      gradientFrom: meta.gradientFrom,
      gradientTo: meta.gradientTo,
      courseId,
      practiceSubjectId,
      lectureCount: courseLectures.length,
      lectureChapterCount: lectureChapterSet.size,
      practiceChapterCount: practiceChapterSet.size,
      chapterCount: unifiedChapterSet.size,
      questionCount,
      resourceCount: matchedLibResources.length + uniqueLecResCount,
      lectureIds: courseLectures.map((l) => l.id),
      practiceQuizIds: practiceQuizzes.map((q) => q.id),
      favoritedByMe,
      favoriteTarget,
      updatedAt: latestTs ? new Date(latestTs).toISOString() : null
    });
  }

  return subjects;
}

/**
 * GET /api/subjects
 * Query params:
 *  - q: search by subject name or subject code
 *  - term: optional category/term filter
 *  - sort: 'featured' (default: courses with lectures/questions first, then alpha) | 'alpha' | 'updated' | 'questions' | 'lectures'
 */
exports.getAllSubjects = async (req, res) => {
  try {
    const userId = req.user.id;
    const includeUnpublished = isStaffOrHigher(req.user) && String(req.query.preview || '') === '1';
    const rawQ = String(req.query.q || '').trim();
    const rawTerm = String(req.query.term || 'all').trim();
    const rawSort = String(req.query.sort || 'featured').trim().toLowerCase();

    const quizzesIndex = getQuizzesIndex();

    const [
      [courses],
      [lectures],
      [libraryResources],
      [lectureResources],
      [favRows]
    ] = await Promise.all([
      db.query(
        'SELECT id, code, name, title, term, description, icon, gradient_from, gradient_to, status, created_at FROM courses ORDER BY id ASC'
      ),
      db.query(
        'SELECT id, course_id, chapter_order, status, created_at FROM lectures ORDER BY chapter_order ASC, id ASC'
      ),
      db.query(
        'SELECT id, title, subject, original_name, created_at, updated_at FROM resources'
      ),
      db.query(
        'SELECT lr.id, lr.lecture_id, lr.title, lr.url, l.course_id FROM lecture_resources lr JOIN lectures l ON l.id = lr.lecture_id'
      ),
      db.query(
        "SELECT item_type, item_id FROM user_favorites WHERE user_id = ? AND item_type IN ('lecture_course', 'practice_subject')",
        [userId]
      )
    ]);

    const favCourseIds = new Set();
    const favPracticeIds = new Set();
    for (const row of favRows) {
      if (row.item_type === 'lecture_course') favCourseIds.add(Number(row.item_id));
      if (row.item_type === 'practice_subject') favPracticeIds.add(Number(row.item_id));
    }

    const allSubjects = buildUnifiedSubjects({
      courses,
      lectures,
      libraryResources,
      lectureResources,
      quizzesIndex,
      favCourseIds,
      favPracticeIds,
      includeUnpublished
    });

    const termsSet = new Set();
    for (const s of allSubjects) {
      if (s.term) termsSet.add(s.term);
    }
    const availableTerms = Array.from(termsSet).sort((a, b) => a.localeCompare(b));

    let filtered = allSubjects;

    if (rawTerm && rawTerm.toLowerCase() !== 'all') {
      const termNorm = normalizeText(rawTerm);
      filtered = filtered.filter((s) => normalizeText(s.term) === termNorm);
    }

    if (rawQ) {
      const qNorm = normalizeText(rawQ);
      const qCode = normalizeCode(rawQ);
      filtered = filtered.filter((s) => {
        return (
          normalizeCode(s.code).includes(qCode) ||
          normalizeText(s.name).includes(qNorm) ||
          normalizeText(s.description).includes(qNorm)
        );
      });
    }

    filtered.sort((a, b) => {
      if (rawSort === 'alpha') {
        return a.name.localeCompare(b.name);
      }
      if (rawSort === 'updated') {
        const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return a.name.localeCompare(b.name);
      }
      if (rawSort === 'questions') {
        if (b.questionCount !== a.questionCount) return b.questionCount - a.questionCount;
        return a.name.localeCompare(b.name);
      }
      if (rawSort === 'lectures') {
        if (b.lectureCount !== a.lectureCount) return b.lectureCount - a.lectureCount;
        return b.questionCount - a.questionCount;
      }
      // Default ('featured'): subjects with active video lectures first, then higher practice volume, then A-Z
      if (b.lectureCount !== a.lectureCount) return b.lectureCount - a.lectureCount;
      if (b.questionCount !== a.questionCount) return b.questionCount - a.questionCount;
      return a.name.localeCompare(b.name);
    });

    res.json({
      success: true,
      total: filtered.length,
      totalAll: allSubjects.length,
      terms: availableTerms,
      subjects: filtered
    });
  } catch (err) {
    console.error('[SubjectController] Error in getAllSubjects:', err);
    res.status(500).json({ error: 'Failed to load subjects from database.' });
  }
};

/**
 * GET /api/subjects/:identifier
 * Supports normalized subject code (e.g. CEA201, NEW201), numeric courseId, or practice-{id}.
 */
exports.getSubjectDetail = async (req, res) => {
  try {
    const userId = req.user.id;
    const includeUnpublished = isStaffOrHigher(req.user) && String(req.query.preview || '') === '1';
    const rawId = String(req.params.identifier || '').trim();

    if (!rawId || rawId.length > 80 || !/^[A-Za-z0-9 _-]+$/.test(rawId)) {
      return res.status(400).json({ error: 'Invalid subject identifier.' });
    }

    const quizzesIndex = getQuizzesIndex();
    const quizGroupsByCode = groupQuizzesBySubjectCode(quizzesIndex);

    // 1. Resolve matching MySQL course (by numeric ID or normalized code)
    let matchedCourse = null;
    if (/^\d+$/.test(rawId)) {
      const [rows] = await db.query(
        'SELECT id, code, name, title, term, description, icon, gradient_from, gradient_to, status, created_at FROM courses WHERE id = ? LIMIT 1',
        [Number(rawId)]
      );
      matchedCourse = rows[0] || null;
    }

    if (!matchedCourse) {
      const [rows] = await db.query(
        'SELECT id, code, name, title, term, description, icon, gradient_from, gradient_to, status, created_at FROM courses WHERE UPPER(TRIM(code)) = ? LIMIT 1',
        [normalizeCode(rawId)]
      );
      matchedCourse = rows[0] || null;
    }

    // 2. Resolve matching grouped quiz subject
    const lookupCodeKey = matchedCourse ? normalizeCode(matchedCourse.code) : normalizeCode(rawId);
    let matchedQuizGroup = quizGroupsByCode.get(lookupCodeKey) || null;

    if (!matchedQuizGroup && /^practice-\d+$/i.test(rawId)) {
      const targetPracId = Number(rawId.split('-')[1]);
      for (const grp of quizGroupsByCode.values()) {
        if (grp.practiceSubjectId === targetPracId) {
          matchedQuizGroup = grp;
          break;
        }
      }
    }

    // Re-check MySQL `courses` if found via practice-{id} (so DB visibility rules always win!)
    if (!matchedCourse && matchedQuizGroup) {
      const [rows] = await db.query(
        'SELECT id, code, name, title, term, description, icon, gradient_from, gradient_to, status, created_at FROM courses WHERE UPPER(TRIM(code)) = ? LIMIT 1',
        [matchedQuizGroup.codeKey]
      );
      matchedCourse = rows[0] || null;
    }

    if (!matchedCourse && !matchedQuizGroup) {
      return res.status(404).json({ error: 'Subject not found.' });
    }

    // Strict publication check
    if (matchedCourse && !isCourseVisible(matchedCourse, includeUnpublished)) {
      return res.status(404).json({ error: 'Subject not found or unavailable.' });
    }

    const codeKey = matchedCourse ? normalizeCode(matchedCourse.code) : matchedQuizGroup.codeKey;
    const courseId = matchedCourse ? matchedCourse.id : null;
    const practiceSubjectId = matchedQuizGroup ? matchedQuizGroup.practiceSubjectId : null;

    // 3. Parallel database queries (never select `stored_name`!)
    const lecturesPromise = courseId
      ? db.query(
          `SELECT id, course_id, chapter_order, title, type, duration_min, video_url, description,
                  video_source, youtube_id, thumbnail_url, status, created_at
           FROM lectures
           WHERE course_id = ?
           ORDER BY chapter_order ASC, id ASC`,
          [courseId]
        )
      : Promise.resolve([[]]);

    const lectureResourcesPromise = courseId
      ? db.query(
          `SELECT lr.id, lr.lecture_id, lr.title, lr.type, lr.size, lr.url, lr.created_at,
                  l.chapter_order, l.title AS lecture_title, l.status AS lecture_status
           FROM lecture_resources lr
           JOIN lectures l ON l.id = lr.lecture_id
           WHERE l.course_id = ?
           ORDER BY l.chapter_order ASC, lr.id ASC`,
          [courseId]
        )
      : Promise.resolve([[]]);

    const libraryResourcesPromise = db.query(
      `SELECT r.id, r.user_id, r.title, r.description, r.type, r.extension,
              r.original_name, r.file_size_bytes, r.mime_type, r.subject, r.downloads,
              r.created_at, r.updated_at,
              u.full_name AS uploader_name, u.username AS uploader_username, u.role AS uploader_role,
              (rf.resource_id IS NOT NULL) AS favoritedByMe
       FROM resources r
       LEFT JOIN users u ON r.user_id = u.id
       LEFT JOIN resource_favorites rf ON rf.resource_id = r.id AND rf.user_id = ?
       ORDER BY r.created_at DESC`,
      [userId]
    );

    const favPromise = db.query(
      "SELECT item_type, item_id FROM user_favorites WHERE user_id = ? AND item_type IN ('lecture_course', 'practice_subject')",
      [userId]
    );

    const [
      [rawLectures],
      [rawLectureResources],
      [rawLibraryResources],
      [favRows]
    ] = await Promise.all([
      lecturesPromise,
      lectureResourcesPromise,
      libraryResourcesPromise,
      favPromise
    ]);

    const visibleLectures = rawLectures.filter((lec) => isLectureVisible(lec, includeUnpublished));
    const visibleLectureIds = new Set(visibleLectures.map((l) => l.id));

    const practiceChapters = matchedQuizGroup
      ? matchedQuizGroup.quizzes.map((q) => ({
          quizId: q.id,
          subjectId: q.subjectId,
          order: q.order,
          title: q.title,
          questionCount: q.questionCount,
          durationMin: q.durationMin,
          difficulty: q.difficulty
        }))
      : [];

    // Match library resources
    const preliminaryMeta = {
      code: (matchedCourse && matchedCourse.code) || (matchedQuizGroup && matchedQuizGroup.code) || codeKey,
      name: (matchedCourse && (matchedCourse.title || matchedCourse.name)) || (matchedQuizGroup && matchedQuizGroup.quizSubjectName) || codeKey,
      courseTitle: matchedCourse ? (matchedCourse.title || '') : '',
      quizSubjectName: matchedQuizGroup ? (matchedQuizGroup.quizSubjectName || '') : ''
    };

    const matchedLibResources = [];
    const seenLibIds = new Set();
    for (const r of rawLibraryResources) {
      if (seenLibIds.has(r.id)) continue;
      if (!resourceMatchesSubject(r, preliminaryMeta)) continue;
      seenLibIds.add(r.id);
      matchedLibResources.push(r);
    }

    const meta = resolveSubjectMetadata(codeKey, matchedCourse, matchedQuizGroup, matchedLibResources);

    // Map chapter order -> practice chapter title
    const practiceChapterTitleByOrder = new Map();
    for (const pc of practiceChapters) {
      if (!practiceChapterTitleByOrder.has(pc.order)) {
        practiceChapterTitleByOrder.set(pc.order, pc.title);
      }
    }

    // Group visible lectures by chapter_order + flat list for horizontal carousel
    const lectureChapterMap = new Map();
    const flatLectures = [];

    for (const lec of visibleLectures) {
      const chOrder = Math.max(1, parseInt(lec.chapter_order, 10) || 1);
      if (!lectureChapterMap.has(chOrder)) {
        lectureChapterMap.set(chOrder, {
          chapterOrder: chOrder,
          chapterTitle: practiceChapterTitleByOrder.get(chOrder) || `Chapter ${chOrder}`,
          videoCount: 0,
          totalDurationMin: 0,
          lectures: []
        });
      }

      const chapter = lectureChapterMap.get(chOrder);
      const durationMin = Number(lec.duration_min) || 0;
      const thumb =
        lec.thumbnail_url ||
        (lec.youtube_id ? `https://i.ytimg.com/vi/${encodeURIComponent(lec.youtube_id)}/hqdefault.jpg` : null);

      const lectureItem = {
        id: lec.id,
        courseId: lec.course_id,
        chapterOrder: chOrder,
        chapterTitle: chapter.chapterTitle,
        indexInChapter: chapter.lectures.length + 1,
        title: lec.title,
        type: lec.type || 'video',
        durationMin,
        videoSource: lec.video_source || 'file',
        youtubeId: lec.youtube_id || null,
        thumbnailUrl: thumb,
        description: lec.description || '',
        createdAt: lec.created_at || null
      };

      chapter.lectures.push(lectureItem);
      chapter.videoCount += 1;
      chapter.totalDurationMin += durationMin;
      flatLectures.push(lectureItem);
    }

    const lectureChapters = Array.from(lectureChapterMap.values()).sort(
      (a, b) => a.chapterOrder - b.chapterOrder
    );

    // Build related resources list (library resources + valid-URL deduplicated lecture attachments)
    const resources = [];
    for (const r of matchedLibResources) {
      const chMatch = String(r.title || '').match(/(?:chapter|chương|chuong|ch\.?)\s*(\d+)/i);
      resources.push({
        id: r.id,
        source: 'library',
        title: r.title,
        description: r.description || '',
        type: r.type || 'document',
        extension: (r.extension || 'FILE').toUpperCase(),
        originalName: r.original_name || r.title,
        fileSizeBytes: Number(r.file_size_bytes) || 0,
        sizeLabel: formatSizeLabel(r.file_size_bytes),
        subject: r.subject || meta.code,
        chapterOrder: chMatch ? parseInt(chMatch[1], 10) : null,
        downloads: Number(r.downloads) || 0,
        createdAt: r.created_at || null,
        updatedAt: r.updated_at || r.created_at || null,
        favoritedByMe: Boolean(r.favoritedByMe),
        uploader: r.user_id
          ? {
              fullName: r.uploader_name || r.uploader_username || 'Member',
              role: r.uploader_role || 'member'
            }
          : {
              fullName: '9.5 AI Club',
              role: 'staff'
            }
      });
    }

    const seenLecResKeys = new Set();
    for (const lr of rawLectureResources) {
      if (!visibleLectureIds.has(lr.lecture_id)) continue;
      if (!isSafeExternalOrRelativeUrl(lr.url)) continue;

      const key = `${normalizeText(lr.title)}|${String(lr.url || '').trim()}`;
      if (seenLecResKeys.has(key)) continue;
      seenLecResKeys.add(key);

      const ext = inferExtensionFromUrlOrType(lr.url, lr.type);
      resources.push({
        id: `lec-${lr.id}`,
        source: 'lecture',
        lectureId: lr.lecture_id,
        lectureTitle: lr.lecture_title || '',
        title: lr.title,
        description: lr.lecture_title ? `Attached to lecture: ${lr.lecture_title}` : '',
        type: 'document',
        extension: ext,
        originalName: `${lr.title}.${ext.toLowerCase()}`,
        fileSizeBytes: 0,
        sizeLabel: lr.size || 'Attachment',
        subject: meta.code,
        chapterOrder: Math.max(1, parseInt(lr.chapter_order, 10) || 1),
        downloads: 0,
        url: lr.url,
        createdAt: lr.created_at || null,
        updatedAt: lr.created_at || null,
        favoritedByMe: false,
        uploader: {
          fullName: 'Lecture Material',
          role: 'staff'
        }
      });
    }

    const practiceChapterSet = new Set(practiceChapters.map((c) => c.order || c.quizId));
    const unifiedChapterSet = new Set([
      ...lectureChapters.map((c) => c.chapterOrder),
      ...practiceChapterSet
    ]);
    const totalQuestions = practiceChapters.reduce((sum, c) => sum + c.questionCount, 0);

    const favCourseIds = new Set();
    const favPracticeIds = new Set();
    for (const row of favRows) {
      if (row.item_type === 'lecture_course') favCourseIds.add(Number(row.item_id));
      if (row.item_type === 'practice_subject') favPracticeIds.add(Number(row.item_id));
    }

    const favoritedByMe = Boolean(
      (courseId && favCourseIds.has(Number(courseId))) ||
      (practiceSubjectId && favPracticeIds.has(Number(practiceSubjectId)))
    );

    const favoriteTarget = courseId
      ? { type: 'lecture_course', id: Number(courseId) }
      : practiceSubjectId
        ? { type: 'practice_subject', id: Number(practiceSubjectId) }
        : null;

    // Chapter-based Learning (only for subjects that opted in via subject_learning_profiles)
    let chapterLearning = { enabled: false };
    try {
      chapterLearning = await getSubjectChapterLearning(courseId, req.user);
    } catch (clErr) {
      console.warn('[SubjectController] Chapter learning unavailable:', clErr.message);
    }

    // Resources linked to chapters in the CMS (chapter_resource_map) override the "Chương N" title guess
    if (chapterLearning.enabled && Array.isArray(chapterLearning.chapters) && chapterLearning.chapters.length) {
      try {
        const chapterById = new Map(chapterLearning.chapters.map((c) => [c.id, c]));
        const [mapRows] = await db.query(
          'SELECT chapter_id, resource_id FROM chapter_resource_map WHERE chapter_id IN (?) ORDER BY sort_order',
          [Array.from(chapterById.keys())]
        );
        const byResource = new Map();
        for (const m of mapRows) {
          if (!byResource.has(m.resource_id)) byResource.set(m.resource_id, []);
          byResource.get(m.resource_id).push(m.chapter_id);
        }
        for (const r of resources) {
          if (r.source !== 'library' || !byResource.has(r.id)) continue;
          r.chapterIds = byResource.get(r.id);
          const first = chapterById.get(r.chapterIds[0]);
          if (first) r.chapterOrder = first.order;
        }
      } catch (mapErr) {
        console.warn('[SubjectController] chapter resource map unavailable:', mapErr.message);
      }
    }

    res.json({
      success: true,
      subject: {
        id: meta.code,
        code: meta.code,
        name: meta.name,
        hasResolvedName: meta.hasResolvedName,
        term: meta.term,
        description: meta.description,
        icon: meta.icon,
        iconSrc: meta.iconSrc,
        iconFilter: meta.iconFilter,
        gradientFrom: meta.gradientFrom,
        gradientTo: meta.gradientTo,
        courseId,
        practiceSubjectId,
        favoritedByMe,
        favoriteTarget,
        stats: {
          lectureCount: visibleLectures.length,
          lectureChapterCount: lectureChapters.length,
          practiceChapterCount: practiceChapterSet.size,
          chapterCount: unifiedChapterSet.size,
          questionCount: totalQuestions,
          resourceCount: resources.length
        }
      },
      lectures: flatLectures,
      lectureChapters,
      practiceChapters,
      resources,
      chapterLearning
    });
  } catch (err) {
    console.error('[SubjectController] Error in getSubjectDetail:', err);
    res.status(500).json({ error: 'Failed to load subject details from database.' });
  }
};
