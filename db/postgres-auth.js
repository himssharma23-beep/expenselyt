const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, withTransaction } = require('./postgres');
const notifPrefs = require('../utils/notification-prefs');

const DEFAULT_LOCALE_BY_CURRENCY = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'de-DE',
  GBP: 'en-GB',
  AED: 'en-AE',
  CAD: 'en-CA',
  AUD: 'en-AU',
  SGD: 'en-SG',
  JPY: 'ja-JP',
  CNY: 'zh-CN',
};

const ADMIN_ACCESS_PAGES = [
  'dashboard',
  'expenses',
  'friends',
  'divide',
  'livesplit',
  'petroldivide',
  'petrol_fake',
  'trips',
  'videos',
  'reports',
  'emi',
  'emitracker',
  'friendemis',
  'creditcards',
  'creditcard_bill_match',
  'banks',
  'planner',
  'societies',
  'tenants',
  'schoolkids',
  'tracker',
  'habittracker',
  'expense_scan',
  'smartcapture',
  'recurring',
  'ailookup',
  'notifications',
  'admin',
];

function normalizeCurrencyCode(code) {
  if (!code) return null;
  const normalized = String(code).trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
}

function normalizeLocaleCode(locale, currencyCode) {
  const cleaned = String(locale || '').trim().replace(/_/g, '-');
  if (/^[a-z]{2,3}(?:-[A-Z]{2})?$/i.test(cleaned)) return cleaned;
  return DEFAULT_LOCALE_BY_CURRENCY[currencyCode] || 'en-US';
}

function isMissingUserPreferenceColumnError(err) {
  const message = String(err?.message || '').toLowerCase();
  return err?.code === '42703' && (
    message.includes('currency_code')
    || message.includes('locale_code')
  );
}

function normalizeUser(row) {
  if (!row) return null;
  const currencyCode = normalizeCurrencyCode(row.currency_code) || 'INR';
  return {
    ...row,
    apple_user_id: row.apple_user_id || null,
    currency_code: currencyCode,
    locale_code: normalizeLocaleCode(row.locale_code, currencyCode),
  };
}

function normalizePlan(row) {
  if (!row) return null;
  return {
    ...row,
    price_monthly: Number(row.price_monthly || 0),
    price_yearly: Number(row.price_yearly || 0),
    allow_live_split_friend_delete: !!row.allow_live_split_friend_delete,
    live_split_nudge_enabled: !!row.live_split_nudge_enabled,
    live_split_nudge_limit: row.live_split_nudge_limit != null ? Number(row.live_split_nudge_limit) : 0,
    live_split_nudge_limit_period: normalizeLiveSplitNudgeLimitPeriod(row.live_split_nudge_limit_period),
    live_split_nudge_same_friend_daily_limit: normalizeLiveSplitSameFriendDailyLimit(row.live_split_nudge_same_friend_daily_limit),
    live_split_wa_enabled: !!row.live_split_wa_enabled,
    live_split_wa_limit: row.live_split_wa_limit != null ? Number(row.live_split_wa_limit) : 0,
    live_split_wa_limit_period: normalizeLiveSplitNudgeLimitPeriod(row.live_split_wa_limit_period),
    live_split_wa_same_friend_daily_limit: normalizeLiveSplitSameFriendDailyLimit(row.live_split_wa_same_friend_daily_limit),
    ai_query_limit: row.ai_query_limit != null ? Number(row.ai_query_limit) : -1,
    ai_lookup_mode: normalizeAiLookupMode(row.ai_lookup_mode),
    voice_ai_enabled: !!row.voice_ai_enabled,
    voice_ai_limit: row.voice_ai_limit != null ? Number(row.voice_ai_limit) : 0,
    voice_ai_limit_period: normalizeVoiceAiLimitPeriod(row.voice_ai_limit_period),
  };
}

function normalizeAiLookupMode(mode) {
  const value = String(mode || '').trim().toLowerCase();
  return ['none', 'offline', 'online', 'both'].includes(value) ? value : 'both';
}

function aiLookupModesFromMode(mode) {
  const normalized = normalizeAiLookupMode(mode);
  return {
    mode: normalized,
    offline: normalized === 'offline' || normalized === 'both',
    online: normalized === 'online' || normalized === 'both',
  };
}

function normalizeVoiceAiLimitPeriod(period) {
  const value = String(period || '').trim().toLowerCase();
  return ['day', 'week', 'month', 'year'].includes(value) ? value : 'day';
}

function normalizeLiveSplitNudgeLimitPeriod(period) {
  const value = String(period || '').trim().toLowerCase();
  return ['day', 'week', 'month', 'year'].includes(value) ? value : 'day';
}

function normalizeLiveSplitSameFriendDailyLimit(limit) {
  const value = Number(limit);
  if (value === -1) return -1;
  if (!Number.isFinite(value) || value < 1) return 1;
  return Math.round(value);
}

function isMissingVoiceAiUsageTableError(err) {
  const message = String(err?.message || '').toLowerCase();
  return err?.code === '42P01' && message.includes('voice_ai_usage');
}

function isMissingPlanLiveSplitDeleteColumnError(err) {
  const message = String(err?.message || '').toLowerCase();
  return err?.code === '42703' && message.includes('allow_live_split_friend_delete');
}

function isMissingPlanLiveSplitNudgeColumnError(err) {
  const message = String(err?.message || '').toLowerCase();
  return err?.code === '42703' && (
    message.includes('live_split_nudge_enabled')
    || message.includes('live_split_nudge_limit')
    || message.includes('live_split_nudge_limit_period')
    || message.includes('live_split_nudge_same_friend_daily_limit')
    || message.includes('live_split_wa_')
  );
}

async function ensurePlanLiveSplitDeleteColumn(client = null) {
  const runner = client || { query };
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS allow_live_split_friend_delete BOOLEAN NOT NULL DEFAULT FALSE`
  );
}

async function ensurePlanLiveSplitNudgeColumns(client = null) {
  const runner = client || { query };
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS live_split_nudge_enabled BOOLEAN NOT NULL DEFAULT FALSE`
  );
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS live_split_nudge_limit INTEGER NOT NULL DEFAULT 0`
  );
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS live_split_nudge_limit_period TEXT NOT NULL DEFAULT 'day'`
  );
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS live_split_nudge_same_friend_daily_limit INTEGER NOT NULL DEFAULT 1`
  );
  // WhatsApp Cloud API reminders cost money per message, so they have their own plan limits. Off by default.
  await runner.query(
    `ALTER TABLE plans
     ADD COLUMN IF NOT EXISTS live_split_wa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
     ADD COLUMN IF NOT EXISTS live_split_wa_limit INTEGER NOT NULL DEFAULT 0,
     ADD COLUMN IF NOT EXISTS live_split_wa_limit_period TEXT NOT NULL DEFAULT 'month',
     ADD COLUMN IF NOT EXISTS live_split_wa_same_friend_daily_limit INTEGER NOT NULL DEFAULT 1`
  );
  await runner.query(
    `UPDATE plans
     SET live_split_nudge_limit_period = 'day'
     WHERE live_split_nudge_limit_period IS NULL
        OR live_split_nudge_limit_period NOT IN ('day', 'week', 'month', 'year')`
  );
  await runner.query(
    `UPDATE plans
     SET live_split_nudge_same_friend_daily_limit = 1
     WHERE live_split_nudge_same_friend_daily_limit IS NULL
        OR live_split_nudge_same_friend_daily_limit = 0`
  );
}

function isMissingLiveSplitNudgeUsageTableError(err) {
  const message = String(err?.message || '').toLowerCase();
  return err?.code === '42P01' && message.includes('live_split_nudge_usage');
}

function isMissingLiveSplitNudgeUsageSchemaError(err) {
  const message = String(err?.message || '').toLowerCase();
  return isMissingLiveSplitNudgeUsageTableError(err)
    || (err?.code === '42703' && (
      message.includes('live_split_nudge_usage')
      || message.includes('live_split_friend_id')
    ));
}

function normalizeSubscription(row) {
  if (!row) return null;
  return {
    ...row,
    plan_id: row.plan_id != null ? Number(row.plan_id) : row.plan_id,
    user_id: row.user_id != null ? Number(row.user_id) : row.user_id,
    id: row.id != null ? Number(row.id) : row.id,
  };
}

function normalizeMobile(mobile) {
  const cleaned = String(mobile || '').trim();
  if (!cleaned) return null;
  return cleaned;
}

function normalizeNotification(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    type: row.type,
    dedupe_key: row.dedupe_key || null,
    title: row.title,
    body: row.body,
    target_screen: row.target_screen || null,
    target_params: row.target_params || {},
    data: row.data || {},
    is_read: !!row.is_read,
    read_at: row.read_at || null,
    pushed_at: row.pushed_at || null,
    created_at: row.created_at || null,
  };
}

function getNotificationGroupKey(row) {
  if (!row) return null;
  const type = String(row.type || '').trim();
  const dedupeKey = String(row.dedupe_key || '').trim();
  const data = row.data && typeof row.data === 'object' ? row.data : {};
  const cardId = Number(data.card_id || 0);
  const datePart = dedupeKey.includes(':') ? dedupeKey.split(':').pop() : dedupeKey;

  if ((type === 'credit_cycle_closed' || type === 'credit_due_reminder') && cardId > 0 && /^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return `${type}:${cardId}:${datePart}`;
  }
  if (type && dedupeKey) return `${type}:${dedupeKey}`;
  if (type) return `${type}:id:${row.id}`;
  return `id:${row.id}`;
}

function collapseNotificationRows(rows = [], { limit = 50, offset = 0 } = {}) {
  const grouped = [];
  const seen = new Set();
  for (const rawRow of rows) {
    const row = normalizeNotification(rawRow);
    const key = getNotificationGroupKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    grouped.push(row);
  }
  return grouped.slice(offset, offset + limit);
}

async function createUser(username, email, password, displayName, preferences = {}, mobile = null) {
  const hash = bcrypt.hashSync(password, 10);
  const currencyCode = normalizeCurrencyCode(preferences.currency_code) || 'INR';
  const localeCode = normalizeLocaleCode(preferences.locale_code, currencyCode);
  const normalizedMobile = normalizeMobile(mobile);
  const result = await query(
    `INSERT INTO users (username, email, password_hash, display_name, currency_code, locale_code, mobile)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      String(username).toLowerCase().trim(),
      String(email).toLowerCase().trim(),
      hash,
      String(displayName).trim(),
      currencyCode,
      localeCode,
      normalizedMobile,
    ]
  );
  return Number(result.rows[0].id);
}

async function findUserByUsername(username) {
  const result = await query(
    `SELECT *
     FROM users
     WHERE lower(username) = lower($1)
       AND deleted_at IS NULL
     LIMIT 1`,
    [String(username || '').trim()]
  );
  return normalizeUser(result.rows[0] || null);
}

async function findUserByEmail(email) {
  const result = await query(
    `SELECT *
     FROM users
     WHERE lower(email) = lower($1)
       AND deleted_at IS NULL
     LIMIT 1`,
    [String(email || '').trim()]
  );
  return normalizeUser(result.rows[0] || null);
}

async function findUserByAppleUserId(appleUserId) {
  const normalized = String(appleUserId || '').trim();
  if (!normalized) return null;
  const result = await query(
    `SELECT *
     FROM users
     WHERE apple_user_id = $1
       AND deleted_at IS NULL
     LIMIT 1`,
    [normalized]
  );
  return normalizeUser(result.rows[0] || null);
}

async function findUserByMobile(mobile) {
  const cleaned = String(mobile || '').trim();
  if (!cleaned) return null;
  const result = await query(
    `SELECT *
     FROM users
     WHERE regexp_replace(COALESCE(mobile, ''), '[^0-9+]', '', 'g') = regexp_replace($1, '[^0-9+]', '', 'g')
       AND deleted_at IS NULL
     LIMIT 1`,
    [cleaned]
  );
  return normalizeUser(result.rows[0] || null);
}

async function findUserById(id) {
  let result;
  try {
    result = await query(
      `SELECT id, username, email, display_name, role, mobile, avatar_url, apple_user_id, currency_code, locale_code, is_active,
              created_at, updated_at, deleted_at, created_by, updated_by, deleted_by
       FROM users
       WHERE id = $1
         AND deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
  } catch (err) {
    if (!isMissingUserPreferenceColumnError(err)) throw err;
    result = await query(
      `SELECT id, username, email, display_name, role, mobile, avatar_url, apple_user_id,
              NULL::text AS currency_code, NULL::text AS locale_code, is_active,
              created_at, updated_at, deleted_at, created_by, updated_by, deleted_by
       FROM users
       WHERE id = $1
         AND deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
  }
  return normalizeUser(result.rows[0] || null);
}

function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

function buildUserAuthTagFromHash(passwordHash) {
  const value = String(passwordHash || '').trim();
  if (!value) return '';
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
}

const MOBILE_AUTH_SESSION_TABLE = 'mobile_auth_sessions';

function getPgSessionTableName() {
  const tableName = String(process.env.PGSESSION_TABLE || 'user_sessions').trim();
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
    throw new Error('Invalid session table name');
  }
  return tableName;
}

function normalizeClientInfo(info = {}) {
  return {
    platform: String(info.platform || '').trim().toLowerCase() || 'web',
    client_name: String(info.client_name || '').trim() || null,
    device_name: String(info.device_name || '').trim() || null,
    user_agent: String(info.user_agent || '').trim() || null,
    ip_address: String(info.ip_address || '').trim() || null,
  };
}

function normalizeSessionRow(row, currentId = null) {
  if (!row) return null;
  return {
    id: String(row.id),
    kind: String(row.kind || '').trim() || 'browser',
    platform: String(row.platform || '').trim() || (row.kind === 'mobile' ? 'mobile' : 'web'),
    client_name: row.client_name || null,
    device_name: row.device_name || null,
    user_agent: row.user_agent || null,
    ip_address: row.ip_address || null,
    label: row.label || (row.kind === 'mobile' ? 'Mobile app' : 'Browser'),
    subtitle: row.subtitle || '',
    created_at: row.created_at || null,
    last_seen_at: row.last_seen_at || null,
    current: currentId != null && String(row.id) === String(currentId),
  };
}

function parsePgSessionPayload(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

async function ensureMobileAuthSessionsTable() {
  await query(
    `CREATE TABLE IF NOT EXISTS ${MOBILE_AUTH_SESSION_TABLE} (
      sid TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      auth_tag TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'mobile',
      client_name TEXT NULL,
      device_name TEXT NULL,
      user_agent TEXT NULL,
      ip_address TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ NULL
    )`
  );
  await query(`CREATE INDEX IF NOT EXISTS idx_${MOBILE_AUTH_SESSION_TABLE}_user_id ON ${MOBILE_AUTH_SESSION_TABLE}(user_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_${MOBILE_AUTH_SESSION_TABLE}_revoked_at ON ${MOBILE_AUTH_SESSION_TABLE}(revoked_at)`);
}

async function createMobileAuthSession(userId, authTag, info = {}) {
  await ensureMobileAuthSessionsTable();
  const sid = crypto.randomBytes(24).toString('hex');
  const client = normalizeClientInfo(info);
  await query(
    `INSERT INTO ${MOBILE_AUTH_SESSION_TABLE}
      (sid, user_id, auth_tag, platform, client_name, device_name, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [sid, userId, String(authTag || ''), client.platform, client.client_name, client.device_name, client.user_agent, client.ip_address]
  );
  return sid;
}

async function getMobileAuthSession(sessionId) {
  if (!sessionId) return null;
  await ensureMobileAuthSessionsTable();
  const result = await query(
    `SELECT sid, user_id, auth_tag, platform, client_name, device_name, user_agent, ip_address, created_at, last_seen_at, revoked_at
     FROM ${MOBILE_AUTH_SESSION_TABLE}
     WHERE sid = $1
     LIMIT 1`,
    [String(sessionId)]
  );
  return result.rows[0] || null;
}

async function revokeStaleMobileAuthSessions(userId, currentAuthTag) {
  if (!userId || !currentAuthTag) return 0;
  await ensureMobileAuthSessionsTable();
  const result = await query(
    `UPDATE ${MOBILE_AUTH_SESSION_TABLE}
     SET revoked_at = NOW()
     WHERE user_id = $1
       AND revoked_at IS NULL
       AND COALESCE(auth_tag, '') <> $2`,
    [userId, String(currentAuthTag || '')]
  );
  return Number(result.rowCount || 0);
}

async function touchMobileAuthSession(sessionId, userId) {
  if (!sessionId || !userId) return;
  await ensureMobileAuthSessionsTable();
  await query(
    `UPDATE ${MOBILE_AUTH_SESSION_TABLE}
     SET last_seen_at = NOW()
     WHERE sid = $1
       AND user_id = $2
       AND revoked_at IS NULL`,
    [String(sessionId), userId]
  );
}

async function refreshMobileAuthSessionAuthTag(sessionId, userId, authTag) {
  if (!sessionId || !userId) return false;
  await ensureMobileAuthSessionsTable();
  const result = await query(
    `UPDATE ${MOBILE_AUTH_SESSION_TABLE}
     SET auth_tag = $3,
         last_seen_at = NOW()
     WHERE sid = $1
       AND user_id = $2
       AND revoked_at IS NULL`,
    [String(sessionId), userId, String(authTag || '')]
  );
  return result.rowCount > 0;
}

async function revokeMobileAuthSession(userId, sessionId) {
  if (!sessionId) return false;
  await ensureMobileAuthSessionsTable();
  const result = await query(
    `UPDATE ${MOBILE_AUTH_SESSION_TABLE}
     SET revoked_at = NOW()
     WHERE sid = $1
       AND user_id = $2
       AND revoked_at IS NULL`,
    [String(sessionId), userId]
  );
  return result.rowCount > 0;
}

async function revokeOtherMobileAuthSessions(userId, currentSessionId = null) {
  await ensureMobileAuthSessionsTable();
  const params = [userId];
  let sql = `UPDATE ${MOBILE_AUTH_SESSION_TABLE}
             SET revoked_at = NOW()
             WHERE user_id = $1
               AND revoked_at IS NULL`;
  if (currentSessionId) {
    params.push(String(currentSessionId));
    sql += ' AND sid <> $2';
  }
  const result = await query(sql, params);
  return Number(result.rowCount || 0);
}

async function listMobileAuthSessions(userId, currentSessionId = null, currentAuthTag = null) {
  await ensureMobileAuthSessionsTable();
  if (currentAuthTag) {
    await revokeStaleMobileAuthSessions(userId, currentAuthTag);
  }
  const result = await query(
    `SELECT
        sid AS id,
        'mobile' AS kind,
        platform,
        client_name,
        device_name,
        user_agent,
        ip_address,
        COALESCE(device_name, client_name, 'Mobile app') AS label,
        CASE
          WHEN client_name IS NOT NULL AND platform IS NOT NULL THEN client_name || ' - ' || platform
          WHEN client_name IS NOT NULL THEN client_name
          WHEN platform IS NOT NULL THEN platform
          ELSE 'Signed in on mobile'
        END AS subtitle,
        created_at,
        last_seen_at
     FROM ${MOBILE_AUTH_SESSION_TABLE}
     WHERE user_id = $1
       AND revoked_at IS NULL
       ${currentAuthTag ? 'AND COALESCE(auth_tag, \'\') = $2' : ''}
     ORDER BY last_seen_at DESC NULLS LAST, created_at DESC NULLS LAST`,
    currentAuthTag ? [userId, String(currentAuthTag || '')] : [userId]
  );
  return result.rows.map((row) => normalizeSessionRow(row, currentSessionId));
}

async function listBrowserSessions(userId, currentSessionId = null, currentSessionData = null, currentAuthTag = null) {
  const tableName = getPgSessionTableName();
  const result = await query(
    `SELECT sid, sess, expire
     FROM ${tableName}
     WHERE expire >= NOW()
     ORDER BY expire DESC`
  );

  const rows = [];
  const seen = new Set();
  const staleSessionIds = [];
  for (const row of result.rows) {
    const sess = parsePgSessionPayload(row.sess);
    if (!sess || Number(sess.userId || 0) !== Number(userId || 0)) continue;
    if (currentAuthTag && String(sess.authTag || '') !== String(currentAuthTag || '')) {
      staleSessionIds.push(String(row.sid));
      continue;
    }
    const deviceInfo = sess.deviceInfo && typeof sess.deviceInfo === 'object' ? sess.deviceInfo : {};
    const normalized = normalizeSessionRow({
      id: row.sid,
      kind: 'browser',
      platform: String(deviceInfo.platform || 'web').trim().toLowerCase() || 'web',
      client_name: deviceInfo.client_name || null,
      device_name: deviceInfo.device_name || null,
      user_agent: deviceInfo.user_agent || null,
      ip_address: deviceInfo.ip_address || null,
      label: deviceInfo.device_name || deviceInfo.client_name || 'Browser',
      subtitle: deviceInfo.subtitle || deviceInfo.user_agent || 'Signed in on web',
      created_at: sess.createdAt || null,
      last_seen_at: sess.lastSeenAt || null,
    }, currentSessionId);
    rows.push(normalized);
    seen.add(String(row.sid));
  }

  if (staleSessionIds.length) {
    await query(`DELETE FROM ${tableName} WHERE sid = ANY($1::text[])`, [staleSessionIds]);
  }

  if (currentSessionId && currentSessionData && !seen.has(String(currentSessionId))) {
    const sess = currentSessionData;
    const deviceInfo = sess.deviceInfo && typeof sess.deviceInfo === 'object' ? sess.deviceInfo : {};
    rows.unshift(normalizeSessionRow({
      id: currentSessionId,
      kind: 'browser',
      platform: String(deviceInfo.platform || 'web').trim().toLowerCase() || 'web',
      client_name: deviceInfo.client_name || null,
      device_name: deviceInfo.device_name || null,
      user_agent: deviceInfo.user_agent || null,
      ip_address: deviceInfo.ip_address || null,
      label: deviceInfo.device_name || deviceInfo.client_name || 'This browser',
      subtitle: deviceInfo.subtitle || deviceInfo.user_agent || 'Signed in on web',
      created_at: sess.createdAt || null,
      last_seen_at: sess.lastSeenAt || null,
    }, currentSessionId));
  }

  return rows.sort((a, b) => {
    const aTime = new Date(a.last_seen_at || a.created_at || 0).getTime();
    const bTime = new Date(b.last_seen_at || b.created_at || 0).getTime();
    return bTime - aTime;
  });
}

async function revokeBrowserSession(userId, sessionId) {
  if (!sessionId) return false;
  const tableName = getPgSessionTableName();
  const result = await query(
    `SELECT sid, sess
     FROM ${tableName}
     WHERE sid = $1
     LIMIT 1`,
    [String(sessionId)]
  );
  const row = result.rows[0] || null;
  const sess = parsePgSessionPayload(row?.sess);
  if (!row || !sess || Number(sess.userId || 0) !== Number(userId || 0)) return false;
  const deleted = await query(`DELETE FROM ${tableName} WHERE sid = $1`, [String(sessionId)]);
  return deleted.rowCount > 0;
}

async function revokeOtherBrowserSessions(userId, currentSessionId = null) {
  const tableName = getPgSessionTableName();
  const result = await query(
    `SELECT sid, sess
     FROM ${tableName}
     WHERE expire >= NOW()`
  );
  const sessionIds = [];
  for (const row of result.rows) {
    const sess = parsePgSessionPayload(row.sess);
    if (!sess || Number(sess.userId || 0) !== Number(userId || 0)) continue;
    if (currentSessionId && String(row.sid) === String(currentSessionId)) continue;
    sessionIds.push(String(row.sid));
  }
  if (!sessionIds.length) return 0;
  const resultDelete = await query(`DELETE FROM ${tableName} WHERE sid = ANY($1::text[])`, [sessionIds]);
  return Number(resultDelete.rowCount || 0);
}

async function getUserAuthTag(userId) {
  const result = await query(
    `SELECT password_hash
     FROM users
     WHERE id = $1
       AND deleted_at IS NULL
     LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] || null;
  return buildUserAuthTagFromHash(row?.password_hash || '');
}

async function updateUserProfile(userId, data) {
  const currentResult = await query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [userId]);
  const current = currentResult.rows[0];
  if (!current) throw new Error('User not found');

  const nextEmail = data.email != null ? String(data.email).toLowerCase().trim() : current.email;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) throw new Error('Invalid email address');

  const duplicate = await query(
    'SELECT id FROM users WHERE lower(email) = lower($1) AND id != $2 AND deleted_at IS NULL LIMIT 1',
    [nextEmail, userId]
  );
  if (duplicate.rows[0]) throw new Error('Email already registered');

  const nextName = data.display_name != null ? String(data.display_name).trim() : current.display_name;
  if (!nextName) throw new Error('Display name is required');
  const currencyCode = normalizeCurrencyCode(data.currency_code != null ? data.currency_code : current.currency_code) || 'INR';
  const localeCode = normalizeLocaleCode(data.locale_code != null ? data.locale_code : current.locale_code, currencyCode);

  const avatarUrl = data.avatar_url != null ? String(data.avatar_url).trim() : (current.avatar_url || null);
  const normalizedAvatar = avatarUrl || null;
  if (normalizedAvatar && !/^https?:\/\//i.test(normalizedAvatar) && !normalizedAvatar.startsWith('/')) {
    throw new Error('Profile picture must be a valid URL or uploaded file');
  }

  const nextAppleUserId = data.apple_user_id !== undefined
    ? (String(data.apple_user_id || '').trim() || null)
    : (current.apple_user_id || null);

  if (nextAppleUserId) {
    const duplicateAppleUser = await query(
      'SELECT id FROM users WHERE apple_user_id = $1 AND id != $2 AND deleted_at IS NULL LIMIT 1',
      [nextAppleUserId, userId]
    );
    if (duplicateAppleUser.rows[0]) throw new Error('This Apple account is already linked to another user');
  }

  await query(
    `UPDATE users
     SET display_name = $1,
         email = $2,
         mobile = $3,
         avatar_url = $4,
         currency_code = $5,
         locale_code = $6,
         apple_user_id = $7,
         updated_at = NOW(),
         updated_by = $8
     WHERE id = $9`,
    [
      nextName,
      nextEmail,
      data.mobile != null ? (String(data.mobile).trim() || null) : (current.mobile || null),
      normalizedAvatar,
      currencyCode,
      localeCode,
      nextAppleUserId,
      userId,
      userId,
    ]
  );

  return findUserById(userId);
}

async function changeUserPassword(userId, currentPassword, newPassword) {
  const result = await query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [userId]);
  const user = result.rows[0];
  if (!user) throw new Error('User not found');
  if (!currentPassword || !verifyPassword(currentPassword, user.password_hash)) {
    throw new Error('Current password is incorrect');
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('Password must be at least 6 characters');
  }
  const nextHash = bcrypt.hashSync(String(newPassword), 10);
  await query(
    'UPDATE users SET password_hash = $1, updated_at = NOW(), updated_by = $2 WHERE id = $2',
    [nextHash, userId]
  );
  return {
    success: true,
    auth_tag: buildUserAuthTagFromHash(nextHash),
  };
}

async function getAllUsers() {
  const result = await query(
    `SELECT
       u.id,
       u.username,
       u.email,
       u.display_name,
       u.role,
       u.mobile,
       u.is_active,
       u.created_at,
       u.updated_at,
       u.deleted_at,
       u.created_by,
       u.updated_by,
       u.deleted_by,
       s.id AS subscription_id,
       s.plan_id AS subscription_plan_id,
       s.billing_cycle AS subscription_billing_cycle,
       s.start_date AS subscription_start_date,
       s.end_date AS subscription_end_date,
       s.status AS subscription_status,
       s.created_at AS subscription_created_at,
       p.name AS subscription_plan_name
     FROM users u
     LEFT JOIN LATERAL (
       SELECT *
       FROM user_subscriptions s
       WHERE s.user_id = u.id AND s.status = 'active'
       ORDER BY s.id DESC
       LIMIT 1
     ) s ON TRUE
     LEFT JOIN plans p ON p.id = s.plan_id
     ORDER BY u.id`
  );

  return result.rows.map((row) => ({
    id: Number(row.id),
    username: row.username,
    email: row.email,
    display_name: row.display_name,
    role: row.role,
    mobile: row.mobile,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    created_by: row.created_by != null ? Number(row.created_by) : null,
    updated_by: row.updated_by != null ? Number(row.updated_by) : null,
    deleted_by: row.deleted_by != null ? Number(row.deleted_by) : null,
    subscription: row.subscription_id ? {
      id: Number(row.subscription_id),
      plan_id: Number(row.subscription_plan_id),
      billing_cycle: row.subscription_billing_cycle,
      start_date: row.subscription_start_date,
      end_date: row.subscription_end_date,
      status: row.subscription_status,
      created_at: row.subscription_created_at,
      plan_name: row.subscription_plan_name,
    } : null,
  }));
}

function normalizeExpoPushToken(token) {
  const value = String(token || '').trim();
  if (!value) return null;
  // Accept Expo push tokens (ExponentPushToken[...]) and raw FCM device tokens
  const isExpoToken = /^(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/.test(value);
  const isFcmToken = value.length >= 100 && /^[A-Za-z0-9_:%-]+$/.test(value);
  if (!isExpoToken && !isFcmToken) return null;
  return value;
}

async function upsertPushDeviceToken(userId, data = {}) {
  const token = normalizeExpoPushToken(data.token || data.expo_push_token);
  if (!token) throw new Error('Valid push token is required');
  const platform = String(data.platform || '').trim().toLowerCase().slice(0, 20) || null;
  const deviceName = String(data.device_name || data.deviceLabel || '').trim().slice(0, 120) || null;
  const appVersion = String(data.app_version || '').trim().slice(0, 40) || null;
  await query(
    `INSERT INTO push_device_tokens (user_id, expo_push_token, platform, device_name, app_version, last_seen_at, deleted_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), NULL, NOW())
     ON CONFLICT (expo_push_token)
     DO UPDATE SET
       user_id = EXCLUDED.user_id,
       platform = EXCLUDED.platform,
       device_name = EXCLUDED.device_name,
       app_version = EXCLUDED.app_version,
       last_seen_at = NOW(),
       deleted_at = NULL,
       updated_at = NOW()`,
    [userId, token, platform, deviceName, appVersion]
  );
  return { success: true, token };
}

async function deactivatePushDeviceToken(userId, token) {
  const normalized = normalizeExpoPushToken(token);
  if (!normalized) return false;
  const result = await query(
    `UPDATE push_device_tokens
     SET deleted_at = NOW(),
         updated_at = NOW()
     WHERE user_id = $1
       AND expo_push_token = $2
       AND deleted_at IS NULL`,
    [userId, normalized]
  );
  return (result.rowCount || 0) > 0;
}

async function deactivatePushDeviceTokens(tokens = []) {
  const normalizedTokens = [...new Set(
    (Array.isArray(tokens) ? tokens : [])
      .map((token) => normalizeExpoPushToken(token))
      .filter(Boolean)
  )];
  if (!normalizedTokens.length) return 0;
  const result = await query(
    `UPDATE push_device_tokens
     SET deleted_at = NOW(),
         updated_at = NOW()
     WHERE expo_push_token = ANY($1::text[])
       AND deleted_at IS NULL`,
    [normalizedTokens]
  );
  return Number(result.rowCount || 0);
}

async function getAdminPushUsers(search = '', planId = null) {
  const trimmed = String(search || '').trim();
  const params = [];
  await ensureMobileAuthSessionsTable();
  let whereSql = `WHERE u.deleted_at IS NULL`;
  if (trimmed) {
    params.push(`%${trimmed}%`);
    whereSql += ` AND (
      u.display_name ILIKE $${params.length}
      OR u.username ILIKE $${params.length}
      OR u.email ILIKE $${params.length}
    )`;
  }
  const normalizedPlanId = Number(planId || 0);
  if (Number.isInteger(normalizedPlanId) && normalizedPlanId > 0) {
    params.push(normalizedPlanId);
    whereSql += ` AND current_plan.plan_id = $${params.length}`;
  }
  const result = await query(
    `SELECT
       u.id,
       u.display_name,
       u.username,
       u.email,
       u.is_active,
       current_plan.plan_id,
       current_plan.plan_name,
       COUNT(t.id) FILTER (WHERE t.deleted_at IS NULL) AS push_device_count,
       MAX(t.last_seen_at) FILTER (WHERE t.deleted_at IS NULL) AS push_last_seen_at,
       COALESCE(ms.mobile_session_count, 0) AS mobile_session_count,
       ms.last_seen_at AS mobile_last_seen_at,
       ms.platform AS mobile_last_platform,
       ms.device_name AS mobile_last_device_name
      FROM users u
      LEFT JOIN LATERAL (
        SELECT s.plan_id, p.name AS plan_name
       FROM user_subscriptions s
       JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = u.id
         AND s.status = 'active'
         AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
       ORDER BY s.end_date NULLS LAST, s.id DESC
        LIMIT 1
      ) current_plan ON TRUE
      LEFT JOIN push_device_tokens t ON t.user_id = u.id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) OVER() AS mobile_session_count,
          mas.last_seen_at,
          mas.platform,
          mas.device_name
        FROM mobile_auth_sessions mas
        WHERE mas.user_id = u.id
          AND mas.revoked_at IS NULL
        ORDER BY mas.last_seen_at DESC NULLS LAST, mas.created_at DESC NULLS LAST
        LIMIT 1
      ) ms ON TRUE
      ${whereSql}
      GROUP BY u.id, current_plan.plan_id, current_plan.plan_name, ms.mobile_session_count, ms.last_seen_at, ms.platform, ms.device_name
      ORDER BY
        COUNT(t.id) FILTER (WHERE t.deleted_at IS NULL) DESC,
        lower(u.display_name) ASC
     LIMIT 200`,
    params
  );
  const users = result.rows.map((row) => ({
    id: Number(row.id),
    display_name: row.display_name,
    username: row.username,
    email: row.email,
    is_active: !!row.is_active,
    plan_id: row.plan_id ? Number(row.plan_id) : null,
     plan_name: row.plan_name || null,
     push_device_count: Number(row.push_device_count || 0),
     push_last_seen_at: row.push_last_seen_at || null,
     mobile_session_count: Number(row.mobile_session_count || 0),
     mobile_last_seen_at: row.mobile_last_seen_at || null,
     mobile_last_platform: row.mobile_last_platform || null,
     mobile_last_device_name: row.mobile_last_device_name || null,
   }));
  const userIds = users.map((row) => row.id);
  const devicesByUser = new Map();
  if (userIds.length) {
    const devicesResult = await query(
      `SELECT
         user_id,
         platform,
         device_name,
         app_version,
         last_seen_at
       FROM push_device_tokens
       WHERE user_id = ANY($1::bigint[])
         AND deleted_at IS NULL
       ORDER BY user_id, last_seen_at DESC, id DESC`,
      [userIds]
    );
    for (const row of devicesResult.rows) {
      const userId = Number(row.user_id);
      if (!devicesByUser.has(userId)) devicesByUser.set(userId, []);
      devicesByUser.get(userId).push({
        platform: row.platform || null,
        device_name: row.device_name || null,
        app_version: row.app_version || null,
        last_seen_at: row.last_seen_at || null,
      });
    }
  }
  return users.map((user) => ({
    ...user,
    devices: devicesByUser.get(user.id) || [],
  }));
}

async function getPushTokensForUsers(userIds = []) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0))];
  if (!ids.length) return [];
  const result = await query(
    `SELECT
       t.user_id,
       t.expo_push_token,
       t.platform,
       t.device_name,
       u.display_name,
       u.username
     FROM push_device_tokens t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN user_notification_preferences p ON p.user_id = u.id
     WHERE t.user_id = ANY($1::bigint[])
       AND t.deleted_at IS NULL
       AND u.deleted_at IS NULL
       AND u.is_active = TRUE
       AND COALESCE(p.push_enabled, TRUE) = TRUE
     ORDER BY u.display_name, t.id`,
    [ids]
  );
  return result.rows.map((row) => ({
    user_id: Number(row.user_id),
    token: row.expo_push_token,
    platform: row.platform || null,
    device_name: row.device_name || null,
    display_name: row.display_name,
    username: row.username,
  }));
}

async function getLatestPushDeviceForUser(userId, platform = null) {
  const params = [Number(userId || 0)];
  let sql = `
    SELECT
      platform,
      device_name,
      app_version,
      last_seen_at,
      updated_at
    FROM push_device_tokens
    WHERE user_id = $1
      AND deleted_at IS NULL`;
  if (platform) {
    params.push(String(platform).trim().toLowerCase());
    sql += ` AND lower(COALESCE(platform, '')) = $${params.length}`;
  }
  sql += `
    ORDER BY last_seen_at DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
    LIMIT 1`;
  const result = await query(sql, params);
  const row = result.rows[0];
  if (!row) return null;
  return {
    platform: row.platform || null,
    device_name: row.device_name || null,
    app_version: row.app_version || null,
    last_seen_at: row.last_seen_at || null,
    updated_at: row.updated_at || null,
  };
}

async function getBasicUsersByIds(userIds = []) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0))];
  if (!ids.length) return [];
  const result = await query(
    `SELECT id, username, email, display_name, role, currency_code, locale_code, is_active
     FROM users
     WHERE id = ANY($1::bigint[])
       AND deleted_at IS NULL`,
    [ids]
  );
  return result.rows.map((row) => normalizeUser({
    ...row,
    id: Number(row.id),
    is_active: !!row.is_active,
  }));
}

async function getAllActiveUsersForEmail() {
  const result = await query(
    `SELECT id, username, email, display_name, role, currency_code, locale_code, is_active
     FROM users
     WHERE deleted_at IS NULL
       AND is_active = TRUE
     ORDER BY id`
  );
  return result.rows.map((row) => normalizeUser({
    ...row,
    id: Number(row.id),
    is_active: !!row.is_active,
  }));
}

async function markEmailNotificationSent(userId, notificationKey, monthKey = null, payload = null) {
  await query(
    `INSERT INTO email_notification_log (user_id, notification_key, month_key, payload)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING`,
    [userId, String(notificationKey || '').trim(), monthKey || null, payload ? JSON.stringify(payload) : null]
  );
}

async function hasEmailNotificationBeenSent(userId, notificationKey, monthKey = null) {
  const result = await query(
    `SELECT id
     FROM email_notification_log
     WHERE user_id = $1
       AND notification_key = $2
       AND COALESCE(month_key, '') = COALESCE($3, '')
     LIMIT 1`,
    [userId, String(notificationKey || '').trim(), monthKey || null]
  );
  return !!result.rows[0];
}

async function ensureUserNotificationPreferences(userId) {
  await query(
    `INSERT INTO user_notification_preferences (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
}

function isMissingColumn(err) {
  return err && err.code === '42703';
}

function notificationMigrationError() {
  const err = new Error('This needs the latest database migration (npm run migrate:postgres).');
  err.status = 503;
  return err;
}

// Runs the new query; if a column from the latest migration is missing, runs the old one.
async function queryWithColumnFallback(sql, fallbackSql, params) {
  try {
    return await query(sql, params);
  } catch (err) {
    if (!isMissingColumn(err) || !fallbackSql) throw err;
    return query(fallbackSql, params);
  }
}

function normalizeNotificationPreferences(userId, row = {}) {
  return {
    user_id: Number(userId),
    push_enabled: row.push_enabled !== false,
    type_prefs: notifPrefs.normalizeTypePrefs(row.type_prefs),
    daily_reminder_time: notifPrefs.cleanTime(row.daily_reminder_time, '21:00'),
    quiet_enabled: !!row.quiet_enabled,
    quiet_from: notifPrefs.cleanTime(row.quiet_from, '23:00'),
    quiet_to: notifPrefs.cleanTime(row.quiet_to, '07:00'),
    time_zone: row.time_zone || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

async function getUserNotificationPreferences(userId) {
  await ensureUserNotificationPreferences(userId);
  const result = await queryWithColumnFallback(
    `SELECT user_id, push_enabled, type_prefs, daily_reminder_time, quiet_enabled, quiet_from, quiet_to, time_zone, created_at, updated_at
     FROM user_notification_preferences
     WHERE user_id = $1
     LIMIT 1`,
    `SELECT user_id, push_enabled, created_at, updated_at
     FROM user_notification_preferences
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );
  return normalizeNotificationPreferences(userId, result.rows[0] || {});
}

async function updateUserNotificationPreferences(userId, data = {}) {
  await ensureUserNotificationPreferences(userId);
  if (data.push_enabled !== undefined) {
    await query(
      `UPDATE user_notification_preferences
       SET push_enabled = $1,
           updated_at = NOW()
       WHERE user_id = $2`,
      [!!data.push_enabled, userId]
    );
  }
  const sets = [];
  const params = [];
  const add = (column, value) => { params.push(value); sets.push(`${column} = $${params.length}`); };
  if (data.type_prefs !== undefined) {
    if (!data.type_prefs || typeof data.type_prefs !== 'object') throw new Error('type_prefs must be an object');
    const current = await getUserNotificationPreferences(userId);
    add('type_prefs', JSON.stringify(notifPrefs.normalizeTypePrefs({ ...current.type_prefs, ...data.type_prefs })));
  }
  if (data.daily_reminder_time !== undefined) {
    const t = notifPrefs.cleanTime(data.daily_reminder_time, null);
    if (!t) throw new Error('Reminder time must look like 21:00');
    add('daily_reminder_time', t);
  }
  if (data.quiet_enabled !== undefined) add('quiet_enabled', !!data.quiet_enabled);
  if (data.quiet_from !== undefined) {
    const t = notifPrefs.cleanTime(data.quiet_from, null);
    if (!t) throw new Error('Quiet hours start must look like 23:00');
    add('quiet_from', t);
  }
  if (data.quiet_to !== undefined) {
    const t = notifPrefs.cleanTime(data.quiet_to, null);
    if (!t) throw new Error('Quiet hours end must look like 07:00');
    add('quiet_to', t);
  }
  if (data.time_zone !== undefined) {
    const tz = notifPrefs.cleanTimeZone(data.time_zone);
    if (tz) add('time_zone', tz);
  }
  if (sets.length) {
    params.push(userId);
    try {
      await query(
        `UPDATE user_notification_preferences SET ${sets.join(', ')}, updated_at = NOW() WHERE user_id = $${params.length}`,
        params
      );
    } catch (err) {
      if (isMissingColumn(err)) throw notificationMigrationError();
      throw err;
    }
  }
  return getUserNotificationPreferences(userId);
}

async function createUserNotification(userId, payload = {}) {
  const type = String(payload.type || '').trim();
  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();
  if (!type) throw new Error('Notification type is required');
  if (!title) throw new Error('Notification title is required');
  if (!body) throw new Error('Notification body is required');

  const targetScreen = String(payload.target_screen || '').trim() || null;
  const dedupeKey = String(payload.dedupe_key || '').trim() || null;
  const targetParams = payload.target_params && typeof payload.target_params === 'object' ? payload.target_params : {};
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};

  const insert = await query(
    `INSERT INTO user_notifications (user_id, type, dedupe_key, title, body, target_screen, target_params, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT DO NOTHING
     RETURNING id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at`,
    [userId, type, dedupeKey, title, body, targetScreen, JSON.stringify(targetParams), JSON.stringify(data)]
  );
  const row = insert.rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    type: row.type,
    dedupe_key: row.dedupe_key || null,
    title: row.title,
    body: row.body,
    target_screen: row.target_screen || null,
    target_params: row.target_params || {},
    data: row.data || {},
    is_read: !!row.is_read,
    read_at: row.read_at || null,
    pushed_at: row.pushed_at || null,
    created_at: row.created_at || null,
  };
}

async function markUserNotificationPushed(userId, notificationId) {
  if (!notificationId) return false;
  const result = await query(
    `UPDATE user_notifications
     SET pushed_at = COALESCE(pushed_at, NOW())
     WHERE id = $1
       AND user_id = $2`,
    [notificationId, userId]
  );
  return (result.rowCount || 0) > 0;
}

async function getUnreadNotificationCount(userId) {
  const result = await query(
    `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
     FROM user_notifications
     WHERE user_id = $1
        AND is_read = FALSE
        AND dismissed_at IS NULL`,
    [userId]
  ).catch((err) => {
    if (!isMissingColumn(err)) throw err;
    return query(
      `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
       FROM user_notifications
       WHERE user_id = $1
          AND is_read = FALSE`,
      [userId]
    );
  });
  return collapseNotificationRows(result.rows, { limit: Number.MAX_SAFE_INTEGER, offset: 0 }).length;
}

async function listUserNotifications(userId, options = {}) {
  const limit = Math.min(100, Math.max(1, Number(options.limit || 50)));
  const offset = Math.max(0, Number(options.offset || 0));
  const result = await query(
    `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
     FROM user_notifications
     WHERE user_id = $1
       AND dismissed_at IS NULL
     ORDER BY created_at DESC, id DESC
     LIMIT 500`,
    [userId]
  ).catch((err) => {
    if (!isMissingColumn(err)) throw err;
    return query(
      `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
       FROM user_notifications
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 500`,
      [userId]
    );
  });
  return collapseNotificationRows(result.rows, { limit, offset });
}

async function markUserNotificationRead(userId, notificationId, isRead = true) {
  const existingR = await query(
    `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
     FROM user_notifications
     WHERE id = $1
       AND user_id = $2
     LIMIT 1`,
    [notificationId, userId]
  );
  const existing = normalizeNotification(existingR.rows[0] || null);
  if (!existing) return null;

  const groupKey = getNotificationGroupKey(existing);
  const relatedR = await query(
    `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
     FROM user_notifications
     WHERE user_id = $1`,
    [userId]
  );
  const relatedIds = relatedR.rows
    .map((row) => normalizeNotification(row))
    .filter((row) => getNotificationGroupKey(row) === groupKey)
    .map((row) => Number(row.id))
    .filter((id) => id > 0);
  const targetIds = relatedIds.length ? relatedIds : [Number(notificationId)];

  const result = await query(
    `UPDATE user_notifications
     SET is_read = $1,
          read_at = CASE WHEN $1 THEN NOW() ELSE NULL END
     WHERE user_id = $2
       AND id = ANY($3::bigint[])
     RETURNING id, is_read, read_at`,
    [!!isRead, userId, targetIds]
  );
  const row = result.rows.find((entry) => Number(entry.id) === Number(notificationId)) || result.rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    is_read: !!row.is_read,
    read_at: row.read_at || null,
  };
}

async function markAllUserNotificationsRead(userId, isRead = true) {
  const result = await query(
    `UPDATE user_notifications
     SET is_read = $1,
         read_at = CASE WHEN $1 THEN NOW() ELSE NULL END
     WHERE user_id = $2
       AND is_read <> $1`,
    [!!isRead, userId]
  );
  return Number(result.rowCount || 0);
}

// Hides one notification (and its collapsed duplicates) from the user's list.
async function dismissUserNotification(userId, notificationId) {
  const existingR = await query(
    `SELECT id, user_id, type, dedupe_key, title, body, target_screen, target_params, data, is_read, read_at, pushed_at, created_at
     FROM user_notifications
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [notificationId, userId]
  );
  const existing = normalizeNotification(existingR.rows[0] || null);
  if (!existing) return 0;
  const groupKey = getNotificationGroupKey(existing);
  const relatedR = await query(
    `SELECT id, user_id, type, dedupe_key, data FROM user_notifications WHERE user_id = $1 AND type = $2`,
    [userId, existing.type]
  );
  const ids = relatedR.rows
    .map((row) => normalizeNotification(row))
    .filter((row) => getNotificationGroupKey(row) === groupKey)
    .map((row) => Number(row.id));
  const targetIds = ids.length ? ids : [Number(notificationId)];
  try {
    const result = await query(
      `UPDATE user_notifications SET dismissed_at = NOW()
       WHERE user_id = $1 AND id = ANY($2::bigint[]) AND dismissed_at IS NULL`,
      [userId, targetIds]
    );
    return Math.max(1, Number(result.rowCount || 0));
  } catch (err) {
    if (isMissingColumn(err)) throw notificationMigrationError();
    throw err;
  }
}

async function clearReadUserNotifications(userId) {
  try {
    const result = await query(
      `UPDATE user_notifications SET dismissed_at = NOW()
       WHERE user_id = $1 AND is_read = TRUE AND dismissed_at IS NULL`,
      [userId]
    );
    return Number(result.rowCount || 0);
  } catch (err) {
    if (isMissingColumn(err)) throw notificationMigrationError();
    throw err;
  }
}

async function getAllActiveUsersForNotifications() {
  const result = await query(
    `SELECT
       u.id,
       u.username,
       u.email,
       u.display_name,
       u.role,
       u.currency_code,
       u.locale_code,
       u.is_active,
       COALESCE(p.push_enabled, TRUE) AS push_enabled
     FROM users u
     LEFT JOIN user_notification_preferences p ON p.user_id = u.id
     WHERE u.deleted_at IS NULL
       AND u.is_active = TRUE
     ORDER BY u.id`
  );
  return result.rows.map((row) => ({
    ...normalizeUser({
      ...row,
      id: Number(row.id),
      is_active: !!row.is_active,
    }),
    push_enabled: row.push_enabled !== false,
  }));
}

async function updateUserAdmin(id, data, actorUserId = null) {
  const fields = [];
  const params = [];
  if (data.role !== undefined) {
    params.push(data.role);
    fields.push(`role = $${params.length}`);
  }
  if (data.mobile !== undefined) {
    params.push(data.mobile || null);
    fields.push(`mobile = $${params.length}`);
  }
  if (data.is_active !== undefined) {
    params.push(!!data.is_active);
    fields.push(`is_active = $${params.length}`);
  }
  if (data.display_name !== undefined) {
    params.push(String(data.display_name).trim());
    fields.push(`display_name = $${params.length}`);
  }
  params.push(actorUserId);
  fields.push(`updated_by = $${params.length}`);
  fields.push('updated_at = NOW()');
  if (fields.length === 0) return;
  params.push(id);
  await query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
}

async function resetUserPassword(id, newHash) {
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [newHash, id]);
  return {
    success: true,
    auth_tag: buildUserAuthTagFromHash(newHash),
  };
}

async function softDeleteUser(id, actorUserId) {
  if (!actorUserId) throw new Error('Actor is required');
  const targetResult = await query('SELECT id, role, deleted_at FROM users WHERE id = $1 LIMIT 1', [id]);
  const target = targetResult.rows[0];
  if (!target) throw new Error('User not found');
  if (target.deleted_at) return false;
  if (Number(target.id) === Number(actorUserId) && target.role === 'admin') {
    const adminCountResult = await query(
      "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND deleted_at IS NULL AND is_active = TRUE"
    );
    if (Number(adminCountResult.rows[0]?.count || 0) <= 1) {
      throw new Error('You cannot delete the last active admin account');
    }
  }
  await query(
    `UPDATE users
     SET is_active = FALSE,
         deleted_at = NOW(),
         deleted_by = $2,
         updated_at = NOW(),
         updated_by = $2
     WHERE id = $1`,
    [id, actorUserId]
  );
  return true;
}

async function restoreUser(id, actorUserId) {
  await query(
    `UPDATE users
     SET is_active = TRUE,
         deleted_at = NULL,
         deleted_by = NULL,
         updated_at = NOW(),
         updated_by = $2
     WHERE id = $1`,
    [id, actorUserId]
  );
  return true;
}

async function getPlans() {
  let result;
  try {
    result = await query(
      `SELECT
         p.*,
         COALESCE(array_agg(pp.page_key ORDER BY pp.id) FILTER (WHERE pp.page_key IS NOT NULL), '{}') AS pages
       FROM plans p
       LEFT JOIN plan_pages pp ON pp.plan_id = p.id
       GROUP BY p.id
       ORDER BY p.id`
    );
  } catch (err) {
    if (!isMissingPlanLiveSplitDeleteColumnError(err)) throw err;
    await ensurePlanLiveSplitDeleteColumn();
    result = await query(
      `SELECT
         p.*,
         COALESCE(array_agg(pp.page_key ORDER BY pp.id) FILTER (WHERE pp.page_key IS NOT NULL), '{}') AS pages
       FROM plans p
       LEFT JOIN plan_pages pp ON pp.plan_id = p.id
       GROUP BY p.id
       ORDER BY p.id`
    );
  }
  return result.rows.map((row) => ({
    ...normalizePlan(row),
    id: Number(row.id),
    pages: row.pages || [],
  }));
}

async function createPlan(data) {
  return withTransaction(async (client) => {
    await ensurePlanLiveSplitDeleteColumn(client);
    await ensurePlanLiveSplitNudgeColumns(client);
    if (data.auto_assign_on_signup) {
      await client.query('UPDATE plans SET auto_assign_on_signup = FALSE');
    }
    const result = await client.query(
      `INSERT INTO plans (name, description, price_monthly, price_yearly, is_free, is_active, auto_assign_on_signup, allow_live_split_friend_delete, live_split_nudge_enabled, live_split_nudge_limit, live_split_nudge_limit_period, live_split_nudge_same_friend_daily_limit, ai_query_limit, ai_lookup_mode, voice_ai_enabled, voice_ai_limit, voice_ai_limit_period, live_split_wa_enabled, live_split_wa_limit, live_split_wa_limit_period, live_split_wa_same_friend_daily_limit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
       RETURNING id`,
      [
        data.name,
        data.description || '',
        Number(data.price_monthly || 0),
        Number(data.price_yearly || 0),
        !!data.is_free,
        data.is_active != null ? !!data.is_active : true,
        !!data.auto_assign_on_signup,
        !!data.allow_live_split_friend_delete,
        !!data.live_split_nudge_enabled,
        data.live_split_nudge_limit != null ? Number(data.live_split_nudge_limit) : 0,
        normalizeLiveSplitNudgeLimitPeriod(data.live_split_nudge_limit_period),
        normalizeLiveSplitSameFriendDailyLimit(data.live_split_nudge_same_friend_daily_limit),
        data.ai_query_limit != null ? Number(data.ai_query_limit) : -1,
        normalizeAiLookupMode(data.ai_lookup_mode),
        !!data.voice_ai_enabled,
        data.voice_ai_limit != null ? Number(data.voice_ai_limit) : 0,
        normalizeVoiceAiLimitPeriod(data.voice_ai_limit_period),
        !!data.live_split_wa_enabled,
        data.live_split_wa_limit != null ? Number(data.live_split_wa_limit) : 0,
        normalizeLiveSplitNudgeLimitPeriod(data.live_split_wa_limit_period || 'month'),
        normalizeLiveSplitSameFriendDailyLimit(data.live_split_wa_same_friend_daily_limit),
      ]
    );
    const planId = Number(result.rows[0].id);
    for (const page of (data.pages || [])) {
      await client.query('INSERT INTO plan_pages (plan_id, page_key) VALUES ($1, $2)', [planId, page]);
    }
    return planId;
  });
}

async function updatePlan(id, data) {
  await withTransaction(async (client) => {
    await ensurePlanLiveSplitDeleteColumn(client);
    await ensurePlanLiveSplitNudgeColumns(client);
    const fields = [];
    const params = [];
    if (data.name !== undefined) {
      params.push(data.name);
      fields.push(`name = $${params.length}`);
    }
    if (data.description !== undefined) {
      params.push(data.description);
      fields.push(`description = $${params.length}`);
    }
    if (data.price_monthly !== undefined) {
      params.push(Number(data.price_monthly));
      fields.push(`price_monthly = $${params.length}`);
    }
    if (data.price_yearly !== undefined) {
      params.push(Number(data.price_yearly));
      fields.push(`price_yearly = $${params.length}`);
    }
    if (data.is_free !== undefined) {
      params.push(!!data.is_free);
      fields.push(`is_free = $${params.length}`);
    }
    if (data.is_active !== undefined) {
      params.push(!!data.is_active);
      fields.push(`is_active = $${params.length}`);
    }
    if (data.auto_assign_on_signup !== undefined) {
      if (data.auto_assign_on_signup) {
        await client.query('UPDATE plans SET auto_assign_on_signup = FALSE WHERE id != $1', [id]);
      }
      params.push(!!data.auto_assign_on_signup);
      fields.push(`auto_assign_on_signup = $${params.length}`);
    }
    if (data.allow_live_split_friend_delete !== undefined) {
      params.push(!!data.allow_live_split_friend_delete);
      fields.push(`allow_live_split_friend_delete = $${params.length}`);
    }
    if (data.live_split_nudge_enabled !== undefined) {
      params.push(!!data.live_split_nudge_enabled);
      fields.push(`live_split_nudge_enabled = $${params.length}`);
    }
    if (data.live_split_nudge_limit !== undefined) {
      params.push(Number(data.live_split_nudge_limit));
      fields.push(`live_split_nudge_limit = $${params.length}`);
    }
    if (data.live_split_nudge_limit_period !== undefined) {
      params.push(normalizeLiveSplitNudgeLimitPeriod(data.live_split_nudge_limit_period));
      fields.push(`live_split_nudge_limit_period = $${params.length}`);
    }
    if (data.live_split_nudge_same_friend_daily_limit !== undefined) {
      params.push(normalizeLiveSplitSameFriendDailyLimit(data.live_split_nudge_same_friend_daily_limit));
      fields.push(`live_split_nudge_same_friend_daily_limit = $${params.length}`);
    }
    if (data.live_split_wa_enabled !== undefined) {
      params.push(!!data.live_split_wa_enabled);
      fields.push(`live_split_wa_enabled = $${params.length}`);
    }
    if (data.live_split_wa_limit !== undefined) {
      params.push(Number(data.live_split_wa_limit) || 0);
      fields.push(`live_split_wa_limit = $${params.length}`);
    }
    if (data.live_split_wa_limit_period !== undefined) {
      params.push(normalizeLiveSplitNudgeLimitPeriod(data.live_split_wa_limit_period));
      fields.push(`live_split_wa_limit_period = $${params.length}`);
    }
    if (data.live_split_wa_same_friend_daily_limit !== undefined) {
      params.push(normalizeLiveSplitSameFriendDailyLimit(data.live_split_wa_same_friend_daily_limit));
      fields.push(`live_split_wa_same_friend_daily_limit = $${params.length}`);
    }
    if (data.ai_query_limit !== undefined) {
      params.push(Number(data.ai_query_limit));
      fields.push(`ai_query_limit = $${params.length}`);
    }
    if (data.ai_lookup_mode !== undefined) {
      params.push(normalizeAiLookupMode(data.ai_lookup_mode));
      fields.push(`ai_lookup_mode = $${params.length}`);
    }
    if (data.voice_ai_enabled !== undefined) {
      params.push(!!data.voice_ai_enabled);
      fields.push(`voice_ai_enabled = $${params.length}`);
    }
    if (data.voice_ai_limit !== undefined) {
      params.push(Number(data.voice_ai_limit));
      fields.push(`voice_ai_limit = $${params.length}`);
    }
    if (data.voice_ai_limit_period !== undefined) {
      params.push(normalizeVoiceAiLimitPeriod(data.voice_ai_limit_period));
      fields.push(`voice_ai_limit_period = $${params.length}`);
    }
    if (fields.length > 0) {
      params.push(id);
      await client.query(`UPDATE plans SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
    }
    if (data.pages !== undefined) {
      await client.query('DELETE FROM plan_pages WHERE plan_id = $1', [id]);
      for (const page of data.pages) {
        await client.query('INSERT INTO plan_pages (plan_id, page_key) VALUES ($1, $2)', [id, page]);
      }
    }
  });
}

async function deletePlan(id) {
  await withTransaction(async (client) => {
    await client.query('DELETE FROM plan_pages WHERE plan_id = $1', [id]);
    await client.query('DELETE FROM plans WHERE id = $1', [id]);
  });
}

async function getSubscriptions() {
  const result = await query(
    `SELECT
       s.*,
       u.username,
       u.email,
       u.display_name,
       p.name AS plan_name
     FROM user_subscriptions s
     JOIN users u ON u.id = s.user_id
     JOIN plans p ON p.id = s.plan_id
     ORDER BY s.id DESC`
  );
  return result.rows.map((row) => ({
    ...normalizeSubscription(row),
    username: row.username,
    email: row.email,
    display_name: row.display_name,
    plan_name: row.plan_name,
  }));
}

async function createSubscription(data) {
  const result = await query(
    `INSERT INTO user_subscriptions (user_id, plan_id, billing_cycle, start_date, end_date, status)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      data.user_id,
      data.plan_id,
      data.billing_cycle || 'monthly',
      data.start_date,
      data.end_date || null,
      data.status || 'active',
    ]
  );
  return Number(result.rows[0].id);
}

async function assignSignupPlanToUser(userId) {
  const planResult = await query(
    `SELECT id
     FROM plans
     WHERE is_active = TRUE AND auto_assign_on_signup = TRUE
     ORDER BY id DESC
     LIMIT 1`
  );
  const plan = planResult.rows[0];
  if (!plan) return null;

  const existing = await query(
    `SELECT id
     FROM user_subscriptions
     WHERE user_id = $1 AND status = 'active'
     LIMIT 1`,
    [userId]
  );
  if (existing.rows[0]) return null;

  return createSubscription({
    user_id: userId,
    plan_id: Number(plan.id),
    billing_cycle: 'lifetime',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: null,
    status: 'active',
  });
}

async function updateSubscription(id, data) {
  const fields = [];
  const params = [];
  if (data.status !== undefined) {
    params.push(data.status);
    fields.push(`status = $${params.length}`);
  }
  if (data.end_date !== undefined) {
    params.push(data.end_date || null);
    fields.push(`end_date = $${params.length}`);
  }
  if (data.billing_cycle !== undefined) {
    params.push(data.billing_cycle);
    fields.push(`billing_cycle = $${params.length}`);
  }
  if (data.plan_id !== undefined) {
    params.push(data.plan_id);
    fields.push(`plan_id = $${params.length}`);
  }
  if (fields.length === 0) return;
  params.push(id);
  await query(`UPDATE user_subscriptions SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
}

async function deleteSubscription(id) {
  await query('DELETE FROM user_subscriptions WHERE id = $1', [id]);
}

async function getUserAccessiblePages(userId) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  const user = userResult.rows[0];
  if (!user) return ['dashboard'];
  if (user.role === 'admin') {
    return [...ADMIN_ACCESS_PAGES];
  }

  const pages = new Set(['dashboard']);
  const result = await query(
    `SELECT DISTINCT pp.page_key
     FROM plan_pages pp
     JOIN plans p ON p.id = pp.plan_id
     LEFT JOIN user_subscriptions s
       ON s.plan_id = p.id
      AND s.user_id = $1
      AND s.status = 'active'
      AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
     WHERE (p.is_free = TRUE AND p.is_active = TRUE) OR s.id IS NOT NULL`,
    [userId]
  );
  for (const row of result.rows) {
    pages.add(row.page_key);
  }
  if (pages.has('ailookup')) {
    const modes = await getUserAiLookupModes(userId);
    if (!modes.offline && !modes.online) pages.delete('ailookup');
  }
  if (pages.has('tracker')) pages.add('habittracker');
  return [...pages];
}

async function getUserAiLookupModes(userId) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  const user = userResult.rows[0];
  if (!user) return aiLookupModesFromMode('none');
  if (user.role === 'admin') return aiLookupModesFromMode('both');

  const result = await query(
    `SELECT p.ai_lookup_mode
     FROM plans p
     JOIN plan_pages pp
       ON pp.plan_id = p.id
      AND pp.page_key = 'ailookup'
     LEFT JOIN user_subscriptions s
       ON s.plan_id = p.id
      AND s.user_id = $1
      AND s.status = 'active'
      AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
     WHERE (p.is_free = TRUE AND p.is_active = TRUE) OR s.id IS NOT NULL`,
    [userId]
  );

  let allowOffline = false;
  let allowOnline = false;
  for (const row of result.rows) {
    const modes = aiLookupModesFromMode(row.ai_lookup_mode);
    allowOffline = allowOffline || modes.offline;
    allowOnline = allowOnline || modes.online;
  }
  if (allowOffline && allowOnline) return aiLookupModesFromMode('both');
  if (allowOnline) return aiLookupModesFromMode('online');
  if (allowOffline) return aiLookupModesFromMode('offline');
  return aiLookupModesFromMode('none');
}

function usageRangeStart(period = 'day') {
  const now = new Date();
  const start = new Date(now);
  if (period === 'year') {
    start.setMonth(0, 1);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === 'month') {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === 'week') {
    const day = start.getDay();
    const diff = (day + 6) % 7;
    start.setDate(start.getDate() - diff);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  start.setHours(0, 0, 0, 0);
  return start;
}

async function ensureVoiceAiUsageTable() {
  await query(
    `CREATE TABLE IF NOT EXISTS voice_ai_usage (
       id BIGSERIAL PRIMARY KEY,
       user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       feature_key TEXT NOT NULL DEFAULT 'expense_voice',
       source_mode TEXT,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  await query(
    `CREATE INDEX IF NOT EXISTS idx_voice_ai_usage_user_created
     ON voice_ai_usage (user_id, created_at DESC)`
  );
}

async function ensureLiveSplitNudgeUsageTable() {
  await query(
    `CREATE TABLE IF NOT EXISTS live_split_nudge_usage (
       id BIGSERIAL PRIMARY KEY,
       user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       friend_id BIGINT REFERENCES friends(id) ON DELETE SET NULL,
       live_split_friend_id BIGINT REFERENCES live_split_friends(id) ON DELETE SET NULL,
       direction TEXT NOT NULL DEFAULT 'they_owe_me',
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  await query(
    `ALTER TABLE live_split_nudge_usage
     ADD COLUMN IF NOT EXISTS live_split_friend_id BIGINT REFERENCES live_split_friends(id) ON DELETE SET NULL`
  );
  await query(
    `CREATE INDEX IF NOT EXISTS idx_live_split_nudge_usage_user_created
     ON live_split_nudge_usage (user_id, created_at DESC)`
  );
  await query(
    `CREATE INDEX IF NOT EXISTS idx_live_split_nudge_usage_user_live_friend_created
     ON live_split_nudge_usage (user_id, live_split_friend_id, created_at DESC)`
  );
}

async function getUserLiveSplitAccess(userId) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  const user = userResult.rows[0];
  const emptyNudge = {
    enabled: false,
    limit: 0,
    period: 'day',
    same_friend_daily_limit: 1,
    used: 0,
    remaining: 0,
    unlimited: false,
    can_use: false,
    is_admin: false,
    message: 'Live Split nudges are not included in your current plan.',
  };
  if (!user) return { delete_friend: false, nudge: emptyNudge };
  if (user.role === 'admin') {
    return {
      delete_friend: true,
      nudge: {
        enabled: true,
        limit: -1,
        period: 'day',
        same_friend_daily_limit: -1,
        used: 0,
        remaining: -1,
        unlimited: true,
        can_use: true,
        is_admin: true,
        message: 'Admin account - unlimited Live Split nudges.',
      },
    };
  }

  let result;
  try {
    result = await query(
      `SELECT p.allow_live_split_friend_delete, p.live_split_nudge_enabled, p.live_split_nudge_limit, p.live_split_nudge_limit_period, p.live_split_nudge_same_friend_daily_limit, p.name
       FROM plans p
       JOIN plan_pages pp
         ON pp.plan_id = p.id
        AND pp.page_key = 'livesplit'
       LEFT JOIN user_subscriptions s
         ON s.plan_id = p.id
        AND s.user_id = $1
        AND s.status = 'active'
        AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
       WHERE (p.is_free = TRUE AND p.is_active = TRUE) OR s.id IS NOT NULL`,
      [userId]
    );
  } catch (err) {
    if (!isMissingPlanLiveSplitDeleteColumnError(err) && !isMissingPlanLiveSplitNudgeColumnError(err)) throw err;
    await ensurePlanLiveSplitDeleteColumn();
    await ensurePlanLiveSplitNudgeColumns();
    result = await query(
      `SELECT p.allow_live_split_friend_delete, p.live_split_nudge_enabled, p.live_split_nudge_limit, p.live_split_nudge_limit_period, p.live_split_nudge_same_friend_daily_limit, p.name
       FROM plans p
       JOIN plan_pages pp
         ON pp.plan_id = p.id
        AND pp.page_key = 'livesplit'
       LEFT JOIN user_subscriptions s
         ON s.plan_id = p.id
        AND s.user_id = $1
        AND s.status = 'active'
        AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
       WHERE (p.is_free = TRUE AND p.is_active = TRUE) OR s.id IS NOT NULL`,
      [userId]
    );
  }

  const deleteFriend = result.rows.some((row) => !!row.allow_live_split_friend_delete);
  const nudgeRows = result.rows.filter((row) => !!row.live_split_nudge_enabled);
  if (!nudgeRows.length) {
    return {
      delete_friend: deleteFriend,
      nudge: {
        ...emptyNudge,
        plan_name: result.rows[0]?.name || null,
      },
    };
  }
  const periodPriority = { day: 0, week: 1, month: 2, year: 3 };
  const chosen = nudgeRows.reduce((best, row) => {
    if (!best) return row;
    const bestLimit = Number(best.live_split_nudge_limit || 0);
    const rowLimit = Number(row.live_split_nudge_limit || 0);
    if (bestLimit === -1) return best;
    if (rowLimit === -1) return row;
    if (rowLimit > bestLimit) return row;
    if (rowLimit < bestLimit) return best;
    const bestPeriod = normalizeLiveSplitNudgeLimitPeriod(best.live_split_nudge_limit_period);
    const rowPeriod = normalizeLiveSplitNudgeLimitPeriod(row.live_split_nudge_limit_period);
    return (periodPriority[rowPeriod] || 0) > (periodPriority[bestPeriod] || 0) ? row : best;
  }, null);
  const limit = Number(chosen?.live_split_nudge_limit || 0);
  const period = normalizeLiveSplitNudgeLimitPeriod(chosen?.live_split_nudge_limit_period);
  const sameFriendDailyLimit = normalizeLiveSplitSameFriendDailyLimit(chosen?.live_split_nudge_same_friend_daily_limit);
  if (limit === -1) {
    return {
      delete_friend: deleteFriend,
      nudge: {
        enabled: true,
        limit: -1,
        period,
        same_friend_daily_limit: sameFriendDailyLimit,
        used: 0,
        remaining: -1,
        unlimited: true,
        can_use: true,
        is_admin: false,
        plan_name: chosen?.name || null,
        message: `Unlimited Live Split nudges on your ${chosen?.name || 'plan'}.`,
      },
    };
  }
  if (!(limit > 0)) {
    return {
      delete_friend: deleteFriend,
      nudge: {
        enabled: false,
        limit,
        period,
        same_friend_daily_limit: sameFriendDailyLimit,
        used: 0,
        remaining: 0,
        unlimited: false,
        can_use: false,
        is_admin: false,
        plan_name: chosen?.name || null,
        message: 'Live Split nudges are not included in your current plan.',
      },
    };
  }
  const rangeStart = usageRangeStart(period);
  let usageResult;
  try {
    usageResult = await query(
      `SELECT COUNT(*)::int AS used
       FROM live_split_nudge_usage
       WHERE user_id = $1
         AND created_at >= $2`,
      [userId, rangeStart.toISOString()]
    );
  } catch (err) {
    if (!isMissingLiveSplitNudgeUsageTableError(err)) throw err;
    await ensureLiveSplitNudgeUsageTable();
    usageResult = await query(
      `SELECT COUNT(*)::int AS used
       FROM live_split_nudge_usage
       WHERE user_id = $1
         AND created_at >= $2`,
      [userId, rangeStart.toISOString()]
    );
  }
  const used = Number(usageResult.rows[0]?.used || 0);
  const remaining = Math.max(0, limit - used);
  return {
    delete_friend: deleteFriend,
    nudge: {
      enabled: true,
      limit,
      period,
      same_friend_daily_limit: sameFriendDailyLimit,
      used,
      remaining,
      unlimited: false,
      can_use: remaining > 0,
      is_admin: false,
      plan_name: chosen?.name || null,
      message: `${remaining} Live Split nudge${remaining === 1 ? '' : 's'} remaining this ${period}.`,
    },
  };
}

async function getUserVoiceAiAccess(userId) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  const user = userResult.rows[0];
  if (!user) {
    return { enabled: false, limit: 0, period: 'day', used: 0, remaining: 0, unlimited: false, can_use: false, is_admin: false, message: 'Voice AI is not available.' };
  }
  if (user.role === 'admin') {
    return { enabled: true, limit: -1, period: 'day', used: 0, remaining: -1, unlimited: true, can_use: true, is_admin: true, message: 'Admin account - unlimited voice AI.' };
  }
  const planResult = await query(
    `SELECT p.name, p.voice_ai_enabled, p.voice_ai_limit, p.voice_ai_limit_period
     FROM user_subscriptions s
     JOIN plans p ON p.id = s.plan_id
     WHERE s.user_id = $1
       AND s.status = 'active'
       AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
     ORDER BY s.id DESC
     LIMIT 1`,
    [userId]
  );
  const plan = planResult.rows[0] || null;
  const enabled = !!plan?.voice_ai_enabled;
  const limit = plan?.voice_ai_limit != null ? Number(plan.voice_ai_limit) : 0;
  const period = normalizeVoiceAiLimitPeriod(plan?.voice_ai_limit_period);
  if (!enabled || limit === 0) {
    return {
      enabled: false,
      limit,
      period,
      used: 0,
      remaining: 0,
      unlimited: false,
      can_use: false,
      is_admin: false,
      plan_name: plan?.name || null,
      message: 'Voice AI is not included in your current plan.',
    };
  }
  if (limit === -1) {
    return {
      enabled: true,
      limit: -1,
      period,
      used: 0,
      remaining: -1,
      unlimited: true,
      can_use: true,
      is_admin: false,
      plan_name: plan?.name || null,
      message: `Unlimited voice AI on your ${plan?.name || 'plan'}.`,
    };
  }
  const rangeStart = usageRangeStart(period);
  let usageResult;
  try {
    usageResult = await query(
      `SELECT COUNT(*)::int AS used
       FROM voice_ai_usage
       WHERE user_id = $1
         AND created_at >= $2`,
      [userId, rangeStart.toISOString()]
    );
  } catch (err) {
    if (!isMissingVoiceAiUsageTableError(err)) throw err;
    await ensureVoiceAiUsageTable();
    usageResult = await query(
      `SELECT COUNT(*)::int AS used
       FROM voice_ai_usage
       WHERE user_id = $1
         AND created_at >= $2`,
      [userId, rangeStart.toISOString()]
    );
  }
  const used = Number(usageResult.rows[0]?.used || 0);
  const remaining = Math.max(0, limit - used);
  return {
    enabled: true,
    limit,
    period,
    used,
    remaining,
    unlimited: false,
    can_use: remaining > 0,
    is_admin: false,
    plan_name: plan?.name || null,
    message: `${remaining} voice AI use${remaining === 1 ? '' : 's'} remaining this ${period}.`,
  };
}

async function consumeUserVoiceAiUsage(userId, featureKey = 'expense_voice', sourceMode = null) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  if (userResult.rows[0]?.role === 'admin') return true;
  const params = [userId, String(featureKey || 'expense_voice').trim() || 'expense_voice', sourceMode ? String(sourceMode).trim() : null];
  try {
    await query(
      `INSERT INTO voice_ai_usage (user_id, feature_key, source_mode)
       VALUES ($1, $2, $3)`,
      params
    );
  } catch (err) {
    if (!isMissingVoiceAiUsageTableError(err)) throw err;
    await ensureVoiceAiUsageTable();
    await query(
      `INSERT INTO voice_ai_usage (user_id, feature_key, source_mode)
       VALUES ($1, $2, $3)`,
      params
    );
  }
  return true;
}

async function consumeUserLiveSplitNudgeUsage(userId, friendId = null, direction = 'they_owe_me', options = {}) {
  const userResult = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
  if (userResult.rows[0]?.role === 'admin') return true;
  const liveSplitFriendId = Number(options?.live_split_friend_id || 0) > 0 ? Number(options.live_split_friend_id) : null;
  const params = [
    userId,
    Number(friendId || 0) > 0 ? Number(friendId) : null,
    liveSplitFriendId,
    String(direction || 'they_owe_me').trim().toLowerCase() === 'i_owe_them' ? 'i_owe_them' : 'they_owe_me',
  ];
  try {
    await query(
      `INSERT INTO live_split_nudge_usage (user_id, friend_id, live_split_friend_id, direction)
       VALUES ($1, $2, $3, $4)`,
      params
    );
  } catch (err) {
    if (!isMissingLiveSplitNudgeUsageSchemaError(err)) throw err;
    await ensureLiveSplitNudgeUsageTable();
    await query(
      `INSERT INTO live_split_nudge_usage (user_id, friend_id, live_split_friend_id, direction)
       VALUES ($1, $2, $3, $4)`,
      params
    );
  }
  return true;
}

async function countUserLiveSplitNudgesForFriendOnDay(userId, friendId, dayStart = null, options = {}) {
  const uid = Number(userId || 0);
  const fid = Number(friendId || 0);
  const liveSplitFriendId = Number(options?.live_split_friend_id || 0);
  if (!(uid > 0) || !(fid > 0) && !(liveSplitFriendId > 0)) return 0;
  const rangeStart = dayStart instanceof Date ? dayStart : usageRangeStart('day');
  const queryText = liveSplitFriendId > 0
    ? `SELECT COUNT(*)::int AS used
       FROM live_split_nudge_usage
       WHERE user_id = $1
         AND live_split_friend_id = $2
         AND created_at >= $3`
    : `SELECT COUNT(*)::int AS used
       FROM live_split_nudge_usage
       WHERE user_id = $1
         AND friend_id = $2
         AND created_at >= $3`;
  const queryParams = [uid, liveSplitFriendId > 0 ? liveSplitFriendId : fid, rangeStart.toISOString()];
  let result;
  try {
    result = await query(queryText, queryParams);
  } catch (err) {
    if (!isMissingLiveSplitNudgeUsageSchemaError(err)) throw err;
    await ensureLiveSplitNudgeUsageTable();
    result = await query(queryText, queryParams);
  }
  return Number(result.rows[0]?.used || 0);
}

async function generateOtp(userId, purpose, channel) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  await withTransaction(async (client) => {
    await client.query(
      'UPDATE otps SET used = TRUE WHERE user_id = $1 AND purpose = $2 AND used = FALSE',
      [userId, purpose]
    );
    await client.query(
      `INSERT INTO otps (user_id, otp_code, purpose, channel, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, code, purpose, channel || 'email', expiresAt]
    );
  });
  return code;
}

async function createPasswordReset(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await withTransaction(async (client) => {
    await client.query(
      'UPDATE password_resets SET used = TRUE WHERE user_id = $1 AND used = FALSE',
      [userId]
    );
    await client.query(
      `INSERT INTO password_resets (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, token, expiresAt]
    );
  });
  return token;
}

async function useOtp(userId, code, purpose) {
  const result = await query(
    `SELECT id
     FROM otps
     WHERE user_id = $1
       AND otp_code = $2
       AND purpose = $3
       AND used = FALSE
       AND expires_at > NOW()
     ORDER BY id DESC
     LIMIT 1`,
    [userId, String(code || '').trim(), purpose]
  );
  const otp = result.rows[0];
  if (!otp) return false;
  await query('UPDATE otps SET used = TRUE WHERE id = $1', [otp.id]);
  return true;
}

async function getPasswordResetByToken(token) {
  const result = await query(
    `SELECT *
     FROM password_resets
     WHERE token = $1
       AND used = FALSE
       AND expires_at > NOW()
     LIMIT 1`,
    [token]
  );
  return result.rows[0] || null;
}

async function usePasswordReset(token, newHash) {
  return withTransaction(async (client) => {
    const resetResult = await client.query(
      `SELECT *
       FROM password_resets
       WHERE token = $1
         AND used = FALSE
         AND expires_at > NOW()
       LIMIT 1`,
      [token]
    );
    const reset = resetResult.rows[0];
    if (!reset) return false;

    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, reset.user_id]);
    await client.query('UPDATE password_resets SET used = TRUE WHERE id = $1', [reset.id]);
    return true;
  });
}

module.exports = {
  ensureMobileAuthSessionsTable,
  createUser,
  findUserByUsername,
  findUserByEmail,
  findUserByAppleUserId,
  findUserByMobile,
  findUserById,
  verifyPassword,
  getUserAuthTag,
  createMobileAuthSession,
  getMobileAuthSession,
  touchMobileAuthSession,
  refreshMobileAuthSessionAuthTag,
  revokeMobileAuthSession,
  revokeOtherMobileAuthSessions,
  listMobileAuthSessions,
  listBrowserSessions,
  revokeBrowserSession,
  revokeOtherBrowserSessions,
  updateUserProfile,
  changeUserPassword,
  getAllUsers,
  getBasicUsersByIds,
  getAllActiveUsersForEmail,
  getAllActiveUsersForNotifications,
  markEmailNotificationSent,
  hasEmailNotificationBeenSent,
  normalizeExpoPushToken,
  upsertPushDeviceToken,
  deactivatePushDeviceToken,
  deactivatePushDeviceTokens,
  getAdminPushUsers,
  getPushTokensForUsers,
  getLatestPushDeviceForUser,
  ensureUserNotificationPreferences,
  getUserNotificationPreferences,
  updateUserNotificationPreferences,
  dismissUserNotification,
  clearReadUserNotifications,
  createUserNotification,
  markUserNotificationPushed,
  getUnreadNotificationCount,
  listUserNotifications,
  markUserNotificationRead,
  markAllUserNotificationsRead,
  updateUserAdmin,
  resetUserPassword,
  softDeleteUser,
  restoreUser,
  getPlans,
  createPlan,
  updatePlan,
  deletePlan,
  getUserAiLookupModes,
  getUserLiveSplitAccess,
  usageRangeStart,
  ensurePlanLiveSplitNudgeColumns,
  getUserVoiceAiAccess,
  consumeUserLiveSplitNudgeUsage,
  countUserLiveSplitNudgesForFriendOnDay,
  consumeUserVoiceAiUsage,
  getSubscriptions,
  createSubscription,
  assignSignupPlanToUser,
  updateSubscription,
  deleteSubscription,
  getUserAccessiblePages,
  generateOtp,
  createPasswordReset,
  useOtp,
  getPasswordResetByToken,
  usePasswordReset,
};
