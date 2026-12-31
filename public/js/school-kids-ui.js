// School Kids page (tab "schoolkids"): green hero with kid cards, Overview / kid / class tabs, the year-by-year
// table, the kid's school journey, the class detail (split, by month, expense list) and the compact pop-ups for
// kids, classes, expenses, receipt scans and the Excel import.
// Loaded before app.js. All School Kids state lives here; app.js only calls loadSchoolKids() from switchTab.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const KID_COLORS = ['#C27C0E', '#8E5BA8', '#2F55B5', '#B4533A', '#1B7F6B', '#A0436E'];
  const CLASS_LIST = ['Playway', 'Nursery', 'LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'];
  const CATS = [
    { key: 'fees', label: 'Fees', color: '#1B5E3F' },
    { key: 'books', label: 'Books & uniform', color: '#2F55B5' },
    { key: 'transport', label: 'Transport', color: '#C27C0E' },
    { key: 'other', label: 'Trips & other', color: '#8E5BA8' },
  ];
  const QUICK = ['Monthly fees', 'Admission', 'Books', 'Uniform', 'Bus fees', 'Trip', 'Photo', 'Annual charges'];
  const FIRST_YEAR = 2018;
  const LAST_YEAR = 2032;

  const iso = v => String(v || '').slice(0, 10);
  const num = v => Number(v) || 0;
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const money = n => (typeof fmtCur === 'function' ? fmtCur(n) : '₹' + r2(n).toLocaleString('en-IN'));
  const cur0 = n => money(r2(n)).replace(/[.,]00(?=\D*$)/, '');
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const dayMon = v => { const d = iso(v); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? Number(d.slice(8, 10)) + ' ' + MON3[Number(d.slice(5, 7)) - 1] : ''; };
  const fullDate = v => { const d = iso(v); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? dayMon(d) + ' ' + d.slice(0, 4) : ''; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function yearStart(value) {
    const m = String(value || '').match(/(\d{4})/);
    return m ? Number(m[1]) : 0;
  }
  function yearLabel(start) { return start ? `${start}-${String((start + 1) % 100).padStart(2, '0')}` : ''; }
  function academicYearOf(dateStr) {
    const d = iso(dateStr) || today();
    const y = Number(d.slice(0, 4));
    const m = Number(d.slice(5, 7));
    return m >= 4 ? y : y - 1;
  }
  function classRank(label) {
    const s = String(label || '').trim().toLowerCase().replace(/^class\s*/, '');
    const fixed = { playway: 0, 'play way': 0, playgroup: 0, nursery: 1, lkg: 2, ukg: 3 };
    if (s in fixed) return fixed[s];
    const d = s.match(/^(\d{1,2})/);
    return d ? 3 + Number(d[1]) : 99;
  }
  function nextClassLabel(label) {
    const r = classRank(label);
    if (r >= 99) return '';
    return CLASS_LIST[r + 1] || '';
  }
  function catOf(name) {
    const s = String(name || '').toLowerCase();
    if (/fee|tuition|admission/.test(s) && !/trip|bus|van|transport/.test(s)) return 'fees';
    if (/book|stationer|uniform|shoe|bag/.test(s)) return 'books';
    if (/bus|van|transport|cab/.test(s)) return 'transport';
    return 'other';
  }
  function ageOf(dob, on) {
    const d = iso(dob);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const t = iso(on) || today();
    let age = Number(t.slice(0, 4)) - Number(d.slice(0, 4));
    if (t.slice(5) < d.slice(5)) age -= 1;
    return age >= 0 ? age : null;
  }
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || 'K') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  function sortClassesDesc(rows) {
    return [...rows].sort((a, b) => (yearStart(b.academic_year) - yearStart(a.academic_year)) || (classRank(b.class_label) - classRank(a.class_label)) || (num(b.id) - num(a.id)));
  }

  // Overview model: kids with colour/share/latest class, and one row per academic year (newest first).
  function buildSchoolModel(raw, todayIso) {
    const kidsRaw = Array.isArray(raw?.kids) ? raw.kids : [];
    const rows = Array.isArray(raw?.class_rows) && raw.class_rows.length ? raw.class_rows : kidsRaw.flatMap(k => k.class_rows || []);
    const currentStart = academicYearOf(todayIso);
    const grand = num(raw?.grand_total) || kidsRaw.reduce((s, k) => s + num(k.total_expense), 0);
    const kids = kidsRaw.map((k, i) => {
      const own = sortClassesDesc(rows.filter(r => String(r.kid_id) === String(k.id)));
      const age = k.age_years != null && k.age_years !== '' && Number.isFinite(Number(k.age_years)) ? Number(k.age_years) : ageOf(k.date_of_birth, todayIso);
      return {
        id: Number(k.id), name: String(k.kid_name || ''), first: String(k.kid_name || '').trim().split(/\s+/)[0] || 'Kid',
        color: KID_COLORS[i % KID_COLORS.length], initials: initials(k.kid_name),
        age, dob: iso(k.date_of_birth), details: k.details || '',
        total: num(k.total_expense), classes: own, classCount: own.length || num(k.class_count),
        latest: own[0] || null, share: grand > 0 ? num(k.total_expense) / grand : 0, raw: k,
      };
    });
    const byStart = new Map();
    rows.forEach(r => {
      const st = yearStart(r.academic_year);
      if (!byStart.has(st)) byStart.set(st, { start: st, label: String(r.academic_year || '').trim() || yearLabel(st), rows: [] });
      byStart.get(st).rows.push(r);
    });
    const years = [...byStart.values()].sort((a, b) => b.start - a.start).map(y => {
      const cells = kids.map(k => {
        const list = y.rows.filter(r => String(r.kid_id) === String(k.id));
        return { kidId: k.id, color: k.color, classes: list, total: list.reduce((s, r) => s + num(r.total_expense), 0) };
      });
      return { start: y.start, label: y.label, isCurrent: y.start === currentStart, cells, total: cells.reduce((s, c) => s + c.total, 0) };
    });
    const maxYear = years.reduce((m, y) => Math.max(m, y.total), 0);
    return { kids, years, maxYear, grand, classCount: rows.length, yearCount: years.length, currentStart, rows };
  }

  function kidStats(kid, currentStart) {
    const rows = kid.classes;
    const starts = [...new Set(rows.map(r => yearStart(r.academic_year)))];
    const thisYear = rows.filter(r => yearStart(r.academic_year) === currentStart).reduce((s, r) => s + num(r.total_expense), 0);
    const highest = rows.reduce((best, r) => (!best || num(r.total_expense) > num(best.total_expense) ? r : best), null);
    return { total: kid.total, thisYear, avg: starts.length ? kid.total / starts.length : 0, years: starts.length, highest };
  }

  function classSummary(cls, expenses) {
    const start = yearStart(cls.academic_year);
    const list = [...expenses].sort((a, b) => iso(b.expense_date).localeCompare(iso(a.expense_date)) || num(b.id) - num(a.id));
    const total = list.reduce((s, e) => s + num(e.amount), 0);
    const split = CATS.map(c => ({ ...c, amount: 0 }));
    list.forEach(e => { split.find(c => c.key === catOf(e.item_name)).amount += num(e.amount); });
    const months = [];
    for (let i = 0; i < 12; i += 1) {
      const m = (3 + i) % 12;
      const y = start + (i >= 9 ? 1 : 0);
      months.push({ key: `${y}-${String(m + 1).padStart(2, '0')}`, label: MON3[m], amount: 0 });
    }
    list.forEach(e => { const mk = iso(e.expense_date).slice(0, 7); const slot = months.find(x => x.key === mk); if (slot) slot.amount += num(e.amount); });
    return { list, total, split, months, maxMonth: months.reduce((m, x) => Math.max(m, x.amount), 0), start };
  }

  function dateInYear(dateStr, start) {
    const d = iso(dateStr);
    if (!start || !d) return true;
    return d >= `${start}-04-01` && d <= `${start + 1}-03-31`;
  }

  // ── state ────────────────────────────────────────────────────────────────
  const S = { raw: null, loading: false, tab: 'overview', kidId: null, classId: null, details: {}, scanRows: [], importStep: 0, importSheets: [] };

  function model() { return buildSchoolModel(S.raw || {}, today()); }
  function findKid(m, id) { return m.kids.find(k => String(k.id) === String(id)) || null; }
  function findClass(m, id) { return m.rows.find(r => String(r.id) === String(id)) || null; }
  function kidOfClass(m, cls) { return cls ? findKid(m, cls.kid_id) : null; }

  async function detailFor(kidId) {
    const key = String(kidId);
    if (S.details[key]) return S.details[key];
    const res = await api(`/api/school-kids/${Number(kidId)}`);
    if (!res || res.error) { if (typeof toast === 'function') toast(res?.error || 'Could not load the class details', 'error'); return null; }
    S.details[key] = res;
    return res;
  }

  async function loadSchoolKids() {
    S.loading = true;
    if (!S.raw) paint();
    let res = null;
    try { res = await api('/api/school-kids'); } catch (_) { res = null; }
    if (res && !res.error) S.raw = res;
    else if (typeof toast === 'function') toast(res?.error || 'Could not load School Kids', 'error');
    S.details = {};
    const m = model();
    if (S.kidId && !findKid(m, S.kidId)) S.kidId = null;
    if (S.classId && (!findClass(m, S.classId) || String(findClass(m, S.classId).kid_id) !== String(S.kidId))) S.classId = null;
    if (S.tab === 'class' && !S.classId) S.tab = S.kidId ? 'kid' : 'overview';
    if (S.tab === 'kid' && !S.kidId) S.tab = 'overview';
    if (S.tab === 'class' && S.classId) await detailFor(findClass(m, S.classId).kid_id);
    S.loading = false;
    paint();
  }

  // ── render ───────────────────────────────────────────────────────────────
  const ICON = {
    edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    del: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
    scan: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>',
    sheet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/></svg>',
    kid: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></svg>',
    cap: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/></svg>',
    rupee: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/></svg>',
    warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  };

  function chip(label) { return `<span class="skd-cls">${esc(label || '-')}</span>`; }

  function paint() {
    const main = document.getElementById('main');
    if (!main) return;
    if (!S.raw) {
      main.innerHTML = `<div class="tab-content"><div class="emt-page skd-page" id="skdPage"><div class="emt-empty">${S.loading ? 'Loading school kids…' : 'Could not load School Kids.'}</div></div></div>`;
      return;
    }
    const m = model();
    let body = '';
    if (!m.kids.length) {
      body = `<div class="emt-empty skd-first"><b>Track school costs, kid by kid</b><span>Add your kids, then each school year's class. Fees, books, bus and trips add up year after year.</span><button class="btn btn-p" data-act="add-kid">+ Add kid</button></div>`;
    } else if (S.tab === 'class' && S.classId) {
      body = classHtml(m);
    } else if (S.tab === 'kid' && S.kidId) {
      body = kidHtml(m);
    } else {
      body = overviewHtml(m);
    }
    main.innerHTML = `<div class="tab-content"><div class="emt-page skd-page" id="skdPage">
      ${heroHtml(m)}
      ${m.kids.length ? tabsHtml(m) : ''}
      ${body}
    </div></div>`;
    bindPage();
  }

  function heroHtml(m) {
    const cards = m.kids.map(k => {
      const on = String(k.id) === String(S.kidId) && S.tab !== 'overview';
      const meta = [k.age != null ? `Age ${k.age}` : '', k.dob ? `born ${fullDate(k.dob)}` : ''].filter(Boolean).join(' · ') || 'Birthday not set';
      return `<button type="button" class="skd-kcard${on ? ' is-on' : ''}" data-act="kid" data-id="${k.id}" style="--kc:${k.color}">
        <span class="skd-ktop">
          <span class="skd-av">${esc(k.initials)}</span>
          <span class="skd-kname"><b>${esc(k.name)}</b><small>${esc(meta)}</small></span>
          <em class="skd-ktag">${on ? 'SELECTED' : 'TAP TO VIEW'}</em>
        </span>
        <span class="skd-kmid">
          ${k.latest ? `<span class="skd-kcls">${esc(k.latest.class_label)} · ${esc(k.latest.academic_year)}</span>` : '<span class="skd-kcls is-none">No class yet</span>'}
          <span class="skd-kamt"><b class="emt-mono">${cur0(k.total)}</b><small>${plural(k.classCount, 'class record')}</small></span>
        </span>
        <span class="skd-kbar"><i style="width:${Math.round(k.share * 100)}%"></i></span>
      </button>`;
    }).join('');
    return `<section class="emt-hero skd-hero">
      <div class="emt-hero-top">
        <div class="emt-hero-title skd-htitle">
          <small>SCHOOL KIDS · ALL-TIME</small>
          <h1 class="emt-mono">${cur0(m.grand)}</h1>
          <span>${plural(m.kids.length, 'kid')} · ${plural(m.classCount, 'class record')} · ${plural(m.yearCount, 'school year')}</span>
        </div>
        <div class="emt-hero-actions">
          <button class="emt-hbtn" data-act="import">${ICON.sheet}<span>Import Excel</span></button>
          <button class="emt-hbtn" data-act="scan" ${m.classCount ? '' : 'disabled'}>${ICON.scan}<span>Scan receipt</span></button>
          <button class="emt-hbtn is-main" data-act="add-kid">+ Kid</button>
        </div>
      </div>
      ${cards ? `<div class="skd-kcards">${cards}</div>` : ''}
    </section>`;
  }

  function tabsHtml(m) {
    const kid = findKid(m, S.kidId);
    const cls = findClass(m, S.classId);
    const tab = (key, label, show) => (show ? `<button class="emt-seg${S.tab === key ? ' is-on' : ''}" data-act="tab" data-tab="${key}">${label}</button>` : '');
    return `<div class="skd-tabs"><div class="emt-segs">
      ${tab('overview', 'Overview', true)}
      ${tab('kid', kid ? esc(kid.first) : '', !!kid)}
      ${tab('class', cls ? `Class · ${esc(cls.class_label)} ${esc(cls.academic_year)}` : '', !!cls)}
    </div></div>`;
  }

  function overviewHtml(m) {
    if (!m.years.length) {
      return `<div class="emt-empty">No class records yet. Open a kid and add their first class.<br><button class="btn btn-p btn-sm" data-act="add-class" style="margin-top:10px">+ Class</button></div>`;
    }
    const cols = `grid-template-columns:var(--skd-ycol) repeat(${m.kids.length},minmax(0,1fr)) var(--skd-tcol)`;
    const legend = m.kids.map(k => `<span><i style="background:${k.color}"></i>${esc(k.first)}</span>`).join('');
    const head = `<div class="skd-yrow skd-yhead" style="${cols}"><span>Year</span>${m.kids.map(k => `<span class="skd-yk"><i style="background:${k.color}"></i>${esc(k.first)}</span>`).join('')}<span class="skd-yt">Total</span></div>`;
    const rows = m.years.map(y => {
      const cells = y.cells.map(c => {
        if (!c.classes.length) return '<span class="skd-ycell is-none">—</span>';
        return `<span class="skd-ycell-wrap">${c.classes.map(r => `<button type="button" class="skd-ycell" data-act="class" data-id="${r.id}" style="--kc:${c.color}">
            <span class="skd-yc-top">${chip(r.class_label)}<small>${esc(r.school_name || '')}</small></span>
            <b class="emt-mono">${cur0(r.total_expense)}</b>
          </button>`).join('')}</span>`;
      }).join('');
      const bar = y.cells.filter(c => c.total > 0).map(c => `<i style="width:${m.maxYear ? (c.total / m.maxYear) * 100 : 0}%;background:${c.color}"></i>`).join('');
      return `<div class="skd-yrow" style="${cols}">
        <span class="skd-ylabel"><b>${esc(y.label)}</b>${y.isCurrent ? '<em>CURRENT</em>' : ''}</span>
        ${cells}
        <span class="skd-yt"><b class="emt-mono">${cur0(y.total)}</b><span class="skd-ybar">${bar}</span></span>
      </div>`;
    }).join('');
    const foot = `<div class="skd-yrow skd-yfoot" style="${cols}"><span><b>Total</b></span>${m.kids.map(k => `<span class="skd-ft emt-mono" style="color:${k.color}">${cur0(k.total)}</span>`).join('')}<span class="skd-yt"><b class="emt-mono">${cur0(m.grand)}</b></span></div>`;
    return `<section class="skd-card">
      <div class="skd-card-head"><div><h3>Year by year</h3><small>Tap a class to see where the money went</small></div><div class="skd-legend">${legend}</div></div>
      <div class="skd-ytable${m.kids.length > 2 ? ' is-many' : ''}">${head}${rows}${foot}</div>
    </section>`;
  }

  function kidHtml(m) {
    const k = findKid(m, S.kidId);
    if (!k) return '';
    const st = kidStats(k, m.currentStart);
    const meta = [k.age != null ? `Age ${k.age}` : '', k.dob ? `born ${fullDate(k.dob)}` : '', plural(k.classCount, 'class record')].filter(Boolean).join(' · ');
    const kpi = (label, value, small, cls) => `<div class="skd-kpi${cls ? ' ' + cls : ''}"><span>${label}</span><b class="emt-mono">${value}</b><small>${small}</small></div>`;
    const maxCls = k.classes.reduce((mx, r) => Math.max(mx, num(r.total_expense)), 0);
    const rows = k.classes.map(r => {
      const cur = yearStart(r.academic_year) === m.currentStart;
      return `<div class="skd-jrow${cur ? ' is-current' : ''}" data-act="class" data-id="${r.id}" role="button" tabindex="0">
        <span class="skd-jdot"></span>
        <span class="skd-jmain">
          <span class="skd-jtop"><span class="skd-yr">${esc(r.academic_year)}</span>${chip(r.class_label)}<b>${esc(r.school_name || '')}</b></span>
          <small><span class="skd-jsch">${esc(r.school_name || '')} · </span>${plural(num(r.expense_count), 'expense')}${cur ? ' · this year' : ''}</small>
        </span>
        <span class="skd-jamt"><b class="emt-mono">${cur0(r.total_expense)}</b><span class="skd-jbar"><i style="width:${maxCls ? (num(r.total_expense) / maxCls) * 100 : 0}%;background:${k.color}"></i></span></span>
        <span class="skd-acts">
          <button class="emt-icon" data-act="edit-class" data-id="${r.id}" title="Edit class" aria-label="Edit class">${ICON.edit}</button>
          <button class="emt-icon is-del" data-act="del-class" data-id="${r.id}" title="Delete class" aria-label="Delete class">${ICON.del}</button>
        </span>
      </div>`;
    }).join('');
    return `<section class="skd-card skd-kidhead">
        <span class="skd-av is-big" style="--kc:${k.color}">${esc(k.initials)}</span>
        <div class="skd-kh-main"><h2>${esc(k.name)}</h2><small>${esc(meta)}</small>${k.details ? `<p>${esc(k.details)}</p>` : ''}</div>
        <div class="skd-kh-acts">
          <button class="btn btn-g btn-sm" data-act="edit-kid" data-id="${k.id}">Edit kid</button>
          <button class="btn btn-g btn-sm" data-act="add-class" data-id="${k.id}">+ Class</button>
          <button class="btn btn-p btn-sm" data-act="add-exp" ${k.classes.length ? '' : 'disabled'}>+ Expense</button>
        </div>
      </section>
      <div class="skd-kpis">
        ${kpi('TOTAL', cur0(st.total), `${plural(st.years, 'school year')}`)}
        ${kpi('THIS YEAR', cur0(st.thisYear), yearLabel(m.currentStart))}
        ${kpi('AVERAGE / YEAR', cur0(st.avg), 'across all years')}
        ${kpi('HIGHEST', st.highest ? cur0(st.highest.total_expense) : cur0(0), st.highest ? `${esc(st.highest.class_label)} · ${esc(st.highest.academic_year)}` : 'no classes yet', 'is-high')}
      </div>
      <section class="skd-card">
        <div class="skd-card-head"><div><h3>School journey</h3><small>Newest first · tap a year to open it</small></div></div>
        ${rows ? `<div class="skd-journey">${rows}</div>` : `<div class="skd-none">No classes yet. <button class="skd-link" data-act="add-class" data-id="${k.id}">Add the first class</button></div>`}
      </section>`;
  }

  function classHtml(m) {
    const cls = findClass(m, S.classId);
    if (!cls) return '';
    const kid = kidOfClass(m, cls);
    const detail = S.details[String(cls.kid_id)];
    const switchOpts = m.kids.map(k => `<optgroup label="${esc(k.name)}">${k.classes.map(r => `<option value="${r.id}" ${String(r.id) === String(cls.id) ? 'selected' : ''}>${esc(r.class_label)} · ${esc(r.academic_year)}</option>`).join('')}</optgroup>`).join('');
    const head = `<section class="skd-card skd-clshead">
      <div class="skd-ch-main">
        <span class="skd-ch-chip" style="--kc:${kid?.color || '#1B5E3F'}">${esc(cls.class_label)}</span>
        <div><h2>${esc(cls.school_name || 'School')}</h2><small>${esc(kid?.name || '')} · ${esc(cls.academic_year)}</small></div>
      </div>
      <div class="skd-ch-acts">
        <select class="fi skd-switch" data-act-change="switch-class" aria-label="Switch class">${switchOpts}</select>
        <button class="emt-icon" data-act="edit-class" data-id="${cls.id}" title="Edit class" aria-label="Edit class">${ICON.edit}</button>
        <button class="btn btn-p btn-sm" data-act="add-exp" data-class="${cls.id}">+ Expense</button>
      </div>
    </section>`;
    if (!detail) return head + '<div class="emt-empty">Loading class…</div>';
    const expenses = (detail.expenses || []).filter(e => String(e.class_id) === String(cls.id));
    const sm = classSummary(cls, expenses);
    const dcls = (detail.classes || []).find(r => String(r.id) === String(cls.id)) || cls;
    const expected = num(dcls.expected_annual_total);
    const split = sm.total ? `<div class="skd-splitbar">${sm.split.filter(c => c.amount > 0).map(c => `<i style="width:${(c.amount / sm.total) * 100}%;background:${c.color}"></i>`).join('')}</div>` : '';
    const splitRows = sm.split.map(c => `<div class="skd-srow${c.amount ? '' : ' is-zero'}"><i style="background:${c.color}"></i><span>${c.label}</span><b class="emt-mono">${cur0(c.amount)}</b><small>${sm.total ? Math.round((c.amount / sm.total) * 100) : 0}%</small></div>`).join('');
    const months = sm.months.map(x => `<div class="skd-mbar${x.amount ? '' : ' is-zero'}" title="${x.label}: ${cur0(x.amount)}"><span><i style="height:${sm.maxMonth ? Math.max(4, (x.amount / sm.maxMonth) * 100) : 0}%"></i></span><small>${x.label[0]}</small></div>`).join('');
    const list = sm.list.map(e => {
      const c = CATS.find(x => x.key === catOf(e.item_name));
      return `<div class="skd-erow" data-act="edit-exp" data-id="${e.id}" role="button" tabindex="0">
        <span class="skd-edate"><b>${iso(e.expense_date).slice(8, 10) || '--'}</b><small>${MON3[Number(iso(e.expense_date).slice(5, 7)) - 1] || ''}</small></span>
        <span class="skd-emain"><b><i style="background:${c.color}"></i>${esc(e.item_name || '-')}</b><small>${esc(c.label)}${e.notes ? ' · ' + esc(e.notes) : ''}${e.add_to_expense ? ' · <em>in Expenses</em>' : ''}</small></span>
        <b class="skd-eamt emt-mono">${cur0(e.amount)}</b>
        <span class="skd-acts">
          <button class="emt-icon" data-act="edit-exp" data-id="${e.id}" title="Edit expense" aria-label="Edit expense">${ICON.edit}</button>
          <button class="emt-icon is-del" data-act="del-exp" data-id="${e.id}" title="Delete expense" aria-label="Delete expense">${ICON.del}</button>
        </span>
      </div>`;
    }).join('');
    return `${head}
      <div class="skd-cgrid">
        <div class="skd-cside">
          <section class="skd-card skd-ctotal">
            <span>CLASS TOTAL</span>
            <b class="emt-mono">${cur0(sm.total)}</b>
            <small>${plural(sm.list.length, 'expense')}${expected ? ` · expected ${cur0(expected)} / year` : ''}</small>
          </section>
          <section class="skd-card">
            <div class="skd-mini-h">WHERE IT WENT</div>
            ${split}
            <div class="skd-split">${splitRows}</div>
          </section>
          <section class="skd-card">
            <div class="skd-mini-h">BY MONTH <small>Apr ${sm.start} – Mar ${sm.start + 1}</small></div>
            <div class="skd-months">${months}</div>
          </section>
        </div>
        <section class="skd-card skd-elist">
          <div class="skd-card-head"><div><h3>Expenses</h3><small>${plural(sm.list.length, 'item')}</small></div><button class="btn btn-g btn-sm" data-act="scan" data-class="${cls.id}">${ICON.scan} Scan</button></div>
          ${list || `<div class="skd-none">Nothing spent in this class yet. <button class="skd-link" data-act="add-exp" data-class="${cls.id}">Add an expense</button></div>`}
          ${list ? `<div class="skd-efoot"><span>Total</span><b class="emt-mono">${cur0(sm.total)}</b></div>` : ''}
        </section>
      </div>`;
  }

  // ── events ───────────────────────────────────────────────────────────────
  function bindPage() {
    const page = document.getElementById('skdPage');
    if (!page) return;
    page.addEventListener('click', onClick);
    page.addEventListener('change', e => {
      if (e.target?.dataset?.actChange === 'switch-class') openClass(Number(e.target.value));
    });
    page.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('role') === 'button') { e.preventDefault(); onClick(e); }
    });
  }

  async function openClass(id) {
    const m = model();
    const cls = findClass(m, id);
    if (!cls) return;
    S.classId = cls.id;
    S.kidId = Number(cls.kid_id);
    S.tab = 'class';
    paint();
    if (!S.details[String(cls.kid_id)]) { await detailFor(cls.kid_id); paint(); }
  }

  function onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const id = Number(btn.dataset.id) || null;
    switch (act) {
      case 'tab': S.tab = btn.dataset.tab || 'overview'; if (S.tab === 'class') openClass(S.classId); else paint(); break;
      case 'kid':
        if (String(S.kidId) !== String(id)) S.classId = null;
        S.kidId = id; S.tab = 'kid'; paint(); break;
      case 'class': openClass(id); break;
      case 'add-kid': openKidModal(null); break;
      case 'edit-kid': openKidModal(id); break;
      case 'add-class': openClassModal(null, id || S.kidId); break;
      case 'edit-class': openClassModal(id); break;
      case 'del-class': confirmDeleteClass(id); break;
      case 'add-exp': openExpenseModal(null, Number(btn.dataset.class) || null); break;
      case 'edit-exp': openExpenseModal(id); break;
      case 'del-exp': confirmDeleteExpense(id); break;
      case 'scan': openScanModal(Number(btn.dataset.class) || null); break;
      case 'import': openImportModal(); break;
      default: break;
    }
  }

  async function afterChange(message) {
    if (typeof closeModal === 'function') closeModal();
    if (message && typeof toast === 'function') toast(message, 'success');
    await loadSchoolKids();
  }

  // ── pop-up shell ─────────────────────────────────────────────────────────
  function openSkdModal({ icon, tone, title, sub, body, main, mainId, danger, extra }) {
    root.__modalClassName = 'pln-modal skd-modal';
    const head = `<span class="skd-mh"><span class="skd-mh-ic${tone ? ' is-' + tone : ''}">${icon || ICON.cap}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}
      <div class="emt-pay-actions skd-foot">
        <span class="skd-err" id="skdErr"></span>
        ${extra || ''}
        <button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p${danger ? ' pln-danger' : ''}" type="button" id="${mainId || 'skdMain'}">${main}</button>
      </div>`);
  }
  const $ = id => document.getElementById(id);
  const val = id => String($(id)?.value ?? '').trim();
  function showErr(msg) { const el = $('skdErr'); if (el) el.textContent = msg || ''; else if (msg && typeof toast === 'function') toast(msg, 'error'); }
  function busy(on, label) {
    const b = $('skdMain');
    if (!b) return;
    b.disabled = !!on;
    if (label) b.textContent = label;
  }

  function confirmBox({ title, sub, lines, main, onYes }) {
    openSkdModal({
      icon: ICON.warn, tone: 'red', title, sub,
      body: `<div class="skd-confirm">${lines.map(l => `<p>${l}</p>`).join('')}</div>`,
      main, danger: true,
    });
    $('skdMain').addEventListener('click', async () => {
      busy(true);
      const r = await onYes();
      if (r?.success) return;
      busy(false);
      showErr(r?.error || 'Could not delete. Try again.');
    });
  }

  // ── kid ──────────────────────────────────────────────────────────────────
  function openKidModal(kidId) {
    const m = model();
    const k = kidId ? findKid(m, kidId) : null;
    openSkdModal({
      icon: ICON.kid, title: k ? 'Edit kid' : 'Add a kid', sub: k ? esc(k.name) : 'Then add their school and class',
      body: `<label class="pln-flabel" for="skdKidName">Name</label>
        <input class="fi" id="skdKidName" value="${esc(k?.name || '')}" placeholder="e.g. Aarav Sharma" maxlength="80">
        <div class="fg skd-g2">
          <label class="fl">Date of birth<input class="fi" type="date" id="skdKidDob" value="${esc(k?.dob || '')}" max="${today()}"></label>
          <div class="fl"><span>&nbsp;</span><span class="pln-hint skd-agehint" id="skdKidAge"></span></div>
        </div>
        <label class="pln-flabel" for="skdKidNotes">Notes</label>
        <textarea class="fi" rows="2" id="skdKidNotes" placeholder="Optional">${esc(k?.details || '')}</textarea>
        ${k ? `<button type="button" class="skd-link is-red" id="skdKidDel">Delete kid…</button>` : ''}`,
      main: k ? 'Save' : 'Add kid',
    });
    const ageHint = () => { const a = ageOf(val('skdKidDob')); const el = $('skdKidAge'); if (el) el.textContent = a != null ? `Age ${a} today` : ''; };
    $('skdKidDob').addEventListener('input', ageHint);
    ageHint();
    $('skdKidName').focus();
    $('skdKidDel')?.addEventListener('click', () => confirmDeleteKid(k.id));
    const save = async () => {
      const body = { kid_name: val('skdKidName'), date_of_birth: val('skdKidDob'), details: val('skdKidNotes') };
      if (!body.kid_name) { showErr('Enter the name.'); return; }
      busy(true);
      const r = k ? await api(`/api/school-kids/${k.id}`, { method: 'PUT', body }) : await api('/api/school-kids', { method: 'POST', body });
      if (!r?.success) { busy(false); showErr(r?.error || 'Could not save.'); return; }
      S.kidId = Number(r?.kid?.id || k?.id || S.kidId);
      S.tab = 'kid';
      await afterChange(k ? 'Kid updated' : 'Kid added');
    };
    $('skdMain').addEventListener('click', save);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(save);
  }

  function confirmDeleteKid(kidId) {
    const k = findKid(model(), kidId);
    if (!k) return;
    confirmBox({
      title: `Delete ${esc(k.first)}?`, sub: 'This cannot be undone',
      lines: [`Delete <b>${esc(k.name)}</b>, ${plural(k.classCount, 'class record')} and <b>${cur0(k.total)}</b> of school expenses?`,
        'Copies already added to your main Expenses stay there.'],
      main: 'Delete kid',
      onYes: async () => {
        const r = await api(`/api/school-kids/${k.id}`, { method: 'DELETE' });
        if (r?.success) { if (String(S.kidId) === String(k.id)) { S.kidId = null; S.classId = null; S.tab = 'overview'; } await afterChange('Kid deleted'); }
        return r;
      },
    });
  }

  // ── class ────────────────────────────────────────────────────────────────
  function openClassModal(classId, kidId) {
    const m = model();
    if (!m.kids.length) { openKidModal(null); return; }
    const cls = classId ? findClass(m, classId) : null;
    let kid = cls ? kidOfClass(m, cls) : (findKid(m, kidId) || findKid(m, S.kidId) || m.kids[0]);
    const schools = [...new Set(m.rows.map(r => String(r.school_name || '').trim()).filter(Boolean))];
    const startYearFor = k => {
      if (cls) return yearStart(cls.academic_year);
      const last = k?.classes[0];
      return last ? Math.min(LAST_YEAR, yearStart(last.academic_year) + 1) : m.currentStart;
    };
    const yearOpts = sel => {
      const list = [];
      for (let y = FIRST_YEAR; y <= LAST_YEAR; y += 1) list.push(yearLabel(y));
      if (cls && !list.includes(String(cls.academic_year))) list.push(String(cls.academic_year));
      return list.map(y => `<option value="${esc(y)}" ${y === sel ? 'selected' : ''}>${esc(y)}${yearStart(y) === m.currentStart ? ' · current' : ''}</option>`).join('');
    };
    const pickedLabel = cls ? cls.class_label : nextClassLabel(kid?.classes[0]?.class_label) || (kid?.classes.length ? '' : 'Nursery');
    const chipList = [...CLASS_LIST];
    if (cls && !chipList.some(c => c.toLowerCase() === String(cls.class_label).toLowerCase())) chipList.push(cls.class_label);
    const kidSelect = !cls && m.kids.length > 1
      ? `<label class="pln-flabel" for="skdClsKid">Kid</label><select class="fi" id="skdClsKid">${m.kids.map(k => `<option value="${k.id}" ${k.id === kid.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`
      : '';
    const yearSel = cls ? String(cls.academic_year) : yearLabel(startYearFor(kid));
    openSkdModal({
      icon: ICON.cap, title: cls ? 'Edit class' : 'Add a class', sub: esc(kid?.name || ''),
      body: `${kidSelect}
        <label class="pln-flabel" for="skdClsSchool">School</label>
        <input class="fi" id="skdClsSchool" list="skdSchoolList" value="${esc(cls?.school_name || kid?.classes[0]?.school_name || '')}" placeholder="e.g. DPS Sector 45" maxlength="120">
        <datalist id="skdSchoolList">${schools.map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist>
        <label class="pln-flabel" for="skdClsYear">School year</label>
        <select class="fi" id="skdClsYear">${yearOpts(yearSel)}</select>
        <span class="pln-hint is-warn" id="skdClsDup"></span>
        <div class="pln-flabel">Class</div>
        <div class="skd-cchips" id="skdClsChips">${chipList.map(c => `<button type="button" class="skd-cchip" data-cls="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <input class="fi skd-clsother" id="skdClsLabel" value="${esc(pickedLabel)}" placeholder="or type a class" maxlength="40">
        <details class="skd-more"${cls && (num(cls.expected_monthly_fee) || num(cls.bus_fee) || num(cls.other_fee)) ? ' open' : ''}>
          <summary>Expected fees (optional)</summary>
          <div class="fg skd-g3">
            <label class="fl">Monthly fee<input class="fi" type="number" min="0" step="0.01" id="skdClsMonthly" value="${num(cls?.expected_monthly_fee) || ''}" placeholder="0"></label>
            <label class="fl">Bus / month<input class="fi" type="number" min="0" step="0.01" id="skdClsBus" value="${num(cls?.bus_fee) || ''}" placeholder="0"></label>
            <label class="fl">Other / year<input class="fi" type="number" min="0" step="0.01" id="skdClsOther" value="${num(cls?.other_fee) || ''}" placeholder="0"></label>
          </div>
          <label class="fl">Notes<textarea class="fi" rows="2" id="skdClsNotes" placeholder="Optional">${esc(cls?.details || '')}</textarea></label>
        </details>
        ${cls ? `<button type="button" class="skd-link is-red" id="skdClsDel">Delete class…</button>` : ''}`,
      main: cls ? 'Save' : 'Add class',
    });
    const syncChips = () => {
      const v = val('skdClsLabel').toLowerCase();
      document.querySelectorAll('#skdClsChips .skd-cchip').forEach(b => b.classList.toggle('is-on', b.dataset.cls.toLowerCase() === v));
    };
    const curKid = () => (cls ? kid : findKid(model(), Number($('skdClsKid')?.value || kid.id)));
    const checkDup = () => {
      const k = curKid();
      const st = yearStart(val('skdClsYear'));
      const clash = (k?.classes || []).find(r => yearStart(r.academic_year) === st && String(r.id) !== String(cls?.id || ''));
      $('skdClsDup').textContent = clash ? `${k.first} already has ${clash.class_label} in ${clash.academic_year}.` : '';
    };
    $('skdClsChips').addEventListener('click', e => {
      const b = e.target.closest('.skd-cchip');
      if (!b) return;
      $('skdClsLabel').value = b.dataset.cls;
      syncChips();
    });
    $('skdClsLabel').addEventListener('input', syncChips);
    $('skdClsYear').addEventListener('change', checkDup);
    $('skdClsKid')?.addEventListener('change', () => {
      const k = curKid();
      kid = k;
      $('skdClsYear').value = yearLabel(startYearFor(k));
      $('skdClsLabel').value = nextClassLabel(k?.classes[0]?.class_label) || (k?.classes.length ? '' : 'Nursery');
      if (k?.classes[0]?.school_name) $('skdClsSchool').value = k.classes[0].school_name;
      syncChips(); checkDup();
    });
    $('skdClsDel')?.addEventListener('click', () => confirmDeleteClass(cls.id));
    syncChips(); checkDup();
    const save = async () => {
      const k = curKid();
      const body = {
        school_name: val('skdClsSchool'), academic_year: val('skdClsYear'), class_label: val('skdClsLabel'),
        expected_monthly_fee: num($('skdClsMonthly')?.value), bus_fee: num($('skdClsBus')?.value), other_fee: num($('skdClsOther')?.value),
        details: val('skdClsNotes'),
      };
      if (!body.school_name) { showErr('Enter the school.'); return; }
      if (!body.class_label) { showErr('Pick a class.'); return; }
      busy(true);
      const r = cls
        ? await api(`/api/school-kids/${k.id}/classes/${cls.id}`, { method: 'PUT', body })
        : await api(`/api/school-kids/${k.id}/classes`, { method: 'POST', body });
      if (!r?.success) { busy(false); showErr(r?.error || 'Could not save.'); return; }
      S.kidId = k.id;
      if (!cls && S.tab === 'overview') S.tab = 'kid';
      if (cls && S.tab === 'class') S.classId = cls.id;
      await afterChange(cls ? 'Class updated' : 'Class added');
    };
    $('skdMain').addEventListener('click', save);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(save);
  }

  function confirmDeleteClass(classId) {
    const m = model();
    const cls = findClass(m, classId);
    if (!cls) return;
    const kid = kidOfClass(m, cls);
    confirmBox({
      title: 'Delete this class?', sub: `${esc(kid?.name || '')} · ${esc(cls.class_label)} · ${esc(cls.academic_year)}`,
      lines: [`Delete <b>${esc(cls.class_label)}</b> at ${esc(cls.school_name || 'school')} and <b>${cur0(cls.total_expense)}</b> of expenses (${plural(num(cls.expense_count), 'item')})?`],
      main: 'Delete class',
      onYes: async () => {
        const r = await api(`/api/school-kids/${cls.kid_id}/classes/${cls.id}`, { method: 'DELETE' });
        if (r?.success) { if (String(S.classId) === String(cls.id)) { S.classId = null; if (S.tab === 'class') S.tab = 'kid'; } await afterChange('Class deleted'); }
        return r;
      },
    });
  }

  // ── expense ──────────────────────────────────────────────────────────────
  async function ledgerData() {
    try {
      if (typeof _bankAccounts !== 'undefined' && !(_bankAccounts || []).length) {
        const b = await api('/api/banks');
        _bankAccounts = b?.accounts || [];
      }
    } catch (_) { /* banks optional */ }
    try { if (typeof getCcCardsForForm === 'function') await getCcCardsForForm(); } catch (_) { /* cards optional */ }
    try { if (typeof _expenseCategories !== 'undefined' && !(_expenseCategories || []).length && typeof loadExpenseCategories === 'function') await loadExpenseCategories(); } catch (_) { /* categories optional */ }
    return {
      banks: typeof _bankAccounts !== 'undefined' ? (_bankAccounts || []) : [],
      cards: typeof _ccCards !== 'undefined' ? (_ccCards || []) : [],
      cats: typeof _expenseCategories !== 'undefined' ? (_expenseCategories || []) : [],
    };
  }

  function classOptionsHtml(m, selectedId, onlyKidId) {
    return m.kids.filter(k => !onlyKidId || String(k.id) === String(onlyKidId)).map(k => k.classes.length
      ? `<optgroup label="${esc(k.name)}">${k.classes.map(r => `<option value="${r.id}" ${String(r.id) === String(selectedId) ? 'selected' : ''}>${esc(k.first)} · ${esc(r.class_label)} · ${esc(r.academic_year)}</option>`).join('')}</optgroup>`
      : '').join('');
  }

  function defaultClassId(m, given) {
    if (given && findClass(m, given)) return given;
    if (S.classId && findClass(m, S.classId)) return S.classId;
    const kid = findKid(m, S.kidId);
    if (kid?.classes.length) return (kid.classes.find(r => yearStart(r.academic_year) === m.currentStart) || kid.classes[0]).id;
    const cur = m.rows.find(r => yearStart(r.academic_year) === m.currentStart);
    return (cur || sortClassesDesc(m.rows)[0])?.id || null;
  }

  async function openExpenseModal(expenseId, classId) {
    const m = model();
    if (!m.rows.length) { if (typeof toast === 'function') toast('Add a class first', 'warning'); openClassModal(null, S.kidId); return; }
    let exp = null;
    if (expenseId) {
      const cls0 = findClass(m, S.classId);
      const d = cls0 ? await detailFor(cls0.kid_id) : null;
      exp = (d?.expenses || []).find(e => String(e.id) === String(expenseId)) || null;
      if (!exp) return;
    }
    const L = await ledgerData();
    const selId = exp ? exp.class_id : defaultClassId(m, classId);
    const selCls = findClass(m, selId);
    const add = !!exp?.add_to_expense;
    const mode = exp?.card_id ? 'card' : exp?.bank_account_id ? 'bank' : 'none';
    const defBank = L.banks.find(b => b.is_default) || L.banks[0];
    openSkdModal({
      icon: ICON.rupee, title: exp ? 'Edit expense' : 'Add school expense', sub: selCls ? `${esc(kidOfClass(m, selCls)?.first || '')} · ${esc(selCls.class_label)} · ${esc(selCls.academic_year)}` : '',
      body: `<label class="pln-flabel" for="skdExpClass">Class</label>
        <select class="fi" id="skdExpClass">${classOptionsHtml(m, selId, exp ? selCls?.kid_id : null)}</select>
        <div class="pln-amtbox skd-amt"><span>₹</span><input type="number" inputmode="decimal" min="0" step="0.01" id="skdExpAmt" value="${exp ? r2(exp.amount) : ''}" placeholder="0"></div>
        <label class="pln-flabel" for="skdExpItem">What for</label>
        <input class="fi" id="skdExpItem" value="${esc(exp?.item_name || '')}" placeholder="e.g. April fees" maxlength="160">
        <div class="pln-quick skd-quick" id="skdExpQuick">${QUICK.map(q => `<button type="button" class="pln-qchip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <div class="fg skd-g2">
          <label class="fl">Date<input class="fi" type="date" id="skdExpDate" value="${esc(iso(exp?.expense_date) || today())}"></label>
          <label class="fl">Notes<input class="fi" id="skdExpNotes" value="${esc(exp?.notes || '')}" placeholder="Optional" maxlength="300"></label>
        </div>
        <span class="pln-hint is-warn" id="skdExpWarn"></span>
        <label class="skd-check"><input type="checkbox" id="skdExpAdd" ${add ? 'checked' : ''}><span><b>Also add to my main Expenses</b><small>Counts in your monthly spending too</small></span></label>
        <div class="skd-ledger" id="skdLedger" ${add ? '' : 'hidden'}>
          <div class="fg skd-g2">
            <label class="fl">Type<select class="fi" id="skdExpType"><option value="fair" ${String(exp?.expense_type || 'fair') === 'fair' ? 'selected' : ''}>Fair / regular</option><option value="extra" ${exp?.expense_type === 'extra' ? 'selected' : ''}>Extra</option></select></label>
            <label class="fl">Category<input class="fi" id="skdExpCat" list="skdCatList" value="${esc(exp?.category || 'Education')}"></label>
          </div>
          <datalist id="skdCatList">${L.cats.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
          <div class="pln-flabel">Paid from</div>
          <div class="emt-segs skd-paymode" id="skdPayMode">
            <button type="button" class="emt-seg" data-mode="none">Just record</button>
            <button type="button" class="emt-seg" data-mode="bank" ${L.banks.length ? '' : 'disabled'}>Bank</button>
            <button type="button" class="emt-seg" data-mode="card" ${L.cards.length ? '' : 'disabled'}>Credit card</button>
          </div>
          <div id="skdBankRow" hidden><select class="fi" id="skdExpBank">${L.banks.map(b => `<option value="${b.id}" ${String(exp?.bank_account_id || defBank?.id) === String(b.id) ? 'selected' : ''}>${esc(b.bank_name)}${b.account_name ? ' · ' + esc(b.account_name) : ''}</option>`).join('')}</select></div>
          <div id="skdCardRow" class="fg skd-g2c" hidden>
            <label class="fl">Card<select class="fi" id="skdExpCard">${L.cards.map(c => `<option value="${c.id}" data-disc="${num(c.default_discount_pct)}" ${String(exp?.card_id) === String(c.id) ? 'selected' : ''}>${esc(c.card_name)} · ${esc(c.bank_name || '')} ••${esc(c.last4 || '')}</option>`).join('')}</select></label>
            <label class="fl">Discount %<input class="fi" type="number" min="0" max="100" step="0.1" id="skdExpDisc" value="${exp ? num(exp.card_discount_pct) : num(L.cards[0]?.default_discount_pct)}"></label>
          </div>
        </div>`,
      main: exp ? 'Save' : 'Add expense',
    });
    let payMode = mode;
    const syncMode = () => {
      document.querySelectorAll('#skdPayMode .emt-seg').forEach(b => b.classList.toggle('is-on', b.dataset.mode === payMode));
      $('skdBankRow').hidden = payMode !== 'bank';
      $('skdCardRow').hidden = payMode !== 'card';
    };
    const syncMain = () => {
      const a = num($('skdExpAmt').value);
      const b = $('skdMain');
      if (b && !b.disabled) b.textContent = `${exp ? 'Save' : 'Add expense'}${a > 0 ? ' · ' + cur0(a) : ''}`;
    };
    const syncWarn = () => {
      const c = findClass(model(), Number($('skdExpClass').value));
      const st = c ? yearStart(c.academic_year) : 0;
      $('skdExpWarn').textContent = c && !dateInYear(val('skdExpDate'), st) ? `This date is outside ${c.academic_year} (Apr ${st} – Mar ${st + 1}).` : '';
    };
    $('skdPayMode').addEventListener('click', e => { const b = e.target.closest('.emt-seg'); if (!b || b.disabled) return; payMode = b.dataset.mode; syncMode(); });
    $('skdExpAdd').addEventListener('change', e => { $('skdLedger').hidden = !e.target.checked; });
    $('skdExpCard').addEventListener('change', e => { const o = e.target.selectedOptions[0]; if (o) $('skdExpDisc').value = o.dataset.disc || 0; });
    $('skdExpQuick').addEventListener('click', e => {
      const b = e.target.closest('.pln-qchip');
      if (!b) return;
      const d = val('skdExpDate') || today();
      $('skdExpItem').value = b.dataset.q === 'Monthly fees' ? `${MON3[Number(d.slice(5, 7)) - 1]} fees` : b.dataset.q;
      $('skdExpAmt').focus();
    });
    $('skdExpAmt').addEventListener('input', syncMain);
    $('skdExpDate').addEventListener('input', syncWarn);
    $('skdExpClass').addEventListener('change', syncWarn);
    syncMode(); syncMain(); syncWarn();
    $('skdExpAmt').focus();
    const save = async () => {
      const cls = findClass(model(), Number($('skdExpClass').value));
      const addOn = $('skdExpAdd').checked;
      const body = {
        class_id: cls ? Number(cls.id) : 0,
        expense_date: val('skdExpDate') || today(),
        item_name: val('skdExpItem'),
        amount: r2($('skdExpAmt').value),
        notes: val('skdExpNotes'),
        add_to_expense: addOn,
        expense_type: addOn ? ($('skdExpType').value || 'fair') : 'fair',
        category: addOn ? (val('skdExpCat') || 'Education') : '',
        bank_account_id: addOn && payMode === 'bank' ? (Number($('skdExpBank').value) || null) : null,
        card_id: addOn && payMode === 'card' ? (Number($('skdExpCard').value) || null) : null,
        card_discount_pct: addOn && payMode === 'card' ? num($('skdExpDisc').value) : 0,
      };
      if (!cls) { showErr('Pick a class.'); return; }
      if (!(body.amount > 0)) { showErr('Enter the amount.'); $('skdExpAmt').focus(); return; }
      if (!body.item_name) { showErr('Say what it was for.'); $('skdExpItem').focus(); return; }
      if (addOn && payMode === 'card' && !body.card_id) { showErr('Pick a credit card.'); return; }
      busy(true);
      const r = exp
        ? await api(`/api/school-kids/${cls.kid_id}/expenses/${exp.id}`, { method: 'PUT', body })
        : await api(`/api/school-kids/${cls.kid_id}/expenses`, { method: 'POST', body });
      if (!r?.success) { busy(false); syncMain(); showErr(r?.error || 'Could not save.'); return; }
      if (S.tab === 'class') { S.classId = cls.id; S.kidId = Number(cls.kid_id); }
      await afterChange(exp ? 'Expense updated' : `Added ${cur0(body.amount)}`);
    };
    $('skdMain').addEventListener('click', save);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(save);
  }

  async function confirmDeleteExpense(expenseId) {
    const m = model();
    const cls = findClass(m, S.classId);
    if (!cls) return;
    const d = await detailFor(cls.kid_id);
    const exp = (d?.expenses || []).find(e => String(e.id) === String(expenseId));
    if (!exp) return;
    confirmBox({
      title: 'Delete this expense?', sub: `${esc(exp.item_name || '')} · ${fullDate(exp.expense_date)}`,
      lines: [`Delete <b>${esc(exp.item_name || 'this expense')}</b> of <b>${cur0(exp.amount)}</b> from ${esc(cls.class_label)} · ${esc(cls.academic_year)}?`,
        exp.add_to_expense ? 'Its copy in your main Expenses is removed too.' : ''].filter(Boolean),
      main: 'Delete',
      onYes: async () => {
        const r = await api(`/api/school-kids/${cls.kid_id}/expenses/${exp.id}`, { method: 'DELETE' });
        if (r?.success) await afterChange('Expense deleted');
        return r;
      },
    });
  }

  // ── scan ─────────────────────────────────────────────────────────────────
  function openScanModal(classId) {
    const m = model();
    if (!m.rows.length) { if (typeof toast === 'function') toast('Add a class first', 'warning'); return; }
    S.scanRows = [];
    const selId = defaultClassId(m, classId);
    openSkdModal({
      icon: ICON.scan, title: 'Scan receipts', sub: 'Fee slips, book bills, bus receipts',
      body: `<label class="pln-flabel" for="skdScanClass">Add into</label>
        <select class="fi" id="skdScanClass">${classOptionsHtml(m, selId)}</select>
        <label class="skd-drop" id="skdScanDrop">
          <input type="file" id="skdScanFiles" accept="image/*" multiple>
          <b>Drop photos here or <u>browse</u></b>
          <small id="skdScanPicked">Up to 8 images</small>
        </label>
        <div class="fg skd-g2">
          <label class="fl">Reference date<input class="fi" type="date" id="skdScanDate" value="${today()}"></label>
          <label class="fl">Notes for all<input class="fi" id="skdScanNotes" value="Scanned receipt" maxlength="300"></label>
        </div>
        <div id="skdScanRows"></div>`,
      main: 'Scan',
    });
    const files = () => [...($('skdScanFiles').files || [])].slice(0, 8);
    const drop = $('skdScanDrop');
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('is-over')));
    drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) { $('skdScanFiles').files = e.dataTransfer.files; picked(); } });
    const picked = () => {
      const n = ($('skdScanFiles').files || []).length;
      $('skdScanPicked').textContent = n ? `${plural(Math.min(n, 8), 'image')} picked${n > 8 ? ' (first 8 used)' : ''}` : 'Up to 8 images';
      S.scanRows = []; renderScanRows(); setScanMain();
    };
    $('skdScanFiles').addEventListener('change', picked);
    const setScanMain = () => {
      const b = $('skdMain');
      if (!b) return;
      const sel = S.scanRows.filter(r => r.selected && num(r.amount) > 0 && r.item_name);
      b.textContent = S.scanRows.length ? `Add ${plural(sel.length, 'expense')} · ${cur0(sel.reduce((s, r) => s + num(r.amount), 0))}` : 'Scan';
      b.disabled = S.scanRows.length ? !sel.length : false;
    };
    $('skdScanRows').addEventListener('input', e => {
      const i = Number(e.target.closest('[data-i]')?.dataset.i);
      if (!Number.isFinite(i) || !S.scanRows[i]) return;
      const f = e.target.dataset.f;
      if (f === 'selected') S.scanRows[i].selected = e.target.checked;
      else if (f === 'amount') S.scanRows[i].amount = num(e.target.value);
      else if (f) S.scanRows[i][f] = e.target.value;
      setScanMain();
      const t = $('skdScanTotal');
      if (t) t.textContent = cur0(S.scanRows.filter(r => r.selected).reduce((s, r) => s + num(r.amount), 0));
    });
    $('skdMain').addEventListener('click', async () => {
      if (!S.scanRows.length) {
        const list = files();
        if (!list.length) { showErr('Pick at least one image.'); return; }
        showErr('');
        busy(true, 'Scanning…');
        const fd = new FormData();
        list.forEach(f => fd.append('files', f));
        fd.append('reference_date', val('skdScanDate'));
        let data = {};
        let ok = false;
        try { const res = await fetch('/api/school-kids/scan-images-batch', { method: 'POST', body: fd }); data = await res.json().catch(() => ({})); ok = res.ok && !data?.error; } catch (_) { ok = false; }
        busy(false);
        if (!ok) { setScanMain(); showErr(data?.error || 'Could not read the receipt.'); return; }
        S.scanRows = (data?.draft?.items || []).map(it => ({ item_name: String(it?.item_name || '').trim(), amount: num(it?.amount), purchase_date: iso(it?.purchase_date) || val('skdScanDate') || today(), selected: it?.selected !== false }));
        if (!S.scanRows.length) { setScanMain(); showErr('Nothing found on the receipt.'); return; }
        renderScanRows(); setScanMain();
        return;
      }
      const cls = findClass(model(), Number($('skdScanClass').value));
      if (!cls) { showErr('Pick a class.'); return; }
      const rows = S.scanRows.filter(r => r.selected && num(r.amount) > 0 && String(r.item_name || '').trim());
      if (!rows.length) { showErr('Keep at least one row.'); return; }
      busy(true, 'Adding…');
      let done = 0;
      for (const row of rows) {
        const r = await api(`/api/school-kids/${cls.kid_id}/expenses`, { method: 'POST', body: {
          class_id: Number(cls.id), expense_date: iso(row.purchase_date) || today(), item_name: String(row.item_name).trim(), amount: r2(row.amount),
          notes: val('skdScanNotes') || 'Scanned receipt', add_to_expense: false, expense_type: 'fair', category: '', bank_account_id: null, card_id: null, card_discount_pct: 0,
        } });
        if (!r?.success) { busy(false); setScanMain(); showErr(`${done ? `Added ${done}. ` : ''}Could not add "${row.item_name}": ${r?.error || 'error'}`); return; }
        done += 1;
      }
      S.classId = cls.id; S.kidId = Number(cls.kid_id); S.tab = 'class';
      await afterChange(`Added ${plural(done, 'expense')}`);
    });
    function renderScanRows() {
      const box = $('skdScanRows');
      if (!box) return;
      if (!S.scanRows.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="skd-found"><div class="skd-found-h"><b>Found ${plural(S.scanRows.length, 'item')}</b><span class="emt-mono" id="skdScanTotal">${cur0(S.scanRows.filter(r => r.selected).reduce((s, r) => s + num(r.amount), 0))}</span></div>
        ${S.scanRows.map((r, i) => `<div class="skd-frow" data-i="${i}">
          <input type="checkbox" data-f="selected" ${r.selected ? 'checked' : ''} aria-label="Keep">
          <input class="fi" data-f="item_name" value="${esc(r.item_name)}" aria-label="What for">
          <input class="fi" type="date" data-f="purchase_date" value="${esc(r.purchase_date)}" aria-label="Date">
          <input class="fi emt-mono" type="number" min="0" step="0.01" data-f="amount" value="${r2(r.amount)}" aria-label="Amount">
        </div>`).join('')}</div>`;
    }
  }

  // ── Excel import ─────────────────────────────────────────────────────────
  function openImportModal() {
    S.importStep = 0;
    openSkdModal({
      icon: ICON.sheet, title: 'Import from Excel', sub: 'Your yearly school sheets',
      body: `<label class="skd-drop" id="skdImpDrop">
          <input type="file" id="skdImpFile" accept=".xlsx,.xls,.ods">
          <b>Drop the workbook here or <u>browse</u></b>
          <small id="skdImpPicked">.xlsx, .xls or .ods</small>
        </label>
        <label class="pln-flabel" for="skdImpPwd">Password <small>(if the file has one)</small></label>
        <input class="fi" type="password" id="skdImpPwd" autocomplete="off">
        <div class="skd-colchips"><span>Reads per sheet:</span><em>Kid</em><em>School</em><em>Year</em><em>Class</em><em>Date</em><em>Thing</em><em>Amount</em></div>
        <div id="skdImpArea"></div>`,
      main: 'Read file',
    });
    const drop = $('skdImpDrop');
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('is-over')));
    drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) { $('skdImpFile').files = e.dataTransfer.files; reset(); } });
    const reset = () => {
      const f = $('skdImpFile').files?.[0];
      $('skdImpPicked').textContent = f ? f.name : '.xlsx, .xls or .ods';
      S.importStep = 0; $('skdImpArea').innerHTML = ''; showErr(''); busy(false, 'Read file');
    };
    $('skdImpFile').addEventListener('change', reset);
    $('skdImpArea').addEventListener('change', e => {
      if (e.target.classList.contains('skd-sheet-cb') && S.importStep === 2) { S.importStep = 1; $('skdImpPreview').innerHTML = ''; busy(false, 'Preview'); }
    });
    const form = sheets => {
      const fd = new FormData();
      fd.append('file', $('skdImpFile').files[0]);
      fd.append('password', $('skdImpPwd').value || '');
      if (sheets) fd.append('sheets', JSON.stringify(sheets));
      return fd;
    };
    const post = async (url, fd) => {
      try { const res = await fetch(url, { method: 'POST', body: fd }); const data = await res.json().catch(() => ({})); return res.ok && !data?.error ? data : { error: data?.error || 'Request failed' }; } catch (_) { return { error: 'Network error' }; }
    };
    const picked = () => [...document.querySelectorAll('.skd-sheet-cb:checked')].map(c => c.value);
    $('skdMain').addEventListener('click', async () => {
      if (!$('skdImpFile').files?.[0]) { showErr('Pick a file first.'); return; }
      showErr('');
      if (S.importStep === 0) {
        busy(true, 'Reading…');
        const d = await post('/api/school-kids/import-excel/sheets', form());
        if (d.error) { busy(false, 'Read file'); showErr(d.error); return; }
        const sheets = Array.isArray(d.sheets) ? d.sheets : [];
        if (!sheets.length) { busy(false, 'Read file'); showErr('No sheets found in this file.'); return; }
        $('skdImpArea').innerHTML = `<div class="pln-flabel">Sheets <small>· keep “Overall” on to match school names</small></div>
          <div class="skd-sheets">${sheets.map(s => `<label class="skd-sheet"><input type="checkbox" class="skd-sheet-cb" value="${esc(s)}" checked><span>${esc(s)}</span></label>`).join('')}</div>
          <div id="skdImpPreview"></div>`;
        S.importStep = 1; busy(false, 'Preview');
        return;
      }
      const sheets = picked();
      if (!sheets.length) { showErr('Pick at least one sheet.'); return; }
      if (S.importStep === 1) {
        busy(true, 'Checking…');
        const d = await post('/api/school-kids/import-excel/preview', form(sheets));
        if (d.error) { busy(false, 'Preview'); showErr(d.error); return; }
        const skipped = d.skipped_sheets || [];
        const rows = (d.preview || []).map(r => `<div class="skd-prow"><b>${esc(r.kid_name || '-')}</b><span>${esc(r.class_label || '-')} · ${esc(r.academic_year || '-')}</span><small>${esc(r.school_name || '')}</small><em class="emt-mono">${cur0(r.total_expense)}</em></div>`).join('');
        $('skdImpPreview').innerHTML = `<div class="emt-pay-info skd-pinfo">
            <div><span>Kids</span><b>${num(d.kid_count)}</b></div><div><span>Classes</span><b>${num(d.class_count)}</b></div><div><span>Expenses</span><b>${num(d.expense_count)}</b></div>
          </div>
          ${skipped.length ? `<p class="pln-hint is-warn">Skipped: ${esc(skipped.join(', '))}</p>` : ''}
          <div class="skd-prows">${rows || '<div class="skd-none">No rows found in these sheets.</div>'}</div>`;
        S.importStep = 2;
        busy(!rows, `Import ${plural(num(d.expense_count), 'expense')}`);
        return;
      }
      busy(true, 'Importing…');
      const d = await post('/api/school-kids/import-excel', form(sheets));
      if (d.error) { busy(false, 'Import'); showErr(d.error); return; }
      await afterChange(`Imported ${plural(num(d.kids_added), 'new kid')}, ${plural(num(d.classes_added), 'class', 'classes')} and ${plural(num(d.expenses_imported), 'expense')}`);
    });
  }

  function renderSchoolKidsPage() { paint(); }

  const api_ = { buildSchoolModel, kidStats, classSummary, catOf, classRank, nextClassLabel, yearStart, yearLabel, academicYearOf, ageOf, initials, dateInYear, sortClassesDesc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.SchoolKidsUi = api_;
  Object.assign(root, { loadSchoolKids, renderSchoolKidsPage });
})(typeof window !== 'undefined' ? window : globalThis);
