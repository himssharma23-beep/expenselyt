const { randomUUID, createHmac, timingSafeEqual } = require('node:crypto');
const { query } = require('../db/postgres');

const checks = require('./whatsapp-templates');
const templates = { reminder: 'society_maintenance_reminder', receipt: 'society_payment_received' };
const allowed = () => (process.env.WHATSAPP_SOCIETY_IDS || '').split(',').map(s => s.trim()).filter(s => /^[1-9]\d*$/.test(s));
const cloud = require('./whatsapp-cloud');
function enabled(id) { return cloud.configured() && allowed().includes(String(id)); }

function phoneOf(member) {
  for (const raw of [member.phone_number, ...(member.phone_numbers || [])]) {
    if (!/^[+\d() -]+$/.test(raw || '')) continue;
    const digits = raw.replace(/\D/g, '');
    if (/^(?:91|0)?[6-9]\d{9}$/.test(digits)) return '91' + digits.slice(-10);
  }
  return '';
}

function message(row, kind, id) {
  const date = new Date(row.month + '-01T00:00:00Z');
  const values = [row.member_name, row.society_name, row.unit_label,
    date.toLocaleDateString('en-IN', { month:'long', year:'numeric', timeZone:'UTC' }),
    Number(row.amount).toLocaleString('en-IN', {maximumFractionDigits:2})];
  if (kind === 'receipt') values.push(new Date(row.paid_on + 'T00:00:00Z')
    .toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric', timeZone:'UTC'}));
  const components = [{ type:'body', parameters: values.map(value => ({
    type:'text', text:String(value || '').replace(/\s+/g,' ').trim() || '-',
  })) }];
  if (process.env.WHATSAPP_PORTAL_BUTTON !== 'false') components.push({
    type:'button', sub_type:'url', index:'0', parameters:[{type:'text', text:row.phone.slice(-10)}],
  });
  return { messaging_product:'whatsapp', to:row.phone, type:'template', biz_opaque_callback_data:id,
    template:{ name:templates[kind], language:{ code:process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' }, components } };
}

let schema;
function ensure() {
  if (!schema) schema = query(`
    CREATE TABLE IF NOT EXISTS society_wa_consent (
      member_id bigint PRIMARY KEY REFERENCES society_members(id) ON DELETE CASCADE,
      phone text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS society_wa_settings (
      society_id bigint PRIMARY KEY REFERENCES societies(id) ON DELETE CASCADE,
      reminder_day int NOT NULL DEFAULT 0, receipts_since timestamptz
    );
    CREATE TABLE IF NOT EXISTS society_wa_delivery (
      id uuid PRIMARY KEY, society_id bigint NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
      member_id bigint NOT NULL REFERENCES society_members(id) ON DELETE CASCADE,
      month_key text NOT NULL, kind text NOT NULL, attempt int NOT NULL, phone text NOT NULL,
      amount numeric(12,2) NOT NULL, status text NOT NULL DEFAULT 'queued',
      wamid text UNIQUE, error_code text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
      UNIQUE(society_id,month_key,member_id,kind,attempt)
    );
    CREATE INDEX IF NOT EXISTS wa_queue ON society_wa_delivery(status,created_at);
  `).catch(err => { schema = null; throw err; });
  return schema;
}

// Always derive recipient, amount and payment state from the ledger, including at dispatch.
async function members(society, month, member = null) {
  const { rows } = await query(`
    SELECT m.id,m.member_name,m.unit_label,m.phone_number,m.phone_numbers,s.name society_name,
      m.monthly_due,c.amount paid,c.paid_on::text,c.created_at paid_at,
      a.phone consent_phone,a.granted_at,
      EXISTS(SELECT 1 FROM society_payment_requests r WHERE r.member_id=m.id AND r.month_key=$2 AND r.status='pending') pending,
      EXISTS(SELECT 1 FROM society_whatsapp_log l WHERE l.member_id=m.id AND l.society_id=s.id
        AND l.month_key=$2 AND l.undone_at IS NULL) manual
    FROM society_members m JOIN societies s ON s.id=m.society_id
    LEFT JOIN society_contributions c ON c.society_id=s.id AND c.member_id=m.id AND c.month_key=$2
    LEFT JOIN society_wa_consent a ON a.member_id=m.id
    WHERE s.id=$1 AND m.is_active AND ($3::bigint IS NULL OR m.id=$3)
      AND COALESCE(s.start_month,'') <= $2 ORDER BY m.member_name,m.id`, [society, month, member]);
  return rows.map(r => {
    const phone = phoneOf(r);
    const kind = Number(r.paid)>0 ? (r.paid_on ? 'receipt' : null) :
      (!r.pending && Number(r.monthly_due)>0 && !r.manual ? 'reminder' : null);
    return {...r, month, phone, consent:!!phone && phone===r.consent_phone, kind,
      amount:Number(r.paid || r.monthly_due)};
  });
}

async function enqueue(society, row, attempt = 1) {
  if (!row?.consent || !row.kind) return 0;
  if (!(await checks.statuses(templates))[row.kind]?.approved) return 0;
  const result = await query(`INSERT INTO society_wa_delivery
    (id,society_id,month_key,member_id,phone,amount,kind,attempt)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
    [randomUUID(),society,row.month,row.id,row.phone,row.amount,row.kind,attempt]);
  return result.rows.length;
}

function invalid(text) { throw Object.assign(new Error(text), {statusCode:400}); }

async function panel(userId, society, month, action) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('Select a billing month.');
  const owned = await query('SELECT id FROM societies WHERE user_id=$1 AND id=$2',[userId,society]);
  if (!owned.rows.length) invalid('Society not found.');
  if (!enabled(society)) {
    const settings = cloud.missingSettings();
    const steps = [];
    if (!allowed().includes(String(society))) steps.push('Add society ID '+society+' to WHATSAPP_SOCIETY_IDS.');
    if (settings.includes('WHATSAPP_ENABLED')) steps.push('Set WHATSAPP_ENABLED=true.');
    const keys = settings.filter(k=>k!=='WHATSAPP_ENABLED');
    if (keys.length) steps.push('Set '+keys.join(' and ')+' on the server.');
    return {enabled:false, setup:steps};
  }
  await ensure();
  const sending = action?.type==='send' || action?.type==='bulk';
  const templateStatus = await checks.statuses(templates,!action || sending);
  if (sending) checks.requireApproval(templateStatus[action.type==='bulk'?'reminder':action.kind]);
  const list = await members(society, month);
  let queued = 0;
  if (action) {
    const row = list.find(r => String(r.id)===String(action.member_id));
    if (action.type==='consent') {
      if (!row || !row.phone || row.phone.slice(-4)!==action.suffix || typeof action.granted!=='boolean')
        invalid('Refresh the member phone number first.');
      if (action.granted) await query(`INSERT INTO society_wa_consent(member_id,phone) VALUES ($1,$2)
        ON CONFLICT(member_id) DO UPDATE SET phone=$2,granted_at=now()`,[row.id,row.phone]);
      else await query('DELETE FROM society_wa_consent WHERE member_id=$1',[row.id]);
      row.consent = action.granted;
    } else if (action.type==='settings') {
      if (!Number.isInteger(action.day) || action.day<0 || action.day>28 || typeof action.receipts!=='boolean')
        invalid('Choose 0 to disable or a day from 1 to 28.');
      await query(`INSERT INTO society_wa_settings(society_id,reminder_day,receipts_since)
        VALUES($1,$2,CASE WHEN $3 THEN now() END) ON CONFLICT(society_id) DO UPDATE SET
        reminder_day=$2,receipts_since=CASE WHEN $3 THEN COALESCE(society_wa_settings.receipts_since,now()) END`,
        [society,action.day,action.receipts]);
    } else if (action.type==='bulk' && Array.isArray(action.ids)) {
      const selected = new Set(action.ids.map(String));
      for (const r of list) if (selected.has(String(r.id)) && r.kind==='reminder') queued += await enqueue(society,r);
    } else if (action.type==='send') {
      if (!row?.consent || !row.kind || row.kind!==action.kind || row.amount!==action.amount)
        invalid('Member or payment changed. Refresh before sending.');
      const {rows:[last]} = await query(`SELECT id,attempt,status,created_at FROM society_wa_delivery
        WHERE society_id=$1 AND month_key=$2 AND member_id=$3 AND kind=$4 ORDER BY attempt DESC LIMIT 1`,
        [society,month,row.id,row.kind]);
      if (last && (last.id!==action.previous || ['queued','sending'].includes(last.status) ||
          Date.now()-new Date(last.created_at).getTime()<60000))
        invalid('Already queued or recently sent. Refresh and wait one minute before resending.');
      queued = await enqueue(society,row,(last?.attempt || 0)+1);
    } else invalid('Unknown WhatsApp action.');
  }
  const {rows:history} = await query(`SELECT id,member_id,kind,status,attempt,created_at,updated_at,amount,error_code,right(phone,4) suffix
    FROM society_wa_delivery WHERE society_id=$1 AND month_key=$2 ORDER BY created_at DESC`,[society,month]);
  const {rows:[settings]} = await query('SELECT reminder_day,receipts_since FROM society_wa_settings WHERE society_id=$1',[society]);
  return {enabled:true,templateStatus, queued, history, day:settings?.reminder_day || 0, receipts:!!settings?.receipts_since,
    members:list.map(r=>({id:r.id,name:r.member_name,unit:r.unit_label,consent:r.consent,suffix:r.phone.slice(-4),
      kind:r.kind,amount:r.amount,manual:r.manual,missingDate:!!r.paid && !r.paid_on}))};
}

async function dispatch(job,approval) {
  const [row] = await members(job.society_id,job.month_key,job.member_id);
  const update = (status, wamid=null, error=null) => query(`UPDATE society_wa_delivery SET
    status=$2,wamid=$3,error_code=$4,updated_at=now() WHERE id=$1 AND status='sending'`,[job.id,status,wamid,error]);
  if (!approval?.approved) return update('cancelled',null,'template_'+(approval?.status || 'unavailable'));
  if (!enabled(job.society_id) || !row?.consent || job.phone!==row.phone ||
      row.kind!==job.kind || Number(job.amount)!==row.amount) return update('cancelled');
  return cloud.send(message(row,job.kind,job.id),update);
}

async function schedule(at = new Date()) {
  if (!allowed().some(enabled)) return;
  const now = at.toLocaleString('sv-SE',{ timeZone:'Asia/Kolkata' });
  const month = now.slice(0,7);
  const {rows} = await query(`SELECT * FROM society_wa_settings WHERE society_id=ANY($1::bigint[])
    AND (receipts_since IS NOT NULL OR reminder_day>0)`,[allowed()]);
  for (const config of rows) {
    const society = config.society_id;
    const remind = Number(now.slice(8,10))===config.reminder_day && Number(now.slice(11,13))===10;
    const months = new Set(remind ? [month] : []);
    if (config.receipts_since) {
      const recent = await query(`SELECT DISTINCT month_key FROM society_contributions WHERE society_id=$1
        AND created_at>=GREATEST($2::timestamptz,now()-interval '24 hours') AND paid_on IS NOT NULL`,
        [society,config.receipts_since]);
      recent.rows.forEach(r=>months.add(r.month_key));
    }
    for (const key of months) for (const row of await members(society,key)) {
      if (!row.consent) continue;
      if ((remind && key===month && row.kind==='reminder') ||
          (row.kind==='receipt' && config.receipts_since && row.paid_at>=config.receipts_since &&
           row.paid_at>=row.granted_at && Date.now()-Number(row.paid_at)<86400000)) await enqueue(society,row);
    }
  }
}

let running = false, lastSchedule = 0;
async function cycle() {
  if (running || !allowed().some(enabled)) return;
  running = true;
  try {
    await ensure();
    if (Date.now()-lastSchedule>=60000) {
      await schedule();
      lastSchedule = Date.now();
      // An interrupted request may already have reached Meta. Never retry it blindly.
      await query("UPDATE society_wa_delivery SET status='unknown' WHERE status='sending' AND updated_at<now()-interval '5 minutes'");
    }
    for (let i=0;i<10;i++) {
      const {rows:[job]} = await query(`UPDATE society_wa_delivery SET status='sending',updated_at=now()
        WHERE id=(SELECT id FROM society_wa_delivery WHERE status='queued' AND society_id=ANY($1::bigint[])
          ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,[allowed()]);
      if (!job) break;
      const status = await checks.statuses(templates,i===0);
      await dispatch(job,status[job.kind]);
    }
  } finally { running = false; }
}

async function webhook(req,res) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const sender = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!secret || !sender) return res.sendStatus(503);
  const signature = req.get('x-hub-signature-256') || '';
  // These logs say why Meta's calls fail, without printing any secret or message content.
  if (!Buffer.isBuffer(req.body) || !/^sha256=[0-9a-f]{64}$/.test(signature)) {
    console.warn('[whatsapp-webhook] rejected: no valid X-Hub-Signature-256 header');
    return res.sendStatus(403);
  }
  const digest = createHmac('sha256',secret).update(req.body).digest();
  if (!timingSafeEqual(digest,Buffer.from(signature.slice(7),'hex'))) {
    console.warn('[whatsapp-webhook] rejected: signature does not match WHATSAPP_APP_SECRET (copy it from Meta App settings > Basic)');
    return res.sendStatus(403);
  }
  let payload;
  try { payload = JSON.parse(req.body.toString()); } catch { return res.sendStatus(400); }
  if (payload?.object!=='whatsapp_business_account' || !Array.isArray(payload.entry)) return res.sendStatus(400);
  try {
    const {rows:[tables]} = await query(`SELECT to_regclass('tenant_wa_delivery') AS tenant, to_regclass('society_wa_delivery') AS society,
      to_regclass('live_split_wa_delivery') AS live_split`, []);
    for (const entry of payload.entry) for (const change of entry.changes || []) {
      const v = change.value;
      if (change.field==='messages') console.log('[whatsapp-webhook] received', (v?.messages||[]).length, 'message(s),',
        (v?.statuses||[]).length, 'status update(s)', v?.metadata?.phone_number_id===sender ? '' : '- for another phone number ID, ignored');
      if (change.field!=='messages' || v?.metadata?.phone_number_id!==sender) continue;
      // Keep every reply for the owner's inbox. A storage failure must not block opt-outs or statuses.
      await require('./whatsapp-inbox').record(v,tables)
        .catch(err => console.error('[whatsapp-inbox] could not store reply:', err?.message || err));
      for (const m of v.messages || []) {
        if (/^(stop|unsubscribe)$/i.test((m.text?.body||'').trim())) {
          if (tables.society) await query('DELETE FROM society_wa_consent WHERE phone=$1',[m.from]);
          if (tables.tenant) await query('DELETE FROM tenant_wa_consent WHERE phone=$1',[m.from]);
          if (tables.live_split) await require('./live-split-whatsapp').optOut(m.from);
        }
      }
      for (const event of v.statuses || []) {
        if (tables.society) await cloud.statusEvent(event);
        if (tables.tenant) await cloud.statusEvent(event,true);
        if (tables.live_split) await cloud.statusEvent(event,'live_split_wa_delivery');
      }
    }
    return res.sendStatus(200);
  } catch { return res.sendStatus(503); }
}

module.exports = { panel, cycle, webhook, message, phoneOf, schedule };
