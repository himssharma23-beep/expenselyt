// Reports (tab "reports"). One call to /api/reports/summary feeds every view through ReportsModel (reports-model.js):
//  - Over time: All years → a year → a month, with a stacked fair / extra bar chart ("typical scale" for outliers),
//    a year or month table and a category panel. A month lists its real items (search, fair / extra, sort, group by category).
//  - By category: every category with share, fair · extra, change vs last year, and a category × year / month heatmap.
//  - Compare: any two years side by side per category, optionally leaving one category out.
// A category filter (hero picker or a category's pop-up) narrows every view; future-dated (scheduled) entries can be hidden.
// Export pop-up: CSV download, a PDF through the shared server template (printReport 'custom') or the browser's print.
// Loaded before app.js; app.js calls loadReports() from switchTab.
(function (root) {
  const RM = root.ReportsModel || (typeof require === 'function' ? require('./reports-model.js') : null);
  const { MON3, MONL } = RM;
  const VIEWS = [['time', 'Over time'], ['cat', 'By category'], ['cmp', 'Compare']];
  const PAGE = 60;

  const num = v => Number(v) || 0;
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const cur = n => {
    const v = Math.round(num(n) * 100) / 100;
    const s = typeof fmtCur === 'function' ? fmtCur(v) : `₹${v.toLocaleString('en-IN')}`;
    return Number.isInteger(v) ? String(s).replace(/[.,]00(?=\D*$)/, '') : s;
  };
  const sym = () => { const s = String(cur(0)).replace(/[\d.,\s -]/g, ''); return s || '₹'; };
  const sh = n => RM.short(n, sym());
  const plural = (n, one, many) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : (many || one + 's')}`;
  const fmtD = iso => { const [y, m, d] = String(iso || '').split('-').map(Number); return d ? { d, mo: MON3[m - 1], y } : { d: '', mo: '', y: '' }; };
  const deltaChip = p => {
    if (p === null || p === undefined || !isFinite(p)) return '<span class="rpx-dchip">—</span>';
    return `<span class="rpx-dchip ${p > 0 ? 'is-up' : 'is-down'}">${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(0)}%</span>`;
  };

  const S = {
    data: null, M: null, lvl: 'all', y: null, m: null, view: 'time', sched: true, clip: true, cat: null,
    csort: 'amt', ca: null, cb: null, cex: '', mq: '', mtype: 'all', mmode: 'items', msort: 'date', mShow: PAGE,
    items: null, itemsKey: '', loadingItems: false, pop: null, ex: { scope: 'view', months: true, cats: true, items: true }, error: '',
  };

  function rebuild() {
    S.M = RM.prepare(S.data, { sched: S.sched });
    const M = S.M;
    if (S.cat && !M.cats.has(S.cat)) S.cat = null;
    const pastYears = M.years.filter(y => y <= M.ty);
    if (!S.y || M.years.indexOf(S.y) < 0) S.y = pastYears.length ? pastYears[pastYears.length - 1] : (M.years[M.years.length - 1] || M.ty);
    if (S.lvl !== 'all' && M.years.indexOf(S.y) < 0) S.lvl = 'all';
    const yrs = pastYears.length ? pastYears : M.years;
    if (!S.cb || M.years.indexOf(Number(S.cb)) < 0) S.cb = yrs[yrs.length - 1] || null;
    if (!S.ca || M.years.indexOf(Number(S.ca)) < 0) S.ca = yrs.length > 1 ? yrs[yrs.length - 2] : S.cb;
  }

  async function load() {
    const main = document.getElementById('main');
    if (!S.data && main) main.innerHTML = '<div class="tab-content rpx-page"><div class="rpx-loading">Loading reports…</div></div>';
    const data = await api('/api/reports/summary');
    if (!data || data.error) {
      if (main) main.innerHTML = `<div class="tab-content rpx-page"><div class="rpx-empty">${esc(data?.error || 'Could not load reports.')}</div></div>`;
      return;
    }
    S.data = data;
    S.lvl = 'all'; S.view = 'time'; S.cat = null; S.items = null; S.itemsKey = ''; S.pop = null; S.mq = '';
    S.y = null; S.ca = null; S.cb = null;
    rebuild();
    render();
  }

  // ── navigation ────────────────────────────────────────────────────────────
  function goAll() { S.lvl = 'all'; render(); }
  function goYear(y) { S.lvl = 'year'; S.y = y; render(); }
  function goMonth(m, y) {
    if (y) S.y = y;
    S.lvl = 'month'; S.m = m; S.mq = ''; S.mShow = PAGE;
    render();
    loadItems();
  }
  async function loadItems() {
    const key = `${S.y}-${S.m}`;
    if (S.itemsKey === key && S.items) return;
    S.loadingItems = true; S.items = null; S.itemsKey = key;
    render();
    const data = await api(`/api/expenses?year=${S.y}&month=${String(S.m).padStart(2, '0')}`);
    if (S.itemsKey !== key) return;
    S.items = data && Array.isArray(data.expenses) ? data.expenses : [];
    S.loadingItems = false;
    if (S.lvl === 'month') render();
  }
  function stepMonth(dir) {
    let y = S.y, m = S.m + dir;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    if (S.M.years.indexOf(y) < 0) return;
    goMonth(m, y);
  }

  // ── pieces ────────────────────────────────────────────────────────────────
  function crumbs() {
    const parts = [{ l: 'All years', act: 'all' }];
    if (S.lvl !== 'all') parts.push({ l: String(S.y), act: 'year', v: S.y });
    if (S.lvl === 'month') parts.push({ l: MONL[S.m - 1] });
    return parts.map((p, i) => i === parts.length - 1
      ? `<span>${esc(p.l)}</span>`
      : `<button type="button" class="rpx-crumb" data-act="${p.act}" data-v="${p.v || ''}">${esc(p.l)}</button><span class="rpx-sep">›</span>`).join('');
  }
  function title() { return S.lvl === 'all' ? 'Reports' : S.lvl === 'year' ? `Reports · ${S.y}` : `${MONL[S.m - 1]} ${S.y}`; }
  function scopeL() {
    const M = S.M, past = M.years.filter(y => y <= M.ty);
    if (S.lvl === 'year') return String(S.y);
    if (S.lvl === 'month') return `${MON3[S.m - 1]} ${S.y}`;
    return past.length ? (past.length === 1 ? String(past[0]) : `${past[0]}–${past[past.length - 1]}`) : 'All years';
  }
  function scopeFilter(extra) {
    const M = S.M;
    const f = S.lvl === 'all' ? { years: M.years.filter(y => S.sched || y <= M.ty) } : S.lvl === 'year' ? { years: [S.y] } : { years: [S.y], month: S.m };
    return Object.assign(f, extra || {});
  }
  const catOf = k => S.M.cats.get(k);

  function hero() {
    const M = S.M;
    const cats = RM.catRows(M, {});
    return `<section class="rpx-hero">
      <div class="rpx-htop">
        <div class="rpx-htitle"><nav class="rpx-crumbs" aria-label="Breadcrumb">${crumbs()}</nav><h1>${esc(title())}</h1></div>
        <button type="button" class="rpx-hbtn" data-act="export"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"/></svg>Export / Print</button>
      </div>
      <div class="rpx-hbar">
        <div class="rpx-tabs" role="tablist" aria-label="Report view">${VIEWS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.view === k}" class="${S.view === k ? 'is-on' : ''}" data-act="view" data-v="${k}">${l}</button>`).join('')}</div>
        <span class="rpx-sp"></span>
        <label class="rpx-catsel"><span class="rpx-vh">Category filter</span>
          <select data-act="catsel" aria-label="Category filter"><option value="">All categories</option>${cats.map(c => `<option value="${esc(c.key)}" ${S.cat === c.key ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</select></label>
        ${S.cat ? `<span class="rpx-chip">${esc(catOf(S.cat).icon + ' ' + catOf(S.cat).name)}<button type="button" aria-label="Clear category filter" data-act="clearcat">✕</button></span>` : ''}
        ${M.hasSched ? `<label class="rpx-sw-l"><button type="button" role="switch" aria-checked="${S.sched}" aria-label="Include scheduled future entries" class="rpx-sw ${S.sched ? 'is-on' : ''}" data-act="sched"><i></i></button>Show scheduled</label>` : ''}
      </div>
    </section>`;
  }

  function kpiTiles() {
    const list = RM.kpis(S.M, { lvl: S.lvl, y: S.y, m: S.m, cat: S.cat }, { cur, short: sh });
    return `<div class="rpx-kpis">${list.map(k => `<div class="rpx-kpi tone-${k.tone || 'none'}" data-k="${k.k}"><small>${esc(k.l)}</small><b>${esc(k.v)}</b><span>${esc(k.s)}</span></div>`).join('')}</div>`;
  }

  function barsHtml(items, act, selected) {
    const vals = items.map(b => b.total);
    const max = Math.max(0, ...vals) || 1;
    const outlier = RM.hasOutlier(vals);
    const cap = S.clip && outlier ? RM.typicalCap(vals) : max;
    const fc = S.cat ? catOf(S.cat).color : '#4C8A6B';
    const bars = items.map(b => {
      const v = b.total, cut = v > cap + 0.01, sel = selected === b.id;
      const h = v > 0 ? Math.max(Math.min(v, cap) / cap * 100, 1.5) : 0;
      const s = Math.min(b.sched || 0, v), rest = v ? (v - s) / v : 0;
      const top = (sel || cut || (v === max && v > 0)) && v ? sh(v) : '';
      return `<button type="button" class="rpx-bar ${sel ? 'is-sel' : ''}" data-act="${act}" data-v="${b.id}" ${v ? '' : 'disabled'} aria-label="${esc(b.full + ' ' + cur(v))}" title="${esc(`${b.full}: ${cur(v)} · fair ${cur(b.fair)} · extra ${cur(b.extra)}${s ? ` · scheduled ${cur(s)}` : ''}`)}">
        <span class="rpx-bl ${cut ? 'is-cut' : ''}">${esc(top)}</span>
        <span class="rpx-bt" style="height:${h.toFixed(2)}%">${s ? `<i class="rpx-bs" style="flex:${s}"></i>` : ''}<i class="rpx-bx" style="flex:${Math.max(0, b.extra * rest)}"></i><i class="rpx-bf" style="flex:${Math.max(0, b.fair * rest)};background:${fc}"></i>${cut ? '<i class="rpx-cut"></i>' : ''}</span>
      </button>`;
    }).join('');
    const labels = items.map(b => `<span class="${selected === b.id ? 'is-sel' : ''}">${esc(b.label)}</span>`).join('');
    return { html: `<div class="rpx-bars" style="--n:${items.length}">${bars}</div><div class="rpx-blabels" style="--n:${items.length}">${labels}</div>`, outlier };
  }

  function chartCard() {
    const M = S.M, f = S.cat ? { cat: S.cat } : null;
    let items, act, sel, t;
    if (S.lvl === 'all') {
      const yrs = RM.yearRows(M, f).filter(y => S.sched || !y.future);
      items = yrs.map(y => Object.assign({}, y, { id: y.year, label: yrs.length > 8 ? `’${String(y.year).slice(2)}` : String(y.year), full: String(y.year) }));
      act = 'year'; sel = S.y; t = 'Spending by year';
    } else {
      items = RM.monthRows(M, S.y, f).map(m => Object.assign({}, m, { id: m.month, label: MON3[m.month - 1], full: `${MONL[m.month - 1]} ${S.y}` }));
      act = 'month'; sel = S.lvl === 'month' ? S.m : null; t = `Monthly spending · ${S.y}`;
    }
    const b = barsHtml(items, act, sel);
    const anySched = items.some(i => i.sched > 0);
    return `<section class="rpx-card rpx-chart">
      <div class="rpx-chead"><h3>${esc(t)}${S.cat ? ` · ${esc(catOf(S.cat).name)}` : ''}</h3>
        <span class="rpx-legend"><span><i style="background:${S.cat ? catOf(S.cat).color : '#4C8A6B'}"></i>Fair</span><span><i style="background:#F0A33C"></i>Extra</span>${anySched ? '<span><i class="is-sched"></i>Scheduled</span>' : ''}</span>
        ${b.outlier ? `<button type="button" class="rpx-ghost sm ${S.clip ? 'is-on' : ''}" aria-pressed="${S.clip}" data-act="clip" title="Cap the scale so one huge bar doesn't flatten the rest">Typical scale</button>` : ''}
      </div>
      ${items.some(i => i.total) ? b.html : '<div class="rpx-empty">No spending recorded here yet.</div>'}
    </section>`;
  }

  function yearTable() {
    const M = S.M, f = S.cat ? { cat: S.cat } : null;
    const yrs = RM.yearRows(M, f).filter(y => S.sched || !y.future);
    const maxT = Math.max(1, ...yrs.map(y => y.total));
    const months = y => { const ms = RM.monthRows(M, y, f).filter(m => m.total > 0).length; return ms || 1; };
    const rows = yrs.slice().reverse().map(y => {
      const prev = yrs.find(p => p.year === y.year - 1);
      return `<div class="rpx-yrow rpx-click" data-act="year" data-v="${y.year}" role="button" tabindex="0">
        <span class="rpx-ycell"><b class="rpx-ybadge ${y.future ? 'is-sched' : ''}">${y.year}</b>${y.future ? '<em>SCHED</em>' : ''}</span>
        <span class="rpx-tot"><b>${esc(cur(y.total))}</b><i><u style="width:${(y.total / maxT * 100).toFixed(1)}%"></u></i></span>
        <span class="rpx-m rpx-hm rpx-r fair">${esc(cur(y.fair))}</span>
        <span class="rpx-m rpx-hm rpx-r extra">${esc(cur(y.extra))}</span>
        <span class="rpx-m rpx-hm rpx-r mute">${y.total ? (y.extra / y.total * 100).toFixed(0) + '%' : ''}</span>
        <span class="rpx-r">${y.future ? '<span class="rpx-dchip is-sched">sched</span>' : deltaChip(prev && prev.total ? RM.pctChange(y.total, prev.total) : null)}</span>
        <span class="rpx-m rpx-hm rpx-r mute">${y.count.toLocaleString('en-IN')}</span>
        <span class="rpx-m rpx-hm rpx-r mute">${esc(sh(y.total / months(y.year)))}</span>
        <span class="rpx-r"><span class="rpx-open">Open ›</span></span>
      </div>`;
    }).join('');
    const T = yrs.reduce((a, y) => ({ total: a.total + y.total, fair: a.fair + y.fair, extra: a.extra + y.extra, count: a.count + y.count }), { total: 0, fair: 0, extra: 0, count: 0 });
    return `<section class="rpx-card rpx-tbl">
      <div class="rpx-thead"><h3>Year by year</h3><span>${plural(yrs.length, 'year')}</span></div>
      <div class="rpx-yrow rpx-hd"><span>YEAR</span><span class="rpx-r">TOTAL</span><span class="rpx-hm rpx-r">FAIR</span><span class="rpx-hm rpx-r">EXTRA</span><span class="rpx-hm rpx-r">EXTRA %</span><span class="rpx-r">VS LAST</span><span class="rpx-hm rpx-r">ITEMS</span><span class="rpx-hm rpx-r">/ MONTH</span><span></span></div>
      ${rows || '<div class="rpx-empty">No expenses yet.</div>'}
      ${yrs.length ? `<div class="rpx-yrow rpx-ft"><span>Total</span><span class="rpx-r"><b>${esc(cur(T.total))}</b></span><span class="rpx-m rpx-hm rpx-r fair">${esc(cur(T.fair))}</span><span class="rpx-m rpx-hm rpx-r extra">${esc(cur(T.extra))}</span><span class="rpx-m rpx-hm rpx-r mute">${T.total ? (T.extra / T.total * 100).toFixed(0) + '%' : ''}</span><span></span><span class="rpx-m rpx-hm rpx-r">${T.count.toLocaleString('en-IN')}</span><span></span><span></span></div>` : ''}
    </section>`;
  }

  function monthTable() {
    const M = S.M, f = S.cat ? { cat: S.cat } : null, Y = S.y;
    const ms = RM.monthRows(M, Y, f);
    const mixFor = m => {
      if (!m.total) return '';
      const list = RM.catRows(M, { years: [Y], month: m.month, cat: S.cat || undefined });
      return list.map(c => `<i title="${esc(`${c.name} ${cur(c.total)}`)}" style="width:${(c.total / m.total * 100).toFixed(2)}%;background:${c.color}"></i>`).join('');
    };
    const T = ms.reduce((a, m) => ({ total: a.total + m.total, extra: a.extra + m.extra, count: a.count + m.count }), { total: 0, extra: 0, count: 0 });
    return `<section class="rpx-card rpx-tbl">
      <div class="rpx-thead"><h3>Month by month</h3><span>${plural(ms.filter(m => m.total > 0).length, 'month')} with data</span></div>
      <div class="rpx-mrow rpx-hd"><span>MONTH</span><span class="rpx-r">TOTAL</span><span class="rpx-hm">CATEGORY MIX</span><span class="rpx-hm rpx-r">EXTRA</span><span class="rpx-hm rpx-r">ITEMS</span><span></span></div>
      ${ms.map(m => `<div class="rpx-mrow ${m.total ? 'rpx-click' : 'is-empty'} ${m.future ? 'is-future' : ''}" ${m.total ? `data-act="month" data-v="${m.month}" role="button" tabindex="0"` : ''}>
        <span class="rpx-mname">${MON3[m.month - 1]}${m.future && m.total ? '<em>SCHED</em>' : ''}</span>
        <span class="rpx-m rpx-r"><b>${m.total ? esc(cur(m.total)) : '—'}</b></span>
        <span class="rpx-hm rpx-mix">${mixFor(m)}</span>
        <span class="rpx-m rpx-hm rpx-r extra">${m.total ? esc(cur(m.extra)) : '—'}</span>
        <span class="rpx-m rpx-hm rpx-r mute">${m.count || '—'}</span>
        <span class="rpx-r">${m.total ? '<span class="rpx-open">Open ›</span>' : ''}</span>
      </div>`).join('')}
      <div class="rpx-mrow rpx-ft"><span>Total</span><span class="rpx-m rpx-r"><b>${esc(cur(T.total))}</b></span><span class="rpx-hm"></span><span class="rpx-m rpx-hm rpx-r extra">${esc(cur(T.extra))}</span><span class="rpx-m rpx-hm rpx-r">${T.count.toLocaleString('en-IN')}</span><span></span></div>
    </section>`;
  }

  function catPanel(wide) {
    const list = RM.catRows(S.M, scopeFilter());
    const max = list[0] ? list[0].total : 1;
    const shown = list.slice(0, wide ? 16 : 10);
    return `<section class="rpx-card rpx-cpanel">
      <div class="rpx-chead"><h3>Categories · ${esc(scopeL())}</h3><button type="button" class="rpx-link" data-act="view" data-v="cat">Full view ›</button></div>
      <div class="rpx-clist ${wide ? 'is-wide' : ''}">${shown.map(c => catLine(c, max)).join('') || '<div class="rpx-empty">No categories yet.</div>'}</div>
      ${list.length > shown.length ? `<button type="button" class="rpx-link" data-act="view" data-v="cat">+${list.length - shown.length} more categories</button>` : ''}
      <span class="rpx-hint">Tap a category for its trend; filter the whole report from there.</span>
    </section>`;
  }
  function catLine(c, max) {
    return `<button type="button" class="rpx-cline ${S.cat === c.key ? 'is-on' : ''}" data-act="cat" data-v="${esc(c.key)}">
      <span class="rpx-cic" style="background:${c.color}1F">${esc(c.icon)}</span>
      <span class="rpx-cmain"><span class="rpx-ctop"><b>${esc(c.name)}</b><em>${esc(sh(c.total))}</em></span>
        <span class="rpx-cbar"><i><u style="width:${(Math.max(0, c.total) / (max || 1) * 100).toFixed(1)}%;background:${c.color}"></u></i><small>${c.share.toFixed(1)}%</small></span></span>
    </button>`;
  }

  // ── month level ───────────────────────────────────────────────────────────
  function monthItems() {
    const M = S.M, q = S.mq.trim().toLowerCase();
    let list = (S.items || []).slice();
    if (!S.sched) list = list.filter(e => String(e.purchase_date || '') <= M.today);
    if (S.cat) list = list.filter(e => RM.catKey(e.category) === S.cat);
    if (S.mtype !== 'all') list = list.filter(e => (S.mtype === 'extra') === !!num(e.is_extra));
    if (q) list = list.filter(e => [e.item_name, e.category, e.subcategory, e.bank_label, e.card_name].some(v => String(v || '').toLowerCase().includes(q)));
    if (S.msort === 'amount') list.sort((a, b) => num(b.amount) - num(a.amount));
    else if (S.msort === 'name') list.sort((a, b) => String(a.item_name || '').localeCompare(String(b.item_name || '')));
    else list.sort((a, b) => String(b.purchase_date || '').localeCompare(String(a.purchase_date || '')) || num(b.id) - num(a.id));
    return list;
  }
  function monthView() {
    const M = S.M, Y = S.y, m = S.m;
    const mo = RM.monthRows(M, Y, S.cat ? { cat: S.cat } : null)[m - 1];
    const cats = RM.catRows(M, { years: [Y], month: m, cat: S.cat || undefined });
    let body = '', foot = '';
    if (S.mmode === 'cats') {
      const q = S.mq.trim().toLowerCase();
      const shown = cats.filter(c => (!q || c.name.toLowerCase().includes(q)) && (S.mtype === 'all' || (S.mtype === 'extra' ? c.extra > 0 : c.fair > 0)));
      body = `<div class="rpx-note-line">Grouped by category · tap one to filter the report to it.</div>` + shown.map(c => {
        const v = S.mtype === 'extra' ? c.extra : S.mtype === 'fair' ? c.fair : c.total;
        const mostlyX = c.extra > c.fair;
        return `<button type="button" class="rpx-irow rpx-agg" data-act="setcat" data-v="${esc(c.key)}"><span class="rpx-cic" style="background:${c.color}1F">${esc(c.icon)}</span>
          <span class="rpx-imain"><b>${esc(c.name)}</b><small>${plural(c.count, 'item')} · ${c.share.toFixed(1)}%</small></span>
          <span class="rpx-pill ${mostlyX ? 'is-x' : ''}">${mostlyX ? 'MOSTLY EXTRA' : 'FAIR'}</span><span class="rpx-iamt">${esc(cur(v))}</span></button>`;
      }).join('');
      foot = plural(shown.length, 'category', 'categories');
      if (!shown.length) body += '<div class="rpx-empty">Nothing matches.</div>';
    } else if (S.loadingItems || !S.items) {
      body = '<div class="rpx-empty">Loading items…</div>';
    } else {
      const list = monthItems();
      const tot = list.reduce((s, e) => s + num(e.amount), 0);
      body = list.slice(0, S.mShow).map(e => {
        const d = fmtD(e.purchase_date), x = !!num(e.is_extra), c = catOf(RM.catKey(e.category));
        const future = String(e.purchase_date || '') > M.today;
        const sub = [c ? `${c.icon} ${c.name}` : (e.category || 'Uncategorised'), e.subcategory, e.bank_label || (e.card_name ? `${e.card_bank_name || ''} ${e.card_name}`.trim() : '')].filter(Boolean).join(' · ');
        return `<div class="rpx-irow ${future ? 'is-future' : ''}"><span class="rpx-date"><b>${d.d}</b><small>${esc(String(d.mo).toUpperCase())}</small></span>
          <span class="rpx-imain"><b>${esc(e.item_name || 'Untitled')}</b><small>${esc(sub)}</small></span>
          ${future ? '<span class="rpx-pill is-s">SCHEDULED</span>' : `<span class="rpx-pill ${x ? 'is-x' : ''}">${x ? 'EXTRA' : 'FAIR'}</span>`}<span class="rpx-iamt">${esc(cur(e.amount))}</span></div>`;
      }).join('');
      if (!list.length) body = `<div class="rpx-empty">${S.items.length ? 'Nothing matches.' : 'No items this month.'}</div>`;
      if (list.length > S.mShow) body += `<button type="button" class="rpx-more" data-act="more">Show ${Math.min(PAGE, list.length - S.mShow)} more of ${list.length - S.mShow}</button>`;
      foot = `${plural(list.length, 'item')} · ${cur(tot)}`;
    }
    const prevY = m > 1 ? Y : Y - 1, prevM = m > 1 ? m - 1 : 12, nextY = m < 12 ? Y : Y + 1, nextM = m < 12 ? m + 1 : 1;
    const hasPrev = M.years.indexOf(prevY) >= 0, hasNext = M.years.indexOf(nextY) >= 0;
    // Donut
    const mt = cats.reduce((s, c) => s + Math.max(0, c.total), 0) || 1;
    let acc = 0;
    const ring = cats.filter(c => c.total > 0).map(c => { const a = acc / mt * 360; acc += c.total; return `${c.color} ${a.toFixed(2)}deg ${(acc / mt * 360).toFixed(2)}deg`; });
    const notes = RM.monthNotes(M, Y, m, S.cat, sh);
    return `<div class="rpx-two">
      <section class="rpx-card rpx-items">
        <div class="rpx-itools">
          <input class="rpx-search" id="rpxSearch" type="search" placeholder="${S.mmode === 'cats' ? 'Search categories' : 'Search items, category, bank'}" aria-label="Search" value="${esc(S.mq)}" data-inp="mq">
          <div class="rpx-seg" role="group" aria-label="Type">${[['all', 'All'], ['fair', 'Fair'], ['extra', 'Extra']].map(([k, l]) => `<button type="button" aria-pressed="${S.mtype === k}" class="${S.mtype === k ? 'is-on' : ''}" data-act="mtype" data-v="${k}">${l}</button>`).join('')}</div>
          <div class="rpx-seg" role="group" aria-label="Show">${[['items', 'Items'], ['cats', 'By category']].map(([k, l]) => `<button type="button" aria-pressed="${S.mmode === k}" class="${S.mmode === k ? 'is-on' : ''}" data-act="mmode" data-v="${k}">${l}</button>`).join('')}</div>
          ${S.mmode === 'items' ? `<select class="rpx-sel" data-act="msort" aria-label="Sort items">${[['date', 'Newest first'], ['amount', 'Biggest first'], ['name', 'A–Z']].map(([k, l]) => `<option value="${k}" ${S.msort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
        </div>
        <div class="rpx-ilist">${body}</div>
        <div class="rpx-ifoot"><span>${esc(foot)}</span><span class="rpx-pn">
          <button type="button" class="rpx-ghost sm" data-act="mprev" ${hasPrev ? '' : 'disabled'}>‹ ${MON3[prevM - 1]}${prevY !== Y ? ' ' + prevY : ''}</button>
          <button type="button" class="rpx-ghost sm" data-act="mnext" ${hasNext ? '' : 'disabled'}>${MON3[nextM - 1]}${nextY !== Y ? ' ' + nextY : ''} ›</button></span></div>
      </section>
      <section class="rpx-card rpx-where">
        <h3>Where it went</h3>
        <div class="rpx-donut-wrap"><span class="rpx-donut" style="background:conic-gradient(${ring.join(', ') || '#EEF2F0 0deg 360deg'})"><span><b>${esc(sh(mo.total))}</b><small>${plural(cats.length, 'category', 'categories')}</small></span></span>
          <span class="rpx-dleg">${cats.slice(0, 6).map(c => `<button type="button" data-act="cat" data-v="${esc(c.key)}"><i style="background:${c.color}"></i><span>${esc(c.icon + ' ' + c.name)}</span><b>${(c.total / mt * 100).toFixed(0)}%</b></button>`).join('')}</span></div>
        ${notes.map(n => `<div class="rpx-note is-${n.tone}">${esc(n.t)}</div>`).join('')}
      </section>
    </div>`;
  }

  // ── category view ─────────────────────────────────────────────────────────
  function catView() {
    const M = S.M;
    const list = RM.sortCats(RM.catRows(M, scopeFilter(S.cat ? { cat: S.cat } : null)), S.csort);
    const max = Math.max(1, ...list.map(c => c.total));
    const prevF = S.lvl === 'all' ? null : (S.lvl === 'year' ? { years: [S.y - 1] } : { years: [S.y - 1], month: S.m });
    const prev = {};
    const nYears = Math.max(1, (scopeFilter().years || []).length);
    if (prevF) RM.catRows(M, prevF).forEach(c => { prev[c.key] = c.total; });
    const rows = list.map(c => `<button type="button" class="rpx-crow ${S.cat === c.key ? 'is-on' : ''}" data-act="cat" data-v="${esc(c.key)}">
      <span class="rpx-cname"><span class="rpx-cic" style="background:${c.color}1F">${esc(c.icon)}</span><span><b>${esc(c.name)}</b><small>${plural(c.count, 'item')} · ${c.extra > c.fair ? 'mostly extra' : c.extra > 0 ? 'fair + extra' : 'fair'}</small></span></span>
      <span class="rpx-hm rpx-cshare"><i><u style="width:${(Math.max(0, c.total) / max * 100).toFixed(1)}%;background:${c.color}"></u></i><small>${c.share.toFixed(1)}%</small></span>
      <span class="rpx-hm rpx-m rpx-r"><span class="fair">${esc(sh(c.fair))}</span> · <span class="extra">${esc(sh(c.extra))}</span></span>
      <span class="rpx-m rpx-r"><b>${esc(sh(c.total))}</b></span>
      <span class="rpx-r">${prevF ? deltaChip(prev[c.key] ? RM.pctChange(c.total, prev[c.key]) : null) : `<span class="rpx-m mute">${esc(sh(c.total / nYears))}</span>`}</span>
    </button>`).join('');
    const hmRows = list.slice().sort((a, b) => b.total - a.total).slice(0, 12).map(c => c.key);
    const mx = S.lvl === 'all' ? RM.matrix(M, { mode: 'year', years: M.years.filter(y => S.sched || y <= M.ty), keys: hmRows }) : RM.matrix(M, { mode: 'month', year: S.y, keys: hmRows });
    // Scale each row on the biggest cell outside the single largest category so one giant doesn't wash out the rest.
    const rowMax = mx.rows.map(r => Math.max(0, ...r.cells));
    const sorted = rowMax.slice().sort((a, b) => b - a);
    const scale = sorted.length > 1 && sorted[0] > sorted[1] * 3 ? sorted[1] : (sorted[0] || 1);
    const colL = c => S.lvl === 'all' ? `’${String(c).slice(2)}` : MON3[c - 1].charAt(0);
    const colFull = c => S.lvl === 'all' ? String(c) : `${MON3[c - 1]} ${S.y}`;
    const heat = `<div class="rpx-heat" style="--n:${mx.cols.length}"><span></span>${mx.cols.map(c => `<span class="rpx-hc">${colL(c)}</span>`).join('')}
      ${mx.rows.map(r => `<span class="rpx-hl" title="${esc(r.name)}">${esc(r.icon + ' ' + r.name)}</span>${r.cells.map((v, i) => { const a = Math.min(1, v / (scale || 1)); return `<span class="rpx-hx" title="${esc(`${r.name} · ${colFull(mx.cols[i])} · ${cur(v)}`)}" style="background:${v < 0.5 ? '#F2F5F3' : `rgba(27,94,63,${(0.12 + a * 0.83).toFixed(2)})`}"></span>`; }).join('')}`).join('')}</div>`;
    return `<div class="rpx-two">
      <section class="rpx-card rpx-tbl">
        <div class="rpx-thead"><h3>By category · ${esc(scopeL())}</h3>
          <div class="rpx-seg" role="group" aria-label="Sort">${[['amt', 'Amount'], ['extra', 'Extra'], ['count', 'Items'], ['name', 'A–Z']].map(([k, l]) => `<button type="button" aria-pressed="${S.csort === k}" class="${S.csort === k ? 'is-on' : ''}" data-act="csort" data-v="${k}">${l}</button>`).join('')}</div></div>
        <div class="rpx-crow rpx-hd"><span>CATEGORY</span><span class="rpx-hm">SHARE</span><span class="rpx-hm rpx-r">FAIR · EXTRA</span><span class="rpx-r">TOTAL</span><span class="rpx-r">${S.lvl === 'all' ? '/ YEAR' : `VS ${S.y - 1}`}</span></div>
        ${rows || '<div class="rpx-empty">No categories in this period.</div>'}
      </section>
      <section class="rpx-card rpx-hmap">
        <div class="rpx-chead"><h3>${S.lvl === 'all' ? 'Category × year' : `Category × month · ${S.y}`}</h3><span class="rpx-hint">darker = more</span></div>
        ${mx.rows.length ? `<div class="rpx-heat-wrap">${heat}</div>` : '<div class="rpx-empty">No data.</div>'}
        ${sorted.length > 1 && sorted[0] > sorted[1] * 3 ? `<div class="rpx-note is-info">${esc(mx.rows[rowMax.indexOf(sorted[0])].name)} is far bigger than the rest, so its cells are capped at full colour to keep the others readable.</div>` : ''}
      </section>
    </div>`;
  }

  // ── compare view ──────────────────────────────────────────────────────────
  // Compare leaves out the chosen category, or with a category filter everything but that category.
  function cmpExclude() { return RM.cmpExclude(S.M, S.cat, S.cex); }
  function cmpView() {
    const M = S.M, A = Number(S.ca), B = Number(S.cb);
    const opts = M.years.filter(y => S.sched || y <= M.ty);
    const C = RM.compare(M, A, B, cmpExclude());
    const max = Math.max(1, ...C.rows.map(r => Math.max(r.a, r.b)));
    const row = (r, total) => `<div class="rpx-cmprow ${total ? 'rpx-ft' : ''}">
      <span class="rpx-cname">${total ? '<b>Total</b>' : `<span class="rpx-cic" style="background:${r.color}1F">${esc(r.icon)}</span><span><b>${esc(r.name)}</b><span class="rpx-pair"><i style="width:${(Math.max(0, r.a) / max * 100).toFixed(1)}%"></i><i style="width:${(Math.max(0, r.b) / max * 100).toFixed(1)}%;background:${r.color}"></i></span></span>`}</span>
      <span class="rpx-hm rpx-m rpx-r mute">${esc(sh(r.a))}</span>
      <span class="rpx-hm rpx-m rpx-r"><b>${esc(sh(r.b))}</b></span>
      <span class="rpx-m rpx-r ${r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : ''}">${r.diff > 0 ? '+' : ''}${esc(sh(r.diff))}</span>
      <span class="rpx-r">${deltaChip(r.a ? r.pct : null)}</span>
    </div>`;
    const sel = (act, v) => `<select class="rpx-sel" data-act="${act}" aria-label="${act === 'ca' ? 'First year' : 'Second year'}">${opts.map(y => `<option value="${y}" ${Number(v) === y ? 'selected' : ''}>${y}</option>`).join('')}</select>`;
    const exOpts = RM.catRows(M, { years: [A, B] });
    const up = C.rows.filter(r => r.diff > 0)[0], down = C.rows.filter(r => r.diff < 0).slice(-1)[0];
    return `<section class="rpx-card rpx-tbl">
      <div class="rpx-thead rpx-cmphead"><h3>Compare years</h3>${sel('ca', A)}<span class="mute">vs</span>${sel('cb', B)}
        ${S.cat ? `<span class="rpx-exl">Only ${esc(catOf(S.cat).name)}</span>` : `<label class="rpx-exl">Leave out <select class="rpx-sel" data-act="cex" aria-label="Leave out a category"><option value="">nothing</option>${exOpts.map(c => `<option value="${esc(c.key)}" ${S.cex === c.key ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</select></label>`}</div>
      ${opts.length < 2 ? '<div class="rpx-note is-info">Compare needs at least two years of data.</div>' : ''}
      ${C.rows.length ? `<div class="rpx-cmpsum">
        <span><small>${A}</small><b>${esc(sh(C.total.a))}</b></span><span><small>${B}</small><b>${esc(sh(C.total.b))}</b></span>
        <span><small>CHANGE</small><b class="${C.total.diff > 0 ? 'up' : 'down'}">${C.total.diff > 0 ? '+' : ''}${esc(sh(C.total.diff))}</b></span>
        ${up ? `<span><small>BIGGEST RISE</small><b>${esc(up.icon + ' ' + up.name)}</b><em>+${esc(sh(up.diff))}</em></span>` : ''}
        ${down ? `<span><small>BIGGEST DROP</small><b>${esc(down.icon + ' ' + down.name)}</b><em>${esc(sh(down.diff))}</em></span>` : ''}
      </div>` : ''}
      <div class="rpx-cmprow rpx-hd"><span>CATEGORY</span><span class="rpx-hm rpx-r">${A}</span><span class="rpx-hm rpx-r">${B}</span><span class="rpx-r">CHANGE</span><span class="rpx-r">%</span></div>
      ${C.rows.map(r => row(r)).join('') || '<div class="rpx-empty">No spending in these years.</div>'}
      ${C.rows.length ? row(C.total, true) : ''}
    </section>`;
  }

  // ── pop-ups ───────────────────────────────────────────────────────────────
  function popHtml() {
    const p = S.pop;
    if (!p) return '';
    let head = '', body = '', foot = '';
    if (p.kind === 'cat') {
      const c = catOf(p.k), M = S.M;
      if (!c) return '';
      const sc = scopeFilter({ cat: p.k });
      const t = RM.sum(M, sc), all = RM.sum(M, scopeFilter());
      const bars = S.lvl === 'all'
        ? RM.yearRows(M, { cat: p.k }).filter(y => S.sched || !y.future).map(y => ({ l: `’${String(y.year).slice(2)}`, full: String(y.year), v: y.total }))
        : RM.monthRows(M, S.y, { cat: p.k }).map(m => ({ l: MON3[m.month - 1].charAt(0), full: `${MONL[m.month - 1]} ${S.y}`, v: m.total, sel: S.lvl === 'month' && m.month === S.m }));
      const bm = Math.max(1, ...bars.map(b => b.v));
      const pk = bars.reduce((a, b) => (b.v > a.v ? b : a), bars[0] || { v: 0 });
      const prevF = S.lvl === 'all' ? null : S.lvl === 'year' ? { years: [S.y - 1], cat: p.k } : { years: [S.y - 1], month: S.m, cat: p.k };
      const prev = prevF ? RM.sum(M, prevF).total : 0;
      const nz = bars.filter(b => b.v > 0);
      head = `<span class="rpx-pic" style="background:${c.color}26">${esc(c.icon)}</span><div><h2 id="rpxPopT">${esc(c.name)}</h2><p>${esc(scopeL())} · ${plural(t.count, 'item')}</p></div>`;
      body = `<div class="rpx-pstats">
          <div><small>TOTAL</small><b>${esc(sh(t.total))}</b></div>
          <div><small>SHARE</small><b>${all.total ? (t.total / all.total * 100).toFixed(1) : '0'}%</b></div>
          <div><small>EXTRA PART</small><b class="extra">${esc(sh(t.extra))}</b></div>
          <div><small>${S.lvl === 'all' ? 'PEAK YEAR' : `VS ${S.y - 1}`}</small><b>${S.lvl === 'all' ? esc(pk.full || '—') : deltaChip(prev ? RM.pctChange(t.total, prev) : null)}</b></div>
        </div>
        <span class="rpx-lbl">${S.lvl === 'all' ? 'By year' : `By month · ${S.y}`}</span>
        <div class="rpx-pbars" style="--n:${bars.length}">${bars.map(b => `<span title="${esc(`${b.full}: ${cur(b.v)}`)}"><i style="height:${(b.v / bm * 100).toFixed(1)}%;background:${c.color};opacity:${b === pk || b.sel ? 1 : 0.6}"></i></span>`).join('')}</div>
        <div class="rpx-plabels" style="--n:${bars.length}">${bars.map(b => `<span>${esc(b.l)}</span>`).join('')}</div>
        ${pk && pk.v ? `<div class="rpx-note is-info">Highest in ${esc(pk.full)} at ${esc(sh(pk.v))}${nz.length ? ` · average ${esc(sh(nz.reduce((s, b) => s + b.v, 0) / nz.length))} per ${S.lvl === 'all' ? 'year' : 'month'} with spending` : ''}.</div>` : ''}`;
      foot = `<button type="button" class="rpx-ghost" data-act="closepop">Close</button><button type="button" class="rpx-btn" data-act="popfilter" data-v="${esc(p.k)}">${S.cat === p.k ? 'Remove filter' : 'Filter report'}</button>`;
    } else if (p.kind === 'export') {
      const ex = S.ex;
      const scopes = [['view', 'This view', `${scopeL()}${S.view === 'cat' ? ' · categories' : S.view === 'cmp' ? ' · compare' : ''}`], ['year', 'Whole year', String(S.y)], ['all', 'All years', 'Every year']];
      const opts = [['months', 'Year / month table'], ['cats', 'Category breakdown'], ['items', 'Item list (month view)']];
      head = `<span class="rpx-pic" style="background:#1B5E3F;color:#fff">⤓</span><div><h2 id="rpxPopT">Export or print</h2><p>${esc(title())}${S.cat ? ' · ' + esc(catOf(S.cat).name) : ''}</p></div>`;
      body = `<span class="rpx-lbl">What to include</span>
        <div class="rpx-scopes">${scopes.map(([k, l, s]) => `<button type="button" aria-pressed="${ex.scope === k}" class="${ex.scope === k ? 'is-on' : ''}" data-act="exscope" data-v="${k}"><b>${l}</b><small>${esc(s)}</small></button>`).join('')}</div>
        <div class="rpx-checks">${opts.map(([k, l]) => `<label><input type="checkbox" data-act="exopt" data-v="${k}" ${ex[k] ? 'checked' : ''} ${k === 'items' && !(ex.scope === 'view' && S.lvl === 'month') ? 'disabled' : ''}>${l}</label>`).join('')}</div>
        <div class="rpx-note is-info">CSV opens in Excel or Sheets. PDF uses the same layout as your other reports.</div>`;
      foot = `<button type="button" class="rpx-ghost" data-act="csv">Download CSV</button><button type="button" class="rpx-ghost" data-act="print">Print page</button><button type="button" class="rpx-btn" data-act="pdf">Download PDF</button>`;
    }
    return `<div class="rpx-ovl" data-act="ovl"><div class="rpx-pop" role="dialog" aria-modal="true" aria-labelledby="rpxPopT">
      <div class="rpx-phead">${head}<button type="button" class="rpx-x" aria-label="Close" data-act="closepop"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="rpx-pbody">${body}</div><div class="rpx-pfoot">${foot}</div></div></div>`;
  }

  // ── export ────────────────────────────────────────────────────────────────
  // Returns { title, subtitle, breadcrumb, totals, tables } for the PDF template; CSV flattens the same tables.
  function buildExport() {
    return RM.buildExport(S.M, { lvl: S.lvl, y: S.y, m: S.m, view: S.view, cat: S.cat, ca: S.ca, cb: S.cb, cex: S.cex, sched: S.sched, ex: S.ex, items: S.lvl === 'month' && S.items ? monthItems() : null }, { cur });
  }
  function exportCsv() {
    const x = buildExport();
    const blob = new Blob(['﻿' + RM.exportCsv(x)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${x.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    note('CSV downloaded');
  }
  async function exportPdf() {
    const x = buildExport();
    if (typeof downloadSharedWebReport !== 'function') { note('PDF export is not available'); return; }
    closePop();
    await downloadSharedWebReport('printReport', ['custom'], { rptCustom: x });
  }
  function note(m) { if (typeof toast === 'function') toast(m, 'success'); }

  // ── render & events ───────────────────────────────────────────────────────
  function render() {
    const main = document.getElementById('main');
    if (!main || !S.M) return;
    const focus = document.activeElement && document.activeElement.id === 'rpxSearch' ? document.activeElement.selectionStart : null;
    const M = S.M;
    let body;
    if (!M.rows.length) {
      body = '<section class="rpx-card"><div class="rpx-empty big">No expenses yet. Add a few and your reports will appear here.</div></section>';
    } else if (S.view === 'cat') body = catView();
    else if (S.view === 'cmp') body = cmpView();
    else if (S.lvl === 'month') body = chartCard() + monthView();
    else body = chartCard() + (S.lvl === 'all' ? yearTable() + catPanel(true) : `<div class="rpx-two">${monthTable()}${catPanel(false)}</div>`);
    const foot = M.hasSched ? `<div class="rpx-foot">${S.sched ? 'Includes future-dated (scheduled) entries such as upcoming EMIs. Turn off “Show scheduled” to see only what was spent so far.' : 'Scheduled (future-dated) entries are hidden.'}</div>` : '';
    main.innerHTML = `<div class="tab-content rpx-page" data-lvl="${S.lvl}" data-view="${S.view}">${hero()}${M.rows.length ? kpiTiles() : ''}${body}${foot}</div>${popHtml()}`;
    const page = main.querySelector('.rpx-page');
    main.onclick = onClick;
    main.onchange = onChange;
    main.oninput = onInput;
    main.onkeydown = onKey;
    if (focus !== null) { const el = document.getElementById('rpxSearch'); if (el) { el.focus(); try { el.setSelectionRange(focus, focus); } catch (_) { /* search inputs in some browsers */ } } }
    if (S.pop) { const x = main.querySelector('.rpx-pop .rpx-x'); if (x && !main.querySelector('.rpx-pop').contains(document.activeElement)) x.focus(); }
    return page;
  }
  function closePop() { S.pop = null; render(); }
  function onKey(e) {
    if (e.key === 'Escape' && S.pop) { e.preventDefault(); closePop(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
  }
  function onInput(e) {
    const t = e.target;
    if (t.dataset && t.dataset.inp === 'mq') { S.mq = t.value; S.mShow = PAGE; render(); }
  }
  function onChange(e) {
    const t = e.target, act = t.dataset && t.dataset.act;
    if (!act) return;
    if (act === 'catsel') { S.cat = t.value || null; render(); }
    else if (act === 'msort') { S.msort = t.value; render(); }
    else if (act === 'ca') { S.ca = Number(t.value); render(); }
    else if (act === 'cb') { S.cb = Number(t.value); render(); }
    else if (act === 'cex') { S.cex = t.value; render(); }
    else if (act === 'exopt') { S.ex[t.dataset.v] = !!t.checked; render(); }
  }
  function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    const act = el.dataset.act, v = el.dataset.v;
    if (act === 'ovl') { if (e.target === el) closePop(); return; }
    switch (act) {
      case 'all': goAll(); break;
      case 'year': goYear(Number(v)); break;
      case 'month': goMonth(Number(v)); break;
      case 'view': S.view = v; S.pop = null; render(); break;
      case 'clearcat': S.cat = null; render(); break;
      case 'sched': S.sched = !S.sched; rebuild(); render(); break;
      case 'clip': S.clip = !S.clip; render(); break;
      case 'cat': S.pop = { kind: 'cat', k: v }; render(); break;
      case 'setcat': S.cat = v; S.mmode = 'items'; render(); note(`Showing only ${catOf(v).name}`); break;
      case 'popfilter': { const on = S.cat === v; S.cat = on ? null : v; S.pop = null; render(); note(on ? 'Filter removed' : `Showing only ${catOf(v).name}`); break; }
      case 'closepop': closePop(); break;
      case 'mtype': S.mtype = v; S.mShow = PAGE; render(); break;
      case 'mmode': S.mmode = v; S.mq = ''; render(); break;
      case 'csort': S.csort = v; render(); break;
      case 'more': S.mShow += PAGE; render(); break;
      case 'mprev': stepMonth(-1); break;
      case 'mnext': stepMonth(1); break;
      case 'export': S.pop = { kind: 'export' }; render(); break;
      case 'exscope': S.ex.scope = v; render(); break;
      case 'csv': exportCsv(); break;
      case 'pdf': exportPdf(); break;
      case 'print': S.pop = null; render(); setTimeout(() => { try { window.print(); } catch (_) { /* no print in this context */ } }, 60); break;
      default: break;
    }
  }

  const api_ = { load, render, buildExport, state: S, _goMonth: goMonth, _goYear: goYear };
  root.ReportsUi = api_;
  root.loadReports = load;
  if (typeof module === 'object' && module.exports) module.exports = api_;
})(typeof window !== 'undefined' ? window : globalThis);
