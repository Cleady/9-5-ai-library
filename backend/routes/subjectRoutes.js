/**
 * backend/routes/subjectRoutes.js
 * Protected routes for Subject Center (requires valid non-banned JWT via verifyToken).
 */

const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middlewares/authMiddleware');
const subjectController = require('../controllers/subjectController');

// All Subject Center endpoints require authenticated, non-banned user
router.get('/', verifyToken, subjectController.getAllSubjects);
router.get('/:identifier', verifyToken, subjectController.getSubjectDetail);

module.exports = router;
