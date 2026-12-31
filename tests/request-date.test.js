// Calendar dates must mean the same day wherever the user is (a friend in Canada saw 1 Jan as 31 Dec).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { types } = require('pg');
const { todayIso, runWithTimeZone, requestTimeZoneMiddleware, requestTimeZone, validTimeZone } = require('../utils/request-date');

test('Postgres DATE values stay plain YYYY-MM-DD strings', () => {
  require('../db/postgres');
  assert.equal(types.getTypeParser(1082)('2026-01-01'), '2026-01-01');
  assert.equal(JSON.stringify({ d: types.getTypeParser(1082)('2026-01-01') }), '{"d":"2026-01-01"}');
});

test('today follows the device time zone sent by the app', async () => {
  const at = new Date('2026-01-01T02:30:00Z'); // 9:30 pm on 31 Dec in Toronto, 8 am on 1 Jan in India
  assert.equal(todayIso(at, 'America/Toronto'), '2025-12-31');
  assert.equal(todayIso(at, 'Asia/Kolkata'), '2026-01-01');
  assert.equal(validTimeZone('Mars/Base'), '');
  assert.equal(validTimeZone('../../etc'), '');
  await new Promise((resolve) => {
    const req = { get: (name) => (name === 'x-client-timezone' ? 'America/Vancouver' : '') };
    requestTimeZoneMiddleware(req, {}, async () => {
      await new Promise((r) => setTimeout(r, 2));
      assert.equal(requestTimeZone(), 'America/Vancouver', 'kept across await');
      assert.equal(todayIso(at), '2025-12-31');
      resolve();
    });
  });
  assert.equal(requestTimeZone(), '', 'nothing leaks outside the request');
  runWithTimeZone('Asia/Kolkata', () => assert.equal(todayIso(at), '2026-01-01'));
});

test('server and db code use the request day, not UTC', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('server.js'), /app\.use\(requestTimeZoneMiddleware\)/);
  for (const f of ['routes/api.js', 'db/postgres-core.js', 'db/postgres-ops.js', 'db/postgres-petrol.js', 'db/postgres-billing.js', 'db/postgres-finance.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/, `${f} has a UTC "today"`);
    assert.doesNotMatch(src, /_localDate\(new Date\(\)\)/, `${f} has a server-zone "today"`);
  }
});

// A Date whose local clock is Toronto in winter (UTC−5), whatever zone this machine is in.
const OFFSET = -5 * 3600 * 1000;
class TorontoDate extends Date {
  constructor(...a) {
    if (a.length >= 2) { super(Date.UTC(a[0], a[1], a[2] ?? 1, a[3] ?? 0, a[4] ?? 0, a[5] ?? 0, a[6] ?? 0) - OFFSET); return; }
    if (a.length === 1 && typeof a[0] === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(a[0])) { super(Date.parse(a[0] + 'Z') - OFFSET); return; }
    super(...a);
  }
  #s() { return new Date(this.getTime() + OFFSET); }
  getFullYear() { return this.#s().getUTCFullYear(); }
  getMonth() { return this.#s().getUTCMonth(); }
  getDate() { return this.#s().getUTCDate(); }
  getDay() { return this.#s().getUTCDay(); }
  getHours() { return this.#s().getUTCHours(); }
  toLocaleDateString(l, o = {}) { return super.toLocaleDateString(l, { timeZone: 'America/Toronto', ...o }); }
  static now() { return Date.now(); }
}

test('web date helpers keep the calendar day in Canada', () => {
  assert.equal(new TorontoDate('2026-01-01T00:00:00.000Z').getDate(), 31, 'stand-in really is behind UTC');
  const noop = () => {};
  const ctx = { Date: TorontoDate, window: { __currencyPrefs: { localeCode: 'en-GB' }, addEventListener: noop }, console, document: { body: null, readyState: 'loading', addEventListener: noop, querySelector: () => null, getElementById: () => null }, MutationObserver: function () { this.observe = noop; }, localStorage: { getItem: () => null, setItem: noop }, navigator: { language: 'en-GB' } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/utils.js'), 'utf8'), ctx);
  const live = fs.readFileSync(path.join(__dirname, '../public/js/live-split.js'), 'utf8');
  vm.runInContext(live.slice(live.indexOf('  function todayLocalIso('), live.indexOf('  function isSelfCandidate')) + ';this.lsDate = toLocalIsoDate;', ctx);
  const out = {
    fmt: ctx.fmtDate('2026-01-01'), fmtStamp: ctx.fmtDate('2026-01-01T00:00:00.000Z'),
    only: ctx.dateOnlyFromValue('2026-01-01T00:00:00.000Z'),
    live: ctx.lsDate('2026-01-01T00:00:00.000Z'), liveBare: ctx.lsDate('2026-01-01'),
  };
  assert.equal(out.fmt, '01 Jan 2026');
  assert.equal(out.fmtStamp, '01 Jan 2026');
  assert.equal(out.only, '2026-01-01');
  assert.equal(out.live, '2026-01-01', 'Live Split no longer turns 1 Jan into 31 Dec');
  assert.equal(out.liveBare, '2026-01-01');
});

test('no UTC "today" left in the web pages', () => {
  const dir = path.join(__dirname, '..', 'public', 'js');
  const bad = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).filter((f) => /new Date\(\)\.toISOString\(\)\.(slice\(0, ?10\)|split\('T'\)\[0\])/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(bad, []);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'views', 'share.html'), 'utf8'), /toISOString\(\)\.split\('T'\)\[0\]/);
  void vm;
});
