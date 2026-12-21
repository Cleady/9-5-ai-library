/**
 * backend/controllers/chapterCmsController.js
 * CMS for the Chapter-based Learning Engine (Phase 3).
 *
 * Roles
 *  - Editors   (owner, admin, staff, developer): create & edit drafts, submit for review, withdraw.
 *  - Reviewers (owner, admin): approve, publish, unpublish, archive, restore, edit anything.
 *
 * Workflow: draft → pending_review → approved → published → archived
 * Nothing becomes visible to members until a reviewer publishes it.
 * Every write is recorded in audit_logs (target_type 'chapter' / 'chapter_item' / 'subject_learning').
 */

const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { CONTENT_STATUSES } = require('../config/chapterLearningSchema');
const {
  MODULES,
  SUBJECT_MODULE_PRESETS,
  PRESET_LABELS,
  ITEM_TYPES,
  normalizeItemPayload,
  normalizeTestSettings,
  isHttpUrl
} = require('../utils/chapterItemSchema');
const { importChapterCsv, templateCsv, IMPORT_TYPES } = require('../services/chapterImportService');

const QUIZZES_INDEX_PATH = path.resolve(__dirname, '../data/quizzes-index.json');
const EDITOR_ROLES = ['owner', 'admin', 'staff', 'developer'];
const REVIEWER_ROLES = ['owner', 'admin'];
const SOURCE_TYPES = ['club', 'external', 'licensed'];

/* ------------------------------------------------------------------ helpers */
class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || null;
  }
}

function role(user) {
  return String((user && user.role) || '').toLowerCase();
}
const isReviewer = (user) => REVIEWER_ROLES.includes(role(user));

function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json(Object.assign({ error: err.message }, err.extra || {}));
      }
      console.error('[ChapterCMS] error:', err);
      res.status(500).json({ error: 'Chapter CMS server error.' });
    }
  };
}

function toId(value, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${label || 'id'}.`);
  return n;
}

function text(value, max) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').trim().slice(0, max || 20000);
}

function list(value, maxItems) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => text(v, 1000)).filter(Boolean).slice(0, maxItems || 30);
}

function parseJson(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function readQuizzes() {
  try {
    const parsed = JSON.parse(fs.readFileSync(QUIZZES_INDEX_PATH, 'utf8'));
    return Array.isArray(parsed.quizzes) ? parsed.quizzes : [];
  } catch (e) {
    return [];
  }
}

function audit(req, action, targetType, targetId, details) {
  recordAudit({ actorId: req.user.id, action, targetType, targetId, details, req });
}

/**
 * Who may move content from one status to another.
 * Returns null when allowed, or an error message.
 */
function checkTransition(user, from, to) {
  if (!CONTENT_STATUSES.includes(to)) return `Unknown status "${to}".`;
  if (from === to) return 'Content is already in that status.';
  const editorMoves = { draft: ['pending_review'], pending_review: ['draft'] };
  const reviewerMoves = {
    draft: ['pending_review', 'archived'],
    pending_review: ['draft', 'approved', 'archived'],
    approved: ['draft', 'published', 'archived'],
    published: ['approved', 'archived'],
    archived: ['draft']
  };
  const allowed = (isReviewer(user) ? reviewerMoves : editorMoves)[from] || [];
  if (!allowed.includes(to)) {
    return isReviewer(user)
      ? `Cannot move from "${from}" to "${to}".`
      : 'Only Admin or Owner can approve, publish, unpublish or archive content.';
  }
  return null;
}

/** Editors can change drafts and items waiting for review; reviewers can change anything except archived. */
function assertCanEdit(user, status) {
  if (status === 'archived') throw new HttpError(409, 'Restore this content to draft before editing it.');
  if (!isReviewer(user) && !['draft', 'pending_review'].includes(status)) {
    throw new HttpError(403, 'This content is already approved or published. Ask an Admin to move it back to draft first.');
  }
}

function normalizeSource(body) {
  const sourceType = SOURCE_TYPES.includes(body.source_type) ? body.source_type : 'club';
  const out = {
    source_type: sourceType,
    source_url: text(body.source_url, 1000) || null,
    author_or_channel: text(body.author_or_channel, 255) || null,
    license_note: text(body.license_note, 500) || null
  };
  const errors = [];
  if (out.source_url && !isHttpUrl(out.source_url)) errors.push('"source_url" must be a valid http(s) link');
  if (sourceType !== 'club' && !out.source_url && !out.author_or_channel) {
    errors.push('External or licensed content needs a source link or author/channel');
  }
  if (sourceType === 'licensed' && !out.license_note) errors.push('Licensed content needs a licence / permission note');
  return { out, errors };
}

async function loadChapter(id) {
  const [rows] = await db.query('SELECT * FROM subject_chapters WHERE id = ? LIMIT 1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Chapter not found.');
  return rows[0];
}

async function loadItem(id) {
  const [rows] = await db.query('SELECT * FROM chapter_items WHERE id = ? LIMIT 1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Content item not found.');
  return rows[0];
}

function mapItem(r) {
  return {
    id: r.id,
    chapterId: r.chapter_id,
    topicId: r.topic_id,
    type: r.item_type,
    order: r.sort_order,
    payload: parseJson(r.payload, {}),
    source: { type: r.source_type, url: r.source_url, authorOrChannel: r.author_or_channel, license: r.license_note },
    status: r.status,
    version: r.version,
    ownerId: r.owner_id,
    ownerName: r.owner_name || null,
    reviewerId: r.reviewer_id,
    reviewerName: r.reviewer_name || null,
    reviewedAt: r.reviewed_at,
    updatedAt: r.updated_at
  };
}

/* ------------------------------------------------------------------ meta */
exports.getMeta = handler(async (req, res) => {
  res.json({
    success: true,
    statuses: CONTENT_STATUSES,
    itemTypes: ITEM_TYPES,
    modules: Object.keys(MODULES).map((k) => ({ type: k, labelEn: MODULES[k].labelEn, labelVi: MODULES[k].labelVi, itemTypes: MODULES[k].itemTypes })),
    sourceTypes: SOURCE_TYPES,
    presets: Object.keys(SUBJECT_MODULE_PRESETS).map((k) => ({ key: k, label: PRESET_LABELS[k] || k })),
    permissions: { canReview: isReviewer(req.user), role: role(req.user) }
  });
});

/* ------------------------------------------------------------------ subjects */
exports.listSubjects = handler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT c.id, c.code, c.title, c.name, c.status,
            COALESCE(p.enabled, 0) AS enabled,
            (SELECT COUNT(*) FROM subject_chapters sc WHERE sc.course_id = c.id) AS chapter_count,
            (SELECT COUNT(*) FROM chapter_items ci JOIN subject_chapters sc2 ON sc2.id = ci.chapter_id
              WHERE sc2.course_id = c.id AND ci.status = 'pending_review') AS pending_count
     FROM courses c
     LEFT JOIN subject_learning_profiles p ON p.course_id = c.id
     WHERE c.status <> 'deleted'
     ORDER BY c.code ASC`
  );
  res.json({
    success: true,
    subjects: rows.map((r) => ({
      courseId: r.id,
      code: r.code,
      name: r.title || r.name,
      enabled: Boolean(Number(r.enabled)),
      chapterCount: Number(r.chapter_count),
      pendingCount: Number(r.pending_count)
    }))
  });
});

exports.getSubject = handler(async (req, res) => {
  const courseId = toId(req.params.courseId, 'subject id');
  const [[course]] = await db.query('SELECT id, code, title, name FROM courses WHERE id = ?', [courseId]);
  if (!course) throw new HttpError(404, 'Subject not found.');
  const [[profile]] = await db.query('SELECT * FROM subject_learning_profiles WHERE course_id = ?', [courseId]);
  const [chapters] = await db.query(
    `SELECT sc.id, sc.code, sc.sort_order, sc.title_en, sc.title_vi, sc.status, sc.updated_at,
            (SELECT COUNT(*) FROM chapter_items ci WHERE ci.chapter_id = sc.id) AS item_count,
            (SELECT COUNT(*) FROM chapter_items ci WHERE ci.chapter_id = sc.id AND ci.status = 'pending_review') AS pending_count,
            (SELECT COUNT(*) FROM chapter_quiz_map m WHERE m.chapter_id = sc.id) AS quiz_count
     FROM subject_chapters sc WHERE sc.course_id = ? ORDER BY sc.sort_order ASC, sc.id ASC`,
    [courseId]
  );
  res.json({
    success: true,
    subject: { courseId: course.id, code: course.code, name: course.title || course.name },
    profile: {
      enabled: Boolean(profile && Number(profile.enabled)),
      modulePreset: (profile && profile.module_preset) || 'math',
      overviewMd: (profile && profile.overview_md) || '',
      objectives: parseJson(profile && profile.objectives_json, []),
      prerequisites: parseJson(profile && profile.prerequisites_json, []),
      examInfoMd: (profile && profile.exam_info_md) || '',
      examInfoVerified: Boolean(profile && Number(profile.exam_info_verified))
    },
    chapters: chapters.map((c) => ({
      id: c.id,
      code: c.code,
      order: c.sort_order,
      titleEn: c.title_en,
      titleVi: c.title_vi,
      status: c.status,
      itemCount: Number(c.item_count),
      pendingCount: Number(c.pending_count),
      quizCount: Number(c.quiz_count),
      updatedAt: c.updated_at
    }))
  });
});

// Subject profile (switch + overview) — reviewers only, because it changes what members see.
exports.updateProfile = handler(async (req, res) => {
  if (!isReviewer(req.user)) throw new HttpError(403, 'Only Admin or Owner can change the subject overview.');
  const courseId = toId(req.params.courseId, 'subject id');
  const [[course]] = await db.query('SELECT id, code FROM courses WHERE id = ?', [courseId]);
  if (!course) throw new HttpError(404, 'Subject not found.');
  const b = req.body || {};
  if (b.modulePreset !== undefined && !SUBJECT_MODULE_PRESETS[b.modulePreset]) throw new HttpError(400, 'Unknown module set.');
  const [[current]] = await db.query('SELECT module_preset FROM subject_learning_profiles WHERE course_id = ?', [courseId]);
  const preset = b.modulePreset || (current && current.module_preset) || 'math';
  const values = [
    courseId,
    b.enabled ? 1 : 0,
    preset,
    text(b.overviewMd) || null,
    JSON.stringify(list(b.objectives)),
    JSON.stringify(list(b.prerequisites)),
    text(b.examInfoMd) || null,
    b.examInfoVerified ? 1 : 0,
    req.user.id
  ];
  await db.query(
    `INSERT INTO subject_learning_profiles (course_id, enabled, module_preset, overview_md, objectives_json, prerequisites_json, exam_info_md, exam_info_verified, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), module_preset = VALUES(module_preset), overview_md = VALUES(overview_md), objectives_json = VALUES(objectives_json),
       prerequisites_json = VALUES(prerequisites_json), exam_info_md = VALUES(exam_info_md),
       exam_info_verified = VALUES(exam_info_verified), updated_by = VALUES(updated_by)`,
    values
  );
  audit(req, 'subject_learning.update', 'subject_learning', courseId, { code: course.code, enabled: Boolean(b.enabled) });
  res.json({ success: true });
});

/* ------------------------------------------------------------------ chapters */
exports.createChapter = handler(async (req, res) => {
  const courseId = toId(req.params.courseId, 'subject id');
  const [[course]] = await db.query('SELECT id, code FROM courses WHERE id = ?', [courseId]);
  if (!course) throw new HttpError(404, 'Subject not found.');
  const b = req.body || {};
  const titleEn = text(b.titleEn, 255);
  if (!titleEn) throw new HttpError(400, 'English chapter title is required.', { errors: ['"titleEn" is required'] });

  const [[{ maxOrder }]] = await db.query('SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM subject_chapters WHERE course_id = ?', [courseId]);
  const order = Number(maxOrder) + 1;
  // Codes stay unique even after deletions: SUBJECT-C<order>, bumped until free
  let code = `${String(course.code).toUpperCase()}-C${String(order).padStart(2, '0')}`;
  for (let n = 2; ; n++) {
    const [[exists]] = await db.query('SELECT id FROM subject_chapters WHERE code = ?', [code]);
    if (!exists) break;
    code = `${String(course.code).toUpperCase()}-C${String(order).padStart(2, '0')}-${n}`;
  }

  const [result] = await db.query(
    `INSERT INTO subject_chapters (course_id, code, sort_order, title_en, title_vi, summary, objectives_json, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [courseId, code, order, titleEn, text(b.titleVi, 255), text(b.summary, 4000) || null, JSON.stringify(list(b.objectives)), req.user.id]
  );
  const [[prof]] = await db.query('SELECT module_preset FROM subject_learning_profiles WHERE course_id = ?', [courseId]);
  const preset =
    SUBJECT_MODULE_PRESETS[b.preset] || SUBJECT_MODULE_PRESETS[(prof && prof.module_preset) || 'math'] || SUBJECT_MODULE_PRESETS.math;
  for (let i = 0; i < preset.length; i++) {
    await db.query('INSERT INTO chapter_modules (chapter_id, module_type, sort_order, enabled) VALUES (?, ?, ?, ?)', [
      result.insertId,
      preset[i].type,
      i + 1,
      preset[i].enabled ? 1 : 0
    ]);
  }
  audit(req, 'chapter.create', 'chapter', result.insertId, { code, titleEn });
  res.status(201).json({ success: true, id: result.insertId });
});

exports.getChapter = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  const ch = await loadChapter(id);
  const [[topics], [modules], [items], [quizMap], [resourceMap]] = await Promise.all([
    db.query('SELECT id, slug, sort_order, title_en, title_vi FROM chapter_topics WHERE chapter_id = ? ORDER BY sort_order, id', [id]),
    db.query('SELECT module_type, sort_order, enabled, settings_json FROM chapter_modules WHERE chapter_id = ? ORDER BY sort_order', [id]),
    db.query(
      `SELECT ci.*, uo.full_name AS owner_name, ur.full_name AS reviewer_name
       FROM chapter_items ci
       LEFT JOIN users uo ON uo.id = ci.owner_id
       LEFT JOIN users ur ON ur.id = ci.reviewer_id
       WHERE ci.chapter_id = ? ORDER BY ci.item_type, ci.sort_order, ci.id`,
      [id]
    ),
    db.query('SELECT quiz_id FROM chapter_quiz_map WHERE chapter_id = ? ORDER BY sort_order', [id]),
    db.query('SELECT resource_id FROM chapter_resource_map WHERE chapter_id = ? ORDER BY sort_order', [id])
  ]);
  const [[course]] = await db.query('SELECT code FROM courses WHERE id = ?', [ch.course_id]);
  const code = String((course && course.code) || '').toUpperCase();
  const subjectQuizzes = readQuizzes()
    .filter((q) => String(q.subjectCode || '').toUpperCase() === code)
    .map((q) => ({ quizId: q.id, title: q.title, questionCount: q.questionCount }));

  // Module list always includes every known module, so disabled ones can be switched on
  const moduleRows = new Map(modules.map((m) => [m.module_type, m]));
  const allModules = Object.keys(MODULES)
    .map((type, idx) => {
      const row = moduleRows.get(type);
      return {
        type,
        labelEn: MODULES[type].labelEn,
        labelVi: MODULES[type].labelVi,
        enabled: Boolean(row && Number(row.enabled)),
        order: row ? row.sort_order : 100 + idx,
        settings: type === 'chapter_test' ? normalizeTestSettings(parseJson(row && row.settings_json, {})) : null
      };
    })
    .sort((a, b) => a.order - b.order);

  res.json({
    success: true,
    chapter: {
      id: ch.id,
      courseId: ch.course_id,
      code: ch.code,
      order: ch.sort_order,
      titleEn: ch.title_en,
      titleVi: ch.title_vi,
      summary: ch.summary || '',
      objectives: parseJson(ch.objectives_json, []),
      status: ch.status,
      updatedAt: ch.updated_at
    },
    topics: topics.map((t) => ({ id: t.id, slug: t.slug, order: t.sort_order, titleEn: t.title_en, titleVi: t.title_vi })),
    modules: allModules,
    items: items.map(mapItem),
    quizIds: quizMap.map((q) => q.quiz_id),
    resourceIds: resourceMap.map((r) => r.resource_id),
    subjectCode: code,
    subjectQuizzes,
    permissions: { canReview: isReviewer(req.user) }
  });
});

exports.updateChapter = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  const ch = await loadChapter(id);
  assertCanEdit(req.user, ch.status);
  const b = req.body || {};
  const titleEn = text(b.titleEn, 255);
  if (!titleEn) throw new HttpError(400, 'English chapter title is required.', { errors: ['"titleEn" is required'] });
  await db.query('UPDATE subject_chapters SET title_en = ?, title_vi = ?, summary = ?, objectives_json = ? WHERE id = ?', [
    titleEn,
    text(b.titleVi, 255),
    text(b.summary, 4000) || null,
    JSON.stringify(list(b.objectives)),
    id
  ]);
  audit(req, 'chapter.update', 'chapter', id, { titleEn });
  res.json({ success: true });
});

exports.setChapterStatus = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  const ch = await loadChapter(id);
  const to = String((req.body && req.body.status) || '');
  const err = checkTransition(req.user, ch.status, to);
  if (err) throw new HttpError(403, err);
  const reviewed = ['approved', 'published'].includes(to);
  await db.query(`UPDATE subject_chapters SET status = ?${reviewed ? ', reviewed_by = ?' : ''} WHERE id = ?`, reviewed ? [to, req.user.id, id] : [to, id]);
  audit(req, 'chapter.status', 'chapter', id, { from: ch.status, to, note: text(req.body && req.body.note, 500) || undefined });
  res.json({ success: true, status: to });
});

exports.reorderChapters = handler(async (req, res) => {
  const courseId = toId(req.params.courseId, 'subject id');
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : [];
  const [rows] = await db.query('SELECT id FROM subject_chapters WHERE course_id = ?', [courseId]);
  const known = new Set(rows.map((r) => r.id));
  if (ids.length !== known.size || !ids.every((x) => known.has(x))) {
    throw new HttpError(400, 'The new order must list every chapter of this subject exactly once.');
  }
  for (let i = 0; i < ids.length; i++) {
    await db.query('UPDATE subject_chapters SET sort_order = ? WHERE id = ?', [i + 1, ids[i]]);
  }
  audit(req, 'chapter.reorder', 'subject_learning', courseId, { ids });
  res.json({ success: true });
});

exports.deleteChapter = handler(async (req, res) => {
  if (!isReviewer(req.user)) throw new HttpError(403, 'Only Admin or Owner can delete a chapter.');
  const id = toId(req.params.id, 'chapter id');
  const ch = await loadChapter(id);
  if (!['draft', 'archived'].includes(ch.status)) {
    throw new HttpError(409, 'Only draft or archived chapters can be deleted. Archive it first.');
  }
  await db.query('DELETE FROM subject_chapters WHERE id = ?', [id]);
  audit(req, 'chapter.delete', 'chapter', id, { code: ch.code, titleEn: ch.title_en });
  res.json({ success: true });
});

exports.updateModules = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  await loadChapter(id);
  const modules = Array.isArray(req.body && req.body.modules) ? req.body.modules : [];
  const clean = modules.filter((m) => m && MODULES[m.type]);
  if (clean.length === 0) throw new HttpError(400, 'No valid modules given.');
  for (let i = 0; i < clean.length; i++) {
    const settings = clean[i].type === 'chapter_test' && clean[i].settings ? JSON.stringify(normalizeTestSettings(clean[i].settings)) : null;
    await db.query(
      `INSERT INTO chapter_modules (chapter_id, module_type, sort_order, enabled, settings_json) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order), enabled = VALUES(enabled),
         settings_json = COALESCE(VALUES(settings_json), settings_json)`,
      [id, clean[i].type, i + 1, clean[i].enabled ? 1 : 0, settings]
    );
  }
  const test = clean.find((m) => m.type === 'chapter_test' && m.settings);
  audit(req, 'chapter.modules', 'chapter', id, {
    modules: clean.map((m) => `${m.type}:${m.enabled ? 'on' : 'off'}`),
    chapterTest: test ? normalizeTestSettings(test.settings) : undefined
  });
  res.json({ success: true });
});

exports.updateQuizzes = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  await loadChapter(id);
  const ids = Array.isArray(req.body && req.body.quizIds) ? req.body.quizIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const known = new Set(readQuizzes().map((q) => Number(q.id)));
  const unknown = ids.filter((q) => !known.has(q));
  if (unknown.length) throw new HttpError(400, `Unknown practice quiz id(s): ${unknown.join(', ')}`);
  await db.query('DELETE FROM chapter_quiz_map WHERE chapter_id = ?', [id]);
  for (let i = 0; i < ids.length; i++) {
    await db.query('INSERT INTO chapter_quiz_map (chapter_id, quiz_id, sort_order) VALUES (?, ?, ?)', [id, ids[i], i + 1]);
  }
  audit(req, 'chapter.quizzes', 'chapter', id, { quizIds: ids });
  res.json({ success: true });
});

// Link library documents (table `resources`) to a chapter, for the Resources filter by chapter
exports.updateResources = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  await loadChapter(id);
  const ids = Array.isArray(req.body && req.body.resourceIds)
    ? [...new Set(req.body.resourceIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  if (ids.length) {
    const [found] = await db.query('SELECT id FROM resources WHERE id IN (?)', [ids]);
    const known = new Set(found.map((r) => r.id));
    const unknown = ids.filter((x) => !known.has(x));
    if (unknown.length) throw new HttpError(400, `Unknown resource id(s): ${unknown.join(', ')}`);
  }
  await db.query('DELETE FROM chapter_resource_map WHERE chapter_id = ?', [id]);
  for (let i = 0; i < ids.length; i++) {
    await db.query('INSERT INTO chapter_resource_map (chapter_id, resource_id, sort_order) VALUES (?, ?, ?)', [id, ids[i], i + 1]);
  }
  audit(req, 'chapter.resources', 'chapter', id, { resourceIds: ids });
  res.json({ success: true });
});

/* ------------------------------------------------------------------ CSV import */
exports.importTemplate = handler(async (req, res) => {
  const type = String(req.params.type || '');
  if (!IMPORT_TYPES[type]) throw new HttpError(404, 'Unknown template.');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chapter-${type}-template.csv"`);
  res.send('\uFEFF' + templateCsv(type));
});

// POST { type, csv, commit } → per-row report; writes only when commit = true and every row is valid
exports.importCsv = handler(async (req, res) => {
  const courseId = toId(req.params.courseId, 'subject id');
  const [[course]] = await db.query('SELECT id, code FROM courses WHERE id = ?', [courseId]);
  if (!course) throw new HttpError(404, 'Subject not found.');
  const b = req.body || {};
  const result = await importChapterCsv({
    courseId,
    type: String(b.type || ''),
    csv: b.csv,
    commit: Boolean(b.commit),
    skipDuplicates: b.skipDuplicates !== false,
    userId: req.user.id
  });
  if (result.fatal) throw new HttpError(400, result.fatal, { headers: result.headers || undefined });
  if (result.committed > 0) {
    audit(req, 'chapter_item.import', 'subject_learning', courseId, {
      code: course.code,
      type: result.summary.type,
      count: result.committed,
      byChapter: result.createdByChapter
    });
  }
  res.json(Object.assign({ success: true }, result));
});

/* ------------------------------------------------------------------ topics */
function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 70);
}

exports.createTopic = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  await loadChapter(id);
  const titleEn = text(req.body && req.body.titleEn, 255);
  if (!titleEn) throw new HttpError(400, 'Topic title is required.', { errors: ['"titleEn" is required'] });
  let base = slugify(req.body.slug || titleEn) || 'topic';
  let slug = base;
  for (let n = 2; ; n++) {
    const [[exists]] = await db.query('SELECT id FROM chapter_topics WHERE chapter_id = ? AND slug = ?', [id, slug]);
    if (!exists) break;
    slug = `${base}-${n}`;
  }
  const [[{ maxOrder }]] = await db.query('SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM chapter_topics WHERE chapter_id = ?', [id]);
  const [r] = await db.query('INSERT INTO chapter_topics (chapter_id, slug, sort_order, title_en, title_vi) VALUES (?, ?, ?, ?, ?)', [
    id,
    slug,
    Number(maxOrder) + 1,
    titleEn,
    text(req.body.titleVi, 255)
  ]);
  audit(req, 'chapter.topic.create', 'chapter', id, { topicId: r.insertId, titleEn });
  res.status(201).json({ success: true, id: r.insertId, slug });
});

exports.updateTopic = handler(async (req, res) => {
  const topicId = toId(req.params.topicId, 'topic id');
  const titleEn = text(req.body && req.body.titleEn, 255);
  if (!titleEn) throw new HttpError(400, 'Topic title is required.', { errors: ['"titleEn" is required'] });
  const [r] = await db.query('UPDATE chapter_topics SET title_en = ?, title_vi = ? WHERE id = ?', [titleEn, text(req.body.titleVi, 255), topicId]);
  if (!r.affectedRows) throw new HttpError(404, 'Topic not found.');
  audit(req, 'chapter.topic.update', 'chapter_topic', topicId, { titleEn });
  res.json({ success: true });
});

exports.deleteTopic = handler(async (req, res) => {
  const topicId = toId(req.params.topicId, 'topic id');
  const [r] = await db.query('DELETE FROM chapter_topics WHERE id = ?', [topicId]);
  if (!r.affectedRows) throw new HttpError(404, 'Topic not found.');
  audit(req, 'chapter.topic.delete', 'chapter_topic', topicId, null);
  res.json({ success: true });
});

exports.reorderTopics = handler(async (req, res) => {
  const id = toId(req.params.id, 'chapter id');
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : [];
  for (let i = 0; i < ids.length; i++) {
    await db.query('UPDATE chapter_topics SET sort_order = ? WHERE id = ? AND chapter_id = ?', [i + 1, ids[i], id]);
  }
  res.json({ success: true });
});

/* ------------------------------------------------------------------ items */
async function validateTopic(chapterId, topicId) {
  if (topicId === null || topicId === undefined || topicId === '') return null;
  const tid = toId(topicId, 'topic id');
  const [[t]] = await db.query('SELECT id FROM chapter_topics WHERE id = ? AND chapter_id = ?', [tid, chapterId]);
  if (!t) throw new HttpError(400, 'Topic does not belong to this chapter.', { errors: ['Selected topic is not part of this chapter'] });
  return tid;
}

function validateItemBody(type, body) {
  const result = normalizeItemPayload(type, body && body.payload);
  const source = normalizeSource(body || {});
  const errors = result.errors.concat(source.errors);
  if (errors.length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });
  return { payload: result.payload, source: source.out };
}

exports.createItem = handler(async (req, res) => {
  const chapterId = toId(req.params.id, 'chapter id');
  await loadChapter(chapterId);
  const type = String((req.body && req.body.type) || '');
  if (!ITEM_TYPES.includes(type)) throw new HttpError(400, `Unknown content type "${type}".`);
  const { payload, source } = validateItemBody(type, req.body);
  const topicId = await validateTopic(chapterId, req.body.topicId);
  const [[{ maxOrder }]] = await db.query(
    'SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM chapter_items WHERE chapter_id = ? AND item_type = ?',
    [chapterId, type]
  );
  const [r] = await db.query(
    `INSERT INTO chapter_items (chapter_id, topic_id, item_type, sort_order, payload, source_type, source_url, author_or_channel, license_note, status, owner_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [chapterId, topicId, type, Number(maxOrder) + 1, JSON.stringify(payload), source.source_type, source.source_url, source.author_or_channel, source.license_note, req.user.id]
  );
  audit(req, 'chapter_item.create', 'chapter_item', r.insertId, { chapterId, type });
  res.status(201).json({ success: true, id: r.insertId });
});

exports.updateItem = handler(async (req, res) => {
  const itemId = toId(req.params.itemId, 'item id');
  const item = await loadItem(itemId);
  assertCanEdit(req.user, item.status);
  const { payload, source } = validateItemBody(item.item_type, req.body);
  const topicId = await validateTopic(item.chapter_id, req.body.topicId);
  // A reviewer editing approved/published content counts as the review of that change
  const keepsReview = isReviewer(req.user) && ['approved', 'published'].includes(item.status);
  await db.query(
    `UPDATE chapter_items SET topic_id = ?, payload = ?, source_type = ?, source_url = ?, author_or_channel = ?, license_note = ?,
       version = version + 1${keepsReview ? ', reviewer_id = ?, reviewed_at = NOW()' : ''}
     WHERE id = ?`,
    [topicId, JSON.stringify(payload), source.source_type, source.source_url, source.author_or_channel, source.license_note]
      .concat(keepsReview ? [req.user.id] : [])
      .concat([itemId])
  );
  audit(req, 'chapter_item.update', 'chapter_item', itemId, { chapterId: item.chapter_id, type: item.item_type, version: item.version + 1 });
  res.json({ success: true });
});

exports.setItemStatus = handler(async (req, res) => {
  const itemId = toId(req.params.itemId, 'item id');
  const item = await loadItem(itemId);
  const to = String((req.body && req.body.status) || '');
  const err = checkTransition(req.user, item.status, to);
  if (err) throw new HttpError(403, err);
  const reviewed = ['approved', 'published'].includes(to);
  await db.query(
    `UPDATE chapter_items SET status = ?${reviewed ? ', reviewer_id = ?, reviewed_at = NOW()' : ''} WHERE id = ?`,
    reviewed ? [to, req.user.id, itemId] : [to, itemId]
  );
  audit(req, 'chapter_item.status', 'chapter_item', itemId, { from: item.status, to, note: text(req.body && req.body.note, 500) || undefined });
  res.json({ success: true, status: to });
});

// Move many items of one chapter at once (e.g. "submit all drafts", "publish all approved")
exports.bulkItemStatus = handler(async (req, res) => {
  const chapterId = toId(req.params.id, 'chapter id');
  await loadChapter(chapterId);
  const from = String((req.body && req.body.from) || '');
  const to = String((req.body && req.body.to) || '');
  const err = checkTransition(req.user, from, to);
  if (err) throw new HttpError(403, err);
  const reviewed = ['approved', 'published'].includes(to);
  const [r] = await db.query(
    `UPDATE chapter_items SET status = ?${reviewed ? ', reviewer_id = ?, reviewed_at = NOW()' : ''} WHERE chapter_id = ? AND status = ?`,
    reviewed ? [to, req.user.id, chapterId, from] : [to, chapterId, from]
  );
  audit(req, 'chapter_item.bulk_status', 'chapter', chapterId, { from, to, count: r.affectedRows });
  res.json({ success: true, count: r.affectedRows });
});

exports.reorderItems = handler(async (req, res) => {
  const chapterId = toId(req.params.id, 'chapter id');
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : [];
  for (let i = 0; i < ids.length; i++) {
    await db.query('UPDATE chapter_items SET sort_order = ? WHERE id = ? AND chapter_id = ?', [i + 1, ids[i], chapterId]);
  }
  res.json({ success: true });
});

exports.deleteItem = handler(async (req, res) => {
  const itemId = toId(req.params.itemId, 'item id');
  const item = await loadItem(itemId);
  if (isReviewer(req.user)) {
    if (item.status === 'published') throw new HttpError(409, 'Unpublish or archive this item before deleting it.');
  } else if (item.status !== 'draft' || Number(item.owner_id) !== Number(req.user.id)) {
    throw new HttpError(403, 'You can only delete your own drafts.');
  }
  await db.query('DELETE FROM chapter_items WHERE id = ?', [itemId]);
  audit(req, 'chapter_item.delete', 'chapter_item', itemId, { chapterId: item.chapter_id, type: item.item_type });
  res.json({ success: true });
});

exports.EDITOR_ROLES = EDITOR_ROLES;
