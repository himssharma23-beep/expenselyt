'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const {
  portalAppAuth,
  signPortalToken,
  verifyPortalToken,
  sealPending,
  openPending,
  MAX_OTP_ATTEMPTS,
} = require('../utils/portal-app-auth');

function buildApp({ validate } = {}) {
  const app = express();
  const store = new session.MemoryStore();
  app.use(express.json());
  app.use(session({ store, secret: 'test-secret', resave: false, saveUninitialized: false }));
  const router = express.Router();
  router.use('/public/tenant-portal', portalAppAuth('tenant', { validate }));

  router.post('/public/tenant-portal/send-otp', (req, res) => {
    delete req.session.tenantPortal;
    req.session.tenantPortalPending = { tenantId: 7, phoneDigits: '919876543210', otpCode: '123456' };
    res.json({ success: true, masked_mobile: '98XXXXXX10' });
  });
  router.post('/public/tenant-portal/verify-otp', (req, res) => {
    const pending = req.session.tenantPortalPending;
    if (!pending?.tenantId) return res.status(400).json({ error: 'Send OTP first.' });
    if (String(req.body?.otp) !== String(pending.otpCode)) return res.status(400).json({ error: 'Invalid OTP.' });
    req.session.tenantPortal = { tenantId: pending.tenantId, phoneDigits: pending.phoneDigits, verifiedAt: 'now' };
    delete req.session.tenantPortalPending;
    res.json({ authenticated: true, dashboard: { tenant: { id: pending.tenantId } } });
  });
  router.get('/public/tenant-portal/session', (req, res) => {
    const auth = req.session.tenantPortal;
    res.json(auth ? { authenticated: true, tenantId: auth.tenantId } : { authenticated: false });
  });
  router.post('/public/tenant-portal/logout', (req, res) => {
    delete req.session.tenantPortal;
    delete req.session.tenantPortalPending;
    res.json({ success: true });
  });
  app.use('/api', router);
  return { app, store };
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function storeSize(store) {
  return new Promise((resolve) => store.length((_err, n) => resolve(n || 0)));
}

const APP = { 'Content-Type': 'application/json', 'x-portal-app': 'tenant' };

test('pending tokens are encrypted, bound to the portal and expire', () => {
  const sealed = sealPending('tenant', { tenantId: 3, otpCode: '654321' });
  assert.ok(!Buffer.from(sealed, 'base64url').toString('utf8').includes('654321'));
  assert.equal(openPending('tenant', sealed).otpCode, '654321');
  assert.equal(openPending('society', sealed), null);
  assert.equal(openPending('tenant', `${sealed.slice(0, -2)}AA`), null);
  assert.equal(openPending('tenant', sealed, Date.now() + 11 * 60 * 1000), null);
});

test('portal tokens only work for their own portal', () => {
  const token = signPortalToken('tenant', { tenantId: 9, phoneDigits: '919999999999' });
  assert.equal(verifyPortalToken('tenant', token).tenantId, 9);
  assert.equal(verifyPortalToken('society', token), null);
  assert.equal(verifyPortalToken('tenant', `${token}x`), null);
});

test('app login runs send, verify and session with tokens and stores no session', async () => {
  const { app, store } = buildApp({ validate: async (auth) => auth.tenantId === 7 });
  await withServer(app, async (base) => {
    const sent = await fetch(`${base}/api/public/tenant-portal/send-otp`, { method: 'POST', headers: APP, body: '{}' });
    assert.equal(sent.headers.get('set-cookie'), null);
    const sentBody = await sent.json();
    assert.ok(sentBody.pending_token);
    assert.equal(sentBody.token, undefined);

    const wrong = await fetch(`${base}/api/public/tenant-portal/verify-otp`, {
      method: 'POST', headers: { ...APP, 'x-portal-pending': sentBody.pending_token }, body: JSON.stringify({ otp: '000000' }),
    });
    assert.equal(wrong.status, 400);

    const verified = await fetch(`${base}/api/public/tenant-portal/verify-otp`, {
      method: 'POST', headers: { ...APP, 'x-portal-pending': sentBody.pending_token }, body: JSON.stringify({ otp: '123456' }),
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.headers.get('set-cookie'), null);
    const verifiedBody = await verified.json();
    assert.equal(verifiedBody.authenticated, true);
    assert.ok(verifiedBody.token);
    assert.equal(verifiedBody.pending_token, undefined);

    const sessionRes = await fetch(`${base}/api/public/tenant-portal/session`, {
      headers: { 'x-portal-app': 'tenant', Authorization: `Bearer ${verifiedBody.token}` },
    });
    const sessionBody = await sessionRes.json();
    assert.equal(sessionBody.authenticated, true);
    assert.equal(sessionBody.tenantId, 7);

    const loggedOut = await (await fetch(`${base}/api/public/tenant-portal/logout`, {
      method: 'POST', headers: { ...APP, Authorization: `Bearer ${verifiedBody.token}` }, body: '{}',
    })).json();
    assert.equal(loggedOut.token, undefined);
    assert.equal(await storeSize(store), 0);
  });
});

test('token is refused when validation fails or without the app header', async () => {
  const { app } = buildApp({ validate: async () => false });
  const token = signPortalToken('tenant', { tenantId: 7, phoneDigits: '919876543210' });
  await withServer(app, async (base) => {
    const refused = await (await fetch(`${base}/api/public/tenant-portal/session`, {
      headers: { 'x-portal-app': 'tenant', Authorization: `Bearer ${token}` },
    })).json();
    assert.equal(refused.authenticated, false);
  });
  const { app: openApp } = buildApp();
  await withServer(openApp, async (base) => {
    const noHeader = await (await fetch(`${base}/api/public/tenant-portal/session`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
    assert.equal(noHeader.authenticated, false);
  });
});

test('a pending token stops working after too many wrong OTPs', async () => {
  const { app } = buildApp();
  await withServer(app, async (base) => {
    const { pending_token: pending } = await (await fetch(`${base}/api/public/tenant-portal/send-otp`, { method: 'POST', headers: APP, body: '{}' })).json();
    const verify = (otp) => fetch(`${base}/api/public/tenant-portal/verify-otp`, {
      method: 'POST', headers: { ...APP, 'x-portal-pending': pending }, body: JSON.stringify({ otp }),
    });
    for (let i = 0; i < MAX_OTP_ATTEMPTS; i += 1) assert.equal((await verify('111111')).status, 400);
    assert.equal((await verify('123456')).status, 429);
  });
});

test('web cookie sessions keep working next to the app middleware', async () => {
  const { app, store } = buildApp();
  await withServer(app, async (base) => {
    const sent = await fetch(`${base}/api/public/tenant-portal/send-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const cookie = String(sent.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie);
    const body = await sent.json();
    assert.equal(body.pending_token, undefined);
    const verified = await (await fetch(`${base}/api/public/tenant-portal/verify-otp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ otp: '123456' }),
    })).json();
    assert.equal(verified.authenticated, true);
    assert.equal(verified.token, undefined);
    assert.equal(await storeSize(store), 1);
  });
});
