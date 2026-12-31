// Tracker workspace (tab "tracker"): Daily trackers (milk, newspaper, maid…) with a month calendar, and Expense
// buckets (SIPs, fees, insurance…) with recurring templates. Green hero, compact cards and compact pop-ups.
// Loaded before app.js. All tracker / bucket UI state lives here; app.js only calls loadTracker() from switchTab.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const BUCKET_COLORS = ['#1B5E3F', '#2F55B5', '#B4533A', '#8E5BA8', '#C27C0E', '#2F7A6B', '#B4235F'];
  const PRESETS = [
    { name: 'Milk', unit: 'L', price: 64, qty: 1.5 },
    { name: 'Newspaper', unit: 'paper', price: 8, qty: 1 },
    { name: 'Water can', unit: 'can', price: 40, qty: 0.5 },
    { name: 'Maid', unit: 'visit', price: 100, qty: 1 },
    { name: 'Bread', unit: 'packet', price: 45, qty: 0.3 },
  ];
  const TYPES = ['Investment', 'SIP', 'Fee', 'Insurance', 'Subscription', 'Loan'];
  const FREQS = [
    { v: 'none', label: 'One-time' },
    { v: 'daily', label: 'Daily' },
    { v: 'monthly', label: 'Monthly' },
    { v: 'monthly:2', label: 'Every 2 months', rare: true },
    { v: 'monthly:3', label: 'Quarterly' },
    { v: 'monthly:6', label: 'Half-yearly' },
    { v: 'monthly:12', label: 'Yearly' },
  ];
  const SPARK_MONTHS = 6;

  const iso = v => String(v || '').slice(0, 10);
  const num = v => Number(v) || 0;
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const money = n => (typeof fmtCur === 'function' ? fmtCur(n) : '₹' + r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const cur0 = n => money(r2(n)).replace(/[.,]00(?=\D*$)/, '');
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const qtyText = q => String(r2(q)).replace(/\.0+$/, '');

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function monthKey(year, month) { return `${year}-${String(month).padStart(2, '0')}`; }
  function parseKey(key) { const [y, m] = String(key).split('-').map(Number); return { year: y, month: m }; }
  function addMonthKey(key, n) {
    const { year, month } = parseKey(key);
    const d = new Date(year, month - 1 + n, 1);
    return monthKey(d.getFullYear(), d.getMonth() + 1);
  }
  // `count` month keys ending at `endKey`, oldest first.
  function lastMonths(endKey, count) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) out.push(addMonthKey(endKey, -i));
    return out;
  }
  function monthLabel(key, long) { const { year, month } = parseKey(key); return `${(long ? MONL : MON3)[month - 1]} ${year}`; }
  function shortDate(v) {
    const d = iso(v);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    return `${Number(d.slice(8, 10))} ${MON3[Number(d.slice(5, 7)) - 1]} '${d.slice(2, 4)}`;
  }
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || 'T') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] || ''))).toUpperCase();
  }
  function rateLine(t) {
    return `${money(num(t?.price_per_unit))} / ${t?.unit || 'unit'} · ${qtyText(num(t?.default_qty))} ${t?.unit || 'unit'}/day`;
  }
  function stepFor(defaultQty) { return num(defaultQty) >= 1 ? 0.5 : 0.25; }
  function trackerHero(trackers) {
    const list = Array.isArray(trackers) ? trackers : [];
    const active = list.filter(t => t.is_active);
    return { total: r2(active.reduce((s, t) => s + num(t.current_month_total), 0)), active: active.length, count: list.length };
  }
  // Monday-first calendar for one month. Each day: date, qty, amount, state (auto|edited|zero|missing|future), isToday.
  function calendarCells(year, month, entries, todayIso) {
    const key = monthKey(year, month);
    const map = {};
    (entries || []).forEach(e => { const d = iso(e.entry_date); if (d) map[d] = e; });
    const first = new Date(year, month - 1, 1).getDay(); // 0 = Sun
    const lead = (first + 6) % 7;
    const days = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push({ blank: true });
    for (let d = 1; d <= days; d++) {
      const date = `${key}-${String(d).padStart(2, '0')}`;
      const e = map[date] || null;
      const future = date > todayIso;
      let state;
      if (future) state = 'future';
      else if (!e) state = 'missing';
      else if (num(e.quantity) === 0) state = 'zero';
      else state = e.is_auto ? 'auto' : 'edited';
      cells.push({ day: d, date, entry: e, qty: e ? num(e.quantity) : null, amount: e ? num(e.amount) : 0, state, isToday: date === todayIso, edited: !!(e && !e.is_auto) });
    }
    return cells;
  }
  function bucketColor(bucket) { return BUCKET_COLORS[Math.abs(num(bucket?.id)) % BUCKET_COLORS.length]; }
  function bucketList(buckets, filter, query) {
    const q = String(query || '').trim().toLowerCase();
    return (Array.isArray(buckets) ? buckets : [])
      .filter(b => (filter === 'active' ? b.is_active : filter === 'tax' ? b.is_tax_saver : true))
      .filter(b => !q || String(b.name || '').toLowerCase().includes(q))
      .sort((a, b) => (num(b.total_amount) - num(a.total_amount)) || String(a.name || '').localeCompare(String(b.name || '')));
  }
  function bucketHero(buckets) {
    const list = Array.isArray(buckets) ? buckets : [];
    return {
      total: r2(list.reduce((s, b) => s + num(b.total_amount), 0)),
      count: list.length,
      active: list.filter(b => b.is_active).length,
      tax: list.filter(b => b.is_tax_saver).length,
      taxTotal: r2(list.filter(b => b.is_tax_saver).reduce((s, b) => s + num(b.total_amount), 0)),
      entries: list.reduce((s, b) => s + num(b.expense_count), 0),
    };
  }
  function freqValue(entry) {
    if (!entry || !entry.auto_add_enabled || String(entry.auto_add_frequency || 'none') === 'none') return 'none';
    if (String(entry.auto_add_frequency) === 'daily') return 'daily';
    const n = Math.max(1, parseInt(entry.auto_add_interval_months, 10) || 1);
    return n === 1 ? 'monthly' : `monthly:${n}`;
  }
  function freqBody(value, dateStr) {
    const v = String(value || 'none');
    if (v === 'none') return { auto_add_enabled: 0, auto_add_frequency: 'none', auto_add_interval_months: 1, auto_add_day: null };
    if (v === 'daily') return { auto_add_enabled: 1, auto_add_frequency: 'daily', auto_add_interval_months: 1, auto_add_day: null };
    const n = Math.max(1, parseInt(v.split(':')[1], 10) || 1);
    const day = Math.min(28, Math.max(1, Number(iso(dateStr).slice(8, 10)) || 1));
    return { auto_add_enabled: 1, auto_add_frequency: 'monthly', auto_add_interval_months: n, auto_add_day: day };
  }
  function repeatLabel(entry) {
    const v = freqValue(entry);
    const from = shortDate(entry?.entry_date);
    const day = num(entry?.auto_add_day) || Number(iso(entry?.entry_date).slice(8, 10)) || 1;
    let what = 'One-time';
    if (v === 'daily') what = 'Every day';
    else if (v === 'monthly') what = `Monthly on day ${day}`;
    else if (v === 'monthly:12') what = `Yearly on day ${day}`;
    else if (v === 'monthly:3') what = `Quarterly on day ${day}`;
    else if (v === 'monthly:6') what = `Half-yearly on day ${day}`;
    else if (v.startsWith('monthly:')) what = `Every ${v.split(':')[1]} months on day ${day}`;
    return from ? `${what} · from ${from}` : what;
  }
  function perMonth(entry) {
    const v = freqValue(entry);
    if (v === 'none') return 0;
    if (v === 'daily') return r2(num(entry.amount) * 30);
    return r2(num(entry.amount) / Math.max(1, parseInt(v.split(':')[1], 10) || 1));
  }
  function bucketStats(entries, todayIso) {
    const list = Array.isArray(entries) ? entries : [];
    const actual = list.filter(e => !e.is_template).sort((a, b) => iso(b.entry_date).localeCompare(iso(a.entry_date)) || num(b.id) - num(a.id));
    const templates = list.filter(e => e.is_template);
    const year = String(todayIso || today()).slice(0, 4);
    return {
      actual, templates,
      total: r2(actual.reduce((s, e) => s + num(e.amount), 0)),
      thisYear: r2(actual.filter(e => iso(e.entry_date).startsWith(year)).reduce((s, e) => s + num(e.amount), 0)),
      recurringMonthly: r2(templates.reduce((s, e) => s + perMonth(e), 0)),
    };
  }
  function sparkPath(values, w, h) {
    const max = Math.max(...values, 0);
    const bw = w / values.length;
    return values.map((v, i) => {
      const bh = max > 0 ? Math.max(2, (v / max) * h) : 2;
      return { x: r2(i * bw + 1), y: r2(h - bh), w: r2(Math.max(2, bw - 3)), h: r2(bh) };
    });
  }

  // ── state ────────────────────────────────────────────────────────────────
  const S = {
    mode: 'daily', loaded: false, loading: false, trackers: [], buckets: [],
    trackerId: null, year: 0, month: 0, detail: null,
    bucketId: null, bucketEntries: null, bucketFilter: 'all', bucketQuery: '',
    spark: {}, sparkBusy: false,
  };
  const findTracker = id => S.trackers.find(t => String(t.id) === String(id)) || null;
  const findBucket = id => S.buckets.find(b => String(b.id) === String(id)) || null;
  const nowKey = () => today().slice(0, 7);

  async function getJson(url, opts) { try { return await api(url, opts); } catch (err) { return { error: err?.message || 'Request failed' }; } }
  function touchPlanner() { if (typeof invalidatePlannerPreviewCache === 'function') invalidatePlannerPreviewCache(); }

  async function loadTracker() {
    S.loading = true;
    if (!S.loaded) paint();
    const [t, b] = await Promise.all([getJson('/api/trackers'), getJson('/api/expense-buckets')]);
    if (t && !t.error) S.trackers = t.trackers || [];
    if (b && !b.error) S.buckets = b.buckets || [];
    if ((t?.error || b?.error) && typeof toast === 'function') toast(t?.error || b?.error || 'Could not load trackers', 'error');
    S.loaded = !t?.error || !b?.error || S.loaded;
    S.loading = false;
    if (S.trackerId && !findTracker(S.trackerId)) S.trackerId = null;
    if (S.bucketId && !findBucket(S.bucketId)) S.bucketId = null;
    if (S.mode === 'daily' && S.trackerId) { await loadTrackerDetail(); return; }
    if (S.mode === 'bucket' && S.bucketId) { await loadBucketDetail(); return; }
    paint();
  }

  async function trackerSummary(id, key, force) {
    const k = `${id}:${key}`;
    if (!force && S.spark[k]) return S.spark[k];
    const { year, month } = parseKey(key);
    const r = await getJson(`/api/trackers/${id}/summary?year=${year}&month=${month}`);
    const s = r?.summary || { total_amount: 0, days: 0, added_to_expense: 0 };
    S.spark[k] = s;
    return s;
  }

  async function loadSparks() {
    if (S.sparkBusy) return;
    const keys = lastMonths(nowKey(), SPARK_MONTHS);
    const todo = S.trackers.filter(t => keys.some(k => !S.spark[`${t.id}:${k}`]));
    if (!todo.length) return;
    S.sparkBusy = true;
    await Promise.all(todo.map(t => Promise.all(keys.map(k => trackerSummary(t.id, k)))));
    S.sparkBusy = false;
    if (S.mode === 'daily' && !S.trackerId) paint();
  }

  async function loadTrackerDetail() {
    const t = findTracker(S.trackerId);
    if (!t) { S.trackerId = null; paint(); return; }
    if (!S.year) { const n = parseKey(nowKey()); S.year = n.year; S.month = n.month; }
    const key = monthKey(S.year, S.month);
    const chips = lastMonths(nowKey(), SPARK_MONTHS);
    if (!chips.includes(key)) chips.unshift(key);
    const [entriesRes, summary] = await Promise.all([
      getJson(`/api/trackers/${t.id}/entries?year=${S.year}&month=${S.month}`),
      trackerSummary(t.id, key, true),
      ...chips.filter(k => k !== key).map(k => trackerSummary(t.id, k)),
    ]);
    S.detail = { key, entries: entriesRes?.entries || [], summary: summary || {}, chips };
    paint();
  }

  async function loadBucketDetail() {
    const b = findBucket(S.bucketId);
    if (!b) { S.bucketId = null; paint(); return; }
    const r = await getJson(`/api/expense-buckets/${b.id}/entries`);
    S.bucketEntries = Array.isArray(r?.entries) ? r.entries : [];
    paint();
  }

  async function openTrackerDetail(id) {
    S.mode = 'daily'; S.bucketId = null; S.trackerId = Number(id);
    const n = parseKey(nowKey()); S.year = n.year; S.month = n.month;
    S.detail = null;
    paint();
    const t = findTracker(id);
    if (t?.is_active) {
      const r = await getJson(`/api/trackers/${id}/autofill`, { method: 'POST', body: { year: S.year, month: S.month } });
      if (num(r?.filled) > 0) { touchPlanner(); await refreshTrackers(); }
    }
    await loadTrackerDetail();
  }
  async function openExpenseBucketDetail(id) {
    S.mode = 'bucket'; S.trackerId = null; S.bucketId = Number(id); S.bucketEntries = null;
    paint();
    await loadBucketDetail();
  }
  async function refreshTrackers() {
    const t = await getJson('/api/trackers');
    if (t && !t.error) S.trackers = t.trackers || [];
  }
  function dropSpark(id, key) { delete S.spark[`${id}:${key}`]; }

  // ── render ───────────────────────────────────────────────────────────────
  const ICON = {
    edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    del: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
    back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    pdf: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 12v6M9 15l3 3 3-3"/></svg>',
    sheet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/></svg>',
    reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    cal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    drop: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0z"/></svg>',
    box: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    rupee: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/></svg>',
    repeat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
    bell: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  };

  function paint() {
    const main = document.getElementById('main');
    if (!main) return;
    let body;
    if (!S.loaded) body = `<div class="emt-empty">${S.loading ? 'Loading trackers…' : 'Could not load trackers.'}</div>`;
    else if (S.mode === 'daily') body = S.trackerId ? trackerDetailHtml() : trackerListHtml();
    else body = S.bucketId ? bucketDetailHtml() : bucketListHtml();
    const inDetail = (S.mode === 'daily' && S.trackerId) || (S.mode === 'bucket' && S.bucketId);
    main.innerHTML = `<div class="tab-content"><div class="emt-page trk-page" id="trkPage">
      ${inDetail ? '' : headHtml()}
      ${body}
    </div></div>`;
    bindPage();
    if (S.loaded && S.mode === 'daily' && !S.trackerId && S.trackers.length) loadSparks();
  }

  function headHtml() {
    return `<div class="trk-head">
      <div class="trk-head-t"><h2>Tracker workspace</h2><span>Daily usage like milk and newspaper, plus buckets for SIPs, fees and policies.</span></div>
      <div class="emt-segs trk-modes" role="tablist">
        <button class="emt-seg${S.mode === 'daily' ? ' is-on' : ''}" data-act="mode" data-mode="daily" role="tab" aria-selected="${S.mode === 'daily'}">Daily trackers</button>
        <button class="emt-seg${S.mode === 'bucket' ? ' is-on' : ''}" data-act="mode" data-mode="bucket" role="tab" aria-selected="${S.mode === 'bucket'}">Expense buckets</button>
      </div>
    </div>`;
  }

  // daily trackers ---------------------------------------------------------
  function trackerListHtml() {
    const h = trackerHero(S.trackers);
    const nk = nowKey();
    const keys = lastMonths(nk, SPARK_MONTHS);
    const cards = S.trackers.map(t => {
      const values = keys.map(k => num(S.spark[`${t.id}:${k}`]?.total_amount));
      const bars = sparkPath(values, 84, 26).map((b, i) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1.5" fill="${keys[i] === nk ? '#C27C0E' : '#1B5E3F'}"${keys[i] === nk ? '' : ' opacity=".55"'}/>`).join('');
      return `<article class="trk-card${t.is_active ? '' : ' is-off'}" data-act="open-tracker" data-id="${t.id}" role="button" tabindex="0" aria-label="Open ${esc(t.name)}">
        <div class="trk-card-top">
          <span class="trk-av">${esc(initials(t.name))}</span>
          <span class="trk-card-name"><b>${esc(t.name)}</b><small>${esc(rateLine(t))}</small></span>
          <span class="trk-pill${t.is_active ? '' : ' is-off'}">${t.is_active ? 'ACTIVE' : 'PAUSED'}</span>
          <button class="emt-icon trk-card-edit" data-act="edit-tracker" data-id="${t.id}" title="Edit tracker" aria-label="Edit ${esc(t.name)}">${ICON.edit}</button>
        </div>
        <div class="trk-card-bot">
          <span class="trk-card-amt"><b class="emt-mono">${cur0(t.current_month_total)}</b><small>${esc(monthLabel(nk))} · ${qtyText(num(t.current_month_days))} days${t.auto_add_to_expense ? ' · auto-adds' : ''}</small></span>
          <svg class="trk-spark" width="84" height="26" viewBox="0 0 84 26" aria-hidden="true">${bars}</svg>
        </div>
      </article>`;
    }).join('');
    return `<section class="emt-hero trk-hero">
        <div class="emt-hero-top">
          <div class="emt-hero-title trk-htitle">
            <small>DAILY TRACKERS · ${esc(monthLabel(nk).toUpperCase())}</small>
            <h1 class="emt-mono">${cur0(h.total)}</h1>
            <span>${h.active} active · ${plural(h.count, 'tracker')} · this month so far, with planned days</span>
          </div>
          <div class="emt-hero-actions">
            <button class="emt-hbtn" data-act="pdf-overview" ${h.count ? '' : 'disabled'}>${ICON.pdf}<span>PDF overview</span></button>
            <button class="emt-hbtn is-main" data-act="add-tracker">+ Tracker</button>
          </div>
        </div>
      </section>
      <div class="trk-grid">
        ${cards}
        <button class="trk-card trk-add" data-act="add-tracker"><b>+ Newspaper, maid, water can…</b><small>Price × quantity, filled in every day</small></button>
      </div>`;
  }

  function trackerDetailHtml() {
    const t = findTracker(S.trackerId);
    if (!t) return '<div class="emt-empty">Tracker not found.</div>';
    const D = S.detail;
    const key = monthKey(S.year, S.month);
    const nk = nowKey();
    const hero = `<section class="emt-hero trk-hero trk-dhero">
      <div class="emt-hero-top">
        <div class="trk-dtitle">
          <button class="trk-back" data-act="back" aria-label="Back to trackers">${ICON.back}</button>
          <span class="trk-av is-light">${esc(initials(t.name))}</span>
          <span class="emt-hero-title"><h1>${esc(t.name)}${t.is_active ? '' : ' <em class="trk-pill is-off">PAUSED</em>'}</h1><span>${esc(rateLine(t))}${t.auto_add_to_expense ? ' · auto-adds to Expenses' : ''}</span></span>
        </div>
        <div class="emt-hero-actions"><button class="emt-hbtn" data-act="edit-tracker" data-id="${t.id}">${ICON.edit}<span>Edit tracker</span></button></div>
      </div>
      <div class="trk-mchips">${(D?.chips || lastMonths(nk, SPARK_MONTHS)).slice().reverse().map(k => {
        const s = S.spark[`${t.id}:${k}`] || {};
        const status = s.added_to_expense ? 'Added ✓' : k === nk ? 'Current month' : k > nk ? 'Upcoming' : num(s.total_amount) > 0 ? 'Ready to add' : 'No entries';
        return `<button class="trk-mchip${k === key ? ' is-on' : ''}${s.added_to_expense ? ' is-done' : ''}" data-act="month" data-key="${k}"><b>${esc(monthLabel(k))}</b><span class="emt-mono">${cur0(s.total_amount)}</span><small>${status}</small></button>`;
      }).join('')}</div>
    </section>`;
    if (!D || D.key !== key) return hero + '<div class="emt-empty">Loading month…</div>';
    const s = D.summary || {};
    const cells = calendarCells(S.year, S.month, D.entries, today());
    const complete = key < nk;
    const added = !!s.added_to_expense;
    const action = added
      ? `<span class="trk-inexp">✓ In Expenses · ${esc(monthLabel(key))}</span>`
      : `<button class="btn btn-p trk-toexp" data-act="to-expense" ${complete && num(s.total_amount) > 0 ? '' : 'disabled'} title="${complete ? '' : 'Available once the month is over'}">+ To Expenses</button>`;
    const kpis = `<section class="trk-kpis">
      <div class="trk-kpi is-big"><small>${esc(monthLabel(key, true).toUpperCase())}</small><b class="emt-mono">${cur0(s.total_amount)}</b><span>${plural(num(s.days), 'day')} logged</span></div>
      <div class="trk-kpi"><small>QUANTITY</small><b class="emt-mono">${qtyText(num(s.total_qty))} <i>${esc(t.unit)}</i></b></div>
      <div class="trk-kpi"><small>AUTO DAYS</small><b class="emt-mono">${num(s.auto_days)}</b></div>
      <div class="trk-kpi"><small>EDITED</small><b class="emt-mono${num(s.edited_days) ? ' is-blue' : ''}">${num(s.edited_days)}</b></div>
      <div class="trk-kpi is-act">${action}</div>
    </section>`;
    const grid = cells.map(c => {
      if (c.blank) return '<span class="trk-day is-blank"></span>';
      const qty = c.qty == null ? '–' : qtyText(c.qty);
      return `<button class="trk-day is-${c.state}${c.isToday ? ' is-today' : ''}" data-act="day" data-date="${c.date}" aria-label="${c.day} ${esc(MON3[S.month - 1])}: ${qty} ${esc(t.unit)}">
        <span class="trk-dn">${c.day}${c.isToday ? '<i></i>' : ''}</span>
        <b class="emt-mono">${qty}</b>
        <small class="emt-mono">${c.qty ? cur0(c.amount) : ''}</small>
      </button>`;
    }).join('');
    const isNow = key >= nk;
    const cal = `<section class="trk-calcard">
      <div class="trk-calhead">
        <div class="trk-calnav">
          <button class="emt-icon" data-act="prev-month" aria-label="Previous month">${ICON.back}</button>
          <b>${esc(monthLabel(key, true))}</b>
          <button class="emt-icon" data-act="next-month" aria-label="Next month" ${isNow ? 'disabled' : ''}>${ICON.next}</button>
        </div>
        <div class="trk-legend"><span><i class="is-auto"></i>Auto</span><span><i class="is-edited"></i>Edited</span><span><i class="is-zero"></i>Skipped / 0</span><span><i class="is-future"></i>Upcoming</span></div>
        <div class="trk-calacts">
          ${num(s.edited_days) ? `<button class="btn btn-g btn-sm" data-act="reset-month">${ICON.reset}<span>Reset month</span></button>` : ''}
          <button class="btn btn-g btn-sm" data-act="pdf-month">${ICON.pdf}<span>PDF</span></button>
        </div>
      </div>
      <div class="trk-cal">${DOW.map(d => `<span class="trk-dow">${d}</span>`).join('')}${grid}</div>
      <p class="trk-calhint">Tap a day to change its quantity. Days fill in automatically at ${qtyText(num(t.default_qty))} ${esc(t.unit)}.</p>
    </section>`;
    return hero + kpis + cal;
  }

  // expense buckets ----------------------------------------------------------
  function bucketListHtml() {
    const h = bucketHero(S.buckets);
    const list = bucketList(S.buckets, S.bucketFilter, S.bucketQuery);
    const cards = list.map(b => {
      const tone = b.is_tax_saver ? 'tax' : b.is_active ? 'on' : 'off';
      const chips = [
        `<em>${plural(num(b.expense_count), 'entry', 'entries')}</em>`,
        num(b.template_count) ? `<em>${num(b.template_count)} recurring</em>` : '',
        b.is_tax_saver ? '<em class="is-tax">TAX SAVER</em>' : '',
        b.is_active ? '' : '<em class="is-off">CLOSED</em>',
      ].join('');
      return `<article class="trk-bcard is-${tone}" data-act="open-bucket" data-id="${b.id}" role="button" tabindex="0" aria-label="Open ${esc(b.name)}">
        <div class="trk-bcard-top">
          <span class="trk-av" style="background:${bucketColor(b)}">${esc(initials(b.name))}</span>
          <span class="trk-card-name"><b>${esc(b.name)}</b><small>${b.start_date ? `since ${esc(shortDate(b.start_date))}` : 'No start date'}</small></span>
          <b class="trk-bamt emt-mono">${cur0(b.total_amount)}</b>
        </div>
        <div class="trk-bchips">${chips}</div>
        <div class="trk-bfoot">
          <small>${b.end_date ? `Ends ${esc(shortDate(b.end_date))}` : 'Ongoing'}</small>
          ${b.is_active ? `<button class="btn btn-g btn-sm" data-act="add-entry" data-id="${b.id}">+ Expense</button>` : ''}
        </div>
      </article>`;
    }).join('');
    const seg = (k, label) => `<button class="emt-seg${S.bucketFilter === k ? ' is-on' : ''}" data-act="bfilter" data-f="${k}">${label}</button>`;
    return `<section class="emt-hero trk-hero">
        <div class="emt-hero-top">
          <div class="emt-hero-title trk-htitle">
            <small>EXPENSE BUCKETS · ALL-TIME</small>
            <h1 class="emt-mono">${cur0(h.total)}</h1>
            <span>${plural(h.count, 'bucket')} · ${plural(h.entries, 'entry', 'entries')} · ${h.active} active</span>
          </div>
          <div class="trk-hstats">
            <div><b>${h.count}</b><small>buckets</small></div>
            <div><b>${h.tax}</b><small>tax saver${h.tax ? ` · ${cur0(h.taxTotal)}` : ''}</small></div>
          </div>
          <div class="emt-hero-actions"><button class="emt-hbtn is-main" data-act="add-bucket">+ Bucket</button></div>
        </div>
      </section>
      ${S.buckets.length ? `<div class="emt-toolbar trk-btools">
        <label class="emt-search">${ICON.search}<input id="trkBucketSearch" type="search" placeholder="Search buckets" value="${esc(S.bucketQuery)}" aria-label="Search buckets"></label>
        <div class="emt-segs">${seg('all', 'All')}${seg('active', 'Active')}${seg('tax', 'Tax saver')}</div>
      </div>` : ''}
      <div class="trk-bgrid">
        ${cards || (S.buckets.length ? '<div class="emt-empty">No buckets match.</div>' : '')}
        <button class="trk-bcard trk-add" data-act="add-bucket"><b>+ SIP, school fees, insurance…</b><small>Group long-running payments and see their total</small></button>
      </div>`;
  }

  function bucketDetailHtml() {
    const b = findBucket(S.bucketId);
    if (!b) return '<div class="emt-empty">Bucket not found.</div>';
    const st = S.bucketEntries ? bucketStats(S.bucketEntries, today()) : null;
    const sub = [b.start_date ? `since ${shortDate(b.start_date)}` : '', b.end_date ? `ends ${shortDate(b.end_date)}` : 'ongoing', b.is_tax_saver ? 'tax saver' : '', b.is_active ? '' : 'closed'].filter(Boolean).join(' · ');
    const hero = `<section class="emt-hero trk-hero trk-dhero">
      <div class="emt-hero-top">
        <div class="trk-dtitle">
          <button class="trk-back" data-act="back" aria-label="Back to buckets">${ICON.back}</button>
          <span class="trk-av" style="background:${bucketColor(b)}">${esc(initials(b.name))}</span>
          <span class="emt-hero-title"><h1>${esc(b.name)}</h1><span>${esc(sub)}</span></span>
        </div>
        <div class="emt-hero-actions">
          <button class="emt-hbtn" data-act="import">${ICON.sheet}<span>Import Excel</span></button>
          <button class="emt-hbtn" data-act="edit-bucket" data-id="${b.id}">${ICON.edit}<span>Edit bucket</span></button>
          <button class="emt-hbtn is-main" data-act="add-entry" data-id="${b.id}">+ Expense</button>
        </div>
      </div>
    </section>`;
    if (!st) return hero + '<div class="emt-empty">Loading entries…</div>';
    const kpis = `<section class="trk-kpis is-four">
      <div class="trk-kpi is-big"><small>BUCKET TOTAL</small><b class="emt-mono">${cur0(st.total)}</b></div>
      <div class="trk-kpi"><small>ENTRIES</small><b class="emt-mono">${st.actual.length}</b></div>
      <div class="trk-kpi"><small>THIS YEAR</small><b class="emt-mono">${cur0(st.thisYear)}</b></div>
      <div class="trk-kpi"><small>RECURRING / MO</small><b class="emt-mono">${cur0(st.recurringMonthly)}</b></div>
    </section>`;
    const tpl = st.templates.map(e => `<div class="trk-rrow">
        <span class="trk-ric">↻</span>
        <span class="trk-rname"><b>${esc(e.name || 'Recurring')}</b><small>${esc(repeatLabel(e))}${e.reminder_enabled ? ' · reminder' : ''}</small></span>
        <b class="emt-mono">${cur0(e.amount)}</b>
        <button class="emt-icon" data-act="edit-entry" data-id="${e.id}" aria-label="Edit ${esc(e.name)}">${ICON.edit}</button>
        <button class="emt-icon is-del" data-act="del-entry" data-id="${e.id}" aria-label="Delete ${esc(e.name)}">${ICON.del}</button>
      </div>`).join('');
    const rows = st.actual.map(e => `<div class="trk-erow">
        <span class="trk-edate emt-mono">${esc(shortDate(e.entry_date))}</span>
        <span class="trk-ename"><b>${esc(e.name || 'Entry')}</b><span>${e.entry_type ? `<em class="trk-type">${esc(e.entry_type)}</em>` : ''}${e.is_auto_generated ? '<em class="trk-auto">AUTO</em>' : ''}${e.reminder_enabled ? `<i class="trk-rem" title="Payment reminder on">${ICON.bell}</i>` : ''}</span></span>
        <b class="emt-mono">${cur0(e.amount)}</b>
        <span class="trk-eacts">
          <button class="emt-icon" data-act="edit-entry" data-id="${e.id}" aria-label="Edit ${esc(e.name)}">${ICON.edit}</button>
          <button class="emt-icon is-del" data-act="del-entry" data-id="${e.id}" aria-label="Delete ${esc(e.name)}">${ICON.del}</button>
        </span>
      </div>`).join('');
    return hero + kpis + `<div class="trk-bdgrid">
      <section class="trk-panel">
        <div class="trk-panel-head"><b>Recurring</b><button class="btn btn-g btn-sm" data-act="add-recurring">+ Recurring</button></div>
        ${tpl || '<p class="trk-none">No recurring payments. Add one and it fills in each month by itself.</p>'}
      </section>
      <section class="trk-panel">
        <div class="trk-panel-head"><b>Expenses</b><small>${plural(st.actual.length, 'entry', 'entries')}, newest first</small></div>
        ${rows ? `<div class="trk-elist">${rows}<div class="trk-erow is-total"><span></span><span class="trk-ename"><b>Total</b></span><b class="emt-mono">${cur0(st.total)}</b><span></span></div></div>` : '<p class="trk-none">No expenses yet. Add one, or import them from Excel.</p>'}
      </section>
    </div>`;
  }

  // ── events ───────────────────────────────────────────────────────────────
  function bindPage() {
    const page = document.getElementById('trkPage');
    if (!page) return;
    page.addEventListener('click', onClick);
    page.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('role') === 'button') { e.preventDefault(); onClick(e); }
    });
    const search = document.getElementById('trkBucketSearch');
    if (search) {
      search.addEventListener('input', () => {
        S.bucketQuery = search.value;
        const pos = search.selectionStart;
        paint();
        const again = document.getElementById('trkBucketSearch');
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } }
      });
    }
  }

  function onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const id = Number(btn.dataset.id) || null;
    switch (act) {
      case 'mode': S.mode = btn.dataset.mode === 'bucket' ? 'bucket' : 'daily'; S.trackerId = null; S.bucketId = null; paint(); break;
      case 'back': S.trackerId = null; S.bucketId = null; S.detail = null; paint(); break;
      case 'open-tracker': openTrackerDetail(id); break;
      case 'add-tracker': openTrackerModal(null); break;
      case 'edit-tracker': openTrackerModal(id); break;
      case 'pdf-overview': if (typeof downloadTrackersOverviewPdf === 'function') { const n = parseKey(nowKey()); downloadTrackersOverviewPdf(n.year, n.month); } break;
      case 'pdf-month': { const t = findTracker(S.trackerId); if (t && typeof downloadTrackerMonthPdf === 'function') downloadTrackerMonthPdf(t.id, t.name, S.year, S.month); break; }
      case 'month': { const p = parseKey(btn.dataset.key); S.year = p.year; S.month = p.month; paint(); loadTrackerDetail(); break; }
      case 'prev-month': case 'next-month': {
        const k = addMonthKey(monthKey(S.year, S.month), act === 'prev-month' ? -1 : 1);
        if (k > nowKey()) break;
        const p = parseKey(k); S.year = p.year; S.month = p.month; paint(); loadTrackerDetail(); break;
      }
      case 'day': openDayModal(btn.dataset.date); break;
      case 'reset-month': confirmResetMonth(); break;
      case 'to-expense': openToExpenseModal(); break;
      case 'bfilter': S.bucketFilter = btn.dataset.f || 'all'; paint(); break;
      case 'open-bucket': openExpenseBucketDetail(id); break;
      case 'add-bucket': openBucketModal(null); break;
      case 'edit-bucket': openBucketModal(id); break;
      case 'add-entry': openEntryModal(id || S.bucketId, null, false); break;
      case 'add-recurring': openEntryModal(S.bucketId, null, true); break;
      case 'edit-entry': openEntryModal(S.bucketId, id, false); break;
      case 'del-entry': confirmDeleteEntry(id); break;
      case 'import': openImportModal(); break;
      default: break;
    }
  }

  async function afterChange(message) {
    if (typeof closeModal === 'function') closeModal();
    if (message && typeof toast === 'function') toast(message, 'success');
    await loadTracker();
  }

  // ── pop-up shell ─────────────────────────────────────────────────────────
  function openTrkModal({ icon, tone, title, sub, body, main, danger, extra }) {
    root.__modalClassName = 'pln-modal skd-modal trk-modal';
    const head = `<span class="skd-mh"><span class="skd-mh-ic${tone ? ' is-' + tone : ''}">${icon || ICON.cal}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}
      <div class="emt-pay-actions skd-foot">
        <span class="skd-err" id="trkErr"></span>
        ${extra || ''}
        <button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p${danger ? ' pln-danger' : ''}" type="button" id="trkMain">${main}</button>
      </div>`);
  }
  const $ = id => document.getElementById(id);
  const val = id => String($(id)?.value ?? '').trim();
  function showErr(msg) { const el = $('trkErr'); if (el) el.textContent = msg || ''; else if (msg && typeof toast === 'function') toast(msg, 'error'); }
  function busy(on, label) { const b = $('trkMain'); if (!b) return; b.disabled = !!on; if (label) b.textContent = label; }
  function onMain(fn) { $('trkMain').addEventListener('click', fn); if (typeof bindModalSubmit === 'function') bindModalSubmit(fn); }
  function sw(id, label, on, sub) {
    return `<label class="trk-sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  }
  function confirmBox({ title, sub, lines, main, onYes }) {
    openTrkModal({ icon: ICON.warn, tone: 'red', title, sub, body: `<div class="skd-confirm">${lines.map(l => `<p>${l}</p>`).join('')}</div>`, main, danger: true });
    $('trkMain').addEventListener('click', async () => {
      busy(true);
      const r = await onYes();
      if (r?.success) return;
      busy(false);
      showErr(r?.error || 'Could not finish. Try again.');
    });
  }
  async function ensureBanks() {
    if (typeof _bankAccounts !== 'undefined' && _bankAccounts.length) return _bankAccounts;
    const r = await getJson('/api/banks');
    const list = r?.accounts || [];
    try { if (typeof _bankAccounts !== 'undefined') { _bankAccounts.length = 0; list.forEach(a => _bankAccounts.push(a)); } } catch (_) { /* ignore */ }
    return list;
  }
  function bankOptions(list, selected, none) {
    return `<option value="">${none}</option>` + list.map(a => `<option value="${a.id}" ${String(selected) === String(a.id) ? 'selected' : ''}>${esc(a.bank_name)}${a.account_name ? ' · ' + esc(a.account_name) : ''}${a.is_default ? ' (default)' : ''}</option>`).join('');
  }
  async function ensureCategories() {
    if (typeof _expenseCategories !== 'undefined' && _expenseCategories.length) return;
    if (typeof loadExpenseCategories === 'function') { try { await loadExpenseCategories(); } catch (_) { /* ignore */ } }
  }
  const categoryField = sel => (typeof expenseCategoryDatalistHtml === 'function' ? expenseCategoryDatalistHtml(sel || '') : `<input class="fi" id="eCategory" value="${esc(sel || '')}" maxlength="80">`);

  // ── tracker ──────────────────────────────────────────────────────────────
  async function openTrackerModal(id) {
    const t = id ? findTracker(id) : null;
    const [banks] = await Promise.all([ensureBanks(), ensureCategories()]);
    openTrkModal({
      icon: ICON.drop, title: t ? 'Edit tracker' : 'New daily tracker', sub: t ? esc(t.name) : 'Price × quantity, filled in every day',
      body: `${t ? '' : `<div class="pln-quick trk-presets">${PRESETS.map((p, i) => `<button type="button" class="pln-qchip" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div>`}
        <label class="pln-flabel" for="trkName">Name</label>
        <input class="fi" id="trkName" value="${esc(t?.name || '')}" placeholder="e.g. Milk" maxlength="80">
        <div class="fg skd-g3">
          <label class="fl">Unit<input class="fi" id="trkUnit" value="${esc(t?.unit || '')}" placeholder="L" maxlength="30"></label>
          <label class="fl">Price / unit<input class="fi" type="number" step="0.01" min="0" id="trkPrice" value="${t ? num(t.price_per_unit) : ''}" placeholder="0.00"></label>
          <label class="fl">Default / day<input class="fi" type="number" step="0.05" min="0" id="trkQty" value="${t ? num(t.default_qty) : 1}"></label>
        </div>
        <p class="trk-est" id="trkEst"></p>
        <div class="fg skd-g2">
          <label class="fl">Pay from<select class="fi" id="trkBank">${bankOptions(banks, t?.expense_bank_account_id, "Don't deduct")}</select></label>
          <label class="fl">Category${categoryField(t?.expense_category || '')}</label>
        </div>
        <div class="trk-sws">
          ${sw('trkAuto', 'Auto-add last month', !!t?.auto_add_to_expense, 'Adds the finished month to Expenses')}
          ${sw('trkActive', 'Active', t ? !!t.is_active : true, 'Paused trackers stop filling days')}
        </div>
        ${t ? '<p class="pln-hint">Days already logged keep their old price. Changes apply from tomorrow.</p><button type="button" class="skd-link is-red" id="trkDel">Delete tracker…</button>' : ''}`,
      main: t ? 'Save' : 'Add tracker',
    });
    const est = () => {
      const price = num(val('trkPrice')); const qty = num(val('trkQty'));
      $('trkEst').innerHTML = price > 0 ? `About a month at default: <b class="emt-mono">${cur0(price * qty * 30)}</b> <small>(${qtyText(qty)} × ${money(price)} × 30 days)</small>` : '';
    };
    ['trkPrice', 'trkQty'].forEach(i => $(i).addEventListener('input', est));
    est();
    document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
      const p = PRESETS[Number(b.dataset.preset)];
      $('trkName').value = p.name; $('trkUnit').value = p.unit; $('trkPrice').value = p.price; $('trkQty').value = p.qty; est();
    }));
    $('trkDel')?.addEventListener('click', () => confirmDeleteTracker(t.id));
    $('trkName').focus();
    onMain(async () => {
      const body = {
        name: val('trkName'), unit: val('trkUnit') || 'unit', price_per_unit: parseFloat(val('trkPrice')), default_qty: Number(val('trkQty')),
        is_active: $('trkActive').checked ? 1 : 0, auto_add_to_expense: $('trkAuto').checked ? 1 : 0,
        expense_bank_account_id: val('trkBank') ? parseInt(val('trkBank'), 10) : null, expense_category: val('eCategory') || null,
      };
      if (!body.name) return showErr('Enter a name.');
      if (!Number.isFinite(body.price_per_unit) || body.price_per_unit <= 0) return showErr('Price per unit must be more than 0.');
      if (!Number.isFinite(body.default_qty) || body.default_qty < 0) return showErr('Default quantity cannot be negative.');
      busy(true);
      const r = t ? await getJson(`/api/trackers/${t.id}`, { method: 'PUT', body }) : await getJson('/api/trackers', { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false); return showErr(r?.error || 'Could not save.'); }
      touchPlanner();
      if (t) Object.keys(S.spark).filter(k => k.startsWith(`${t.id}:`)).forEach(k => delete S.spark[k]);
      await afterChange(t ? 'Tracker updated' : 'Tracker added');
    });
  }

  function confirmDeleteTracker(id) {
    const t = findTracker(id);
    if (!t) return;
    confirmBox({
      title: `Delete ${esc(t.name)}?`, sub: 'This cannot be undone',
      lines: [`Delete <b>${esc(t.name)}</b> and every day logged in it?`, 'Months already added to Expenses stay there.'],
      main: 'Delete tracker',
      onYes: async () => {
        const r = await getJson(`/api/trackers/${t.id}`, { method: 'DELETE' });
        if (r?.success) { touchPlanner(); S.trackerId = null; await afterChange('Tracker deleted'); }
        return r;
      },
    });
  }

  // ── day ──────────────────────────────────────────────────────────────────
  function openDayModal(date) {
    const t = findTracker(S.trackerId);
    if (!t || !S.detail) return;
    const entry = S.detail.entries.find(e => iso(e.entry_date) === date) || null;
    const def = num(t.default_qty);
    const step = stepFor(def);
    const price = entry && num(entry.price_per_unit) > 0 ? num(entry.price_per_unit) : num(t.price_per_unit);
    let qty = entry ? num(entry.quantity) : def;
    const mults = [['Skip', 0], ['½×', 0.5], ['1×', 1], ['1.5×', 1.5], ['2×', 2], ['3×', 3]];
    const d = new Date(date + 'T00:00:00');
    const title = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${d.getDate()} ${MON3[d.getMonth()]} ${d.getFullYear()}`;
    const status = !entry ? 'Not logged yet' : entry.is_auto ? 'Auto-filled' : 'Edited';
    openTrkModal({
      icon: ICON.cal, title: esc(title), sub: `${esc(t.name)} · ${status}${entry?.added_to_expense ? ' · month already in Expenses' : ''}`,
      body: `<div class="trk-step">
          <button type="button" class="trk-stepbtn" id="trkMinus" aria-label="Less">−</button>
          <label class="trk-stepval"><input class="emt-mono" id="trkDayQty" type="number" min="0" step="${step}" value="${qtyText(qty)}" aria-label="Quantity"><small>${esc(t.unit)}</small></label>
          <button type="button" class="trk-stepbtn" id="trkPlus" aria-label="More">+</button>
        </div>
        <div class="pln-quick trk-mults">${mults.map(([l, m]) => `<button type="button" class="pln-qchip" data-mult="${m}">${l}${m && m !== 1 ? ` <small>${qtyText(def * m)}</small>` : ''}</button>`).join('')}</div>
        <p class="trk-calc" id="trkCalc"></p>
        <label class="trk-apply">Also apply to the next <input class="fi" id="trkApply" type="number" min="0" max="30" value="0"> days</label>
        ${entry && !entry.is_auto ? '<button type="button" class="skd-link" id="trkDefault">Back to default</button>' : ''}`,
      main: 'Save',
    });
    const read = () => Math.max(0, num($('trkDayQty').value));
    const sync = () => {
      qty = read();
      $('trkCalc').innerHTML = `<span class="emt-mono">${qtyText(qty)} × ${money(price)}</span> = <b class="emt-mono">${money(qty * price)}</b>`;
      document.querySelectorAll('[data-mult]').forEach(b => b.classList.toggle('is-on', r2(def * Number(b.dataset.mult)) === r2(qty)));
      busy(false, `Save · ${cur0(qty * price)}`);
    };
    $('trkMinus').addEventListener('click', () => { $('trkDayQty').value = qtyText(Math.max(0, r2(read() - step))); sync(); });
    $('trkPlus').addEventListener('click', () => { $('trkDayQty').value = qtyText(r2(read() + step)); sync(); });
    $('trkDayQty').addEventListener('input', sync);
    document.querySelectorAll('[data-mult]').forEach(b => b.addEventListener('click', () => { $('trkDayQty').value = qtyText(r2(def * Number(b.dataset.mult))); sync(); }));
    sync();
    const save = async (q, isAuto) => {
      const extra = Math.min(30, Math.max(0, parseInt($('trkApply').value, 10) || 0));
      busy(true, 'Saving…');
      const dates = [date];
      for (let i = 1; i <= extra; i++) { const x = new Date(d); x.setDate(x.getDate() + i); dates.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`); }
      for (const dt of dates) {
        const r = await getJson(`/api/trackers/${t.id}/entries`, { method: 'POST', body: { date: dt, qty: q, is_auto: isAuto ? 1 : 0 } });
        if (!r?.success) { busy(false, 'Save'); return showErr(r?.error || 'Could not save.'); }
        dropSpark(t.id, dt.slice(0, 7));
      }
      touchPlanner();
      if (typeof closeModal === 'function') closeModal();
      await refreshTrackers();
      await loadTrackerDetail();
    };
    $('trkDefault')?.addEventListener('click', () => save(def, true));
    onMain(() => save(read(), false));
  }

  function confirmResetMonth() {
    const t = findTracker(S.trackerId);
    if (!t || !S.detail) return;
    const edited = S.detail.entries.filter(e => !e.is_auto);
    if (!edited.length) return;
    const key = S.detail.key;
    confirmBox({
      title: `Reset ${esc(monthLabel(key, true))}?`, sub: esc(t.name),
      lines: [`Set ${plural(edited.length, 'edited day')} back to the default <b>${qtyText(num(t.default_qty))} ${esc(t.unit)}</b>.`, 'Auto-filled days stay as they are.'],
      main: 'Reset month',
      onYes: async () => {
        for (const e of edited) {
          const r = await getJson(`/api/trackers/${t.id}/entries`, { method: 'POST', body: { date: iso(e.entry_date), qty: num(t.default_qty), is_auto: 1 } });
          if (!r?.success) return r || { error: 'Could not reset.' };
        }
        touchPlanner(); dropSpark(t.id, key);
        if (typeof closeModal === 'function') closeModal();
        if (typeof toast === 'function') toast('Month reset to default', 'success');
        await refreshTrackers(); await loadTrackerDetail();
        return { success: true };
      },
    });
  }

  async function openToExpenseModal() {
    const t = findTracker(S.trackerId);
    if (!t || !S.detail) return;
    const key = S.detail.key;
    const next = addMonthKey(key, 1);
    const amount = num(S.detail.summary.total_amount);
    const [banks] = await Promise.all([ensureBanks(), ensureCategories()]);
    openTrkModal({
      icon: ICON.rupee, title: 'Add to Expenses', sub: `${esc(t.name)} · ${esc(monthLabel(key, true))}`,
      body: `<div class="pln-amtbox trk-amt"><span>${plural(num(S.detail.summary.days), 'day')}</span><b class="emt-mono">${money(amount)}</b></div>
        <div class="pln-flabel">Record it in</div>
        <div class="trk-choice">
          <button type="button" class="trk-opt is-on" data-month="${key}"><b>Same month</b><small>${esc(monthLabel(key, true))}</small></button>
          <button type="button" class="trk-opt" data-month="${next}"><b>Next month</b><small>${esc(monthLabel(next, true))} · when you pay</small></button>
        </div>
        <div class="fg skd-g2">
          <label class="fl">Category${categoryField(t.expense_category || t.name)}</label>
          <label class="fl">Paid from<select class="fi" id="trkExpBank">${bankOptions(banks, t.expense_bank_account_id, "Don't deduct")}</select></label>
        </div>`,
      main: `Add ${cur0(amount)}`,
    });
    let month = key;
    document.querySelectorAll('.trk-opt').forEach(b => b.addEventListener('click', () => {
      month = b.dataset.month;
      document.querySelectorAll('.trk-opt').forEach(x => x.classList.toggle('is-on', x === b));
    }));
    onMain(async () => {
      busy(true);
      const body = { year: S.year, month: S.month, expense_month: month, expense_category: val('eCategory') || null, bank_account_id: val('trkExpBank') ? parseInt(val('trkExpBank'), 10) : null };
      const r = await getJson(`/api/trackers/${t.id}/month-expense`, { method: 'POST', body });
      if (!r?.success) { busy(false); return showErr(r?.error || 'Could not add.'); }
      touchPlanner(); dropSpark(t.id, key);
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(`${money(r.amount)} added to Expenses`, 'success');
      await refreshTrackers(); await loadTrackerDetail();
    });
  }

  // ── bucket ───────────────────────────────────────────────────────────────
  function openBucketModal(id) {
    const b = id ? findBucket(id) : null;
    openTrkModal({
      icon: ICON.box, title: b ? 'Edit bucket' : 'New expense bucket', sub: b ? esc(b.name) : 'SIP, school fees, insurance…',
      body: `<label class="pln-flabel" for="trkBName">Name</label>
        <input class="fi" id="trkBName" value="${esc(b?.name || '')}" placeholder="e.g. Axis ELSS SIP" maxlength="100">
        <div class="fg skd-g2">
          <label class="fl">Starts<input class="fi" type="date" id="trkBStart" value="${esc(iso(b?.start_date))}"></label>
          <label class="fl">Ends <small>(optional)</small><input class="fi" type="date" id="trkBEnd" value="${esc(iso(b?.end_date))}"></label>
        </div>
        <div class="trk-sws">
          ${sw('trkBTax', 'Tax saver', !!b?.is_tax_saver, '80C, 80D and similar')}
          ${sw('trkBActive', 'Active', b ? !!b.is_active : true, 'Closed buckets stop recurring')}
        </div>
        ${b ? '<button type="button" class="skd-link is-red" id="trkBDel">Delete bucket…</button>' : ''}`,
      main: b ? 'Save' : 'Add bucket',
    });
    $('trkBDel')?.addEventListener('click', () => confirmDeleteBucket(b.id));
    $('trkBName').focus();
    onMain(async () => {
      const body = { name: val('trkBName'), start_date: val('trkBStart') || null, end_date: val('trkBEnd') || null, is_tax_saver: $('trkBTax').checked ? 1 : 0, is_active: $('trkBActive').checked ? 1 : 0 };
      if (!body.name) return showErr('Enter a name.');
      if (body.start_date && body.end_date && body.end_date < body.start_date) return showErr('The end date is before the start date.');
      busy(true);
      const r = b ? await getJson(`/api/expense-buckets/${b.id}`, { method: 'PUT', body }) : await getJson('/api/expense-buckets', { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false); return showErr(r?.error || 'Could not save.'); }
      S.mode = 'bucket';
      await afterChange(b ? 'Bucket updated' : 'Bucket added');
    });
  }

  function confirmDeleteBucket(id) {
    const b = findBucket(id);
    if (!b) return;
    confirmBox({
      title: `Delete ${esc(b.name)}?`, sub: 'This cannot be undone',
      lines: [`Delete <b>${esc(b.name)}</b> with ${plural(num(b.expense_count), 'entry', 'entries')} worth <b>${cur0(b.total_amount)}</b>?`],
      main: 'Delete bucket',
      onYes: async () => {
        const r = await getJson(`/api/expense-buckets/${b.id}`, { method: 'DELETE' });
        if (r?.success) { S.bucketId = null; await afterChange('Bucket deleted'); }
        return r;
      },
    });
  }

  async function openEntryModal(bucketId, entryId, recurring) {
    const b = findBucket(bucketId);
    if (!b) return;
    let entries = String(S.bucketId) === String(b.id) ? S.bucketEntries : null;
    if (entryId && !entries) { const r = await getJson(`/api/expense-buckets/${b.id}/entries`); entries = r?.entries || []; }
    const e = entryId ? (entries || []).find(x => String(x.id) === String(entryId)) || null : null;
    const isTpl = e ? !!e.is_template : !!recurring;
    let freq = e ? freqValue(e) : (recurring ? 'monthly' : 'none');
    const showFreq = !e || isTpl;
    const freqs = FREQS.filter(f => (!f.rare || f.v === freq) && (!isTpl || f.v !== 'none'));
    const what = e ? (isTpl ? 'Edit recurring payment' : 'Edit expense') : (recurring ? 'Add recurring payment' : 'Add expense');
    openTrkModal({
      icon: isTpl ? ICON.repeat : ICON.rupee, title: what, sub: esc(b.name),
      body: `<div class="pln-amtbox"><span>₹</span><input id="trkEAmt" type="number" step="0.01" min="0" inputmode="decimal" value="${e ? num(e.amount) : ''}" placeholder="0" aria-label="Amount"></div>
        <label class="pln-flabel" for="trkEName">Name</label>
        <input class="fi" id="trkEName" value="${esc(e?.name || '')}" placeholder="e.g. SIP instalment" maxlength="120">
        <label class="pln-flabel" for="trkEType">Type</label>
        <div class="pln-quick trk-types">${TYPES.map(x => `<button type="button" class="pln-qchip${String(e?.entry_type || '') === x ? ' is-on' : ''}" data-type="${x}">${x}</button>`).join('')}</div>
        <input class="fi trk-typein" id="trkEType" value="${esc(e?.entry_type || '')}" placeholder="Or type your own" maxlength="60">
        ${showFreq ? `<div class="pln-flabel">How often</div><div class="pln-quick trk-freqs">${freqs.map(f => `<button type="button" class="pln-qchip${f.v === freq ? ' is-on' : ''}" data-freq="${f.v}">${f.label}</button>`).join('')}</div>` : ''}
        <div class="fg skd-g2">
          <label class="fl"><span id="trkEDateL">Date</span><input class="fi" type="date" id="trkEDate" value="${esc(iso(e?.entry_date) || today())}"></label>
          <div class="fl"><span>&nbsp;</span>${sw('trkERem', 'Payment reminder', !!e?.reminder_enabled)}</div>
        </div>
        <div class="fg skd-g3 trk-remf" id="trkERemF" ${e?.reminder_enabled ? '' : 'hidden'}>
          <label class="fl">Days before<input class="fi" type="number" min="0" max="31" id="trkERemDays" value="${num(e?.reminder_days_before)}"></label>
          <label class="fl">Repeat<select class="fi" id="trkERemFreq">${['once', 'daily', 'weekly'].map(x => `<option value="${x}" ${String(e?.reminder_frequency || 'once') === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label>
          <label class="fl trk-silent"><span>Silent</span><input type="checkbox" id="trkERemSilent" ${e?.reminder_silent ? 'checked' : ''}></label>
        </div>
        <p class="pln-hint" id="trkEHint"></p>`,
      main: e ? 'Save' : (recurring ? 'Add recurring' : 'Add expense'),
    });
    const hint = () => {
      const h = $('trkEHint'); if (!h) return;
      const day = Math.min(28, Number(val('trkEDate').slice(8, 10)) || 1);
      $('trkEDateL').textContent = freq === 'none' ? 'Date' : 'Starts on';
      if (freq === 'none') h.textContent = '';
      else if (freq === 'daily') h.textContent = 'Adds an entry every day from the start date, until the bucket ends.';
      else h.textContent = `Adds an entry on day ${day} ${freq === 'monthly' ? 'of every month' : `every ${freq.split(':')[1]} months`}, until the bucket ends. Past dates are filled in now.${isTpl && e ? ' Changes apply to new entries only.' : ''}`;
    };
    document.querySelectorAll('[data-type]').forEach(x => x.addEventListener('click', () => {
      $('trkEType').value = x.dataset.type;
      document.querySelectorAll('[data-type]').forEach(y => y.classList.toggle('is-on', y === x));
    }));
    $('trkEType').addEventListener('input', () => document.querySelectorAll('[data-type]').forEach(y => y.classList.toggle('is-on', y.dataset.type === val('trkEType'))));
    document.querySelectorAll('[data-freq]').forEach(x => x.addEventListener('click', () => {
      freq = x.dataset.freq;
      document.querySelectorAll('[data-freq]').forEach(y => y.classList.toggle('is-on', y === x));
      hint();
    }));
    $('trkEDate').addEventListener('input', hint);
    $('trkERem').addEventListener('change', () => { $('trkERemF').hidden = !$('trkERem').checked; });
    hint();
    $('trkEAmt').focus();
    onMain(async () => {
      const amount = parseFloat(val('trkEAmt'));
      const name = val('trkEName');
      const entry_date = val('trkEDate') || today();
      if (!Number.isFinite(amount) || amount <= 0) return showErr('Enter an amount more than 0.');
      if (!name) return showErr('Enter a name.');
      const rep = showFreq ? freqBody(freq, entry_date) : freqBody('none', entry_date);
      const body = {
        name, entry_type: val('trkEType') || null, entry_date, amount, ...rep,
        reminder_enabled: $('trkERem').checked ? 1 : 0,
        reminder_days_before: Math.min(31, Math.max(0, parseInt(val('trkERemDays'), 10) || 0)),
        reminder_frequency: val('trkERemFreq') || 'once',
        reminder_silent: $('trkERemSilent').checked ? 1 : 0,
      };
      busy(true);
      const r = e ? await getJson(`/api/expense-buckets/${b.id}/entries/${e.id}`, { method: 'PUT', body }) : await getJson(`/api/expense-buckets/${b.id}/entries`, { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false); return showErr(r?.error || 'Could not save.'); }
      S.mode = 'bucket'; S.bucketId = b.id;
      await afterChange(e ? 'Saved' : rep.auto_add_enabled ? 'Recurring payment added' : 'Expense added');
    });
  }

  function confirmDeleteEntry(entryId) {
    const b = findBucket(S.bucketId);
    const e = (S.bucketEntries || []).find(x => String(x.id) === String(entryId));
    if (!b || !e) return;
    confirmBox({
      title: e.is_template ? 'Delete recurring payment?' : 'Delete expense?', sub: esc(b.name),
      lines: [`Delete <b>${esc(e.name || 'this entry')}</b> · <b>${cur0(e.amount)}</b>${e.is_template ? '' : ` on ${esc(shortDate(e.entry_date))}`}?`, e.is_template ? 'Entries it already added stay in the bucket.' : ''].filter(Boolean),
      main: 'Delete',
      onYes: async () => {
        const r = await getJson(`/api/expense-buckets/${b.id}/entries/${e.id}`, { method: 'DELETE' });
        if (r?.success) await afterChange('Deleted');
        return r;
      },
    });
  }

  // ── Excel import ─────────────────────────────────────────────────────────
  function openImportModal() {
    const b = findBucket(S.bucketId);
    if (!b) return;
    let step = 0;
    openTrkModal({
      icon: ICON.sheet, title: 'Import from Excel', sub: esc(b.name),
      body: `<label class="skd-drop" id="trkImpDrop">
          <input type="file" id="trkImpFile" accept=".xlsx,.xls,.ods">
          <b>Drop the sheet here or <u>browse</u></b>
          <small id="trkImpPicked">Columns: date and amount (name optional)</small>
        </label>
        <div class="fg skd-g2">
          <label class="fl">Default name<input class="fi" id="trkImpName" value="${esc(b.name)}" maxlength="120"></label>
          <label class="fl">Type<input class="fi" id="trkImpType" placeholder="e.g. SIP" maxlength="60"></label>
        </div>
        <div id="trkImpArea"></div>`,
      main: 'Preview',
    });
    const drop = $('trkImpDrop');
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('is-over')));
    const reset = () => { const f = $('trkImpFile').files?.[0]; $('trkImpPicked').textContent = f ? f.name : 'Columns: date and amount (name optional)'; step = 0; $('trkImpArea').innerHTML = ''; showErr(''); busy(false, 'Preview'); };
    drop.addEventListener('drop', ev => { ev.preventDefault(); if (ev.dataTransfer?.files?.length) { $('trkImpFile').files = ev.dataTransfer.files; reset(); } });
    $('trkImpFile').addEventListener('change', reset);
    const form = () => { const fd = new FormData(); fd.append('file', $('trkImpFile').files[0]); fd.append('name', val('trkImpName')); fd.append('entry_type', val('trkImpType')); return fd; };
    const post = async url => {
      try { const res = await fetch(url, { method: 'POST', body: form() }); const data = await res.json().catch(() => ({})); return res.ok && !data?.error ? data : { error: data?.error || 'Request failed' }; } catch (_) { return { error: 'Network error' }; }
    };
    $('trkMain').addEventListener('click', async () => {
      if (!$('trkImpFile').files?.[0]) return showErr('Pick a file first.');
      showErr('');
      if (step === 0) {
        busy(true, 'Reading…');
        const d = await post(`/api/expense-buckets/${b.id}/import-excel/preview`);
        if (d.error) { busy(false, 'Preview'); return showErr(d.error); }
        const rows = (d.preview || []).slice(0, 8).map(r => `<div class="skd-prow"><b>${esc(r.name || val('trkImpName'))}</b><span>${esc(shortDate(r.entry_date))}</span><small></small><em class="emt-mono">${cur0(r.amount)}</em></div>`).join('');
        $('trkImpArea').innerHTML = `<div class="emt-pay-info skd-pinfo"><div><span>Rows</span><b>${num(d.count)}</b></div><div><span>Skipped</span><b>${num(d.skipped)}</b></div></div>
          <div class="skd-prows">${rows || '<div class="skd-none">No rows found.</div>'}</div>${num(d.count) > 8 ? `<p class="pln-hint">…and ${num(d.count) - 8} more</p>` : ''}`;
        step = 1;
        busy(!num(d.count), `Import ${plural(num(d.count), 'row')}`);
        return;
      }
      busy(true, 'Importing…');
      const d = await post(`/api/expense-buckets/${b.id}/import-excel`);
      if (d.error) { busy(false, 'Import'); return showErr(d.error); }
      await afterChange(`Imported ${plural(num(d.imported), 'entry', 'entries')}${num(d.skipped) ? `, skipped ${num(d.skipped)}` : ''}`);
    });
  }

  function renderTrackerGrid() { if (!S.loaded) { loadTracker(); return; } paint(); }

  const api_ = { monthKey, addMonthKey, lastMonths, monthLabel, shortDate, initials, rateLine, stepFor, trackerHero, calendarCells, bucketColor, bucketList, bucketHero, freqValue, freqBody, repeatLabel, perMonth, bucketStats, sparkPath };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.TrackerUi = api_;
  Object.assign(root, { loadTracker, renderTrackerGrid, openTrackerDetail, openExpenseBucketDetail });
})(typeof window !== 'undefined' ? window : globalThis);
