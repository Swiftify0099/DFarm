import crypto from 'node:crypto';
import dns from 'node:dns';
import nodemailer from 'nodemailer';
import { config } from '../../config/env.js';
import { logger } from '../../shared/logger/index.js';
const SMTP_CONNECTION_TIMEOUT_MS = 6000;
const SMTP_GREETING_TIMEOUT_MS = 5000;
const SMTP_SOCKET_TIMEOUT_MS = 8000;
const SMTP_DNS_TIMEOUT_MS = 3000;
const EMAIL_DISPATCH_DEADLINE_MS = 10000;
const HTTPS_API_TIMEOUT_MS = 8000;
const FREE_WEBMAIL_DOMAINS = new Set([
    'gmail.com',
    'googlemail.com',
    'yahoo.com',
    'yahoo.co.in',
    'outlook.com',
    'hotmail.com',
    'live.com',
    'icloud.com',
    'aol.com',
    'proton.me',
    'protonmail.com',
]);
export class EmailService {
    transporter = null;
    isConfigured = false;
    transporterSignature = '';
    constructor() {
        this.initTransporter();
    }
    getSetting(key) {
        const runtimeVal = process.env[key];
        if (runtimeVal !== undefined) {
            return runtimeVal;
        }
        const cfgVal = config[key];
        return typeof cfgVal === 'string' ? cfgVal : undefined;
    }
    isRenderRuntime() {
        const renderFlag = (process.env['RENDER'] || '').trim().toLowerCase();
        return renderFlag === 'true' || renderFlag === '1' || Boolean(process.env['RENDER_SERVICE_ID']);
    }
    sanitizeHeaderValue(value) {
        return value.replace(/[\r\n]+/g, ' ').trim();
    }
    parseSenderAddress(raw, fallbackEmail = 'noreply@dfarm.in') {
        const cleaned = this.sanitizeHeaderValue(raw || '').replace(/^["']+|["']+$/g, '').trim();
        const angleMatch = cleaned.match(/^(?:"?([^"<]+?)"?\s*)?<([^>\s]+@[^>\s]+)>$/);
        if (angleMatch) {
            const name = (angleMatch[1] || 'DFarm Platform').trim();
            const email = (angleMatch[2] || '').trim();
            const domain = email.split('@')[1]?.toLowerCase() || '';
            return {
                name,
                email,
                formatted: name ? `${name} <${email}>` : email,
                domain,
            };
        }
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
            const domain = cleaned.split('@')[1]?.toLowerCase() || '';
            return {
                name: 'DFarm Platform',
                email: cleaned,
                formatted: `DFarm Platform <${cleaned}>`,
                domain,
            };
        }
        const domain = fallbackEmail.split('@')[1]?.toLowerCase() || '';
        return {
            name: 'DFarm Platform',
            email: fallbackEmail,
            formatted: `DFarm Platform <${fallbackEmail}>`,
            domain,
        };
    }
    resolveSenderForResend() {
        const explicitResendFrom = this.getSetting('RESEND_FROM')?.trim() || this.getSetting('EMAIL_FROM')?.trim();
        if (explicitResendFrom) {
            return { sender: this.parseSenderAddress(explicitResendFrom, 'onboarding@resend.dev') };
        }
        const fallbackRaw = this.getSetting('SMTP_FROM')?.trim() || this.getSetting('SMTP_USER')?.trim();
        if (fallbackRaw) {
            const parsed = this.parseSenderAddress(fallbackRaw, 'onboarding@resend.dev');
            // Resend rejects unverified free webmail domains like @gmail.com; fall back to onboarding@resend.dev + reply_to
            if (!parsed.domain || FREE_WEBMAIL_DOMAINS.has(parsed.domain)) {
                return {
                    sender: this.parseSenderAddress('DFarm Platform <onboarding@resend.dev>', 'onboarding@resend.dev'),
                    replyTo: parsed.email,
                };
            }
            return { sender: parsed };
        }
        return {
            sender: this.parseSenderAddress('DFarm Platform <onboarding@resend.dev>', 'onboarding@resend.dev'),
        };
    }
    getSmtpConfig() {
        const host = this.getSetting('SMTP_HOST')?.trim();
        const user = (this.getSetting('SMTP_USER') || this.getSetting('SMTP_USERNAME'))?.trim();
        const pass = (this.getSetting('SMTP_PASS') || this.getSetting('SMTP_PASSWORD'))?.replace(/\s+/g, '').trim();
        const portRaw = process.env['SMTP_PORT'] !== undefined ? Number(process.env['SMTP_PORT']) : config.SMTP_PORT;
        const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 587;
        const secureEnv = process.env['SMTP_SECURE'];
        const secureFlag = secureEnv !== undefined ? ['true', '1'].includes(secureEnv.trim().toLowerCase()) : Boolean(config.SMTP_SECURE);
        const isSecure = port === 465 ? true : secureFlag;
        return { host, user, pass, port, isSecure };
    }
    initTransporter() {
        // Prefer IPv4 first on cloud runtimes (e.g. Render) where outbound IPv6 to smtp.gmail.com can stall TCP handshakes
        try {
            dns.setDefaultResultOrder?.('ipv4first');
        }
        catch {
            // Ignore if unsupported in restricted runtimes
        }
        const { host, user, pass, port, isSecure } = this.getSmtpConfig();
        const signature = `${host || ''}|${port}|${isSecure}|${user || ''}|${pass ? '1' : '0'}`;
        if (this.transporter && this.transporterSignature === signature) {
            return;
        }
        if (host && user && pass) {
            try {
                this.transporter = nodemailer.createTransport({
                    host,
                    port,
                    secure: isSecure,
                    auth: { user, pass },
                    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
                    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
                    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
                    dnsTimeout: SMTP_DNS_TIMEOUT_MS,
                    tls: {
                        rejectUnauthorized: false, // Compatibility for corporate relays and test gateways
                    },
                });
                this.isConfigured = true;
                this.transporterSignature = signature;
                logger.info({ host, port, isSecure, user }, 'SMTP email transporter initialized successfully');
            }
            catch (err) {
                logger.error({ error: err.message }, 'Failed to initialize SMTP transporter');
                this.transporter = null;
                this.isConfigured = false;
                this.transporterSignature = '';
            }
        }
        else {
            logger.info('SMTP credentials not fully set in .env. SMTP transporter inactive.');
            this.transporter = null;
            this.isConfigured = false;
            this.transporterSignature = signature;
        }
    }
    /**
     * Renders a Claymorphic HTML template for Primary Dairy Admin activation.
     */
    renderClaymorphicActivationTemplate(payload) {
        const { recipientEmail, adminName, dairyName, dairyCode, adminMobile, activationUrl, expiresInHours = 48, } = payload;
        const formattedMobile = adminMobile.startsWith('+91')
            ? adminMobile
            : `+91 ${adminMobile.replace(/\D/g, '').slice(-10)}`;
        const text = `
==============================================================================
DFARM SMART DAIRY MANAGEMENT PLATFORM — PRIMARY ADMIN INVITATION
==============================================================================

Hello ${adminName},

You have been provisioned as the root Primary Dairy Administrator for:
Dairy Business: ${dairyName}
Tenant Code:    ${dairyCode}
Admin Email:    ${recipientEmail}
Admin Mobile:   ${formattedMobile}

To complete activation and access your enterprise Dairy Admin portal,
open the cryptographically secured activation link below:

${activationUrl}

Security Notes:
- This activation token is high-entropy, single-use, and valid for ${expiresInHours} hours.
- You will complete a one-time SMS verification sent to your registered mobile.
- If you did not request this invitation, please contact support@dfarm.in.

DFarm Enterprise Multi-Tenant Dairy System • Automated Security Service
    `.trim();
        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DFarm Primary Dairy Admin Activation</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #F8F4F0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #211B18;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #F8F4F0;
      padding: 40px 16px;
      box-sizing: border-box;
    }
    .card {
      max-width: 560px;
      margin: 0 auto;
      background: #FFFFFF;
      border-radius: 28px;
      padding: 40px 36px;
      box-shadow: 12px 12px 28px #E8DFD8, -10px -10px 24px #FFFFFF;
      border: 1px solid #F1E7E0;
    }
    .logo-container {
      text-align: center;
      margin-bottom: 24px;
    }
    .badge-icon {
      display: inline-block;
      width: 56px;
      height: 56px;
      line-height: 56px;
      border-radius: 20px;
      background: linear-gradient(135deg, #FFF0E5 0%, #FFE0CC 100%);
      box-shadow: 6px 6px 14px #EADBCE, -6px -6px 14px #FFFFFF;
      font-size: 26px;
      text-align: center;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 900;
      color: #211B18;
      margin-top: 12px;
      letter-spacing: -0.5px;
    }
    .brand-subtitle {
      font-size: 12px;
      font-weight: 600;
      color: #817A75;
      text-transform: uppercase;
      letter-spacing: 1px;
      margin-top: 2px;
    }
    h1 {
      font-size: 22px;
      font-weight: 800;
      color: #211B18;
      text-align: center;
      margin: 20px 0 10px 0;
      line-height: 1.3;
    }
    p.lead {
      font-size: 14px;
      color: #615953;
      text-align: center;
      margin: 0 0 28px 0;
      line-height: 1.5;
    }
    .inset-panel {
      background: #FFF7F2;
      border-radius: 20px;
      padding: 22px;
      margin-bottom: 28px;
      border: 1px solid #FFE6D6;
      box-shadow: inset 3px 3px 6px #F7E5D9, inset -3px -3px 6px #FFFFFF;
    }
    .detail-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 7px 0;
      border-bottom: 1px solid #F5E5DA;
      font-size: 13px;
    }
    .detail-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }
    .detail-label {
      color: #817A75;
      font-weight: 600;
    }
    .detail-value {
      color: #211B18;
      font-weight: 700;
      text-align: right;
    }
    .code-pill {
      display: inline-block;
      padding: 3px 10px;
      background: #FFE9DC;
      color: #C2410C;
      font-family: 'SF Mono', Consolas, monospace;
      font-size: 12px;
      font-weight: 800;
      border-radius: 8px;
      border: 1px solid #FDBA74;
    }
    .btn-container {
      text-align: center;
      margin: 32px 0 28px 0;
    }
    .cta-btn {
      display: inline-block;
      background: linear-gradient(135deg, #FF7A1A 0%, #FF5500 100%);
      color: #FFFFFF !important;
      text-decoration: none;
      font-size: 15px;
      font-weight: 800;
      padding: 16px 36px;
      border-radius: 18px;
      box-shadow: 0 8px 18px rgba(255, 106, 0, 0.35), inset 0 2px 2px rgba(255, 255, 255, 0.4);
      letter-spacing: 0.2px;
    }
    .fallback-box {
      background: #FAF6F3;
      border-radius: 14px;
      padding: 14px;
      border: 1px dashed #E5D7CE;
      margin-top: 24px;
      font-size: 11px;
      color: #7A726C;
      word-break: break-all;
    }
    .fallback-box a {
      color: #FF6A00;
      text-decoration: underline;
    }
    .security-notice {
      margin-top: 24px;
      font-size: 11px;
      color: #9C948D;
      text-align: center;
      line-height: 1.5;
    }
    .footer {
      text-align: center;
      margin-top: 28px;
      font-size: 11px;
      color: #A39B94;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="card">
      <div class="logo-container">
        <div class="badge-icon">🥛</div>
        <div class="brand-title">DFarm</div>
        <div class="brand-subtitle">Smart Dairy Management</div>
      </div>

      <h1>Primary Admin Account Invitation</h1>
      <p class="lead">
        Hello <strong>${adminName}</strong>, your dairy business profile has been registered on the DFarm Multi-Tenant Platform.
      </p>

      <div class="inset-panel">
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr style="border-bottom: 1px solid #F5E5DA;">
            <td style="padding: 6px 0; color: #817A75; font-size: 13px; font-weight: 600;">Dairy Business</td>
            <td style="padding: 6px 0; color: #211B18; font-size: 13px; font-weight: 700; text-align: right;">${dairyName}</td>
          </tr>
          <tr style="border-bottom: 1px solid #F5E5DA;">
            <td style="padding: 6px 0; color: #817A75; font-size: 13px; font-weight: 600;">Tenant Code</td>
            <td style="padding: 6px 0; text-align: right;"><span class="code-pill">${dairyCode}</span></td>
          </tr>
          <tr style="border-bottom: 1px solid #F5E5DA;">
            <td style="padding: 6px 0; color: #817A75; font-size: 13px; font-weight: 600;">Authorized Admin</td>
            <td style="padding: 6px 0; color: #211B18; font-size: 13px; font-weight: 700; text-align: right;">${adminName}</td>
          </tr>
          <tr style="border-bottom: 1px solid #F5E5DA;">
            <td style="padding: 6px 0; color: #817A75; font-size: 13px; font-weight: 600;">Recipient Email</td>
            <td style="padding: 6px 0; color: #211B18; font-size: 13px; font-weight: 700; text-align: right;">${recipientEmail}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #817A75; font-size: 13px; font-weight: 600;">Registered Mobile</td>
            <td style="padding: 6px 0; color: #211B18; font-size: 13px; font-weight: 700; text-align: right;">${formattedMobile}</td>
          </tr>
        </table>
      </div>

      <div class="btn-container">
        <a href="${activationUrl}" class="cta-btn" target="_blank" rel="noopener noreferrer">
          Activate Dairy Admin Account &rarr;
        </a>
      </div>

      <div class="fallback-box">
        <strong>Direct Activation Link:</strong><br/>
        <a href="${activationUrl}">${activationUrl}</a>
      </div>

      <div class="security-notice">
        <strong>Security &amp; Expiry Information:</strong><br/>
        This single-use cryptographic invitation link will expire in <strong>${expiresInHours} hours</strong>.<br/>
        Upon opening the link, you will verify your registered mobile via a secure one-time passcode (OTP).
      </div>
    </div>

    <div class="footer">
      &copy; 2026 DFarm Platform. All rights reserved. • Strictly Confidential
    </div>
  </div>
</body>
</html>
    `.trim();
        return { html, text };
    }
    getPreferredProvider() {
        const raw = (this.getSetting('EMAIL_PROVIDER') || 'auto').trim().toLowerCase();
        if (raw === 'brevo' || raw === 'gmail' || raw === 'resend' || raw === 'smtp') {
            return raw;
        }
        return 'auto';
    }
    getProviderStatus() {
        const preferred = this.getPreferredProvider();
        const brevoKey = this.getSetting('BREVO_API_KEY')?.trim();
        const gmailClientId = this.getSetting('GMAIL_CLIENT_ID')?.trim();
        const gmailClientSecret = this.getSetting('GMAIL_CLIENT_SECRET')?.trim();
        const gmailRefreshToken = this.getSetting('GMAIL_REFRESH_TOKEN')?.trim();
        const gmailReady = Boolean(gmailClientId && gmailClientSecret && gmailRefreshToken);
        const resendKey = this.getSetting('RESEND_API_KEY')?.trim();
        const smtp = this.getSmtpConfig();
        const smtpReady = Boolean(smtp.host && smtp.user && smtp.pass);
        const isRender = this.isRenderRuntime();
        const brevoStatus = () => ({
            activeProvider: 'BREVO_HTTPS',
            transportType: 'HTTPS',
            isConfigured: true,
            providerLabel: 'Brevo Transactional Email API (HTTPS)',
            hostOrEndpoint: 'https://api.brevo.com/v3/smtp/email (Port 443)',
            from: this.parseSenderAddress(this.getSetting('BREVO_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user).formatted,
            statusLabel: 'OPERATIONAL',
            details: 'Brevo HTTPS API configured (Render Free Tier compatible).',
        });
        const gmailStatus = () => ({
            activeProvider: 'GMAIL_HTTPS_API',
            transportType: 'HTTPS',
            isConfigured: true,
            providerLabel: 'Gmail REST API over HTTPS (OAuth2)',
            hostOrEndpoint: 'https://gmail.googleapis.com (Port 443)',
            from: this.parseSenderAddress(this.getSetting('GMAIL_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user).formatted,
            statusLabel: 'OPERATIONAL',
            details: 'Gmail OAuth2 HTTPS API configured (Render Free Tier compatible).',
        });
        const resendStatus = () => ({
            activeProvider: 'RESEND_HTTPS',
            transportType: 'HTTPS',
            isConfigured: true,
            providerLabel: 'Resend Transactional Email API (HTTPS)',
            hostOrEndpoint: 'https://api.resend.com/emails (Port 443)',
            from: this.resolveSenderForResend().sender.formatted,
            statusLabel: 'OPERATIONAL',
            details: 'Resend HTTPS API configured (Render Free Tier compatible).',
        });
        if (preferred === 'brevo' && brevoKey)
            return brevoStatus();
        if (preferred === 'gmail' && gmailReady)
            return gmailStatus();
        if (preferred === 'resend' && resendKey)
            return resendStatus();
        if (preferred === 'auto') {
            if (brevoKey)
                return brevoStatus();
            if (gmailReady)
                return gmailStatus();
            if (resendKey)
                return resendStatus();
        }
        if (smtpReady) {
            return {
                activeProvider: 'SMTP',
                transportType: 'SMTP',
                isConfigured: true,
                providerLabel: isRender ? 'SMTP Transporter (Blocked on Render Free Tier)' : 'SMTP Mail Delivery',
                hostOrEndpoint: `${smtp.host}:${smtp.port}`,
                from: this.parseSenderAddress(this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user).formatted,
                statusLabel: isRender ? 'DEGRADED' : 'OPERATIONAL',
                details: isRender
                    ? 'SMTP is configured, but Render Free Tier blocks outbound ports 25/465/587. Configure BREVO_API_KEY, Gmail OAuth2 HTTPS, or RESEND_API_KEY.'
                    : 'SMTP transporter configured.',
            };
        }
        return {
            activeProvider: 'STANDBY_GATEWAY',
            transportType: 'STANDBY',
            isConfigured: false,
            providerLabel: 'Standby Gateway (No Email Provider Configured)',
            hostOrEndpoint: 'Not configured',
            from: this.parseSenderAddress(this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM')).formatted,
            statusLabel: 'STANDBY',
            details: 'Configure BREVO_API_KEY, Gmail OAuth2 HTTPS, or RESEND_API_KEY for Render delivery.',
        };
    }
    wrapBase64Lines(input) {
        return input.replace(/.{1,76}/g, '$&\r\n').replace(/\r\n$/, '');
    }
    buildRawMimeMessage(fromFormatted, toEmail, subject, text, html) {
        const boundary = `dfarm_alt_${crypto.randomBytes(12).toString('hex')}`;
        const safeFrom = this.sanitizeHeaderValue(fromFormatted);
        const safeTo = this.sanitizeHeaderValue(toEmail);
        const encodedSubject = `=?UTF-8?B?${Buffer.from(this.sanitizeHeaderValue(subject), 'utf8').toString('base64')}?=`;
        const textBase64 = this.wrapBase64Lines(Buffer.from(text, 'utf8').toString('base64'));
        const htmlBase64 = this.wrapBase64Lines(Buffer.from(html, 'utf8').toString('base64'));
        const rawMime = [
            `From: ${safeFrom}`,
            `To: ${safeTo}`,
            `Subject: ${encodedSubject}`,
            'MIME-Version: 1.0',
            `Content-Type: multipart/alternative; boundary="${boundary}"`,
            '',
            `--${boundary}`,
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            textBase64,
            '',
            `--${boundary}`,
            'Content-Type: text/html; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            htmlBase64,
            '',
            `--${boundary}--`,
            '',
        ].join('\r\n');
        return Buffer.from(rawMime, 'utf8')
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    }
    async sendViaBrevoApi(brevoApiKey, sender, payload, subject, text, html, timestamp) {
        try {
            const response = await fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                    'api-key': brevoApiKey,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({
                    sender: {
                        name: sender.name,
                        email: sender.email,
                    },
                    to: [
                        {
                            email: payload.recipientEmail,
                            name: payload.adminName,
                        },
                    ],
                    subject,
                    textContent: text,
                    htmlContent: html,
                }),
                signal: AbortSignal.timeout(HTTPS_API_TIMEOUT_MS),
            });
            const body = (await response.json().catch(() => null));
            if (!response.ok || !body?.messageId) {
                const baseErr = body?.message || body?.code || `Brevo HTTP ${response.status}`;
                const errMsg = response.status === 400 || response.status === 401 || response.status === 403
                    ? `${baseErr} (Ensure BREVO_API_KEY is valid and sender "${sender.email}" is verified in Brevo Senders & IP.)`
                    : baseErr;
                logger.error({ status: response.status, error: errMsg, recipient: payload.recipientEmail }, 'Brevo HTTPS email dispatch failed');
                return {
                    success: false,
                    provider: 'BREVO_HTTPS',
                    status: 'FAILED',
                    error: errMsg,
                    recipient: payload.recipientEmail,
                    timestamp,
                };
            }
            logger.info({ recipient: payload.recipientEmail, messageId: body.messageId }, 'Activation invitation email dispatched via Brevo HTTPS API');
            return {
                success: true,
                provider: 'BREVO_HTTPS',
                messageId: body.messageId,
                status: 'ACCEPTED',
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        catch (err) {
            const message = err?.message || 'Brevo HTTPS email request failed';
            logger.error({ error: message, recipient: payload.recipientEmail }, 'Brevo HTTPS dispatch exception');
            return {
                success: false,
                provider: 'BREVO_HTTPS',
                status: 'FAILED',
                error: message,
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
    }
    async sendViaGmailApi(clientId, clientSecret, refreshToken, sender, payload, subject, text, html, timestamp) {
        try {
            const tokenBody = new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                refresh_token: refreshToken,
                grant_type: 'refresh_token',
            });
            const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: tokenBody.toString(),
                signal: AbortSignal.timeout(HTTPS_API_TIMEOUT_MS),
            });
            const tokenJson = (await tokenResponse.json().catch(() => null));
            if (!tokenResponse.ok || !tokenJson?.access_token) {
                const baseErr = tokenJson?.error_description || tokenJson?.error || `Google OAuth HTTP ${tokenResponse.status}`;
                const errMsg = tokenJson?.error === 'invalid_grant'
                    ? `${baseErr} (Refresh token expired or revoked; publish OAuth Consent Screen to Production and regenerate GMAIL_REFRESH_TOKEN.)`
                    : baseErr;
                logger.error({ status: tokenResponse.status, error: errMsg, recipient: payload.recipientEmail }, 'Gmail OAuth2 token refresh failed');
                return {
                    success: false,
                    provider: 'GMAIL_HTTPS_API',
                    status: 'FAILED',
                    error: errMsg,
                    recipient: payload.recipientEmail,
                    timestamp,
                };
            }
            const raw = this.buildRawMimeMessage(sender.formatted, payload.recipientEmail, subject, text, html);
            const sendResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${tokenJson.access_token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ raw }),
                signal: AbortSignal.timeout(HTTPS_API_TIMEOUT_MS),
            });
            const sendJson = (await sendResponse.json().catch(() => null));
            if (!sendResponse.ok || !sendJson?.id) {
                const errMsg = sendJson?.error?.message || `Gmail API HTTP ${sendResponse.status}`;
                logger.error({ status: sendResponse.status, error: errMsg, recipient: payload.recipientEmail }, 'Gmail HTTPS API dispatch failed');
                return {
                    success: false,
                    provider: 'GMAIL_HTTPS_API',
                    status: 'FAILED',
                    error: errMsg,
                    recipient: payload.recipientEmail,
                    timestamp,
                };
            }
            logger.info({ recipient: payload.recipientEmail, messageId: sendJson.id }, 'Activation invitation email dispatched via Gmail HTTPS API');
            return {
                success: true,
                provider: 'GMAIL_HTTPS_API',
                messageId: sendJson.id,
                status: 'ACCEPTED',
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        catch (err) {
            const message = err?.message || 'Gmail HTTPS API request failed';
            logger.error({ error: message, recipient: payload.recipientEmail }, 'Gmail HTTPS API dispatch exception');
            return {
                success: false,
                provider: 'GMAIL_HTTPS_API',
                status: 'FAILED',
                error: message,
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
    }
    async sendViaResendApi(resendApiKey, fromAddress, replyTo, payload, subject, text, html, timestamp) {
        try {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: fromAddress,
                    to: [payload.recipientEmail],
                    ...(replyTo ? { reply_to: replyTo } : {}),
                    subject,
                    text,
                    html,
                }),
                signal: AbortSignal.timeout(HTTPS_API_TIMEOUT_MS),
            });
            const body = (await response.json().catch(() => null));
            if (!response.ok || !body?.id) {
                const rawErr = body?.message || body?.error?.message || `Resend HTTP ${response.status}`;
                const errMsg = response.status === 403 || /verify|testing emails|domain/i.test(rawErr)
                    ? `${rawErr} (Verify your custom domain on resend.com/domains and set RESEND_FROM, or use BREVO_API_KEY to send from Gmail.)`
                    : rawErr;
                logger.error({ status: response.status, error: errMsg, recipient: payload.recipientEmail }, 'Resend HTTPS email dispatch failed');
                return {
                    success: false,
                    provider: 'RESEND_HTTPS',
                    status: 'FAILED',
                    error: errMsg,
                    recipient: payload.recipientEmail,
                    timestamp,
                };
            }
            logger.info({ recipient: payload.recipientEmail, messageId: body.id }, 'Activation invitation email dispatched via Resend HTTPS API');
            return {
                success: true,
                provider: 'RESEND_HTTPS',
                messageId: body.id,
                status: 'ACCEPTED',
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        catch (err) {
            const message = err?.message || 'Resend HTTPS email request failed';
            logger.error({ error: message, recipient: payload.recipientEmail }, 'Resend HTTPS dispatch exception');
            return {
                success: false,
                provider: 'RESEND_HTTPS',
                status: 'FAILED',
                error: message,
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
    }
    async sendViaSmtp(fromAddress, payload, subject, text, html, timestamp) {
        const smtp = this.getSmtpConfig();
        let timeoutHandle;
        try {
            const sendPromise = this.transporter.sendMail({
                from: fromAddress,
                to: payload.recipientEmail,
                subject,
                text,
                html,
            });
            const timeoutPromise = new Promise((_resolve, reject) => {
                timeoutHandle = setTimeout(() => {
                    reject(new Error(`SMTP connection timed out after ${EMAIL_DISPATCH_DEADLINE_MS / 1000}s`));
                }, EMAIL_DISPATCH_DEADLINE_MS);
            });
            const info = await Promise.race([sendPromise, timeoutPromise]);
            logger.info({
                recipient: payload.recipientEmail,
                messageId: info.messageId,
                accepted: info.accepted,
            }, 'Activation invitation email dispatched via SMTP');
            return {
                success: true,
                provider: `SMTP (${smtp.host || 'unknown'})`,
                messageId: info.messageId,
                status: 'ACCEPTED',
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        catch (err) {
            const rawMsg = err?.message || 'SMTP transmission failure';
            const isTimeout = /timeout|timed out|ETIMEDOUT/i.test(rawMsg);
            const enhancedError = isTimeout && this.isRenderRuntime()
                ? `${rawMsg} — Render Free Tier blocks outbound SMTP ports (25, 465, 587). Add BREVO_API_KEY (free, works with Gmail sender), GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET/GMAIL_REFRESH_TOKEN, or RESEND_API_KEY in Render Environment Variables.`
                : rawMsg;
            logger.error({
                error: enhancedError,
                recipient: payload.recipientEmail,
            }, 'SMTP dispatch failed');
            return {
                success: false,
                provider: `SMTP (${smtp.host || 'unknown'})`,
                status: 'FAILED',
                error: enhancedError,
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        finally {
            if (timeoutHandle)
                clearTimeout(timeoutHandle);
        }
    }
    /**
     * Dispatches an activation invitation email to the Primary Dairy Admin.
     */
    async sendActivationInvitation(payload) {
        const timestamp = new Date().toISOString();
        const { html, text } = this.renderClaymorphicActivationTemplate(payload);
        const subject = `Action Required: Activate Your Primary Dairy Admin Account — ${payload.dairyName}`;
        const preferred = this.getPreferredProvider();
        const smtp = this.getSmtpConfig();
        const brevoApiKey = this.getSetting('BREVO_API_KEY')?.trim();
        const gmailClientId = this.getSetting('GMAIL_CLIENT_ID')?.trim();
        const gmailClientSecret = this.getSetting('GMAIL_CLIENT_SECRET')?.trim();
        const gmailRefreshToken = this.getSetting('GMAIL_REFRESH_TOKEN')?.trim();
        const gmailReady = Boolean(gmailClientId && gmailClientSecret && gmailRefreshToken);
        const resendApiKey = this.getSetting('RESEND_API_KEY')?.trim();
        const httpsAttempts = [];
        const addBrevo = () => {
            if (!brevoApiKey)
                return;
            const sender = this.parseSenderAddress(this.getSetting('BREVO_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user);
            httpsAttempts.push(() => this.sendViaBrevoApi(brevoApiKey, sender, payload, subject, text, html, timestamp));
        };
        const addGmail = () => {
            if (!gmailReady)
                return;
            const sender = this.parseSenderAddress(this.getSetting('GMAIL_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user, 'noreply@gmail.com');
            httpsAttempts.push(() => this.sendViaGmailApi(gmailClientId, gmailClientSecret, gmailRefreshToken, sender, payload, subject, text, html, timestamp));
        };
        const addResend = () => {
            if (!resendApiKey)
                return;
            const { sender, replyTo } = this.resolveSenderForResend();
            httpsAttempts.push(() => this.sendViaResendApi(resendApiKey, sender.formatted, replyTo, payload, subject, text, html, timestamp));
        };
        if (preferred === 'brevo') {
            addBrevo();
        }
        else if (preferred === 'gmail') {
            addGmail();
        }
        else if (preferred === 'resend') {
            addResend();
        }
        else if (preferred !== 'smtp') {
            addBrevo();
            addGmail();
            addResend();
        }
        if (preferred !== 'auto' && preferred !== 'smtp' && httpsAttempts.length === 0) {
            const missingErr = `EMAIL_PROVIDER is set to "${preferred}", but its required credentials are missing in environment variables.`;
            logger.error({ preferred, recipient: payload.recipientEmail }, missingErr);
            return {
                success: false,
                provider: preferred.toUpperCase(),
                status: 'FAILED',
                error: missingErr,
                recipient: payload.recipientEmail,
                timestamp,
            };
        }
        let lastHttpsFailure = null;
        const httpsErrors = [];
        for (const attempt of httpsAttempts) {
            const result = await attempt();
            if (result.success) {
                return result;
            }
            lastHttpsFailure = result;
            httpsErrors.push(`${result.provider}: ${result.error || 'Unknown failure'}`);
        }
        // If an HTTPS provider was configured and failed:
        // - On Render (where SMTP ports 25/465/587 are blocked) or when a specific HTTPS provider was forced,
        //   return the HTTPS error directly instead of waiting 10s for SMTP to time out and mask the real error.
        if (lastHttpsFailure && (this.isRenderRuntime() || preferred !== 'auto')) {
            return {
                ...lastHttpsFailure,
                error: httpsErrors.length > 1 ? httpsErrors.join(' | ') : lastHttpsFailure.error,
            };
        }
        // Re-verify if SMTP credentials were added/updated at runtime
        this.initTransporter();
        if (this.isConfigured && this.transporter) {
            const smtpFrom = this.parseSenderAddress(this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user).formatted;
            const smtpResult = await this.sendViaSmtp(smtpFrom, payload, subject, text, html, timestamp);
            if (smtpResult.success) {
                return smtpResult;
            }
            if (lastHttpsFailure) {
                return {
                    ...lastHttpsFailure,
                    error: `${httpsErrors.join(' | ')} | ${smtpResult.provider}: ${smtpResult.error}`,
                };
            }
            return smtpResult;
        }
        if (lastHttpsFailure) {
            return {
                ...lastHttpsFailure,
                error: httpsErrors.length > 1 ? httpsErrors.join(' | ') : lastHttpsFailure.error,
            };
        }
        // Standby / Local Preview Mode when no email credentials are populated
        const mockMessageId = `dfarm-standby-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        logger.info({
            recipient: payload.recipientEmail,
            messageId: mockMessageId,
        }, 'Email provider credentials pending in .env. Invitation registered in standby mode.');
        return {
            success: true,
            provider: 'STANDBY_GATEWAY',
            messageId: mockMessageId,
            status: 'ACCEPTED',
            recipient: payload.recipientEmail,
            timestamp,
            previewNote: 'Email provider credentials not set in environment; invitation safely recorded in system.',
        };
    }
    /**
     * Checks whether a real HTTPS or SMTP mail transport is actually configured (never counts STANDBY_GATEWAY as live).
     */
    isLiveDeliveryConfigured() {
        return this.getProviderStatus().isConfigured;
    }
    /**
     * Attempts compliance/operational email notification without falsely marking unconfigured standby delivery as DELIVERED.
     * Returns an explicit observable & retryable status when no live provider is configured or transport fails.
     */
    async sendOperationalComplianceNotification(params) {
        const timestamp = new Date().toISOString();
        const providerStatus = this.getProviderStatus();
        if (!providerStatus.isConfigured) {
            logger.warn({ recipient: params.recipientEmail, provider: providerStatus.activeProvider }, 'Operational email delivery skipped: no live email provider credentials configured.');
            return {
                delivered: false,
                status: 'NOT_SENT_PROVIDER_UNCONFIGURED',
                provider: providerStatus.activeProvider,
                retryable: true,
                timestamp,
                error: 'Email provider credentials not configured in environment.',
            };
        }
        const safeHtmlText = params.text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        const htmlBody = params.html || `<pre>${safeHtmlText}</pre>`;
        const smtp = this.getSmtpConfig();
        const brevoKey = this.getSetting('BREVO_API_KEY')?.trim();
        const gmailClientId = this.getSetting('GMAIL_CLIENT_ID')?.trim();
        const gmailClientSecret = this.getSetting('GMAIL_CLIENT_SECRET')?.trim();
        const gmailRefreshToken = this.getSetting('GMAIL_REFRESH_TOKEN')?.trim();
        const resendKey = this.getSetting('RESEND_API_KEY')?.trim();
        const preferred = this.getPreferredProvider();
        const syntheticPayload = {
            recipientEmail: params.recipientEmail,
            adminName: 'DDFarm Compliance Operations',
            dairyName: 'DDFarm Platform',
            dairyCode: 'COMPLIANCE',
            adminMobile: '',
            activationUrl: '',
        };
        try {
            let res = null;
            if ((preferred === 'brevo' || preferred === 'auto') && brevoKey) {
                const sender = this.parseSenderAddress(this.getSetting('BREVO_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user);
                res = await this.sendViaBrevoApi(brevoKey, sender, syntheticPayload, params.subject, params.text, htmlBody, timestamp);
            }
            else if ((preferred === 'gmail' || preferred === 'auto') && gmailClientId && gmailClientSecret && gmailRefreshToken) {
                const sender = this.parseSenderAddress(this.getSetting('GMAIL_FROM') || this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user, 'noreply@gmail.com');
                res = await this.sendViaGmailApi(gmailClientId, gmailClientSecret, gmailRefreshToken, sender, syntheticPayload, params.subject, params.text, htmlBody, timestamp);
            }
            else if ((preferred === 'resend' || preferred === 'auto') && resendKey) {
                const { sender, replyTo } = this.resolveSenderForResend();
                res = await this.sendViaResendApi(resendKey, sender.formatted, replyTo, syntheticPayload, params.subject, params.text, htmlBody, timestamp);
            }
            else {
                this.initTransporter();
                if (this.isConfigured && this.transporter) {
                    const smtpFrom = this.parseSenderAddress(this.getSetting('EMAIL_FROM') || this.getSetting('SMTP_FROM') || smtp.user).formatted;
                    res = await this.sendViaSmtp(smtpFrom, syntheticPayload, params.subject, params.text, htmlBody, timestamp);
                }
            }
            if (!res || !res.success) {
                return {
                    delivered: false,
                    status: 'FAILED',
                    provider: res?.provider || providerStatus.activeProvider,
                    retryable: true,
                    timestamp,
                    error: res?.error || 'Email delivery failed across configured transport.',
                };
            }
            return {
                delivered: true,
                status: 'DELIVERED',
                provider: res.provider,
                retryable: false,
                timestamp: res.timestamp,
                messageId: res.messageId,
            };
        }
        catch (err) {
            return {
                delivered: false,
                status: 'FAILED',
                provider: providerStatus.activeProvider,
                retryable: true,
                timestamp,
                error: err instanceof Error ? err.message : 'Unexpected email dispatch error',
            };
        }
    }
}
export const emailService = new EmailService();
//# sourceMappingURL=EmailService.js.map