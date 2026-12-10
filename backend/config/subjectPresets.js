/**
 * backend/config/subjectPresets.js
 * Nguồn cấu hình chuẩn (Single Source of Truth) cho Icon & Màu nền Pastel của các môn học
 * trong dự án 9.5 AI Club.
 *
 * Lưu ý: Giữ đúng tên file ảnh trong assets/icon/ (kể cả artificial-intellegence.png).
 */

const fs = require('fs');
const path = require('path');

const QUIZZES_INDEX_PATH = path.resolve(__dirname, '../data/quizzes-index.json');

// Danh sách icon chuẩn (11 icon: 9 icon môn + 2 icon dự phòng)
const ICON_PRESETS = {
  chip: {
    key: 'chip',
    label: 'Hardware / Chip',
    legacyAlias: 'subject1-icon',
    src: '/assets/icon/chip.png',
    filter: 'none'
  },
  math: {
    key: 'math',
    label: 'Mathematics (Purple)',
    legacyAlias: 'subject2-icon',
    src: '/assets/icon/math.png',
    filter: 'none'
  },
  program: {
    key: 'program',
    label: 'Programming',
    legacyAlias: 'subject3-icon',
    src: '/assets/icon/program.png',
    filter: 'none'
  },
  data: {
    key: 'data',
    label: 'Database',
    legacyAlias: 'subject4-icon',
    src: '/assets/icon/data.png',
    filter: 'none'
  },
  mas_green: {
    key: 'mas_green',
    label: 'Algorithms / Graph',
    legacyAlias: 'subject5-icon',
    src: '/assets/icon/mas_green.png',
    filter: 'none'
  },
  soft: {
    key: 'soft',
    label: 'Computer Science',
    legacyAlias: 'subject6-icon',
    src: '/assets/icon/soft.png',
    filter: 'none'
  },
  math_rose: {
    key: 'math_rose',
    label: 'Engineering Math (Rose)',
    legacyAlias: 'subject7-icon',
    src: '/assets/icon/math.png',
    filter: 'hue-rotate(65deg)'
  },
  japanese: {
    key: 'japanese',
    label: 'Japanese',
    legacyAlias: 'subject8-icon',
    src: '/assets/icon/japanese_icon.png',
    filter: 'none'
  },
  ai: {
    key: 'ai',
    label: 'Artificial Intelligence',
    legacyAlias: 'subject9-icon',
    src: '/assets/icon/Better_Icon/artificial-intellegence.png',
    filter: 'none'
  },
  book: {
    key: 'book',
    label: 'General Subject',
    legacyAlias: null,
    src: '/assets/icon/book.png',
    filter: 'none'
  },
  mas: {
    key: 'mas',
    label: 'Statistics / Modeling',
    legacyAlias: null,
    src: '/assets/icon/mas.png',
    filter: 'none'
  }
};

const LEGACY_ICON_MAP = {
  'subject1-icon': 'chip',
  'subject2-icon': 'math',
  'subject3-icon': 'program',
  'subject4-icon': 'data',
  'subject5-icon': 'mas_green',
  'subject6-icon': 'soft',
  'subject7-icon': 'math_rose',
  'subject8-icon': 'japanese',
  'subject9-icon': 'ai'
};

// Các cặp màu nền pastel chuẩn
const COLOR_PRESETS = [
  { key: 'blue', label: 'Soft Blue', from: '#dbeafe', to: '#bfdbfe' },
  { key: 'teal', label: 'Soft Teal', from: '#ccfbf1', to: '#99f6e4' },
  { key: 'green', label: 'Soft Green', from: '#dcfce7', to: '#bbf7d0' },
  { key: 'purple', label: 'Soft Purple', from: '#ede9fe', to: '#ddd6fe' },
  { key: 'rose', label: 'Soft Rose', from: '#ffe4e6', to: '#fecdd3' },
  { key: 'pink', label: 'Soft Pink', from: '#fce7f3', to: '#fbcfe8' },
  { key: 'indigo', label: 'Soft Indigo', from: '#e0e7ff', to: '#c7d2fe' },
  { key: 'amber', label: 'Soft Amber', from: '#fef3c7', to: '#fde68a' }
];

// 9 canonical subjects with standard pastel palette & English metadata
const CANONICAL_SUBJECTS = [
  {
    code: 'CEA201',
    name: 'CEA201',
    title: 'Computer Organization and Architecture',
    term: 'Term 2',
    description: 'Digital logic, processor architecture, memory hierarchy, and low-level system organization.',
    icon: 'chip',
    gradient_from: '#dbeafe',
    gradient_to: '#bfdbfe',
    status: 'active'
  },
  {
    code: 'DBI202',
    name: 'DBI202',
    title: 'Database Systems',
    term: 'Term 2',
    description: 'Relational data modeling, SQL querying, normalization, indexing, and transaction management.',
    icon: 'data',
    gradient_from: '#ccfbf1',
    gradient_to: '#99f6e4',
    status: 'active'
  },
  {
    code: 'PFP191',
    name: 'PFP191',
    title: 'Programming Fundamentals',
    term: 'Term 1',
    description: 'Core programming concepts, data structures, control flow, and problem solving with Python.',
    icon: 'program',
    gradient_from: '#dbeafe',
    gradient_to: '#bfdbfe',
    status: 'active'
  },
  {
    code: 'CSD203',
    name: 'CSD203',
    title: 'Data Structures and Algorithms',
    term: 'Term 3',
    description: 'Linear structures, trees, graphs, sorting, searching, and algorithmic complexity analysis.',
    icon: 'mas_green',
    gradient_from: '#dcfce7',
    gradient_to: '#bbf7d0',
    status: 'active'
  },
  {
    code: 'CSI106',
    name: 'CSI106',
    title: 'Foundations of Computer Science',
    term: 'Term 1',
    description: 'Computing fundamentals, binary representation, operating systems, networking, and software principles.',
    icon: 'soft',
    gradient_from: '#fce7f3',
    gradient_to: '#fbcfe8',
    status: 'active'
  },
  {
    code: 'MAD101',
    name: 'MAD101',
    title: 'Discrete Mathematics',
    term: 'Term 2',
    description: 'Logic, set theory, combinatorics, graph theory, and discrete structures for computer science.',
    icon: 'math',
    gradient_from: '#ede9fe',
    gradient_to: '#ddd6fe',
    status: 'active'
  },
  {
    code: 'MAE101',
    name: 'MAE101',
    title: 'Mathematics for Engineering',
    term: 'Term 1',
    description: 'Calculus, linear algebra, and differential equations applied to engineering and computing.',
    icon: 'math_rose',
    gradient_from: '#ffe4e6',
    gradient_to: '#fecdd3',
    status: 'active'
  },
  {
    code: 'JPD113',
    name: 'JPD113',
    title: 'Elementary Japanese 1 - A1.1',
    term: 'Term 3',
    description: 'Foundational Japanese script (Hiragana, Katakana), basic grammar, and everyday communication.',
    icon: 'japanese',
    gradient_from: '#fce7f3',
    gradient_to: '#fbcfe8',
    status: 'active'
  },
  {
    code: 'AIG202c',
    name: 'AIG202c',
    title: 'AI Foundation IBM',
    term: 'Term 3',
    description: 'Core artificial intelligence concepts, machine learning workflows, neural networks, and AI ethics.',
    icon: 'ai',
    gradient_from: '#e0e7ff',
    gradient_to: '#c7d2fe',
    status: 'active'
  }
];

const CANONICAL_BY_CODE = {};
for (const s of CANONICAL_SUBJECTS) {
  CANONICAL_BY_CODE[s.code.toUpperCase()] = s;
}

// Các cặp gradient chói/cũ từng lưu trong DB trước khi chuẩn hóa sang pastel
const LEGACY_BRIGHT_GRADIENTS = new Set([
  '#e0f6ff|#8ad8ff',
  '#d6ffed|#58feb6',
  '#38bdf8|#0284c7'
]);

function normalizeSubjectCode(code) {
  return String(code || '').trim().replace(/\s+/g, '').toUpperCase();
}

function getCanonicalSubject(code) {
  return CANONICAL_BY_CODE[normalizeSubjectCode(code)] || null;
}

function normalizeIconKey(rawIcon, subjectCode) {
  const s = String(rawIcon || '').trim();
  if (s && ICON_PRESETS[s]) return s;
  if (s && LEGACY_ICON_MAP[s]) return LEGACY_ICON_MAP[s];

  // Fallback theo mã môn chuẩn nếu rawIcon trống hoặc không hợp lệ
  const canonical = getCanonicalSubject(subjectCode);
  if (canonical) return canonical.icon;
  return 'book';
}

function isLegacyBrightGradient(from, to) {
  const pair = `${String(from || '').trim().toLowerCase()}|${String(to || '').trim().toLowerCase()}`;
  return LEGACY_BRIGHT_GRADIENTS.has(pair);
}

function resolveDefaultVisual(code, rawIcon, rawFrom, rawTo) {
  const canonical = getCanonicalSubject(code);
  const icon = normalizeIconKey(rawIcon, code);
  const gradient_from = (rawFrom && String(rawFrom).trim()) || (canonical ? canonical.gradient_from : '#dbeafe');
  const gradient_to = (rawTo && String(rawTo).trim()) || (canonical ? canonical.gradient_to : '#bfdbfe');
  return { icon, gradient_from, gradient_to };
}

const VIETNAMESE_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

const LEGACY_TERM_MAP = {
  'kỳ i': 'Term 1',
  'kỳ 1': 'Term 1',
  'ky i': 'Term 1',
  'ky 1': 'Term 1',
  'kỳ ii': 'Term 2',
  'kỳ 2': 'Term 2',
  'ky ii': 'Term 2',
  'ky 2': 'Term 2',
  'kỳ iii': 'Term 3',
  'kỳ 3': 'Term 3',
  'ky iii': 'Term 3',
  'ky 3': 'Term 3',
  'kỳ iv': 'Term 4',
  'kỳ 4': 'Term 4',
  'ky iv': 'Term 4',
  'ky 4': 'Term 4',
  'kỳ v': 'Term 5',
  'kỳ 5': 'Term 5',
  'ky v': 'Term 5',
  'ky 5': 'Term 5',
  'kỳ vi': 'Term 6',
  'kỳ 6': 'Term 6',
  'ky vi': 'Term 6',
  'ky 6': 'Term 6',
  'kỳ vii': 'Term 7',
  'kỳ 7': 'Term 7',
  'ky vii': 'Term 7',
  'ky 7': 'Term 7',
  'kỳ viii': 'Term 8',
  'kỳ 8': 'Term 8',
  'ky viii': 'Term 8',
  'ky 8': 'Term 8',
  'kỳ ix': 'Term 9',
  'kỳ 9': 'Term 9',
  'ky ix': 'Term 9',
  'ky 9': 'Term 9'
};

function hasVietnameseDiacritics(str) {
  return VIETNAMESE_DIACRITIC_RE.test(String(str || ''));
}

function normalizeTermLabel(rawTerm, fallbackTerm = 'Term 2') {
  const s = String(rawTerm || '').trim();
  if (!s) return fallbackTerm;
  const mapped = LEGACY_TERM_MAP[s.toLowerCase()];
  if (mapped) return mapped;
  return s;
}

function readQuizzesIndexFresh() {
  try {
    if (fs.existsSync(QUIZZES_INDEX_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(QUIZZES_INDEX_PATH, 'utf8'));
      return {
        generatedAt: parsed.generatedAt || null,
        subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
        quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : []
      };
    }
  } catch (err) {
    console.warn('[subjectPresets] Unable to read quizzes-index.json:', err.message);
  }
  return { generatedAt: null, subjects: [], quizzes: [] };
}

module.exports = {
  ICON_PRESETS,
  LEGACY_ICON_MAP,
  COLOR_PRESETS,
  CANONICAL_SUBJECTS,
  CANONICAL_BY_CODE,
  LEGACY_BRIGHT_GRADIENTS,
  QUIZZES_INDEX_PATH,
  normalizeSubjectCode,
  getCanonicalSubject,
  normalizeIconKey,
  isLegacyBrightGradient,
  resolveDefaultVisual,
  hasVietnameseDiacritics,
  normalizeTermLabel,
  readQuizzesIndexFresh
};
