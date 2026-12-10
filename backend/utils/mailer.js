const nodemailer = require('nodemailer');

let cachedTransporter = null;

function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS
  );
}

function getTransporter() {
  if (!isSmtpConfigured()) {
    return null;
  }
  if (cachedTransporter) {
    return cachedTransporter;
  }

  const port = parseInt(process.env.SMTP_PORT, 10) || 587;
  const secure =
    String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;

  cachedTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  return cachedTransporter;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Gửi email chứa mã OTP đặt lại mật khẩu (hiệu lực 10 phút)
 * @param {string} toEmail
 * @param {string} otp - Mã OTP 6 chữ số
 * @param {string} [fullName]
 * @returns {Promise<{ sent: boolean, fallback?: boolean }>}
 */
async function sendPasswordResetOtp(toEmail, otp, fullName) {
  const transporter = getTransporter();
  const displayName = escapeHtml(fullName || toEmail.split('@')[0] || 'bạn');
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || '9.5 AI Club <no-reply@95ai.io.vn>';

  if (!transporter) {
    console.warn(
      '⚠️ [Mailer] Thiếu cấu hình SMTP (SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS). Không thể gửi email thật tới:',
      toEmail
    );
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`📩 [Mailer DEV] OTP đặt lại mật khẩu cho ${toEmail}: ${otp} (hết hạn sau 10 phút)`);
    }
    return { sent: false, fallback: true };
  }

  const subject = '[9.5 AI Club] Mã OTP đặt lại mật khẩu của bạn';
  const text = [
    `Xin chào ${fullName || 'bạn'},`,
    '',
    'Bạn vừa yêu cầu đặt lại mật khẩu tài khoản 9.5 AI Club.',
    `Mã xác thực OTP của bạn là: ${otp}`,
    'Mã có hiệu lực trong 10 phút và chỉ sử dụng được một lần.',
    '',
    'Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.',
    '— Đội ngũ 9.5 AI Club'
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="vi">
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
              <h1 style="margin:0 0 12px;font-size:20px;color:#0f1b3d;">Đặt lại mật khẩu</h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Xin chào <strong>${displayName}</strong>,<br/>
                Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>9.5 AI Club</strong> của bạn. Vui lòng nhập mã OTP 6 số dưới đây để xác nhận:
              </p>
              <div style="margin:24px 0;padding:18px;background:#eff6ff;border:1px dashed #60a5fa;border-radius:12px;text-align:center;">
                <span style="display:inline-block;font-size:32px;font-weight:800;letter-spacing:10px;color:#1d4ed8;font-family:monospace;">${escapeHtml(otp)}</span>
              </div>
              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#475569;">
                • Mã OTP có hiệu lực trong <strong>10 phút</strong>.<br/>
                • Nhập sai tối đa <strong>5 lần</strong>.<br/>
                • Không chia sẻ mã này cho bất kỳ ai.
              </p>
              <p style="margin:18px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;">
                Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — tài khoản của bạn vẫn an toàn.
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

  await transporter.sendMail({
    from: fromAddress,
    to: toEmail,
    subject,
    text,
    html
  });

  return { sent: true };
}

module.exports = {
  isSmtpConfigured,
  sendPasswordResetOtp
};
