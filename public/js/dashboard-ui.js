/* Dashboard page — compact redesign (dsh- prefix). Loaded before app.js.
 * Uses app.js / utils.js globals at call time: api, toast, showModal, closeModal, escHtml, fmtCur,
 * switchTab, canAccessTab, canAccessFeature, showExpenseForm, showExpenseScanModal,
 * startExpenseVoiceCapture, dashFilters, expFilters, _currentUser, PlannerUi, RecurringUi, AiLookupUi.
 * Data: GET /api/dashboard (main), then — without blocking — GET /api/planner/monthly,
 * GET /api/planner/preview (next month), GET /api/recurring and GET /api/ai/lookup/status.
 * Widget choice and the monthly budget are kept in localStorage, per user. */
(function (root) {
  'use strict';

  const M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WIDGETS = [
    ['kpi', 'Key numbers', 'Year total, typical month, friends'],
    ['chart', 'Monthly spending chart', 'Fair and extra by month'],
    ['insights', 'Insights', 'Auto notes about your spending'],
    ['split', 'Fair vs extra', 'Ring chart for the year'],
    ['due', 'Coming up', 'Card bills, planner, recurring'],
    ['friends', 'Live Split balance', 'Who owes whom'],
    ['top', 'Biggest expenses', 'Top items or categories this year'],
    ['recent', 'Activity', 'Recent and scheduled entries'],
    ['ai', 'Ask AI', 'Quick questions about your money'],
    ['goals', 'Monthly budget', 'Budget bar for this month'],
  ];
  const AI_SUGG = [
    ['This month?', 'How much did I spend this month?'],
    ['My extra spending', 'How much extra spending did I do this year?'],
    ['Who owes me?', 'Who owes me money in Live Split?'],
    ['Card dues', 'What are my credit card dues?'],
  ];
  const QUICK = [['Groceries', 0], ['Petrol', 0], ['Milk', 0], ['Eating out', 1], ['Shopping', 1]];
  const TOP_COLS = ['#1B5E3F', '#2F7A6B', '#C27C0E', '#2F55B5', '#6B3FB0', '#B42318', '#1DA851', '#F0A33C'];

  // ── pure helpers (exported for tests) ────────────────────────────────────
  const num = (v) => Number(v) || 0;
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  function e(v) { return typeof escHtml === 'function' ? escHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function money(n) { return typeof fmtCur === 'function' ? fmtCur(n) : '₹' + r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2 }); }
  function money0(n) { return money(Math.round(num(n))).replace(/[.,]00(?=\D*$)/, ''); }
  function curCode() { return (root.__currencyPrefs && root.__currencyPrefs.currencyCode) || 'INR'; }
  function curSym(code) {
    try {
      const p = new Intl.NumberFormat('en-IN', { style: 'currency', currency: code || 'INR' }).formatToParts(0).find((x) => x.type === 'currency');
      return p ? p.value : '₹';
    } catch (_e) { return '₹'; }
  }
  // Short amount: ₹1.23L / ₹1.2Cr for INR, $12.3k / $1.2M otherwise.
  function compact(n, code) {
    const c = code || curCode(), s = curSym(c), v = num(n), a = Math.abs(v), sign = v < 0 ? '−' : '';
    if (c === 'INR') {
      if (a >= 1e7) return `${sign}${s}${(a / 1e7).toFixed(2)}Cr`;
      if (a >= 1e5) return `${sign}${s}${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2)}L`;
    } else {
      if (a >= 1e6) return `${sign}${s}${(a / 1e6).toFixed(2)}M`;
      if (a >= 1e5) return `${sign}${s}${Math.round(a / 1e3)}k`;
    }
    if (a >= 1000) return `${sign}${s}${(a / 1000).toFixed(1)}k`;
    return `${sign}${s}${Math.round(a)}`;
  }
  function median(list) {
    const v = (list || []).map(num).filter((x) => x > 0).sort((a, b) => a - b);
    if (!v.length) return 0;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }
  function niceCeil(n) {
    const v = num(n);
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (const s of steps) if (v <= s * p) return s * p;
    return 10 * p;
  }
  function greeting(hour) { return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'; }
  function daysIn(y, m) { return new Date(y, m + 1, 0).getDate(); }

  // Twelve-month arrays from the API rows. When there is no type split, everything counts as fair.
  function months(data) {
    const fair = Array(12).fill(0), extra = Array(12).fill(0), total = Array(12).fill(0);
    (data?.monthlyTotals || []).forEach((m) => { const i = parseInt(m.month, 10) - 1; if (i >= 0 && i < 12) total[i] = num(m.total); });
    (data?.monthlyByType || []).forEach((m) => {
      const i = parseInt(m.month, 10) - 1;
      if (i < 0 || i > 11) return;
      if (m.is_extra) extra[i] += num(m.total); else fair[i] += num(m.total);
    });
    if (fair.every((v) => !v) && extra.every((v) => !v)) total.forEach((v, i) => { fair[i] = v; });
    const tot = fair.map((v, i) => Math.max(total[i], v + extra[i]));
    return { fair, extra, tot };
  }

  // Everything the page shows, from the API response and the date the server sent.
  function buildModel(data, opts) {
    opts = opts || {};
    const today = String(data?.today || opts.today || (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
    const ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7)) - 1, td = Number(today.slice(8, 10));
    const year = Number(data?.selectedYear || opts.year || ty);
    const mo = months(data);
    const isCur = year === ty;
    const upto = isCur ? tm + 1 : 12;
    const typical = median(mo.tot.slice(0, upto));
    const yearTotal = num(data?.yearTotal?.total);
    const yearExtra = mo.extra.reduce((s, v) => s + v, 0);
    const monthsSeen = isCur ? tm + 1 : Math.max(1, mo.tot.filter((v) => v > 0).length);
    const monthTotal = num(data?.monthTotal?.total);
    const prev = num(data?.prevMonthTotal?.total);
    const dim = daysIn(ty, tm);
    const avg = td ? monthTotal / td : 0;
    const mbt = data?.monthByType || {};
    let mFair = num(mbt.fair), mExtra = num(mbt.extra);
    if (!mFair && !mExtra) mFair = monthTotal;
    return {
      today, ty, tm, td, dim, year, isCur, mo, typical, yearTotal, yearExtra,
      yearCount: Number(data?.yearTotal?.count || 0), avgMonth: yearTotal / monthsSeen,
      monthTotal, monthCount: Number(data?.monthTotal?.count || 0), prev, prevMonth: (tm + 11) % 12,
      delta: prev > 0 ? ((monthTotal - prev) / prev) * 100 : null,
      avg, proj: avg * dim, mFair, mExtra,
      owed: num(data?.totalOwed), owe: num(data?.totalOwe),
      owedCount: Number(data?.owedCount || 0), oweCount: Number(data?.oweCount || 0),
    };
  }

  // Bar heights for the chart. clip = "typical scale": the axis stops at about twice a typical month.
  function chartBars(m, mode, clip, sel) {
    const val = (i) => (mode === 'fair' ? m.mo.fair[i] : mode === 'extra' ? m.mo.extra[i] : m.mo.tot[i]);
    const vals = m.mo.tot.map((_, i) => val(i));
    const peak = Math.max(0, ...vals);
    const typical = mode === 'both' ? m.typical : median(vals.slice(0, m.isCur ? m.tm + 1 : 12));
    const cap = clip && typical > 0 ? niceCeil(typical * 2) : niceCeil(peak || 1);
    return vals.map((v, i) => {
      const cut = v > cap;
      const f = mode === 'extra' ? 0 : m.mo.fair[i], x = mode === 'fair' ? 0 : m.mo.extra[i];
      return { i, v, cut, fair: f, extra: x, h: v > 0 ? Math.max(2, (Math.min(v, cap) / cap) * 100) : 0, label: (i === sel || cut || (v > 0 && v === peak)) ? compact(v) : '' };
    });
  }

  function insights(m, coming, budget) {
    const out = [];
    const t = m.mo.tot, active = t.filter((v) => v > 0).length;
    if (m.yearTotal > 0 && active >= 3) {
      const top = t.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 2);
      const share = Math.round(((top[0][0] + top[1][0]) / m.yearTotal) * 100);
      if (share >= 40) out.push({ i: '📌', tone: 'g', t: `${MF[top[0][1]]} and ${MF[top[1][1]]} make up ${share}% of ${m.year}'s spending.` });
    }
    if (m.delta !== null) {
      const d = Math.abs(m.delta).toFixed(0);
      if (m.delta <= 0) out.push({ i: '📉', tone: 'g', t: `${MF[m.tm]} so far is ${d}% below ${MF[m.prevMonth]} (${compact(m.prev)}).` });
      else out.push({ i: '📈', tone: 'a', t: `${MF[m.tm]} is already ${d}% above ${MF[m.prevMonth]} (${compact(m.prev)}).` });
    }
    const ex = m.mo.extra, exMax = Math.max(0, ...ex);
    if (exMax > 0) out.push({ i: '⚠️', tone: 'a', t: `${MF[ex.indexOf(exMax)]} had the most extra spending: ${compact(exMax)}.` });
    if (budget > 0 && m.monthTotal > budget) out.push({ i: '🎯', tone: 'r', t: `You are ${money0(m.monthTotal - budget)} over this month's budget.` });
    if (coming && coming.cards > 0 && coming.cards > m.owed) out.push({ i: '💳', tone: 'r', t: `Card bills of ${money0(coming.cards)} are due — more than friends owe you.` });
    if (!out.length && m.yearTotal > 0) out.push({ i: '✦', tone: 'g', t: `Extra spending is ${((m.yearExtra / m.yearTotal) * 100).toFixed(1)}% of ${m.year}.` });
    return out.slice(0, 4);
  }

  // Coming-up rows from the planner (this month), the planner preview (next month) and recurring entries.
  function comingModel(monthly, preview, recurring, todayIso) {
    const PU = root.PlannerUi, RU = root.RecurringUi;
    const ym = String(todayIso).slice(0, 7);
    const rows = [];
    let cards = 0;
    if (monthly && PU) {
      const mdl = PU.buildModel(monthly, false, ym, {});
      const cardItems = mdl.unpaid.filter((i) => i.type === 'card');
      cards = r2(cardItems.reduce((s, i) => s + i.left, 0));
      const rest = r2(mdl.remaining - cards);
      if (cardItems.length) rows.push({ k: 'card', i: '💳', l: 'Credit card bills', s: `${cardItems.length} card${cardItems.length === 1 ? '' : 's'} · due this month`, v: cards, tab: 'creditcards', tone: 'r' });
      rows.push({ k: 'plan', i: '📅', l: `Left to pay in ${MF[Number(ym.slice(5, 7)) - 1]}`, s: mdl.accounts.length ? `Planner · after this ${money0(mdl.after)} stays` : 'Planner', v: rest, tab: 'planner', tone: 'a' });
    }
    if (Array.isArray(recurring) && RU) {
      let best = null;
      recurring.filter((r) => r.is_active).forEach((r) => {
        const d = RU.nextDates(r, ym, 2).find((x) => x > todayIso);
        if (d && (!best || d < best.d)) best = { r, d };
      });
      if (best) rows.push({ k: 'rec', i: '🔁', l: best.r.description || 'Recurring', s: `Recurring · ${RU.freqLabel(best.r.interval_months)} · ${Number(best.d.slice(8, 10))} ${M3[Number(best.d.slice(5, 7)) - 1]}`, v: num(best.r.amount), tab: 'recurring', tone: 'b' });
    }
    if (preview && PU) {
      const nm = PU.shiftMonth(ym, 1);
      const pm = PU.buildModel(preview, true, nm, {});
      rows.push({ k: 'next', i: '→', l: `${MF[Number(nm.slice(5, 7)) - 1]} planned dues`, s: 'Planner preview', v: pm.totalDue, tab: 'planner', tone: 'g' });
    }
    return { rows, cards };
  }

  function budgetModel(monthTotal, budget, m) {
    if (!(budget > 0)) return null;
    const pct = (monthTotal / budget) * 100;
    const left = budget - monthTotal, daysLeft = Math.max(0, m.dim - m.td);
    return {
      pct, w: Math.min(100, pct), tone: pct > 100 ? 'r' : pct > 85 ? 'a' : 'g',
      line: `${money0(monthTotal)} of ${money0(budget)}`,
      sub: left < 0 ? `${money0(-left)} over budget` : `${money0(left)} left for ${daysLeft || 'the last'} day${daysLeft === 1 ? '' : 's'}`,
    };
  }

  // ── state ────────────────────────────────────────────────────────────────
  const S = { data: null, m: null, mode: 'both', clip: false, sel: null, group: 'item', act: 'recent', coming: null, comingErr: false, ai: null, aiStatus: null, aiBusy: false, aiQ: '', f: {} };
  const userKey = (k) => `em.dash.${k}.${(root._currentUser && root._currentUser.id) || 'me'}`;
  function store(k, v) { try { if (v === undefined) return JSON.parse(root.localStorage.getItem(userKey(k)) || 'null'); root.localStorage.setItem(userKey(k), JSON.stringify(v)); } catch (_e) { return null; } return v; }
  function widgets() { const w = store('widgets') || {}; const out = {}; WIDGETS.forEach(([k]) => { out[k] = w[k] !== false; }); return out; }
  function budget() { return num(store('budget')); }
  const can = (tab) => (typeof canAccessTab === 'function' ? canAccessTab(tab) : true);
  const canF = (k) => (typeof canAccessFeature === 'function' ? canAccessFeature(k) : true);
  const go = (tab) => { if (typeof switchTab === 'function' && can(tab)) switchTab(tab); };

  // ── render ───────────────────────────────────────────────────────────────
  function seg(list, cur, attr) {
    return `<div class="dsh-seg" role="group">${list.map(([k, l]) => `<button type="button" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}" data-a="${attr}:${k}">${e(l)}</button>`).join('')}</div>`;
  }

  function heroHtml(m, years) {
    const u = root._currentUser || {};
    const first = String(u.display_name || '').trim().split(/\s+/)[0] || 'there';
    const now = new Date(m.ty, m.tm, m.td);
    const fairW = m.monthTotal > 0 ? (m.mFair / m.monthTotal) * 100 : 0, extraW = m.monthTotal > 0 ? (m.mExtra / m.monthTotal) * 100 : 0;
    const dl = m.delta;
    const qa = [
      ['add', '+', 'Add expense', true, 'gold'],
      ['voice', '🎙', 'Voice', true, ''],
      ['scan', '⌗', 'Scan bill', canF('expense_scan'), ''],
      ['split', '⇄', 'Split', can('livesplit'), ''],
      ['askai', '✦', 'Ask AI', can('ailookup'), ''],
    ].filter((q) => q[3]);
    return `<section class="dsh-hero">
      <div class="dsh-hero-top">
        <div class="dsh-hello"><span>${DAYS[now.getDay()]}, ${m.td} ${MF[m.tm]} ${m.ty}</span><h2>${e(greeting(new Date().getHours()))}, ${e(first)}</h2></div>
        <label class="dsh-year">Year<select aria-label="Year" data-a="year">${years.map((y) => `<option value="${e(y)}"${String(y) === String(m.year) ? ' selected' : ''}>${e(y)}</option>`).join('')}</select></label>
        <button type="button" class="dsh-hbtn" data-a="custom">Customise</button>
      </div>
      <div class="dsh-hero-mid">
        <div class="dsh-spent"><span class="dsh-cap">SPENT IN ${MF[m.tm].toUpperCase()}</span><b class="dsh-mono">${e(money(m.monthTotal))}</b>
          <span class="dsh-hsub">${dl === null ? '' : `<span class="dsh-delta ${dl <= 0 ? 'is-down' : 'is-up'}">${dl <= 0 ? '↓' : '↑'} ${Math.abs(dl).toFixed(1)}% vs ${M3[m.prevMonth]}</span>`}${m.monthCount} expense${m.monthCount === 1 ? '' : 's'} this month</span></div>
        <div class="dsh-pace"><span class="dsh-pace-l"><span>Day ${m.td} of ${m.dim} · ${e(money0(m.avg))}/day</span><span>on track for ≈ ${e(compact(m.proj))}</span></span>
          <span class="dsh-pace-bar"><span style="width:${fairW}%"></span><span class="is-x" style="width:${extraW}%"></span></span>
          <span class="dsh-pace-k"><span>● Fair ${e(compact(m.mFair))}</span><span class="is-x">● Extra ${e(compact(m.mExtra))}</span></span></div>
      </div>
      <div class="dsh-qas">${qa.map(([k, i, l, , g]) => `<button type="button" class="dsh-qa" data-a="qa:${k}"><span class="dsh-qa-i${g ? ' is-gold' : ''}">${i}</span>${l}</button>`).join('')}</div>
    </section>`;
  }

  function kpiHtml(m) {
    const k = [
      ['year', 'THIS YEAR', 'Σ', money(m.yearTotal), `${m.yearCount.toLocaleString('en-IN')} expenses · ${compact(m.avgMonth)}/month avg`, 'g', ''],
      ['typical', 'TYPICAL MONTH', '~', money0(m.typical), 'median month · ignores spikes', 'b', ''],
      ['owed', 'YOU ARE OWED', '↓', money(m.owed), `${m.owedCount} Live Split friend${m.owedCount === 1 ? '' : 's'}`, 'g', 'is-g'],
      ['owe', 'YOU OWE', '↑', money(m.owe), `${m.oweCount} Live Split friend${m.oweCount === 1 ? '' : 's'}`, 'r', 'is-r'],
    ];
    return `<div class="dsh-k4">${k.map(([key, l, i, v, s, tone, vc]) => `<button type="button" class="dsh-kpi is-${tone}" data-a="kpi:${key}"><span class="dsh-kpi-h"><span class="dsh-ti">${i}</span><span>${l}</span></span><span class="dsh-kv dsh-mono ${vc}">${e(v)}</span><span class="dsh-ks">${e(s)}</span></button>`).join('')}</div>`;
  }

  function chartHtml(m) {
    const bars = chartBars(m, S.mode, S.clip, S.sel);
    const si = S.sel, sv = m.mo.tot[si];
    const vs = m.typical > 0 ? Math.round(((sv - m.typical) / m.typical) * 100) : 0;
    return `<section class="dsh-card dsh-chart">
      <div class="dsh-ch"><h3>Monthly spending · ${m.year}</h3>${seg([['both', 'All'], ['fair', 'Fair'], ['extra', 'Extra']], S.mode, 'mode')}
        <button type="button" class="dsh-tog${S.clip ? ' on' : ''}" aria-pressed="${S.clip}" data-a="clip" title="Stop the axis at about twice a typical month">${S.clip ? 'Typical scale ✓' : 'Typical scale'}</button></div>
      <div class="dsh-bars">${bars.map((b) => `<button type="button" class="dsh-bar${b.i === si ? ' on' : ''}" aria-label="${MF[b.i]} ${e(money(b.v))}" aria-pressed="${b.i === si}" data-a="sel:${b.i}">
        <span class="dsh-bar-c"><span class="dsh-bl dsh-mono${b.cut ? ' is-cut' : ''}">${e(b.label)}</span><span class="dsh-bt" style="height:${b.h}%">${b.cut ? '<i class="dsh-cut"></i>' : ''}<span class="is-x" style="flex:${b.extra}"></span><span style="flex:${b.fair}"></span></span></span>
        <span class="dsh-bm">${M3[b.i]}</span></button>`).join('')}</div>
      <div class="dsh-selp"><span class="dsh-selp-t"><span>${MF[si]} ${m.year}${m.isCur && si === m.tm ? ' · so far' : ''}</span><b class="dsh-mono">${e(money(sv))}</b></span>
        <span class="dsh-st"><span>Fair</span><b class="dsh-mono is-g">${e(compact(m.mo.fair[si]))}</b></span>
        <span class="dsh-st"><span>Extra</span><b class="dsh-mono is-a">${e(compact(m.mo.extra[si]))}</b></span>
        <span class="dsh-st"><span>vs typical</span><b class="dsh-mono ${sv > m.typical * 1.2 ? 'is-r' : 'is-g'}">${m.typical > 0 ? `${vs >= 0 ? '+' : '−'}${Math.abs(vs)}%` : '—'}</b></span>
        <button type="button" class="dsh-gbtn" data-a="openmonth">Open expenses</button></div>
    </section>`;
  }

  function insightsHtml(m) {
    const list = insights(m, S.coming, budget());
    return `<section class="dsh-card"><div class="dsh-ch"><span class="dsh-ti is-v">✦</span><h3>Insights</h3></div>
      ${list.length ? list.map((n) => `<div class="dsh-ins is-${n.tone}"><span>${n.i}</span><span>${e(n.t)}</span></div>`).join('') : '<div class="dsh-empty">Add a few expenses to see insights.</div>'}</section>`;
  }

  function splitHtml(m) {
    const tot = m.yearTotal || (m.yearExtra + m.mo.fair.reduce((s, v) => s + v, 0));
    const pct = tot > 0 ? (m.yearExtra / tot) * 100 : 0;
    return `<section class="dsh-card dsh-mix"><span class="dsh-ring" style="background:conic-gradient(#F0A33C 0 ${pct * 3.6}deg,#1B5E3F ${pct * 3.6}deg 360deg)"><span><b class="dsh-mono">${pct.toFixed(1)}%</b><small>extra</small></span></span>
      <span class="dsh-mix-r"><h3>Fair vs extra · ${m.year}</h3>
        <span class="dsh-lg"><i class="is-g"></i><span>Fair</span><b class="dsh-mono">${e(compact(tot - m.yearExtra))}</b></span>
        <span class="dsh-lg"><i class="is-a"></i><span>Extra</span><b class="dsh-mono">${e(compact(m.yearExtra))}</b></span>
        <small>Extra = spending you marked as avoidable</small></span></section>`;
  }

  function dueHtml() {
    const c = S.coming;
    let body;
    if (S.comingErr) body = '<div class="dsh-empty">Could not load the planner right now.</div>';
    else if (!c) body = '<div class="dsh-empty">Loading…</div>';
    else if (!c.rows.length) body = '<div class="dsh-empty">Nothing due. Add payments in the Planner.</div>';
    else body = c.rows.map((d) => `<button type="button" class="dsh-row" data-a="tab:${d.tab}"><span class="dsh-ri is-${d.tone}">${d.i}</span><span class="dsh-rt"><b>${e(d.l)}</b><small>${e(d.s)}</small></span><span class="dsh-mono dsh-rv">${e(money0(d.v))}</span></button>`).join('');
    return `<section class="dsh-card"><div class="dsh-ch"><h3>Coming up</h3><small>${c ? `${c.rows.length} item${c.rows.length === 1 ? '' : 's'}` : ''}</small></div>${body}</section>`;
  }

  function friendsHtml(m) {
    const net = m.owed - m.owe, tot = m.owed + m.owe;
    const neg = net < 0;
    return `<section class="dsh-card"><div class="dsh-ch"><h3>Live Split balance</h3><span class="dsh-pill ${neg ? 'is-r' : 'is-g'}">${tot ? (neg ? 'YOU OWE OVERALL' : 'OWED TO YOU') : 'ALL SETTLED'}</span></div>
      <b class="dsh-net dsh-mono ${neg ? 'is-r' : 'is-g'}">${neg ? '−' : tot ? '+' : ''}${e(money(Math.abs(net)))}</b>
      <span class="dsh-fbar"><span style="width:${tot ? (m.owed / tot) * 100 : 50}%"></span><span class="is-r"></span></span>
      <div class="dsh-f2"><div class="is-g"><span>You are owed · ${m.owedCount}</span><b class="dsh-mono">${e(money(m.owed))}</b></div><div class="is-r"><span>You owe · ${m.oweCount}</span><b class="dsh-mono">${e(money(m.owe))}</b></div></div>
      ${can('livesplit') ? '<button type="button" class="dsh-gbtn dsh-wide" data-a="tab:livesplit">Open Live Split</button>' : ''}</section>`;
  }

  function topHtml(m) {
    const byCat = S.group === 'category';
    const list = byCat ? (S.data.topCategories || []).map((x) => [x.category, x.total]) : (S.data.topItems || []).map((x) => [x.item_name, x.total]);
    const rows = list.slice(0, 6), max = Math.max(1, ...rows.map((r) => num(r[1])));
    return `<section class="dsh-card"><div class="dsh-ch"><h3>Biggest expenses</h3><button type="button" class="dsh-tog dsh-sm${byCat ? ' on' : ''}" aria-pressed="${byCat}" data-a="group">By category</button></div>
      ${rows.length ? rows.map((r, i) => `<div class="dsh-top"><span><span>${e(r[0])}</span><b class="dsh-mono">${e(compact(r[1]))}</b></span><span class="dsh-tb"><span style="width:${(num(r[1]) / max) * 100}%;background:${TOP_COLS[i]}"></span></span></div>`).join('') : `<div class="dsh-empty">No expenses for ${m.year}</div>`}</section>`;
  }

  function dmy(iso) { const d = String(iso || '').slice(0, 10); return { d: Number(d.slice(8, 10)) || '', mo: M3[Number(d.slice(5, 7)) - 1] ? M3[Number(d.slice(5, 7)) - 1].toUpperCase() : '' }; }
  function activityHtml(m) {
    const up = S.act === 'up';
    const list = up ? (S.data.upcomingExpenses || []).slice(0, 5) : (S.data.recentExpenses || []).slice(0, 5);
    const n = Number(S.data.upcomingCount || 0);
    const rows = list.map((r) => {
      const d = dmy(r.purchase_date), isToday = String(r.purchase_date).slice(0, 10) === m.today, ex = !!r.is_extra;
      const sub = [isToday ? 'Today' : '', r.category || '', up ? 'Scheduled' : ''].filter(Boolean).join(' · ');
      return `<div class="dsh-act"><span class="dsh-dt${isToday ? ' on' : up ? ' is-b' : ''}"><b class="dsh-mono">${d.d}</b><small>${d.mo}</small></span><span class="dsh-rt"><b>${e(r.item_name)}</b><small>${e(sub)}</small></span><span class="dsh-pill ${ex ? 'is-a' : 'is-g'}">${ex ? 'EXTRA' : 'FAIR'}</span><span class="dsh-mono dsh-rv">${e(money(r.amount))}</span></div>`;
    }).join('');
    return `<section class="dsh-card"><div class="dsh-ch"><h3>Activity</h3>${seg([['recent', 'Recent'], ['up', `Scheduled${n ? ' ' + n : ''}`]], S.act, 'act')}</div>
      ${up && n ? '<div class="dsh-note">Future-dated entries live here, so they no longer push today\'s spending out of “Recent”.</div>' : ''}
      ${rows || `<div class="dsh-empty">${up ? 'No future-dated expenses.' : 'No expenses yet.'}</div>`}
      <button type="button" class="dsh-gbtn dsh-wide" data-a="tab:expenses">See all expenses</button></section>`;
  }

  function aiHtml() {
    const AU = root.AiLookupUi;
    const info = AU && S.aiStatus ? AU.planInfo(S.aiStatus) : null;
    const a = S.ai;
    return `<section class="dsh-card"><div class="dsh-ch"><span class="dsh-ti is-d">✦</span><h3>Ask AI</h3><small>${info ? e(info.chip) : ''}</small></div>
      <form class="dsh-ask" data-f="ask"><input type="text" id="dshAiQ" aria-label="Ask about your money" placeholder="Ask about your money…" value="${e(S.aiQ)}"><button type="submit" class="dsh-btn"${S.aiBusy ? ' disabled' : ''}>${S.aiBusy ? '…' : 'Ask'}</button></form>
      <div class="dsh-chips">${AI_SUGG.map(([l], i) => `<button type="button" data-a="sugg:${i}">${e(l)}</button>`).join('')}</div>
      ${a ? `<div class="dsh-ans${a.err ? ' is-err' : ''}"><b>“${e(a.q)}”</b><span>${e(a.text)}</span><button type="button" data-a="tab:ailookup">Open AI Lookup →</button></div>` : ''}</section>`;
  }

  function budgetHtml(m) {
    const b = budgetModel(m.monthTotal, budget(), m);
    return `<section class="dsh-card"><div class="dsh-ch"><h3>Monthly budget</h3><button type="button" class="dsh-link" data-a="budget">${b ? 'Edit budget' : 'Set budget'}</button></div>
      ${b ? `<span class="dsh-bud-l"><span>${e(b.line)}</span><b class="dsh-mono is-${b.tone}">${Math.round(b.pct)}%</b></span><span class="dsh-tb dsh-tb8"><span class="is-${b.tone}" style="width:${b.w}%"></span></span><small class="dsh-bud-s">${e(b.sub)}</small>`
        : `<div class="dsh-empty">Set a monthly budget to see how ${MF[m.tm]} is going.</div>`}</section>`;
  }

  function render() {
    const main = document.getElementById('main');
    if (!main || !S.data) return;
    const m = S.m, w = widgets();
    const years = (S.data.years && S.data.years.length ? S.data.years : [String(m.year)]);
    const noData = !m.yearTotal && !(S.data.recentExpenses || []).length;
    const aiOn = w.ai && can('ailookup');
    const rightCol = [w.insights ? insightsHtml(m) : '', w.split && m.yearTotal > 0 ? splitHtml(m) : ''].join('');
    const g3 = [w.due ? dueHtml() : '', w.friends ? friendsHtml(m) : '', w.top ? topHtml(m) : ''].filter(Boolean);
    const g2 = [w.recent ? activityHtml(m) : '', (aiOn || w.goals) ? `<div class="dsh-col">${aiOn ? aiHtml() : ''}${w.goals ? budgetHtml(m) : ''}</div>` : ''].filter(Boolean);
    main.innerHTML = `<div class="tab-content dsh">
      ${heroHtml(m, years)}
      ${noData ? `<div class="dsh-card dsh-nodata"><b>No expenses in ${m.year} yet</b><span>Add an expense and the dashboard fills in.</span><button type="button" class="dsh-btn" data-a="qa:add">Add expense</button></div>` : `
      ${w.kpi ? kpiHtml(m) : ''}
      ${(w.chart || rightCol) ? `<div class="dsh-main2${w.chart && rightCol ? '' : ' is-one'}">${w.chart ? chartHtml(m) : ''}${rightCol ? `<div class="dsh-col">${rightCol}</div>` : ''}</div>` : ''}
      ${g3.length ? `<div class="dsh-g3 n${g3.length}">${g3.join('')}</div>` : ''}
      ${g2.length ? `<div class="dsh-g2 n${g2.length}">${g2.join('')}</div>` : ''}`}
    </div>`;
    bindPage(main.firstElementChild);
  }

  // ── actions ──────────────────────────────────────────────────────────────
  function bindPage(el) {
    if (!el) return;
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-a]');
      if (!b || b.tagName === 'SELECT') return;
      act(b.getAttribute('data-a'));
    });
    el.querySelector('[data-a="year"]')?.addEventListener('change', (ev) => {
      if (typeof dashFilters !== 'undefined') dashFilters.year = parseInt(ev.target.value, 10);
      loadDashboard();
    });
    el.querySelector('[data-f="ask"]')?.addEventListener('submit', (ev) => { ev.preventDefault(); ask(document.getElementById('dshAiQ')?.value); });
  }

  function act(a) {
    const [k, v] = String(a).split(':');
    if (k === 'mode') { S.mode = v; render(); }
    else if (k === 'clip') { S.clip = !S.clip; render(); }
    else if (k === 'sel') { S.sel = Number(v); render(); }
    else if (k === 'group') { S.group = S.group === 'item' ? 'category' : 'item'; render(); }
    else if (k === 'act') { S.act = v; render(); }
    else if (k === 'tab') go(v);
    else if (k === 'custom') openCustomise();
    else if (k === 'budget') openBudget();
    else if (k === 'sugg') ask(AI_SUGG[Number(v)][1]);
    else if (k === 'openmonth') {
      if (typeof expFilters !== 'undefined') { expFilters.year = S.m.year; expFilters.month = S.sel; expFilters.page = 1; }
      go('expenses');
    } else if (k === 'kpi') {
      if (v === 'year') { S.mode = 'both'; S.clip = false; render(); }
      else if (v === 'typical') { S.clip = !S.clip; render(); }
      else go('livesplit');
    } else if (k === 'qa') {
      if (v === 'add') openQuickAdd();
      else if (v === 'voice') startVoice();
      else if (v === 'scan' && typeof showExpenseScanModal === 'function') showExpenseScanModal();
      else if (v === 'split') go('livesplit');
      else if (v === 'askai') { const inp = document.getElementById('dshAiQ'); if (inp) { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); inp.focus(); } else go('ailookup'); }
    }
  }

  async function startVoice() {
    if (typeof showExpenseForm !== 'function') return;
    await showExpenseForm();
    if (typeof startExpenseVoiceCapture === 'function') setTimeout(() => startExpenseVoiceCapture('expense'), 60);
  }

  async function ask(text) {
    const q = String(text || '').trim();
    if (!q) { toast('Type a question first', 'warning'); return; }
    if (S.aiBusy) return;
    const AU = root.AiLookupUi;
    if (S.aiStatus && S.aiStatus.canAsk === false) { S.ai = { q, text: S.aiStatus.message || 'No AI lookups left today.', err: true }; render(); return; }
    S.aiBusy = true; S.aiQ = q; render();
    const mode = AU ? AU.pickMode('offline', S.aiStatus) : 'offline';
    const r = await api('/api/ai/lookup', { method: 'POST', body: { question: AU ? AU.rewriteQuestion(q) : q, history: [], mode } });
    S.aiBusy = false;
    if (r && r.ai_status) S.aiStatus = r.ai_status;
    S.ai = r && r.success && r.answer ? { q, text: AU ? AU.plainText(r.answer) : String(r.answer) } : { q, text: (r && r.error) || 'Could not get an answer right now.', err: true };
    S.aiQ = '';
    if (currentDash()) render();
  }

  const currentDash = () => (typeof currentTab === 'undefined' || currentTab === 'dashboard');

  // ── pop-ups ──────────────────────────────────────────────────────────────
  function modal(icon, title, sub, body, cta, onSubmit, width) {
    root.__modalClassName = `dsh-modal${width ? ' ' + width : ''}`;
    showModal(`<div class="dsh-mh"><span class="dsh-mi">${icon}</span><div><h2>${e(title)}</h2><p>${e(sub)}</p></div><button type="button" class="dsh-mx" aria-label="Close" data-m="close">✕</button></div>
      <div class="dsh-mb">${body}</div>
      <div class="dsh-mf"><span class="dsh-err" id="dshErr" role="alert"></span><div><button type="button" class="dsh-gbtn dsh-lg" data-m="close">Cancel</button><button type="button" class="dsh-btn dsh-lg" data-m="ok">${e(cta)}</button></div></div>`);
    const box = document.querySelector('#modalContent .modal-inner');
    box?.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-m]');
      if (!b) return;
      const k = b.getAttribute('data-m');
      if (k === 'close') closeModal();
      else if (k === 'ok') onSubmit(box);
      else if (onSubmit.onPick) onSubmit.onPick(k, b, box);
    });
    return box;
  }
  const errMsg = (t) => { const el = document.getElementById('dshErr'); if (el) el.textContent = t || ''; };

  function openQuickAdd() {
    S.f = { type: 0 };
    const today = (S.m && S.m.today) || (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date());
    const submit = async (box) => {
      const amount = num(box.querySelector('#dshAmt').value), item = box.querySelector('#dshItem').value.trim(), date = box.querySelector('#dshDate').value || today;
      if (!(amount > 0)) return errMsg('Enter an amount');
      if (!item) return errMsg('What was it for?');
      const okBtn = box.querySelector('[data-m="ok"]');
      okBtn.disabled = true;
      const r = await api('/api/expenses', { method: 'POST', body: { item_name: item, amount, purchase_date: date, is_extra: !!S.f.type } });
      okBtn.disabled = false;
      if (!r || !r.success) return errMsg((r && r.error) || 'Could not save');
      closeModal();
      toast(`${money(amount)} · ${item} added`, 'success');
      if (currentDash()) loadDashboard();
      else if (typeof currentTab !== 'undefined' && currentTab === 'expenses' && typeof loadExpenses === 'function') loadExpenses();
    };
    submit.onPick = (k, b, box) => {
      if (k.startsWith('quick')) {
        const [, i] = k.split('-');
        box.querySelector('#dshItem').value = QUICK[i][0];
        setType(box, QUICK[i][1]);
      } else if (k.startsWith('type')) setType(box, Number(k.split('-')[1]));
      else if (k === 'more') { closeModal(); if (typeof showExpenseForm === 'function') showExpenseForm(); }
    };
    const box = modal('+', 'Add expense', 'Shows on the dashboard straight away', `
      <label class="dsh-amt"><span class="dsh-mono">${e(curSym(curCode()))}</span><input id="dshAmt" class="dsh-mono" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" aria-label="Amount"></label>
      <label class="dsh-lbl">What was it?<input id="dshItem" class="dsh-inp" type="text" maxlength="120" placeholder="Groceries, petrol, school fees…"></label>
      <div class="dsh-chips">${QUICK.map(([l], i) => `<button type="button" data-m="quick-${i}">${e(l)}</button>`).join('')}</div>
      <div class="dsh-m2"><div class="dsh-lbl">Type<div class="dsh-seg dsh-seg2" id="dshType"><button type="button" data-m="type-0" class="on">Fair</button><button type="button" data-m="type-1">Extra</button></div></div>
        <label class="dsh-lbl">Date<input id="dshDate" class="dsh-inp" type="date" value="${e(today)}"></label></div>
      <button type="button" class="dsh-link" data-m="more">More options (bank, card, category, voice)…</button>`, 'Add expense', submit, 'is-480');
    setTimeout(() => box?.querySelector('#dshAmt')?.focus(), 30);
  }
  function setType(box, t) {
    S.f.type = t;
    box.querySelectorAll('#dshType button').forEach((b, i) => { b.classList.toggle('on', i === t); b.classList.toggle('is-x', i === 1 && t === 1); });
  }

  function openCustomise() {
    const w = widgets();
    const submit = () => { store('widgets', w); closeModal(); toast('Dashboard layout saved', 'success'); render(); };
    submit.onPick = (k, b) => {
      if (!k.startsWith('w-')) return;
      const key = k.slice(2);
      w[key] = !w[key];
      b.setAttribute('aria-checked', String(w[key]));
      b.closest('.dsh-wrow').classList.toggle('on', w[key]);
    };
    modal('⚙', 'Customise dashboard', 'Choose the cards you want to see', WIDGETS.map(([k, l, s]) => `<div class="dsh-wrow${w[k] ? ' on' : ''}"><span><b>${e(l)}</b><small>${e(s)}</small></span><button type="button" role="switch" class="dsh-sw" aria-checked="${w[k]}" aria-label="${e(l)}" data-m="w-${k}"><i></i></button></div>`).join(''), 'Done', submit, 'is-460');
  }

  function openBudget() {
    const cur = budget(), m = S.m;
    const hint = (box) => {
      const b = num(box.querySelector('#dshBud').value);
      box.querySelector('#dshBudHint').textContent = b > 0 ? `${MF[m.tm]} so far is ${Math.round((m.monthTotal / b) * 100)}% of ${money0(b)}.${m.typical ? ` A typical month (${money0(m.typical)}) is ${Math.round((m.typical / b) * 100)}%.` : ''}` : '';
    };
    const submit = (box) => {
      const b = num(box.querySelector('#dshBud').value);
      if (!(b > 0)) return errMsg('Enter a budget above 0');
      store('budget', b); closeModal(); toast(`Budget set to ${money0(b)}`, 'success'); render();
    };
    const presets = [m.typical, m.typical * 1.2, m.avgMonth].map((v) => niceCeil(v)).filter((v, i, a) => v > 1 && a.indexOf(v) === i).slice(0, 4);
    submit.onPick = (k, b, box) => { if (k.startsWith('p-')) { box.querySelector('#dshBud').value = k.slice(2); hint(box); } };
    const box = modal(e(curSym(curCode())), 'Monthly budget', 'Used for the budget bar', `
      <label class="dsh-lbl">Monthly budget<input id="dshBud" class="dsh-inp dsh-mono" type="number" min="0" step="1000" value="${cur || ''}"></label>
      ${presets.length ? `<div class="dsh-chips">${presets.map((p) => `<button type="button" data-m="p-${p}">${e(compact(p))}</button>`).join('')}</div>` : ''}
      <small class="dsh-hint" id="dshBudHint"></small>`, 'Save budget', submit, 'is-420');
    if (box) { box.querySelector('#dshBud').addEventListener('input', () => hint(box)); hint(box); }
  }

  // ── load ─────────────────────────────────────────────────────────────────
  async function loadComing(todayIso, token) {
    const ym = String(todayIso).slice(0, 7);
    const next = root.PlannerUi ? root.PlannerUi.shiftMonth(ym, 1) : ym;
    const want = (tab, p) => (can(tab) ? p : Promise.resolve(null));
    const [monthly, preview, rec] = await Promise.all([
      want('planner', api(`/api/planner/monthly?month=${ym}`)),
      want('planner', api(`/api/planner/preview?month=${next}`)),
      want('recurring', api('/api/recurring')),
    ].map((p) => p.catch(() => null)));
    if (token !== S.token) return;
    try {
      S.coming = comingModel(monthly && !monthly.error ? monthly : null, preview && !preview.error ? preview : null, rec && rec.entries, todayIso);
      S.comingErr = false;
    } catch (err) {
      console.warn('[dashboard] coming up', err);
      S.comingErr = true;
    }
    if (currentDash()) render();
  }

  async function loadDashboard() {
    const main = document.getElementById('main');
    const year = typeof dashFilters !== 'undefined' ? dashFilters.year : new Date().getFullYear();
    const token = (S.token = (S.token || 0) + 1);
    if (main && !S.data) main.innerHTML = '<div class="tab-content dsh"><div class="dsh-card dsh-empty">Loading dashboard…</div></div>';
    const data = await api(`/api/dashboard?year=${year}`);
    if (token !== S.token) return;
    if (!data || data.error) {
      if (main) main.innerHTML = `<div class="tab-content dsh"><div class="dsh-card dsh-nodata"><b>Could not load the dashboard</b><span>${e((data && data.error) || 'Check your connection and try again.')}</span><button type="button" class="dsh-btn" onclick="loadDashboard()">Try again</button></div></div>`;
      return;
    }
    const fix = (v) => (typeof repairMojibakeText === 'function' ? repairMojibakeText(String(v == null ? '' : v).trim()) : String(v == null ? '' : v).trim());
    ['topItems', 'recentExpenses', 'upcomingExpenses'].forEach((k) => { data[k] = (data[k] || []).map((x) => ({ ...x, item_name: fix(x.item_name) })); });
    data.topCategories = (data.topCategories || []).map((x) => ({ ...x, category: fix(x.category) }));
    const yearChanged = S.data && String(S.data.selectedYear) !== String(data.selectedYear);
    S.data = data;
    S.m = buildModel(data, { year });
    if (root.SidebarUi) root.SidebarUi.setBadges({ owe: S.m.oweCount || (S.m.owe > 0.5 ? 1 : 0) });
    if (S.sel === null || yearChanged) S.sel = S.m.isCur ? S.m.tm : Math.max(0, S.m.mo.tot.reduce((last, v, i) => (v > 0 ? i : last), 11));
    if (!(Number(data.upcomingCount) > 0) && S.act === 'up') S.act = 'recent';
    render();
    loadComing(S.m.today, token);
    if (can('ailookup') && !S.aiStatus) {
      api('/api/ai/lookup/status').then((st) => { if (st && st.success) { S.aiStatus = st; if (currentDash() && token === S.token) render(); } }).catch(() => {});
    }
  }

  const api_ = { compact, median, niceCeil, greeting, months, buildModel, chartBars, insights, comingModel, budgetModel, WIDGETS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.DashboardUi = Object.assign({}, api_, { openQuickAdd });
  Object.assign(root, { loadDashboard });
})(typeof window !== 'undefined' ? window : globalThis);
