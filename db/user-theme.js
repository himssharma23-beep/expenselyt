'use strict';

// The colour theme each user picked (Profile › Appearance). Kept in its own small table so the users
// table and its queries stay as they are. A user with no row uses Forest.
const { query } = require('./postgres');
const { normalizeTheme, IDS, DEFAULT_THEME } = require('../public/js/theme-colors');

let ensured = null;
function ensureTable() {
  if (!ensured) {
    ensured = query(`CREATE TABLE IF NOT EXISTS user_ui_prefs (
      user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme TEXT NOT NULL DEFAULT 'forest',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).catch((err) => { ensured = null; throw err; });
  }
  return ensured;
}

async function getUserTheme(userId) {
  await ensureTable();
  const { rows } = await query('SELECT theme FROM user_ui_prefs WHERE user_id = $1 LIMIT 1', [userId]);
  return normalizeTheme(rows[0]?.theme || DEFAULT_THEME);
}

async function setUserTheme(userId, theme) {
  const value = String(theme || '').trim().toLowerCase();
  if (!IDS.includes(value)) {
    const err = new Error('Unknown theme.');
    err.statusCode = 400;
    throw err;
  }
  await ensureTable();
  await query(
    `INSERT INTO user_ui_prefs (user_id, theme, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, updated_at = NOW()`,
    [userId, value]
  );
  return value;
}

// Theme of the account that owns an email address (for emails). Forest when there is no such account.
async function getUserThemeByEmail(email) {
  const value = String(email || '').trim();
  if (!value || value.includes(',')) return DEFAULT_THEME;
  await ensureTable();
  const { rows } = await query(
    `SELECT p.theme FROM users u JOIN user_ui_prefs p ON p.user_id = u.id
      WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL
      ORDER BY u.id LIMIT 1`,
    [value]
  );
  return normalizeTheme(rows[0]?.theme || DEFAULT_THEME);
}

module.exports = { getUserTheme, getUserThemeByEmail, setUserTheme, ensureTable };
