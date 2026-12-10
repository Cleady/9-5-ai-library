/**
 * backend/routes/searchRoutes.js
 * Định tuyến API tìm kiếm toàn cục (Global Search)
 */

const express = require('express');
const router = express.Router();
const searchController = require('../controllers/searchController');
const { searchRateLimiter } = require('../middlewares/rateLimiter');
const { verifyToken } = require('../middlewares/authMiddleware');

// Endpoint tìm kiếm toàn cục: bắt buộc xác thực (chặn hoàn toàn tài khoản bị banned)
router.get('/', searchRateLimiter, verifyToken, searchController.globalSearch);

module.exports = router;
