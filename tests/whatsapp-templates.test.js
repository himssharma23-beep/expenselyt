const {test} = require('node:test');
const assert = require('node:assert/strict');

function load(t, response) {
  Object.assign(process.env, {WHATSAPP_BUSINESS_ACCOUNT_ID:'555', WHATSAPP_ACCESS_TOKEN:'tok-'+Math.random(),
    WHATSAPP_GRAPH_VERSION:'v25.0', WHATSAPP_TEMPLATE_LANGUAGE:'en'});
  const oldFetch = global.fetch;
  const calls = [];
  global.fetch = async url => { calls.push(url); return response(url); };
  delete require.cache[require.resolve('../utils/whatsapp-templates')];
  t.after(()=>{ global.fetch = oldFetch; });
  return {checks:require('../utils/whatsapp-templates'), calls};
}

test('maps Meta template states to send permission and tone', async t => {
  const data = [
    {name:'ok', language:'en', status:'APPROVED'},
    {name:'wait', language:'en', status:'PENDING'},
    {name:'appeal', language:'en', status:'IN_APPEAL'},
    {name:'bad', language:'en', status:'REJECTED', rejected_reason:'INVALID_FORMAT'},
    {name:'bad_plain', language:'en', status:'REJECTED', rejected_reason:'NONE'},
    {name:'paused', language:'en', status:'PAUSED'},
    {name:'hindi_only', language:'hi', status:'APPROVED'},
  ];
  const {checks, calls} = load(t, () => ({ok:true, json:async()=>({data})}));
  const s = await checks.statuses({a:'ok', b:'wait', c:'appeal', d:'bad', e:'bad_plain', f:'paused', g:'hindi_only', h:'missing'});
  assert.match(calls[0], /\/v25\.0\/555\/message_templates\?/);
  assert.deepEqual(Object.values(s).map(x => [x.status, x.approved, x.tone]), [
    ['APPROVED', true, 'ready'],
    ['PENDING', false, 'review'],
    ['IN_APPEAL', false, 'review'],
    ['REJECTED', false, 'blocked'],
    ['REJECTED', false, 'blocked'],
    ['PAUSED', false, 'blocked'],
    ['NOT_FOUND', false, 'blocked'],
    ['NOT_FOUND', false, 'blocked'],
  ]);
  assert.equal(s.d.reason, 'INVALID FORMAT');
  assert.match(s.e.reason, /WhatsApp Manager/);
  assert.match(s.g.reason, /Available languages: hi/);
  assert.doesNotThrow(() => checks.requireApproval(s.a));
  assert.throws(() => checks.requireApproval(s.b), e => e.statusCode === 400 && /In review/.test(e.message));
  assert.throws(() => checks.requireApproval(s.d), e => e.statusCode === 400 && /Rejected\. INVALID FORMAT/.test(e.message));
});

test('Meta errors leave every template unverified and unsendable', async t => {
  const {checks} = load(t, () => ({ok:false, status:401, json:async()=>({error:{code:190}})}));
  const s = await checks.statuses({a:'ok'});
  assert.deepEqual([s.a.status, s.a.approved, s.a.tone], ['UNAVAILABLE', false, 'review']);
  assert.match(s.a.reason, /access token/);
});

test('caches the catalog briefly and refreshes on demand', async t => {
  const {checks, calls} = load(t, () => ({ok:true, json:async()=>({data:[{name:'ok', language:'en', status:'APPROVED'}]})}));
  await checks.statuses({a:'ok'});
  await checks.statuses({a:'ok'});
  assert.equal(calls.length, 1);
  await checks.statuses({a:'ok'}, true);
  assert.equal(calls.length, 2);
});
