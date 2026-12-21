/**
 * backend/utils/chapterItemSchema.js
 * Registry of chapter modules and content item types for the Chapter-based Learning Engine.
 *
 * - MODULES: every module a chapter can show, with bilingual labels and the item types it renders.
 * - SUBJECT_MODULE_PRESETS: default module order per subject family (math / csi / pfp).
 * - normalizeItemPayload(type, payload): validates & cleans a payload; returns { ok, payload, errors }.
 *   Used by seed scripts now and by the CMS / CSV import later, so the rules live in one place.
 */

const { extractYouTubeId } = require('./youtube');

const MODULES = {
  theory: { labelEn: 'Theory', labelVi: 'Lý thuyết', itemTypes: ['theory'] },
  videos: { labelEn: 'Video Lessons', labelVi: 'Video bài giảng', itemTypes: ['video'] },
  vocabulary: { labelEn: 'Vocabulary', labelVi: 'Từ vựng', itemTypes: ['vocabulary'] },
  cheatsheet: { labelEn: 'Cheat Sheet', labelVi: 'Tổng hợp nhanh', itemTypes: ['formula'] },
  quick_reference: { labelEn: 'Quick Reference', labelVi: 'Tóm tắt kiến thức', itemTypes: ['formula'] },
  mistakes: { labelEn: 'Common Mistakes', labelVi: 'Cạm bẫy', itemTypes: ['mistake'] },
  examples: { labelEn: 'Worked Examples', labelVi: 'Bài mẫu', itemTypes: ['example'] },
  practice: { labelEn: 'Practice', labelVi: 'Bài tập', itemTypes: [] },
  chapter_test: { labelEn: 'Chapter Test', labelVi: 'Kiểm tra chương', itemTypes: ['question'] }
};

const SUBJECT_MODULE_PRESETS = {
  math: [
    { type: 'theory', enabled: true },
    { type: 'videos', enabled: true },
    { type: 'vocabulary', enabled: true },
    { type: 'cheatsheet', enabled: true },
    { type: 'mistakes', enabled: true },
    { type: 'examples', enabled: true },
    { type: 'practice', enabled: true },
    { type: 'chapter_test', enabled: true }
  ]
};

const ITEM_TYPES = ['theory', 'video', 'vocabulary', 'formula', 'mistake', 'example', 'question'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MAX_OPTIONS = 6;

// Chapter Test defaults; stored per chapter in chapter_modules.settings_json
const CHAPTER_TEST_DEFAULTS = { questionCount: 20, timeLimitMin: 30, passPercent: 70, useQuizBank: true };

function normalizeTestSettings(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const clampInt = (v, min, max, def) => {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, n));
  };
  return {
    questionCount: clampInt(p.questionCount, 5, 100, CHAPTER_TEST_DEFAULTS.questionCount),
    timeLimitMin: clampInt(p.timeLimitMin, 0, 180, CHAPTER_TEST_DEFAULTS.timeLimitMin),
    passPercent: clampInt(p.passPercent, 1, 100, CHAPTER_TEST_DEFAULTS.passPercent),
    useQuizBank: p.useQuizBank === undefined ? CHAPTER_TEST_DEFAULTS.useQuizBank : Boolean(p.useQuizBank)
  };
}
const MISTAKE_CATEGORIES = ['concept', 'calculation', 'reading', 'condition'];
const LEVELS = ['basic', 'medium', 'advanced'];

const MAX_TEXT = 20000;

function cleanText(value, max) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').trim().slice(0, max || MAX_TEXT);
}

function isHttpUrl(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

function requireFields(out, fields, errors) {
  for (const f of fields) {
    if (!out[f]) errors.push(`"${f}" is required`);
  }
}

const NORMALIZERS = {
  // Theory block: one section of a topic. Markdown + LaTeX (\( \) and \[ \]).
  theory(p, errors) {
    const out = {
      heading: cleanText(p.heading, 255),
      kind: cleanText(p.kind, 30) || 'text', // text | definition | theorem | note
      body_md: cleanText(p.body_md)
    };
    requireFields(out, ['heading', 'body_md'], errors);
    return out;
  },

  video(p, errors) {
    const out = {
      title: cleanText(p.title, 255),
      url: cleanText(p.url, 1000),
      youtube_id: null,
      channel: cleanText(p.channel, 255),
      duration_min: Math.max(0, parseInt(p.duration_min, 10) || 0),
      language: cleanText(p.language, 10) || 'vi',
      covers: cleanText(p.covers, 500)
    };
    requireFields(out, ['title', 'url'], errors);
    if (out.url && !isHttpUrl(out.url)) errors.push('"url" must be a valid http(s) link');
    out.youtube_id = out.url ? extractYouTubeId(out.url) : null;
    return out;
  },

  vocabulary(p, errors) {
    const out = {
      term_en: cleanText(p.term_en, 255),
      meaning_vi: cleanText(p.meaning_vi, 255),
      explanation: cleanText(p.explanation, 2000),
      example: cleanText(p.example, 2000)
    };
    requireFields(out, ['term_en', 'meaning_vi'], errors);
    return out;
  },

  formula(p, errors) {
    const out = {
      group: cleanText(p.group, 255) || 'General',
      name: cleanText(p.name, 255),
      latex: cleanText(p.latex, 4000),
      conditions: cleanText(p.conditions, 2000),
      example: cleanText(p.example, 4000)
    };
    requireFields(out, ['name', 'latex'], errors);
    return out;
  },

  mistake(p, errors) {
    const out = {
      category: MISTAKE_CATEGORIES.includes(p.category) ? p.category : 'concept',
      title: cleanText(p.title, 255),
      wrong: cleanText(p.wrong, 4000),
      right: cleanText(p.right, 4000),
      why: cleanText(p.why, 4000),
      avoid: cleanText(p.avoid, 4000)
    };
    requireFields(out, ['title', 'wrong', 'right'], errors);
    return out;
  },

  example(p, errors) {
    const steps = Array.isArray(p.solution_steps) ? p.solution_steps.map((s) => cleanText(s, 4000)).filter(Boolean) : [];
    const out = {
      title: cleanText(p.title, 255),
      kind: cleanText(p.kind, 255),
      level: LEVELS.includes(p.level) ? p.level : 'medium',
      problem: cleanText(p.problem, 8000),
      hint: cleanText(p.hint, 4000),
      solution_steps: steps,
      answer: cleanText(p.answer, 4000),
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title', 'problem', 'answer'], errors);
    if (steps.length === 0) errors.push('"solution_steps" needs at least one step');
    return out;
  },

  // Single-answer multiple-choice question for the Chapter Test bank. Markdown + LaTeX.
  question(p, errors) {
    const rawOptions = Array.isArray(p.options) ? p.options : [];
    // Keep positions stable (correct_index points into this list): only trailing blanks are dropped.
    const options = rawOptions.map((o) => cleanText(o, 2000));
    while (options.length && !options[options.length - 1]) options.pop();
    const correct = Number(p.correct_index);
    const out = {
      question: cleanText(p.question, 8000),
      options,
      correct_index: Number.isInteger(correct) ? correct : -1,
      explanation: cleanText(p.explanation, 8000),
      difficulty: DIFFICULTIES.includes(p.difficulty) ? p.difficulty : 'medium',
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['question'], errors);
    if (options.length > MAX_OPTIONS) errors.push(`at most ${MAX_OPTIONS} options are allowed`);
    if (options.some((o) => !o)) errors.push('options cannot be blank (remove the empty option in the middle)');
    if (options.length < 2) errors.push('a question needs at least 2 non-empty options');
    if (out.correct_index < 0 || out.correct_index >= options.length) {
      errors.push('the correct answer must point to one of the options');
    }
    const seen = new Set();
    for (const o of options) {
      const k = o.toLowerCase();
      if (seen.has(k)) { errors.push('options must be different from each other'); break; }
      seen.add(k);
    }
    return out;
  }
};

function normalizeItemPayload(type, payload) {
  const errors = [];
  if (!ITEM_TYPES.includes(type)) {
    return { ok: false, payload: null, errors: [`Unknown item type "${type}"`] };
  }
  const p = payload && typeof payload === 'object' ? payload : {};
  const out = NORMALIZERS[type](p, errors);
  return { ok: errors.length === 0, payload: out, errors };
}

module.exports = {
  MODULES,
  SUBJECT_MODULE_PRESETS,
  ITEM_TYPES,
  MISTAKE_CATEGORIES,
  LEVELS,
  DIFFICULTIES,
  MAX_OPTIONS,
  CHAPTER_TEST_DEFAULTS,
  normalizeTestSettings,
  normalizeItemPayload,
  isHttpUrl
};
