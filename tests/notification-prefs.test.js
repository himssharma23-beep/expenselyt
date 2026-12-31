const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../utils/notification-prefs');
const { runDailyExpenseReminders, addMinutes } = require('../utils/daily-expense-reminders');
const UI = require('../public/js/notifications-ui.js');

test('types map to the same categories on server and page', () => {
  const cases = {
    daily_expense_reminder: 'daily', live_split_nudge: 'livesplit', live_split_monthly_summary: 'livesplit',
    emi_due_reminder: 'due', credit_cycle_closed: 'due', fixed_deposit_reminder: 'due',
    recurring_payment_reminder: 'recurring', trip_packing_reminder: 'recurring',
    expenses_last_month: 'summary', bank_update_monthly: 'summary', tracker_monthly_total: 'summary', recurring_applied_monthly: 'summary',
    admin_broadcast: 'other', society_payment_request: 'other', '': 'other',
  };
  for (const [type, cat] of Object.entries(cases)) {
    assert.equal(P.categoryOfType(type), cat, type);
    assert.equal(UI.categoryOf(type), cat, `ui ${type}`);
  }
});

test('defaults keep old behaviour and make the daily reminder opt-in', () => {
  assert.deepEqual(P.normalizeTypePrefs({}), { daily: false, livesplit: true, due: true, recurring: true, summary: true });
  assert.deepEqual(P.normalizeTypePrefs({ due: false, junk: 1 }).due, false);
  assert.deepEqual(UI.normPrefs({}).type_prefs, P.normalizeTypePrefs({}));
});

test('quiet hours window crosses midnight', () => {
  assert.equal(P.inWindow('23:30', '23:00', '07:00'), true);
  assert.equal(P.inWindow('06:59', '23:00', '07:00'), true);
  assert.equal(P.inWindow('07:00', '23:00', '07:00'), false);
  assert.equal(P.inWindow('12:00', '09:00', '17:00'), true);
  assert.equal(P.inWindow('12:00', '09:00', '09:00'), false);
});

test('shouldPushNotification respects push, kind and quiet hours in the user zone', () => {
  const noon = new Date('2026-12-30T06:30:00Z'); // 12:00 in Asia/Kolkata
  const base = { push_enabled: true, type_prefs: {}, quiet_enabled: false, time_zone: 'Asia/Kolkata' };
  assert.equal(P.shouldPushNotification(base, 'emi_due_reminder', noon), true);
  assert.equal(P.shouldPushNotification({ ...base, push_enabled: false }, 'emi_due_reminder', noon), false);
  assert.equal(P.shouldPushNotification({ ...base, type_prefs: { due: false } }, 'emi_due_reminder', noon), false);
  assert.equal(P.shouldPushNotification({ ...base, type_prefs: { due: false } }, 'admin_broadcast', noon), true);
  assert.equal(P.shouldPushNotification(base, 'daily_expense_reminder', noon), false, 'daily is opt-in');
  const quiet = { ...base, quiet_enabled: true, quiet_from: '11:00', quiet_to: '13:00' };
  assert.equal(P.shouldPushNotification(quiet, 'emi_due_reminder', noon), false);
  assert.equal(P.shouldPushNotification({ ...quiet, time_zone: 'UTC' }, 'emi_due_reminder', noon), true);
});

test('cleanTimeZone rejects junk', () => {
  assert.equal(P.cleanTimeZone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.equal(P.cleanTimeZone('Not/AZone'), null);
  assert.equal(P.cleanTime('25:00', 'x'), 'x');
});

test('daily reminder sends once in the hour after the chosen time, only if nothing is logged', async () => {
  assert.equal(addMinutes('23:30', 60), '00:30');
  const users = [
    { user_id: 1, daily_reminder_time: '21:00', time_zone: 'Asia/Kolkata' }, // logged nothing → send
    { user_id: 2, daily_reminder_time: '21:00', time_zone: 'Asia/Kolkata' }, // logged → skip
    { user_id: 3, daily_reminder_time: '18:00', time_zone: 'Asia/Kolkata' }, // window passed → skip
  ];
  const sent = [];
  const q = async (sql, params) => {
    if (/FROM user_notification_preferences/.test(sql)) return { rows: users };
    assert.equal(params[1], '2026-12-30');
    return { rows: params[0] === 2 ? [{ 1: 1 }] : [] };
  };
  const at = new Date('2026-12-30T15:45:00Z'); // 21:15 IST
  const n = await runDailyExpenseReminders(at, { query: q, send: async (u, p) => { sent.push([u.id, p]); return { id: 9 }; } });
  assert.equal(n, 1);
  assert.equal(sent[0][0], 1);
  assert.equal(sent[0][1].type, 'daily_expense_reminder');
  assert.equal(sent[0][1].dedupe_key, 'daily-expense:2026-12-30');
});

test('daily reminder job is a no-op before the migration', async () => {
  const q = async () => { const e = new Error('column'); e.code = '42703'; throw e; };
  assert.equal(await runDailyExpenseReminders(new Date(), { query: q, send: async () => null }), 0);
});

test('page helpers: buckets, labels, filters, amounts, header line', () => {
  const now = new Date(2026, 11, 30, 22, 0);
  const iso = (d, h, m) => new Date(2026, 11, d, h, m).toISOString();
  assert.equal(UI.bucketOf(iso(30, 21, 0), now), 'TODAY');
  assert.equal(UI.bucketOf(iso(29, 9, 0), now), 'YESTERDAY');
  assert.equal(UI.bucketOf(iso(2, 9, 0), now), 'EARLIER');
  assert.equal(UI.whenLabel(iso(30, 21, 0), now), 'Today · 9 pm');
  assert.equal(UI.whenLabel(iso(2, 18, 42), now), '2 Dec · 6:42 pm');
  const items = [
    { id: 1, type: 'daily_expense_reminder', is_read: false, created_at: iso(30, 21, 0) },
    { id: 2, type: 'live_split_nudge', is_read: true, created_at: iso(29, 18, 0), data: { amount: 120.31, currency_code: 'INR' } },
    { id: 3, type: 'bank_update_monthly', is_read: true, created_at: iso(1, 9, 0) },
  ];
  assert.deepEqual(UI.filterItems(items, 'unread').map(x => x.id), [1]);
  assert.deepEqual(UI.filterItems(items, 'rem').map(x => x.id), [1]);
  assert.deepEqual(UI.filterItems(items, 'split').map(x => x.id), [2]);
  assert.deepEqual(UI.groupItems(items, now).map(g => g.label), ['TODAY', 'YESTERDAY', 'EARLIER']);
  assert.match(UI.amountOf(items[1]), /120\.31/);
  assert.equal(UI.amountOf(items[0]), '');
  assert.equal(UI.metaOf({ type: 'trip_packing_reminder' }).tag, 'TRIP');
  assert.equal(UI.headSub({}, 2), '2 unread');
  assert.equal(UI.headSub({ type_prefs: { daily: true }, quiet_enabled: true }, 0), 'All read · daily reminder at 9 pm · quiet 11 pm–7 am');
});
