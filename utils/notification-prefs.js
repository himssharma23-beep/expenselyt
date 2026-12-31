'use strict';

// Notification kinds the user can switch on/off for push. Every notification is
// still stored in the in-app list; these only decide whether the phone is alerted.
const CATEGORY_KEYS = ['daily', 'livesplit', 'due', 'recurring', 'summary'];

// Daily reminder is new, so it is opt-in. Everything else keeps today's behaviour (on).
const DEFAULT_TYPE_PREFS = { daily: false, livesplit: true, due: true, recurring: true, summary: true };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function categoryOfType(type) {
  const t = String(type || '').trim().toLowerCase();
  if (!t) return 'other';
  if (t === 'daily_expense_reminder') return 'daily';
  if (t.startsWith('live_split')) return 'livesplit';
  if (t === 'emi_due_reminder' || t === 'credit_due_reminder' || t === 'credit_cycle_closed' || t === 'fixed_deposit_reminder') return 'due';
  if (t === 'recurring_payment_reminder' || t === 'trip_packing_reminder') return 'recurring';
  if (/_monthly$|_monthly_|monthly_summary|_last_month$|_monthly_total$/.test(t)) return 'summary';
  return 'other';
}

function cleanTime(value, fallback) {
  const v = String(value || '').trim();
  return TIME_RE.test(v) ? v : fallback;
}

function cleanTimeZone(value) {
  const tz = String(value || '').trim();
  if (!tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch (_err) {
    return null;
  }
}

function normalizeTypePrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const key of CATEGORY_KEYS) {
    out[key] = typeof src[key] === 'boolean' ? src[key] : DEFAULT_TYPE_PREFS[key];
  }
  return out;
}

// Local wall-clock parts for a time zone (falls back to the server's zone).
function localParts(now = new Date(), timeZone = null) {
  const opts = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  if (timeZone) opts.timeZone = timeZone;
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', opts).formatToParts(now);
  } catch (_err) {
    delete opts.timeZone;
    parts = new Intl.DateTimeFormat('en-CA', opts).formatToParts(now);
  }
  const get = (k) => (parts.find((p) => p.type === k) || {}).value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${hour}:${get('minute')}` };
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

// True when `time` falls inside [from, to). Handles windows that cross midnight.
function inWindow(time, from, to) {
  const t = toMinutes(time);
  const a = toMinutes(from);
  const b = toMinutes(to);
  if (a === b) return false;
  return a < b ? (t >= a && t < b) : (t >= a || t < b);
}

function isQuietNow(prefs, now = new Date()) {
  if (!prefs || !prefs.quiet_enabled) return false;
  const { time } = localParts(now, prefs.time_zone || null);
  return inWindow(time, prefs.quiet_from || '23:00', prefs.quiet_to || '07:00');
}

function shouldPushNotification(prefs, type, now = new Date()) {
  if (!prefs || prefs.push_enabled === false) return false;
  const category = categoryOfType(type);
  if (category !== 'other') {
    const typePrefs = normalizeTypePrefs(prefs.type_prefs);
    if (typePrefs[category] === false) return false;
  }
  if (isQuietNow(prefs, now)) return false;
  return true;
}

module.exports = {
  CATEGORY_KEYS,
  DEFAULT_TYPE_PREFS,
  categoryOfType,
  cleanTime,
  cleanTimeZone,
  normalizeTypePrefs,
  localParts,
  inWindow,
  isQuietNow,
  shouldPushNotification,
};
