'use strict';

// Token login for the Expenselyt-Tenant and Expenselyt-Society mobile apps.
//
// The web portals keep their state in the express-session cookie
// (req.session.tenantPortal / tenantPortalPending, and the society versions).
// The apps send no cookie. Instead they send:
//   x-portal-app: tenant | society
//   Authorization: Bearer <token>          (after login)
//   x-portal-pending: <pending_token>       (between send-otp and verify-otp)
//
// This middleware turns those into the same req.session keys before the
// route runs. When the route answers, it puts the new state into the JSON
// body (token / pending_token) and puts the session keys back as they were,
// so nothing about the app login is stored in the session table.

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const PORTALS = {
  tenant: { authKey: 'tenantPortal', pendingKey: 'tenantPortalPending', idKey: 'tenantId' },
  society: { authKey: 'societyPortal', pendingKey: 'societyPortalPending', idKey: 'memberId' },
};

const TOKEN_TTL = process.env.PORTAL_APP_TOKEN_TTL || '60d';
const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function baseSecret(name, fallback) {
  return String(process.env[name] || fallback);
}

function tokenSecret() {
  // Separate from the main app JWT secret, so a portal token can never be used as a user token.
  return crypto
    .createHmac('sha256', baseSecret('JWT_SECRET', 'expense-manager-jwt-secret-change-in-prod'))
    .update('expenselyt-portal-app-token-v1')
    .digest();
}

function pendingKey() {
  return crypto
    .createHash('sha256')
    .update(`${baseSecret('SESSION_SECRET', 'expense-manager-secret-change-in-production')}:portal-app-pending-v1`)
    .digest();
}

function audience(portal) {
  return `expenselyt-${portal}-portal`;
}

function signPortalToken(portal, auth) {
  const cfg = PORTALS[portal];
  if (!cfg) throw new Error('Unknown portal');
  const subjectId = Number(auth?.[cfg.idKey] || 0);
  if (!(subjectId > 0)) throw new Error('Missing portal subject');
  return jwt.sign(
    { portal, [cfg.idKey]: subjectId, phoneDigits: String(auth.phoneDigits || ''), verifiedAt: auth.verifiedAt || new Date().toISOString() },
    tokenSecret(),
    { algorithm: 'HS256', expiresIn: TOKEN_TTL, audience: audience(portal) }
  );
}

function verifyPortalToken(portal, token) {
  const cfg = PORTALS[portal];
  if (!cfg || !token) return null;
  try {
    const decoded = jwt.verify(String(token), tokenSecret(), { algorithms: ['HS256'], audience: audience(portal) });
    if (decoded?.portal !== portal || !(Number(decoded[cfg.idKey]) > 0)) return null;
    return {
      [cfg.idKey]: Number(decoded[cfg.idKey]),
      phoneDigits: String(decoded.phoneDigits || ''),
      verifiedAt: decoded.verifiedAt || '',
    };
  } catch (_err) {
    return null;
  }
}

// The pending state holds the OTP itself, so it is encrypted, not just signed.
function sealPending(portal, pending, now = Date.now()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', pendingKey(), iv);
  cipher.setAAD(Buffer.from(audience(portal)));
  const body = JSON.stringify({ p: pending, exp: now + PENDING_TTL_MS, n: crypto.randomBytes(8).toString('hex') });
  const enc = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

function openPendingEnvelope(portal, sealed, now = Date.now()) {
  try {
    const raw = Buffer.from(String(sealed || ''), 'base64url');
    if (raw.length < 29) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', pendingKey(), raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(audience(portal)));
    decipher.setAuthTag(raw.subarray(12, 28));
    const body = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
    if (!body || typeof body !== 'object' || !(Number(body.exp) > now)) return null;
    return body;
  } catch (_err) {
    return null;
  }
}

function openPending(portal, sealed, now = Date.now()) {
  const envelope = openPendingEnvelope(portal, sealed, now);
  return envelope?.p && typeof envelope.p === 'object' ? envelope.p : null;
}

function bearerToken(req) {
  const header = String(req.headers?.authorization || '');
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

function isPortalAppRequest(req, portal) {
  return String(req.headers?.['x-portal-app'] || '').trim().toLowerCase() === portal;
}

// Failed OTP tries per pending token, so a pending token cannot be used to guess forever.
const otpFailures = new Map();

function noteOtpFailure(nonce, now = Date.now()) {
  if (!nonce) return;
  for (const [key, value] of otpFailures) if (value.expiresAt <= now) otpFailures.delete(key);
  const current = otpFailures.get(nonce) || { count: 0, expiresAt: now + PENDING_TTL_MS };
  current.count += 1;
  otpFailures.set(nonce, current);
}

function otpAttemptsLeft(nonce, now = Date.now()) {
  const current = otpFailures.get(nonce);
  if (!current || current.expiresAt <= now) return MAX_OTP_ATTEMPTS;
  return Math.max(0, MAX_OTP_ATTEMPTS - current.count);
}

/**
 * @param {'tenant'|'society'} portal
 * @param {{ validate?: (auth) => Promise<boolean> }} options
 *   validate re-checks a token on every request (for example that the
 *   tenant still has this phone number). Return false to treat it as logged out.
 */
function portalAppAuth(portal, options = {}) {
  const cfg = PORTALS[portal];
  if (!cfg) throw new Error(`Unknown portal: ${portal}`);
  const validate = typeof options.validate === 'function' ? options.validate : null;

  return async function portalAppAuthMiddleware(req, res, next) {
    if (!isPortalAppRequest(req, portal)) return next();
    if (!req.session) req.session = {};
    const session = req.session;
    const original = {
      auth: Object.prototype.hasOwnProperty.call(session, cfg.authKey) ? session[cfg.authKey] : undefined,
      pending: Object.prototype.hasOwnProperty.call(session, cfg.pendingKey) ? session[cfg.pendingKey] : undefined,
    };
    delete session[cfg.authKey];
    delete session[cfg.pendingKey];

    try {
      const auth = verifyPortalToken(portal, bearerToken(req));
      if (auth && (!validate || await validate(auth))) session[cfg.authKey] = auth;

      const envelope = openPendingEnvelope(portal, req.headers?.['x-portal-pending'] || req.body?.pending_token || '');
      const nonce = envelope?.n || '';
      if (envelope?.p) session[cfg.pendingKey] = envelope.p;

      const isVerify = /\/verify-otp\/?$/.test(String(req.path || ''));
      if (isVerify && nonce && otpAttemptsLeft(nonce) <= 0) {
        delete session[cfg.authKey];
        delete session[cfg.pendingKey];
        restore();
        return res.status(429).json({ error: 'Too many wrong OTPs. Send a new OTP.' });
      }

      // A route that answers without res.json must still not leave app state in the session.
      const end = res.end.bind(res);
      res.end = (...args) => {
        restore();
        return end(...args);
      };
      const sendJson = res.json.bind(res);
      res.json = (body) => {
        const ok = res.statusCode < 400;
        if (!ok && isVerify && res.statusCode === 400 && /invalid otp/i.test(String(body?.error || ''))) noteOtpFailure(nonce);
        let out = body;
        if (ok && body && typeof body === 'object' && !Array.isArray(body)) {
          out = { ...body };
          const nextAuth = session[cfg.authKey];
          const nextPending = session[cfg.pendingKey];
          if (nextAuth && Number(nextAuth[cfg.idKey]) > 0) out.token = signPortalToken(portal, nextAuth);
          if (nextPending && typeof nextPending === 'object') out.pending_token = sealPending(portal, nextPending);
        }
        restore();
        return sendJson(out);
      };
    } catch (err) {
      restore();
      return next(err);
    }
    return next();

    function restore() {
      delete session[cfg.authKey];
      delete session[cfg.pendingKey];
      if (original.auth !== undefined) session[cfg.authKey] = original.auth;
      if (original.pending !== undefined) session[cfg.pendingKey] = original.pending;
    }
  };
}

module.exports = {
  portalAppAuth,
  signPortalToken,
  verifyPortalToken,
  sealPending,
  openPending,
  MAX_OTP_ATTEMPTS,
  _otpFailures: otpFailures,
};
