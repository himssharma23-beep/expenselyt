// Habit Tracker (tab "habittracker"): daily yes / no habits. Green hero with today's count, compact cards with a
// progress ring and a month dot strip, and a detail view with year chips, month tiles and a tap-to-toggle calendar.
// Loaded before app.js. All habit UI state lives here; app.js only calls loadHabitTracker() from switchTab.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const COLORS = ['#1B5E3F', '#2F55B5', '#C27C0E', '#8E5BA8', '#B4533A', '#2F7A6B'];
  const PRESETS = ['Drink water', 'Workout', 'Reading', 'Walk 10k steps', 'No sugar', 'Meditate'];
  const STREAK_MONTHS_BACK = 12;

  const num = v => Number(v) || 0;
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function monthKey(year, month) { return `${year}-${String(month).padStart(2, '0')}`; }
  function parseKey(key) { const [y, m] = String(key).split('-').map(Number); return { year: y, month: m }; }
  function addMonthKey(key, n) {
    const { year, month } = parseKey(key);
    const d = new Date(year, month - 1 + n, 1);
    return monthKey(d.getFullYear(), d.getMonth() + 1);
  }
  function monthLabel(key, long) { const { year, month } = parseKey(key); return `${(long === false ? MON3 : MONL)[month - 1]} ${year}`; }
  function daysIn(key) { const { year, month } = parseKey(key); return new Date(year, month, 0).getDate(); }
  function pct(a, b) { return b ? Math.round((a / b) * 10000) / 100 : 0; }
  function pctText(a, b) { return b ? `${pct(a, b).toFixed(2)}%` : '—'; }
  function habitColor(h) { return COLORS[Math.abs(num(h?.id)) % COLORS.length]; }
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || 'H') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] || ''))).toUpperCase();
  }
  // One row per day of the month: { date, day, value (0/1), auto, future, isToday }. Missing rows use the default.
  function monthDays(key, entries, defaultValue, todayIso) {
    const map = {};
    (entries || []).forEach(e => { const d = String(e.entry_date || '').slice(0, 10); if (d) map[d] = e; });
    const out = [];
    for (let day = 1; day <= daysIn(key); day++) {
      const date = `${key}-${String(day).padStart(2, '0')}`;
      const row = map[date];
      out.push({ date, day, value: row ? (num(row.entry_value) ? 1 : 0) : (num(defaultValue) ? 1 : 0), auto: row ? !!row.is_auto : true, future: date > todayIso, isToday: date === todayIso });
    }
    return out;
  }
  // Done days count only days up to today, so a habit that starts as "done" does not count the rest of the month.
  function monthCount(days) {
    const list = days || [];
    const done = list.filter(d => !d.future && d.value === 1).length;
    return { done, total: list.length, past: list.filter(d => !d.future).length, edited: list.filter(d => !d.future && !d.auto).length };
  }
  // Longest run of done days (up to today) in the list.
  function bestRun(days) {
    let best = 0; let run = 0;
    (days || []).forEach(d => { if (!d.future && d.value === 1) { run++; best = Math.max(best, run); } else run = 0; });
    return best;
  }
  // Current streak ending today (or yesterday if today isn't marked yet). valueAt(date) → 1, 0 or null (unknown).
  // Returns { days, open } — open = the run reached a day we don't know yet, so more history may extend it.
  function currentStreak(valueAt, todayIso) {
    const d = new Date(`${todayIso}T00:00:00`);
    const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    if (valueAt(ymd(d)) !== 1) d.setDate(d.getDate() - 1);
    let count = 0;
    for (let i = 0; i < 4000; i++) {
      const v = valueAt(ymd(d));
      if (v == null) return { days: count, open: true };
      if (v !== 1) return { days: count, open: false };
      count++;
      d.setDate(d.getDate() - 1);
    }
    return { days: count, open: false };
  }
  // Monday-first grid: leading blanks then the days.
  function calendarCells(key, days) {
    const { year, month } = parseKey(key);
    const lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    return Array.from({ length: lead }, () => ({ blank: true })).concat(days || []);
  }
  function heroToday(trackers) {
    const active = (trackers || []).filter(t => t.is_active);
    return { active: active.length, done: active.filter(t => num(t.today_value) === 1).length, count: (trackers || []).length };
  }

  // ── state + data ─────────────────────────────────────────────────────────
  const nowKey = () => today().slice(0, 7);
  const S = {
    loaded: false, loading: false, trackers: [], key: nowKey(), id: null,
    entries: {}, // `${id}:${yyyy-mm}` → entries
    streak: {}, // id → current streak (kept apart: fetchList replaces the tracker objects)
    detail: null, // { summary, yearSummary, years }
    year: null,
  };
  const findHabit = id => S.trackers.find(t => String(t.id) === String(id)) || null;

  async function getJson(url, opts) { try { return await api(url, opts); } catch (err) { return { error: err?.message || 'Request failed' }; } }

  async function fetchList() {
    const { year, month } = parseKey(S.key);
    const r = await getJson(`/api/habit-trackers?year=${year}&month=${month}`);
    if (r && !r.error) { S.trackers = r.trackers || []; return true; }
    if (typeof toast === 'function') toast(r?.error || 'Could not load habits', 'error');
    return false;
  }
  // today_value only comes back for the month being listed, so keep the current month's list for the hero and toggles.
  async function fetchTodayValues() {
    if (S.key === nowKey()) { S.todayList = S.trackers; return; }
    const { year, month } = parseKey(nowKey());
    const r = await getJson(`/api/habit-trackers?year=${year}&month=${month}`);
    if (r && !r.error) S.todayList = r.trackers || [];
  }
  async function entriesFor(id, key, force) {
    const k = `${id}:${key}`;
    if (!force && S.entries[k]) return S.entries[k];
    const { year, month } = parseKey(key);
    const r = await getJson(`/api/habit-trackers/${id}/entries?year=${year}&month=${month}`);
    if (r && !r.error) S.entries[k] = r.entries || [];
    return S.entries[k] || [];
  }
  function cachedDays(h, key) {
    const list = S.entries[`${h.id}:${key}`];
    return list ? monthDays(key, list, h.default_value, today()) : null;
  }
  // Days before the habit was created only count when they were really marked (e.g. imported), not default-filled.
  function valueAtFor(h) {
    const created = String(h.created_at || '').slice(0, 10);
    return date => {
      const days = cachedDays(h, date.slice(0, 7));
      if (!days) return created && date < created ? 0 : null;
      const d = days[Number(date.slice(8, 10)) - 1];
      if (!d) return null;
      return created && date < created && d.auto ? 0 : d.value;
    };
  }
  // Loads earlier months until the current streak is closed (or a year back).
  async function streakFor(h) {
    let s = currentStreak(valueAtFor(h), today());
    for (let back = 0; s.open && back <= STREAK_MONTHS_BACK; back++) {
      const key = addMonthKey(nowKey(), -back);
      if (cachedDays(h, key)) continue;
      await entriesFor(h.id, key);
      s = currentStreak(valueAtFor(h), today());
    }
    return s.days;
  }

  async function loadHabitTracker() {
    S.loading = true;
    if (!S.loaded) paint();
    const ok = await fetchList();
    S.loaded = ok || S.loaded;
    S.loading = false;
    if (S.id && !findHabit(S.id)) S.id = null;
    if (S.id) { await loadDetail(); return; }
    paint();
    await loadCards();
  }
  async function loadCards() {
    await fetchTodayValues();
    await Promise.all(S.trackers.map(async h => {
      await Promise.all([entriesFor(h.id, S.key), entriesFor(h.id, nowKey())]);
      S.streak[h.id] = await streakFor(h);
    }));
    if (!S.id) paint();
  }
  async function loadDetail() {
    const h = findHabit(S.id);
    if (!h) { S.id = null; paint(); return; }
    const { year, month } = parseKey(S.key);
    const [, yr, yrs] = await Promise.all([
      entriesFor(h.id, S.key, true),
      getJson(`/api/habit-trackers/${h.id}/year-summary?year=${year}`),
      getJson(`/api/habit-trackers/${h.id}/years`),
      entriesFor(h.id, nowKey()),
    ]);
    S.streak[h.id] = await streakFor(h);
    const years = Array.isArray(yrs?.years) ? yrs.years.slice() : [];
    if (yr?.summary && !years.some(y => num(y.year) === year)) years.push({ year, one_days: yr.summary.one_days, total_days: yr.summary.total_days, percent: yr.summary.percent });
    years.sort((a, b) => num(b.year) - num(a.year));
    S.detail = { yearSummary: yr?.summary || { months: [] }, years, month };
    paint();
  }
  async function openHabitTrackerDetail(id) {
    S.id = Number(id); S.detail = null;
    paint();
    await loadDetail();
  }

  // ── render ───────────────────────────────────────────────────────────────
  const ICON = {
    edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    pdf: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 12v6M9 15l3 3 3-3"/></svg>',
    sheet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
    warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  };

  function paint() {
    const main = document.getElementById('main');
    if (!main) return;
    let body;
    if (!S.loaded) body = `<div class="emt-empty">${S.loading ? 'Loading habits…' : 'Could not load habits.'}</div>`;
    else body = S.id ? detailHtml() : listHtml();
    main.innerHTML = `<div class="tab-content"><div class="emt-page hbt-page" id="hbtPage">${body}</div></div>`;
    bindPage();
  }

  function monthNav(dark) {
    const atNow = S.key >= nowKey();
    const cls = dark ? 'hbt-hnav' : 'hbt-calnav';
    return `<div class="${cls}">
      <button class="${dark ? '' : 'emt-icon'}" data-act="prev-month" aria-label="Previous month">${ICON.back}</button>
      <b>${esc(monthLabel(S.key))}</b>
      <button class="${dark ? '' : 'emt-icon'}" data-act="next-month" aria-label="Next month" ${atNow ? 'disabled' : ''}>${ICON.next}</button>
    </div>`;
  }

  function todayValue(h) {
    const t = (S.todayList || []).find(x => String(x.id) === String(h.id));
    const days = cachedDays(h, nowKey());
    if (days) return days[Number(today().slice(8, 10)) - 1]?.value || 0;
    return t ? num(t.today_value ?? t.default_value) : num(h.default_value);
  }

  function listHtml() {
    const list = S.trackers;
    const active = list.filter(t => t.is_active);
    const doneToday = active.filter(h => todayValue(h) === 1).length;
    const cards = list.map(h => {
      const color = habitColor(h);
      const days = cachedDays(h, S.key);
      const c = days ? monthCount(days) : { done: num(h.month_one_days), total: num(h.month_total_days) || daysIn(S.key) };
      const share = c.total ? c.done / c.total : 0;
      const done = todayValue(h) === 1;
      const dots = (days || monthDays(S.key, [], 0, '0000')).map(d => {
        const st = !days ? 'none' : d.future ? 'future' : d.value ? 'on' : 'off';
        const label = `${d.day} ${MON3[parseKey(S.key).month - 1]}: ${st === 'on' ? 'done' : st === 'future' ? 'upcoming' : st === 'off' ? 'not done' : 'loading'}`;
        return `<button class="hbt-dot is-${st}${d.isToday ? ' is-today' : ''}" data-act="dot" data-id="${h.id}" data-date="${d.date}" ${st === 'future' || st === 'none' ? 'disabled' : ''} title="${label}" aria-label="${esc(h.name)} ${label}"${st === 'on' ? ` style="background:${color}"` : ''}></button>`;
      }).join('');
      const best = days ? bestRun(days) : 0;
      return `<article class="hbt-card${h.is_active ? '' : ' is-off'}" style="--hc:${color}">
        <div class="hbt-card-top">
          <button class="hbt-open" data-act="open" data-id="${h.id}" aria-label="Open ${esc(h.name)}">
            <span class="hbt-ring" style="background:conic-gradient(${color} ${Math.round(share * 360)}deg,#EEF2F0 0)"><span class="emt-mono">${days || h.month_total_days ? Math.round(share * 100) + '%' : '—'}</span></span>
            <span class="hbt-name"><b>${esc(h.name)}</b><small>${esc(h.notes || (h.is_active ? 'Active' : 'Paused'))}${h.notes && !h.is_active ? ' · Paused' : ''}</small></span>
          </button>
          <button class="hbt-today${done ? ' is-done' : ''}" data-act="today" data-id="${h.id}" aria-pressed="${done}" title="${done ? 'Tap to undo today' : 'Tap when done today'}"><i>${done ? ICON.check : ''}</i>${done ? 'Done today' : 'Mark today'}</button>
        </div>
        <div class="hbt-dots" style="grid-template-columns:repeat(${daysIn(S.key)},minmax(0,1fr))">${dots}</div>
        <div class="hbt-card-foot">
          <span><b class="emt-mono">${c.done}</b> of ${c.total} days</span>
          <span>Streak <b class="emt-mono is-amb">${num(S.streak[h.id])}d</b> · best <b class="emt-mono">${best}d</b></span>
          <button class="emt-icon hbt-edit" data-act="edit" data-id="${h.id}" title="Edit habit" aria-label="Edit ${esc(h.name)}">${ICON.edit}</button>
        </div>
      </article>`;
    }).join('');
    return `<section class="emt-hero hbt-hero">
        <div class="hbt-htitle"><small>HABITS · TODAY</small><h1 class="emt-mono">${doneToday} / ${active.length} done</h1><span>${plural(active.length, 'active habit')} · tap a card’s button when you finish</span></div>
        ${monthNav(true)}
        <div class="emt-hero-actions">
          <button class="emt-hbtn" data-act="pdf-overview" ${list.length ? '' : 'disabled'}>${ICON.pdf}<span>PDF</span></button>
          <button class="emt-hbtn is-main" data-act="add">+ Habit</button>
        </div>
      </section>
      <div class="hbt-grid">${cards}
        <button class="hbt-card hbt-add" data-act="add"><b>+</b><small>Workout, reading, 8 glasses of water…</small></button>
      </div>`;
  }

  function detailHtml() {
    const h = findHabit(S.id);
    if (!h) return '';
    const color = habitColor(h);
    const days = cachedDays(h, S.key);
    const d = S.detail;
    const { year, month } = parseKey(S.key);
    const c = days ? monthCount(days) : null;
    const ys = d?.yearSummary || {};
    const yearDone = num(ys.one_days); const yearTotal = num(ys.total_days);
    const doneToday = todayValue(h) === 1;
    const yearChips = (d?.years || []).map(y => {
      const on = num(y.year) === year;
      const w = Math.min(100, num(y.percent));
      return `<button class="hbt-ychip${on ? ' is-on' : ''}" data-act="year" data-year="${y.year}" aria-pressed="${on}">
        <span><b>${y.year}</b><b class="emt-mono">${num(y.percent).toFixed(2)}%</b></span>
        <small>${num(y.one_days)} / ${num(y.total_days)} days</small>
        <i><em style="width:${w}%;${on ? `background:${color}` : ''}"></em></i>
      </button>`;
    }).join('');
    const tiles = MON3.map((m, i) => {
      const key = monthKey(year, i + 1);
      const row = (ys.months || []).find(x => num(x.month) === i + 1);
      const fut = key > nowKey();
      const on = key === S.key;
      const p = row && !fut ? num(row.percent) : 0;
      return `<button class="hbt-tile${on ? ' is-on' : ''}" data-act="month" data-key="${key}" ${fut ? 'disabled' : ''} aria-pressed="${on}" title="${MONL[i]} ${year}${row && !fut ? `: ${num(row.one_days)}/${num(row.total_days)} days` : ''}">
        <small>${m}</small><span><em style="height:${p}%;background:${on ? color : p >= 60 ? '#3E8E63' : '#9FD5B0'}"></em></span><b class="emt-mono">${fut ? '' : row ? Math.round(p) + '%' : '—'}</b>
      </button>`;
    }).join('');
    const cells = days ? calendarCells(S.key, days).map(x => {
      if (x.blank) return '<span class="hbt-day is-blank"></span>';
      const st = x.future ? 'future' : x.value ? 'on' : 'off';
      return `<button class="hbt-day is-${st}${x.isToday ? ' is-today' : ''}" data-act="day" data-date="${x.date}" ${x.future ? 'disabled' : ''} aria-pressed="${!!x.value && !x.future}" aria-label="Day ${x.day}: ${st === 'on' ? 'done' : st === 'future' ? 'upcoming' : 'not done'}"${st === 'on' ? ` style="background:${color};border-color:${color}"` : ''}>
        <b>${x.day}</b><i>${st === 'on' ? ICON.check : st === 'off' ? '·' : ''}</i>
      </button>`;
    }).join('') : '';
    const kpis = [
      ['THIS MONTH', c ? `${c.done} / ${c.total}` : '…', c ? pctText(c.done, c.total) : ''],
      [`YEAR ${year}`, d ? `${yearDone} / ${yearTotal}` : '…', d ? pctText(yearDone, yearTotal) : '', 'is-gold'],
      ['CURRENT STREAK', plural(num(S.streak[h.id]), 'day'), doneToday ? 'including today' : 'up to yesterday'],
      ['BEST STREAK', plural(days ? bestRun(days) : 0, 'day'), `in ${MON3[month - 1]} ${year}`],
    ].map(k => `<div class="hbt-kpi"><small>${k[0]}</small><b class="emt-mono ${k[3] || ''}">${k[1]}</b><span>${k[2]}</span></div>`).join('');
    const pastOff = days ? days.filter(x => !x.future && !x.value).length : 0;
    const pastOn = days ? days.filter(x => !x.future && x.value).length : 0;
    return `<section class="emt-hero hbt-dhero">
        <div class="emt-hero-top">
          <div class="hbt-dtitle">
            <button class="hbt-back" data-act="back" aria-label="Back to habits">${ICON.back}</button>
            <div class="emt-hero-title"><h1>${esc(h.name)}${h.is_active ? '' : ' <em class="hbt-pill">PAUSED</em>'}</h1><span>Days start as ${num(h.default_value)}${h.notes ? ' · ' + esc(h.notes) : ''}</span></div>
          </div>
          <div class="emt-hero-actions">
            <button class="emt-hbtn" data-act="pdf-month">${ICON.pdf}<span>PDF</span></button>
            <button class="emt-hbtn" data-act="import">${ICON.sheet}<span>Import Excel</span></button>
            <button class="emt-hbtn is-main" data-act="edit" data-id="${h.id}">${ICON.edit}<span>Edit</span></button>
          </div>
        </div>
        ${yearChips ? `<div class="hbt-ychips">${yearChips}</div>` : ''}
        <div class="hbt-kpis">${kpis}</div>
      </section>
      <section class="hbt-panel">
        <div class="hbt-panel-head"><b>${year} by month</b><small>Tap a month to open it</small></div>
        <div class="hbt-tiles">${tiles}</div>
      </section>
      <section class="hbt-panel hbt-calcard">
        <div class="hbt-calhead">
          ${monthNav(false)}
          <small class="hbt-msum">${c ? `${c.done} of ${c.total} days · ${pctText(c.done, c.total)}${c.edited ? ` · ${plural(c.edited, 'day')} changed` : ''}` : 'Loading…'}</small>
          <div class="hbt-calacts">
            <button class="btn btn-g btn-sm" data-act="all-done" ${pastOff ? '' : 'disabled'}>Mark all done</button>
            <button class="btn btn-g btn-sm" data-act="clear" ${pastOn ? '' : 'disabled'}>Clear</button>
          </div>
        </div>
        ${days ? `<div class="hbt-cal">${DOW.map(w => `<span class="hbt-dow">${w}</span>`).join('')}${cells}</div>
        <p class="hbt-calhint">Tap a day to switch between done (1) and not done (0).</p>` : '<div class="skd-none">Loading days…</div>'}
      </section>`;
  }

  function bindPage() {
    const page = document.getElementById('hbtPage');
    if (page) page.addEventListener('click', onClick);
  }

  function onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const id = Number(btn.dataset.id) || null;
    switch (act) {
      case 'back': S.id = null; S.detail = null; paint(); loadCards(); break;
      case 'open': openHabitTrackerDetail(id); break;
      case 'add': openHabitModal(null); break;
      case 'edit': openHabitModal(id); break;
      case 'today': { const h = findHabit(id); if (h) setDay(h, today(), todayValue(h) ? 0 : 1, true); break; }
      case 'dot': { const h = findHabit(id); const days = h && cachedDays(h, S.key); const x = days?.find(y => y.date === btn.dataset.date); if (x && !x.future) setDay(h, x.date, x.value ? 0 : 1); break; }
      case 'day': { const h = findHabit(S.id); const days = h && cachedDays(h, S.key); const x = days?.find(y => y.date === btn.dataset.date); if (x && !x.future) setDay(h, x.date, x.value ? 0 : 1); break; }
      case 'prev-month': case 'next-month': {
        const k = addMonthKey(S.key, act === 'prev-month' ? -1 : 1);
        if (k > nowKey()) break;
        goMonth(k); break;
      }
      case 'month': goMonth(btn.dataset.key); break;
      case 'year': {
        const y = Number(btn.dataset.year);
        goMonth(y === parseKey(nowKey()).year ? nowKey() : monthKey(y, 12)); break;
      }
      case 'all-done': markMonth(1); break;
      case 'clear': confirmClear(); break;
      case 'import': openImportModal(); break;
      case 'pdf-overview': { const p = parseKey(S.key); if (typeof downloadHabitTrackersOverviewPdf === 'function') downloadHabitTrackersOverviewPdf(p.year, p.month); break; }
      case 'pdf-month': { const h = findHabit(S.id); const p = parseKey(S.key); if (h && typeof downloadHabitTrackerDetailPdf === 'function') downloadHabitTrackerDetailPdf(h.id, h.name, p.year, p.month); break; }
      default: break;
    }
  }

  async function goMonth(key) {
    S.key = key;
    paint();
    if (S.id) { await fetchList(); await loadDetail(); } else { await fetchList(); paint(); await loadCards(); }
  }

  // Optimistic: flip the cached day, repaint, then save. On failure put it back.
  async function setDay(h, date, value, announce) {
    const key = date.slice(0, 7);
    const k = `${h.id}:${key}`;
    const list = (S.entries[k] || []).slice();
    const prev = list.find(e => String(e.entry_date).slice(0, 10) === date);
    const next = list.filter(e => e !== prev).concat([{ entry_date: date, entry_value: value, is_auto: false }]);
    const before = S.entries[k];
    S.entries[k] = next;
    paint();
    const r = await getJson(`/api/habit-trackers/${h.id}/entries`, { method: 'POST', body: { date, entry_value: value, is_auto: false } });
    if (!r?.success) {
      S.entries[k] = before;
      paint();
      if (typeof toast === 'function') toast(r?.error || 'Could not update that day', 'error');
      return false;
    }
    if (announce && typeof toast === 'function') toast(value ? `${h.name} · done today ✓` : `${h.name} · today undone`, 'success');
    S.streak[h.id] = await streakFor(h);
    await refreshAfterDays();
    return true;
  }
  async function refreshAfterDays() {
    await fetchList();
    if (S.id) {
      const h = findHabit(S.id); const { year } = parseKey(S.key);
      if (h) {
        const [yr, yrs] = await Promise.all([getJson(`/api/habit-trackers/${h.id}/year-summary?year=${year}`), getJson(`/api/habit-trackers/${h.id}/years`)]);
        if (S.detail && yr?.summary) S.detail.yearSummary = yr.summary;
        if (S.detail && Array.isArray(yrs?.years) && yrs.years.length) S.detail.years = yrs.years.slice().sort((a, b) => num(b.year) - num(a.year));
        S.streak[h.id] = await streakFor(h);
      }
    } else await fetchTodayValues();
    paint();
  }

  async function markMonth(value) {
    const h = findHabit(S.id);
    const days = h && cachedDays(h, S.key);
    if (!days) return false;
    const todo = days.filter(x => !x.future && x.value !== value);
    if (!todo.length) return true;
    let failed = 0;
    for (const x of todo) {
      const r = await getJson(`/api/habit-trackers/${h.id}/entries`, { method: 'POST', body: { date: x.date, entry_value: value, is_auto: false } });
      if (!r?.success) failed++;
    }
    await entriesFor(h.id, S.key, true);
    if (S.key !== nowKey()) await entriesFor(h.id, nowKey(), true);
    await refreshAfterDays();
    if (typeof toast === 'function') {
      if (failed) toast(`${plural(failed, 'day')} could not be saved`, 'error');
      else toast(value ? `${plural(todo.length, 'day')} marked done` : `${monthLabel(S.key)} cleared`, 'success');
    }
    return !failed;
  }

  // ── pop-up shell ─────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const val = id => String($(id)?.value ?? '').trim();
  function openHbtModal({ icon, tone, title, sub, body, main, danger }) {
    root.__modalClassName = 'pln-modal skd-modal trk-modal hbt-modal';
    const head = `<span class="skd-mh"><span class="skd-mh-ic${tone ? ' is-' + tone : ''}"${tone && tone.startsWith('#') ? ` style="background:${tone}"` : ''}>${icon}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}
      <div class="emt-pay-actions skd-foot">
        <span class="skd-err" id="hbtErr"></span>
        <button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p${danger ? ' pln-danger' : ''}" type="button" id="hbtMain">${main}</button>
      </div>`);
  }
  function showErr(msg) { const el = $('hbtErr'); if (el) el.textContent = msg || ''; else if (msg && typeof toast === 'function') toast(msg, 'error'); }
  function busy(on, label) { const b = $('hbtMain'); if (!b) return; b.disabled = !!on; if (label) b.textContent = label; }
  function confirmBox({ title, sub, lines, main, onYes }) {
    openHbtModal({ icon: ICON.warn, tone: 'red', title, sub, body: `<div class="skd-confirm">${lines.map(l => `<p>${l}</p>`).join('')}</div>`, main, danger: true });
    $('hbtMain').addEventListener('click', async () => {
      busy(true);
      const ok = await onYes();
      if (ok === false) { busy(false); showErr('Could not finish. Try again.'); }
    });
  }

  // ── habit add / edit ─────────────────────────────────────────────────────
  function openHabitModal(id) {
    const h = id ? findHabit(id) : null;
    const def = h ? num(h.default_value) : 0;
    const opt = (v, label, sub) => `<button type="button" class="trk-opt${def === v ? ' is-on' : ''}" data-def="${v}" aria-pressed="${def === v}"><b>${label}</b><small>${sub}</small></button>`;
    openHbtModal({
      icon: h ? esc(initials(h.name)) : '+', tone: h ? habitColor(h) : '',
      title: h ? 'Edit habit' : 'Add habit', sub: h ? esc(h.name) : 'A simple daily yes / no',
      body: `<label class="pln-flabel" for="hbtName">Habit</label>
        <input class="fi" id="hbtName" value="${esc(h?.name || '')}" placeholder="e.g. Workout, Reading" maxlength="80">
        ${h ? '' : `<div class="pln-quick hbt-presets">${PRESETS.map(p => `<button type="button" class="pln-qchip" data-preset="${esc(p)}">${esc(p)}</button>`).join('')}</div>`}
        <span class="pln-flabel">Each day starts as</span>
        <div class="trk-choice" id="hbtDef">${opt(0, 'Not done (0)', 'Tap each day you do it')}${opt(1, 'Done (1)', 'Tap only the days you miss')}</div>
        <label class="pln-flabel" for="hbtNotes">Notes</label>
        <textarea class="fi" id="hbtNotes" rows="2" maxlength="500" placeholder="What counts as done?">${esc(h?.notes || '')}</textarea>
        <div class="hbt-sw">${`<label class="trk-sw"><input type="checkbox" id="hbtActive" ${!h || h.is_active ? 'checked' : ''}><i></i><span><b>Active</b><small>Paused habits keep their history but drop off today’s count</small></span></label>`}</div>
        ${h ? '<button type="button" class="skd-link is-red" id="hbtDel">Delete habit…</button>' : ''}`,
      main: h ? 'Save habit' : 'Add habit',
    });
    let chosen = def;
    document.querySelectorAll('#hbtDef [data-def]').forEach(b => b.addEventListener('click', () => {
      chosen = Number(b.dataset.def);
      document.querySelectorAll('#hbtDef [data-def]').forEach(x => { const on = Number(x.dataset.def) === chosen; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
    }));
    document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => { $('hbtName').value = b.dataset.preset; showErr(''); }));
    $('hbtDel')?.addEventListener('click', () => confirmDelete(h));
    const save = async () => {
      const body = { name: val('hbtName'), default_value: chosen, notes: val('hbtNotes'), is_active: !!$('hbtActive')?.checked };
      if (!body.name) { showErr('Name the habit'); $('hbtName')?.focus(); return; }
      busy(true, 'Saving…');
      const r = h ? await getJson(`/api/habit-trackers/${h.id}`, { method: 'PUT', body }) : await getJson('/api/habit-trackers', { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false, h ? 'Save habit' : 'Add habit'); showErr(r?.error || 'Could not save the habit'); return; }
      if (h && num(h.default_value) !== chosen) Object.keys(S.entries).forEach(k => { if (k.startsWith(`${h.id}:`)) delete S.entries[k]; });
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(h ? `Saved · ${body.name}` : `Habit added · ${body.name}`, 'success');
      await loadHabitTracker();
    };
    $('hbtMain').addEventListener('click', save);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(save);
    setTimeout(() => $('hbtName')?.focus(), 30);
  }

  function confirmDelete(h) {
    confirmBox({
      title: `Delete ${esc(h.name)}?`, sub: 'Habit', main: 'Delete',
      lines: [`Delete <b>${esc(h.name)}</b> and all its marked days?`, 'To keep the history, pause it instead.'],
      onYes: async () => {
        const r = await getJson(`/api/habit-trackers/${h.id}`, { method: 'DELETE' });
        if (!r?.success) return false;
        Object.keys(S.entries).forEach(k => { if (k.startsWith(`${h.id}:`)) delete S.entries[k]; });
        if (String(S.id) === String(h.id)) { S.id = null; S.detail = null; }
        if (typeof closeModal === 'function') closeModal();
        if (typeof toast === 'function') toast(`${h.name} deleted`, 'success');
        await loadHabitTracker();
        return true;
      },
    });
  }

  function confirmClear() {
    const h = findHabit(S.id);
    const days = h && cachedDays(h, S.key);
    const n = days ? days.filter(x => !x.future && x.value).length : 0;
    if (!n) return;
    confirmBox({
      title: `Clear ${esc(monthLabel(S.key))}?`, sub: esc(h.name), main: 'Clear days',
      lines: [`Set <b>${plural(n, 'done day')}</b> in ${esc(monthLabel(S.key))} back to not done (0)?`, 'You can tap any day to mark it again.'],
      onYes: async () => { if (typeof closeModal === 'function') closeModal(); return markMonth(0); },
    });
  }

  // ── Excel import ─────────────────────────────────────────────────────────
  function openImportModal() {
    const h = findHabit(S.id);
    if (!h) return;
    let step = 0;
    openHbtModal({
      icon: ICON.sheet, title: 'Import days', sub: esc(h.name),
      body: `<label class="skd-drop" id="hbtImpDrop">
          <input type="file" id="hbtImpFile" accept=".xlsx,.xls,.ods">
          <b>Drop the sheet here or <u>browse</u></b>
          <small id="hbtImpPicked">One column per month, 1 or 0 for each day (blank = 0)</small>
        </label>
        <div class="fg skd-g2">
          <label class="fl">Password <small>if any</small><input class="fi" type="password" id="hbtImpPass" placeholder="Leave blank if none" autocomplete="off"></label>
          <label class="fl">Year<input class="fi" type="number" id="hbtImpYear" value="${parseKey(S.key).year}" min="2000" max="2100"></label>
        </div>
        <p class="pln-hint">Imported days replace what’s already marked for the same dates.</p>
        <div id="hbtImpArea"></div>`,
      main: 'Preview',
    });
    const drop = $('hbtImpDrop');
    const hint = 'One column per month, 1 or 0 for each day (blank = 0)';
    const reset = () => { const f = $('hbtImpFile').files?.[0]; $('hbtImpPicked').textContent = f ? f.name : hint; step = 0; $('hbtImpArea').innerHTML = ''; showErr(''); busy(false, 'Preview'); };
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('is-over')));
    drop.addEventListener('drop', ev => { ev.preventDefault(); if (ev.dataTransfer?.files?.length) { $('hbtImpFile').files = ev.dataTransfer.files; reset(); } });
    $('hbtImpFile').addEventListener('change', reset);
    ['hbtImpPass', 'hbtImpYear'].forEach(i => $(i).addEventListener('input', () => { if (step) reset(); }));
    const form = () => { const fd = new FormData(); fd.append('file', $('hbtImpFile').files[0]); fd.append('password', $('hbtImpPass').value || ''); fd.append('year', val('hbtImpYear')); return fd; };
    const send = async url => {
      try { const res = await fetch(url, { method: 'POST', body: form() }); const data = await res.json().catch(() => ({})); return res.ok && !data?.error ? data : { error: data?.error || 'Request failed' }; } catch (_) { return { error: 'Network error' }; }
    };
    $('hbtMain').addEventListener('click', async () => {
      if (!$('hbtImpFile').files?.[0]) return showErr('Choose a file first.');
      showErr('');
      if (step === 0) {
        busy(true, 'Reading…');
        const d = await send('/api/habit-trackers/import-excel/preview');
        if (d.error) { busy(false, 'Preview'); return showErr(d.error); }
        const rows = (d.preview || []).map(r => `<div class="skd-prow"><b>${esc(r.label)}</b><span>${num(r.one_days)} / ${num(r.total_days)} days</span><small></small><em class="emt-mono">${num(r.percent).toFixed(2)}%</em></div>`).join('');
        $('hbtImpArea').innerHTML = `<div class="emt-pay-info skd-pinfo"><div><span>Sheet</span><b>${esc(d.sheet_name || 'Sheet 1')}</b></div><div><span>Days</span><b>${num(d.count)}</b></div></div>
          <div class="skd-prows">${rows || '<div class="skd-none">No days found.</div>'}</div>`;
        step = 1;
        busy(!num(d.count), `Import ${plural(num(d.count), 'day')}`);
        return;
      }
      busy(true, 'Importing…');
      const d = await send(`/api/habit-trackers/${h.id}/import-excel`);
      if (d.error) { busy(false, 'Import'); return showErr(d.error); }
      Object.keys(S.entries).forEach(k => { if (k.startsWith(`${h.id}:`)) delete S.entries[k]; });
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(`Imported ${plural(num(d.imported), 'day')}`, 'success');
      await loadHabitTracker();
    });
  }

  function renderHabitTrackerGrid() { S.id = null; if (!S.loaded) { loadHabitTracker(); return; } paint(); }

  const api_ = { monthKey, addMonthKey, monthLabel, daysIn, pct, pctText, habitColor, initials, monthDays, monthCount, bestRun, currentStreak, calendarCells, heroToday };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.HabitUi = api_;
  Object.assign(root, { loadHabitTracker, renderHabitTrackerGrid, openHabitTrackerDetail });
})(typeof window !== 'undefined' ? window : globalThis);
