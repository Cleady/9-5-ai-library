const express = require('express');
const router = express.Router();
const moderationController = require('../controllers/moderationController');
const { verifyToken, isStaffAdminOwner } = require('../middlewares/authMiddleware');

// GET /api/admin/reports - Xem danh sách báo cáo vi phạm (Staff, Admin, Owner)
router.get('/reports', verifyToken, isStaffAdminOwner, moderationController.getReports);

// PUT /api/admin/reports/:id - Xử lý báo cáo vi phạm: remove/hide, dismiss, feedback, restore, delete (Staff, Admin, Owner)
router.put('/reports/:id', verifyToken, isStaffAdminOwner, moderationController.handleReport);

// POST /api/admin/reports/:id/feedback - Gửi thông báo phản hồi trực tiếp cho Người báo cáo / Tác giả / Cả hai (Staff, Admin, Owner)
router.post('/reports/:id/feedback', verifyToken, isStaffAdminOwner, moderationController.sendReportFeedback);

module.exports = router;
