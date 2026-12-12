const nodemailer = require('nodemailer');

let cachedTransporter = null;
let cachedSignature = '';

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  // Tự động loại bỏ khoảng trắng trong Gmail App Password (VD: "xxxx xxxx xxxx xxxx")
  const pass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const from = String(process.env.SMTP_FROM || '').trim() || user || '9.5 AI Club <no-reply@95ai.io.vn>';

  return { host, port, secure, user, pass, from };
}

function getMissingSmtpVars() {
  const cfg = getSmtpConfig();
  const missing = [];
  if (!cfg.host) missing.push('SMTP_HOST');
  if (!cfg.user) missing.push('SMTP_USER');
  if (!cfg.pass) missing.push('SMTP_PASS');
  return missing;
}

function isSmtpConfigured() {
  return getMissingSmtpVars().length === 0;
}

function getTransporter() {
  const missing = getMissingSmtpVars();
  if (missing.length > 0) {
    const err = new Error(
      `SMTP email service is not configured. Missing environment variable(s): ${missing.join(', ')}`
    );
    err.code = 'SMTP_NOT_CONFIGURED';
    err.missing = missing;
    throw err;
  }

  const cfg = getSmtpConfig();
  const sig = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass.length}`;
  if (cachedTransporter && cachedSignature === sig) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  });
  cachedSignature = sig;

  return cachedTransporter;
}

/**
 * Kiểm tra kết nối thực tới máy chủ SMTP (gọi khi khởi động server hoặc từ script kiểm tra)
 */
async function verifySmtpConnection() {
  const missing = getMissingSmtpVars();
  if (missing.length > 0) {
    const msg = `SMTP is NOT ready — missing environment variable(s): ${missing.join(', ')}`;
    console.error(`❌ [Mailer] ${msg}`);
    return { ok: false, code: 'SMTP_NOT_CONFIGURED', missing, error: msg };
  }

  const cfg = getSmtpConfig();
  try {
    const transporter = getTransporter();
    await transporter.verify();
    console.log(`✅ [Mailer] SMTP connection verified (${cfg.host}:${cfg.port}, secure=${cfg.secure})`);
    return { ok: true, host: cfg.host, port: cfg.port, secure: cfg.secure };
  } catch (err) {
    console.error(
      `❌ [Mailer] SMTP verification failed (host=${cfg.host}:${cfg.port}, code=${err.code || 'UNKNOWN'}, responseCode=${err.responseCode || 'N/A'}):`,
      err.message
    );
    return {
      ok: false,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      code: err.code || 'SMTP_VERIFY_FAILED',
      responseCode: err.responseCode || null,
      error: err.message
    };
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOtpEmailHtml({ title, displayName, introHtml, otp, bullets, footerText }) {
  const safeTitle = escapeHtml(title);
  const safeOtp = escapeHtml(otp);
  const bulletLines = (bullets || []).map((line) => `• ${line}`).join('<br/>\n                ');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f5f8ff;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 8px 24px rgba(15,27,61,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb,#1d4ed8);padding:24px 28px;text-align:center;">
              <div style="font-size:20px;font-weight:800;letter-spacing:0.5px;color:#ffffff;">9.5 AI CLUB</div>
              <div style="font-size:12px;color:#dbeafe;margin-top:4px;">Learn · Build · Grow</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:20px;color:#0f1b3d;">${safeTitle}</h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Hello <strong>${displayName}</strong>,<br/>
                ${introHtml}
              </p>
              <div style="margin:24px 0;padding:18px;background:#eff6ff;border:1px dashed #60a5fa;border-radius:12px;text-align:center;">
                <span style="display:inline-block;font-size:32px;font-weight:800;letter-spacing:10px;color:#1d4ed8;font-family:monospace;">${safeOtp}</span>
              </div>
              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#475569;">
                ${bulletLines}
              </p>
              <p style="margin:18px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;">
                ${escapeHtml(footerText)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

/**
 * Gửi email chứa mã OTP đặt lại mật khẩu (hiệu lực 10 phút).
 * Ném lỗi rõ ràng nếu thiếu cấu hình SMTP hoặc gửi mail thất bại — KHÔNG trả về thành công giả.
 */
async function sendPasswordResetOtp(toEmail, otp, fullName) {
  const transporter = getTransporter();
  const cfg = getSmtpConfig();
  const displayName = escapeHtml(fullName || (toEmail ? toEmail.split('@')[0] : 'there'));

  const subject = '[9.5 AI Club] Your Password Reset OTP Code';
  const text = [
    `Hello ${fullName || 'there'},`,
    '',
    'We received a request to reset the password for your 9.5 AI Club account.',
    `Your 6-digit verification code is: ${otp}`,
    'This code expires in 10 minutes and can only be used once.',
    '',
    'If you did not request a password reset, you can safely ignore this email.',
    '— 9.5 AI Club Team'
  ].join('\n');

  const html = buildOtpEmailHtml({
    title: 'Reset Your Password',
    displayName,
    introHtml: 'We received a request to reset the password for your <strong>9.5 AI Club</strong> account. Enter the 6-digit OTP code below to continue:',
    otp,
    bullets: [
      'This OTP code is valid for <strong>10 minutes</strong>.',
      'Maximum <strong>5 verification attempts</strong> allowed.',
      'Never share this code with anyone.'
    ],
    footerText: 'If you did not request a password reset, please ignore this email — your account remains secure.'
  });

  const info = await transporter.sendMail({
    from: cfg.from,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info && info.messageId ? info.messageId : null };
}

/**
 * Gửi email chứa mã OTP xác minh đăng ký tài khoản mới (hiệu lực 10 phút).
 * Ném lỗi rõ ràng nếu thiếu cấu hình SMTP hoặc gửi mail thất bại — KHÔNG trả về thành công giả.
 */
async function sendRegistrationOtp(toEmail, otp, fullName) {
  const transporter = getTransporter();
  const cfg = getSmtpConfig();
  const displayName = escapeHtml(fullName || (toEmail ? toEmail.split('@')[0] : 'there'));

  const subject = 'Verify your email — 9.5 AI Club';
  const text = [
    `Hello ${fullName || 'there'},`,
    '',
    'Welcome to 9.5 AI Club! Please verify your email address to finish creating your account.',
    `Your 6-digit verification code is: ${otp}`,
    'This code expires in 10 minutes and can be tried up to 5 times.',
    '',
    'If you did not sign up for 9.5 AI Club, you can safely ignore this email.',
    '— 9.5 AI Club Team'
  ].join('\n');

  const html = buildOtpEmailHtml({
    title: 'Verify Your Email Address',
    displayName,
    introHtml: 'Welcome to <strong>9.5 AI Club</strong>! To complete your account registration, please enter the 6-digit verification code below:',
    otp,
    bullets: [
      'This verification code expires in <strong>10 minutes</strong>.',
      'Maximum <strong>5 verification attempts</strong> allowed.',
      'Never share this code with anyone.'
    ],
    footerText: 'If you did not request to create a 9.5 AI Club account, you can safely ignore this email.'
  });

  const info = await transporter.sendMail({
    from: cfg.from,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info && info.messageId ? info.messageId : null };
}

/**
 * Gửi email chứa mã OTP xác nhận đổi mật khẩu (hiệu lực 10 phút).
 * Ném lỗi rõ ràng nếu thiếu cấu hình SMTP hoặc gửi mail thất bại — KHÔNG trả về thành công giả.
 */
async function sendChangePasswordOtp(toEmail, otp, fullName) {
  const transporter = getTransporter();
  const cfg = getSmtpConfig();
  const displayName = escapeHtml(fullName || (toEmail ? toEmail.split('@')[0] : 'there'));

  const subject = 'Confirm your password change — 9.5 AI Club';
  const text = [
    `Hello ${fullName || 'there'},`,
    '',
    'We received a request to change the password for your 9.5 AI Club account.',
    `Your 6-digit verification code is: ${otp}`,
    'This code expires in 10 minutes and can only be used once.',
    '',
    'If you did not request this password change, please ignore this email and secure your account immediately.',
    '— 9.5 AI Club Team'
  ].join('\n');

  const html = buildOtpEmailHtml({
    title: 'Confirm Password Change',
    displayName,
    introHtml: 'We received a request to change the password for your <strong>9.5 AI Club</strong> account. Enter the 6-digit verification code below to confirm:',
    otp,
    bullets: [
      'This verification code expires in <strong>10 minutes</strong>.',
      'Maximum <strong>5 verification attempts</strong> allowed.',
      'Never share this code with anyone.'
    ],
    footerText: 'If you did not request this password change, please ignore this email and check your account security immediately.'
  });

  const info = await transporter.sendMail({
    from: cfg.from,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info && info.messageId ? info.messageId : null };
}

/**
 * Gửi email chứa mã OTP kích hoạt & đặt mật khẩu lần đầu cho tài khoản do Admin tạo sẵn (hiệu lực 10 phút).
 */
async function sendAccountActivationOtp(toEmail, otp, fullName) {
  const transporter = getTransporter();
  const cfg = getSmtpConfig();
  const displayName = escapeHtml(fullName || (toEmail ? toEmail.split('@')[0] : 'there'));

  const subject = 'Activate your account — 9.5 AI Club';
  const text = [
    `Hello ${fullName || 'there'},`,
    '',
    'Your 9.5 AI Club account is ready to be activated. Enter the 6-digit verification code below to set your password:',
    `Your 6-digit activation code is: ${otp}`,
    'This code expires in 10 minutes and can be tried up to 5 times.',
    '',
    'If you did not request this code, you can safely ignore this email.',
    '— 9.5 AI Club Team'
  ].join('\n');

  const html = buildOtpEmailHtml({
    title: 'Activate Your Account',
    displayName,
    introHtml: 'Your <strong>9.5 AI Club</strong> account has been provisioned by an administrator. Enter the 6-digit activation code below to set your password for the first time:',
    otp,
    bullets: [
      'This activation code expires in <strong>10 minutes</strong>.',
      'Maximum <strong>5 verification attempts</strong> allowed.',
      'Never share this code with anyone.'
    ],
    footerText: 'If you did not request to activate your 9.5 AI Club account, please ignore this email.'
  });

  const info = await transporter.sendMail({
    from: cfg.from,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info && info.messageId ? info.messageId : null };
}

/**
 * Gửi email chào mừng hướng dẫn thành viên đặt mật khẩu lần đầu sau khi Admin cấp tài khoản.
 */
async function sendMemberInviteEmail(toEmail, fullName, activationUrl) {
  const transporter = getTransporter();
  const cfg = getSmtpConfig();
  const displayName = escapeHtml(fullName || (toEmail ? toEmail.split('@')[0] : 'there'));
  const safeUrl = escapeHtml(activationUrl || 'https://95ai.io.vn/pages/auth/login.html?activate=1');

  const subject = 'Welcome to 9.5 AI Club — Set up your account';
  const text = [
    `Hello ${fullName || 'there'},`,
    '',
    'Welcome to 9.5 AI Club! An administrator has created your member account.',
    `Account email: ${toEmail}`,
    '',
    'To get started and set your password for the first time, open the link below and verify your email with a 6-digit OTP code:',
    activationUrl || 'https://95ai.io.vn/pages/auth/login.html?activate=1',
    '',
    '— 9.5 AI Club Team'
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f5f8ff;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 8px 24px rgba(15,27,61,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb,#1d4ed8);padding:24px 28px;text-align:center;">
              <div style="font-size:20px;font-weight:800;letter-spacing:0.5px;color:#ffffff;">9.5 AI CLUB</div>
              <div style="font-size:12px;color:#dbeafe;margin-top:4px;">Learn · Build · Grow</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:20px;color:#0f1b3d;">Welcome to 9.5 AI Club!</h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Hello <strong>${displayName}</strong>,<br/>
                An administrator has created your member account on <strong>9.5 AI Club</strong> using <strong>${escapeHtml(toEmail)}</strong>.
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#334155;">
                Click the button below to receive a 6-digit verification code and set your password for the first time:
              </p>
              <div style="text-align:center;margin:24px 0;">
                <a href="${safeUrl}" style="display:inline-block;padding:13px 26px;background:linear-gradient(135deg,#3b82f6,#1d4ed8);color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">
                  Set Up Your Password &rarr;
                </a>
              </div>
              <p style="margin:18px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;word-break:break-all;">
                If the button doesn't work, copy and paste this link into your browser:<br/>
                <a href="${safeUrl}" style="color:#2563eb;">${safeUrl}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  const info = await transporter.sendMail({
    from: cfg.from,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info && info.messageId ? info.messageId : null };
}

module.exports = {
  getSmtpConfig,
  getMissingSmtpVars,
  isSmtpConfigured,
  getTransporter,
  verifySmtpConnection,
  sendPasswordResetOtp,
  sendRegistrationOtp,
  sendChangePasswordOtp,
  sendAccountActivationOtp,
  sendMemberInviteEmail
};
