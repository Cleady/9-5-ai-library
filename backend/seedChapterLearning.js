/**
 * backend/seedChapterLearning.js
 * Seeds the Chapter-based Learning pilot for one subject (default: MAE101).
 *
 * Usage (from /backend):
 *   node seedChapterLearning.js            # create chapters (draft), map quizzes, add demo content
 *   node seedChapterLearning.js --reset    # delete this subject's chapters first, then seed again
 *
 * Safe to run many times: chapters are upserted by code (e.g. MAE101-C07), demo items are only
 * inserted when the demo chapter has no items yet. Everything is created as `draft`.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const db = require('./config/db');
const { ensureChapterLearningSchema } = require('./config/chapterLearningSchema');
const { SUBJECT_MODULE_PRESETS, normalizeItemPayload } = require('./utils/chapterItemSchema');
const { readQuizzesIndexFresh, normalizeSubjectCode } = require('./config/subjectPresets');
const seed = require('./data/chapter-seed/mae101');

const RESET = process.argv.includes('--reset');

function chapterCode(subjectCode, order) {
  return `${subjectCode}-C${String(order).padStart(2, '0')}`;
}

function quizChapterOrder(title) {
  const m = String(title || '').match(/(?:chương|chuong|chapter)\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : null;
}

async function insertItem(chapterId, topicId, type, payload, sortOrder) {
  const result = normalizeItemPayload(type, payload);
  if (!result.ok) {
    throw new Error(`Invalid ${type} item #${sortOrder}: ${result.errors.join('; ')}`);
  }
  await db.query(
    `INSERT INTO chapter_items (chapter_id, topic_id, item_type, sort_order, payload, source_type, source_url, author_or_channel, license_note, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [
      chapterId,
      topicId,
      type,
      sortOrder,
      JSON.stringify(result.payload),
      seed.source.source_type,
      seed.source.source_url || null,
      seed.source.author_or_channel,
      seed.source.license_note
    ]
  );
}

async function main() {
  await ensureChapterLearningSchema(db);

  const subjectCode = normalizeSubjectCode(seed.subjectCode);
  const [courseRows] = await db.query('SELECT id, code FROM courses WHERE UPPER(TRIM(code)) = ? LIMIT 1', [subjectCode]);
  if (!courseRows[0]) {
    throw new Error(`Course ${subjectCode} not found. Start the server once so courses are synced, then re-run.`);
  }
  const courseId = courseRows[0].id;

  if (RESET) {
    await db.query('DELETE FROM subject_chapters WHERE course_id = ?', [courseId]);
    console.log(`🧹 Removed existing chapters of ${subjectCode}`);
  }

  // 1. Subject profile (switch the pilot on for this subject)
  await db.query(
    `INSERT INTO subject_learning_profiles (course_id, enabled, overview_md, objectives_json, prerequisites_json, exam_info_md, exam_info_verified)
     VALUES (?, 1, ?, ?, ?, NULL, 0)
     ON DUPLICATE KEY UPDATE enabled = 1,
       overview_md = COALESCE(overview_md, VALUES(overview_md)),
       objectives_json = COALESCE(objectives_json, VALUES(objectives_json)),
       prerequisites_json = COALESCE(prerequisites_json, VALUES(prerequisites_json))`,
    [courseId, seed.profile.overview_md, JSON.stringify(seed.profile.objectives), JSON.stringify(seed.profile.prerequisites)]
  );

  // 2. Chapters + default module layout
  const chapterIdByOrder = new Map();
  for (const ch of seed.chapters) {
    const code = chapterCode(subjectCode, ch.order);
    await db.query(
      `INSERT INTO subject_chapters (course_id, code, sort_order, title_en, title_vi, summary, objectives_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')
       ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order)`,
      [courseId, code, ch.order, ch.title_en, ch.title_vi, ch.summary || null, ch.objectives ? JSON.stringify(ch.objectives) : null]
    );
    const [[row]] = await db.query('SELECT id FROM subject_chapters WHERE code = ?', [code]);
    chapterIdByOrder.set(ch.order, row.id);

    const preset = SUBJECT_MODULE_PRESETS.math;
    for (let i = 0; i < preset.length; i++) {
      await db.query(
        'INSERT IGNORE INTO chapter_modules (chapter_id, module_type, sort_order, enabled) VALUES (?, ?, ?, ?)',
        [row.id, preset[i].type, i + 1, preset[i].enabled ? 1 : 0]
      );
    }
  }
  console.log(`📚 ${seed.chapters.length} chapters ready for ${subjectCode} (status: draft)`);

  // 3. Map existing practice quizzes to chapters by "Chương N" in their title
  const quizzes = (readQuizzesIndexFresh().quizzes || []).filter((q) => normalizeSubjectCode(q.subjectCode) === subjectCode);
  let mapped = 0;
  for (const q of quizzes) {
    const order = quizChapterOrder(q.title);
    const chapterId = chapterIdByOrder.get(order);
    if (!chapterId) {
      console.warn(`   ⚠️  Quiz ${q.id} "${q.title}" has no matching chapter, skipped`);
      continue;
    }
    await db.query('INSERT IGNORE INTO chapter_quiz_map (chapter_id, quiz_id, sort_order) VALUES (?, ?, ?)', [chapterId, q.id, Number(q.order) || 1]);
    mapped++;
  }
  console.log(`🧩 Mapped ${mapped}/${quizzes.length} practice quizzes to chapters`);

  // 4. Demo content for one chapter
  const demoChapterId = chapterIdByOrder.get(seed.demo.chapterOrder);
  const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM chapter_items WHERE chapter_id = ?', [demoChapterId]);
  if (Number(total) > 0) {
    console.log(`ℹ️  Chapter ${seed.demo.chapterOrder} already has ${total} items, demo content not re-inserted`);
  } else {
    const topicIdBySlug = new Map();
    for (let i = 0; i < seed.demo.topics.length; i++) {
      const t = seed.demo.topics[i];
      await db.query(
        'INSERT IGNORE INTO chapter_topics (chapter_id, slug, sort_order, title_en, title_vi) VALUES (?, ?, ?, ?, ?)',
        [demoChapterId, t.slug, i + 1, t.title_en, t.title_vi]
      );
      const [[row]] = await db.query('SELECT id FROM chapter_topics WHERE chapter_id = ? AND slug = ?', [demoChapterId, t.slug]);
      topicIdBySlug.set(t.slug, row.id);
    }

    let n = 0;
    for (let i = 0; i < seed.demo.theory.length; i++) {
      const block = seed.demo.theory[i];
      await insertItem(demoChapterId, topicIdBySlug.get(block.topic) || null, 'theory', block.payload, i + 1);
      n++;
    }
    const simple = [
      ['vocabulary', seed.demo.vocabulary],
      ['formula', seed.demo.formulas],
      ['mistake', seed.demo.mistakes],
      ['example', seed.demo.examples],
      ['question', seed.demo.questions || []]
    ];
    for (const [type, list] of simple) {
      for (let i = 0; i < list.length; i++) {
        const topicId = list[i].topic_slug ? topicIdBySlug.get(list[i].topic_slug) || null : null;
        await insertItem(demoChapterId, topicId, type, list[i], i + 1);
        n++;
      }
    }
    console.log(`✍️  Inserted ${n} demo items into chapter ${seed.demo.chapterOrder} (status: draft)`);
  }

  console.log('🎉 Chapter learning seed finished. Staff/Admin/Owner can preview drafts; members see only published content.');
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
