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
  quick_reference: { labelEn: 'Quick Reference', labelVi: 'Tra cứu nhanh', itemTypes: ['reference', 'formula'] },
  // CSI106
  visual: { labelEn: 'Visual Learning', labelVi: 'Học trực quan', itemTypes: ['visual'] },
  converter: { labelEn: 'Number Converter', labelVi: 'Đổi hệ cơ số', itemTypes: [] },
  // PFP191
  syntax: { labelEn: 'Syntax Reference', labelVi: 'Cú pháp', itemTypes: ['syntax'] },
  code_examples: { labelEn: 'Code Examples', labelVi: 'Ví dụ code', itemTypes: ['code_example'] },
  debugging: { labelEn: 'Debugging', labelVi: 'Sửa lỗi', itemTypes: ['debug'] },
  predict_output: { labelEn: 'Predict Output', labelVi: 'Đoán kết quả', itemTypes: ['predict'] },
  challenges: { labelEn: 'Coding Challenges', labelVi: 'Thử thách code', itemTypes: ['challenge'] },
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
  ],
  // Foundations of Computer Science (CSI106). Number Converter is switched on per chapter (e.g. Numbering Systems).
  csi: [
    { type: 'theory', enabled: true },
    { type: 'visual', enabled: true },
    { type: 'videos', enabled: true },
    { type: 'vocabulary', enabled: true },
    { type: 'quick_reference', enabled: true },
    { type: 'converter', enabled: false },
    { type: 'mistakes', enabled: true },
    { type: 'examples', enabled: true },
    { type: 'practice', enabled: true },
    { type: 'chapter_test', enabled: true }
  ],
  // Programming Fundamentals with Python (PFP191)
  pfp: [
    { type: 'theory', enabled: true },
    { type: 'syntax', enabled: true },
    { type: 'code_examples', enabled: true },
    { type: 'debugging', enabled: true },
    { type: 'predict_output', enabled: true },
    { type: 'challenges', enabled: true },
    { type: 'videos', enabled: true },
    { type: 'vocabulary', enabled: true },
    { type: 'mistakes', enabled: true },
    { type: 'practice', enabled: true },
    { type: 'chapter_test', enabled: true }
  ]
};

const PRESET_LABELS = { math: 'Math (MAE101 style)', csi: 'Computer Science (CSI106 style)', pfp: 'Programming (PFP191 style)' };

const ITEM_TYPES = [
  'theory', 'video', 'vocabulary', 'formula', 'mistake', 'example', 'question',
  'reference', 'visual', 'syntax', 'code_example', 'debug', 'predict', 'challenge'
];
const CODE_LANGUAGES = ['python', 'text'];
const DEBUG_CATEGORIES = ['syntax', 'runtime', 'logic'];
const MAX_CODE = 20000;

// Code keeps its indentation: only line endings are normalised and trailing blank lines removed
function cleanCode(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').replace(/\s+$/, '').replace(/^\n+/, '').slice(0, MAX_CODE);
}

function isImageUrl(value) {
  const v = String(value || '').trim();
  if (!v) return false;
  if (/^\/[^\s]*$/.test(v) && !v.startsWith('//')) return true; // site-relative path, e.g. /uploads/x.png
  return isHttpUrl(v) && v.startsWith('https://');
}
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
  },

  // Quick Reference card (CSI): a table or short list. Markdown with | pipe | tables |.
  reference(p, errors) {
    const out = {
      group: cleanText(p.group, 255) || 'General',
      title: cleanText(p.title, 255),
      body_md: cleanText(p.body_md)
    };
    requireFields(out, ['title', 'body_md'], errors);
    return out;
  },

  // Visual Learning: an image and/or a step-by-step walkthrough (each step = Markdown).
  visual(p, errors) {
    const steps = Array.isArray(p.steps) ? p.steps.map((s) => cleanText(s, 4000)).filter(Boolean).slice(0, 30) : [];
    const out = {
      title: cleanText(p.title, 255),
      image_url: cleanText(p.image_url, 1000),
      alt: cleanText(p.alt, 255),
      body_md: cleanText(p.body_md, 8000),
      steps,
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title'], errors);
    if (out.image_url && !isImageUrl(out.image_url)) errors.push('"image_url" must be an https link or a site path starting with /');
    if (out.image_url && !out.alt) errors.push('"alt" (image description) is required when an image is used');
    if (!out.image_url && !out.body_md && !steps.length) errors.push('Add an image, a description or at least one step');
    return out;
  },

  // Syntax Reference (PFP): one construct with code + explanation.
  syntax(p, errors) {
    const out = {
      group: cleanText(p.group, 255) || 'General',
      title: cleanText(p.title, 255),
      language: CODE_LANGUAGES.includes(p.language) ? p.language : 'python',
      code: cleanCode(p.code),
      explanation_md: cleanText(p.explanation_md, 8000),
      notes: cleanText(p.notes, 2000)
    };
    requireFields(out, ['title', 'code'], errors);
    return out;
  },

  code_example(p, errors) {
    const out = {
      title: cleanText(p.title, 255),
      level: LEVELS.includes(p.level) ? p.level : 'basic',
      problem_md: cleanText(p.problem_md, 8000),
      code: cleanCode(p.code),
      output: cleanCode(p.output),
      explanation_md: cleanText(p.explanation_md, 8000),
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title', 'code'], errors);
    return out;
  },

  debug(p, errors) {
    const out = {
      title: cleanText(p.title, 255),
      category: DEBUG_CATEGORIES.includes(p.category) ? p.category : 'logic',
      buggy_code: cleanCode(p.buggy_code),
      error_message: cleanText(p.error_message, 2000),
      fixed_code: cleanCode(p.fixed_code),
      explanation_md: cleanText(p.explanation_md, 8000),
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title', 'buggy_code', 'fixed_code', 'explanation_md'], errors);
    if (out.buggy_code && out.buggy_code === out.fixed_code) errors.push('"fixed_code" must differ from "buggy_code"');
    return out;
  },

  // Predict Output with an optional trace table written as pipe rows: "line | i | total | output"
  predict(p, errors) {
    const out = {
      title: cleanText(p.title, 255),
      code: cleanCode(p.code),
      answer: cleanCode(p.answer),
      trace: cleanText(p.trace, 8000),
      explanation_md: cleanText(p.explanation_md, 8000),
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title', 'code', 'answer'], errors);
    if (out.trace) {
      const rows = out.trace.split('\n').map((l) => l.trim()).filter(Boolean);
      const widths = new Set(rows.map((l) => l.replace(/^\||\|$/g, '').split('|').length));
      if (rows.length < 2) errors.push('"trace" needs a header row and at least one step');
      else if (widths.size > 1) errors.push('Every "trace" row must have the same number of | columns');
    }
    return out;
  },

  // Coding Challenge: tests are { input, expected } pairs shown to the learner.
  challenge(p, errors) {
    const tests = Array.isArray(p.tests)
      ? p.tests
          .map((t) => ({ input: cleanText(t && t.input, 2000), expected: cleanText(t && t.expected, 2000) }))
          .filter((t) => t.input || t.expected)
          .slice(0, 30)
      : [];
    const hints = Array.isArray(p.hints) ? p.hints.map((h) => cleanText(h, 2000)).filter(Boolean).slice(0, 10) : [];
    const out = {
      title: cleanText(p.title, 255),
      level: LEVELS.includes(p.level) ? p.level : 'basic',
      prompt_md: cleanText(p.prompt_md, 8000),
      function_name: cleanText(p.function_name, 80),
      starter_code: cleanCode(p.starter_code),
      tests,
      hints,
      solution_code: cleanCode(p.solution_code),
      topic_slug: cleanText(p.topic_slug, 80)
    };
    requireFields(out, ['title', 'prompt_md'], errors);
    if (out.function_name && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(out.function_name)) errors.push('"function_name" must be a valid Python name');
    if (!tests.length) errors.push('Add at least one test case');
    if (tests.some((t) => !t.expected)) errors.push('Every test case needs an expected result');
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
  PRESET_LABELS,
  ITEM_TYPES,
  DEBUG_CATEGORIES,
  MISTAKE_CATEGORIES,
  LEVELS,
  DIFFICULTIES,
  MAX_OPTIONS,
  CHAPTER_TEST_DEFAULTS,
  normalizeTestSettings,
  normalizeItemPayload,
  isHttpUrl
};
