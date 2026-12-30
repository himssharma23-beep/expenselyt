const db = require('../db/postgres');

function missingSettings() {
  const missing = [];
  if (process.env.WHATSAPP_ENABLED !== 'true') missing.push('WHATSAPP_ENABLED');
  if (!/^\d+$/.test(process.env.WHATSAPP_PHONE_NUMBER_ID || '')) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  if (!process.env.WHATSAPP_ACCESS_TOKEN?.trim()) missing.push('WHATSAPP_ACCESS_TOKEN');
  if (!process.env.WHATSAPP_APP_SECRET?.trim()) missing.push('WHATSAPP_APP_SECRET');
  return missing;
}

function configured() { return missingSettings().length === 0; }

async function request(endpoint, body) {
  const version = process.env.WHATSAPP_GRAPH_VERSION || 'v25.0';
  if (!configured() || !/^v\d+\.\d+$/.test(version)) return {error:'configuration'};
  const url = 'https://graph.facebook.com/' + version + '/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/' + endpoint;
  const headers = {Authorization:'Bearer '+process.env.WHATSAPP_ACCESS_TOKEN};
  if (endpoint==='messages') headers['Content-Type']='application/json';
  try {
    const response = await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers,body});
    const data = await response.json();
    if (!response.ok) return {error:String(data?.error?.code || response.status),unknown:response.status>=500};
    return {id:endpoint==='messages' ? data?.messages?.[0]?.id : data?.id};
  } catch { return {unknown:true}; }
}

async function uploadPdf(bytes, filename) {
  const form = new FormData();
  form.append('messaging_product','whatsapp');
  form.append('type','application/pdf');
  form.append('file',new Blob([bytes],{type:'application/pdf'}),filename);
  return request('media',form);
}

async function send(payload, update) {
  const {id,error,unknown} = await request('messages',JSON.stringify(payload));
  if (id) return update('accepted',id);
  return update(unknown || !error ? 'unknown' : 'failed',null,error);
}

const deliveryTables = ['society_wa_delivery','tenant_wa_delivery','live_split_wa_delivery'];

// target: true for tenants (older callers) or one of deliveryTables.
async function statusEvent(event, target=false) {
  const rank = ['sent','delivered','read'].indexOf(event.status);
  if (!event.id || (rank<0 && event.status!=='failed')) return;
  const prior = ['sending','unknown','accepted', ...['sent','delivered'].slice(0,rank<0?1:rank)];
  const table = typeof target==='string' ? target : target ? 'tenant_wa_delivery' : 'society_wa_delivery';
  if (!deliveryTables.includes(table)) throw new Error('Unknown WhatsApp delivery table');
  await db.query(`UPDATE ${table} SET status=$1,wamid=$2,error_code=$3,updated_at=now()
    WHERE (wamid=$2 OR (wamid IS NULL AND id::text=$4)) AND status=ANY($5::text[])`,
    [event.status,event.id,event.errors?.[0]?.code || null,event.biz_opaque_callback_data || null,prior]);
}

module.exports = { configured, missingSettings, send, uploadPdf, statusEvent };
