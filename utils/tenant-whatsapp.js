const { randomUUID } = require('node:crypto');
const { query } = require('../db/postgres');
const cloud = require('./whatsapp-cloud');
const { phoneOf } = require('./society-whatsapp');
const { balance } = require('../public/js/tenant-invoice-summary');
const { renderPrivatePdf } = require('./server-pdf');

const checks = require('./whatsapp-templates');
const templates = { invoice:'tenant_monthly_invoice', receipt:'tenant_payment_received', reminder:'tenant_payment_reminder' };
const list = key => (process.env[key] || '').split(',').map(s=>s.trim()).filter(Boolean);
const buildings = () => list('WHATSAPP_BUILDING_IDS').filter(id=>/^[1-9]\d*$/.test(id));
const kinds = () => Object.keys(templates).filter(k=>list('WHATSAPP_TENANT_TEMPLATES').includes(templates[k]));
const enabled = id => cloud.configured() && buildings().includes(String(id)) && kinds().length>0;
const money = n => Number(n).toLocaleString('en-IN',{maximumFractionDigits:2});
const monthLabel = month => new Date(month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const escape = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const filename = row => 'Invoice-'+row.invoice_month+'-'+row.invoice_id+'.pdf';
function invalid(message) { throw Object.assign(new Error(message),{statusCode:400}); }

function invoiceHtml(row) {
  const {total,paid,due} = balance(row);
  const charges = [
    ['Rent',row.rent_amount_snapshot],
    ['Electricity · '+Number(row.electricity_units_used)+' units',row.electricity_amount],
    ['Water',row.water_charge_snapshot],['Cleaning',row.cleaning_charge_snapshot],
    ['Sewerage',row.sewerage_charge_snapshot],
  ];
  for (const item of row.other_charge_items || []) charges.push([item.detail || 'Other charge',item.amount]);
  const remainder = Math.round((total-charges.reduce((sum,[,v])=>sum+Number(v||0),0))*100)/100;
  if (remainder) charges.push(['Other charges and adjustments',remainder]);
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>@page{margin:16mm}body{font:15px/1.6 Arial,sans-serif;color:#173528;overflow-wrap:anywhere}
    header{background:#1b5e3f;color:white;border-radius:16px;padding:20px}h1{margin:6px 0;font-size:24px}
    section{margin:18px 0}div{display:flex;justify-content:space-between;gap:15px;border-bottom:1px solid #dde9e1;padding:11px;break-inside:avoid}
    b{white-space:nowrap}aside{background:#e5f4ea;break-inside:avoid;border-radius:12px}small{letter-spacing:1px}</style>
    <header><small>RENT INVOICE #${Number(row.invoice_id)}</small><h1>${monthLabel(row.invoice_month)}</h1>
    ${escape(row.building_name_snapshot)} · ${escape(row.room_label_snapshot)}</header>
    <section>Issued to <strong>${escape(row.tenant_name_snapshot)}</strong>${row.due_date?' · Due '+escape(row.due_date):''}</section>
    ${charges.filter(([,v])=>Number(v)).map(([name,value])=>`<div>${escape(name)}<b>₹${money(value)}</b></div>`).join('')}
    <aside><div>Invoice total<b>₹${money(total)}</b></div><div>Paid<b>₹${money(paid)}</b></div>
    <div>Balance due<b>₹${money(due)}</b></div></aside>`;
}

function message(row,kind,id,media) {
  const {paid,total,due} = balance(row);
  const values = [row.tenant_name_snapshot,row.building_name_snapshot,row.room_label_snapshot,monthLabel(row.invoice_month)];
  const components = [];
  if (kind==='invoice') {
    const rent=Number(row.rent_amount_snapshot), power=Number(row.electricity_amount);
    values.push(...[rent,power,total-rent-power,total].map(money));
    components.push({type:'header',parameters:[{type:'document',document:{id:media,filename:filename(row)}}]});
  } else if (kind==='receipt') values.push(money(paid),money(due));
  else values.push(money(due));
  components.push({type:'body',parameters:values.map(v=>({type:'text',text:String(v||'').replace(/\s+/g,' ').trim()||'-'}))});
  if (process.env.WHATSAPP_TENANT_PORTAL_BUTTON!=='false') components.push({type:'button',sub_type:'url',index:'0',
    parameters:[{type:'text',text:row.phone.slice(-10)}]});
  return {messaging_product:'whatsapp',to:row.phone,type:'template',biz_opaque_callback_data:id,
    template:{name:templates[kind],language:{code:process.env.WHATSAPP_TEMPLATE_LANGUAGE||'en'},components}};
}

let schema;
async function ensure() {
  if (!schema) schema = query(`
    CREATE TABLE IF NOT EXISTS tenant_wa_settings (
      building_id bigint PRIMARY KEY REFERENCES tenant_buildings(id) ON DELETE CASCADE,
      invoice_since timestamptz, receipt_since timestamptz, reminder_day int NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tenant_wa_consent (
      tenant_id bigint PRIMARY KEY REFERENCES tenant_records(id) ON DELETE CASCADE,
      phone text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS tenant_wa_delivery (
      id uuid PRIMARY KEY,building_id bigint NOT NULL REFERENCES tenant_buildings(id) ON DELETE CASCADE,
      tenant_id bigint NOT NULL REFERENCES tenant_records(id) ON DELETE CASCADE,
      invoice_id bigint NOT NULL,month_key text NOT NULL,kind text NOT NULL,revision text NOT NULL,
      attempt int NOT NULL,phone text NOT NULL,amount numeric(12,2) NOT NULL,
      status text NOT NULL DEFAULT 'queued',wamid text UNIQUE,error_code text,
      created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(invoice_id,kind,revision,attempt)
    );
    CREATE INDEX IF NOT EXISTS tenant_wa_queue ON tenant_wa_delivery(status,created_at);
    CREATE INDEX IF NOT EXISTS tenant_wa_history ON tenant_wa_delivery(building_id,month_key);
  `).catch(error=>{schema=null; throw error;});
  await schema;
}

async function recipients(building,month,tenantId=null) {
  const {rows}=await query(`SELECT i.*,i.id invoice_id,i.updated_at::text revision,i.due_date::text due_date,
    t.id tid,t.tenant_name,t.contact_number,r.room_label,c.phone consent_phone,c.granted_at,
    EXISTS(SELECT 1 FROM tenant_invoice_payment_requests p WHERE p.invoice_id=i.id AND p.status='pending') reviewing
    FROM tenant_records t JOIN tenant_buildings b ON b.id=t.building_id AND b.user_id=t.user_id
    JOIN tenant_rooms r ON r.id=t.room_id
    LEFT JOIN tenant_wa_consent c ON c.tenant_id=t.id
    LEFT JOIN tenant_invoices i ON i.tenant_id=t.id AND i.invoice_month=$2
      AND COALESCE(t.portal_invoices_visible_from,'')<=$2
    WHERE t.building_id=$1 AND t.is_active AND ($3::bigint IS NULL OR t.id=$3)
      AND (t.end_date IS NULL OR t.end_date>(now() AT TIME ZONE 'Asia/Kolkata')::date)
    ORDER BY t.tenant_name,t.id`,[building,month,tenantId]);
  return rows.map(r=>{
    const phone=phoneOf({phone_number:r.contact_number});
    const {paid,total,due}=balance(r);
    const amounts={};
    const sameContact=!r.contact_number_snapshot || phone===phoneOf({phone_number:r.contact_number_snapshot});
    if (r.invoice_id && sameContact) {
      amounts.invoice=total;
      if (paid>0) amounts.receipt=paid;
      if (due>0 && !r.reviewing) amounts.reminder=due;
    }
    return {...r,phone,consent:!!phone && phone===r.consent_phone,amounts,sameContact};
  });
}

function revision(r,kind) {
  // Further partial payments receive a new cumulative confirmation.
  return kind==='receipt' ? String(r.amounts.receipt) : 'initial';
}

async function queue(building,r,kind,attempt=1) {
  if (!r?.consent || !kinds().includes(kind) || r.amounts[kind]==null) return 0;
  if (!(await checks.statuses(templates))[kind]?.approved) return 0;
  const result=await query(`INSERT INTO tenant_wa_delivery
    (id,building_id,tenant_id,invoice_id,month_key,kind,revision,attempt,phone,amount)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
    [randomUUID(),building,r.tid,r.invoice_id,r.invoice_month,kind,revision(r,kind),attempt,r.phone,r.amounts[kind]]);
  return result.rows.length;
}

async function panel(user,building,month,action) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('Choose a billing month.');
  if (!(await query('SELECT id FROM tenant_buildings WHERE id=$1 AND user_id=$2',[building,user])).rows.length) invalid('Building not found.');
  if (!enabled(building)) return {enabled:false};
  await ensure();
  const sending = action?.type==='send' || action?.type==='bulk';
  const templateStatus = await checks.statuses(templates,!action || sending);
  if (sending) checks.requireApproval(templateStatus[action.kind]);
  const rows=await recipients(building,month);
  let queued=0;
  if (action) {
    const r=rows.find(m=>String(m.tid)===String(action.tenant_id));
    const {kind}=action;
    if (action.type==='consent') {
      if (!r?.phone || action.suffix!==r.phone.slice(-4) || typeof action.granted!=='boolean') invalid('Refresh the tenant details first.');
      if (action.granted) await query(`INSERT INTO tenant_wa_consent(tenant_id,phone) VALUES($1,$2)
        ON CONFLICT(tenant_id) DO UPDATE SET phone=$2,granted_at=now()`,[r.tid,r.phone]);
      else await query('DELETE FROM tenant_wa_consent WHERE tenant_id=$1',[r.tid]);
      r.consent=action.granted;
    } else if (action.type==='settings') {
      if (![action.invoices,action.receipts].every(x=>typeof x==='boolean') || !Number.isInteger(action.day) ||
        action.day<0 || action.day>28 || (action.day && !kinds().includes('reminder')) ||
        (action.invoices && !kinds().includes('invoice')) || (action.receipts && !kinds().includes('receipt')))
        invalid('Check the enabled templates and reminder day.');
      await query(`INSERT INTO tenant_wa_settings(building_id,invoice_since,receipt_since,reminder_day)
        VALUES($1,CASE WHEN $2 THEN now() END,CASE WHEN $3 THEN now() END,$4)
        ON CONFLICT(building_id) DO UPDATE SET reminder_day=$4,
          invoice_since=CASE WHEN $2 THEN COALESCE(tenant_wa_settings.invoice_since,now()) END,
          receipt_since=CASE WHEN $3 THEN COALESCE(tenant_wa_settings.receipt_since,now()) END`,
        [building,action.invoices,action.receipts,action.day]);
    } else if (action.type==='bulk' && kinds().includes(kind) && Array.isArray(action.ids)) {
      const ids=new Set(action.ids.map(String));
      for (const item of rows) if (ids.has(String(item.invoice_id))) queued+=await queue(building,item,kind);
    } else if (action.type==='send' && kinds().includes(kind)) {
      if (!r?.consent || r.amounts[kind]==null || r.amounts[kind]!==action.amount ||
          String(r.invoice_id)!==String(action.invoice_id)) invalid('Refresh before sending.');
      const {rows:[last]}=await query(`SELECT id,attempt,status,created_at FROM tenant_wa_delivery
        WHERE invoice_id=$1 AND kind=$2 AND revision=$3 ORDER BY attempt DESC LIMIT 1`,
        [r.invoice_id,kind,revision(r,kind)]);
      if (last && (last.id!==action.previous || ['queued','sending'].includes(last.status) ||
          Date.now()-Number(last.created_at)<60000)) invalid('Already queued or recently sent. Refresh and wait a minute before resending.');
      queued=await queue(building,r,kind,(last?.attempt||0)+1);
    } else invalid('Unknown WhatsApp action.');
  }
  const {rows:[settings]}=await query('SELECT * FROM tenant_wa_settings WHERE building_id=$1',[building]);
  const {rows:history}=await query(`SELECT id,tenant_id,invoice_id,kind,attempt,status,error_code,amount,created_at,updated_at,right(phone,4) suffix
    FROM tenant_wa_delivery WHERE building_id=$1 AND month_key=$2 ORDER BY created_at DESC`,[building,month]);
  return {enabled:true,templateStatus,queued,kinds:kinds(),invoices:!!settings?.invoice_since,receipts:!!settings?.receipt_since,
    day:settings?.reminder_day||0,history,rows:rows.map(r=>({id:r.tid,name:r.tenant_name,unit:r.room_label,
      invoice_id:r.invoice_id,amounts:r.amounts,consent:r.consent,suffix:r.phone.slice(-4),
      reason:!r.phone?'Check Indian phone number':!r.invoice_id?'No visible invoice':!r.sameContact?'Invoice phone differs':r.reviewing?'Payment under review':''}))};
}

async function schedule(at=new Date()) {
  const ist=at.toLocaleString('sv-SE',{timeZone:'Asia/Kolkata'});
  const {rows}=await query('SELECT * FROM tenant_wa_settings WHERE building_id=ANY($1::bigint[])',[buildings()]);
  for (const settings of rows) {
    const building=settings.building_id;
    if (!enabled(building)) continue;
    const remind=Number(ist.slice(8,10))===settings.reminder_day && ist.slice(11,13)==='10';
    const months=new Set(remind?[ist.slice(0,7)]:[]);
    if (settings.invoice_since || settings.receipt_since) {
      const recent=await query(`SELECT DISTINCT i.invoice_month FROM tenant_invoices i
        JOIN tenant_records t ON t.id=i.tenant_id WHERE t.building_id=$1 AND
        (i.issued_at>=now()-interval '24 hours' OR i.payment_recorded_at>=now()-interval '24 hours')`,[building]);
      recent.rows.forEach(r=>months.add(r.invoice_month));
    }
    for (const month of months) for (const r of await recipients(building,month)) {
      if (!r.consent || !r.invoice_id) continue;
      const recent=(date,since)=>date && since && date>=since && date>=r.granted_at && at>=date && at-date<86400000;
      const newBill=recent(r.issued_at,settings.invoice_since);
      if (newBill) await queue(building,r,'invoice');
      if (recent(r.payment_recorded_at,settings.receipt_since)) await queue(building,r,'receipt');
      if (remind && month===ist.slice(0,7) && !newBill) await queue(building,r,'reminder');
    }
  }
}

async function dispatch(job,approval) {
  const update=(status,wamid=null,error=null)=>query(`UPDATE tenant_wa_delivery SET status=$2,wamid=$3,error_code=$4,updated_at=now()
    WHERE id=$1 AND status='sending'`,[job.id,status,wamid,error]);
  if (!approval?.approved) return update('cancelled',null,'template_'+(approval?.status || 'unavailable'));
  async function current() {
    const [r]=await recipients(job.building_id,job.month_key,job.tenant_id);
    if (enabled(job.building_id) && kinds().includes(job.kind) && r?.consent && r.phone===job.phone &&
        r.invoice_id===job.invoice_id && r.amounts[job.kind]===Number(job.amount)) return r;
  }
  const row=await current();
  if (!row) return update('cancelled');
  let media;
  if (job.kind==='invoice') {
    try {
      const pdf=await renderPrivatePdf(invoiceHtml(row));
      const fresh=await current();
      if (!fresh || fresh.revision!==row.revision) return update('cancelled');
      const upload=await cloud.uploadPdf(pdf,filename(row));
      if (!upload.id) return update('failed',null,upload.error || 'media_upload');
      media=upload.id;
    } catch { return update('failed',null,'pdf_generation'); }
    const fresh=await current();
    if (!fresh || fresh.revision!==row.revision) return update('cancelled');
  }
  return cloud.send(message(row,job.kind,job.id,media),update);
}

let running=false, lastSchedule=0;
async function cycle() {
  if (running || !buildings().some(enabled)) return;
  running=true;
  try {
    await require('../db/postgres-tenants').ensureTenantTables();
    await ensure();
    if (Date.now()-lastSchedule>=60000) {
      await schedule();
      lastSchedule=Date.now();
      await query("UPDATE tenant_wa_delivery SET status='unknown' WHERE status='sending' AND updated_at<now()-interval '5 minutes'");
    }
    for (let i=0;i<10;i++) {
      const {rows:[job]}=await query(`UPDATE tenant_wa_delivery SET status='sending',updated_at=now()
        WHERE id=(SELECT id FROM tenant_wa_delivery WHERE status='queued' AND building_id=ANY($1::bigint[])
          ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,[buildings()]);
      if (!job) break;
      const status = await checks.statuses(templates,i===0);
      await dispatch(job,status[job.kind]);
    }
  } finally { running=false; }
}

module.exports={panel,cycle,schedule,invoiceHtml,message};
