'use strict';

const { query } = require('../db/postgres');
const { localParts, inWindow, cleanTime } = require('./notification-prefs');

let running = false;

function addMinutes(hhmm, minutes) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const total = ((h * 60 + m + minutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// Sends "Add expenses" once a day, in the hour after the user's chosen time,
// only when nothing has been logged for that day. Opt-in (type_prefs.daily = true).
async function runDailyExpenseReminders(now = new Date(), deps = {}) {
  if (running) return 0;
  running = true;
  const q = deps.query || query;
  const send = deps.send || ((user, payload) => require('./user-push-events').createAndSendUserNotification(user, payload));
  let sent = 0;
  try {
    let rows;
    try {
      rows = (await q(
        `SELECT p.user_id, p.daily_reminder_time, p.time_zone
         FROM user_notification_preferences p
         JOIN users u ON u.id = p.user_id
         WHERE (p.type_prefs->>'daily') = 'true'
           AND u.is_active = TRUE AND u.deleted_at IS NULL`
      )).rows;
    } catch (err) {
      if (err && err.code === '42703') return 0; // migration not run yet
      throw err;
    }
    for (const row of rows) {
      try {
        const at = cleanTime(row.daily_reminder_time, '21:00');
        const local = localParts(now, row.time_zone || null);
        if (!inWindow(local.time, at, addMinutes(at, 60))) continue;
        const logged = await q(
          'SELECT 1 FROM expenses WHERE user_id = $1 AND purchase_date = $2 LIMIT 1',
          [row.user_id, local.date]
        );
        if (logged.rows.length) continue;
        const created = await send({ id: Number(row.user_id) }, {
          type: 'daily_expense_reminder',
          dedupe_key: `daily-expense:${local.date}`,
          title: 'Add expenses',
          body: 'Did you log your expenses today?',
          target_screen: 'Expenses',
          target_params: { date: local.date },
          data: { date: local.date },
        });
        if (created) sent += 1;
      } catch (err) {
        console.error('[daily-reminder] failed for a user:', err.message);
      }
    }
  } finally {
    running = false;
  }
  return sent;
}

module.exports = { runDailyExpenseReminders, addMinutes };
