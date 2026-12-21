/**
 * backend/routes/chapterRoutes.js
 * Chapter-based Learning routes (authenticated, non-banned users).
 */

const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middlewares/authMiddleware');
const chapterController = require('../controllers/chapterController');

router.get('/:id', verifyToken, chapterController.getChapter);
router.post('/:id/progress', verifyToken, chapterController.saveProgress);
router.get('/:id/test-attempts', verifyToken, chapterController.listTestAttempts);
router.post('/:id/test-attempts', verifyToken, chapterController.saveTestAttempt);

module.exports = router;
