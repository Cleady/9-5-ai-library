/**
 * backend/seedChapterLearning.js
 * Seeds Chapter-based Learning for one or more subjects (MAE101, CSI106, PFP191).
 *
 * Usage (from /backend):
 *   node seedChapterLearning.js                    # MAE101 (default): chapters (draft), quiz mapping, demo content
 *   node seedChapterLearning.js CSI106             # one subject
 *   node seedChapterLearning.js all                # every subject in data/chapter-seed
 *   node seedChapterLearning.js PFP191 --reset     # delete that subject's chapters first, then seed again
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

const SEEDS = {
  MAE101: () => require('./data/chapter-seed/mae101'),
  CSI106: () => require('./data/chapter-seed/csi106'),
  PFP191: () => require('./data/chapter-seed/pfp191')
};

const RESET = process.argv.includes('--reset');
const SUBJECT_ARG = (process.argv.slice(2).find((a) => !a.startsWith('--')) || 'MAE101').toUpperCase();

// Demo content keys in a seed file → chapter_items.item_type
const DEMO_ITEM_KEYS = [
  ['vocabulary', 'vocabulary'],
  ['formulas', 'formula'],
  ['references', 'reference'],
  ['visuals', 'visual'],
  ['syntax', 'syntax'],
  ['codeExamples', 'code_example'],
  ['debugging', 'debug'],
  ['predictions', 'predict'],
  ['challenges', 'challenge'],
  ['mistakes', 'mistake'],
  ['examples', 'example'],
  ['questions', 'question']
];

function chapterCode(subjectCode, order) {
  return `${subjectCode}-C${String(order).padStart(2, '0')}`;
}

function quizChapterOrder(title) {
  const m = String(title || '').match(/(?:chương|chuong|chapter)\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : null;
}

async function insertItem(seed, chapterId, topicId, type, payload, sortOrder) {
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

async function seedSubject(seed) {
  const presetKey = SUBJECT_MODULE_PRESETS[seed.preset] ? seed.preset : 'math';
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
    `INSERT INTO subject_learning_profiles (course_id, enabled, module_preset, overview_md, objectives_json, prerequisites_json, exam_info_md, exam_info_verified)
     VALUES (?, 1, ?, ?, ?, ?, NULL, 0)
     ON DUPLICATE KEY UPDATE enabled = 1, module_preset = VALUES(module_preset),
       overview_md = COALESCE(overview_md, VALUES(overview_md)),
       objectives_json = COALESCE(objectives_json, VALUES(objectives_json)),
       prerequisites_json = COALESCE(prerequisites_json, VALUES(prerequisites_json))`,
    [courseId, presetKey, seed.profile.overview_md, JSON.stringify(seed.profile.objectives), JSON.stringify(seed.profile.prerequisites)]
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

    // Per-chapter overrides, e.g. { converter: true } turns the number converter on for CSI106 chapter 2
    const overrides = ch.modules || {};
    const preset = SUBJECT_MODULE_PRESETS[presetKey];
    for (let i = 0; i < preset.length; i++) {
      const on = overrides[preset[i].type] !== undefined ? overrides[preset[i].type] : preset[i].enabled;
      await db.query(
        'INSERT IGNORE INTO chapter_modules (chapter_id, module_type, sort_order, enabled) VALUES (?, ?, ?, ?)',
        [row.id, preset[i].type, i + 1, on ? 1 : 0]
      );
    }
  }
  console.log(`📚 ${seed.chapters.length} chapters ready for ${subjectCode} (modules: ${presetKey}, status: draft)`);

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
    // Two quizzes can share a chapter (CSI106 "Chương 3.1" / "3.2"): they keep their own sort order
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
      await insertItem(seed, demoChapterId, topicIdBySlug.get(block.topic) || null, 'theory', block.payload, i + 1);
      n++;
    }
    for (const [key, type] of DEMO_ITEM_KEYS) {
      const list = seed.demo[key] || [];
      for (let i = 0; i < list.length; i++) {
        // An item may name its topic with topic_slug (stored in the payload) or topic (link only)
        const slug = list[i].topic_slug || list[i].topic;
        const topicId = slug ? topicIdBySlug.get(slug) || null : null;
        const payload = Object.assign({}, list[i]);
        delete payload.topic;
        await insertItem(seed, demoChapterId, topicId, type, payload, i + 1);
        n++;
      }
    }
    console.log(`✍️  Inserted ${n} demo items into chapter ${seed.demo.chapterOrder} (status: draft)`);
  }

}

async function main() {
  await ensureChapterLearningSchema(db);
  const codes = SUBJECT_ARG === 'ALL' ? Object.keys(SEEDS) : [SUBJECT_ARG];
  for (const code of codes) {
    if (!SEEDS[code]) throw new Error(`No seed data for ${code}. Available: ${Object.keys(SEEDS).join(', ')}, all`);
    console.log(`\n=== ${code} ===`);
    await seedSubject(SEEDS[code]());
  }
  console.log('\n🎉 Chapter learning seed finished. Staff/Admin/Owner can preview drafts; members see only published content.');
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
