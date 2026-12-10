/**
 * backend/utils/texQuestionSync.js
 *
 * Engine đồng bộ chỉnh sửa câu hỏi Practice trực tiếp ngược vào file .tex gốc
 * (hỗ trợ cả 4 định dạng macro LaTeX của 7 môn .tex + 2 môn toán JSON/JS MAD101 & MAE101),
 * kèm:
 *  - Validate cú pháp LaTeX cơ bản (cân bằng { }, $, $$, \( \), \[ \])
 *  - Mutex/queue ghi file tuần tự theo đường dẫn file (chống xung đột đồng thời)
 *  - Dry-run parser in-memory trước khi ghi (hủy ghi nếu parse lỗi)
 *  - Ghi atomic (.tmp -> rename)
 *  - Tự động chạy lại build pipeline (js/practice-data*.js + quizzes-index.json)
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');
const {
  rootDir,
  getSubjectConfigById,
  resolveSubjectTexFile,
  extractBalancedMacro,
  readCurrentPracticeData,
  writeFileAtomic,
  parseTexContent,
  buildSubjectFromTex
} = require('../../tools/quiz-build/build_subject_quiz');

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

// Hàng đợi mutex tuần tự theo từng file path (và khóa build practice-data.js)
const fileLocks = new Map();

function withLock(lockKey, taskFn) {
  const prev = fileLocks.get(lockKey) || Promise.resolve();
  let releaseNext;
  const current = new Promise((resolve) => {
    releaseNext = resolve;
  });
  const chained = prev.then(() => current);
  fileLocks.set(lockKey, chained);

  return prev
    .catch(() => {})
    .then(() => taskFn())
    .finally(() => {
      releaseNext();
      if (fileLocks.get(lockKey) === chained) {
        fileLocks.delete(lockKey);
      }
    });
}

class LatexValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LatexValidationError';
    this.statusCode = 400;
  }
}

/**
 * Loại bỏ các khối code (```...``` và `...`) trước khi kiểm tra cú pháp LaTeX
 * để không báo nhầm với dấu {} hoặc $ trong code Python/SQL/Shell.
 */
function stripCodeForLatexCheck(text) {
  if (!text) return '';
  let s = String(text);
  s = s.replace(/```[a-z0-9_-]*\n?[\s\S]*?```/g, ' ');
  s = s.replace(/`[^`\n]+`/g, ' ');
  return s;
}

/**
 * Kiểm tra cân bằng dấu ngoặc nhọn { }, dấu $, $$, \( \), \[ \] của LaTeX cơ bản
 */
function validateLatexSyntax(text, fieldLabel) {
  if (!text) return;
  const s = stripCodeForLatexCheck(text);

  // 1. Kiểm tra cân bằng dấu ngoặc nhọn { } (bỏ qua \{ và \})
  let braceDepth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      braceDepth--;
      if (braceDepth < 0) {
        throw new LatexValidationError(
          `Unbalanced curly braces { } in ${fieldLabel}: found an extra closing "}".`
        );
      }
    }
  }
  if (braceDepth > 0) {
    throw new LatexValidationError(
      `Unbalanced curly braces { } in ${fieldLabel}: missing ${braceDepth} closing "}".`
    );
  }

  // 2. Kiểm tra cân bằng cặp $$ và $ (bỏ qua \$)
  const noEscapedDollar = s.replace(/\\\$/g, '  ');
  const doubleMatches = noEscapedDollar.match(/\$\$/g) || [];
  if (doubleMatches.length % 2 !== 0) {
    throw new LatexValidationError(
      `Unbalanced "$$" display math delimiter in ${fieldLabel}. Please close every "$$" block.`
    );
  }
  const withoutDouble = noEscapedDollar.replace(/\$\$[\s\S]*?\$\$/g, ' ');
  const singleMatches = withoutDouble.match(/\$/g) || [];
  if (singleMatches.length % 2 !== 0) {
    throw new LatexValidationError(
      `Unbalanced "$" math delimiter in ${fieldLabel}. Close the formula with "$" or escape literal dollar signs as "\\$".`
    );
  }

  // 3. Kiểm tra cân bằng \( \) và \[ \]
  const openInline = (s.match(/\\\(/g) || []).length;
  const closeInline = (s.match(/\\\)/g) || []).length;
  if (openInline !== closeInline) {
    throw new LatexValidationError(
      `Unbalanced inline math delimiters "\\( ... \\)" in ${fieldLabel} (${openInline} opened, ${closeInline} closed).`
    );
  }

  const openDisplay = (s.match(/\\\[/g) || []).length;
  const closeDisplay = (s.match(/\\\]/g) || []).length;
  if (openDisplay !== closeDisplay) {
    throw new LatexValidationError(
      `Unbalanced display math delimiters "\\[ ... \\]" in ${fieldLabel} (${openDisplay} opened, ${closeDisplay} closed).`
    );
  }
}

/**
 * Chuẩn hóa chuỗi văn bản người dùng nhập sang chuỗi an toàn ghi vào file .tex:
 * - Bảo vệ khối code (chuyển ```...``` sang \begin{codebox} với định dạng choices_env)
 * - Bảo vệ các khối toán học \(...\), \[...\], $$...$$, $...$
 * - Escape dấu % chưa escape thành \% để tránh tạo comment LaTeX làm cắt mất macro đóng
 */
function prepareTextForTex(str, opts = {}) {
  if (!str) return '';
  let s = String(str).replace(/\r\n/g, '\n');

  const placeholders = [];
  function hold(content) {
    const token = `__TEX_HOLD_${placeholders.length}__`;
    placeholders.push(content);
    return token;
  }

  // 1. Bảo vệ fenced code blocks
  s = s.replace(/```([a-z0-9_-]*)\n?([\s\S]*?)```/g, (m, lang, code) => {
    if (opts.useCodebox) {
      return hold(`\n\\begin{codebox}\n${String(code || '').trim()}\n\\end{codebox}\n`);
    }
    return hold(m);
  });

  // 2. Bảo vệ inline code `...`
  s = s.replace(/`[^`\n]+`/g, (m) => hold(m));

  // 3. Bảo vệ các khối toán học LaTeX
  s = s.replace(/\\\[[\s\S]*?\\\]/g, (m) => hold(m));
  s = s.replace(/\\\([\s\S]*?\\\)/g, (m) => hold(m));
  s = s.replace(/\$\$[\s\S]*?\$\$/g, (m) => hold(m));
  s = s.replace(/(?<!\\)\$([^$\n\r]+)(?<!\\)\$/g, (m) => hold(m));

  // 4. Trong CEA201: đổi dấu gạch dưới dài _________ thành \underline{\hspace{1.5cm}} chuẩn gốc
  if (opts.convertBlanks) {
    s = s.replace(/_{5,}/g, '\\underline{\\hspace{1.5cm}}');
  }

  // 5. Escape ký tự % chưa được escape (tránh bị LaTeX coi là comment)
  s = s.replace(/(^|[^\\])%/g, '$1\\%');

  // 6. Khôi phục placeholders
  s = s.replace(/__TEX_HOLD_(\d+)__/g, (_, idx) => placeholders[parseInt(idx, 10)]);

  return s.trim();
}

/**
 * Tách các dòng comment metadata đầu block (\begin{question} của CSD203 / DBI202)
 */
function extractLeadingComments(origBlock) {
  const lines = origBlock.replace(/\r\n/g, '\n').split('\n');
  const comments = [];
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('%')) {
      comments.push(lines[i]);
    } else if (trimmed.length > 0) {
      break;
    }
  }
  return comments;
}

/**
 * Bảo toàn khối hình ảnh / sơ đồ (\begin{center}...\includegraphics...\end{center}, \includegraphics, \figdesc)
 */
function extractDiagramSnippets(origBlock) {
  const snippets = [];
  const norm = origBlock.replace(/\r\n/g, '\n');
  const centerImgRe = /\\begin\{center\}[\s\S]*?(?:\\includegraphics|\\begin\{tikzpicture\})[\s\S]*?\\end\{center\}/g;
  let m;
  while ((m = centerImgRe.exec(norm)) !== null) {
    snippets.push(m[0].trim());
  }
  if (snippets.length === 0) {
    const rawImg = norm.match(/\\includegraphics(?:\[[^\]]*\])?\{[^}]+\}/);
    if (rawImg) snippets.push(rawImg[0].trim());
  }
  const figDesc = norm.match(/\\figdesc\{[^}]*\}/);
  if (figDesc && !snippets.some(s => s.includes(figDesc[0]))) {
    snippets.push(figDesc[0].trim());
  }
  return snippets;
}

/**
 * Serialize lại 1 block câu hỏi sang ĐÚNG cú pháp macro LaTeX của file .tex gốc
 */
function serializeQuestionBlock(format, origBlock, rawQNum, payload, config) {
  const eol = origBlock.includes('\r\n') ? '\r\n' : '\n';
  const correctSet = new Set(payload.correctAnswers);
  const correctLetters = payload.correctAnswers.map(i => LETTERS[i]).join(', ');

  if (format === 'choices_env') {
    // Format CSD203 / DBI202: \begin{question}{num} ... \begin{choices}\choice ...\end{choices} \textbf{Đáp án:} ... \textbf{Giải thích:} ... \end{question}
    const comments = extractLeadingComments(origBlock);
    const diagrams = extractDiagramSnippets(origBlock);
    const qTex = prepareTextForTex(payload.questionText, { useCodebox: true });
    const expTex = prepareTextForTex(payload.explanation || '', { useCodebox: true });

    const lines = [`\\begin{question}{${rawQNum}}`];
    comments.forEach(c => lines.push(c));
    lines.push(qTex);
    diagrams.forEach(d => lines.push(d));
    lines.push('\\begin{choices}');
    payload.options.forEach((opt) => {
      lines.push(`\\choice ${prepareTextForTex(opt, { useCodebox: false })}`);
    });
    lines.push('\\end{choices}');
    lines.push(`\\textbf{Đáp án:} ${correctLetters}`);
    if (expTex) {
      lines.push(`\\textbf{Giải thích:} ${expTex}`);
    }
    lines.push('\\end{question}');
    return lines.join(eol);
  }

  if (format === 'env_macro') {
    // Format JPD113 / AIG202c: \begin{question}{num}[{mcq}] ... \prompt/\text{...} \choice{A}{...} \answer{...} \explain{...} \end{question}
    const openMatch = origBlock.match(/^\\begin\{question\}\{[^}]+\}(?:\{[^}]*\})?/);
    const openLine = openMatch ? openMatch[0] : `\\begin{question}{${rawQNum}}`;
    const usesPromptMacro = Boolean(extractBalancedMacro(origBlock, 'prompt'));
    const sourceM = extractBalancedMacro(origBlock, 'source');
    const confidenceM = extractBalancedMacro(origBlock, 'confidence');
    const evidenceM = extractBalancedMacro(origBlock, 'evidence');
    const sourcesM = extractBalancedMacro(origBlock, 'sources');
    const vocabM = extractBalancedMacro(origBlock, 'vocab');

    const qTex = prepareTextForTex(payload.questionText, { useCodebox: false });
    let cleanExpInput = String(payload.explanation || '').trim();
    // Tránh lặp lại đuôi tự động nối từ \source / \vocab khi parser đọc lại
    if (sourceM) {
      const srcVal = sourceM.content.trim();
      if (srcVal) {
        const escapedSrc = srcVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleanExpInput = cleanExpInput.replace(new RegExp(`\\s*Xuất hiện trong:\\s*${escapedSrc}\\s*$`, 'i'), '').trim();
      }
    }
    if (vocabM) {
      cleanExpInput = cleanExpInput.replace(/\s*\*\*Thuật ngữ\*\*:[\s\S]*$/i, '').trim();
    }
    const expTex = prepareTextForTex(cleanExpInput, { useCodebox: false });

    const lines = [openLine];
    if (sourceM) lines.push(`\\source{${sourceM.content}}`);
    lines.push(usesPromptMacro ? `\\prompt{${qTex}}` : `\\text{${qTex}}`);
    payload.options.forEach((opt, idx) => {
      lines.push(`\\choice{${LETTERS[idx]}}{${prepareTextForTex(opt, { useCodebox: false })}}`);
    });
    lines.push(`\\answer{${correctLetters}}`);
    if (confidenceM) lines.push(`\\confidence{${confidenceM.content}}`);
    if (evidenceM) lines.push(`\\evidence{${evidenceM.content}}`);
    if (sourcesM) lines.push(`\\sources{${sourcesM.content}}`);
    lines.push(`\\explain{${expTex}}`);
    if (vocabM) lines.push(`\\vocab{${vocabM.content}}`);
    lines.push('\\end{question}');
    return lines.join(eol);
  }

  if (format === 'itemize_question') {
    // Format CEA201 / PFP191: \textbf{Question N:} ... \begin{itemize} \item[\textbf{A.}] ... \end{itemize} [+ \noindent\textbf{Giải thích:} ...]
    const diagrams = extractDiagramSnippets(origBlock);
    const qTex = prepareTextForTex(payload.questionText, {
      useCodebox: false,
      convertBlanks: config && config.code === 'CEA201'
    });
    const expTex = prepareTextForTex(payload.explanation || '', { useCodebox: false });

    const lines = [`\\textbf{Question ${rawQNum}:} ${qTex}`];
    if (diagrams.length > 0) {
      lines.push('');
      diagrams.forEach(d => lines.push(d));
    }
    lines.push('');
    lines.push('\\begin{itemize}');
    payload.options.forEach((opt, idx) => {
      const optTex = prepareTextForTex(opt, { useCodebox: false });
      const formattedOpt = correctSet.has(idx) ? `\\textcolor{red}{\\textbf{${optTex}}}` : optTex;
      lines.push(`    \\item[\\textbf{${LETTERS[idx]}.}] ${formattedOpt}`);
    });
    lines.push('\\end{itemize}');
    if (expTex) {
      lines.push(`\\noindent\\textbf{Giải thích:} ${expTex}`);
    }
    return lines.join(eol);
  }

  if (format === 'minipage_enumerate') {
    // Format CSI106: \begin{minipage}{\textwidth} \subsection*{Question N ...} \noindent \textbf{...} \begin{enumerate}[label=\Alph*.] ...
    const subM = origBlock.match(/\\subsection\*\{Question\s+\d+[\s\S]*?\}/i);
    const subLine = subM ? subM[0] : `\\subsection*{Question ${rawQNum}}`;
    const qTex = prepareTextForTex(payload.questionText, { useCodebox: false });
    const expTex = prepareTextForTex(payload.explanation || '', { useCodebox: false });

    const lines = [
      '\\begin{minipage}{\\textwidth}',
      subLine,
      `\\noindent \\textbf{${qTex}}`,
      '',
      '\\begin{enumerate}[label=\\Alph*.]'
    ];
    payload.options.forEach((opt, idx) => {
      const optTex = prepareTextForTex(opt, { useCodebox: false });
      if (correctSet.has(idx)) {
        lines.push(`    \\item \\textbf{${optTex}} \\hfill \\textcolor{blue}{\\textbf{[Correct]}}`);
      } else {
        lines.push(`    \\item ${optTex}`);
      }
    });
    lines.push('\\end{enumerate}');
    lines.push('');
    lines.push(`\\noindent \\textbf{Correct Answer:} \\textcolor{blue}{\\textbf{${correctLetters}}} \\\\[2pt]`);
    lines.push(`\\noindent \\textbf{Explanation:} ${expTex}`);
    lines.push('');
    lines.push('\\par\\vspace{0.3cm}');
    lines.push('\\hrule');
    lines.push('\\vspace{0.3cm}');
    lines.push('\\end{minipage}');
    return lines.join(eol);
  }

  throw new Error(`Unsupported .tex format "${format}" for serialization.`);
}

/**
 * Tách subjectId, quizId, questionId từ cặp (quizKey, questionKey)
 * Hỗ trợ: quizKey = "sub_1_quiz_6" hoặc "6", questionKey = "q_1001" hoặc "1001"
 */
function resolveIdentifiers(quizKey, questionKey) {
  let subjectId = null;
  let quizId = null;
  let questionId = null;

  const qk = String(quizKey || '').trim();
  const subQuizM = qk.match(/^sub_(\d+)_quiz_(\d+)$/i);
  if (subQuizM) {
    subjectId = parseInt(subQuizM[1], 10);
    quizId = parseInt(subQuizM[2], 10);
  } else {
    const plainQuizM = qk.match(/^(?:quiz_)?(\d+)$/i);
    if (plainQuizM) {
      quizId = parseInt(plainQuizM[1], 10);
    }
  }

  const qsk = String(questionKey || '').trim();
  const qIdM = qsk.match(/^(?:q_)?(\d+)$/i);
  if (qIdM) {
    questionId = parseInt(qIdM[1], 10);
  }

  if (subjectId === null && quizId !== null) {
    const currentData = readCurrentPracticeData();
    if (currentData && Array.isArray(currentData.quizzes)) {
      const foundQuiz = currentData.quizzes.find(z => Number(z.id) === quizId);
      if (foundQuiz) subjectId = Number(foundQuiz.subjectId);
    }
  }

  // Fallback nhận diện MAD101 (subjectId 6, quiz 501..530) / MAE101 (subjectId 7, quiz 601..630)
  if (subjectId === null && quizId !== null) {
    if (quizId >= 501 && quizId <= 599) subjectId = 6;
    else if (quizId >= 601 && quizId <= 699) subjectId = 7;
  }

  return { subjectId, quizId, questionId };
}

/**
 * Cập nhật trực tiếp cho 2 môn toán nguồn JSON/JS (MAD101 & MAE101) — không có file .tex
 */
async function updateMathBankQuestion(subjectId, questionId, payload) {
  const fileMap = {
    6: { rel: 'js/practice-data-mad101.js', varName: 'MAD101_QUESTIONS' },
    7: { rel: 'js/practice-data-mae101.js', varName: 'MAE101_QUESTIONS' }
  };
  const info = fileMap[subjectId];
  if (!info) {
    throw new LatexValidationError(`Subject ID ${subjectId} is not configured for editing.`);
  }

  const absPath = path.join(rootDir, info.rel);
  return withLock(absPath, async () => {
    if (!fs.existsSync(absPath)) {
      throw new Error(`Math bank file not found: ${info.rel}`);
    }

    const rawJs = fs.readFileSync(absPath, 'utf8');
    const sandbox = { window: { Lib95: { practice: { data: { questions: [] } } } } };
    vm.createContext(sandbox);
    vm.runInContext(rawJs, sandbox);

    const questions = sandbox.window.Lib95.practice.data.questions;
    const idx = questions.findIndex(q => Number(q.id) === Number(questionId));
    if (idx === -1) {
      throw new LatexValidationError(`Question ID ${questionId} was not found in ${info.rel}.`);
    }

    const beforeObj = JSON.stringify(questions[idx], null, 2);
    const updated = Object.assign({}, questions[idx], {
      text: payload.questionText,
      options: payload.options.slice(),
      correctIndex: payload.correctAnswers[0],
      explanation: payload.explanation || ''
    });

    if (payload.questionType === 'multiple') {
      updated.multiple = true;
      updated.correctIndices = payload.correctAnswers.slice();
    } else {
      delete updated.multiple;
      delete updated.correctIndices;
    }

    questions[idx] = updated;
    const afterObj = JSON.stringify(updated, null, 2);

    const newJs = `;(function () {
  'use strict';
  window.Lib95 = window.Lib95 || {};
  window.Lib95.practice = window.Lib95.practice || {};
  window.Lib95.practice.data = window.Lib95.practice.data || {};
  
  var ${info.varName} = ${JSON.stringify(questions, null, 2)};
  
  if (Array.isArray(window.Lib95.practice.data.questions)) {
    window.Lib95.practice.data.questions = window.Lib95.practice.data.questions.concat(${info.varName});
  } else {
    window.Lib95.practice.data.questions = ${info.varName};
  }
})();
`;

    writeFileAtomic(absPath, newJs);

    // Đồng bộ lại quizzes-index.json
    await withLock('__BUILD_PRACTICE_DATA__', async () => {
      const buildIndexScript = path.join(rootDir, 'tools/build-quiz-index.js');
      execSync(`"${process.execPath}" "${buildIndexScript}"`, { cwd: rootDir, encoding: 'utf8' });
    });

    return {
      mode: 'js_math_bank',
      file: info.rel,
      beforeTex: beforeObj,
      afterTex: afterObj,
      question: updated
    };
  });
}

/**
 * Luồng chính: Chỉnh sửa 1 block câu hỏi trong file .tex nguồn -> Dry-run kiểm tra -> Ghi atomic -> Rebuild practice-data.js & quizzes-index.json
 */
async function updateQuestionInTex({
  quizKey,
  questionKey,
  questionText,
  questionType,
  options,
  correctAnswers,
  explanation
}) {
  // 1. Validate cú pháp LaTeX cơ bản trên toàn bộ các trường văn bản
  validateLatexSyntax(questionText, 'Question text');
  options.forEach((opt, idx) => {
    validateLatexSyntax(opt, `Option ${LETTERS[idx] || (idx + 1)}`);
  });
  if (explanation) {
    validateLatexSyntax(explanation, 'Explanation');
  }

  // 2. Xác định môn học, quiz và questionId
  const { subjectId, quizId, questionId } = resolveIdentifiers(quizKey, questionKey);
  if (!subjectId || !questionId) {
    throw new LatexValidationError(`Cannot map quizKey "${quizKey}" / questionKey "${questionKey}" to a valid subject and question ID.`);
  }

  const payload = {
    questionText,
    questionType,
    options,
    correctAnswers,
    explanation: explanation || ''
  };

  // Trường hợp 2 môn toán nguồn JSON/JS (MAD101 / MAE101)
  if (subjectId === 6 || subjectId === 7) {
    return updateMathBankQuestion(subjectId, questionId, payload);
  }

  // Trường hợp 7 môn có nguồn .tex (CEA201, DBI202, PFP191, CSD203, CSI106, JPD113, AIG202c)
  const config = getSubjectConfigById(subjectId);
  if (!config) {
    throw new LatexValidationError(`Subject ID ${subjectId} does not have a configured .tex source file.`);
  }

  const texFilePath = resolveSubjectTexFile(config);
  if (!texFilePath) {
    throw new LatexValidationError(`Source .tex file not found for subject ${config.code}.`);
  }

  const relativeTexPath = path.relative(rootDir, texFilePath).replace(/\\/g, '/');

  // 3. Khóa ghi tuần tự theo đường dẫn file .tex để chống xung đột đồng thời
  return withLock(texFilePath, async () => {
    const origContent = fs.readFileSync(texFilePath, 'utf8');
    const currentPracticeData = readCurrentPracticeData();
    const existingSubjectQuestions = currentPracticeData
      ? currentPracticeData.questions.filter(q => {
          const subQuizIds = new Set(currentPracticeData.quizzes.filter(z => z.subjectId === config.subjectId).map(z => z.id));
          return subQuizIds.has(q.quizId);
        })
      : [];

    // Parse file .tex gốc để xác định chính xác block câu hỏi cần thay thế
    const origParsed = parseTexContent(origContent, config, {
      silent: true,
      existingSubjectQuestions
    });

    if (origParsed.validationErrors > 0) {
      throw new Error(`Source .tex file (${relativeTexPath}) currently has parse errors: ${origParsed.errors[0]}`);
    }

    const targetBlock = origParsed.blocks.find(b => Number(b.questionId) === Number(questionId));
    if (!targetBlock) {
      throw new LatexValidationError(
        `Question ID ${questionId} (quizKey=${quizKey}) could not be located inside ${relativeTexPath}.`
      );
    }

    // 4. Serialize đúng 1 block câu hỏi sang chuẩn macro của file .tex đó (không ghi đè header/câu khác)
    const newBlock = serializeQuestionBlock(
      origParsed.format,
      targetBlock.rawBlock,
      targetBlock.rawQNum,
      payload,
      config
    );

    const candidateContent =
      origContent.slice(0, targetBlock.startIndex) +
      newBlock +
      origContent.slice(targetBlock.endIndex);

    // 5. Dry-run parse nội dung .tex mới trong bộ nhớ TRƯỚC KHI ghi ra đĩa
    let verifiedParsed;
    try {
      verifiedParsed = parseTexContent(candidateContent, config, {
        silent: true,
        existingSubjectQuestions
      });
    } catch (parseErr) {
      throw new LatexValidationError(`LaTeX parse check failed before writing: ${parseErr.message}`);
    }

    if (verifiedParsed.validationErrors > 0) {
      throw new LatexValidationError(
        `LaTeX syntax verification failed (file NOT modified): ${verifiedParsed.errors.slice(0, 2).join('; ')}`
      );
    }

    if (verifiedParsed.newQuestions.length !== origParsed.newQuestions.length) {
      throw new LatexValidationError(
        `LaTeX structural mismatch detected (expected ${origParsed.newQuestions.length} questions, parsed ${verifiedParsed.newQuestions.length}). File NOT modified.`
      );
    }

    const updatedQuestion = verifiedParsed.newQuestions.find(q => Number(q.id) === Number(questionId));
    if (!updatedQuestion || !Array.isArray(updatedQuestion.options) || updatedQuestion.options.length !== options.length) {
      throw new LatexValidationError(
        'Parsed question after edit does not match submitted options count. Check for unbalanced LaTeX macros or braces.'
      );
    }

    // 6. Ghi file .tex an toàn (atomic write: .tmp -> rename)
    writeFileAtomic(texFilePath, candidateContent);

    // 7. Chạy lại Build Pipeline (cập nhật questions.json, js/practice-data.js, backend/data/quizzes-index.json)
    await withLock('__BUILD_PRACTICE_DATA__', async () => {
      buildSubjectFromTex(config, {
        dryRun: false,
        silent: true,
        texContent: candidateContent,
        preParsed: verifiedParsed
      });
    });

    return {
      mode: 'tex',
      format: origParsed.format,
      subjectCode: config.code,
      file: relativeTexPath,
      quizId: quizId || targetBlock.quizId,
      questionId,
      beforeTex: targetBlock.rawBlock,
      afterTex: newBlock,
      question: updatedQuestion
    };
  });
}

module.exports = {
  LatexValidationError,
  validateLatexSyntax,
  prepareTextForTex,
  serializeQuestionBlock,
  resolveIdentifiers,
  updateQuestionInTex
};
