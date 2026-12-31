// Reports model shared by the web Reports page (reports-ui.js) and the mobile ReportsScreen
// (ExpenseManager_mobile/src/services/reportsModel.js is a copy of this file with an ES export footer).
// Input is GET /api/reports/summary: { rows: [[year, month, category, isExtra, amount, count, schedAmount, schedCount]],
// categories: [{ name, icon }], today: 'YYYY-MM-DD' }. Everything else (year / month / category totals, the heatmap,
// year-vs-year compare and the KPI tiles) is worked out here with plain loops, no DOM.
(function (root, factory) {
  const M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M;
  else root.ReportsModel = M;
})(typeof self !== 'undefined' ? self : this, function () {
  const UNCAT = '__none';
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PALETTE = ['#1B5E3F', '#2F55B5', '#C27C0E', '#6B3FB0', '#B4533A', '#2F7A6B', '#E5534B', '#4F8FE8', '#F0A33C', '#8E5BA8', '#1DA851', '#A1662F', '#3E7CB1', '#C2477A'];
  const GREY = '#8A9A91';
  const ICONS = [
    [['grocer', 'kirana', 'vegetable', 'fruit', 'milk', 'dairy', 'supermarket'], '🛒'],
    [['dining', 'restaurant', 'food', 'cafe', 'coffee', 'swiggy', 'zomato', 'eat', 'snack'], '🍽'],
    [['fuel', 'petrol', 'diesel', 'cng', 'gas station'], '⛽'],
    [['electric', 'bill', 'utilit', 'water', 'power', 'gas'], '💡'],
    [['rent', 'house', 'home', 'property', 'plot', 'flat', 'society', 'maintenance'], '🏠'],
    [['loan', 'emi', 'credit card', 'interest'], '🏦'],
    [['school', 'educat', 'tuition', 'college', 'course', 'book'], '🎓'],
    [['travel', 'trip', 'flight', 'hotel', 'holiday', 'vacation', 'train'], '✈️'],
    [['cab', 'taxi', 'uber', 'ola', 'transport', 'metro', 'bus', 'auto', 'parking', 'toll'], '🚕'],
    [['shop', 'cloth', 'amazon', 'flipkart', 'fashion', 'apparel'], '🛍'],
    [['health', 'medic', 'doctor', 'hospital', 'pharma', 'medicine', 'gym', 'fitness'], '💊'],
    [['movie', 'entertain', 'netflix', 'ott', 'subscription', 'game', 'music'], '🎬'],
    [['invest', 'sip', 'mutual', 'stock', 'saving', 'fd', 'deposit'], '📈'],
    [['mobile', 'phone', 'internet', 'recharge', 'broadband', 'wifi', 'dth'], '📱'],
    [['insur', 'policy', 'premium'], '🛡'],
    [['gift', 'donat', 'charity', 'festival', 'puja', 'wedding'], '🎁'],
    [['kid', 'child', 'baby', 'toy'], '🧸'],
    [['pet'], '🐾'],
    [['car', 'bike', 'vehicle', 'service', 'repair'], '🔧'],
    [['family', 'household', 'personal', 'care', 'salon'], '🧺'],
  ];

  const num = v => Number(v) || 0;
  const r2 = v => Math.round(num(v) * 100) / 100;
  const pad2 = n => String(n).padStart(2, '0');
  function localToday() { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function catKey(name) { const k = String(name == null ? '' : name).trim().replace(/\s+/g, ' ').toLowerCase(); return k || UNCAT; }
  function guessIcon(name) {
    const raw = String(name || '').trim().toLowerCase();
    if (!raw) return '⋯';
    const hit = ICONS.find(([words]) => words.some(w => raw.includes(w)));
    return hit ? hit[1] : '📦';
  }
  function daysIn(y, m) { return new Date(y, m, 0).getDate(); }
  function pctChange(a, b) { return b ? (num(a) - num(b)) / Math.abs(num(b)) * 100 : null; }

  // ₹1.25L / ₹2.40Cr for rupees, 12.5k / 1.2M otherwise. Whole small numbers stay whole.
  function short(n, sym) {
    const s = sym == null ? '₹' : String(sym);
    const v = num(n), a = Math.abs(v), sign = v < 0 ? '−' : '';
    const indian = s === '₹' || s === 'Rs' || s === 'Rs.';
    const fx = (x, d) => { const t = x.toFixed(d); return t.includes('.') ? t.replace(/\.?0+$/, '') : t; };
    if (indian) {
      if (a >= 1e7) return `${sign}${s}${fx(a / 1e7, 2)}Cr`;
      if (a >= 1e5) return `${sign}${s}${fx(a / 1e5, a >= 1e6 ? 1 : 2)}L`;
    } else {
      if (a >= 1e9) return `${sign}${s}${fx(a / 1e9, 2)}B`;
      if (a >= 1e6) return `${sign}${s}${fx(a / 1e6, 2)}M`;
    }
    if (a >= 1000) return `${sign}${s}${fx(a / 1000, 1)}k`;
    return `${sign}${s}${Math.round(a)}`;
  }

  // ── build the index ───────────────────────────────────────────────────────
  // opts.sched === false drops future-dated (scheduled) amounts, so totals are what was actually spent so far.
  function prepare(payload, opts) {
    const p = payload || {};
    const sched = !opts || opts.sched !== false;
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(p.today || '')) ? p.today : localToday();
    const ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7));
    const iconBy = {};
    (Array.isArray(p.categories) ? p.categories : []).forEach(c => { const k = catKey(c && c.name); if (k !== UNCAT && c.icon && c.icon !== '📦') iconBy[k] = c.icon; });
    const cats = new Map();
    const rows = [];
    let hasSched = false;
    (Array.isArray(p.rows) ? p.rows : []).forEach(raw => {
      if (!Array.isArray(raw)) return;
      const y = Math.trunc(num(raw[0])), m = Math.trunc(num(raw[1]));
      if (!y || m < 1 || m > 12) return;
      const name = String(raw[2] == null ? '' : raw[2]).trim().replace(/\s+/g, ' ');
      const key = catKey(name);
      const sa = num(raw[6]), sn = Math.trunc(num(raw[7]));
      if (sa || sn) hasSched = true;
      let amt = num(raw[4]), n = Math.trunc(num(raw[5]));
      if (!sched) { amt -= sa; n -= sn; }
      if (Math.abs(amt) < 0.005 && n <= 0) return;
      if (!cats.has(key)) cats.set(key, { key, name: key === UNCAT ? 'Uncategorised' : name, icon: key === UNCAT ? '⋯' : (iconBy[key] || guessIcon(name)), life: 0, color: GREY });
      const c = cats.get(key);
      c.life += amt;
      rows.push({ y, m, key, x: !!num(raw[3]), amt: r2(amt), n: Math.max(0, n), s: sched ? r2(sa) : 0, sn: sched ? Math.max(0, sn) : 0 });
    });
    // Colours by lifetime rank so the biggest categories get the most distinct ones; Uncategorised stays grey.
    let i = 0;
    [...cats.values()].sort((a, b) => b.life - a.life || a.name.localeCompare(b.name)).forEach(c => { if (c.key !== UNCAT) c.color = PALETTE[i++ % PALETTE.length]; });
    const years = [...new Set(rows.map(r => r.y))].sort((a, b) => a - b);
    return { rows, cats, years, today, ty, tm, sched, hasSched };
  }

  // f: { cat, years: [..], month, exclude: [keys] }
  function match(r, f) {
    if (!f) return true;
    if (f.cat && r.key !== f.cat) return false;
    if (f.years && f.years.indexOf(r.y) < 0) return false;
    if (f.month && r.m !== f.month) return false;
    if (f.exclude && f.exclude.indexOf(r.key) >= 0) return false;
    return true;
  }
  const blank = () => ({ total: 0, fair: 0, extra: 0, count: 0, sched: 0, schedCount: 0 });
  function add(o, r) { o.total += r.amt; if (r.x) o.extra += r.amt; else o.fair += r.amt; o.count += r.n; o.sched += r.s; o.schedCount += r.sn; return o; }
  function fin(o) { o.total = r2(o.total); o.fair = r2(o.fair); o.extra = r2(o.extra); o.sched = r2(o.sched); return o; }
  function sum(M, f) { const o = blank(); M.rows.forEach(r => { if (match(r, f)) add(o, r); }); return fin(o); }

  function isFuture(M, y, m) { return y > M.ty || (y === M.ty && m > M.tm); }

  function yearRows(M, f) {
    const by = {};
    M.years.forEach(y => { by[y] = blank(); });
    M.rows.forEach(r => { if (match(r, f)) add(by[r.y], r); });
    return M.years.map(y => Object.assign(fin(by[y]), { year: y, future: y > M.ty }));
  }
  function monthRows(M, year, f) {
    const out = MON3.map((_, i) => Object.assign(blank(), { month: i + 1 }));
    const ff = Object.assign({}, f, { years: [year] });
    M.rows.forEach(r => { if (match(r, ff)) add(out[r.m - 1], r); });
    return out.map(o => Object.assign(fin(o), { future: isFuture(M, year, o.month) }));
  }
  function catRows(M, f) {
    const by = new Map();
    M.rows.forEach(r => { if (match(r, f)) add(by.get(r.key) || by.set(r.key, blank()).get(r.key), r); });
    let total = 0;
    by.forEach(o => { total += o.total; });
    return [...by.entries()].map(([key, o]) => {
      const c = M.cats.get(key);
      return Object.assign(fin(o), { key, name: c.name, icon: c.icon, color: c.color, share: total ? o.total / total * 100 : 0 });
    }).filter(o => Math.abs(o.total) >= 0.005 || o.count).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }
  function sortCats(list, by) {
    const out = list.slice();
    if (by === 'name') out.sort((a, b) => a.name.localeCompare(b.name));
    else if (by === 'extra') out.sort((a, b) => b.extra - a.extra || b.total - a.total);
    else if (by === 'count') out.sort((a, b) => b.count - a.count || b.total - a.total);
    return out;
  }

  // Heatmap: rows = categories, cols = years (mode 'year') or months of one year (mode 'month').
  function matrix(M, opt) {
    const o = opt || {};
    const cols = o.mode === 'month' ? MON3.map((_, i) => i + 1) : (o.years || M.years);
    const keys = o.keys || catRows(M, o.mode === 'month' ? { years: [o.year] } : { years: cols }).map(c => c.key);
    const idx = {}; keys.forEach((k, i) => { idx[k] = i; });
    const cells = keys.map(() => cols.map(() => 0));
    M.rows.forEach(r => {
      const ri = idx[r.key]; if (ri === undefined) return;
      if (o.mode === 'month') { if (r.y === o.year) cells[ri][r.m - 1] += r.amt; }
      else { const ci = cols.indexOf(r.y); if (ci >= 0) cells[ri][ci] += r.amt; }
    });
    let max = 0;
    cells.forEach(row => row.forEach(v => { if (v > max) max = v; }));
    return { cols, max, rows: keys.map((k, i) => { const c = M.cats.get(k); return { key: k, name: c.name, icon: c.icon, color: c.color, cells: cells[i].map(r2) }; }) };
  }

  function compare(M, a, b, exclude) {
    const ex = (exclude || []).filter(Boolean);
    const A = catRows(M, { years: [a], exclude: ex }), B = catRows(M, { years: [b], exclude: ex });
    const map = new Map();
    A.forEach(c => map.set(c.key, { key: c.key, a: c.total, b: 0 }));
    B.forEach(c => { const o = map.get(c.key) || { key: c.key, a: 0, b: 0 }; o.b = c.total; map.set(c.key, o); });
    const rows = [...map.values()].map(o => { const c = M.cats.get(o.key); return { key: o.key, name: c.name, icon: c.icon, color: c.color, a: r2(o.a), b: r2(o.b), diff: r2(o.b - o.a), pct: pctChange(o.b, o.a) }; })
      .sort((x, y) => y.diff - x.diff || x.name.localeCompare(y.name));
    const ta = r2(rows.reduce((s, r) => s + r.a, 0)), tb = r2(rows.reduce((s, r) => s + r.b, 0));
    return { rows, total: { a: ta, b: tb, diff: r2(tb - ta), pct: pctChange(tb, ta) } };
  }

  // "Typical scale": when one bar dwarfs the rest, cap the axis near the second biggest so the others stay readable.
  function typicalCap(values) {
    const v = values.map(num).filter(x => x > 0).sort((a, b) => b - a);
    if (v.length < 3) return v[0] || 0;
    return v[0] > v[1] * 1.6 ? v[1] * 1.15 : v[0];
  }
  function hasOutlier(values) { const v = values.map(num).filter(x => x > 0).sort((a, b) => b - a); return v.length >= 3 && v[0] > v[1] * 1.6; }

  // ── KPI tiles ─────────────────────────────────────────────────────────────
  // st: { lvl: 'all'|'year'|'month', y, m, cat }. fmt: { cur(n), short(n) }. tone: good | bad | warn | ''.
  function kpis(M, st, fmt) {
    const cur = fmt && fmt.cur ? fmt.cur : (n => String(r2(n)));
    const sh = fmt && fmt.short ? fmt.short : (n => short(n));
    const f = st.cat ? { cat: st.cat } : null;
    const delta = p => p === null || !isFinite(p) ? '—' : `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(0)}%`;
    const dTone = p => p === null || !isFinite(p) ? '' : p > 0 ? 'bad' : 'good';
    if (st.lvl === 'year' || st.lvl === 'month') {
      const Y = st.y;
      const ms = monthRows(M, Y, f);
      if (st.lvl === 'year') {
        const t = sum(M, Object.assign({}, f, { years: [Y] }));
        const prev = M.years.indexOf(Y - 1) >= 0 ? sum(M, Object.assign({}, f, { years: [Y - 1] })).total : 0;
        const withData = ms.filter(x => x.total > 0);
        const peak = withData.reduce((b, x) => (!b || x.total > b.total ? x : b), null);
        const p = pctChange(t.total, prev);
        return [
          { k: 'total', l: 'TOTAL', v: sh(t.total), s: `${t.count.toLocaleString('en-IN')} items`, tone: '' },
          { k: 'fair', l: 'FAIR', v: sh(t.fair), s: t.total ? `${(t.fair / t.total * 100).toFixed(1)}%` : '—', tone: 'good' },
          { k: 'extra', l: 'EXTRA', v: sh(t.extra), s: t.total ? `${(t.extra / t.total * 100).toFixed(1)}% of total` : '—', tone: 'warn' },
          { k: 'delta', l: `VS ${Y - 1}`, v: delta(p), s: prev ? `was ${sh(prev)}` : 'no data', tone: dTone(p) },
          { k: 'pm', l: 'PER MONTH', v: sh(withData.length ? t.total / withData.length : 0), s: `${withData.length} month${withData.length === 1 ? '' : 's'} with data`, tone: '' },
          { k: 'peak', l: 'PEAK MONTH', v: peak ? MON3[peak.month - 1] : '—', s: peak ? sh(peak.total) : '', tone: '' },
        ];
      }
      const m = st.m, mo = ms[m - 1];
      const pm = m > 1 ? ms[m - 2] : (M.years.indexOf(Y - 1) >= 0 ? monthRows(M, Y - 1, f)[11] : null);
      const ly = M.years.indexOf(Y - 1) >= 0 ? monthRows(M, Y - 1, f)[m - 1] : null;
      const p1 = pm && pm.total ? pctChange(mo.total, pm.total) : null, p2 = ly && ly.total ? pctChange(mo.total, ly.total) : null;
      const d = daysIn(Y, m);
      return [
        { k: 'total', l: 'TOTAL', v: cur(mo.total), s: `${mo.count} item${mo.count === 1 ? '' : 's'}`, tone: '' },
        { k: 'fair', l: 'FAIR', v: sh(mo.fair), s: mo.total ? `${(mo.fair / mo.total * 100).toFixed(0)}%` : '—', tone: 'good' },
        { k: 'extra', l: 'EXTRA', v: sh(mo.extra), s: mo.total ? `${(mo.extra / mo.total * 100).toFixed(0)}%` : '—', tone: 'warn' },
        { k: 'dm', l: 'VS LAST MONTH', v: delta(p1), s: pm && pm.total ? sh(pm.total) : '—', tone: dTone(p1) },
        { k: 'dy', l: `VS ${MON3[m - 1].toUpperCase()} ${Y - 1}`, v: delta(p2), s: ly && ly.total ? sh(ly.total) : '—', tone: dTone(p2) },
        { k: 'pd', l: 'PER DAY', v: sh(mo.total / d), s: `${d} days`, tone: '' },
      ];
    }
    const yrs = yearRows(M, f);
    const past = yrs.filter(y => !y.future);
    const spent = past.reduce((s, y) => s + y.total - y.sched, 0);
    const extra = past.reduce((s, y) => s + y.extra, 0);
    const items = past.reduce((s, y) => s + y.count - y.schedCount, 0);
    const big = past.reduce((b, y) => (!b || y.total > b.total ? y : b), null);
    // Growth: compound yearly change from the first to the last complete year (the current year is still running).
    const full = past.filter(y => y.year < M.ty && y.total > 0);
    let gL = 'GROWTH / YEAR', gV = '—', gS = 'needs 2 full years', gT = '';
    if (full.length >= 2) {
      const a = full[0], b = full[full.length - 1], n = b.year - a.year;
      const g = (Math.pow(b.total / a.total, 1 / n) - 1) * 100;
      gV = `${g >= 0 ? '+' : '−'}${Math.abs(g).toFixed(0)}%`; gS = `${a.year}→${b.year}`; gT = g > 0 ? 'bad' : 'good';
    }
    const fut = sum(M, Object.assign({}, f, {}));
    const range = past.length ? (past[0].year === past[past.length - 1].year ? String(past[0].year) : `${past[0].year}–${String(past[past.length - 1].year).slice(2)}`) : '';
    const out = [
      { k: 'spent', l: `SPENT ${range}`.trim(), v: sh(spent), s: `${items.toLocaleString('en-IN')} items`, tone: '' },
      { k: 'avg', l: 'AVERAGE YEAR', v: sh(past.length ? spent / past.length : 0), s: `${past.length} year${past.length === 1 ? '' : 's'}`, tone: '' },
      { k: 'big', l: 'BIGGEST YEAR', v: big ? String(big.year) : '—', s: big ? sh(big.total) : '', tone: '' },
      { k: 'growth', l: gL, v: gV, s: gS, tone: gT },
      { k: 'xshare', l: 'EXTRA SHARE', v: spent ? `${(extra / (spent || 1) * 100).toFixed(1)}%` : '—', s: `${sh(extra)} avoidable`, tone: 'warn' },
    ];
    if (M.hasSched) out.push({ k: 'sched', l: 'SCHEDULED', v: M.sched ? sh(fut.sched) : 'hidden', s: M.sched ? `${fut.schedCount} future entr${fut.schedCount === 1 ? 'y' : 'ies'}` : 'turn on to include', tone: '' });
    else {
      const thisYear = yrs.find(y => y.year === M.ty);
      out.push({ k: 'ytd', l: `${M.ty} SO FAR`, v: sh(thisYear ? thisYear.total : 0), s: `${MON3[M.tm - 1]} ${M.ty}`, tone: '' });
    }
    return out;
  }

  // Short notes for a month or a category (plain text).
  function monthNotes(M, y, m, cat, sh) {
    const f = cat ? { cat } : null;
    const mo = monthRows(M, y, f)[m - 1];
    const cats = catRows(M, { years: [y], month: m });
    const yr = sum(M, Object.assign({}, f, { years: [y] }));
    const out = [];
    if (!cat && cats[0] && mo.total) out.push({ tone: 'info', t: `${cats[0].icon} ${cats[0].name} was the biggest share at ${sh(cats[0].total)} (${cats[0].share.toFixed(0)}%).` });
    if (isFuture(M, y, m)) out.push({ tone: 'sched', t: 'Future month: these entries are dated ahead and have not been paid yet.' });
    else if (mo.total && yr.total && mo.extra / mo.total > 0.2 && mo.extra / mo.total > yr.extra / yr.total + 0.05) out.push({ tone: 'warn', t: `Extra spending was ${(mo.extra / mo.total * 100).toFixed(0)}% this month, above your usual ${(yr.extra / yr.total * 100).toFixed(0)}% for ${y}.` });
    const avg = yr.total / Math.max(1, monthRows(M, y, f).filter(x => x.total > 0).length);
    if (mo.total && avg && mo.total > avg * 1.5) out.push({ tone: 'warn', t: `${MONL[m - 1]} was ${(mo.total / avg).toFixed(1)}× your average month in ${y}.` });
    return out;
  }

  function csv(rows) {
    return rows.map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
  }


  // Compare leaves out one chosen category, or with a category filter everything but that category.
  function cmpExclude(M, cat, cex) { return cat ? [...M.cats.keys()].filter(k => k !== cat) : (cex ? [cex] : []); }

  // Export payload for the PDF template (printReport 'custom') and CSV, from what is on screen.
  // st: { lvl, y, m, view, cat, ca, cb, cex, sched, ex: { scope: 'view'|'year'|'all', months, cats, items }, items: [filtered month items] | null }
  // Returns { title, subtitle, breadcrumb, totals: { total, fair, extra, count }, tables: [{ title, columns, rows }] }.
  function buildExport(M, st, fmt) {
    const cur = fmt && fmt.cur ? fmt.cur : (n => String(r2(n)));
    const ex = Object.assign({ scope: 'view', months: true, cats: true, items: true }, st.ex || {});
    const f = st.cat ? { cat: st.cat } : null;
    const catName = st.cat && M.cats.get(st.cat) ? M.cats.get(st.cat).name : '';
    let lvl = st.lvl, view = st.view;
    if (ex.scope === 'year') { lvl = 'year'; view = 'time'; }
    if (ex.scope === 'all') { lvl = 'all'; view = 'time'; }
    const Y = st.y, m = st.m;
    const tables = [];
    const yrs = yearRows(M, f).filter(y => st.sched !== false || !y.future);
    const tot = list => list.reduce((a, y) => ({ total: a.total + y.total, fair: a.fair + y.fair, extra: a.extra + y.extra, count: a.count + y.count }), { total: 0, fair: 0, extra: 0, count: 0 });
    const catTable = (flt, t) => ({ title: t, columns: ['Category', 'Total', 'Fair', 'Extra', 'Items', 'Share'], rows: catRows(M, flt).map(c => [c.name, cur(c.total), cur(c.fair), cur(c.extra), String(c.count), `${c.share.toFixed(1)}%`]) });
    let title, subtitle, breadcrumb, totals, fallback;
    if (view === 'cmp' && ex.scope === 'view') {
      const exc = cmpExclude(M, st.cat, st.cex);
      const C = compare(M, Number(st.ca), Number(st.cb), exc);
      title = `Expense Report - ${st.ca} vs ${st.cb}`;
      subtitle = st.cat ? catName : st.cex && M.cats.get(st.cex) ? `Leaving out ${M.cats.get(st.cex).name}` : 'By category';
      breadcrumb = 'Reports / Compare';
      tables.push({ title: 'Year vs year', columns: ['Category', String(st.ca), String(st.cb), 'Change', '%'], rows: C.rows.concat([Object.assign({ name: 'Total' }, C.total)]).map(r => [r.name, cur(r.a), cur(r.b), cur(r.diff), r.a ? `${r.pct >= 0 ? '+' : ''}${r.pct.toFixed(0)}%` : '—']) });
      totals = sum(M, { years: [Number(st.cb)], exclude: exc });
      fallback = { years: [Number(st.cb)] };
    } else if (lvl === 'all') {
      title = 'Expense Report - All Years'; subtitle = catName || 'Year-wise spending'; breadcrumb = 'Reports';
      if (ex.months || view !== 'cat') tables.push({ title: 'Yearly breakdown', columns: ['Year', 'Total', 'Fair', 'Extra', 'Items'], rows: yrs.slice().reverse().map(y => [String(y.year) + (y.future ? ' (scheduled)' : ''), cur(y.total), cur(y.fair), cur(y.extra), String(y.count)]) });
      fallback = Object.assign({ years: yrs.map(y => y.year) }, f || {});
      if (ex.cats || view === 'cat') tables.push(catTable(fallback, 'By category'));
      totals = tot(yrs);
    } else if (lvl === 'year') {
      title = `Expense Report - ${Y}`; subtitle = catName || 'Monthly breakdown'; breadcrumb = `Reports / ${Y}`;
      const ms = monthRows(M, Y, f);
      if (ex.months || view !== 'cat') tables.push({ title: 'Monthly breakdown', columns: ['Month', 'Total', 'Fair', 'Extra', 'Items'], rows: ms.filter(r => r.total || r.count).map(r => [MONL[r.month - 1], cur(r.total), cur(r.fair), cur(r.extra), String(r.count)]) });
      fallback = Object.assign({ years: [Y] }, f || {});
      if (ex.cats || view === 'cat') tables.push(catTable(fallback, 'By category'));
      totals = sum(M, fallback);
    } else {
      title = `Expense Report - ${MONL[m - 1]} ${Y}`; subtitle = catName || 'Items and categories'; breadcrumb = `Reports / ${Y} / ${MONL[m - 1]}`;
      fallback = Object.assign({ years: [Y], month: m }, f || {});
      if (ex.cats || view === 'cat') tables.push(catTable(fallback, 'By category'));
      if (ex.items && Array.isArray(st.items)) tables.push({ title: 'Items', columns: ['#', 'Date', 'Item', 'Category', 'Amount', 'Type'], rows: st.items.map((e, i) => [String(i + 1), e.purchase_date || '', e.item_name || '-', e.category || 'Uncategorised', cur(e.amount), num(e.is_extra) ? 'Extra' : 'Fair']) });
      totals = sum(M, fallback);
    }
    if (!tables.length) tables.push(catTable(fallback, 'By category'));
    return { title, subtitle, breadcrumb, totals: { total: r2(totals.total), fair: r2(totals.fair), extra: r2(totals.extra), count: totals.count }, tables };
  }
  // CSV rows for an export payload.
  function exportCsv(x) {
    const rows = [[x.title], [x.subtitle], []];
    x.tables.forEach(t => { rows.push([t.title], t.columns, ...t.rows, []); });
    return csv(rows);
  }

  return { UNCAT, MON3, MONL, PALETTE, catKey, guessIcon, short, pctChange, daysIn, prepare, sum, isFuture, yearRows, monthRows, catRows, sortCats, matrix, compare, typicalCap, hasOutlier, kpis, monthNotes, csv, cmpExclude, buildExport, exportCsv };
});
