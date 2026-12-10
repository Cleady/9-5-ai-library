const express = require('express');
const router = express.Router();
const feedbackController = require('../controllers/feedbackController');
const { verifyToken, isFeedbackStaff, isOwner, canWriteCommunity } = require('../middlewares/authMiddleware');
const { feedbackWriteRateLimiter } = require('../middlewares/rateLimiter');

// Quyền hiện tại & danh sách nhân sự có thể được phân công
router.get('/permissions', verifyToken, feedbackController.getPermissions);

// Cấu hình phân quyền Developer/Staff (chỉ Owner)
router.get('/settings', verifyToken, isOwner, feedbackController.getFeedbackSettings);
router.put('/settings', verifyToken, isOwner, feedbackController.updateFeedbackSettings);

// Thống kê tổng quan & phân tích (Owner, Admin, Staff, Developer)
router.get('/overview', verifyToken, isFeedbackStaff, feedbackController.getOverview);

// Danh sách issue có lọc / tìm kiếm / phân trang (Owner, Admin, Staff, Developer)
router.get('/issues', verifyToken, isFeedbackStaff, feedbackController.getIssues);

// Chi tiết 1 issue (Feedback staff theo phạm vi quyền HOẶC chính học viên đã báo cáo - lọc bỏ internal notes)
router.get('/issues/:id', verifyToken, feedbackController.getIssueDetail);

// Cập nhật trạng thái, ưu tiên, phân công, ghi chú giải quyết (enforce từng quyền theo role)
router.put('/issues/:id', verifyToken, isFeedbackStaff, feedbackWriteRateLimiter, feedbackController.updateIssue);

// Đánh dấu báo cáo đã xử lý ("Mark as Fixed") kèm Resolution Note bắt buộc & lưu danh tính người xử lý bất biến
router.post('/issues/:id/resolve', verifyToken, isFeedbackStaff, feedbackWriteRateLimiter, feedbackController.resolveIssue);

// Thêm phản hồi công khai hoặc ghi chú nội bộ
router.post('/issues/:id/messages', verifyToken, canWriteCommunity, feedbackWriteRateLimiter, feedbackController.addIssueMessage);

module.exports = router;
