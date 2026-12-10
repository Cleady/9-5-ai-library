const express = require('express');
const router = express.Router();
const studyCommentController = require('../controllers/studyCommentController');
const { verifyToken, canWriteCommunity } = require('../middlewares/authMiddleware');
const { commentRateLimiter } = require('../middlewares/rateLimiter');

// Xem danh sách báo cáo của chính mình (Member trở lên)
router.get('/my-reports', verifyToken, studyCommentController.getMyReports);

// Danh sách bình luận theo câu hỏi (bắt buộc xác thực để chặn hoàn toàn tài khoản bị ban)
router.get('/', verifyToken, studyCommentController.getQuestionComments);

// Tạo bình luận / trả lời / báo lỗi (có rate limit + chặn pending/banned)
router.post('/', verifyToken, canWriteCommunity, commentRateLimiter, studyCommentController.createQuestionComment);

// Sửa / Xóa / Thích bình luận
router.put('/:id', verifyToken, canWriteCommunity, studyCommentController.updateQuestionComment);
router.delete('/:id', verifyToken, studyCommentController.deleteQuestionComment);
router.post('/:id/like', verifyToken, canWriteCommunity, studyCommentController.toggleCommentLike);

module.exports = router;
