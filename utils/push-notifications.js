const pgAuth = require('../db/postgres-auth');

function chunkArray(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function normalizeMessagePayload(payload = {}) {
  const title = String(payload.title || '').trim();
  const body = String(payload.body || payload.message || '').trim();
  if (!title) throw new Error('Notification title is required');
  if (!body) throw new Error('Notification message is required');
  if (title.length > 80) throw new Error('Notification title must be 80 characters or fewer');
  if (body.length > 250) throw new Error('Notification message must be 250 characters or fewer');
  return {
    title,
    body,
    data: payload.data && typeof payload.data === 'object' ? payload.data : {},
    badge: Number.isFinite(Number(payload.badge)) ? Math.max(0, Math.trunc(Number(payload.badge))) : undefined,
  };
}

function isExpoPushToken(token) {
  return /^(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/.test(String(token || '').trim());
}

function getFcmErrorCode(error) {
  const code = String(error?.code || error?.errorInfo?.code || '').trim();
  if (code) return code;
  const message = String(error?.message || '').trim().toLowerCase();
  if (message.includes('registration-token-not-registered')) return 'messaging/registration-token-not-registered';
  if (message.includes('invalid-registration-token')) return 'messaging/invalid-registration-token';
  return '';
}

function isTerminalPushFailure(result) {
  const token = String(result?.meta?.to || '').trim();
  if (!token) return false;
  if (result?.success) return false;

  if (result?.provider === 'expo') {
    const expoError = String(
      result?.response?.details?.error
      || result?.response?.error
      || result?.error
      || ''
    ).trim();
    return ['DeviceNotRegistered', 'MismatchSenderId'].includes(expoError);
  }

  if (result?.provider === 'fcm') {
    const errorCode = String(
      result?.response?.code
      || result?.response?.error_code
      || result?.response?.errorCode
      || ''
    ).trim();
    return [
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
      'UNREGISTERED',
    ].includes(errorCode);
  }

  if (result?.provider === 'validation') {
    return /invalid|missing/i.test(String(result?.error || ''));
  }

  return false;
}

async function retireInvalidPushTokens(results = []) {
  const deadTokens = [...new Set(
    (Array.isArray(results) ? results : [])
      .filter((result) => isTerminalPushFailure(result))
      .map((result) => String(result?.meta?.to || '').trim())
      .filter(Boolean)
  )];
  if (!deadTokens.length) return 0;
  try {
    return await pgAuth.deactivatePushDeviceTokens(deadTokens);
  } catch (_err) {
    return 0;
  }
}

// Send via Expo (legacy fallback for any remaining Expo tokens)
async function sendViaExpo(messages) {
  if (!messages.length) return { sent: 0, errors: [], tickets: [], results: [] };

  const expoHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
  };

  const errors = [];
  const tickets = [];
  const results = [];

  for (const batch of chunkArray(messages, 100)) {
    let response;
    try {
      response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: expoHeaders,
        body: JSON.stringify(batch.map((item) => item.message)),
      });
    } catch (err) {
      errors.push(err.message || 'Push send request failed');
      continue;
    }

    let payload;
    try { payload = await response.json(); } catch (_) { payload = null; }

    if (!response.ok) {
      errors.push(payload?.errors?.map((e) => e?.message).filter(Boolean).join(', ') || `Push send failed with HTTP ${response.status}`);
      continue;
    }

    const ticketData = Array.isArray(payload?.data) ? payload.data : [];
    ticketData.forEach((ticket, index) => {
      tickets.push({ meta: batch[index]?.meta || null, ticket: ticket || null });
      results.push({
        provider: 'expo',
        success: ticket?.status === 'ok',
        provider_message_id: ticket?.id || null,
        error: ticket?.status === 'error' ? (ticket?.message || ticket?.details?.error || 'Expo push failed') : null,
        response: ticket || {},
        meta: batch[index]?.meta || null,
      });
    });
  }

  const ticketErrors = tickets
    .filter((e) => e?.ticket?.status === 'error')
    .map((e) => e?.ticket?.message || e?.ticket?.details?.error)
    .filter(Boolean);

  return { sent: messages.length, errors: [...errors, ...ticketErrors], tickets, results };
}

// Send via Firebase Cloud Messaging directly
async function sendViaFcm(messages) {
  if (!messages.length) return { sent: 0, errors: [], results: [] };

  let messaging;
  try {
    const { getMessaging } = require('./firebase');
    messaging = getMessaging();
  } catch (err) {
    return { sent: 0, errors: [`Firebase not configured: ${err.message}`], results: [] };
  }

  const errors = [];
  let sent = 0;
  const results = [];

  // FCM sendEach supports up to 500 messages per batch
  for (const batch of chunkArray(messages, 500)) {
    const fcmMessages = batch.map((item) => {
      const msg = {
        token: item.meta.to,
        notification: {
          title: item.message.title,
          body: item.message.body,
        },
        data: Object.fromEntries(
          Object.entries(item.message.data || {})
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])
        ),
      };

      if (item.meta.platform === 'android') {
        msg.android = {
          priority: 'high',
          notification: { channelId: 'default', sound: 'default' },
        };
      } else if (item.meta.platform === 'ios') {
        msg.apns = {
          payload: {
            aps: {
              sound: 'default',
              ...(item.message.badge != null ? { badge: item.message.badge } : {}),
            },
          },
        };
      }

      return msg;
    });

    try {
      const result = await messaging.sendEach(fcmMessages);
      sent += result.successCount || 0;
      (result.responses || []).forEach((resp, i) => {
        results.push({
          provider: 'fcm',
          success: !!resp?.success,
          provider_message_id: resp?.messageId || null,
          error: resp?.success ? null : (resp?.error?.message || 'FCM send failed'),
          response: {
            success: !!resp?.success,
            messageId: resp?.messageId || null,
            error: resp?.error?.message || null,
            code: getFcmErrorCode(resp?.error),
          },
          meta: batch[i]?.meta || null,
        });
        if (!resp.success && resp.error) {
          errors.push(`Token ${batch[i]?.meta?.to?.slice(0, 20)}...: ${resp.error.message}`);
        }
      });
    } catch (err) {
      errors.push(err.message || 'FCM batch send failed');
      batch.forEach((item) => {
        results.push({
          provider: 'fcm',
          success: false,
          provider_message_id: null,
          error: err.message || 'FCM batch send failed',
          response: {},
          meta: item?.meta || null,
        });
      });
    }
  }

  return { sent, errors, results };
}

async function sendExpoPushNotifications(messages = []) {
  const normalized = [];
  const results = [];

  for (const entry of (Array.isArray(messages) ? messages : [])) {
    const to = String(entry?.to || '').trim();
    const extraMeta = entry?.meta && typeof entry.meta === 'object' ? entry.meta : {};
    const meta = {
      ...extraMeta,
      to: to || null,
      user_id: entry?.user_id != null ? Number(entry.user_id) : null,
      notification_id: entry?.notification_id != null ? Number(entry.notification_id) : null,
      platform: String(entry?.platform || '').trim().toLowerCase() || null,
    };

    if (!to) {
      results.push({
        provider: 'validation',
        success: false,
        provider_message_id: null,
        error: 'Missing device token',
        response: {},
        meta,
      });
      continue;
    }

    let base;
    try {
      base = normalizeMessagePayload(entry);
    } catch (err) {
      results.push({
        provider: 'validation',
        success: false,
        provider_message_id: null,
        error: err?.message || 'Invalid notification payload',
        response: {},
        meta,
      });
      continue;
    }

    normalized.push({
      meta,
      message: {
        to,
        title: base.title,
        body: base.body,
        data: base.data,
        badge: base.badge,
        sound: 'default',
        priority: 'high',
      },
    });
  }

  if (!normalized.length) {
    return { ok: results.length === 0, sent: 0, errors: results.map((item) => item.error).filter(Boolean), tickets: [], receipts: [], results };
  }

  // Route by token type: FCM tokens go directly, Expo tokens go via Expo relay
  const fcmMessages = normalized.filter((m) => !isExpoPushToken(m.meta.to));
  const expoMessages = normalized.filter((m) => isExpoPushToken(m.meta.to));

  const [fcmSettled, expoSettled] = await Promise.allSettled([
    sendViaFcm(fcmMessages),
    sendViaExpo(expoMessages),
  ]);

  const fcmResult = fcmSettled.status === 'fulfilled'
    ? fcmSettled.value
    : {
        sent: 0,
        errors: [fcmSettled.reason?.message || 'FCM send failed'],
        results: fcmMessages.map((item) => ({
          provider: 'fcm',
          success: false,
          provider_message_id: null,
          error: fcmSettled.reason?.message || 'FCM send failed',
          response: {},
          meta: item.meta,
        })),
      };
  const expoResult = expoSettled.status === 'fulfilled'
    ? expoSettled.value
    : {
        sent: 0,
        errors: [expoSettled.reason?.message || 'Expo send failed'],
        tickets: [],
        results: expoMessages.map((item) => ({
          provider: 'expo',
          success: false,
          provider_message_id: null,
          error: expoSettled.reason?.message || 'Expo send failed',
          response: {},
          meta: item.meta,
        })),
      };

  const allErrors = [
    ...results.map((item) => item.error).filter(Boolean),
    ...(fcmResult.errors || []),
    ...(expoResult.errors || []),
  ];
  const totalSent = (fcmResult.sent || 0) + (expoResult.sent || 0);
  const allResults = [...results, ...(fcmResult.results || []), ...(expoResult.results || [])];

  await retireInvalidPushTokens(allResults);

  return {
    ok: allErrors.length === 0,
    sent: totalSent,
    errors: allErrors,
    tickets: expoResult.tickets || [],
    receipts: [],
    results: allResults,
  };
}

module.exports = {
  normalizeMessagePayload,
  sendExpoPushNotifications,
};
