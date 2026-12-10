const db = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { updateQuestionInTex, LatexValidationError } = require('../utils/texQuestionSync');

const KEY_REGEX = /^[A-Za-z0-9_.:-]{1,120}$/;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 8;
const MAX_TEXT_LENGTH = 50000;
const MAX_OPTION_LENGTH = 10000;

function safeParseJsonArray(raw, fallback = []) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (e) {
    return fallback;
  }
}

function formatOverrideRow(row) {
  const options = safeParseJsonArray(row.options_json, []);
  const correctAnswers = safeParseJsonArray(row.correct_answers_json, [])
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v >= 0 && v < options.length);

  return {
    id: row.id,
    quizKey: row.quiz_key,
    questionKey: row.question_key,
    questionText: row.question_text,
    questionType: row.question_type === 'multiple' ? 'multiple' : 'single',
    options,
    correctAnswers,
    explanation: row.explanation !== null && row.explanation !== undefined ? row.explanation : '',
    updatedBy: row.updated_by || null,
    updatedByName: row.updated_by_name || null,
    updatedByRole: row.updated_by_role || null,
    updatedAt: row.updated_at || null
  };
}

/**
 * GET /api/practice/overrides
 * Query hỗ trợ:
 * - ?quizKey=sub_1_quiz_6
 * - ?quizKeys=sub_1_quiz_1,sub_1_quiz_2,...
 */
exports.getOverrides = async (req, res) => {
  try {
    const rawSingle = typeof req.query.quizKey === 'string' ? req.query.quizKey.trim() : '';
    const rawList = typeof req.query.quizKeys === 'string' ? req.query.quizKeys.trim() : '';

    const keysSet = new Set();
    if (rawSingle && KEY_REGEX.test(rawSingle)) {
      keysSet.add(rawSingle);
    }
    if (rawList) {
      rawList.split(',').forEach((item) => {
        const k = item.trim();
        if (k && KEY_REGEX.test(k) && keysSet.size < 200) {
          keysSet.add(k);
        }
      });
    }

    const keys = Array.from(keysSet);
    let sql = `
      SELECT o.id, o.quiz_key, o.question_key, o.question_text, o.question_type,
             o.options_json, o.correct_answers_json, o.explanation,
             o.updated_by, o.updated_at,
             COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS updated_by_name,
             u.role AS updated_by_role
      FROM practice_question_overrides o
      LEFT JOIN users u ON o.updated_by = u.id
    `;
    const params = [];

    if (keys.length > 0) {
      sql += ` WHERE o.quiz_key IN (${keys.map(() => '?').join(',')})`;
      params.push(...keys);
    }

    sql += ' ORDER BY o.updated_at DESC';

    const [rows] = await db.query(sql, params);
    const overrides = rows.map(formatOverrideRow);

    res.json({
      success: true,
      overrides
    });
  } catch (error) {
    console.error('Error getOverrides:', error);
    res.status(500).json({ error: 'Failed to load question overrides.' });
  }
};

/**
 * PUT /api/practice/overrides
 * Tạo hoặc cập nhật bản chỉnh sửa câu hỏi (Staff / Admin / Owner)
 */
exports.upsertOverride = async (req, res) => {
  try {
    const {
      quizKey: rawQuizKey,
      questionKey: rawQuestionKey,
      questionText: rawQuestionText,
      questionType: rawQuestionType,
      options: rawOptions,
      correctAnswers: rawCorrectAnswers,
      explanation: rawExplanation
    } = req.body || {};

    const quizKey = typeof rawQuizKey === 'string' ? rawQuizKey.trim() : '';
    const questionKey = typeof rawQuestionKey === 'string' ? rawQuestionKey.trim() : '';

    if (!quizKey || !KEY_REGEX.test(quizKey)) {
      return res.status(400).json({ error: 'Invalid quizKey identifier.' });
    }
    if (!questionKey || !KEY_REGEX.test(questionKey)) {
      return res.status(400).json({ error: 'Invalid questionKey identifier.' });
    }

    const questionText = typeof rawQuestionText === 'string' ? rawQuestionText.trim() : '';
    if (!questionText) {
      return res.status(400).json({ error: 'Question text cannot be empty.' });
    }
    if (questionText.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ error: 'Question text is too long.' });
    }

    const questionType = rawQuestionType === 'multiple' ? 'multiple' : (rawQuestionType === 'single' ? 'single' : null);
    if (!questionType) {
      return res.status(400).json({ error: 'Question type must be either "single" or "multiple".' });
    }

    if (!Array.isArray(rawOptions)) {
      return res.status(400).json({ error: 'Options must be provided as an array.' });
    }
    if (rawOptions.length < MIN_OPTIONS || rawOptions.length > MAX_OPTIONS) {
      return res.status(400).json({
        error: `A question must have between ${MIN_OPTIONS} and ${MAX_OPTIONS} answer options.`
      });
    }

    const cleanedOptions = [];
    for (let i = 0; i < rawOptions.length; i++) {
      const opt = typeof rawOptions[i] === 'string' ? rawOptions[i].trim() : '';
      if (!opt) {
        return res.status(400).json({ error: `Option ${String.fromCharCode(65 + i)} cannot be empty.` });
      }
      if (opt.length > MAX_OPTION_LENGTH) {
        return res.status(400).json({ error: `Option ${String.fromCharCode(65 + i)} is too long.` });
      }
      cleanedOptions.push(opt);
    }

    if (!Array.isArray(rawCorrectAnswers) || rawCorrectAnswers.length === 0) {
      return res.status(400).json({ error: 'Please select at least one correct answer.' });
    }

    const uniqueCorrectSet = new Set();
    for (let i = 0; i < rawCorrectAnswers.length; i++) {
      const idx = Number(rawCorrectAnswers[i]);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cleanedOptions.length) {
        return res.status(400).json({ error: 'One or more correct answer indices are out of range.' });
      }
      uniqueCorrectSet.add(idx);
    }

    const normalizedCorrect = Array.from(uniqueCorrectSet).sort((a, b) => a - b);

    if (questionType === 'single' && normalizedCorrect.length !== 1) {
      return res.status(400).json({ error: 'Single choice questions must have exactly one correct answer.' });
    }

    const cleanedExplanation = (typeof rawExplanation === 'string' && rawExplanation.trim().length > 0)
      ? rawExplanation.trim().slice(0, MAX_TEXT_LENGTH)
      : null;

    await db.query(
      `INSERT INTO practice_question_overrides
        (quiz_key, question_key, question_text, question_type, options_json, correct_answers_json, explanation, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        question_text = VALUES(question_text),
        question_type = VALUES(question_type),
        options_json = VALUES(options_json),
        correct_answers_json = VALUES(correct_answers_json),
        explanation = VALUES(explanation),
        updated_by = VALUES(updated_by),
        updated_at = CURRENT_TIMESTAMP`,
      [
        quizKey,
        questionKey,
        questionText,
        questionType,
        JSON.stringify(cleanedOptions),
        JSON.stringify(normalizedCorrect),
        cleanedExplanation,
        req.user.id
      ]
    );

    const [rows] = await db.query(
      `SELECT o.id, o.quiz_key, o.question_key, o.question_text, o.question_type,
              o.options_json, o.correct_answers_json, o.explanation,
              o.updated_by, o.updated_at,
              COALESCE(u.full_name, SUBSTRING_INDEX(u.username, '@', 1)) AS updated_by_name,
              u.role AS updated_by_role
       FROM practice_question_overrides o
       LEFT JOIN users u ON o.updated_by = u.id
       WHERE o.quiz_key = ? AND o.question_key = ?
       LIMIT 1`,
      [quizKey, questionKey]
    );

    const saved = rows[0];
    const override = formatOverrideRow(saved);

    recordAudit({
      actorId: req.user.id,
      action: 'practice.question.update',
      targetType: 'practice_question',
      targetId: saved.id,
      details: {
        overrideKey: `${quizKey}:${questionKey}`,
        quizKey,
        questionKey,
        questionType,
        optionCount: cleanedOptions.length,
        correctAnswers: normalizedCorrect,
        hasExplanation: Boolean(cleanedExplanation)
      },
      req
    });

    res.json({
      success: true,
      message: 'Question saved successfully.',
      override
    });
  } catch (error) {
    console.error('Error upsertOverride:', error);
    res.status(500).json({ error: 'Failed to save question override.' });
  }
};

/**
 * DELETE /api/practice/overrides/:quizKey/:questionKey
 * Khôi phục câu hỏi về bản gốc tĩnh (Staff / Admin / Owner)
 */
exports.deleteOverride = async (req, res) => {
  try {
    const quizKey = typeof req.params.quizKey === 'string' ? req.params.quizKey.trim() : '';
    const questionKey = typeof req.params.questionKey === 'string' ? req.params.questionKey.trim() : '';

    if (!quizKey || !KEY_REGEX.test(quizKey) || !questionKey || !KEY_REGEX.test(questionKey)) {
      return res.status(400).json({ error: 'Invalid quizKey or questionKey.' });
    }

    const [existingRows] = await db.query(
      'SELECT id, quiz_key, question_key FROM practice_question_overrides WHERE quiz_key = ? AND question_key = ? LIMIT 1',
      [quizKey, questionKey]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Question override not found.' });
    }

    const existing = existingRows[0];
    await db.query('DELETE FROM practice_question_overrides WHERE id = ?', [existing.id]);

    recordAudit({
      actorId: req.user.id,
      action: 'practice.question.reset',
      targetType: 'practice_question',
      targetId: existing.id,
      details: {
        overrideKey: `${quizKey}:${questionKey}`,
        quizKey,
        questionKey
      },
      req
    });

    res.json({
      success: true,
      message: 'Question restored to original version.',
      quizKey,
      questionKey
    });
  } catch (error) {
    console.error('Error deleteOverride:', error);
    res.status(500).json({ error: 'Failed to reset question override.' });
  }
};

/**
 * PUT /api/practice/questions
 * Chỉnh sửa trực tiếp câu hỏi vào file .tex gốc, dry-run parse kiểm định,
 * ghi atomic và tự động rebuild js/practice-data*.js + quizzes-index.json (Staff / Admin / Owner)
 */
exports.updateQuestionTex = async (req, res) => {
  try {
    const {
      quizKey: rawQuizKey,
      questionKey: rawQuestionKey,
      questionText: rawQuestionText,
      questionType: rawQuestionType,
      options: rawOptions,
      correctAnswers: rawCorrectAnswers,
      explanation: rawExplanation
    } = req.body || {};

    const quizKey = typeof rawQuizKey === 'string' ? rawQuizKey.trim() : '';
    const questionKey = typeof rawQuestionKey === 'string' ? rawQuestionKey.trim() : '';

    if (!quizKey || !KEY_REGEX.test(quizKey)) {
      return res.status(400).json({ error: 'Invalid quizKey identifier.' });
    }
    if (!questionKey || !KEY_REGEX.test(questionKey)) {
      return res.status(400).json({ error: 'Invalid questionKey identifier.' });
    }

    const questionText = typeof rawQuestionText === 'string' ? rawQuestionText.trim() : '';
    if (!questionText) {
      return res.status(400).json({ error: 'Question text cannot be empty.' });
    }
    if (questionText.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ error: 'Question text is too long.' });
    }

    const questionType = rawQuestionType === 'multiple' ? 'multiple' : (rawQuestionType === 'single' ? 'single' : null);
    if (!questionType) {
      return res.status(400).json({ error: 'Question type must be either "single" or "multiple".' });
    }

    if (!Array.isArray(rawOptions)) {
      return res.status(400).json({ error: 'Options must be provided as an array.' });
    }
    if (rawOptions.length < MIN_OPTIONS || rawOptions.length > MAX_OPTIONS) {
      return res.status(400).json({
        error: `A question must have between ${MIN_OPTIONS} and ${MAX_OPTIONS} answer options.`
      });
    }

    const cleanedOptions = [];
    for (let i = 0; i < rawOptions.length; i++) {
      const opt = typeof rawOptions[i] === 'string' ? rawOptions[i].trim() : '';
      if (!opt) {
        return res.status(400).json({ error: `Option ${String.fromCharCode(65 + i)} cannot be empty.` });
      }
      if (opt.length > MAX_OPTION_LENGTH) {
        return res.status(400).json({ error: `Option ${String.fromCharCode(65 + i)} is too long.` });
      }
      cleanedOptions.push(opt);
    }

    if (!Array.isArray(rawCorrectAnswers) || rawCorrectAnswers.length === 0) {
      return res.status(400).json({ error: 'Please select at least one correct answer.' });
    }

    const uniqueCorrectSet = new Set();
    for (let i = 0; i < rawCorrectAnswers.length; i++) {
      const idx = Number(rawCorrectAnswers[i]);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cleanedOptions.length) {
        return res.status(400).json({ error: 'One or more correct answer indices are out of range.' });
      }
      uniqueCorrectSet.add(idx);
    }

    const normalizedCorrect = Array.from(uniqueCorrectSet).sort((a, b) => a - b);
    if (questionType === 'single' && normalizedCorrect.length !== 1) {
      return res.status(400).json({ error: 'Single choice questions must have exactly one correct answer.' });
    }

    const cleanedExplanation = (typeof rawExplanation === 'string' && rawExplanation.trim().length > 0)
      ? rawExplanation.trim().slice(0, MAX_TEXT_LENGTH)
      : '';

    const result = await updateQuestionInTex({
      quizKey,
      questionKey,
      questionText,
      questionType,
      options: cleanedOptions,
      correctAnswers: normalizedCorrect,
      explanation: cleanedExplanation
    });

    // Dọn bản override cũ trong DB (nếu từng có) để bản vừa build từ .tex là nguồn chuẩn duy nhất
    await db.query(
      'DELETE FROM practice_question_overrides WHERE quiz_key = ? AND question_key = ?',
      [quizKey, questionKey]
    ).catch(() => {});

    // Ghi đầy đủ Audit Log kèm before_tex & after_tex để khôi phục khi cần
    recordAudit({
      actorId: req.user.id,
      action: 'practice.tex.update',
      targetType: 'practice_question',
      targetId: Number.isInteger(result.questionId) ? result.questionId : null,
      details: {
        overrideKey: `${quizKey}:${questionKey}`,
        quizKey,
        questionKey,
        mode: result.mode,
        file: result.file,
        before_tex: result.beforeTex,
        after_tex: result.afterTex
      },
      req
    });

    return res.json({
      success: true,
      message: result.mode === 'tex'
        ? 'Saved to .tex and rebuilt successfully.'
        : 'Question saved and rebuilt successfully.',
      mode: result.mode,
      file: result.file,
      question: result.question
    });
  } catch (error) {
    if (error instanceof LatexValidationError || error.statusCode === 400) {
      return res.status(400).json({
        error: error.message,
        code: 'LATEX_VALIDATION_ERROR'
      });
    }
    console.error('Error updateQuestionTex:', error);
    return res.status(500).json({
      error: 'Failed to update source .tex file and rebuild quiz data.'
    });
  }
};
