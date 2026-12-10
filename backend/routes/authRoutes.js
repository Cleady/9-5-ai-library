const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const {
  authRateLimiter,
  forgotPasswordRateLimiter,
  verifyOtpRateLimiter,
  resetPasswordRateLimiter
} = require('../middlewares/rateLimiter');

router.post('/login', authRateLimiter, authController.login);
router.post('/register', authRateLimiter, authController.register);
router.post('/forgot-password', forgotPasswordRateLimiter, authController.forgotPassword);
router.post('/verify-otp', verifyOtpRateLimiter, authController.verifyOtp);
router.post('/reset-password', resetPasswordRateLimiter, authController.resetPassword);

module.exports = router;
