const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const {
  authRateLimiter,
  registerOtpRateLimiter,
  registerVerifyRateLimiter,
  activationOtpRateLimiter,
  activationCompleteRateLimiter,
  forgotPasswordRateLimiter,
  verifyOtpRateLimiter,
  resetPasswordRateLimiter
} = require('../middlewares/rateLimiter');

router.post('/login', authRateLimiter, authController.login);
router.post('/register', registerOtpRateLimiter, authController.register);
router.post('/register/request-otp', registerOtpRateLimiter, authController.requestRegisterOtp);
router.post('/register/resend-otp', registerOtpRateLimiter, authController.resendRegisterOtp);
router.post('/register/verify-otp', registerVerifyRateLimiter, authController.verifyRegisterOtp);
router.post('/request-activation-otp', activationOtpRateLimiter, authController.requestActivationOtp);
router.post('/complete-activation', activationCompleteRateLimiter, authController.completeActivation);
router.post('/forgot-password', forgotPasswordRateLimiter, authController.forgotPassword);
router.post('/verify-otp', verifyOtpRateLimiter, authController.verifyOtp);
router.post('/reset-password', resetPasswordRateLimiter, authController.resetPassword);

module.exports = router;
