// Live Split balance messages through the WhatsApp Cloud API, in either direction:
// "reminder" when the friend owes the sender, "owe" when the sender owes the friend.
// The balance, recipient and limits are always derived on the server. The client never supplies an amount or a full number.
const { randomUUID } = require('node:crypto');
const { query } = require('../db/postgres');
const cloud = require('./whatsapp-cloud');
const checks = require('./whatsapp-templates');
const pgAuth = require('../db/postgres-auth');
const { phoneOf } = require('./society-whatsapp');

const TEMPLATE = 'live_split_payment_reminder';
const OWE_TEMPLATE = 'live_split_i_owe_you';
const templates = { reminder: TEMPLATE, owe: OWE_TEMPLATE };
const KINDS = Object.keys(templates);
// Which message a balance calls for: positive means the friend owes the sender.
const kindOf = amount => amount > 0.004 ? 'reminder' : amount < -0.004 ? 'owe' : null;
const COOLDOWN_MS = 60 * 1000;
const PERIODS = ['day', 'week', 'month', 'year'];

const serverEnabled = () => process.env.WHATSAPP_LIVE_SPLIT === 'true' && cloud.configured();
function invalid(message, statusCode = 400) { throw Object.assign(new Error(message), { statusCode }); }

// Indian mobiles with or without +91/0, or any international number written with a leading +.
function normalizePhone(raw) {
  const text = String(raw || '').trim();
  if (!text || !/^[+\d() -]+$/.test(text)) return '';
  const indian = phoneOf({ phone_number: text });
  if (indian) return indian;
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') && /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

function amountLabel(amount, currency, locale) {
  const digits = Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale || 'en-IN', { style: 'currency', currency: currency || 'INR',
      minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return (currency || 'INR') + ' ' + Number(amount).toFixed(2);
  }
}

const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60) || '-';

// Body variables in {{1}}, {{2}}, ... order, as the approved templates define them.
// WhatsApp Manager does not let a template reuse a variable, so the I owe you template asks for the sender's name three times.
const bodyParams = {
  reminder: row => [row.friendName, row.senderName, row.amountLabel],
  owe: row => [row.friendName, row.amountLabel, row.senderName, row.senderName, row.senderName],
};

function message(row, id) {
  const name = templates[row.kind || 'reminder'];
  if (!name) throw new Error('Unknown Live Split message kind: ' + row.kind);
  return {
    messaging_product: 'whatsapp', to: row.phone, type: 'template', biz_opaque_callback_data: id,
    template: {
      name,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
      // Static text header and static website button: only the body has variables.
      components: [{ type: 'body', parameters: bodyParams[row.kind || 'reminder'](row)
        .map(text => ({ type: 'text', text: clean(text) })) }],
    },
  };
}

let schema;
function ensure() {
  if (!schema) schema = (async () => {
    await pgAuth.ensurePlanLiveSplitNudgeColumns();
    await query(`
      CREATE TABLE IF NOT EXISTS live_split_wa_contacts (
        live_split_friend_id bigint PRIMARY KEY REFERENCES live_split_friends(id) ON DELETE CASCADE,
        user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        phone text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS user_wa_friend_optin (
        user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        phone text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS live_split_wa_delivery (
        id uuid PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        live_split_friend_id bigint REFERENCES live_split_friends(id) ON DELETE SET NULL,
        source text NOT NULL, phone text NOT NULL, amount numeric(12,2) NOT NULL, currency text NOT NULL,
        status text NOT NULL DEFAULT 'sending', wamid text UNIQUE, error_code text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE live_split_wa_delivery ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'reminder';
      CREATE INDEX IF NOT EXISTS live_split_wa_usage ON live_split_wa_delivery(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS live_split_wa_friend ON live_split_wa_delivery(user_id, live_split_friend_id, created_at DESC);
    `);
  })().catch(err => { schema = null; throw err; });
  return schema;
}

// Failed and cancelled attempts are not billed by Meta, so they do not use up the plan.
async function countSent(userId, since, friendId = null) {
  const { rows: [row] } = await query(`SELECT count(*)::int AS used FROM live_split_wa_delivery
    WHERE user_id=$1 AND created_at>=$2 AND status NOT IN ('cancelled','failed')
      AND ($3::bigint IS NULL OR live_split_friend_id=$3)`, [userId, since.toISOString(), friendId]);
  return Number(row?.used || 0);
}

const sameFriendCap = value => Number(value) === -1 ? -1 : Math.max(1, Math.round(Number(value) || 1));

async function planAccess(userId) {
  const deny = message => ({ enabled: false, unlimited: false, limit: 0, period: 'month', same_friend_daily_limit: 1,
    used: 0, remaining: 0, can_use: false, message });
  const { rows: [user] } = await query('SELECT role FROM users WHERE id=$1', [userId]);
  if (!user) return deny('Account not found.');
  if (user.role === 'admin') return { enabled: true, unlimited: true, limit: -1, period: 'month', same_friend_daily_limit: -1,
    used: 0, remaining: -1, can_use: true, message: 'Admin account · unlimited WhatsApp reminders.' };
  const { rows } = await query(`SELECT p.name, p.live_split_wa_enabled, p.live_split_wa_limit, p.live_split_wa_limit_period,
      p.live_split_wa_same_friend_daily_limit
    FROM plans p JOIN plan_pages pp ON pp.plan_id=p.id AND pp.page_key='livesplit'
    LEFT JOIN user_subscriptions s ON s.plan_id=p.id AND s.user_id=$1 AND s.status='active'
      AND (s.end_date IS NULL OR s.end_date>=CURRENT_DATE)
    WHERE (p.is_free=TRUE AND p.is_active=TRUE) OR s.id IS NOT NULL`, [userId]);
  const options = rows.filter(r => r.live_split_wa_enabled && Number(r.live_split_wa_limit) !== 0);
  if (!options.length) return deny('WhatsApp reminders are not included in your current plan.');
  // The most generous plan wins: unlimited, then the highest limit, then the shorter period.
  const score = r => Number(r.live_split_wa_limit) === -1 ? Infinity : Number(r.live_split_wa_limit);
  const best = options.sort((a, b) => score(b) - score(a)
    || PERIODS.indexOf(a.live_split_wa_limit_period) - PERIODS.indexOf(b.live_split_wa_limit_period))[0];
  const period = PERIODS.includes(best.live_split_wa_limit_period) ? best.live_split_wa_limit_period : 'month';
  const limit = Number(best.live_split_wa_limit);
  const base = { enabled: true, limit, period, same_friend_daily_limit: sameFriendCap(best.live_split_wa_same_friend_daily_limit),
    plan_name: best.name || null };
  if (limit === -1) return { ...base, unlimited: true, used: 0, remaining: -1, can_use: true,
    message: 'Unlimited WhatsApp reminders on your ' + (best.name || 'plan') + '.' };
  const used = await countSent(userId, pgAuth.usageRangeStart(period));
  const remaining = Math.max(0, limit - used);
  return { ...base, unlimited: false, used, remaining, can_use: remaining > 0,
    message: remaining > 0
      ? remaining + ' WhatsApp reminder' + (remaining === 1 ? '' : 's') + ' left this ' + period + '.'
      : 'You have used all ' + limit + ' WhatsApp reminders for this ' + period + '.' };
}

async function friendState(userId, friendId) {
  const { rows: [f] } = await query(`SELECT f.id, f.name, f.linked_user_id, u.display_name AS linked_name, u.mobile AS linked_mobile,
      o.phone AS optin_phone, c.phone AS contact_phone
    FROM live_split_friends f
    LEFT JOIN users u ON u.id=f.linked_user_id AND u.deleted_at IS NULL AND u.is_active
    LEFT JOIN user_wa_friend_optin o ON o.user_id=u.id
    LEFT JOIN live_split_wa_contacts c ON c.live_split_friend_id=f.id AND c.user_id=f.user_id
    WHERE f.user_id=$1 AND f.id=$2 AND f.deleted_at IS NULL AND f.is_active`, [userId, friendId]);
  if (!f) invalid('Live Split friend not found.', 404);
  const linkedId = Number(f.linked_user_id || 0);
  if (linkedId && linkedId === Number(userId)) invalid('You cannot remind yourself.');
  const linkedPhone = linkedId ? normalizePhone(f.linked_mobile) : '';
  // A linked user's own number is used only while it still matches the number they opted in with.
  const linkedReady = !!linkedPhone && linkedPhone === f.optin_phone;
  const recipient = linkedReady ? { source: 'linked', phone: linkedPhone }
    : f.contact_phone ? { source: 'contact', phone: f.contact_phone } : null;
  return { ...f, linkedId, linkedReady, recipient, friendName: (linkedId && f.linked_name) || f.name };
}

// Balances are per currency, matching the currency the sender is viewing in Live Split.
async function balanceFor(userId, friend, requestedCurrency) {
  const { getLiveSplitBalanceSummaryForUser } = require('./live-split-summary');
  const { user, rows, currency: scoped } = await getLiveSplitBalanceSummaryForUser(userId,
    { currency: String(requestedCurrency || '') });
  // The summary merges a linked friend into one row keyed by their account.
  const row = (friend.linkedId && rows.find(r => Number(r.linked_user_id) === friend.linkedId))
    || rows.find(r => Number(r.friend_id) === Number(friend.id));
  const amount = Math.round(Number(row?.amount || 0) * 100) / 100;
  const currency = String(scoped || user?.currency_code || 'INR').toUpperCase();
  return { amount, currency, label: amountLabel(Math.abs(amount), currency, user?.locale_code),
    senderName: String(user?.display_name || user?.username || 'Your friend').trim() };
}

function blockerFor({ templateStatus, access, balance, friend, sameFriendUsed, last }) {
  const kind = kindOf(balance.amount);
  // A settled balance still shows the reminder template, so the order of checks matches the other direction.
  const template = templateStatus[kind || 'reminder'];
  if (!template?.approved) return template?.tone === 'blocked'
    ? 'Template ' + String(template.label || 'unavailable').toLowerCase() + '. Fix it in WhatsApp Manager.'
    : 'Waiting for Meta to approve the template. Sending turns on automatically.';
  if (!access.can_use) return access.message;
  if (!kind) return 'You and ' + friend.friendName + ' are settled up in ' + balance.currency + '. There is nothing to send.';
  if (!friend.recipient) return friend.linkedId
    ? 'Add their WhatsApp number with their consent, or ask them to allow friend reminders in their profile.'
    : 'Add their WhatsApp number with their consent.';
  const cap = access.same_friend_daily_limit;
  if (cap !== -1 && sameFriendUsed >= cap) return 'You can message the same friend ' + cap + ' time' + (cap === 1 ? '' : 's') + ' per day on your plan.';
  if (last?.status === 'sending') return 'Sending now. Refresh for the result.';
  if (last && Date.now() - new Date(last.created_at).getTime() < COOLDOWN_MS) return 'Wait a minute before sending again.';
  return '';
}

async function panel(userId, friendIdRaw, action = null, currency = '') {
  const friendId = Number(friendIdRaw);
  if (!(friendId > 0)) invalid('Valid friend id is required.');
  if (!serverEnabled()) return { available: false, reason: 'WhatsApp reminders are not enabled on this server yet.' };
  await ensure();
  await query(`UPDATE live_split_wa_delivery SET status='unknown', updated_at=now()
    WHERE user_id=$1 AND status='sending' AND updated_at<now()-interval '5 minutes'`, [userId]);
  let friend = await friendState(userId, friendId);
  let sent = null;

  if (action?.type === 'contact') {
    if (action.remove === true) {
      await query('DELETE FROM live_split_wa_contacts WHERE live_split_friend_id=$1 AND user_id=$2', [friendId, userId]);
    } else {
      const phone = normalizePhone(action.phone);
      if (!phone) invalid('Enter a valid mobile number. Add + and the country code for numbers outside India.');
      if (action.consent !== true) invalid('Confirm that your friend agreed to receive WhatsApp messages from you.');
      await query(`INSERT INTO live_split_wa_contacts(live_split_friend_id,user_id,phone) VALUES ($1,$2,$3)
        ON CONFLICT(live_split_friend_id) DO UPDATE SET phone=$3, user_id=$2, granted_at=now()`, [friendId, userId, phone]);
    }
    friend = await friendState(userId, friendId);
  } else if (action && action.type !== 'send') invalid('Unknown WhatsApp action.');
  if (action?.type === 'send' && action.kind != null && !KINDS.includes(action.kind)) invalid('Unknown WhatsApp message type.');

  const sending = action?.type === 'send';
  const [templateStatus, access, balance] = await Promise.all([
    checks.statuses(templates, !action || sending), planAccess(userId), balanceFor(userId, friend, currency)]);
  const kind = kindOf(balance.amount);
  const historyFor = async () => (await query(`SELECT id, kind, status, error_code, amount, currency, source, created_at, updated_at
    FROM live_split_wa_delivery WHERE user_id=$1 AND live_split_friend_id=$2 ORDER BY created_at DESC LIMIT 10`,
    [userId, friendId])).rows;
  let history = await historyFor();
  const sameFriendUsed = await countSent(userId, pgAuth.usageRangeStart('day'), friendId);
  const blocker = blockerFor({ templateStatus, access, balance, friend, sameFriendUsed, last: history[0] });

  if (sending) {
    if (blocker) invalid(blocker);
    // The sender confirmed a specific amount. Refuse if the ledger moved since the dialog opened.
    // The amount is signed, so a balance that flipped direction is refused too.
    if (Math.abs(Number(action.amount) - balance.amount) > 0.004 || String(action.currency || '').toUpperCase() !== balance.currency
      || (action.kind != null && action.kind !== kind))
      invalid('The balance changed. Refresh before sending.');
    const id = randomUUID();
    const inserted = await query(`INSERT INTO live_split_wa_delivery (id,user_id,live_split_friend_id,source,phone,amount,currency,kind)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE NOT EXISTS (SELECT 1 FROM live_split_wa_delivery WHERE user_id=$2
        AND live_split_friend_id=$3 AND status<>'cancelled' AND created_at>now()-interval '60 seconds') RETURNING id`,
      [id, userId, friendId, friend.recipient.source, friend.recipient.phone, Math.abs(balance.amount), balance.currency, kind]);
    if (!inserted.rows.length) invalid('Wait a minute before sending again.');
    const update = (status, wamid = null, error = null) => query(`UPDATE live_split_wa_delivery
      SET status=$2, wamid=$3, error_code=$4, updated_at=now() WHERE id=$1 AND status='sending'`, [id, status, wamid, error]);
    await cloud.send(message({ kind, phone: friend.recipient.phone, friendName: friend.friendName,
      senderName: balance.senderName, amountLabel: balance.label }, id), update);
    history = await historyFor();
    sent = history.find(h => h.id === id) || null;
  }

  const fresh = sending ? await planAccess(userId) : access;
  const freshUsed = sending ? await countSent(userId, pgAuth.usageRangeStart('day'), friendId) : sameFriendUsed;
  return {
    available: true, templateStatus, access: fresh, sent, kind, template: templateStatus[kind || 'reminder'] || null,
    friend: { id: friendId, name: friend.friendName, linked: !!friend.linkedId },
    balance: { amount: balance.amount, currency: balance.currency, label: balance.label,
      owes_you: kind === 'reminder', you_owe: kind === 'owe' },
    recipient: friend.recipient ? { source: friend.recipient.source,
      suffix: friend.recipient.source === 'contact' ? friend.recipient.phone.slice(-4) : '' } : null,
    contact: friend.contact_phone ? { suffix: friend.contact_phone.slice(-4) } : null,
    linked_opted_in: friend.linkedReady,
    same_friend_used_today: freshUsed,
    blocker: sending ? blockerFor({ templateStatus, access: fresh, balance, friend, sameFriendUsed: freshUsed, last: history[0] }) : blocker,
    history: history.map(h => ({ ...h, amount: Number(h.amount) })),
  };
}

// Whether to offer the Cloud API option at all, and the signed-in user's own opt-in for receiving reminders.
async function status(userId) {
  if (!serverEnabled()) return { server: false, available: false };
  await ensure();
  const [{ rows: [row] }, access, { rows: latest }] = await Promise.all([
    query(`SELECT u.mobile, o.phone AS optin_phone FROM users u LEFT JOIN user_wa_friend_optin o ON o.user_id=u.id WHERE u.id=$1`, [userId]),
    planAccess(userId),
    // The latest message to each friend, so the friend list can show whether it was read.
    query(`SELECT DISTINCT ON (live_split_friend_id) live_split_friend_id AS friend_id, kind, status, created_at, updated_at
      FROM live_split_wa_delivery WHERE user_id=$1 AND live_split_friend_id IS NOT NULL AND status<>'cancelled'
      ORDER BY live_split_friend_id, created_at DESC`, [userId]),
  ]);
  const phone = normalizePhone(row?.mobile);
  return {
    server: true, available: access.enabled, access,
    last_by_friend: Object.fromEntries(latest.map(r => [String(r.friend_id),
      { kind: r.kind, status: r.status, created_at: r.created_at, updated_at: r.updated_at }])),
    optin: { opted_in: !!phone && phone === row?.optin_phone, mobile_valid: !!phone, mobile_suffix: phone.slice(-4),
      mobile_changed: !!row?.optin_phone && phone !== row.optin_phone },
  };
}

async function setOptIn(userId, enabled) {
  if (typeof enabled !== 'boolean') invalid('Choose whether to allow friend reminders.');
  if (!serverEnabled()) invalid('WhatsApp reminders are not enabled on this server yet.');
  await ensure();
  if (!enabled) await query('DELETE FROM user_wa_friend_optin WHERE user_id=$1', [userId]);
  else {
    const { rows: [user] } = await query('SELECT mobile FROM users WHERE id=$1', [userId]);
    const phone = normalizePhone(user?.mobile);
    if (!phone) invalid('Add a valid mobile number to your profile first.');
    await query(`INSERT INTO user_wa_friend_optin(user_id,phone) VALUES ($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET phone=$2, granted_at=now()`, [userId, phone]);
  }
  return status(userId);
}

// STOP or UNSUBSCRIBE from this number clears both kinds of Live Split consent.
async function optOut(phone) {
  await query('DELETE FROM live_split_wa_contacts WHERE phone=$1', [phone]);
  await query('DELETE FROM user_wa_friend_optin WHERE phone=$1', [phone]);
}

module.exports = { panel, status, setOptIn, optOut, message, normalizePhone, amountLabel, kindOf, TEMPLATE, OWE_TEMPLATE };
