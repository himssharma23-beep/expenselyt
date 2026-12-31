// "Today" in the user's own time zone. Web and mobile send the device time zone in X-Client-Timezone; the middleware
// keeps it for the rest of the request (routes and db code alike), so todayIso() is the user's calendar day. A user in
// Canada at 9 pm on 31 Dec gets '…-12-31', not the server's (UTC or India) '…-01-01'. Outside a request, such as
// scheduled jobs, it falls back to the server's local date as before.
const { AsyncLocalStorage } = require('node:async_hooks');

const store = new AsyncLocalStorage();
const zoneCache = new Map();

function validTimeZone(value) {
  const tz = String(value || '').trim();
  if (!tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return '';
  if (zoneCache.has(tz)) return zoneCache.get(tz);
  let ok = '';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    ok = tz;
  } catch (_err) { ok = ''; }
  if (zoneCache.size < 500) zoneCache.set(tz, ok);
  return ok;
}

function requestTimeZoneMiddleware(req, _res, next) {
  const timeZone = validTimeZone(req.get ? req.get('x-client-timezone') : req.headers?.['x-client-timezone']);
  store.run({ timeZone }, next);
}

function requestTimeZone() {
  return store.getStore()?.timeZone || '';
}

function localYmd(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// YYYY-MM-DD for `now` in the given zone (default: the current request's zone, else the server's).
function todayIso(now = new Date(), timeZone = requestTimeZone()) {
  const tz = validTimeZone(timeZone);
  if (tz) {
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(now).map((p) => [p.type, p.value]));
      if (parts.year && parts.month && parts.day) return `${parts.year}-${parts.month}-${parts.day}`;
    } catch (_err) { /* fall through */ }
  }
  return localYmd(now);
}

function runWithTimeZone(timeZone, work) {
  return store.run({ timeZone: validTimeZone(timeZone) }, work);
}

module.exports = { requestTimeZoneMiddleware, requestTimeZone, todayIso, runWithTimeZone, validTimeZone };
