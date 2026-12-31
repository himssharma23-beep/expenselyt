// Notifications (tab "notifications"): green header with the unread badge, a Push switch and settings;
// a push-off banner; All / Unread / Reminders / Live Split filters with Mark all read and Clear read;
// rows grouped Today / Yesterday / Earlier with a type tag, amount, quick actions, read toggle and dismiss;
// pop-ups for notification settings (kinds of alert, daily reminder time, quiet hours) and clearing read rows.
// Loaded before app.js; app.js calls loadNotifications() from switchTab and keeps the nav badge.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const CATS = {
    daily: { tag: 'DAILY REMINDER', fg: '#1B5E3F', bg: '#E6F0EA', icon: 'pen', label: 'Daily expense reminder', sub: 'Asks if you logged today', code: 'EX' },
    livesplit: { tag: 'LIVE SPLIT', fg: '#8E5BA8', bg: '#F3ECF8', icon: 'bell', label: 'Live Split', sub: 'Nudges, invites, shared trips and summaries', code: 'LS' },
    due: { tag: 'PAYMENT DUE', fg: '#B42318', bg: '#FBE3E0', icon: 'cal', label: 'EMI, card & FD dates', sub: 'A few days before each due or maturity date', code: 'DU' },
    recurring: { tag: 'RECURRING', fg: '#C27C0E', bg: '#FDF1D8', icon: 'cal', label: 'Recurring & trip reminders', sub: 'Recurring payments and trip packing', code: 'RC' },
    summary: { tag: 'SUMMARY', fg: '#2F55B5', bg: '#E8EEFB', icon: 'cal', label: 'Monthly summaries', sub: 'On the 1st — last month at a glance', code: 'SM' },
    other: { tag: 'UPDATE', fg: '#4A5A51', bg: '#EEF1EF', icon: 'bell' },
  };
  const PREF_KEYS = ['daily', 'livesplit', 'due', 'recurring', 'summary'];
  const DEFAULT_TYPES = { daily: false, livesplit: true, due: true, recurring: true, summary: true };
  const TAB_LABEL = { expenses: 'Expenses', livesplit: 'Live Split', trips: 'Trips', emitracker: 'My EMIs', creditcards: 'Cards', banks: 'Banks', recurring: 'Recurring', planner: 'Planner', tracker: 'Tracker', friends: 'Friends', reports: 'Reports', dashboard: 'Dashboard', societies: 'Societies', tenants: 'Tenants', schoolkids: 'School Kids' };

  const ICON = {
    bell: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    pen: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    cal: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>',
    gear: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    x: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>',
  };

  // ── pure helpers (exported for tests) ─────────────────────────────────────
  // Same grouping as utils/notification-prefs.js on the server.
  function categoryOf(type) {
    const t = String(type || '').trim().toLowerCase();
    if (!t) return 'other';
    if (t === 'daily_expense_reminder') return 'daily';
    if (t.startsWith('live_split')) return 'livesplit';
    if (t === 'emi_due_reminder' || t === 'credit_due_reminder' || t === 'credit_cycle_closed' || t === 'fixed_deposit_reminder') return 'due';
    if (t === 'recurring_payment_reminder' || t === 'trip_packing_reminder') return 'recurring';
    if (/_monthly$|_monthly_|monthly_summary|_last_month$|_monthly_total$/.test(t)) return 'summary';
    return 'other';
  }
  function metaOf(item) {
    const type = String(item?.type || '');
    const cat = categoryOf(type);
    const m = { ...CATS[cat], cat };
    if (type === 'trip_packing_reminder') m.tag = 'TRIP';
    else if (type === 'fixed_deposit_reminder') m.tag = 'FD MATURITY';
    else if (type === 'credit_cycle_closed') m.tag = 'CARD BILL';
    else if (type === 'admin_broadcast') m.tag = 'ANNOUNCEMENT';
    else if (/payment_request$/.test(type)) { m.tag = 'PAYMENT REQUEST'; m.fg = '#B42318'; m.bg = '#FBE3E0'; m.icon = 'cal'; }
    return m;
  }
  function normPrefs(p) {
    const src = p && typeof p === 'object' ? p : {};
    const tp = src.type_prefs && typeof src.type_prefs === 'object' ? src.type_prefs : {};
    const types = {};
    PREF_KEYS.forEach(k => { types[k] = typeof tp[k] === 'boolean' ? tp[k] : DEFAULT_TYPES[k]; });
    const t = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
    return { push_enabled: src.push_enabled !== false, type_prefs: types, daily_reminder_time: t(src.daily_reminder_time, '21:00'), quiet_enabled: !!src.quiet_enabled, quiet_from: t(src.quiet_from, '23:00'), quiet_to: t(src.quiet_to, '07:00') };
  }
  function t12(hhmm) {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return `${(h % 12) || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
  }
  const pad = n => String(n).padStart(2, '0');
  function dayKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function bucketOf(iso, now = new Date()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'EARLIER';
    const y = new Date(now); y.setDate(y.getDate() - 1);
    if (dayKey(d) === dayKey(now)) return 'TODAY';
    if (dayKey(d) === dayKey(y)) return 'YESTERDAY';
    return 'EARLIER';
  }
  function whenLabel(iso, now = new Date()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const b = bucketOf(iso, now);
    const day = b === 'TODAY' ? 'Today' : (b === 'YESTERDAY' ? 'Yesterday' : `${d.getDate()} ${MON3[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ' ' + d.getFullYear()}`);
    return `${day} · ${t12(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}`;
  }
  function filterItems(items, filter) {
    return (items || []).filter(x => {
      const c = categoryOf(x.type);
      if (filter === 'unread') return !x.is_read;
      if (filter === 'rem') return c === 'daily' || c === 'due' || c === 'recurring';
      if (filter === 'split') return c === 'livesplit';
      return true;
    });
  }
  function groupItems(items, now = new Date()) {
    const order = [], map = {};
    (items || []).forEach(x => { const k = bucketOf(x.created_at, now); if (!map[k]) { map[k] = []; order.push(k); } map[k].push(x); });
    return order.map(k => ({ label: k, items: map[k] }));
  }
  function amountOf(item) {
    const d = item?.data || {};
    const n = Number(d.amount);
    if (!Number.isFinite(n) || n <= 0) return '';
    const cur = String(d.currency_code || 'INR').toUpperCase();
    try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n); } catch (_e) { return `${cur} ${n.toFixed(2)}`; }
  }
  function headSub(prefs, unread) {
    const p = normPrefs(prefs);
    const parts = [unread ? `${unread} unread` : 'All read'];
    if (p.type_prefs.daily) parts.push(`daily reminder at ${t12(p.daily_reminder_time)}`);
    if (p.quiet_enabled) parts.push(`quiet ${t12(p.quiet_from)}–${t12(p.quiet_to)}`);
    return parts.join(' · ');
  }

  // ── state ───────────────────────────────────────────────────────────────
  const S = { items: [], unread: 0, prefs: normPrefs({}), loading: false, filter: 'all', busy: false, F: null };
  const $ = id => document.getElementById(id);
  const say = (m, t) => { if (typeof toast === 'function') toast(m, t || 'success'); };
  const setBadge = n => { S.unread = Math.max(0, Number(n || 0)); if (typeof setNotificationUnread === 'function') setNotificationUnread(S.unread); };
  const targetTab = item => (typeof getNotificationTargetTab === 'function' ? getNotificationTargetTab(item) : '');
  const canOpen = tab => !!tab && tab !== 'notifications' && (typeof canAccessTab !== 'function' || canAccessTab(tab));
  const onPage = () => typeof currentTab === 'undefined' || currentTab === 'notifications';

  // ── render ──────────────────────────────────────────────────────────────
  function rowHtml(x) {
    const m = metaOf(x);
    const amt = amountOf(x);
    const tab = targetTab(x);
    const open = canOpen(tab);
    let acts = '';
    if (x.type === 'daily_expense_reminder') {
      acts = `<button class="ntf-btn" type="button" data-act="go" data-id="${x.id}" data-tab="expenses">Add expense</button><button class="ntf-ghost" type="button" data-act="none" data-id="${x.id}">Nothing today</button>`;
    } else if (open) {
      acts = `<button class="ntf-btn" type="button" data-act="go" data-id="${x.id}" data-tab="${tab}">Open ${esc(TAB_LABEL[tab] || 'page')}</button>`;
    }
    return `<div class="ntf-row${x.is_read ? '' : ' is-unread'}" data-id="${x.id}">
      <span class="ntf-ic" style="color:${m.fg};background:${m.bg}">${ICON[m.icon] || ICON.bell}</span>
      <div class="ntf-main"${open ? ` data-act="go" data-id="${x.id}" data-tab="${tab}" role="button" tabindex="0"` : ''}>
        <span class="ntf-top"><b>${esc(x.title || 'Notification')}</b><i style="color:${m.fg};background:${m.bg}">${m.tag}</i>${amt ? `<em>${esc(amt)}</em>` : ''}</span>
        <span class="ntf-body">${esc(x.body || '')}</span>
      </div>
      <div class="ntf-side">
        ${x.is_read ? '' : '<span class="ntf-dot" title="Unread"></span>'}
        <span class="ntf-act"><button class="ntf-ib" type="button" data-act="read" data-id="${x.id}">${x.is_read ? 'Mark unread' : 'Mark read'}</button><button class="ntf-ib ntf-x" type="button" data-act="dismiss" data-id="${x.id}" aria-label="Dismiss" title="Dismiss">${ICON.x}</button></span>
      </div>
      <div class="ntf-foot"><small>${esc(whenLabel(x.created_at))}</small>${acts}</div>
    </div>`;
  }
  function paint() {
    const main = $('main');
    if (!main || !onPage()) return;
    const p = S.prefs;
    const shown = filterItems(S.items, S.filter);
    const readN = S.items.filter(x => x.is_read).length;
    const F = [['all', `All ${S.items.length}`], ['unread', `Unread ${S.unread}`], ['rem', 'Reminders'], ['split', 'Live Split']];
    const enabledN = PREF_KEYS.filter(k => p.type_prefs[k]).length;
    let list;
    if (S.loading && !S.items.length) list = '<div class="ntf-none"><b>Loading notifications…</b></div>';
    else if (!shown.length) {
      list = `<div class="ntf-none"><b>You’re all caught up</b><span>${S.filter === 'unread' ? 'No unread notifications.' : (S.items.length ? 'Nothing in this filter.' : `${enabledN} kinds of alerts are on — new ones show up here.`)}</span></div>`;
    } else {
      list = groupItems(shown).map(g => `<section class="ntf-grp"><span class="ntf-sec">${g.label}</span><div class="ntf-card">${g.items.map(rowHtml).join('')}</div></section>`).join('');
    }
    main.innerHTML = `<div class="tab-content ntf-page"><div class="ntf-wrap">
      <div class="ntf-hero emt-hero">
        <span class="ntf-hic">${ICON.bell}${S.unread ? `<b>${S.unread > 99 ? '99+' : S.unread}</b>` : ''}</span>
        <div class="ntf-htitle"><b>Notifications</b><span>${esc(headSub(p, S.unread))}</span></div>
        <button class="ntf-push" type="button" role="switch" aria-checked="${p.push_enabled}" data-act="push"${S.busy ? ' disabled' : ''}>Push<span class="ntf-sw${p.push_enabled ? ' is-on' : ''}"><i></i></span></button>
        <button class="ntf-hbtn" type="button" data-act="settings" aria-label="Notification settings" title="Notification settings">${ICON.gear}</button>
      </div>
      ${p.push_enabled ? '' : '<div class="ntf-warn"><span>Push is off — reminders still collect here, but your phone won’t alert you.</span><button type="button" data-act="push">Turn on</button></div>'}
      <div class="ntf-bar">
        <div class="ntf-seg" role="group" aria-label="Filter">${F.map(([k, l]) => `<button type="button" class="${S.filter === k ? 'is-on' : ''}" aria-pressed="${S.filter === k}" data-act="filter" data-f="${k}">${l}</button>`).join('')}</div>
        <div class="ntf-tools"><button class="ntf-ghost is-green" type="button" data-act="all"${S.unread ? '' : ' disabled'}>Mark all read</button><button class="ntf-ghost" type="button" data-act="clear"${readN ? '' : ' disabled'}>Clear read</button></div>
      </div>
      ${list}
    </div></div>`;
    main.querySelector('.ntf-wrap').addEventListener('click', onClick);
    main.querySelector('.ntf-wrap').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.ntf-main[data-act]')) { e.preventDefault(); onClick(e); } });
  }

  // ── actions ─────────────────────────────────────────────────────────────
  const find = id => S.items.find(x => String(x.id) === String(id));
  async function setRead(x, read) {
    const r = await api(`/api/notifications/${x.id}/read`, { method: 'PUT', body: { is_read: read } });
    if (r?.error) { say(r.error || 'Could not update notification', 'error'); return false; }
    x.is_read = read; x.read_at = read ? (r?.notification?.read_at || new Date().toISOString()) : null;
    setBadge(r?.unread);
    return true;
  }
  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    const x = b.dataset.id ? find(b.dataset.id) : null;
    if (act === 'filter') { S.filter = b.dataset.f; paint(); return; }
    if (act === 'push') { togglePush(); return; }
    if (act === 'settings') { openSettings(); return; }
    if (act === 'clear') { openClear(); return; }
    if (act === 'all') {
      const r = await api('/api/notifications/read-all', { method: 'POST', body: { is_read: true } });
      if (r?.error) { say(r.error || 'Could not mark all read', 'error'); return; }
      const n = S.unread;
      S.items.forEach(i => { i.is_read = true; });
      setBadge(r?.unread); paint(); say(`${n} marked read`);
      return;
    }
    if (!x) return;
    if (act === 'read') { if (await setRead(x, !x.is_read)) paint(); }
    else if (act === 'none') { if (await setRead(x, true)) { paint(); say('Okay — nothing to log today'); } }
    else if (act === 'go') {
      if (!x.is_read) await setRead(x, true);
      const tab = b.dataset.tab;
      if (tab && typeof switchTab === 'function') switchTab(tab); else paint();
    } else if (act === 'dismiss') {
      b.disabled = true;
      const r = await api(`/api/notifications/${x.id}`, { method: 'DELETE' });
      if (!r?.success) { b.disabled = false; say(r?.error || 'Could not dismiss it', 'error'); return; }
      S.items = S.items.filter(i => i !== x);
      setBadge(r?.unread); paint(); say('Dismissed');
    }
  }
  async function savePrefs(body) {
    let tz = null;
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (_e) { tz = null; }
    return api('/api/notifications/preferences', { method: 'PUT', body: tz ? { ...body, time_zone: tz } : body });
  }
  async function togglePush() {
    const next = !S.prefs.push_enabled;
    S.busy = true; paint();
    const r = await api('/api/notifications/preferences', { method: 'PUT', body: { push_enabled: next } });
    S.busy = false;
    if (r?.error) { paint(); say(r.error || 'Could not update push', 'error'); return; }
    S.prefs = normPrefs(r?.preferences || { ...S.prefs, push_enabled: next });
    paint(); say(next ? 'Push notifications on' : 'Push notifications off');
  }

  // ── pop-ups ─────────────────────────────────────────────────────────────
  function openNtfModal({ icon, red, title, sub, body, foot }) {
    root.__modalClassName = 'pln-modal skd-modal trk-modal ntf-modal';
    const head = `<span class="skd-mh"><span class="skd-mh-ic${red ? ' is-red' : ''}">${icon}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}<div class="emt-pay-actions skd-foot ntf-mfoot">${foot}</div>`);
  }
  function settingsBody() {
    const F = S.F;
    const sw = (on, attrs) => `<button type="button" role="switch" aria-checked="${on}" class="ntf-sw${on ? ' is-on' : ''}" ${attrs}><i></i></button>`;
    const types = PREF_KEYS.map(k => {
      const c = CATS[k], on = F.type_prefs[k];
      return `<div class="ntf-st${F.push_enabled ? '' : ' is-dim'}"><i style="color:${c.fg};background:${c.bg}">${c.code}</i><span><b>${c.label}</b><small>${c.sub}</small></span>
        ${k === 'daily' && on ? `<input class="fi ntf-time" type="time" aria-label="Reminder time" data-f="daily_reminder_time" value="${F.daily_reminder_time}">` : ''}
        ${sw(on, `aria-label="${c.label}" data-sact="type" data-k="${k}"`)}</div>`;
    }).join('');
    return `<div class="ntf-set">
      <label class="ntf-pushc${F.push_enabled ? ' is-on' : ''}"><input type="checkbox" data-sact="push"${F.push_enabled ? ' checked' : ''}><span><b>Push notifications</b><small>Alerts on your phone. Everything still shows in this list.</small></span></label>
      <span class="ntf-sec">WHAT TO SEND</span>${types}
      <span class="ntf-sec">QUIET HOURS</span>
      <div class="ntf-quiet">${sw(F.quiet_enabled, 'aria-label="Quiet hours" data-sact="quiet"')}<span>No alerts from</span><input class="fi ntf-time" type="time" aria-label="Quiet from" data-f="quiet_from" value="${F.quiet_from}"><span>to</span><input class="fi ntf-time" type="time" aria-label="Quiet to" data-f="quiet_to" value="${F.quiet_to}"></div>
      <p class="ntf-note">Times use this device’s time zone. Announcements from the Expense Lite team always come through.</p>
    </div>`;
  }
  function openSettings() {
    S.F = JSON.parse(JSON.stringify(S.prefs));
    openNtfModal({ icon: ICON.gear, title: 'Notification settings', sub: 'Choose what reaches your phone', body: `<div id="ntfSetBox">${settingsBody()}</div>`,
      foot: '<span class="skd-err" id="ntfErr"></span><button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button><button class="btn btn-p" type="button" id="ntfSave">Save settings</button>' });
    const box = $('ntfSetBox');
    const repaint = () => { box.innerHTML = settingsBody(); };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-sact]');
      if (!b) return;
      const a = b.dataset.sact;
      if (a === 'type') { S.F.type_prefs[b.dataset.k] = !S.F.type_prefs[b.dataset.k]; repaint(); }
      else if (a === 'quiet') { S.F.quiet_enabled = !S.F.quiet_enabled; repaint(); }
    });
    box.addEventListener('change', e => {
      if (e.target.dataset.sact === 'push') { S.F.push_enabled = !!e.target.checked; repaint(); return; }
      const f = e.target.dataset.f;
      if (f && e.target.value) S.F[f] = e.target.value;
    });
    $('ntfSave')?.addEventListener('click', async () => {
      const btn = $('ntfSave');
      btn.disabled = true; btn.textContent = 'Saving…';
      const F = S.F;
      const r = await savePrefs({ push_enabled: F.push_enabled, type_prefs: F.type_prefs, daily_reminder_time: F.daily_reminder_time, quiet_enabled: F.quiet_enabled, quiet_from: F.quiet_from, quiet_to: F.quiet_to });
      if (r?.error) { btn.disabled = false; btn.textContent = 'Save settings'; const err = $('ntfErr'); if (err) err.textContent = r.error; return; }
      S.prefs = normPrefs(r?.preferences || F);
      closeModal(); paint(); say('Settings saved');
    });
  }
  function openClear() {
    const n = S.items.filter(x => x.is_read).length;
    if (!n) { say('No read notifications', 'info'); return; }
    openNtfModal({ icon: '!', red: true, title: 'Clear read notifications?', sub: `${n} read`,
      body: `<div class="ntf-ctext"><b>Remove ${n} read notification${n === 1 ? '' : 's'}?</b><span>Unread ones stay. Nothing else in the app changes.</span></div>`,
      foot: `<span class="skd-err" id="ntfErr"></span><button class="btn btn-g" type="button" onclick="closeModal()">Cancel</button><button class="btn btn-p pln-danger" type="button" id="ntfClearGo">Clear ${n}</button>` });
    $('ntfClearGo')?.addEventListener('click', async () => {
      const btn = $('ntfClearGo');
      btn.disabled = true; btn.textContent = 'Clearing…';
      const r = await api('/api/notifications/clear-read', { method: 'POST', body: {} });
      if (!r?.success) { btn.disabled = false; btn.textContent = `Clear ${n}`; const err = $('ntfErr'); if (err) err.textContent = r?.error || 'Could not clear'; return; }
      S.items = S.items.filter(x => !x.is_read);
      setBadge(r?.unread); closeModal(); paint(); say('Read notifications cleared');
    });
  }

  // ── entry points ────────────────────────────────────────────────────────
  async function loadNotifications() {
    S.loading = true; paint();
    const [prefs, data] = await Promise.all([api('/api/notifications/preferences'), api('/api/notifications?limit=100&offset=0')]);
    if (prefs && !prefs.error) S.prefs = normPrefs(prefs.preferences);
    S.loading = false;
    if (data?.error) { paint(); say(data.error || 'Could not load notifications', 'error'); return; }
    S.items = Array.isArray(data?.notifications) ? data.notifications : [];
    setBadge(data?.unread);
    paint();
  }
  // app.js calls these when the badge / preferences refresh in the background.
  function ntfSyncUnread(n) { if (Number(n) !== S.unread && onPage()) loadNotifications(); }
  function ntfSyncPrefs(p) { S.prefs = normPrefs(p); paint(); }

  const api_ = { categoryOf, metaOf, normPrefs, t12, bucketOf, whenLabel, filterItems, groupItems, amountOf, headSub };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  Object.assign(root, { loadNotifications, ntfSyncUnread, ntfSyncPrefs });
})(typeof window !== 'undefined' ? window : globalThis);
