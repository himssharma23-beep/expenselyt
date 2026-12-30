'use strict';

// Never let this test reach a real database or SMS provider.
delete process.env.DATABASE_URL;
Object.assign(process.env, { PGHOST: '127.0.0.1', PGPORT: '1', PGUSER: 'test', PGDATABASE: 'test', PGPASSWORD: 'test' });

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');

const sms = [];
const msg91 = require('../utils/msg91');
msg91.isMsg91FlowSmsEnabled = () => true;
msg91.sendMsg91FlowSms = async ({ phone, variables }) => {
  sms.push({ phone, otp: variables.OTP });
  return { requestId: 'r1', maskedMobile: 'masked' };
};

const db = require('../db/postgres-core');
const members = [
  { id: 41, society_id: 12, phone_number: '9000000001', phone_numbers: [], is_active: true },
  { id: 42, society_id: 12, phone_number: '9000000002', phone_numbers: [], is_active: true },
];
db.getSocietyMemberPortalRecordByPhone = async (phone) => members.find((m) => m.phone_number === String(phone).slice(-10)) || null;
db.getSocietyMemberPortalRecordById = async (id) => members.find((m) => m.id === Number(id)) || null;
db.getSocietyMemberPortalDashboard = async (id) => ({ member: { id }, society: { id: 12 } });

const tenantDb = require('../db/postgres-tenants');
const tenants = [
  { id: 71, building_id: 5, contact_number: '9000000011' },
  { id: 72, building_id: 5, contact_number: '9000000012' },
];
tenantDb.getTenantPortalRecordByPhone = async (phone) => tenants.find((t) => t.contact_number === String(phone).slice(-10)) || null;
tenantDb.getTenantPortalDashboard = async (id) => ({ tenant: { id }, building: { id: 5 } });

const { societyDemoOtpFor, tenantDemoOtpFor } = require('../utils/portal-demo-login');
const api = require('../routes/api');

const SOCIETY_DEMO = { SOCIETY_DEMO_PHONE: '+91 90000 00001', SOCIETY_DEMO_OTP: '482913', SOCIETY_DEMO_SOCIETY_ID: '12' };
const TENANT_DEMO = { TENANT_DEMO_PHONE: '+91 90000 00011', TENANT_DEMO_OTP: '613207', TENANT_DEMO_BUILDING_ID: '5' };

function setEnv(values) {
  for (const key of [...Object.keys(SOCIETY_DEMO), ...Object.keys(TENANT_DEMO)]) delete process.env[key];
  Object.assign(process.env, values);
  sms.length = 0;
}

async function withServer(portal, fn) {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
  app.use('/api', api);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (path, body, pending) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/public/${portal}-portal${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-portal-app': portal, ...(pending ? { 'x-portal-pending': pending } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await fn(post);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test.after(() => setEnv({}));

test('society demo OTP needs the exact phone, the demo society and complete settings', () => {
  const member = members[0];
  assert.equal(societyDemoOtpFor(member, '919000000001', SOCIETY_DEMO), '482913');
  assert.equal(societyDemoOtpFor(member, '9000000002', SOCIETY_DEMO), '');
  assert.equal(societyDemoOtpFor({ ...member, society_id: 13 }, '9000000001', SOCIETY_DEMO), '');
  assert.equal(societyDemoOtpFor(null, '9000000001', SOCIETY_DEMO), '');
  assert.equal(societyDemoOtpFor(member, '9000000001', {}), '');
  assert.equal(societyDemoOtpFor(member, '9000000001', TENANT_DEMO), '');
  for (const key of Object.keys(SOCIETY_DEMO)) assert.equal(societyDemoOtpFor(member, '9000000001', { ...SOCIETY_DEMO, [key]: '' }), '', key);
  for (const otp of ['12345', '1234567', 'abcdef']) assert.equal(societyDemoOtpFor(member, '9000000001', { ...SOCIETY_DEMO, SOCIETY_DEMO_OTP: otp }), '');
});

test('tenant demo OTP needs the exact phone, the demo building and complete settings', () => {
  const tenant = tenants[0];
  assert.equal(tenantDemoOtpFor(tenant, '919000000011', TENANT_DEMO), '613207');
  assert.equal(tenantDemoOtpFor(tenant, '9000000012', TENANT_DEMO), '');
  assert.equal(tenantDemoOtpFor({ ...tenant, building_id: 6 }, '9000000011', TENANT_DEMO), '');
  assert.equal(tenantDemoOtpFor(null, '9000000011', TENANT_DEMO), '');
  assert.equal(tenantDemoOtpFor(tenant, '9000000011', {}), '');
  assert.equal(tenantDemoOtpFor(tenant, '9000000011', SOCIETY_DEMO), '');
  for (const key of Object.keys(TENANT_DEMO)) assert.equal(tenantDemoOtpFor(tenant, '9000000011', { ...TENANT_DEMO, [key]: '' }), '', key);
  for (const otp of ['12345', '1234567', 'abcdef']) assert.equal(tenantDemoOtpFor(tenant, '9000000011', { ...TENANT_DEMO, TENANT_DEMO_OTP: otp }), '');
});

const CASES = [
  { portal: 'society', env: SOCIETY_DEMO, demoPhone: '9000000001', otherPhone: '9000000002', otp: '482913' },
  { portal: 'tenant', env: TENANT_DEMO, demoPhone: '9000000011', otherPhone: '9000000012', otp: '613207' },
];

for (const c of CASES) {
  test(`${c.portal}: reviewer logs in with the fixed OTP, without an SMS`, async () => {
    setEnv(c.env);
    await withServer(c.portal, async (post) => {
      const sent = await post('/send-otp', { phone: c.demoPhone });
      assert.equal(sent.status, 200);
      assert.equal(sms.length, 0);
      assert.ok(!JSON.stringify(sent.body).includes(c.otp));
      const wrong = await post('/verify-otp', { otp: '111111' }, sent.body.pending_token);
      assert.equal(wrong.status, 400);
      assert.equal(wrong.body.token, undefined);
      const resent = await post('/resend-otp', { phone: c.demoPhone }, sent.body.pending_token);
      assert.equal(sms.length, 0);
      const ok = await post('/verify-otp', { otp: c.otp }, resent.body.pending_token);
      assert.equal(ok.status, 200);
      assert.equal(ok.body.authenticated, true);
      assert.ok(ok.body.token);
    });
  });

  test(`${c.portal}: other users still get a random OTP by SMS and cannot use the fixed one`, async () => {
    setEnv(c.env);
    await withServer(c.portal, async (post) => {
      const sent = await post('/send-otp', { phone: c.otherPhone });
      assert.equal(sms.length, 1);
      const fixed = sms[0].otp === c.otp ? String(Number(c.otp) + 1) : c.otp;
      assert.equal((await post('/verify-otp', { otp: fixed }, sent.body.pending_token)).status, 400);
      assert.equal((await post('/verify-otp', { otp: sms[0].otp }, sent.body.pending_token)).status, 200);
    });
  });

  test(`${c.portal}: without the settings the demo number gets a normal SMS OTP`, async () => {
    setEnv({});
    await withServer(c.portal, async (post) => {
      assert.equal((await post('/send-otp', { phone: c.demoPhone })).status, 200);
      assert.equal(sms.length, 1);
    });
  });
}
