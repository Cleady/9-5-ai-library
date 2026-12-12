const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const {
  authRateLimiter,
  registerOtpRateLimiter,
  registerVerifyRateLimiter,
  forgotPasswordRateLimiter,
  verifyOtpRateLimiter,
  resetPasswordRateLimiter
} = require('../middlewares/rateLimiter');

router.post('/login', authRateLimiter, authController.login);
router.post('/register', registerOtpRateLimiter, authController.register);
router.post('/register/request-otp', registerOtpRateLimiter, authController.requestRegisterOtp);
router.post('/register/resend-otp', registerOtpRateLimiter, authController.resendRegisterOtp);
router.post('/register/verify-otp', registerVerifyRateLimiter, authController.verifyRegisterOtp);
router.post('/forgot-password', forgotPasswordRateLimiter, authController.forgotPassword);
router.post('/verify-otp', verifyOtpRateLimiter, authController.verifyOtp);
router.post('/reset-password', resetPasswordRateLimiter, authController.resetPassword);

module.exports = router;
