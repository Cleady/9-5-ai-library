/**
 * backend/routes/chapterCmsRoutes.js
 * Chapter Learning CMS — mounted at /api/cms.
 * Editors: owner, admin, staff, developer. Reviewer-only actions are enforced in the controller.
 */

const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middlewares/authMiddleware');
const cms = require('../controllers/chapterCmsController');

function isEditor(req, res, next) {
  if (req.user && cms.EDITOR_ROLES.includes(String(req.user.role || '').toLowerCase())) return next();
  return res.status(403).json({ error: 'Only Owner, Admin, Staff or Developer can manage chapter content.' });
}

router.use(verifyToken, isEditor);

router.get('/meta', cms.getMeta);

router.get('/subjects', cms.listSubjects);
router.get('/subjects/:courseId', cms.getSubject);
router.put('/subjects/:courseId/profile', cms.updateProfile);
router.post('/subjects/:courseId/chapters', cms.createChapter);
router.put('/subjects/:courseId/chapter-order', cms.reorderChapters);
router.get('/import-template/:type', cms.importTemplate);
router.post('/subjects/:courseId/import', cms.importCsv);

router.get('/chapters/:id', cms.getChapter);
router.put('/chapters/:id', cms.updateChapter);
router.delete('/chapters/:id', cms.deleteChapter);
router.post('/chapters/:id/status', cms.setChapterStatus);
router.put('/chapters/:id/modules', cms.updateModules);
router.put('/chapters/:id/quizzes', cms.updateQuizzes);
router.put('/chapters/:id/resources', cms.updateResources);
router.post('/chapters/:id/topics', cms.createTopic);
router.put('/chapters/:id/topic-order', cms.reorderTopics);
router.post('/chapters/:id/items', cms.createItem);
router.put('/chapters/:id/item-order', cms.reorderItems);
router.post('/chapters/:id/items-status', cms.bulkItemStatus);

router.put('/topics/:topicId', cms.updateTopic);
router.delete('/topics/:topicId', cms.deleteTopic);

router.put('/items/:itemId', cms.updateItem);
router.delete('/items/:itemId', cms.deleteItem);
router.post('/items/:itemId/status', cms.setItemStatus);

module.exports = router;
