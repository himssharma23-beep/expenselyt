const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');

test('phone numbers, amount labels and template payload', () => {
  const wa = require('../utils/live-split-whatsapp');
  assert.equal(wa.normalizePhone('98765 43210'), '919876543210');
  assert.equal(wa.normalizePhone('+91 98765-43210'), '919876543210');
  assert.equal(wa.normalizePhone('+44 7700 900123'), '447700900123');
  assert.equal(wa.normalizePhone('4477009001'), '', 'international numbers need a leading +');
  assert.equal(wa.normalizePhone('12345'), '');
  assert.equal(wa.amountLabel(1500, 'INR', 'en-IN'), '₹1,500');
  assert.equal(wa.amountLabel(20.5, 'USD', 'en-US'), '$20.50');
  const payload = wa.message({phone:'919876543210', friendName:'Ravi\nKumar', senderName:'Himanshu', amountLabel:'₹1,500'}, 'id-1');
  assert.equal(payload.template.name, 'live_split_payment_reminder');
  assert.equal(payload.biz_opaque_callback_data, 'id-1');
  assert.deepEqual(payload.template.components, [{type:'body', parameters:[
    {type:'text', text:'Ravi Kumar'}, {type:'text', text:'Himanshu'}, {type:'text', text:'₹1,500'}]}]);
  const owe = wa.message({kind:'owe', phone:'919876543210', friendName:'Ravi', senderName:'Himanshu', amountLabel:'₹200'}, 'id-2');
  assert.equal(owe.template.name, 'live_split_i_owe_you');
  assert.deepEqual(owe.template.components[0].parameters.map(x => x.text), ['Ravi', '₹200', 'Himanshu', 'Himanshu', 'Himanshu']);
  assert.throws(() => wa.message({kind:'other', phone:'1'}, 'id-3'), /Unknown Live Split message kind/);
  assert.equal(wa.kindOf(10), 'reminder');
  assert.equal(wa.kindOf(-10), 'owe');
  assert.equal(wa.kindOf(0.001), null);
});

// Optional embedded Postgres. Never connects to the configured app database.
test('plan limits, consent sources, balance checks, cooldown, webhooks and STOP', {skip:!process.env.WA_TEST_PGLITE}, async t => {
  const {PGlite} = require('@electric-sql/pglite');
  const pg = new PGlite();
  const db = require('../db/postgres');
  const oldQuery = db.query, oldTransaction = db.withTransaction, oldFetch = global.fetch;
  db.query = (sql, args) => args ? pg.query(sql, args) : pg.exec(sql);
  db.withTransaction = fn => pg.transaction(tx => fn({query: (sql, args) => args ? tx.query(sql, args) : tx.exec(sql)}));
  // Fresh copies that bind to the embedded database.
  for (const mod of ['../db/postgres-auth', '../utils/society-whatsapp', '../utils/live-split-whatsapp', '../utils/whatsapp-templates'])
    delete require.cache[require.resolve(mod)];
  const balances = {}, usd = {};
  require.cache[require.resolve('../utils/live-split-summary')] = {id:'stub', loaded:true, exports:{
    getLiveSplitFriendBalance: async (uid, friend, requested) => {
      const currency = requested === 'USD' ? 'USD' : 'INR';
      const map = currency === 'USD' ? usd : balances;
      const linked = Number(friend.linked_user_id || 0);
      const amount = (linked > 0 && map['u' + linked] !== undefined) ? map['u' + linked] : map[String(friend.id)] || 0;
      return {user:{id:uid, display_name:'Himanshu', currency_code:'INR', locale_code:'en-IN'}, currency, amount};
    }}};
  t.after(async () => {
    db.query = oldQuery; db.withTransaction = oldTransaction; global.fetch = oldFetch;
    delete require.cache[require.resolve('../utils/live-split-summary')];
    await pg.close();
  });
  let approved = true, oweStatus = 'PENDING';
  const sent = [];
  global.fetch = async (url, opts) => {
    if (url.includes('/555/message_templates?')) return {ok:true, json:async () => ({data:[
      {name:'live_split_payment_reminder', language:'en', status:approved ? 'APPROVED' : 'PENDING'},
      {name:'live_split_i_owe_you', language:'en', status:oweStatus}]})};
    assert.match(url, /900\/messages$/);
    sent.push(JSON.parse(opts.body));
    return {ok:true, json:async () => ({messages:[{id:'wamid.' + sent.length}]})};
  };
  Object.assign(process.env, {WHATSAPP_ENABLED:'true', WHATSAPP_LIVE_SPLIT:'true', WHATSAPP_APP_SECRET:'test-secret',
    WHATSAPP_ACCESS_TOKEN:'fake-' + Date.now(), WHATSAPP_PHONE_NUMBER_ID:'900', WHATSAPP_BUSINESS_ACCOUNT_ID:'555',
    WHATSAPP_TEMPLATE_LANGUAGE:'en'});
  await pg.exec(`
    CREATE TABLE users(id bigint primary key, role text DEFAULT 'user', username text, display_name text, mobile text,
      is_active boolean DEFAULT true, deleted_at timestamptz);
    INSERT INTO users(id,display_name,mobile,role) VALUES (1,'Himanshu','9000000001','user'),(2,'Ravi','98765 43210','user'),
      (3,'Asha',NULL,'user'),(9,'Admin',NULL,'admin');
    CREATE TABLE plans(id bigint primary key, name text, is_free boolean, is_active boolean);
    INSERT INTO plans VALUES (1,'Free',true,true);
    CREATE TABLE plan_pages(id serial, plan_id bigint, page_key text);
    INSERT INTO plan_pages(plan_id,page_key) VALUES (1,'livesplit');
    CREATE TABLE user_subscriptions(id serial, plan_id bigint, user_id bigint, status text, end_date date);
    CREATE TABLE live_split_friends(id bigint primary key, user_id bigint, name text, linked_user_id bigint,
      is_active boolean DEFAULT true, deleted_at timestamptz);
    INSERT INTO live_split_friends(id,user_id,name,linked_user_id) VALUES (10,1,'Ravi bhai',2),(11,1,'Cash friend',NULL),(12,1,'Asha',3),(13,1,'Me',1);`);
  const wa = require('../utils/live-split-whatsapp');
  const panel = (friend, action, user = 1, currency = 'INR') => wa.panel(user, friend, action, currency);

  // Plans start with WhatsApp off.
  let p = await panel(11);
  assert.equal(p.available, true);
  assert.equal(p.access.enabled, false);
  assert.match(p.blocker, /not included in your current plan/);
  // Saved through the admin path with the values the plan form sends (1/0 flags, numbers as text).
  await require('../db/postgres-auth').updatePlan(1, {live_split_wa_enabled: 1, live_split_wa_limit: '2',
    live_split_wa_limit_period: 'month', live_split_wa_same_friend_daily_limit: '1'});
  const {rows: [saved]} = await pg.query(`SELECT live_split_wa_enabled, live_split_wa_limit, live_split_wa_limit_period,
    live_split_wa_same_friend_daily_limit FROM plans WHERE id=1`);
  assert.deepEqual(saved, {live_split_wa_enabled: true, live_split_wa_limit: 2, live_split_wa_limit_period: 'month',
    live_split_wa_same_friend_daily_limit: 1});

  // Unlinked friend: sender adds the number with consent.
  balances[11] = 1500;
  p = await panel(11);
  assert.match(p.blocker, /Add their WhatsApp number/);
  await assert.rejects(panel(11, {type:'contact', phone:'98765 11111'}), /Confirm that your friend agreed/);
  await assert.rejects(panel(11, {type:'contact', phone:'123', consent:true}), /valid mobile number/);
  p = await panel(11, {type:'contact', phone:'+91 98765 11111', consent:true});
  assert.deepEqual(p.recipient, {source:'contact', suffix:'1111'});
  assert.equal(p.balance.label, '₹1,500');
  assert.equal(p.blocker, '');
  assert.equal(p.access.remaining, 2);

  // Balances follow the currency being viewed. A USD balance is not sent as rupees.
  usd[11] = 20.5;
  const dollars = await panel(11, null, 1, 'USD');
  assert.equal(dollars.balance.label, '$20.50');
  await assert.rejects(panel(11, {type:'send', amount:20.5, currency:'INR'}), /balance changed/);

  // Amount must match the server balance.
  await assert.rejects(panel(11, {type:'send', amount:999, currency:'INR'}), /balance changed/);
  p = await panel(11, {type:'send', amount:1500, currency:'INR'});
  assert.equal(p.sent.status, 'accepted');
  assert.equal(sent[0].to, '919876511111');
  assert.deepEqual(sent[0].template.components[0].parameters.map(x => x.text), ['Cash friend', 'Himanshu', '₹1,500']);
  assert.equal(p.access.remaining, 1);
  assert.match(p.blocker, /same friend 1 time per day/);
  await assert.rejects(panel(11, {type:'send', amount:1500, currency:'INR'}), /same friend 1 time per day/);

  // Linked friend: their own number only after they opt in, and only while it is unchanged.
  balances.u2 = 800;
  p = await panel(10);
  assert.equal(p.recipient, null);
  assert.match(p.blocker, /allow friend reminders in their profile/);
  let me = await wa.setOptIn(2, true);
  assert.deepEqual(me.optin, {opted_in:true, mobile_valid:true, mobile_suffix:'3210', mobile_changed:false});
  p = await panel(10);
  assert.deepEqual(p.recipient, {source:'linked', suffix:''}, 'a linked user number is never revealed');
  assert.equal(p.friend.name, 'Ravi');
  await pg.exec("UPDATE users SET mobile='9123456789' WHERE id=2");
  assert.equal((await panel(10)).recipient, null);
  assert.equal((await wa.status(2)).optin.mobile_changed, true);
  await wa.setOptIn(2, true);
  await assert.rejects(wa.setOptIn(3, true), /valid mobile number to your profile/);

  // Template approval and monthly quota are enforced.
  approved = false;
  p = await panel(10);
  assert.equal(p.templateStatus.reminder.tone, 'review');
  await assert.rejects(panel(10, {type:'send', amount:800, currency:'INR'}), /Waiting for Meta/);
  approved = true;
  p = await panel(10, {type:'send', amount:800, currency:'INR'});
  assert.equal(p.sent.status, 'accepted');
  assert.equal(sent[1].to, '919123456789');
  assert.equal(p.access.remaining, 0);
  balances[12] = 50;
  await panel(12, {type:'contact', phone:'9000012345', consent:true});
  await assert.rejects(panel(12, {type:'send', amount:50, currency:'INR'}), /used all 2 WhatsApp reminders/);

  // When the sender owes the friend, the "I owe you" template is used, with its own approval.
  balances[12] = -50;
  await pg.exec("UPDATE users SET role='admin' WHERE id=1");
  p = await panel(12);
  assert.equal(p.kind, 'owe');
  assert.equal(p.template.name, 'live_split_i_owe_you');
  assert.deepEqual([p.balance.owes_you, p.balance.you_owe, p.balance.label], [false, true, '₹50']);
  assert.match(p.blocker, /Waiting for Meta/);
  oweStatus = 'APPROVED';
  p = await panel(12);
  assert.equal(p.blocker, '');
  await assert.rejects(panel(12, {type:'send', amount:50, currency:'INR'}), /balance changed/, 'a flipped direction is refused');
  await assert.rejects(panel(12, {type:'send', amount:-50, currency:'INR', kind:'reminder'}), /balance changed/);
  await assert.rejects(panel(12, {type:'send', amount:-50, currency:'INR', kind:'gift'}), /Unknown WhatsApp message type/);
  const before = sent.length;
  p = await panel(12, {type:'send', amount:-50, currency:'INR', kind:'owe'});
  assert.equal(p.sent.status, 'accepted');
  assert.equal(sent[before].template.name, 'live_split_i_owe_you');
  assert.deepEqual(sent[before].template.components[0].parameters.map(x => x.text), ['Asha', '₹50', 'Himanshu', 'Himanshu', 'Himanshu']);
  assert.deepEqual([p.history[0].kind, p.history[0].amount], ['owe', 50], 'stored as a positive amount with its kind');
  await pg.exec("DELETE FROM live_split_wa_delivery WHERE live_split_friend_id=12");

  // Settled friends and self-links are refused.
  balances[12] = 0;
  assert.match((await panel(12)).blocker, /settled up/);
  oweStatus = 'PENDING';
  await assert.rejects(panel(13), /cannot remind yourself/);
  await assert.rejects(panel(99), /not found/);
  await assert.rejects(panel(10, {}, 2), /not found/, 'friends belong to their owner');

  // A failed send does not use up the quota.
  await pg.exec("UPDATE users SET role='user' WHERE id=1; DELETE FROM live_split_wa_delivery WHERE status='accepted' AND live_split_friend_id=10");
  balances[12] = 50;
  global.fetch = async url => url.includes('message_templates')
    ? {ok:true, json:async () => ({data:[{name:'live_split_payment_reminder', language:'en', status:'APPROVED'}]})}
    : {ok:false, status:400, json:async () => ({error:{code:131026}})};
  p = await panel(12, {type:'send', amount:50, currency:'INR'});
  assert.equal(p.sent.status, 'failed');
  assert.equal(p.sent.error_code, '131026');
  assert.equal(p.access.remaining, 1);

  // Webhook updates delivery and STOP clears both consent kinds.
  const {webhook} = require('../utils/society-whatsapp');
  const hook = async value => {
    const body = Buffer.from(JSON.stringify({object:'whatsapp_business_account', entry:[{changes:[{field:'messages',
      value:{metadata:{phone_number_id:'900'}, ...value}}]}]}));
    let code;
    await webhook({body, get:() => 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex')},
      {sendStatus:c => { code = c; }});
    return code;
  };
  assert.equal(await hook({statuses:[{id:'wamid.1', status:'delivered'}]}), 200);
  const {rows:[first]} = await pg.query("SELECT status FROM live_split_wa_delivery WHERE wamid='wamid.1'");
  assert.equal(first.status, 'delivered');
  assert.equal(await hook({messages:[{from:'919876511111', text:{body:'STOP'}}, {from:'919123456789', text:{body:' unsubscribe '}}]}), 200);
  assert.equal((await panel(11)).recipient, null);
  assert.equal((await wa.status(2)).optin.opted_in, false);
});
