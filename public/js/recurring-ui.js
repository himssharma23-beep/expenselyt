// Recurring (tab "recurring"): expenses and card spends that repeat every N months. Green hero with the monthly total,
// KPIs and a progress bar, a search + filter toolbar, compact rows with an on/off switch, and compact pop-ups
// (add / edit with a summary side panel, apply now, delete). Loaded before app.js; app.js calls loadRecurring() from switchTab.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DUE_CHIPS = [1, 5, 10, 15, 20, 28];
  const REPEATS = [[1, 'Monthly'], [2, '2 months'], [3, 'Quarterly'], [6, '6 months'], [12, 'Yearly']];
  const FILTERS = [['all', 'All'], ['due', 'Due this month'], ['expense', 'Expenses'], ['card', 'Card'], ['paused', 'Paused']];
  const REM_FREQ = [['once', 'Once'], ['daily', 'Daily'], ['weekly', 'Weekly']];

  const num = v => Number(v) || 0;
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const today = () => (typeof todayStr === 'function' ? todayStr() : localToday());
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const money = n => {
    const v = Math.round(num(n) * 100) / 100;
    const s = typeof fmtCur === 'function' ? fmtCur(v) : `₹${v.toLocaleString('en-IN')}`;
    return Number.isInteger(v) ? String(s).replace(/[.,]00(?=\D*$)/, '') : s;
  };

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function addMonthKey(key, n) {
    const [y, m] = String(key).split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function monthName(key, long) { const [y, m] = String(key).split('-').map(Number); return long ? `${MONL[m - 1]} ${y}` : MON3[m - 1]; }
  function intervalOf(e) { return Math.max(1, parseInt(e?.interval_months, 10) || 1); }
  function dueDayOf(e) { return Math.max(1, Math.min(28, parseInt(e?.due_day, 10) || 1)); }
  // Same rule as the server (db/postgres-ops.js recurringEntryAppliesToMonth).
  function appliesToMonth(e, month) {
    const interval = intervalOf(e);
    if (interval <= 1) return true;
    const start = e.start_month || month;
    if (month < start) return false;
    const [sy, sm] = start.split('-').map(Number);
    const [cy, cm] = month.split('-').map(Number);
    if (!sy || !sm || !cy || !cm) return true;
    const diff = (cy - sy) * 12 + (cm - sm);
    return diff >= 0 && diff % interval === 0;
  }
  function dueDateFor(month, day) {
    const [y, m] = String(month).split('-').map(Number);
    const max = new Date(y, m, 0).getDate();
    return `${month}-${String(Math.min(Math.max(1, Math.min(28, parseInt(day, 10) || 1)), max)).padStart(2, '0')}`;
  }
  function fmtDay(iso) { const [, m, d] = String(iso).split('-').map(Number); return `${d} ${MON3[m - 1]}`; }
  // First month after `month` (up to 2 years ahead) in which the entry is due.
  function nextDueMonth(e, month) {
    for (let i = 1; i <= 36; i++) { const k = addMonthKey(month, i); if (appliesToMonth(e, k)) return k; }
    return null;
  }
  function freqLabel(n) {
    const i = Math.max(1, parseInt(n, 10) || 1);
    const hit = REPEATS.find(r => r[0] === i);
    if (i === 1) return 'Monthly';
    return hit ? (i === 2 ? 'Every 2 months' : i === 6 ? 'Every 6 months' : hit[1]) : `Every ${i} months`;
  }
  function monthlyEquivalent(e) { return num(e?.amount) / intervalOf(e); }
  // { key, label }: paused · later (not due this month) · added · pending (due date passed, waiting) · due (later this month).
  function entryStatus(e, cur, todayIso) {
    if (!e.is_active) return { key: 'paused', label: 'Paused' };
    if (!appliesToMonth(e, cur)) { const n = nextDueMonth(e, cur); return { key: 'later', label: n ? `Next ${monthName(n)}` : 'Later' }; }
    if (e.last_applied === cur) return { key: 'added', label: 'Added ✓' };
    const due = dueDateFor(cur, e.due_day);
    if (due <= todayIso) return { key: 'pending', label: 'Pending' };
    return { key: 'due', label: `Due ${fmtDay(due)}` };
  }
  function sourceLabel(e) {
    if (e.type === 'cc_txn') {
      const name = [e.bank_name, e.card_name].filter(Boolean).join(' ') || 'Card';
      return e.last4 ? `${name} ••${e.last4}` : name;
    }
    const bank = [e.recurring_bank_name, e.recurring_account_name].filter(Boolean).join(' · ');
    return bank || 'Default bank';
  }
  // The next `count` dates the entry will be added on, from the current month on (skips a month already added).
  function nextDates(e, cur, count) {
    const out = [];
    const start = intervalOf(e) > 1 && e.start_month && e.start_month > cur ? e.start_month : cur;
    for (let i = 0, k = start; out.length < (count || 4) && i < 120; i++, k = addMonthKey(k, 1)) {
      if (!appliesToMonth(e, k)) continue;
      if (e.last_applied && e.last_applied >= k) continue;
      out.push(dueDateFor(k, e.due_day));
    }
    return out;
  }
  function heroStats(entries, cur, todayIso) {
    const active = (entries || []).filter(e => e.is_active);
    const thisMonth = active.filter(e => appliesToMonth(e, cur));
    const added = thisMonth.filter(e => e.last_applied === cur);
    const left = thisMonth.filter(e => e.last_applied !== cur);
    const pending = left.filter(e => dueDateFor(cur, e.due_day) <= todayIso);
    const perMonth = active.reduce((s, e) => s + monthlyEquivalent(e), 0);
    let next = null;
    active.forEach(e => {
      const d = nextDates(e, cur, 3).find(x => x > todayIso);
      if (d && (!next || d < next.date || (d === next.date && num(e.amount) > num(next.entry.amount)))) next = { date: d, entry: e };
    });
    const sources = {};
    active.forEach(e => { const k = sourceLabel(e); sources[k] = (sources[k] || 0) + monthlyEquivalent(e); });
    return {
      active: active.length, count: (entries || []).length, perMonth, perYear: perMonth * 12,
      monthTotal: thisMonth.length, monthAdded: added.length,
      dueLeft: left.reduce((s, e) => s + num(e.amount), 0), pending, next,
      sources: Object.entries(sources).map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
    };
  }
  function matchesFilter(e, filter, cur) {
    switch (filter) {
      case 'due': return !!e.is_active && appliesToMonth(e, cur);
      case 'expense': return e.type !== 'cc_txn';
      case 'card': return e.type === 'cc_txn';
      case 'paused': return !e.is_active;
      default: return true;
    }
  }
  function sortEntries(list) {
    return list.slice().sort((a, b) => (b.is_active ? 1 : 0) - (a.is_active ? 1 : 0) || dueDayOf(a) - dueDayOf(b) || num(b.amount) - num(a.amount));
  }
  // Validates the form state and builds the request body (same fields as the old form, plus is_active / expense_category).
  function buildBody(F) {
    const description = String(F.description || '').trim();
    const amount = parseFloat(F.amount);
    const dueDay = parseInt(F.due_day, 10);
    const interval = parseInt(F.interval, 10);
    const days = parseInt(F.rem_days, 10);
    const discount = F.discount === '' || F.discount == null ? 0 : parseFloat(F.discount);
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Enter an amount above 0', field: 'amount' };
    if (!description) return { error: 'Add a description', field: 'desc' };
    if (description.length > 140) return { error: 'Description must be 140 characters or fewer', field: 'desc' };
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) return { error: 'Due day must be between 1 and 28', field: 'due' };
    if (!Number.isInteger(interval) || interval < 1 || interval > 24) return { error: 'Repeat must be every 1 to 24 months', field: 'repeat' };
    if (!/^\d{4}-\d{2}$/.test(String(F.start_month || ''))) return { error: 'Pick a start month', field: 'start' };
    const card = F.type === 'cc_txn';
    if (card && !F.card_id) return { error: 'Choose a credit card', field: 'card' };
    if (card && (!Number.isFinite(discount) || discount < 0 || discount > 100)) return { error: 'Discount must be between 0 and 100%', field: 'disc' };
    if (!card && F.rem_on && (!Number.isInteger(days) || days < 0 || days > 31)) return { error: 'Remind 0 to 31 days before', field: 'remdays' };
    const body = {
      type: card ? 'cc_txn' : 'expense', description, amount, interval_months: interval, start_month: F.start_month, due_day: dueDay,
      expense_category: String(F.category || '').trim() || null,
      school_kid_id: F.kid_id ? Number(F.kid_id) : null,
      reminder_enabled: !card && F.rem_on ? 1 : 0,
      reminder_days_before: Number.isInteger(days) && days >= 0 && days <= 31 ? days : 0,
      reminder_frequency: ['once', 'daily', 'weekly'].includes(F.rem_freq) ? F.rem_freq : 'once',
      reminder_silent: F.rem_silent ? 1 : 0,
      is_active: F.is_active === false ? 0 : 1,
    };
    if (card) Object.assign(body, { card_id: Number(F.card_id), bank_account_id: null, discount_pct: discount, also_expense: F.also_expense ? 1 : 0, is_extra: 0 });
    else Object.assign(body, { card_id: null, bank_account_id: F.bank_id ? Number(F.bank_id) : null, discount_pct: 0, also_expense: 0, is_extra: F.is_extra ? 1 : 0 });
    if (!F.id) body.apply_current_month = F.apply_now ? 1 : 0;
    return { body };
  }

  // ── state + data ─────────────────────────────────────────────────────────
  const S = { loaded: false, loading: false, entries: [], q: '', filter: 'all', lookups: null };
  const curMonth = () => today().slice(0, 7);
  const findEntry = id => S.entries.find(e => String(e.id) === String(id)) || null;
  async function getJson(url, opts) { try { return await api(url, opts); } catch (err) { return { error: err?.message || 'Request failed' }; } }

  async function loadRecurring() {
    S.loading = true;
    if (!S.loaded) paint();
    const r = await getJson('/api/recurring');
    S.loading = false;
    if (r && !r.error) { S.entries = r.entries || []; S.loaded = true; }
    else if (typeof toast === 'function') toast(r?.error || 'Could not load recurring entries', 'error');
    paint();
  }
  async function loadLookups(force) {
    if (S.lookups && !force) return S.lookups;
    const [b, c, k, cat] = await Promise.all([getJson('/api/banks'), getJson('/api/cc/cards'), getJson('/api/school-kids'), getJson('/api/expenses/categories')]);
    const cats = (cat?.categories || []).map(x => (typeof x === 'string' ? x : x?.name || x?.category || '')).filter(Boolean);
    S.lookups = { banks: b?.accounts || [], cards: c?.cards || [], kids: k?.kids || [], categories: Array.from(new Set(cats)) };
    return S.lookups;
  }

  // ── list page ────────────────────────────────────────────────────────────
  const I = (d, w) => `<svg width="${w || 14}" height="${w || 14}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    edit: I('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', 13),
    del: I('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>', 13),
    search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    bolt: I('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
    repeat: I('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>', 18),
    bell: I('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>', 11),
    warn: I('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>', 18),
  };

  function paint() {
    const main = document.getElementById('main');
    if (!main) return;
    const body = S.loaded ? listHtml() : `<div class="emt-empty">${S.loading ? 'Loading recurring entries…' : 'Could not load recurring entries.'}</div>`;
    main.innerHTML = `<div class="tab-content"><div class="emt-page rcr-page" id="rcrPage">${body}</div></div>`;
    bindPage();
  }

  function rowsHtml() {
    const cur = curMonth(); const t = today();
    const q = S.q.trim().toLowerCase();
    const list = sortEntries(S.entries.filter(e => matchesFilter(e, S.filter, cur)
      && (!q || [e.description, e.expense_category, sourceLabel(e), e.school_kid_name].some(x => String(x || '').toLowerCase().includes(q)))));
    if (!list.length) {
      return `<div class="rcr-none">${S.entries.length ? 'Nothing matches this filter.' : 'No recurring entries yet. Add rent, school fees, SIPs or subscriptions once and they are added every month by themselves.'}</div>`;
    }
    const rows = list.map(e => {
      const st = entryStatus(e, cur, t);
      const card = e.type === 'cc_txn';
      const badges = [
        `<i class="rcr-b ${card ? 'is-card' : 'is-exp'}">${card ? 'Card' : 'Expense'}</i>`,
        card && num(e.discount_pct) ? `<i class="rcr-b is-disc">−${num(e.discount_pct)}%</i>` : '',
        card && e.also_expense ? '<i class="rcr-b is-plus">+Expense</i>' : '',
        !card && e.is_extra ? '<i class="rcr-b is-extra">Extra</i>' : '',
        !card && e.reminder_enabled ? `<i class="rcr-b is-bell" title="Reminder ${num(e.reminder_days_before)} days before">${ICON.bell}</i>` : '',
      ].join('');
      const sub = [freqLabel(e.interval_months), sourceLabel(e), e.expense_category, e.school_kid_name].filter(Boolean).map(esc).join(' · ');
      const per = intervalOf(e) > 1 ? `<small>≈${money(monthlyEquivalent(e))}/mo</small>` : '';
      return `<article class="rcr-row${e.is_active ? '' : ' is-off'}" data-act="edit" data-id="${e.id}">
        <button class="rcr-switch${e.is_active ? ' is-on' : ''}" role="switch" aria-checked="${!!e.is_active}" data-act="toggle" data-id="${e.id}" aria-label="${e.is_active ? 'Pause' : 'Resume'} ${esc(e.description)}" title="${e.is_active ? 'On · tap to pause' : 'Paused · tap to resume'}"><i></i></button>
        <span class="rcr-day"><small>DAY</small><b class="emt-mono">${dueDayOf(e)}</b></span>
        <span class="rcr-main"><span class="rcr-name"><b>${esc(e.description)}</b>${badges}</span><small>${sub}</small></span>
        <span class="rcr-amt emt-mono">${money(e.amount)}${per}</span>
        <span class="rcr-pill is-${st.key}">${esc(st.label)}</span>
        <span class="rcr-acts">
          <button class="emt-icon" data-act="edit" data-id="${e.id}" aria-label="Edit ${esc(e.description)}" title="Edit">${ICON.edit}</button>
          <button class="emt-icon is-red" data-act="delete" data-id="${e.id}" aria-label="Delete ${esc(e.description)}" title="Delete">${ICON.del}</button>
        </span>
      </article>`;
    }).join('');
    const perMonth = list.filter(e => e.is_active).reduce((s, e) => s + monthlyEquivalent(e), 0);
    return `${rows}<div class="rcr-foot"><span>${plural(list.length, 'entry', 'entries')} shown</span><b class="emt-mono">${money(perMonth)}/mo</b></div>`;
  }

  function listHtml() {
    const cur = curMonth(); const t = today();
    const H = heroStats(S.entries, cur, t);
    const share = H.monthTotal ? Math.round((H.monthAdded / H.monthTotal) * 100) : 0;
    const kpi = (label, value, sub, cls) => `<div class="hbt-kpi rcr-kpi"><small>${label}</small><b class="emt-mono${cls ? ' ' + cls : ''}">${value}</b><span>${sub}</span></div>`;
    const counts = Object.fromEntries(FILTERS.map(([k]) => [k, S.entries.filter(e => matchesFilter(e, k, cur)).length]));
    const chips = H.sources.slice(0, 6).map(s => `<span class="rcr-src"><b>${esc(s.label)}</b><i class="emt-mono">${money(s.amount)}</i></span>`).join('');
    return `<section class="emt-hero rcr-hero">
        <div class="rcr-htop">
          <div class="hbt-htitle"><small>RECURRING · EVERY MONTH</small><h1 class="emt-mono">${money(H.perMonth)} <em>/ month</em></h1><span>${plural(H.active, 'active entry', 'active entries')} · added by itself on each due day</span></div>
          <div class="emt-hero-actions">
            <button class="emt-hbtn" data-act="apply" ${H.pending.length ? '' : 'disabled'} title="${H.pending.length ? 'Add the entries whose due day has passed' : 'Nothing waiting to be added'}">${ICON.bolt}Apply now${H.pending.length ? ` · ${H.pending.length}` : ''}</button>
            <button class="emt-hbtn is-main" data-act="add">+ Recurring</button>
          </div>
        </div>
        <div class="hbt-kpis">
          ${kpi(`ADDED · ${monthName(cur).toUpperCase()}`, `${H.monthAdded} / ${H.monthTotal}`, H.pending.length ? `${H.pending.length} waiting` : 'on track', H.pending.length ? 'is-gold' : '')}
          ${kpi('DUE THIS MONTH', money(H.dueLeft), H.monthTotal - H.monthAdded ? `${plural(H.monthTotal - H.monthAdded, 'entry', 'entries')} left` : 'all added')}
          ${kpi('NEXT AUTO-ADD', H.next ? fmtDay(H.next.date) : '—', H.next ? esc(H.next.entry.description) : 'nothing scheduled')}
          ${kpi('PER YEAR', money(H.perYear), `${money(H.perMonth)} × 12`)}
        </div>
        <div class="rcr-prog" title="${H.monthAdded} of ${H.monthTotal} added this month"><i style="width:${share}%"></i></div>
        ${chips ? `<div class="rcr-srcs">${chips}</div>` : ''}
      </section>
      <div class="emt-toolbar rcr-toolbar">
        <label class="emt-search">${ICON.search}<input id="rcrSearch" type="search" placeholder="Search recurring…" value="${esc(S.q)}" aria-label="Search recurring entries"></label>
        <div class="emt-segs" role="tablist">${FILTERS.map(([k, l]) => `<button class="emt-seg${S.filter === k ? ' is-on' : ''}" data-act="filter" data-f="${k}" role="tab" aria-selected="${S.filter === k}">${l} <span>${counts[k]}</span></button>`).join('')}</div>
      </div>
      <section class="rcr-list" id="rcrList">${rowsHtml()}</section>`;
  }

  function bindPage() {
    const page = document.getElementById('rcrPage');
    if (!page) return;
    page.addEventListener('click', onClick);
    const s = document.getElementById('rcrSearch');
    if (s) s.addEventListener('input', () => { S.q = s.value; const l = document.getElementById('rcrList'); if (l) l.innerHTML = rowsHtml(); });
  }

  function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const id = el.dataset.id;
    switch (el.dataset.act) {
      case 'add': openRecurringForm(null); break;
      case 'edit': openRecurringForm(id); break;
      case 'delete': { const x = findEntry(id); if (x) confirmDelete(x); break; }
      case 'toggle': toggleActive(id); break;
      case 'apply': openApplyModal(); break;
      case 'filter': S.filter = el.dataset.f; paint(); break;
      default: break;
    }
  }

  async function toggleActive(id) {
    const e = findEntry(id);
    if (!e) return;
    const next = !e.is_active;
    e.is_active = next; paint();
    const r = await getJson(`/api/recurring/${e.id}`, { method: 'PUT', body: { ...e, is_active: next ? 1 : 0 } });
    if (!r?.success) {
      e.is_active = !next; paint();
      if (typeof toast === 'function') toast(r?.error || 'Could not update', 'error');
      return;
    }
    if (typeof toast === 'function') toast(next ? `${e.description} · on again` : `${e.description} · paused`, 'success');
    await loadRecurring();
  }

  // ── pop-up shell ─────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  function openRcrModal({ icon, red, title, sub, body, main, danger, wide }) {
    root.__modalClassName = `pln-modal skd-modal trk-modal rcr-modal${wide ? ' rcr-wide' : ''}`;
    const head = `<span class="skd-mh"><span class="skd-mh-ic${red ? ' is-red' : ''}">${icon}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}
      <div class="emt-pay-actions skd-foot">
        <span class="skd-err" id="rcrErr"></span>
        <button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p${danger ? ' pln-danger' : ''}" type="button" id="rcrMain">${main}</button>
      </div>`);
  }
  function showErr(msg) { const el = $('rcrErr'); if (el) el.textContent = msg || ''; else if (msg && typeof toast === 'function') toast(msg, 'error'); }
  function busy(on, label) { const b = $('rcrMain'); if (!b) return; b.disabled = !!on; if (label) b.textContent = label; }

  // ── add / edit ───────────────────────────────────────────────────────────
  let F = null;
  function formFrom(e) {
    const cur = curMonth();
    if (!e) {
      return { id: null, type: 'expense', amount: '', description: '', due_day: Math.min(28, Number(today().slice(8, 10)) || 1), interval: 1, start_month: cur, category: '',
        bank_id: null, card_id: null, discount: '', kid_id: null, also_expense: false, is_extra: false, apply_now: true, is_active: true,
        rem_on: false, rem_days: 1, rem_freq: 'once', rem_silent: false };
    }
    return { id: e.id, type: e.type === 'cc_txn' ? 'cc_txn' : 'expense', amount: num(e.amount), description: e.description || '', due_day: dueDayOf(e), interval: intervalOf(e),
      start_month: e.start_month || cur, category: e.expense_category || '', bank_id: e.bank_account_id || null, card_id: e.card_id || null,
      discount: num(e.discount_pct) || '', kid_id: e.school_kid_id || null, also_expense: !!e.also_expense, is_extra: !!e.is_extra, apply_now: false,
      is_active: !!e.is_active, rem_on: !!e.reminder_enabled, rem_days: e.reminder_days_before == null ? 1 : num(e.reminder_days_before),
      rem_freq: e.reminder_frequency || 'once', rem_silent: !!e.reminder_silent };
  }
  const canApplyNow = () => !F.id && appliesToMonth({ interval_months: F.interval, start_month: F.start_month }, curMonth()) && dueDateFor(curMonth(), F.due_day) <= today();
  const sw = (key, label, sub, on) => `<label class="trk-sw"><input type="checkbox" data-f="${key}" ${on ? 'checked' : ''}><i></i><span><b>${label}</b><small>${sub}</small></span></label>`;

  function typeHtml() {
    return [['expense', 'Expense', 'From a bank'], ['cc_txn', 'Card spend', 'On a credit card']].map(([k, l, s]) =>
      `<button type="button" class="trk-opt${F.type === k ? ' is-on' : ''}" data-type="${k}" aria-pressed="${F.type === k}"><b>${l}</b><small>${s}</small></button>`).join('');
  }
  function dueChipsHtml() {
    return DUE_CHIPS.map(d => `<button type="button" class="pln-qchip${num(F.due_day) === d ? ' is-on' : ''}" data-due="${d}">${d === 1 ? '1st' : d}</button>`).join('');
  }
  function repeatHtml() {
    const list = REPEATS.slice();
    if (!list.some(r => r[0] === num(F.interval))) list.push([num(F.interval), `Every ${num(F.interval)} mo`]);
    return list.map(([n, l]) => `<button type="button" class="emt-seg${num(F.interval) === n ? ' is-on' : ''}" data-repeat="${n}">${l}</button>`).join('');
  }
  function sourceHtml() {
    const L = S.lookups || { banks: [], cards: [] };
    if (F.type === 'cc_txn') {
      const cards = L.cards.map(c => `<button type="button" class="pln-bchip${String(F.card_id) === String(c.id) ? ' is-on' : ''}" data-card="${c.id}"><b>${esc(c.card_name || c.bank_name || 'Card')}</b><span>${esc(c.bank_name || '')}${c.last4 ? ` ••${esc(c.last4)}` : ''}</span></button>`).join('');
      return `<span class="pln-flabel">Credit card</span>
        ${cards ? `<div class="pln-bchips">${cards}</div>` : '<p class="pln-hint is-warn">Add a credit card first (Credit Cards page).</p>'}
        <div class="rcr-g2"><label><span class="pln-flabel">Card discount %</span><input class="fi" id="rcrDisc" data-f="discount" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${esc(F.discount)}" placeholder="0"></label><span class="rcr-note">Cashback or offer taken off the card amount.</span></div>`;
    }
    const banks = [`<button type="button" class="pln-bchip${!F.bank_id ? ' is-on' : ''}" data-bank=""><b>Default bank</b><span>Your default account</span></button>`]
      .concat(L.banks.map(b => `<button type="button" class="pln-bchip${String(F.bank_id) === String(b.id) ? ' is-on' : ''}" data-bank="${b.id}"><b>${esc(b.bank_name || 'Bank')}${b.is_default ? ' <small>default</small>' : ''}</b><span>${esc(b.account_name || '')}</span></button>`)).join('');
    return `<span class="pln-flabel">Pay from</span><div class="pln-bchips">${banks}</div>`;
  }
  function kidsHtml() {
    const kids = (S.lookups?.kids || []);
    if (!kids.length) return '';
    return `<span class="pln-flabel">School kid <small>optional</small></span><div class="pln-quick rcr-kids">${[`<button type="button" class="pln-qchip${!F.kid_id ? ' is-on' : ''}" data-kid="">None</button>`]
      .concat(kids.map(k => `<button type="button" class="pln-qchip${String(F.kid_id) === String(k.id) ? ' is-on' : ''}" data-kid="${k.id}">${esc(k.kid_name)}</button>`)).join('')}</div>`;
  }
  function togglesHtml() {
    const cur = curMonth();
    const list = [];
    if (F.type === 'cc_txn') list.push(sw('also_expense', 'Also add to Expenses', 'Shows in Expenses too', F.also_expense));
    else list.push(sw('is_extra', 'Extra spending', 'Kept apart from regular spends', F.is_extra));
    if (canApplyNow()) list.push(sw('apply_now', `Add ${monthName(cur)} entry now`, `Due ${fmtDay(dueDateFor(cur, F.due_day))} has passed`, F.apply_now));
    if (F.id) list.push(sw('is_active', 'Active', 'Off = paused, nothing is added', F.is_active));
    return list.join('');
  }
  function remHtml() {
    if (F.type === 'cc_txn') return '';
    return `<div class="rcr-rem${F.rem_on ? ' is-on' : ''}">
      ${sw('rem_on', 'Remind me', 'Push reminder before the due day', F.rem_on)}
      ${F.rem_on ? `<div class="rcr-remrow">
        <label class="rcr-days"><input class="fi" type="number" min="0" max="31" data-f="rem_days" id="rcrRemDays" value="${esc(F.rem_days)}" aria-label="Days before"><span>days before</span></label>
        <div class="emt-segs">${REM_FREQ.map(([k, l]) => `<button type="button" class="emt-seg${F.rem_freq === k ? ' is-on' : ''}" data-remfreq="${k}">${l}</button>`).join('')}</div>
        <label class="rcr-silent"><input type="checkbox" data-f="rem_silent" ${F.rem_silent ? 'checked' : ''}> Silent</label>
      </div>` : ''}
    </div>`;
  }
  function summaryHtml() {
    const L = S.lookups || { banks: [], cards: [], kids: [] };
    const amt = num(F.amount);
    const iv = Math.max(1, num(F.interval));
    const card = F.type === 'cc_txn';
    const c = card ? L.cards.find(x => String(x.id) === String(F.card_id)) : null;
    const b = !card ? L.banks.find(x => String(x.id) === String(F.bank_id)) : null;
    const k = L.kids.find(x => String(x.id) === String(F.kid_id));
    const disc = card ? num(F.discount) : 0;
    const row = (l, v) => `<div class="rcr-srow"><span>${l}</span><b>${v}</b></div>`;
    const dates = nextDates({ interval_months: iv, start_month: F.start_month || curMonth(), due_day: F.due_day, last_applied: F.id ? findEntry(F.id)?.last_applied : null }, curMonth(), 4);
    return `<small class="rcr-slabel">SUMMARY</small>
      <b class="rcr-samt emt-mono">${amt ? money(amt) : '₹0'}</b>
      <span class="rcr-swhen">${esc(freqLabel(iv))} · day ${num(F.due_day) || '—'}</span>
      ${row('Per month', money(amt / iv))}
      ${row('Per year', money((amt / iv) * 12))}
      ${disc ? row('After discount', money(amt * (1 - disc / 100))) : ''}
      ${row(card ? 'Card' : 'Bank', esc(card ? (c ? `${c.card_name || c.bank_name}${c.last4 ? ` ••${c.last4}` : ''}` : 'Choose a card') : (b ? b.bank_name : 'Default bank')))}
      ${row('Category', esc(F.category || '—'))}
      ${k ? row('School kid', esc(k.kid_name)) : ''}
      ${!card ? row('Reminder', F.rem_on ? `${num(F.rem_days)}d before · ${esc(F.rem_freq)}` : 'Off') : ''}
      <small class="rcr-slabel">NEXT ${dates.length}</small>
      <div class="rcr-dates">${dates.map(d => `<span class="emt-mono">${fmtDay(d)} <i>${d.slice(0, 4)}</i></span>`).join('')}</div>
      ${F.id && !F.is_active ? '<p class="rcr-snote">Paused · nothing is added until it is on again.</p>' : ''}`;
  }
  function paintParts(which) {
    const map = { type: ['rcrType', typeHtml], due: ['rcrDueChips', dueChipsHtml], repeat: ['rcrRepeat', repeatHtml], src: ['rcrSrc', sourceHtml], kids: ['rcrKids', kidsHtml], tog: ['rcrTog', togglesHtml], rem: ['rcrRem', remHtml], sum: ['rcrSum', summaryHtml] };
    which.forEach(w => { const [id, fn] = map[w]; const el = $(id); if (el) el.innerHTML = fn(); });
  }

  function syncDueChips() {
    document.querySelectorAll('#rcrDueChips [data-due]').forEach(b => b.classList.toggle('is-on', Number(b.dataset.due) === num(F.due_day)));
  }

  async function openRecurringForm(id) {
    const e = id ? findEntry(id) : null;
    if (id && !e) return;
    await loadLookups();
    F = formFrom(e);
    const L = S.lookups;
    openRcrModal({
      wide: true, icon: ICON.repeat,
      title: e ? 'Edit recurring' : 'New recurring', sub: e ? esc(e.description) : 'Added by itself on the due day',
      main: e ? 'Save changes' : 'Add recurring',
      body: `<div class="rcr-form" id="rcrForm">
        <div class="rcr-left">
          <div class="trk-choice rcr-type" id="rcrType">${typeHtml()}</div>
          <label class="pln-amtbox"><span>Amount</span><input type="number" inputmode="decimal" step="0.01" min="0" id="rcrAmt" data-f="amount" value="${esc(F.amount)}" placeholder="0"></label>
          <label class="pln-flabel" for="rcrDesc">Description</label>
          <input class="fi" id="rcrDesc" data-f="description" maxlength="140" value="${esc(F.description)}" placeholder="e.g. House rent, Netflix, SIP">
          <span class="pln-flabel">Due day <small>each month, 1–28</small></span>
          <div class="rcr-due"><div class="pln-quick" id="rcrDueChips">${dueChipsHtml()}</div><input class="fi" id="rcrDue" data-f="due_day" type="number" min="1" max="28" value="${esc(F.due_day)}" aria-label="Due day"></div>
          <span class="pln-flabel">Repeats</span>
          <div class="emt-segs pln-repeat" id="rcrRepeat">${repeatHtml()}</div>
          <div class="rcr-g2">
            <label><span class="pln-flabel">Start month</span><input class="fi" id="rcrStart" data-f="start_month" type="month" value="${esc(F.start_month)}"></label>
            <label><span class="pln-flabel">Category</span><input class="fi" id="rcrCat" data-f="category" list="rcrCats" value="${esc(F.category)}" placeholder="e.g. Rent"><datalist id="rcrCats">${L.categories.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          </div>
          <div id="rcrSrc">${sourceHtml()}</div>
          <div id="rcrKids">${kidsHtml()}</div>
          <div class="trk-sws rcr-tog" id="rcrTog">${togglesHtml()}</div>
          <div id="rcrRem">${remHtml()}</div>
          ${e ? '<button type="button" class="skd-link is-red" id="rcrDel">Delete recurring…</button>' : ''}
        </div>
        <aside class="rcr-sum" id="rcrSum">${summaryHtml()}</aside>
      </div>`,
    });
    const form = $('rcrForm');
    form.addEventListener('click', ev => {
      const t = ev.target.closest('[data-type],[data-due],[data-repeat],[data-bank],[data-card],[data-kid],[data-remfreq]');
      if (!t) return;
      const d = t.dataset;
      if (d.type) { F.type = d.type; paintParts(['type', 'src', 'tog', 'rem', 'sum']); }
      else if (d.due) { F.due_day = Number(d.due); $('rcrDue').value = F.due_day; paintParts(['due', 'tog', 'sum']); }
      else if (d.repeat) { F.interval = Number(d.repeat); paintParts(['repeat', 'tog', 'sum']); }
      else if (d.bank !== undefined) { F.bank_id = d.bank || null; paintParts(['src', 'sum']); }
      else if (d.card) { F.card_id = d.card; paintParts(['src', 'sum']); }
      else if (d.kid !== undefined) { F.kid_id = d.kid || null; paintParts(['kids', 'sum']); }
      else if (d.remfreq) { F.rem_freq = d.remfreq; paintParts(['rem', 'sum']); }
      showErr('');
    });
    const onField = ev => {
      const t = ev.target; const key = t.dataset?.f;
      if (!key) return;
      F[key] = t.type === 'checkbox' ? t.checked : t.value;
      // Due chips are only re-highlighted (not rebuilt): a change event fires on blur, right before a chip click lands.
      if (key === 'due_day') { syncDueChips(); paintParts(ev.type === 'change' ? ['tog', 'sum'] : ['sum']); }
      else if (key === 'start_month') paintParts(['tog', 'sum']);
      else if (key === 'rem_on') paintParts(['rem', 'sum']);
      else if (key === 'is_active' || key === 'discount' || key === 'amount' || key === 'category' || key === 'rem_days') paintParts(['sum']);
      showErr('');
    };
    form.addEventListener('input', onField);
    form.addEventListener('change', onField);
    $('rcrDel')?.addEventListener('click', () => confirmDelete(e));
    const fieldIds = { amount: 'rcrAmt', desc: 'rcrDesc', due: 'rcrDue', start: 'rcrStart', disc: 'rcrDisc', remdays: 'rcrRemDays' };
    const save = async () => {
      const { body, error, field } = buildBody(F);
      if (error) { showErr(error); $(fieldIds[field])?.focus(); return; }
      busy(true, 'Saving…');
      const r = e ? await getJson(`/api/recurring/${e.id}`, { method: 'PUT', body }) : await getJson('/api/recurring', { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false, e ? 'Save changes' : 'Add recurring'); showErr(r?.error || 'Could not save'); return; }
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(e ? `Saved · ${body.description}` : `Recurring added · ${body.description}${body.apply_current_month ? ` · ${monthName(curMonth())} entry added` : ''}`, 'success');
      await loadRecurring();
    };
    $('rcrMain').addEventListener('click', save);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(save);
    setTimeout(() => $(e ? 'rcrDesc' : 'rcrAmt')?.focus(), 30);
  }

  // ── apply now ────────────────────────────────────────────────────────────
  function openApplyModal() {
    const cur = curMonth(); const t = today();
    const H = heroStats(S.entries, cur, t);
    const later = S.entries.filter(e => e.is_active && appliesToMonth(e, cur) && e.last_applied !== cur && dueDateFor(cur, e.due_day) > t);
    const total = H.pending.reduce((s, e) => s + num(e.amount), 0);
    const rows = sortEntries(H.pending).map(e => `<div class="rcr-arow"><span class="rcr-day"><small>DAY</small><b class="emt-mono">${dueDayOf(e)}</b></span><span class="rcr-main"><b>${esc(e.description)}</b><small>${esc(sourceLabel(e))}</small></span><b class="emt-mono">${money(e.amount)}</b></div>`).join('');
    openRcrModal({
      icon: ICON.bolt, title: `Apply ${monthName(cur, true)}`, sub: `${plural(H.pending.length, 'entry', 'entries')} waiting · ${money(total)}`,
      main: H.pending.length ? `Add ${plural(H.pending.length, 'entry', 'entries')}` : 'Nothing to add',
      body: `<p class="rcr-ahint">These are past their due day and not added yet. They are added by themselves within the hour; this adds them now.</p>
        <div class="rcr-alist">${rows || '<div class="skd-none">Nothing is waiting.</div>'}</div>
        ${later.length ? `<p class="rcr-ahint">${plural(later.length, 'more entry', 'more entries')} later this month (${later.map(e => `${esc(e.description)} · ${fmtDay(dueDateFor(cur, e.due_day))}`).slice(0, 4).join(', ')}${later.length > 4 ? '…' : ''}) will be added on their day.</p>` : ''}`,
    });
    if (!H.pending.length) { busy(true); return; }
    const go = async () => {
      busy(true, 'Adding…');
      const r = await getJson('/api/recurring/apply', { method: 'POST' });
      if (!r?.success) { busy(false, 'Try again'); showErr(r?.error || 'Could not apply'); return; }
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(num(r.applied) ? `Added ${plural(num(r.applied), 'entry', 'entries')} for ${monthName(cur, true)}` : 'Nothing new to add', 'success');
      await loadRecurring();
    };
    $('rcrMain').addEventListener('click', go);
  }

  // ── delete ───────────────────────────────────────────────────────────────
  function confirmDelete(e) {
    openRcrModal({
      icon: ICON.warn, red: true, title: `Delete ${esc(e.description)}?`, sub: `${money(e.amount)} · ${esc(freqLabel(e.interval_months))}`, main: 'Delete', danger: true,
      body: `<div class="skd-confirm"><p>Stop adding <b>${esc(e.description)}</b> and remove it from Recurring?</p><p>Expenses already applied stay. To pause instead, use the switch.</p></div>`,
    });
    $('rcrMain').addEventListener('click', async () => {
      busy(true, 'Deleting…');
      const r = await getJson(`/api/recurring/${e.id}`, { method: 'DELETE' });
      if (!r?.success) { busy(false, 'Delete'); showErr(r?.error || 'Could not delete'); return; }
      if (typeof closeModal === 'function') closeModal();
      if (typeof toast === 'function') toast(`Deleted · ${e.description}`, 'success');
      await loadRecurring();
    });
  }

  const api_ = { addMonthKey, appliesToMonth, dueDateFor, nextDueMonth, freqLabel, monthlyEquivalent, entryStatus, sourceLabel, nextDates, heroStats, matchesFilter, sortEntries, buildBody };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.RecurringUi = api_;
  Object.assign(root, { loadRecurring, openRecurringForm });
})(typeof window !== 'undefined' ? window : globalThis);
