/**
 * backend/services/chapterImportService.js
 * CSV import for chapter content (Phase 4): vocabulary, formulas and Chapter Test questions.
 *
 * Every row is checked on its own and reported with its spreadsheet row number, e.g.
 *   - chapter code does not exist in this subject
 *   - topic slug is not part of that chapter
 *   - the correct answer does not match a filled option / more than one correct answer
 *   - invalid source URL, external source without link or author, licensed source without note
 * Nothing is written unless the whole file is valid. Imported rows are always created as drafts.
 */

const db = require('../config/db');
const { parseCsv, toRecords } = require('../utils/csv');
const { normalizeItemPayload, isHttpUrl, MAX_OPTIONS } = require('../utils/chapterItemSchema');

const MAX_ROWS = 2000;
const MAX_BYTES = 2 * 1024 * 1024;
const OPTION_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, MAX_OPTIONS);
const SOURCE_ALIASES = {
  club: 'club',
  clb: 'club',
  internal: 'club',
  external: 'external',
  link: 'external',
  'link ngoài': 'external',
  licensed: 'licensed',
  license: 'licensed',
  licence: 'licensed'
};

const COMMON_COLUMNS = ['chapter_code', 'topic_slug', 'source_type', 'source_url', 'author_or_channel', 'license_note'];

const IMPORT_TYPES = {
  vocabulary: {
    itemType: 'vocabulary',
    required: ['chapter_code', 'term_en', 'meaning_vi'],
    columns: ['chapter_code', 'term_en', 'meaning_vi', 'explanation', 'example'].concat(COMMON_COLUMNS.slice(1)),
    toPayload: (v) => ({ term_en: v.term_en, meaning_vi: v.meaning_vi, explanation: v.explanation, example: v.example }),
    label: (p) => p.term_en,
    dedupeKey: (p) => String(p.term_en || '').trim().toLowerCase()
  },
  formula: {
    itemType: 'formula',
    required: ['chapter_code', 'name', 'latex'],
    columns: ['chapter_code', 'group', 'name', 'latex', 'conditions', 'example'].concat(COMMON_COLUMNS.slice(1)),
    toPayload: (v) => ({ group: v.group, name: v.name, latex: v.latex, conditions: v.conditions, example: v.example }),
    label: (p) => p.name,
    dedupeKey: (p) => String(p.name || '').trim().toLowerCase()
  },
  question: {
    itemType: 'question',
    required: ['chapter_code', 'question', 'option_a', 'option_b', 'correct'],
    columns: ['chapter_code', 'question']
      .concat(OPTION_LETTERS.map((l) => `option_${l}`))
      .concat(['correct', 'explanation', 'difficulty'])
      .concat(COMMON_COLUMNS.slice(1)),
    toPayload: (v, errors) => {
      const options = OPTION_LETTERS.map((l) => v[`option_${l}`] || '');
      const correctRaw = String(v.correct || '').trim().toLowerCase();
      const letters = correctRaw.split(/[\s,;/|]+/).filter(Boolean);
      let correctIndex = -1;
      if (letters.length > 1) {
        errors.push(`Single-answer question must have exactly one correct answer (got "${v.correct}")`);
      } else if (letters.length === 1) {
        const idx = OPTION_LETTERS.indexOf(letters[0]);
        if (idx === -1) {
          errors.push(`"correct" must be one letter A–${OPTION_LETTERS[OPTION_LETTERS.length - 1].toUpperCase()} (got "${v.correct}")`);
        } else if (!options[idx]) {
          errors.push(`Correct answer "${letters[0].toUpperCase()}" does not match a filled option`);
        } else {
          correctIndex = idx;
        }
      }
      const difficulty = String(v.difficulty || '').trim().toLowerCase();
      if (difficulty && !['easy', 'medium', 'hard'].includes(difficulty)) {
        errors.push(`"difficulty" must be easy, medium or hard (got "${v.difficulty}")`);
      }
      return {
        question: v.question,
        options,
        correct_index: correctIndex,
        explanation: v.explanation,
        difficulty: difficulty || 'medium',
        topic_slug: v.topic_slug
      };
    },
    label: (p) => String(p.question || '').slice(0, 90),
    dedupeKey: (p) => String(p.question || '').replace(/\s+/g, ' ').trim().toLowerCase()
  }
};

function templateCsv(type) {
  const def = IMPORT_TYPES[type];
  if (!def) return '';
  const samples = {
    vocabulary: ['MAE101-C07', 'derivative', 'đạo hàm', 'Tốc độ thay đổi tức thời của hàm số', '\\(f\'(x) = 2x\\) khi \\(f(x) = x^2\\)', '', '', 'club', '', '', ''],
    formula: ['MAE101-C07', 'Basic rules', 'Power rule', '\\frac{d}{dx} x^n = n x^{n-1}', 'n là số thực', '\\((x^3)\' = 3x^2\\)', '', 'club', '', '', ''],
    question: ['MAE101-C07', 'Đạo hàm của \\(x^2\\) là?', '\\(x\\)', '\\(2x\\)', '\\(2\\)', '\\(x^2\\)', '', '', 'B', 'Quy tắc lũy thừa: \\((x^n)\' = n x^{n-1}\\)', 'easy', '', 'club', '', '', '']
  };
  const esc = (c) => (/[",\n;]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c);
  return [def.columns.join(','), samples[type].map(esc).join(',')].join('\n') + '\n';
}

function normalizeSourceRow(v, errors) {
  const rawType = String(v.source_type || '').trim().toLowerCase();
  const sourceType = rawType ? SOURCE_ALIASES[rawType] : 'club';
  if (!sourceType) errors.push(`"source_type" must be club, external or licensed (got "${v.source_type}")`);
  const out = {
    source_type: sourceType || 'club',
    source_url: String(v.source_url || '').trim() || null,
    author_or_channel: String(v.author_or_channel || '').trim() || null,
    license_note: String(v.license_note || '').trim() || null
  };
  if (out.source_url && !isHttpUrl(out.source_url)) errors.push(`"source_url" is not a valid http(s) link: ${out.source_url}`);
  if (out.source_type !== 'club' && !out.source_url && !out.author_or_channel) {
    errors.push('External or licensed content needs "source_url" or "author_or_channel"');
  }
  if (out.source_type === 'licensed' && !out.license_note) errors.push('Licensed content needs "license_note"');
  return out;
}

/**
 * Validate (and optionally write) a CSV file for one subject.
 * @param {object} opts { courseId, type, csv, commit, userId }
 */
async function importChapterCsv({ courseId, type, csv, commit, skipDuplicates, userId }) {
  const def = IMPORT_TYPES[type];
  if (!def) return { fatal: `Unknown import type "${type}". Use vocabulary, formula or question.` };
  const raw = String(csv || '');
  if (!raw.trim()) return { fatal: 'The CSV file is empty.' };
  if (Buffer.byteLength(raw, 'utf8') > MAX_BYTES) return { fatal: 'The CSV file is larger than 2 MB. Split it into smaller files.' };

  const parsed = parseCsv(raw);
  if (parsed.error) return { fatal: parsed.error };
  const { headers, records } = toRecords(parsed.rows);
  if (records.length === 0) return { fatal: 'The CSV has a header row but no data rows.' };
  if (records.length > MAX_ROWS) return { fatal: `Too many rows (${records.length}). The limit is ${MAX_ROWS} per file.` };

  const missingCols = def.required.filter((c) => !headers.includes(c));
  if (missingCols.length) {
    return { fatal: `Missing column(s): ${missingCols.join(', ')}. Download the template to see the expected header.`, headers };
  }
  const unknownCols = headers.filter((h) => h && !def.columns.includes(h));

  // Chapters & topics of this subject
  const [chapters] = await db.query('SELECT id, code, sort_order, title_en FROM subject_chapters WHERE course_id = ?', [courseId]);
  const chapterByCode = new Map(chapters.map((c) => [String(c.code).toUpperCase(), c]));
  const chapterIds = chapters.map((c) => c.id);
  const topicKey = (chapterId, slug) => `${chapterId}::${slug}`;
  const topicIdByKey = new Map();
  const existingKeys = new Set();
  if (chapterIds.length) {
    const [topics] = await db.query('SELECT id, chapter_id, slug FROM chapter_topics WHERE chapter_id IN (?)', [chapterIds]);
    for (const t of topics) topicIdByKey.set(topicKey(t.chapter_id, t.slug), t.id);
    const [existing] = await db.query(
      "SELECT chapter_id, payload FROM chapter_items WHERE chapter_id IN (?) AND item_type = ? AND status <> 'archived'",
      [chapterIds, def.itemType]
    );
    for (const e of existing) {
      try {
        existingKeys.add(`${e.chapter_id}::${def.dedupeKey(JSON.parse(e.payload))}`);
      } catch (err) {
        /* ignore malformed legacy payload */
      }
    }
  }

  const seenInFile = new Map();
  const results = [];
  const ready = [];

  for (const rec of records) {
    const v = rec.values;
    const errors = [];
    const warnings = [];
    let duplicate = false;
    if (rec.extraCells) warnings.push('Row has more cells than the header; extra cells were ignored');

    const code = String(v.chapter_code || '').trim().toUpperCase();
    const chapter = code ? chapterByCode.get(code) : null;
    if (!code) errors.push('"chapter_code" is empty');
    else if (!chapter) errors.push(`Chapter code "${v.chapter_code}" does not exist in this subject`);

    let topicId = null;
    const slug = String(v.topic_slug || '').trim().toLowerCase();
    if (slug && chapter) {
      topicId = topicIdByKey.get(topicKey(chapter.id, slug)) || null;
      if (!topicId) errors.push(`Topic "${slug}" does not exist in ${chapter.code}`);
    }

    const prePayload = def.toPayload(v, errors);
    if (type === 'question') prePayload.topic_slug = slug;
    const normalized = normalizeItemPayload(def.itemType, prePayload);
    // Skip generic messages already explained by the row-specific checks above
    for (const e of normalized.errors) {
      if (type === 'question' && /correct answer must point/.test(e) && errors.some((x) => /correct/i.test(x))) continue;
      if (!errors.includes(e)) errors.push(e);
    }
    const source = normalizeSourceRow(v, errors);

    if (chapter && normalized.payload) {
      const key = `${chapter.id}::${def.dedupeKey(normalized.payload)}`;
      if (seenInFile.has(key)) {
        warnings.push(`Duplicate of row ${seenInFile.get(key)} in this file`);
        duplicate = true;
      } else seenInFile.set(key, rec.line);
      if (existingKeys.has(key)) {
        warnings.push(`Already exists in ${chapter.code}`);
        duplicate = true;
      }
    }

    results.push({
      line: rec.line,
      chapterCode: chapter ? chapter.code : code,
      label: normalized.payload ? def.label(normalized.payload) : '',
      errors,
      warnings,
      duplicate,
      willSkip: !errors.length && duplicate && Boolean(skipDuplicates)
    });
    if (!errors.length && !(duplicate && skipDuplicates)) ready.push({ chapterId: chapter.id, topicId, payload: normalized.payload, source });
  }

  const errorRows = results.filter((r) => r.errors.length).length;
  const summary = {
    type,
    total: results.length,
    valid: results.length - errorRows,
    errorRows,
    warningRows: results.filter((r) => r.warnings.length).length,
    duplicateRows: results.filter((r) => r.duplicate).length,
    toImport: errorRows === 0 ? ready.length : 0,
    unknownColumns: unknownCols,
    delimiter: parsed.delimiter
  };

  if (!commit || errorRows > 0) {
    return { summary, rows: results, committed: 0, canCommit: errorRows === 0 };
  }

  const conn = await db.getConnection();
  const createdByChapter = {};
  try {
    await conn.beginTransaction();
    const nextOrder = new Map();
    for (const r of ready) {
      if (!nextOrder.has(r.chapterId)) {
        const [[{ maxOrder }]] = await conn.query(
          'SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM chapter_items WHERE chapter_id = ? AND item_type = ?',
          [r.chapterId, def.itemType]
        );
        nextOrder.set(r.chapterId, Number(maxOrder));
      }
      const order = nextOrder.get(r.chapterId) + 1;
      nextOrder.set(r.chapterId, order);
      await conn.query(
        `INSERT INTO chapter_items (chapter_id, topic_id, item_type, sort_order, payload, source_type, source_url, author_or_channel, license_note, status, owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
        [r.chapterId, r.topicId, def.itemType, order, JSON.stringify(r.payload), r.source.source_type, r.source.source_url, r.source.author_or_channel, r.source.license_note, userId]
      );
      createdByChapter[r.chapterId] = (createdByChapter[r.chapterId] || 0) + 1;
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return { summary, rows: results, committed: ready.length, createdByChapter, canCommit: true };
}

module.exports = { importChapterCsv, templateCsv, IMPORT_TYPES };
