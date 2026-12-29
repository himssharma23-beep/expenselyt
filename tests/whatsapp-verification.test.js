const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const verify = require('../routes/whatsapp-verification');

test('WhatsApp verification accepts only the configured subscription challenge', async t => {
  const previous = process.env.WHATSAPP_VERIFY_TOKEN;
  const app = express();
  const path = '/api/whatsapp/webhook';
  app.get(path, verify);
  app.use((req, res) => res.sendStatus(401));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    if (previous === undefined) delete process.env.WHATSAPP_VERIFY_TOKEN;
    else process.env.WHATSAPP_VERIFY_TOKEN = previous;
  });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + path;
  const query = '?hub.mode=subscribe&hub.challenge=001234&hub.verify_token=test';
  process.env.WHATSAPP_VERIFY_TOKEN = 'test';
  const result = await fetch(url + query);
  assert.equal(result.status, 200);
  assert.equal(await result.text(), '001234');
  assert.match(result.headers.get('content-type'), /^text\/plain/);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(url + query.replace('test', 'fake'))).status, 403);
  assert.equal((await fetch(url + query + '&hub.verify_token=test')).status, 403);
  assert.equal((await fetch(url + query.replace('subscribe', 'other'))).status, 400);
  assert.equal((await fetch(url + query.replace('001234', ''))).status, 400);
  assert.equal((await fetch(url + query, { method: 'POST' })).status, 401);
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  assert.equal((await fetch(url + query)).status, 503);
});
