/**
 * backend/controllers/chapterController.js
 * Read API for the Chapter-based Learning Engine.
 *   GET /api/chapters/:id  → full chapter page payload
 * The subject-level chapter list is embedded in GET /api/subjects/:identifier (field `chapterLearning`).
 */

const { getChapterDetail } = require('../services/chapterLearningService');

exports.getChapter = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid chapter id.' });
  }
  try {
    const detail = await getChapterDetail(id, req.user);
    if (!detail) {
      return res.status(404).json({ error: 'Chapter not found or not published yet.' });
    }
    res.json(Object.assign({ success: true }, detail));
  } catch (err) {
    console.error('[ChapterController] getChapter failed:', err);
    res.status(500).json({ error: 'Failed to load chapter.' });
  }
};
