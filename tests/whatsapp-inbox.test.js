'use strict';

// Message text extraction always runs. The database tests need a throwaway Postgres:
//   WA_INBOX_TEST_PG=postgres://user@127.0.0.1:port/db node --test tests/whatsapp-inbox.test.js
// They create and drop their own tables, so never point this at a real database.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const PG = process.env.WA_INBOX_TEST_PG || '';
if (PG) process.env.DATABASE_URL = PG;
else delete process.env.DATABASE_URL;

const inbox = require('../utils/whatsapp-inbox');

test('turns every kind of incoming message into readable text', () => {
  assert.equal(inbox.textOf({ type: 'text', text: { body: 'okay' } }), 'okay');
  assert.equal(inbox.textOf({ type: 'button', button: { text: 'Paid' } }), 'Paid');
  assert.equal(inbox.textOf({ type: 'interactive', interactive: { button_reply: { title: 'Yes' } } }), 'Yes');
  assert.equal(inbox.textOf({ type: 'reaction', reaction: { emoji: '👍' } }), 'Reacted 👍');
  assert.equal(inbox.textOf({ type: 'image', image: { caption: 'UPI receipt' } }), '[Photo] UPI receipt');
  assert.equal(inbox.textOf({ type: 'document', document: { filename: 'r.pdf' } }), '[Document] r.pdf');
  assert.equal(inbox.textOf({ type: 'audio', audio: {} }), '[Voice message]');
  assert.equal(inbox.textOf({ type: 'whatever' }), '[Unsupported message]');
  assert.equal(inbox.textOf({ type: 'text', text: { body: 'x'.repeat(5000) } }).length, 4096);
});

const db = PG ? require('../db/postgres') : null;
const SENDER = '1234567890';
const SECRET = 'test-app-secret';

async function setup() {
  await db.query(`
    DROP TABLE IF EXISTS society_wa_delivery, tenant_wa_delivery, society_members, societies,
      tenant_records, tenant_rooms, tenant_buildings, live_split_wa_delivery, live_split_wa_contacts,
      live_split_friends, users CASCADE;
    CREATE TABLE users (id bigint PRIMARY KEY, display_name text);
    CREATE TABLE live_split_friends (id bigint PRIMARY KEY, user_id bigint, name text, linked_user_id bigint);
    CREATE TABLE live_split_wa_contacts (live_split_friend_id bigint PRIMARY KEY, user_id bigint, phone text);
    CREATE TABLE live_split_wa_delivery (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id bigint, live_split_friend_id bigint,
      source text, phone text, amount numeric(12,2), currency text, status text, wamid text UNIQUE, error_code text, kind text DEFAULT 'reminder',
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    INSERT INTO users VALUES (1, 'Me'), (9, 'Asha Linked');
    INSERT INTO live_split_friends VALUES (81, 1, 'Amit', NULL), (82, 1, 'asha', 9), (83, 1, 'Never messaged', NULL);
    INSERT INTO live_split_wa_contacts VALUES (81, 1, '919000000021');
    INSERT INTO live_split_wa_delivery (user_id, live_split_friend_id, source, phone, amount, currency, status, wamid, kind, created_at)
      VALUES (1, 81, 'contact', '919000000021', 450, 'INR', 'read', 'wamid.ls1', 'reminder', now() - interval '3 hours'),
             (1, 82, 'linked', '919000000022', 20, 'USD', 'delivered', 'wamid.ls2', 'owe', now() - interval '1 hour');
    CREATE TABLE societies (id bigint PRIMARY KEY, user_id bigint, name text);
    CREATE TABLE society_members (id bigint PRIMARY KEY, society_id bigint, member_name text, unit_label text);
    CREATE TABLE society_wa_delivery (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), society_id bigint, member_id bigint,
      month_key text, kind text, attempt int DEFAULT 1, phone text, amount numeric(12,2), status text, wamid text UNIQUE,
      error_code text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE tenant_buildings (id bigint PRIMARY KEY, user_id bigint, name text);
    CREATE TABLE tenant_rooms (id bigint PRIMARY KEY, building_id bigint, room_label text);
    CREATE TABLE tenant_records (id bigint PRIMARY KEY, building_id bigint, room_id bigint, tenant_name text);
    CREATE TABLE tenant_wa_delivery (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), building_id bigint, tenant_id bigint,
      invoice_id bigint, month_key text, kind text, revision text DEFAULT 'r', attempt int DEFAULT 1, phone text,
      amount numeric(12,2), status text, wamid text UNIQUE, error_code text,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    INSERT INTO societies VALUES (12, 1, 'Raman Enclave'), (13, 2, 'Other Society');
    INSERT INTO society_members VALUES (41, 12, 'Pooja Sharma', '15'), (42, 12, 'Quiet Member', '16'), (51, 13, 'Someone Else', '2');
    INSERT INTO tenant_buildings VALUES (5, 1, 'Green Residency');
    INSERT INTO tenant_rooms VALUES (1, 5, '101');
    INSERT INTO tenant_records VALUES (71, 5, 1, 'Ravi Kumar');
    INSERT INTO society_wa_delivery (society_id, member_id, month_key, kind, phone, amount, status, wamid, created_at)
      VALUES (12, 41, '2026-12', 'reminder', '919000000001', 1000, 'read', 'wamid.soc1', now() - interval '2 hours'),
             (12, 42, '2026-12', 'reminder', '919000000003', 1000, 'delivered', 'wamid.soc2', now() - interval '3 hours'),
             (13, 51, '2026-11', 'reminder', '919000000009', 500, 'read', 'wamid.old', now() - interval '40 days');
    INSERT INTO tenant_wa_delivery (building_id, tenant_id, invoice_id, month_key, kind, phone, amount, status, wamid, created_at)
      VALUES (5, 71, 9, '2026-12', 'invoice', '919000000011', 8500, 'delivered', 'wamid.ten1', now() - interval '1 hour'),
             (5, 71, 9, '2026-12', 'reminder', '919000000001', 8500, 'delivered', 'wamid.ten2', now() - interval '10 minutes');
  `);
  await inbox.ensure();
  await db.query('TRUNCATE wa_inbound');
}

function payload(messages, contacts = []) {
  return { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages',
    value: { metadata: { phone_number_id: SENDER }, contacts, messages } }] }] };
}

async function postWebhook(body) {
  process.env.WHATSAPP_APP_SECRET = SECRET;
  process.env.WHATSAPP_PHONE_NUMBER_ID = SENDER;
  const raw = Buffer.from(JSON.stringify(body));
  const signature = 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex');
  const res = { code: 0, sendStatus(code) { this.code = code; return this; } };
  await require('../utils/society-whatsapp').webhook({ body: raw, get: () => signature }, res);
  return res.code;
}

const now = () => String(Math.floor(Date.now() / 1000));

test('webhook stores replies, links them to the right owner and lists them as threads', { skip: !PG && 'set WA_INBOX_TEST_PG' }, async () => {
  await setup();
  // A swipe-reply to the society reminder goes to the society, though the tenant bill was sent later.
  assert.equal(await postWebhook(payload([
    { id: 'wamid.in1', from: '919000000001', timestamp: now(), type: 'text', text: { body: 'okay' }, context: { id: 'wamid.soc1' } },
  ], [{ wa_id: '919000000001', profile: { name: 'Pooja' } }])), 200);
  // Without a quote, the latest message we sent decides: the tenant reminder.
  assert.equal(await postWebhook(payload([
    { id: 'wamid.in2', from: '919000000001', timestamp: now(), type: 'text', text: { body: 'will pay rent tomorrow' } },
    { id: 'wamid.in3', from: '919000000011', timestamp: now(), type: 'image', image: { caption: 'paid' } },
    { id: 'wamid.in4', from: '919000000009', timestamp: now(), type: 'text', text: { body: 'too old to match' } },
    { id: 'wamid.in5', from: '919999999999', timestamp: now(), type: 'text', text: { body: 'stranger' } },
  ])), 200);
  // Meta retries are stored once.
  assert.equal(await postWebhook(payload([
    { id: 'wamid.in1', from: '919000000001', timestamp: now(), type: 'text', text: { body: 'okay' }, context: { id: 'wamid.soc1' } },
  ])), 200);

  const { rows } = await db.query('SELECT wamid, kind, scope_id::int, party_id::int, body FROM wa_inbound ORDER BY wamid');
  assert.deepEqual(rows.map((r) => [r.wamid, r.kind, r.scope_id, r.party_id]), [
    ['wamid.in1', 'society', 12, 41],
    ['wamid.in2', 'tenant', 5, 71],
    ['wamid.in3', 'tenant', 5, 71],
    ['wamid.in4', null, null, null],
    ['wamid.in5', null, null, null],
  ]);

  const society = await inbox.inbox('society', 1, 12);
  assert.equal(society.unread, 1);
  // Everyone messaged is listed: the member with a new reply first, then members who did not reply.
  assert.deepEqual(society.threads.map((t) => [t.name, t.last_status, t.phone, t.messages.length]),
    [['Pooja Sharma', 'read', '919000000001', 2], ['Quiet Member', 'delivered', '919000000003', 1]]);
  const [thread] = society.threads;
  assert.equal(thread.last_status, 'read');
  assert.equal(thread.name, 'Pooja Sharma');
  assert.equal(thread.label, '15');
  assert.deepEqual(thread.messages.map((m) => [m.dir, m.text]), [['out', 'Maintenance reminder'], ['in', 'okay']]);
  assert.equal(thread.messages[0].status, 'read');

  const tenant = await inbox.inbox('tenant', 1, 5);
  assert.equal(tenant.unread, 2);
  assert.equal(tenant.threads[0].name, 'Ravi Kumar');
  assert.equal(tenant.threads[0].label, '101');
  assert.ok(tenant.threads[0].messages.some((m) => m.text === '[Photo] paid'));

  // Other owners cannot see it; ids must be owned.
  await assert.rejects(inbox.inbox('society', 2, 12), /Society not found/);
  await assert.rejects(inbox.inbox('tenant', 2, 5), /Building not found/);
  // The other society only sees its own member, who never replied (the reply 40 days later did not match).
  assert.deepEqual((await inbox.inbox('society', 2, 13)).threads.map((t) => [t.name, t.messages.map((m) => m.dir).join()]),
    [['Someone Else', 'out']]);

  // Reading clears the count for that society only.
  const read = await inbox.inbox('society', 1, 12, { action: { type: 'read' } });
  assert.equal(read.unread, 0);
  assert.equal((await inbox.inbox('tenant', 1, 5, { countOnly: true })).unread, 2);
  await assert.rejects(inbox.inbox('society', 1, 12, { action: { type: 'delete' } }), /Unknown inbox action/);
});

test('Live Split log shows every friend messaged, read status and replies, never a linked friend number', { skip: !PG && 'set WA_INBOX_TEST_PG' }, async () => {
  await setup();
  process.env.WHATSAPP_LIVE_SPLIT = 'true';
  assert.equal(await postWebhook(payload([
    { id: 'wamid.ls-in', from: '919000000022', timestamp: now(), type: 'text', text: { body: 'no worries' }, context: { id: 'wamid.ls2' } },
  ])), 200);
  const log = await inbox.inbox('live_split', 1, 1);
  assert.equal(log.unread, 1);
  assert.deepEqual(log.threads.map((t) => [t.name, t.last_status, t.phone]), [
    ['Asha Linked', 'delivered', ''],
    ['Amit', 'read', '919000000021'],
  ]);
  assert.deepEqual(log.threads[0].messages.map((m) => [m.dir, m.text, m.currency || null]),
    [['out', 'I owe you message', 'USD'], ['in', 'no worries', null]]);
  assert.ok(log.threads[1].messages[0].status_at);
  await assert.rejects(inbox.inbox('live_split', 1, 2), /Not found/);
  assert.equal((await inbox.inbox('live_split', 2, 2)).threads.length, 0);
  // The query behind the friend list status line.
  const { rows } = await db.query(`SELECT DISTINCT ON (live_split_friend_id) live_split_friend_id AS friend_id, kind, status
    FROM live_split_wa_delivery WHERE user_id=$1 AND live_split_friend_id IS NOT NULL AND status<>'cancelled'
    ORDER BY live_split_friend_id, created_at DESC`, [1]);
  assert.deepEqual(rows.map((r) => [Number(r.friend_id), r.kind, r.status]), [[81, 'reminder', 'read'], [82, 'owe', 'delivered']]);
});

test('a STOP reply is still stored and still opts the person out', { skip: !PG && 'set WA_INBOX_TEST_PG' }, async () => {
  await setup();
  await db.query(`CREATE TABLE IF NOT EXISTS society_wa_consent (member_id bigint PRIMARY KEY, phone text, granted_at timestamptz DEFAULT now());
    TRUNCATE society_wa_consent; INSERT INTO society_wa_consent VALUES (41, '919000000001', now());
    CREATE TABLE IF NOT EXISTS tenant_wa_consent (tenant_id bigint PRIMARY KEY, phone text, granted_at timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS user_wa_friend_optin (user_id bigint PRIMARY KEY, phone text, granted_at timestamptz DEFAULT now())`);
  assert.equal(await postWebhook(payload([
    { id: 'wamid.stop', from: '919000000001', timestamp: now(), type: 'text', text: { body: 'STOP' }, context: { id: 'wamid.soc1' } },
  ])), 200);
  assert.equal((await db.query('SELECT count(*)::int n FROM society_wa_consent')).rows[0].n, 0);
  assert.equal((await db.query("SELECT body FROM wa_inbound WHERE wamid='wamid.stop'")).rows[0].body, 'STOP');
  assert.equal((await db.query('SELECT count(*)::int n FROM live_split_wa_contacts WHERE phone=$1', ['919000000001'])).rows[0].n, 0);
  await db.query('DROP TABLE society_wa_consent, tenant_wa_consent, user_wa_friend_optin');
});

test.after(async () => { if (db) await require('../db/postgres').getPool?.().end?.(); });
