// Read only the configured business account. Never follow a paging URL carrying credentials.
const labels = {
  APPROVED:'Approved', PENDING:'In review', IN_REVIEW:'In review', REJECTED:'Rejected',
  PAUSED:'Paused', DISABLED:'Disabled', IN_APPEAL:'In appeal', PENDING_DELETION:'Pending deletion',
  NOT_FOUND:'Not found', UNAVAILABLE:'Unable to verify',
};
const reviewing = new Set(['PENDING','IN_REVIEW','IN_APPEAL','UNAVAILABLE']);

async function catalog(account,version,token) {
  const entries = [];
  const params = new URLSearchParams({fields:'name,language,status,rejected_reason',limit:'100'});
  const signal = AbortSignal.timeout(9000);
  try {
    for (let page=0;page<10;page++) {
      const url = 'https://graph.facebook.com/'+version+'/'+account+'/message_templates?'+params;
      const res = await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token},redirect:'error',signal});
      const body = await res.json();
      if (!res.ok || !Array.isArray(body?.data)) {
        const code = Number(body?.error?.code || res.status);
        const hint = code===190 ? 'Check the server access token.' :
          'Check the business account ID and whatsapp_business_management access.';
        return {error:'Meta '+code+'. '+hint};
      }
      entries.push(...body.data);
      if (!body.paging?.next) return {entries};
      if (!body.paging.cursors?.after) break;
      params.set('after',body.paging.cursors.after);
    }
    return {error:'Incomplete template list. Check WhatsApp Manager.'};
  } catch {
    return {error:'Could not reach Meta. Refresh to try again.'};
  }
}

let cache;
async function statuses(names, fresh=false) {
  const account=process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const version=process.env.WHATSAPP_GRAPH_VERSION || 'v25.0';
  const token=process.env.WHATSAPP_ACCESS_TOKEN;
  const language=process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en';
  let result;
  if (!/^\d+$/.test(account||'')) result={error:'Set WHATSAPP_BUSINESS_ACCOUNT_ID on the server.'};
  else if (!token || !/^v\d+\.\d+$/.test(version)) result={error:'Check the access token and Graph API version.'};
  else {
    if (!cache || cache.account!==account || cache.token!==token || cache.version!==version ||
        (!cache.pending && (fresh || Date.now()>=cache.until))) {
      const next={account,token,version,pending:true};
      next.promise=catalog(account,version,token).then(data=>{
        next.pending=false;
        next.until=Date.now()+(data.error?15000:60000);
        return data;
      });
      cache=next;
    }
    result=await cache.promise;
  }
  return Object.fromEntries(Object.entries(names).map(([kind,name])=>{
    const variants=result.entries?.filter(t=>t?.name===name) || [];
    const item=variants.find(t=>t.language===language);
    const status=result.error?'UNAVAILABLE':!item?'NOT_FOUND':item.status || 'UNAVAILABLE';
    let reason=result.error || '';
    if (status==='NOT_FOUND') reason=variants.length
      ? 'Available languages: '+variants.map(t=>t.language).join(', ')
      : 'Check the template name and messaging account.';
    if (status==='REJECTED') reason=item.rejected_reason && item.rejected_reason!=='NONE'
      ? String(item.rejected_reason).replaceAll('_',' ') : 'See WhatsApp Manager for review details.';
    // ready = can send, review = may become sendable without changes, blocked = needs action in WhatsApp Manager.
    const tone=status==='APPROVED'?'ready':reviewing.has(status)?'review':'blocked';
    return [kind,{name,language,status,label:labels[status] || String(status).replaceAll('_',' '),
      approved:status==='APPROVED',tone,reason}];
  }));
}

function requireApproval(info) {
  if (!info?.approved) throw Object.assign(new Error(info
    ? info.name+' ('+info.language+') · '+info.label+'. '+(info.reason || 'Sending is disabled until Meta approves it.')
    : 'Unknown WhatsApp template.'),{statusCode:400});
}

module.exports={statuses,requireApproval};
