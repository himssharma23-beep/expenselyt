const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');

test('tenant WhatsApp uses private PDFs, current balances, consent and distinct attempts', {skip:!process.env.WA_TEST_PGLITE},async t=>{
  const {PGlite}=require('@electric-sql/pglite');
  const pg=new PGlite();
  const db=require('../db/postgres');
  const oldQuery=db.query,oldFetch=global.fetch;
  db.query=(sql,params)=>params ? pg.query(sql,params) : pg.exec(sql);
  t.after(async()=>{db.query=oldQuery;global.fetch=oldFetch;await pg.close();});
  const ledger=require('../db/postgres-tenants');
  const wa=require('../utils/tenant-whatsapp');
  const {webhook}=require('../utils/society-whatsapp');
  Object.assign(process.env,{WHATSAPP_ENABLED:'true',WHATSAPP_BUILDING_IDS:'1',WHATSAPP_PHONE_NUMBER_ID:'900',
    WHATSAPP_TENANT_TEMPLATES:'tenant_monthly_invoice,tenant_payment_received,tenant_payment_reminder',
    WHATSAPP_ACCESS_TOKEN:'test',WHATSAPP_APP_SECRET:'fake',WHATSAPP_BUSINESS_ACCOUNT_ID:'555',
    WHATSAPP_TEMPLATE_LANGUAGE:'en'});
  // Meta's template catalog reports every tenant template approved. Never reach the network.
  const catalog=url=>url.includes('/555/message_templates?') && {ok:true,json:async()=>({data:
    ['tenant_monthly_invoice','tenant_payment_received','tenant_payment_reminder'].map(name=>({name,language:'en',status:'APPROVED'}))})};
  global.fetch=async url=>catalog(url) || assert.fail('Unexpected request before delivery: '+url);
  await pg.exec('CREATE TABLE users(id bigint primary key); INSERT INTO users VALUES (55);');
  await ledger.ensureTenantTables();
  await pg.exec(`
    INSERT INTO tenant_buildings(user_id,name) VALUES(55,'Raman');
    INSERT INTO tenant_rooms(building_id,room_label) VALUES(1,'1');
    INSERT INTO tenant_records(user_id,building_id,room_id,tenant_name,start_date,contact_number,rent_amount)
      VALUES(55,1,1,'Ana','2026-01-01','9876543210',12000);`);
  const panel=action=>wa.panel(55,1,'2026-12',action);
  await assert.rejects(wa.panel(5,1,'2026-12'),/not found/);
  await panel({type:'settings',invoices:true,receipts:true,day:6});
  await panel({type:'consent',tenant_id:1,suffix:'3210',granted:true});
  const invoice=await ledger.createOrUpdateTenantInvoice(55,1,{invoice_month:'2026-12',current_electricity_units:0});
  const id=invoice.id;
  const sent=[],pdfs=[];
  global.fetch=async (url,opts)=>{
    if (catalog(url)) return catalog(url);
    if (url.endsWith('/media')) {
      pdfs.push(Buffer.from(await opts.body.get('file').arrayBuffer()));
      return {ok:true,json:async()=>({id:'pdf-id'})};
    }
    sent.push(JSON.parse(opts.body));
    return {ok:true,json:async()=>({messages:[{id:'wamid.'+sent.length}]})};
  };
  await wa.cycle();
  assert.equal(pdfs.length,1,JSON.stringify((await panel()).history));
  assert.equal(pdfs[0].subarray(0,5).toString(),'%PDF-');
  assert.equal(sent[0].template.components[0].parameters[0].document.id,'pdf-id');
  assert.equal(sent[0].template.components[1].parameters.length,8);
  assert.equal(sent[0].template.components[2].parameters[0].text,'9876543210');
  assert.equal((await panel({type:'bulk',kind:'invoice',ids:[id]})).queued,0);
  await assert.rejects(panel({type:'send',kind:'invoice',amount:12000,tenant_id:1,invoice_id:id}),/wait a minute/);
  await ledger.updateTenantInvoicePaymentStatus(55,id,{payment_status:'partial_paid',paid_amount:500});
  await wa.schedule();
  await wa.cycle();
  assert.equal(sent[1].template.name,'tenant_payment_received');
  assert.deepEqual(sent[1].template.components[0].parameters.slice(-2).map(p=>p.text),['500','11,500']);
  const bulk={type:'bulk',kind:'reminder',ids:[id]};
  await panel({type:'settings',invoices:false,receipts:true,day:6});
  await wa.schedule(new Date('2026-12-06T04:30:00Z'));
  assert.equal((await panel()).history.filter(h=>h.kind==='reminder').length,1);
  assert.equal((await panel(bulk)).queued,0);
  await ledger.updateTenantInvoicePaymentStatus(55,id,{payment_status:'paid'});
  await wa.schedule();
  await wa.cycle();
  assert.equal(sent.length,3);
  assert.equal(sent[2].template.name,'tenant_payment_received');
  assert.equal((await panel()).history.find(h=>h.kind==='reminder').status,'cancelled');
  const body=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{
    field:'messages',value:{metadata:{phone_number_id:'900'},statuses:['read','delivered','sent'].map(status=>({id:'wamid.1',status})),
      messages:[{from:'919876543210',text:{body:'STOP'}}]}}]}]}));
  const sig='sha256='+createHmac('sha256','fake').update(body).digest('hex');
  assert.equal(await webhook({body,get:()=>sig},{sendStatus:n=>n}),200);
  assert.equal((await panel()).history.find(h=>h.kind==='invoice').status,'read');
  assert.equal((await panel()).rows[0].consent,false);
  await panel({type:'consent',tenant_id:1,suffix:'3210',granted:true});
  await pg.exec("UPDATE tenant_records SET contact_number='9988776655'");
  assert.equal((await panel()).rows[0].consent,false);
  assert.equal((await panel()).rows[0].amounts.invoice,undefined);
});
