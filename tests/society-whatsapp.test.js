const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');
const express = require('express');
const {once} = require('node:events');
const db = require('../db/postgres');
const wa = require('../utils/society-whatsapp');

test('approved templates keep body and portal variables separate',()=>{
  const row = {phone:'919876543210',amount:1500,month:'2026-12',paid_on:'2026-12-10',
    member_name:'Ana',society_name:'Raman Enclave',unit_label:'21'};
  const payload = wa.message(row,'reminder','id');
  assert.equal(payload.template.name,'society_maintenance_reminder');
  const [body,button] = payload.template.components;
  assert.deepEqual(body.parameters.map(v=>v.text),['Ana','Raman Enclave','21','December 2026','1,500']);
  assert.equal(button.parameters[0].text,'9876543210');
  assert.equal(wa.message(row,'receipt','id').template.components[0].parameters[5].text,'10 Dec 2026');
  assert.equal(wa.phoneOf({phone_number:'+91 98765 43210'}),row.phone);
  assert.equal(wa.phoneOf({phone_number:'123'}),'');
});

test('reject unauthenticated webhooks before touching storage',async t=>{
  process.env.WHATSAPP_APP_SECRET='test-secret';
  process.env.WHATSAPP_PHONE_NUMBER_ID='900';
  const app = express();
  app.post('/',express.raw({type:'application/json'}),wa.webhook);
  const server = app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const res = await fetch('http://127.0.0.1:'+server.address().port+'/',{method:'POST',
    headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+'a'.repeat(64)},body:'{}'});
  assert.equal(res.status,403);
});

// Optional embedded Postgres. Never connects to the configured app database.
test('consent, deduplication, payment changes, webhooks and STOP', {skip:!process.env.WA_TEST_PGLITE},async t=>{
  const {PGlite} = require('@electric-sql/pglite');
  const pg = new PGlite();
  const sent = [];
  const original = db.query;
  db.query = (sql,args)=>args ? pg.query(sql,args) : pg.exec(sql);
  delete require.cache[require.resolve('../utils/society-whatsapp')];
  const service = require('../utils/society-whatsapp');
  const oldFetch = global.fetch;
  global.fetch = async (url,opts)=>{
    if (url.includes('/555/message_templates?')) return {ok:true,json:async()=>({data:[
      {name:'society_maintenance_reminder',language:'en',status:'APPROVED'},
      {name:'society_payment_received',language:'en',status:'APPROVED'}]})};
    assert.match(url,/900\/messages$/);
    sent.push(JSON.parse(opts.body));
    return {ok:true,json:async()=>({messages:[{id:'wamid.'+sent.length}]})};
  };
  t.after(async()=>{db.query=original; global.fetch=oldFetch; await pg.close();});
  Object.assign(process.env,{WHATSAPP_ENABLED:'true',WHATSAPP_SOCIETY_IDS:'1',WHATSAPP_APP_SECRET:'test-secret',
    WHATSAPP_ACCESS_TOKEN:'fake',WHATSAPP_PHONE_NUMBER_ID:'900',WHATSAPP_BUSINESS_ACCOUNT_ID:'555',
    WHATSAPP_TEMPLATE_LANGUAGE:'en'});
  await pg.exec(`
    CREATE TABLE societies(id bigint primary key,user_id bigint,name text,start_month text);
    INSERT INTO societies VALUES (1,77,'Demo','2026-01'),(2,77,'Other','2026-01');
    CREATE TABLE society_members(id bigint primary key,society_id bigint,member_name text,unit_label text,
      phone_number text,phone_numbers text[],monthly_due numeric,is_active boolean);
    INSERT INTO society_members SELECT i,1,'Member '||i,i::text,'987654321'||i,'{}',1000,true FROM generate_series(1,4) i;
    CREATE TABLE society_whatsapp_log(society_id bigint,member_id bigint,month_key text,undone_at timestamptz);
    CREATE TABLE society_payment_requests(member_id bigint,month_key text,status text);
    INSERT INTO society_payment_requests VALUES(3,'2026-12','pending');
    CREATE TABLE society_contributions(society_id bigint,member_id bigint,month_key text,paid_on date,amount numeric,created_at timestamptz);
  `);
  const panel = action=>service.panel(77,1,'2026-12',action);
  await assert.rejects(service.panel(78,1,'2026-12'),/not found/);
  const restricted = await service.panel(77,2,'2026-12');
  assert.deepEqual(restricted,{enabled:false,setup:['Add society ID 2 to WHATSAPP_SOCIETY_IDS.']});
  process.env.WHATSAPP_ACCESS_TOKEN = '';
  process.env.WHATSAPP_APP_SECRET = '';
  assert.deepEqual(await panel(),{enabled:false,setup:['Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_APP_SECRET on the server.']});
  process.env.WHATSAPP_ACCESS_TOKEN = 'fake';
  process.env.WHATSAPP_APP_SECRET = 'test-secret';
  const bulk = {type:'bulk',ids:[1,2,3,4]};
  assert.equal((await panel(bulk)).queued,0);
  for (const id of [1,2,3]) await panel({type:'consent',member_id:id,granted:true,suffix:'321'+id});
  assert.equal((await panel(bulk)).queued,2);
  assert.equal((await panel(bulk)).queued,0);
  await panel({type:'settings',day:0,receipts:true});
  await pg.exec("INSERT INTO society_contributions VALUES(1,2,'2026-12','2026-12-10',1000,now())");
  await service.cycle();
  assert.equal(sent.length,2);
  assert.equal(sent[0].template.name,'society_maintenance_reminder');
  assert.equal(sent[1].template.name,'society_payment_received');
  assert.equal((await panel()).history.filter(h=>h.status==='cancelled').length,1);
  async function hook(value) {
    const body = Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[
      {field:'messages',value:{metadata:{phone_number_id:'900'},...value}}]}]}));
    const sig = 'sha256='+createHmac('sha256','test-secret').update(body).digest('hex');
    assert.equal(await service.webhook({body,get:()=>sig},{sendStatus:n=>n}),200);
  }
  await hook({statuses:['read','sent','delivered','read'].map(status=>({id:'wamid.1',status}))});
  const first = (await panel()).history.find(h=>h.status==='read');
  assert.ok(first);
  const again = {type:'send',member_id:1,kind:'reminder',amount:1000,previous:first.id};
  await assert.rejects(panel(again),/wait one minute/);
  await pg.exec("UPDATE society_wa_delivery SET created_at=now()-interval '2 minutes'");
  assert.equal((await panel(again)).queued,1);
  await hook({messages:[{from:'919876543211',text:{body:'STOP'}}]});
  await service.cycle();
  assert.equal(sent.length,2);
  assert.equal((await panel()).members[0].consent,false);
  await panel({type:'settings',day:5,receipts:false});
  await panel({type:'consent',member_id:4,granted:true,suffix:'3214'});
  await service.schedule(new Date('2026-12-05T04:29:00Z'));
  assert.equal((await panel()).history.filter(h=>h.member_id==4).length,0);
  for (let i=0;i<2;i++) await service.schedule(new Date('2026-12-05T04:30:00Z'));
  assert.equal((await panel()).history.filter(h=>h.member_id==4).length,1);
  await pg.exec("UPDATE society_members SET phone_number='9876500000' WHERE id=4");
  await service.cycle();
  assert.equal(sent.length,2);
  assert.equal((await panel()).members[3].consent,false);
});
