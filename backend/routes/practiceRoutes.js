const express = require('express');
const router = express.Router();
const practiceController = require('../controllers/practiceController');
const { verifyToken, isStaffAdminOwner } = require('../middlewares/authMiddleware');

// Lấy danh sách bản chỉnh sửa câu hỏi (áp dụng cho mọi tài khoản đã đăng nhập)
router.get('/overrides', verifyToken, practiceController.getOverrides);

// Chỉnh sửa câu hỏi trực tiếp vào file .tex gốc & tự động rebuild (chỉ Staff, Admin, Owner)
router.put('/questions', verifyToken, isStaffAdminOwner, practiceController.updateQuestionTex);

// Lưu hoặc cập nhật bản chỉnh sửa câu hỏi (chỉ Staff, Admin, Owner)
router.put('/overrides', verifyToken, isStaffAdminOwner, practiceController.upsertOverride);

// Xóa bản chỉnh sửa để khôi phục câu hỏi về bản gốc tĩnh (chỉ Staff, Admin, Owner)
router.delete('/overrides/:quizKey/:questionKey', verifyToken, isStaffAdminOwner, practiceController.deleteOverride);

module.exports = router;
