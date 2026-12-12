const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const userController = require('../controllers/userController');
const { verifyToken } = require('../middlewares/authMiddleware');
const {
  changePasswordOtpRateLimiter,
  changePasswordSubmitRateLimiter
} = require('../middlewares/rateLimiter');

// === CẤU HÌNH UPLOAD ẢNH NỀN CÁ NHÂN (CUSTOM BACKGROUND) ===
const bgUploadDir = path.join(__dirname, '../../document/uploads/backgrounds');
if (!fs.existsSync(bgUploadDir)) {
  fs.mkdirSync(bgUploadDir, { recursive: true });
}

const bgStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, bgUploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const uid = req.user && req.user.id ? req.user.id : 'u';
    const randomName = `bg_${uid}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    cb(null, randomName);
  }
});

const allowedBgMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const allowedBgExt = ['.jpg', '.jpeg', '.png', '.webp'];

const bgFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedBgMime.includes(file.mimetype) && allowedBgExt.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and WebP images are supported.'), false);
  }
};

const uploadBg = multer({
  storage: bgStorage,
  fileFilter: bgFileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // Max 5MB
});

function handleBackgroundUpload(req, res, next) {
  uploadBg.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Image size exceeds the 5MB limit.' });
      }
      return res.status(400).json({ error: 'Upload failed: ' + err.message });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}

router.get('/me', verifyToken, userController.getMe);
router.get('/streak', verifyToken, userController.getStreak);
router.put('/profile', verifyToken, userController.updateProfile);
router.post('/background', verifyToken, handleBackgroundUpload, userController.uploadBackground);
router.delete('/background', verifyToken, userController.deleteBackground);
router.post('/change-password/request-otp', verifyToken, changePasswordOtpRateLimiter, userController.requestChangePasswordOtp);
router.put('/change-password', verifyToken, changePasswordSubmitRateLimiter, userController.changePassword);
router.post('/change-password', verifyToken, changePasswordSubmitRateLimiter, userController.changePassword);
router.delete('/me', verifyToken, userController.deleteAccount);
router.post('/support', verifyToken, userController.submitSupportTicket);

module.exports = router;
