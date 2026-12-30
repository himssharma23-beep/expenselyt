'use strict';

// Stores replies that people send to the WhatsApp Cloud API number and shows them to the
// society or building owner, or the Live Split user, who messaged them.
//
// A reply belongs to the business message it answers: the one quoted in it (context.id), or
// else the latest template we sent to that phone in the last 30 days. Replies that match
// nothing are stored without an owner and are not shown anywhere.

const { query } = require('../db/postgres');
const cloud = require('./whatsapp-cloud');

const MATCH_DAYS = 30;
const SHOW_DAYS = 90;
const MAX_BODY = 4096;

let schema;
function ensure() {
  if (!schema) schema = query(`
    CREATE TABLE IF NOT EXISTS wa_inbound (
      id bigserial PRIMARY KEY,
      wamid text NOT NULL UNIQUE,
      phone text NOT NULL,
      profile_name text,
      kind text,
      scope_id bigint,
      party_id bigint,
      msg_type text NOT NULL,
      body text NOT NULL DEFAULT '',
      context_wamid text,
      sent_at timestamptz NOT NULL,
      received_at timestamptz NOT NULL DEFAULT now(),
      read_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS wa_inbound_scope ON wa_inbound(kind, scope_id, sent_at DESC);
  `).catch((err) => { schema = null; throw err; });
  return schema;
}

const MEDIA_LABELS = {
  image: 'Photo', video: 'Video', audio: 'Voice message', voice: 'Voice message', document: 'Document',
  sticker: 'Sticker', location: 'Location', contacts: 'Contact card',
};

// Plain text for any kind of incoming message.
function textOf(m) {
  const type = String(m?.type || 'unknown');
  let text = '';
  if (type === 'text') text = m.text?.body;
  else if (type === 'button') text = m.button?.text || m.button?.payload;
  else if (type === 'interactive') text = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title;
  else if (type === 'reaction') text = m.reaction?.emoji ? 'Reacted ' + m.reaction.emoji : 'Removed a reaction';
  else if (MEDIA_LABELS[type]) {
    const caption = m[type]?.caption || m[type]?.filename || (type === 'location' ? m.location?.name || m.location?.address : '');
    text = '[' + MEDIA_LABELS[type] + ']' + (caption ? ' ' + caption : '');
  } else text = '[Unsupported message]';
  return String(text || '').slice(0, MAX_BODY);
}

async function attribute(phone, contextId, tables) {
  const sources = [];
  if (tables.society) sources.push(`SELECT 'society' kind, society_id scope_id, member_id party_id, wamid, created_at FROM society_wa_delivery`);
  if (tables.tenant) sources.push(`SELECT 'tenant' kind, building_id scope_id, tenant_id party_id, wamid, created_at FROM tenant_wa_delivery`);
  if (tables.live_split) sources.push(`SELECT 'live_split' kind, user_id scope_id, live_split_friend_id party_id, wamid, created_at FROM live_split_wa_delivery`);
  if (!sources.length) return null;
  const all = sources.map((sql) => `(${sql} WHERE phone=$1 AND wamid IS NOT NULL)`).join(' UNION ALL ');
  if (contextId) {
    const { rows: [hit] } = await query(`SELECT * FROM (${all}) d WHERE wamid=$2 LIMIT 1`, [phone, contextId]);
    if (hit) return hit;
  }
  const { rows: [latest] } = await query(`SELECT * FROM (${all}) d
    WHERE created_at > now() - ($2 || ' days')::interval ORDER BY created_at DESC LIMIT 1`, [phone, String(MATCH_DAYS)]);
  return latest || null;
}

// value: one webhook change value with field 'messages'. tables: which delivery tables exist.
async function record(value, tables) {
  const messages = Array.isArray(value?.messages) ? value.messages : [];
  if (!messages.length) return 0;
  await ensure();
  const names = new Map((value.contacts || []).map((c) => [String(c.wa_id || ''), String(c.profile?.name || '').slice(0, 120)]));
  let saved = 0;
  for (const m of messages) {
    const phone = String(m?.from || '').replace(/\D/g, '');
    if (!m?.id || !phone) continue;
    const contextId = m.context?.id || (m.type === 'reaction' ? m.reaction?.message_id : null) || null;
    const owner = await attribute(phone, contextId, tables);
    const seconds = Number(m.timestamp);
    const sentAt = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
    const result = await query(`INSERT INTO wa_inbound
      (wamid, phone, profile_name, kind, scope_id, party_id, msg_type, body, context_wamid, sent_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (wamid) DO NOTHING`,
      [m.id, phone, names.get(phone) || null, owner?.kind || null, owner?.scope_id || null, owner?.party_id || null,
        String(m.type || 'unknown').slice(0, 40), textOf(m), contextId, sentAt]);
    saved += result.rowCount || 0;
  }
  return saved;
}

function invalid(text) { throw Object.assign(new Error(text), { statusCode: 400 }); }

const PORTALS = {
  society: {
    owned: 'SELECT id FROM societies WHERE id=$1 AND user_id=$2',
    notFound: 'Society not found.',
    deliveries: `SELECT d.member_id party_id, d.kind, d.month_key, d.amount, NULL::text currency, d.status, d.created_at, d.updated_at
      FROM society_wa_delivery d WHERE d.society_id=$1 AND d.wamid IS NOT NULL
        AND d.created_at > now() - ($2 || ' days')::interval`,
    parties: `SELECT id, member_name AS name, unit_label AS label FROM society_members WHERE society_id=$1 AND id = ANY($2::bigint[])`,
    table: 'society_wa_delivery',
    enabled: (scope) => idListed('WHATSAPP_SOCIETY_IDS', scope),
    labels: { reminder: 'Maintenance reminder', receipt: 'Payment receipt' },
  },
  tenant: {
    owned: 'SELECT id FROM tenant_buildings WHERE id=$1 AND user_id=$2',
    notFound: 'Building not found.',
    deliveries: `SELECT d.tenant_id party_id, d.kind, d.month_key, d.amount, NULL::text currency, d.status, d.created_at, d.updated_at
      FROM tenant_wa_delivery d WHERE d.building_id=$1 AND d.wamid IS NOT NULL
        AND d.created_at > now() - ($2 || ' days')::interval`,
    parties: `SELECT t.id, t.tenant_name AS name, r.room_label AS label FROM tenant_records t
      LEFT JOIN tenant_rooms r ON r.id = t.room_id WHERE t.building_id=$1 AND t.id = ANY($2::bigint[])`,
    table: 'tenant_wa_delivery',
    enabled: (scope) => idListed('WHATSAPP_BUILDING_IDS', scope),
    labels: { invoice: 'Invoice PDF', receipt: 'Payment receipt', reminder: 'Balance reminder' },
  },
  // Live Split: the scope is the signed-in user. Friends who were messaged show up even without a reply.
  // A linked friend's own number is never shown, so only a number the user saved is returned.
  live_split: {
    owned: 'SELECT 1 WHERE $1::bigint = $2::bigint',
    notFound: 'Not found.',
    deliveries: `SELECT d.live_split_friend_id party_id, d.kind, NULL::text month_key, d.amount, d.currency, d.status, d.created_at, d.updated_at
      FROM live_split_wa_delivery d WHERE d.user_id=$1 AND d.wamid IS NOT NULL AND d.live_split_friend_id IS NOT NULL
        AND d.created_at > now() - ($2 || ' days')::interval`,
    parties: `SELECT f.id, COALESCE(NULLIF(u.display_name, ''), f.name) AS name, '' AS label, c.phone AS reply_phone
      FROM live_split_friends f
      LEFT JOIN users u ON u.id = f.linked_user_id
      LEFT JOIN live_split_wa_contacts c ON c.live_split_friend_id = f.id AND c.user_id = f.user_id
      WHERE f.user_id=$1 AND f.id = ANY($2::bigint[])`,
    table: 'live_split_wa_delivery',
    allThreads: true,
    hidePhones: true,
    enabled: () => process.env.WHATSAPP_LIVE_SPLIT === 'true',
    labels: { reminder: 'Balance reminder', owe: 'I owe you message' },
  },
};

function idListed(key, scope) {
  return String(process.env[key] || '').split(',').map((v) => v.trim()).includes(String(scope));
}

async function tableExists(name) {
  const { rows: [row] } = await query('SELECT to_regclass($1) AS t', [name]);
  return !!row?.t;
}

// portal: 'society' | 'tenant' | 'live_split'. scopeId: society id, building id, or the user's own id.
// action: { type: 'read' } or null.
async function inbox(portal, userId, scopeId, { action = null, countOnly = false } = {}) {
  const config = PORTALS[portal];
  if (!config) invalid('Unknown inbox.');
  const scope = Number(scopeId);
  if (!Number.isInteger(scope) || scope <= 0) invalid(config.notFound);
  if (!(await query(config.owned, [scope, userId])).rows.length) invalid(config.notFound);
  await ensure();
  if (action) {
    if (action.type !== 'read') invalid('Unknown inbox action.');
    await query('UPDATE wa_inbound SET read_at=now() WHERE kind=$1 AND scope_id=$2 AND read_at IS NULL', [portal, scope]);
  }
  const { rows: [counts] } = await query(`SELECT count(*) FILTER (WHERE read_at IS NULL)::int unread, count(*)::int total
    FROM wa_inbound WHERE kind=$1 AND scope_id=$2 AND sent_at > now() - ($3 || ' days')::interval`,
  [portal, scope, String(SHOW_DAYS)]);
  const enabled = cloud.configured() && config.enabled(scope);
  if (countOnly) return { enabled, unread: counts.unread, total: counts.total };

  const { rows: incoming } = await query(`SELECT id, party_id, phone, profile_name, msg_type, body, sent_at, read_at
    FROM wa_inbound WHERE kind=$1 AND scope_id=$2 AND sent_at > now() - ($3 || ' days')::interval
    ORDER BY sent_at DESC LIMIT 300`, [portal, scope, String(SHOW_DAYS)]);
  const outgoing = (await tableExists(config.table))
    ? (await query(config.deliveries, [scope, String(SHOW_DAYS)])).rows : [];
  const partyIds = [...new Set([...incoming, ...(config.allThreads ? outgoing : [])]
    .map((m) => m.party_id).filter(Boolean).map(String))];
  const parties = partyIds.length
    ? new Map((await query(config.parties, [scope, partyIds])).rows.map((p) => [String(p.id), p])) : new Map();

  const threads = new Map();
  const threadFor = (partyId, phone, profileName, at) => {
    const key = String(partyId || 'phone:' + phone);
    if (!threads.has(key)) {
      const party = parties.get(String(partyId));
      threads.set(key, {
        party_id: partyId ? Number(partyId) : null,
        name: party?.name || profileName || 'Unknown sender',
        label: party?.label || '',
        phone: config.hidePhones ? (party?.reply_phone || '') : phone,
        unread: 0,
        last_at: at,
        messages: [],
      });
    }
    return threads.get(key);
  };
  for (const m of incoming) {
    const thread = threadFor(m.party_id, m.phone, m.profile_name, m.sent_at);
    if (!m.read_at) thread.unread += 1;
    thread.messages.push({ id: Number(m.id), dir: 'in', type: m.msg_type, text: m.body, at: m.sent_at, unread: !m.read_at });
  }
  if (config.allThreads) {
    for (const d of outgoing) {
      const thread = threadFor(d.party_id, '', '', d.created_at);
      if (new Date(d.created_at) > new Date(thread.last_at)) thread.last_at = d.created_at;
    }
  }
  for (const thread of threads.values()) {
    const replies = thread.messages.filter((m) => m.dir === 'in');
    const oldest = replies[replies.length - 1]?.at;
    for (const d of outgoing) {
      if (String(d.party_id) !== String(thread.party_id)) continue;
      if (!config.allThreads && oldest && new Date(d.created_at) < new Date(new Date(oldest).getTime() - MATCH_DAYS * 86400000)) continue;
      thread.messages.push({
        dir: 'out', type: d.kind, text: config.labels[d.kind] || d.kind,
        month: d.month_key, amount: Number(d.amount), currency: d.currency || null,
        status: d.status, at: d.created_at, status_at: d.updated_at,
      });
    }
    thread.messages.sort((a, b) => new Date(a.at) - new Date(b.at));
    const lastOut = [...thread.messages].reverse().find((m) => m.dir === 'out');
    thread.last_status = lastOut ? lastOut.status : null;
  }
  return {
    enabled,
    unread: counts.unread,
    total: counts.total,
    days: SHOW_DAYS,
    threads: [...threads.values()].sort((a, b) => (b.unread > 0) - (a.unread > 0) || new Date(b.last_at) - new Date(a.last_at)),
  };
}

module.exports = { ensure, record, inbox, textOf, MATCH_DAYS, SHOW_DAYS };
