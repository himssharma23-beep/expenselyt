const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const multer = require('multer');
const { detectRasterImageMime } = require('../utils/upload-security');

const core = fs.readFileSync('db/postgres-core.js', 'utf8');
const routes = fs.readFileSync('routes/api.js', 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=', 'base64');
const maxSize = 5 * 1024 * 1024;

test('payment screenshot is required and is saved atomically with the payment request', async () => {
  let writes = [];
  const context = vm.createContext({
    Buffer, detectRasterImageMime, SOCIETY_PAYMENT_SCREENSHOT_MAX_BYTES: maxSize,
    validationError: message => Object.assign(new Error(message), { statusCode: 400 }),
    ensureSocietyTables: async () => {}, normalizeMonthKey: String, normalizeSocietyAmount: Number,
    normalizeOptionalText: () => null, mapSocietyPaymentRequestRow: row => row,
    withTransaction: async work => {
      const pendingWrites = [];
      const result = await work({ query: async (sql, values) => {
        if (sql.includes('FROM society_members')) return { rows: [{ id: 4, society_id: 3, is_active: true }] };
        if (sql.includes('INSERT INTO society_payment_requests')) {
          pendingWrites.push(values);
          return { rows: [{ id: 9 }] };
        }
        if (sql.includes('INSERT INTO society_payment_request_screenshots')) {
          if (values[2] === failingUpload) throw new Error('Storage failure');
          pendingWrites.push(values);
        }
        return { rows: [] };
      } });
      writes = pendingWrites;
      return result;
    },
  });
  const failingUpload = Buffer.from(png);
  vm.runInContext(core.slice(core.indexOf('async function createSocietyContributionPaymentRequestByMember('), core.indexOf('async function getSocietyPaymentRequestScreenshot(')), context);
  const submit = screenshot => context.createSocietyContributionPaymentRequestByMember(4, { month_key: '2026-12', requested_amount: 500 }, screenshot);
  await assert.rejects(submit(), /Attach a payment screenshot/);
  await assert.rejects(submit(Buffer.from('<svg/>')), /Upload a PNG, JPEG, or WebP/);
  await assert.rejects(submit(Buffer.alloc(maxSize + 1)), /5 MB or smaller/);
  await assert.rejects(submit(failingUpload), /Storage failure/);
  assert.deepEqual(writes, []);
  assert.equal((await submit(png)).has_payment_screenshot, true);
  assert.deepEqual(Array.from(writes[1]), [9, 'image/png', png]);
});

test('payment screenshot routes use the uploaded bytes and scope reads to the society owner', async t => {
  const router = express.Router();
  const database = vm.createContext({
    ensureSocietyTables: async () => {},
    query: async (sql, params) => {
      assert.match(sql, /WHERE proof.request_id = \$1 AND s.user_id = \$2/);
      return { rows: Number(params[0]) === 9 && Number(params[1]) === 2 ? [{ mime_type: 'image/png', image_bytes: png }] : [] };
    },
  });
  vm.runInContext(core.slice(core.indexOf('async function getSocietyPaymentRequestScreenshot('), core.indexOf('async function getSocietyContributionPaymentRequestNotificationContext(')), database);
  const context = {
    router, multer, console,
    requireSocietyPortalAuth: (req, res, next) => {
      if (!req.get('x-resident')) return res.sendStatus(401);
      req.societyPortal = { memberId: 4 };
      next();
    },
    buildSocietyPortalSessionResponse: async () => ({ dashboard: {} }),
    pgCoreDb: {
      SOCIETY_PAYMENT_SCREENSHOT_MAX_BYTES: maxSize,
      createSocietyContributionPaymentRequestByMember: async (memberId, body, bytes) => {
        assert.equal(memberId, 4);
        assert.equal(body.requested_amount, '500');
        assert.deepEqual(bytes, png);
        return { id: 9, has_payment_screenshot: true };
      },
      getSocietyContributionPaymentRequestNotificationContext: async () => null,
      getSocietyPaymentRequestScreenshot: database.getSocietyPaymentRequestScreenshot,
    },
  };
  vm.runInNewContext(routes.slice(routes.indexOf('const societyPaymentScreenshotUpload'), routes.indexOf("router.post('/public/society-portal/elections/")), context);
  router.use((req, res, next) => {
    if (!req.get('x-owner')) return res.sendStatus(401);
    req.session = { userId: Number(req.get('x-owner')) };
    next();
  });
  vm.runInNewContext(routes.slice(routes.indexOf("router.get('/societies/payment-requests/:id/screenshot'"), routes.indexOf("router.post('/societies/payment-requests/:id/review'")), context);
  const server = express().use(router).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const form = bytes => {
    const body = new FormData();
    body.append('requested_amount', '500');
    body.append('payment_screenshot', new Blob([bytes], { type: 'image/png' }), 'payment.png');
    return body;
  };
  const submit = (bytes, headers) => fetch(`${base}/public/society-portal/payment-requests`, { method: 'POST', body: form(bytes), headers });
  assert.equal((await submit(png)).status, 401);
  assert.equal((await submit(Buffer.alloc(maxSize + 1), { 'x-resident': '1' })).status, 413);
  assert.equal((await (await submit(png, { 'x-resident': '1' })).json()).request.has_payment_screenshot, true);

  const proofUrl = `${base}/societies/payment-requests/9/screenshot`;
  assert.equal((await fetch(proofUrl)).status, 401);
  assert.equal((await fetch(proofUrl, { headers: { 'x-owner': '1' } })).status, 404);
  const proof = await fetch(proofUrl, { headers: { 'x-owner': '2' } });
  assert.equal(proof.headers.get('content-type'), 'image/png');
  assert.equal(proof.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await proof.arrayBuffer()), png);
});
