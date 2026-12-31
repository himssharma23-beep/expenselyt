// ============================================================
// Auth Routes - Login / Register / Logout
// ============================================================
const express = require('express');
const router = express.Router();
const pgDb = require('../db/postgres-auth');
const userTheme = require('../db/user-theme');
const pgCoreDb = require('../db/postgres-core');
const { assertPostgresConfigured } = require('../db/provider');
const { guestOnly, requireAuth } = require('../middleware/auth');
const {
  clearFailedLoginAttempts,
  loginLockoutMiddleware,
  loginRateLimiter,
  passwordResetRateLimiter,
  publicContactRateLimiter,
  registerFailedLoginAttempt,
  registerRateLimiter,
} = require('../middleware/security');
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'expense-manager-jwt-secret-change-in-prod';

function buildAuthTokenPayload(userId, displayName, authTag, sessionId = null) {
  const payload = {
    userId,
    displayName,
    authTag: String(authTag || ''),
  };
  if (sessionId) payload.sessionId = String(sessionId);
  return payload;
}
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { multerFileFilterFor } = require('../utils/upload-security');
const {
  sendAdminNewUserEmail,
  sendPasswordResetEmail,
  sendPhoneLoginHelpEmail,
  sendWelcomeEmail,
  isEmailEnabled,
} = require('../utils/mailer');

const REGION_TO_CURRENCY = {
  IN: 'INR', US: 'USD', GB: 'GBP', AE: 'AED', AU: 'AUD', CA: 'CAD', SG: 'SGD',
  JP: 'JPY', CN: 'CNY', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR',
};
const DEFAULT_LOCALE_BY_CURRENCY = {
  INR: 'en-IN', USD: 'en-US', GBP: 'en-GB', EUR: 'de-DE', AED: 'en-AE',
  AUD: 'en-AU', CAD: 'en-CA', SGD: 'en-SG', JPY: 'ja-JP', CNY: 'zh-CN',
};
const TIMEZONE_TO_REGION = {
  'asia/kolkata': 'IN',
  'asia/calcutta': 'IN',
  'asia/dubai': 'AE',
  'asia/singapore': 'SG',
  'asia/tokyo': 'JP',
  'asia/shanghai': 'CN',
  'asia/hong_kong': 'CN',
  'europe/london': 'GB',
  'europe/dublin': 'IE',
  'europe/berlin': 'DE',
  'europe/paris': 'FR',
  'europe/madrid': 'ES',
  'europe/rome': 'IT',
  'europe/amsterdam': 'NL',
  'america/new_york': 'US',
  'america/chicago': 'US',
  'america/denver': 'US',
  'america/los_angeles': 'US',
  'america/phoenix': 'US',
  'america/toronto': 'CA',
  'america/vancouver': 'CA',
  'australia/sydney': 'AU',
  'australia/melbourne': 'AU',
  'australia/perth': 'AU',
};

function normalizeLocaleCode(locale) {
  const cleaned = String(locale || '').trim().replace(/_/g, '-');
  return /^[a-z]{2,3}(?:-[A-Z]{2})?$/i.test(cleaned) ? cleaned : null;
}

function normalizeCurrencyCode(code) {
  const cleaned = String(code || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : null;
}

function normalizePhone(phone) {
  const cleaned = String(phone || '').trim();
  if (!cleaned) return null;
  const normalized = cleaned.replace(/[^\d+]/g, '');
  if (!/^\+?\d{7,15}$/.test(normalized)) return null;
  return normalized;
}

function normalizeInviteToken(token) {
  return String(token || '').trim();
}

function inferRegionFromTimeZone(timeZone) {
  const normalized = String(timeZone || '').trim().toLowerCase();
  if (!normalized) return '';
  return TIMEZONE_TO_REGION[normalized] || '';
}

function inferPreferences(req) {
  const explicitLocale = normalizeLocaleCode(req.body?.locale_code);
  const explicitTimeZone = String(req.body?.time_zone || req.body?.timeZone || req.headers['x-time-zone'] || '').trim();
  const acceptLanguage = String(req.headers['accept-language'] || '').split(',')[0];
  const localeCode = explicitLocale || normalizeLocaleCode(acceptLanguage) || 'en-US';
  const region = localeCode.includes('-') ? localeCode.split('-')[1].toUpperCase() : '';
  const timeZoneRegion = inferRegionFromTimeZone(explicitTimeZone);
  const currencyCode = normalizeCurrencyCode(req.body?.currency_code) || REGION_TO_CURRENCY[region] || REGION_TO_CURRENCY[timeZoneRegion] || 'USD';
  return {
    currency_code: currencyCode,
    locale_code: DEFAULT_LOCALE_BY_CURRENCY[currencyCode] || localeCode,
  };
}

function getAuthTransport(req) {
  const platform = String(req.headers['x-client-platform'] || '').trim().toLowerCase();
  if (platform && platform !== 'web') return 'mobile';
  return 'web';
}

function parseUserAgent(userAgent) {
  const ua = String(userAgent || '').trim();
  const lowered = ua.toLowerCase();
  let browser = 'Browser';
  if (lowered.includes('edg/')) browser = 'Edge';
  else if (lowered.includes('opr/') || lowered.includes('opera')) browser = 'Opera';
  else if (lowered.includes('chrome/') && !lowered.includes('edg/')) browser = 'Chrome';
  else if (lowered.includes('firefox/')) browser = 'Firefox';
  else if (lowered.includes('safari/') && !lowered.includes('chrome/')) browser = 'Safari';

  let os = 'Unknown OS';
  if (lowered.includes('windows')) os = 'Windows';
  else if (lowered.includes('android')) os = 'Android';
  else if (lowered.includes('iphone') || lowered.includes('ipad') || lowered.includes('ios')) os = 'iOS';
  else if (lowered.includes('mac os') || lowered.includes('macintosh')) os = 'macOS';
  else if (lowered.includes('linux')) os = 'Linux';

  return { browser, os };
}

function buildClientInfo(req, transport = getAuthTransport(req)) {
  const userAgent = String(req.headers['user-agent'] || '').trim();
  const ipAddress = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.ip || '').trim() || null;
  const clientNameHeader = String(req.headers['x-client-name'] || '').trim();
  const deviceNameHeader = String(req.headers['x-device-name'] || '').trim();
  const platformHeader = String(req.headers['x-client-platform'] || '').trim().toLowerCase();

  if (transport === 'mobile') {
    const platform = platformHeader || 'mobile';
    const clientName = clientNameHeader || 'Expense Lite AI Mobile';
    const deviceName = deviceNameHeader || `${platform.charAt(0).toUpperCase()}${platform.slice(1)} device`;
    return {
      platform,
      client_name: clientName,
      device_name: deviceName,
      user_agent: userAgent || `${clientName} (${platform})`,
      ip_address: ipAddress,
      subtitle: `${clientName} - ${platform}`,
    };
  }

  const { browser, os } = parseUserAgent(userAgent);
  return {
    platform: 'web',
    client_name: browser,
    device_name: `${browser} on ${os}`,
    user_agent: userAgent || `${browser} on ${os}`,
    ip_address: ipAddress,
    subtitle: `${browser} - ${os}`,
  };
}

function touchWebSessionState(req) {
  if (!req.session) return;
  const nowIso = new Date().toISOString();
  if (!req.session.createdAt) req.session.createdAt = nowIso;
  req.session.lastSeenAt = nowIso;
  req.session.deviceInfo = {
    ...(req.session.deviceInfo || {}),
    ...buildClientInfo(req, 'web'),
  };
}

function saveSessionAsync(req) {
  return new Promise((resolve, reject) => {
    if (!req?.session?.save) return resolve();
    req.session.save((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function buildImpersonationState(session = {}) {
  const source = session?.impersonation;
  const adminUserId = Number(source?.original_admin_user_id || 0);
  const targetUserId = Number(source?.target_user_id || 0);
  if (!adminUserId || !targetUserId) return null;
  return {
    active: true,
    admin_user_id: adminUserId,
    admin_display_name: String(source?.original_admin_display_name || ''),
    target_user_id: targetUserId,
    target_display_name: String(source?.target_user_display_name || ''),
    started_at: source?.started_at || null,
  };
}

async function issueAuthToken(req, userId, displayName, authTag) {
  const transport = getAuthTransport(req);
  if (transport === 'mobile') {
    const sessionId = await pgDb.createMobileAuthSession(userId, authTag, buildClientInfo(req, 'mobile'));
    return jwt.sign(buildAuthTokenPayload(userId, displayName, authTag, sessionId), JWT_SECRET, { expiresIn: '30d' });
  }
  touchWebSessionState(req);
  return jwt.sign(buildAuthTokenPayload(userId, displayName, authTag), JWT_SECRET, { expiresIn: '30d' });
}

function getAllowedGoogleAudiences() {
  const explicit = String(process.env.GOOGLE_OAUTH_CLIENT_IDS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const dynamicWebIds = Object.entries(process.env)
    .filter(([key, value]) => key.startsWith('GOOGLE_WEB_CLIENT_ID') && String(value || '').trim())
    .map(([, value]) => String(value).trim());
  const specific = [
    process.env.GOOGLE_WEB_CLIENT_ID,
    process.env.GOOGLE_WEB_CLIENT_ID_LOCAL,
    process.env.GOOGLE_WEB_CLIENT_ID_PROD,
    process.env.GOOGLE_ANDROID_CLIENT_ID,
    process.env.GOOGLE_IOS_CLIENT_ID,
  ].map((v) => String(v || '').trim()).filter(Boolean);
  return new Set([...explicit, ...specific, ...dynamicWebIds]);
}

function getAllowedAppleAudiences() {
  const explicit = String(process.env.APPLE_AUDIENCES || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const specific = [
    process.env.APPLE_BUNDLE_ID,
    process.env.IOS_BUNDLE_ID,
    process.env.EXPO_PUBLIC_IOS_BUNDLE_ID,
    process.env.APPLE_SERVICE_ID,
    'com.expenselyt.app',
  ].map((value) => String(value || '').trim()).filter(Boolean);
  return new Set([...explicit, ...specific]);
}

async function verifyGoogleIdToken(idToken) {
  const token = String(idToken || '').trim();
  if (!token) throw new Error('Missing Google ID token');

  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
  if (!response.ok) throw new Error('Invalid Google token');
  const payload = await response.json();

  const issuer = String(payload.iss || '');
  if (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') {
    throw new Error('Invalid Google token issuer');
  }
  const exp = Number(payload.exp || 0);
  if (!exp || exp * 1000 <= Date.now()) throw new Error('Google token expired');

  const audience = String(payload.aud || '').trim();
  const allowedAudiences = getAllowedGoogleAudiences();
  if (allowedAudiences.size > 0 && !allowedAudiences.has(audience)) {
    throw new Error('Google token audience is not allowed');
  }

  const email = String(payload.email || '').trim().toLowerCase();
  const verified = String(payload.email_verified || '').toLowerCase() === 'true';
  if (!email || !verified) throw new Error('Google account email is not verified');

  return {
    provider: 'google',
    providerUserId: String(payload.sub || '').trim(),
    email,
    displayName: String(payload.name || payload.given_name || email.split('@')[0] || 'Google User').trim(),
    avatarUrl: String(payload.picture || '').trim() || null,
  };
}

async function verifyAppleIdToken(idToken) {
  const token = String(idToken || '').trim();
  if (!token) throw new Error('Missing Apple ID token');

  const decoded = jwt.decode(token, { complete: true });
  const header = decoded?.header || {};
  const kid = String(header.kid || '').trim();
  const alg = String(header.alg || '').trim();
  if (!kid || alg !== 'RS256') throw new Error('Invalid Apple token header');

  const response = await fetch('https://appleid.apple.com/auth/keys');
  if (!response.ok) throw new Error('Unable to verify Apple token');
  const keyPayload = await response.json();
  const jwk = Array.isArray(keyPayload?.keys) ? keyPayload.keys.find((entry) => String(entry.kid || '').trim() === kid) : null;
  if (!jwk) throw new Error('Apple signing key not found');

  let publicKey;
  try {
    publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    throw new Error('Invalid Apple signing key');
  }

  const allowedAudiences = [...getAllowedAppleAudiences()];
  const verifyOptions = {
    algorithms: ['RS256'],
    issuer: 'https://appleid.apple.com',
  };
  if (allowedAudiences.length) verifyOptions.audience = allowedAudiences;

  let payload;
  try {
    payload = jwt.verify(token, publicKey, verifyOptions);
  } catch {
    throw new Error('Invalid Apple token');
  }

  const providerUserId = String(payload.sub || '').trim();
  if (!providerUserId) throw new Error('Apple account identifier is missing');

  const email = String(payload.email || '').trim().toLowerCase() || null;
  return {
    provider: 'apple',
    providerUserId,
    email,
    displayName: '',
    avatarUrl: null,
  };
}

function normalizeUsernameSeed(seed) {
  const cleaned = String(seed || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '');
  if (cleaned.length >= 3) return cleaned.slice(0, 24);
  return `user${Date.now().toString().slice(-6)}`;
}

async function createUniqueUsername(base) {
  const root = normalizeUsernameSeed(base);
  let candidate = root;
  let tries = 0;
  while (await pgDb.findUserByUsername(candidate)) {
    tries += 1;
    candidate = `${root.slice(0, 18)}${Math.floor(1000 + Math.random() * 9000)}`;
    if (tries > 20) {
      candidate = `user${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 10)}`;
      if (!(await pgDb.findUserByUsername(candidate))) break;
    }
  }
  return candidate;
}

const uploadDir = path.join(__dirname, '..', 'public', 'uploads', 'profile');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `u${req.session?.userId || 'x'}_${Date.now()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: multerFileFilterFor('image'),
});

assertPostgresConfigured();

// GET /login
router.get('/login', guestOnly, (req, res) => {
  res.sendFile('login.html', { root: './views' });
});

// GET /register
router.get('/register', guestOnly, (req, res) => {
  res.sendFile('register.html', { root: './views' });
});

router.get('/api/auth/live-split-invite/:token', guestOnly, async (req, res) => {
  try {
    const invite = await pgCoreDb.getLiveSplitInviteByToken(normalizeInviteToken(req.params.token));
    if (!invite || invite.status !== 'pending') {
      return res.status(404).json({ error: 'Invite not found or already used' });
    }
    return res.json({
      success: true,
      invite: {
        invite_token: invite.invite_token,
        inviter_name: String(invite.inviter_display_name || invite.inviter_username || 'A friend').trim(),
        target_email: String(invite.target_email || '').trim().toLowerCase() || null,
        target_phone: String(invite.target_phone || '').trim() || null,
        target_name: String(invite.target_name || '').trim() || null,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not load invite' });
  }
});

router.get('/forgot-password', guestOnly, (req, res) => {
  res.sendFile('forgot-password.html', { root: './views' });
});

// POST /api/auth/register
router.post('/api/auth/register', registerRateLimiter, async (req, res) => {
  try {
    const authDb = pgDb;
    const { username, email, password, display_name, mobile } = req.body;
    const inviteToken = normalizeInviteToken(req.body?.invite_token);
    let invite = null;
    if (inviteToken) {
      invite = await pgCoreDb.getLiveSplitInviteByToken(inviteToken);
      if (!invite || invite.status !== 'pending') {
        return res.status(400).json({ error: 'This invite is no longer valid. Ask the sender to send a new one.' });
      }
    }
    const inviteEmail = String(invite?.target_email || '').trim().toLowerCase() || null;
    const invitePhone = normalizePhone(invite?.target_phone || null);
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const normalizedMobile = invitePhone || normalizePhone(mobile);

    if (!username || !email || !password || !display_name) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return res.status(400).json({ error: 'Invalid email address' });
    if (mobile && !normalizedMobile && !invitePhone) return res.status(400).json({ error: 'Invalid phone number' });
    if (inviteEmail && normalizedEmail !== inviteEmail) {
      return res.status(400).json({ error: `This invite must be registered using ${inviteEmail}` });
    }
    if (invitePhone && normalizedMobile !== invitePhone) {
      return res.status(400).json({ error: 'This invite must be registered using the invited phone number' });
    }

    if (await authDb.findUserByUsername(username)) return res.status(400).json({ error: 'Username already taken' });
    if (await authDb.findUserByEmail(normalizedEmail)) return res.status(400).json({ error: 'Email already registered' });
    if (normalizedMobile && await authDb.findUserByMobile(normalizedMobile)) {
      return res.status(400).json({ error: 'Phone number already registered' });
    }

    const prefs = inferPreferences(req);
    const userId = await authDb.createUser(username, normalizedEmail, password, display_name, prefs, normalizedMobile);
    if (inviteToken) {
      await pgCoreDb.bindLiveSplitInviteToUser(inviteToken, userId);
    }
    await authDb.assignSignupPlanToUser(userId);
    await Promise.allSettled([
      sendAdminNewUserEmail({ user: { display_name, username, email: normalizedEmail } }),
      sendWelcomeEmail({ to: normalizedEmail, name: display_name }),
    ]);
    const authTag = await authDb.getUserAuthTag(userId);
    const transport = getAuthTransport(req);
    req.session.userId = userId;
    req.session.displayName = display_name;
    req.session.authTag = authTag;
    req.session.authTransport = transport;
    if (transport === 'web') touchWebSessionState(req);

    const token = await issueAuthToken(req, userId, display_name, authTag);
    if (transport === 'web') await saveSessionAsync(req);
    res.json({ success: true, redirect: '/', token, user: { id: userId, display_name, username, email: normalizedEmail, mobile: normalizedMobile, avatar_url: null, currency_code: prefs.currency_code, locale_code: prefs.locale_code } });
  } catch (err) {
    console.error('Register error:', err);
    if (err?.code === '23505') {
      if (String(err.constraint || '').includes('username')) {
        return res.status(400).json({ error: 'Username already taken' });
      }
      if (String(err.constraint || '').includes('email')) {
        return res.status(400).json({ error: 'Email already registered' });
      }
      return res.status(400).json({ error: 'That account information is already in use' });
    }
    res.status(500).json({ error: 'Registration failed' });
  }
});

router.post('/api/auth/forgot-password', guestOnly, passwordResetRateLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    const user = await pgDb.findUserByEmail(email);
    if (user && isEmailEnabled()) {
      const token = await pgDb.createPasswordReset(user.id);
      const otpCode = await pgDb.generateOtp(user.id, 'password_reset', 'email');
      const baseUrl = process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
      await sendPasswordResetEmail({
        to: user.email,
        name: user.display_name,
        resetCode: otpCode,
        resetLink: `${baseUrl}/reset-password?token=${token}`,
      });
    }

    res.json({ success: true, message: 'If that email exists, a reset email has been sent.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/api/auth/forgot-password/reset', guestOnly, passwordResetRateLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const password = String(req.body?.password || '');

    if (!email || !code || password.length < 6) {
      return res.status(400).json({ error: 'Email, reset code, and a new password are required.' });
    }

    const user = await pgDb.findUserByEmail(email);
    if (!user) return res.status(400).json({ error: 'Invalid email or reset code.' });

    const ok = await pgDb.useOtp(user.id, code, 'password_reset');
    if (!ok) return res.status(400).json({ error: 'Invalid or expired reset code.' });

    await pgDb.resetUserPassword(user.id, bcrypt.hashSync(password, 10));
    res.json({ success: true, message: 'Password reset successfully. You can now log in.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/api/auth/phone-login-help', guestOnly, publicContactRateLimiter, async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const note = String(req.body?.note || '').trim();

    if (!phone || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Phone number and valid email are required.' });
    }

    if (isEmailEnabled()) {
      await sendPhoneLoginHelpEmail({ phone, email, name, note });
    }

    res.json({ success: true, message: 'Your request has been sent to the admin.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/login
router.post('/api/auth/login', loginRateLimiter, loginLockoutMiddleware, async (req, res) => {
  try {
    const authDb = pgDb;
    const { username, password } = req.body;
    const normalizedIdentifier = String(username || '').trim().toLowerCase();

    if (!username || !password) {
      return res.status(400).json({ error: 'Email or phone number and password required' });
    }

    let user = await authDb.findUserByUsername(username);
    if (!user) user = await authDb.findUserByEmail(username);
    if (!user) user = await authDb.findUserByMobile(username);

    if (!user || !authDb.verifyPassword(password, user.password_hash)) {
      registerFailedLoginAttempt(req, normalizedIdentifier);
      return res.status(401).json({ error: 'Invalid email, phone number, or password' });
    }
    clearFailedLoginAttempts(req, normalizedIdentifier);

    if (!user.currency_code || !user.locale_code) {
      const prefs = inferPreferences(req);
      user = await authDb.updateUserProfile(user.id, prefs);
    }

    const authTag = await authDb.getUserAuthTag(user.id);
    const transport = getAuthTransport(req);
    req.session.userId = user.id;
    req.session.displayName = user.display_name;
    req.session.authTag = authTag;
    req.session.authTransport = transport;
    if (transport === 'web') touchWebSessionState(req);

    const token = await issueAuthToken(req, user.id, user.display_name, authTag);
    if (transport === 'web') await saveSessionAsync(req);
    res.json({ success: true, redirect: '/', token, user: { id: user.id, display_name: user.display_name, username: user.username, email: user.email, mobile: user.mobile || null, avatar_url: user.avatar_url || null, currency_code: user.currency_code, locale_code: user.locale_code } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/api/auth/social', loginRateLimiter, async (req, res) => {
  try {
    const provider = String(req.body?.provider || '').trim().toLowerCase();
    const idToken = String(req.body?.id_token || '').trim();
    if (!provider || !idToken) {
      return res.status(400).json({ error: 'Provider and ID token are required' });
    }
    if (!['google', 'apple'].includes(provider)) {
      return res.status(400).json({ error: 'Unsupported social provider' });
    }

    const profile = provider === 'apple'
      ? await verifyAppleIdToken(idToken)
      : await verifyGoogleIdToken(idToken);
    const inviteToken = normalizeInviteToken(req.body?.invite_token);
    let invite = null;
    if (inviteToken) {
      invite = await pgCoreDb.getLiveSplitInviteByToken(inviteToken);
      if (!invite || invite.status !== 'pending') {
        return res.status(400).json({ error: 'This invite is no longer valid. Ask the sender to send a new one.' });
      }
    }
    const providedEmail = String(req.body?.email || '').trim().toLowerCase() || null;
    const providedName = String(req.body?.display_name || '').trim() || null;
    if (provider === 'apple') {
      profile.email = profile.email || providedEmail || null;
      profile.displayName = profile.displayName || providedName || '';
    }
    if (invite?.target_email) {
      const lockedInviteEmail = String(invite.target_email || '').trim().toLowerCase();
      if (!profile.email || String(profile.email).trim().toLowerCase() !== lockedInviteEmail) {
        return res.status(400).json({ error: `This invite must be registered using ${lockedInviteEmail}` });
      }
    }
    if (invite?.target_phone) {
      return res.status(400).json({ error: 'Phone-invite registration must be completed with the invited phone number on the register form.' });
    }
    const socialDisplayName = String(profile.displayName || '').trim() || String(profile.email || '').split('@')[0] || (provider === 'apple' ? 'Apple User' : 'Google User');

    let user = null;
    if (provider === 'apple') {
      user = await pgDb.findUserByAppleUserId(profile.providerUserId);
    }
    if (!user && profile.email) {
      user = await pgDb.findUserByEmail(profile.email);
    }
    let isNewUser = false;

    if (!user) {
      if (!profile.email) {
        return res.status(400).json({ error: 'Apple did not provide an email for this account. Please try Sign in with Apple again and share your email the first time.' });
      }
      isNewUser = true;
      const usernameSeed = profile.email.split('@')[0] || socialDisplayName || 'user';
      const username = await createUniqueUsername(usernameSeed);
      const randomPassword = crypto.randomBytes(32).toString('hex');
      const prefs = inferPreferences(req);
      const userId = await pgDb.createUser(username, profile.email, randomPassword, socialDisplayName, prefs, null);
      if (inviteToken) {
        await pgCoreDb.bindLiveSplitInviteToUser(inviteToken, userId);
      }
      await pgDb.assignSignupPlanToUser(userId);

      await Promise.allSettled([
        sendAdminNewUserEmail({ user: { display_name: socialDisplayName, username, email: profile.email } }),
        sendWelcomeEmail({ to: profile.email, name: socialDisplayName }),
      ]);

      if (profile.avatarUrl) {
        await pgDb.updateUserProfile(userId, { avatar_url: profile.avatarUrl });
      }
      user = await pgDb.findUserById(userId);
    }

    const socialProfileUpdate = {};
    if (provider === 'apple' && profile.providerUserId && user?.apple_user_id !== profile.providerUserId) {
      socialProfileUpdate.apple_user_id = profile.providerUserId;
    }
    if (!user?.avatar_url && profile.avatarUrl) {
      socialProfileUpdate.avatar_url = profile.avatarUrl;
    }
    if (!user?.display_name && socialDisplayName) {
      socialProfileUpdate.display_name = socialDisplayName;
    }
    if (Object.keys(socialProfileUpdate).length > 0) {
      user = await pgDb.updateUserProfile(user.id, socialProfileUpdate);
    }

    if (!user) return res.status(500).json({ error: 'Failed to create social account' });
    if (inviteToken) {
      await pgCoreDb.bindLiveSplitInviteToUser(inviteToken, user.id);
    }

    if (!user.currency_code || !user.locale_code) {
      const prefs = inferPreferences(req);
      user = await pgDb.updateUserProfile(user.id, prefs);
    }

    const authTag = await pgDb.getUserAuthTag(user.id);
    const transport = getAuthTransport(req);
    req.session.userId = user.id;
    req.session.displayName = user.display_name;
    req.session.authTag = authTag;
    req.session.authTransport = transport;
    if (transport === 'web') touchWebSessionState(req);

    const token = await issueAuthToken(req, user.id, user.display_name, authTag);
    if (transport === 'web') await saveSessionAsync(req);
    res.json({
      success: true,
      redirect: '/',
      token,
      provider,
      is_new_user: isNewUser,
      user: {
        id: user.id,
        display_name: user.display_name,
        username: user.username,
        email: user.email,
        mobile: user.mobile || null,
        avatar_url: user.avatar_url || null,
        currency_code: user.currency_code,
        locale_code: user.locale_code,
      },
    });
  } catch (err) {
    console.error('Social auth error:', err);
    res.status(401).json({ error: err.message || 'Social login failed' });
  }
});

// POST /api/auth/logout
router.post('/api/auth/logout', requireAuth, async (req, res) => {
  const pushToken = req.body?.push_token || req.body?.token || null;
  try {
    if (pushToken) {
      await pgDb.deactivatePushDeviceToken(req.session.userId, pushToken);
    }
    if (req.session?.authTransport === 'mobile' && req.session?.mobileSessionId) {
      await pgDb.revokeMobileAuthSession(req.session.userId, req.session.mobileSessionId);
      return res.json({ success: true, redirect: '/login' });
    }
  } catch (_err) {}
  req.session.destroy(() => {
    res.json({ success: true, redirect: '/login' });
  });
});

// GET /api/auth/me
router.get('/api/auth/me', requireAuth, async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const user = await pgDb.findUserById(req.session.userId);
  if (!user) return res.status(401).json({ error: 'User not found' });
  const uiTheme = await userTheme.getUserTheme(req.session.userId).catch(() => 'forest');
  res.json({
    ...user,
    ui_theme: uiTheme,
    impersonation: buildImpersonationState(req.session),
  });
});

router.put('/api/auth/theme', requireAuth, async (req, res) => {
  try {
    const theme = await userTheme.setUserTheme(req.session.userId, req.body?.theme);
    res.json({ success: true, theme });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.statusCode ? err.message : 'Could not save the theme.' });
  }
});

router.post('/api/auth/impersonation/stop', requireAuth, async (req, res) => {
  try {
    const impersonation = buildImpersonationState(req.session);
    if (!impersonation?.active) {
      return res.status(400).json({ error: 'No active impersonation session.' });
    }

    const adminUser = await pgDb.findUserById(impersonation.admin_user_id);
    if (!adminUser || !adminUser.is_active || adminUser.role !== 'admin') {
      return res.status(401).json({ error: 'Original admin account is no longer available.' });
    }

    const authTag = await pgDb.getUserAuthTag(adminUser.id);
    if (!authTag) {
      return res.status(401).json({ error: 'Original admin session is no longer valid.' });
    }

    req.session.userId = adminUser.id;
    req.session.displayName = adminUser.display_name;
    req.session.authTag = authTag;
    req.session.authTransport = 'web';
    delete req.session.mobileSessionId;
    delete req.session.clientPlatform;
    delete req.session.impersonation;
    touchWebSessionState(req);

    res.json({ success: true, redirect: '/' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not stop impersonation' });
  }
});

router.get('/api/auth/sessions', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.session.userId || 0);
    const currentAuthTag = String(req.session?.authTag || '').trim() || null;
    const currentBrowserSid = req.session?.authTransport === 'web' ? String(req.sessionID || '') : null;
    const currentMobileSid = req.session?.authTransport === 'mobile' ? String(req.session.mobileSessionId || '') : null;
    const [browserSessions, mobileSessions] = await Promise.all([
      pgDb.listBrowserSessions(userId, currentBrowserSid, req.session?.authTransport === 'web' ? req.session : null, currentAuthTag),
      pgDb.listMobileAuthSessions(userId, currentMobileSid, currentAuthTag),
    ]);
    const sessions = [...browserSessions, ...mobileSessions].sort((a, b) => {
      const aTime = new Date(a.last_seen_at || a.created_at || 0).getTime();
      const bTime = new Date(b.last_seen_at || b.created_at || 0).getTime();
      return bTime - aTime;
    });
    res.json({
      success: true,
      sessions,
      summary: {
        total: sessions.length,
        browsers: browserSessions.length,
        mobile: mobileSessions.length,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load active sessions' });
  }
});

router.post('/api/auth/logout-session', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.session.userId || 0);
    const sessionId = String(req.body?.session_id || '').trim();
    const kind = String(req.body?.kind || '').trim().toLowerCase();
    if (!sessionId || !['browser', 'mobile'].includes(kind)) {
      return res.status(400).json({ error: 'Session id and valid kind are required.' });
    }

    const currentBrowserSid = req.session?.authTransport === 'web' ? String(req.sessionID || '') : '';
    const currentMobileSid = req.session?.authTransport === 'mobile' ? String(req.session.mobileSessionId || '') : '';
    const currentSessionRevoked = (
      (kind === 'browser' && currentBrowserSid && sessionId === currentBrowserSid)
      || (kind === 'mobile' && currentMobileSid && sessionId === currentMobileSid)
    );

    let revoked = false;
    if (kind === 'browser') {
      if (currentSessionRevoked) {
        return req.session.destroy(() => {
          res.json({ success: true, current_session_revoked: true, redirect: '/login' });
        });
      }
      revoked = await pgDb.revokeBrowserSession(userId, sessionId);
    } else {
      revoked = await pgDb.revokeMobileAuthSession(userId, sessionId);
      if (currentSessionRevoked) {
        return res.json({ success: true, current_session_revoked: true, redirect: '/login' });
      }
    }

    if (!revoked) return res.status(404).json({ error: 'That session was not found.' });
    res.json({ success: true, current_session_revoked: false });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not log out that session' });
  }
});

router.post('/api/auth/logout-other-sessions', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.session.userId || 0);
    const currentBrowserSid = req.session?.authTransport === 'web' ? String(req.sessionID || '') : null;
    const currentMobileSid = req.session?.authTransport === 'mobile' ? String(req.session.mobileSessionId || '') : null;
    const [browserCount, mobileCount] = await Promise.all([
      pgDb.revokeOtherBrowserSessions(userId, currentBrowserSid),
      pgDb.revokeOtherMobileAuthSessions(userId, currentMobileSid),
    ]);
    res.json({ success: true, revoked_count: Number(browserCount || 0) + Number(mobileCount || 0) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not log out other devices' });
  }
});

router.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const user = await pgDb.updateUserProfile(req.session.userId, req.body || {});
    req.session.displayName = user.display_name;
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const { current_password, new_password } = req.body || {};
    const result = await pgDb.changeUserPassword(req.session.userId, current_password, new_password);
    const user = await pgDb.findUserById(req.session.userId);
    const authTag = String(result?.auth_tag || '');
    if (req.session) {
      req.session.authTag = authTag;
      req.session.displayName = user?.display_name || req.session.displayName;
    }
    let token;
    if (req.session?.authTransport === 'mobile' && req.session?.mobileSessionId) {
      await pgDb.refreshMobileAuthSessionAuthTag(req.session.mobileSessionId, req.session.userId, authTag);
      token = jwt.sign(buildAuthTokenPayload(req.session.userId, user?.display_name || req.session.displayName || '', authTag, req.session.mobileSessionId), JWT_SECRET, { expiresIn: '30d' });
    } else {
      touchWebSessionState(req);
      token = jwt.sign(buildAuthTokenPayload(req.session.userId, user?.display_name || req.session.displayName || '', authTag), JWT_SECRET, { expiresIn: '30d' });
    }
    res.json({ success: true, token });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    await pgDb.softDeleteUser(req.session.userId, req.session.userId);
    req.session.destroy(() => {
      res.json({ success: true, redirect: '/login' });
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/api/auth/profile-photo', requireAuth, upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Photo file is required' });
    const avatarUrl = `/uploads/profile/${req.file.filename}`;
    const user = await pgDb.updateUserProfile(req.session.userId, { avatar_url: avatarUrl });
    req.session.displayName = user.display_name;
    res.json({ success: true, avatar_url: avatarUrl, user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /reset-password - show reset form
router.get('/reset-password', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.redirect('/login');
  try {
    const reset = await pgDb.getPasswordResetByToken(token);
    if (!reset) {
      return res.send(`<html><body style="font-family:sans-serif;text-align:center;padding:80px"><h2>Link expired or invalid</h2><a href="/login">Back to login</a></body></html>`);
    }
    res.send(`<!DOCTYPE html><html><head><title>Reset Password</title>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style>body{font-family:'DM Sans',sans-serif;background:#f5f6fa;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
  .box{background:#fff;border-radius:12px;padding:40px;width:360px;box-shadow:0 4px 24px #0001}
  h2{margin:0 0 24px;font-size:22px}
  input{width:100%;padding:10px 12px;border:1px solid #ddd;border-radius:6px;font-size:14px;box-sizing:border-box;margin-bottom:14px}
  button{width:100%;padding:11px;background:#145A3C;color:#fff;border:none;border-radius:6px;font-size:15px;cursor:pointer;font-weight:600}
  .msg{padding:10px;border-radius:6px;margin-bottom:14px;font-size:13px;display:none}</style></head>
  <body><div class="box"><h2>Set New Password</h2>
  <div id="msg" class="msg"></div>
  <input type="password" id="p1" placeholder="New password" required minlength="6">
  <input type="password" id="p2" placeholder="Confirm password" required>
  <button onclick="doReset()">Reset Password</button>
  <script>
  async function doReset(){
    const p1=document.getElementById('p1').value,p2=document.getElementById('p2').value;
    if(p1!==p2){showMsg('Passwords do not match','#FFF3CD');return;}
    if(p1.length<6){showMsg('Minimum 6 characters','#FFF3CD');return;}
    const r=await fetch('/api/reset-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:'${token}',password:p1})});
    const d=await r.json();
    if(d.success){showMsg('Password reset! Redirecting...','#D4EDDA');setTimeout(()=>location.href='/login',1500);}
    else showMsg(d.error||'Error','#F8D7DA');
  }
  function showMsg(m,bg){const e=document.getElementById('msg');e.textContent=m;e.style.background=bg;e.style.display='block';}
  </script></div></body></html>`);
  } catch (_err) {
    res.send(`<html><body style="font-family:sans-serif;text-align:center;padding:80px"><h2>Link expired or invalid</h2><a href="/login">Back to login</a></body></html>`);
  }
});

// POST /api/reset-password - process reset (no auth required)
router.post('/api/reset-password', passwordResetRateLimiter, async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || password.length < 6) return res.status(400).json({ error: 'Invalid request' });
    const success = await pgDb.usePasswordReset(token, bcrypt.hashSync(password, 10));
    if (!success) return res.status(400).json({ error: 'Link expired or already used' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
