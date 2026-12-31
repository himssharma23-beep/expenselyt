// Sidebar menu: grouped pages, search (Ctrl K), pins, live badges, bell, profile menu,
// icon-only rail, tab strip for merged pages, and a bottom bar on phones.
// Loaded before app.js; reads app.js globals (currentTab, _currentUser, _userRole, ...) at run time.
(function (root) {
  const I = {
    dash: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z',
    exp: 'M7 4h10l2 3v13H5V7zM9 11h6M9 15h4',
    cap: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M8 12h8M12 8v8',
    ai: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
    plan: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4M8 14h3M13 14h3M8 17h3',
    bank: 'M3 9l9-5 9 5M5 10v7M10 10v7M14 10v7M19 10v7M3 20h18',
    card: 'M3 6h18v12H3zM3 10h18M7 15h4',
    emi: 'M5 19L19 5M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    rec: 'M20 11a8 8 0 0 0-14-5l-2 2M4 13a8 8 0 0 0 14 5l2-2M4 4v4h4M20 20v-4h-4',
    rep: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6',
    split: 'M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7',
    trip: 'M2 16l20-8-6 12-3-5zM13 15l-4 4',
    petrol: 'M4 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M3 20h11M5 9h7M14 9l3 1v7a1.5 1.5 0 0 0 3 0V8l-3-3',
    soc: 'M3 21V9l6-4 6 4v12M15 21V12h6v9M7 13h4M7 17h4M2 21h20',
    ten: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5',
    kids: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6',
    trk: 'M9 11l3 3 8-8M20 12v7H4V5h11',
    admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
    bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
    help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9l5 3-5 3z',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5',
    home: 'M3 11l9-7 9 7M5 10v10h14V10',
    more: 'M4 6h16M4 12h16M4 18h16',
    plus: 'M12 5v14M5 12h14',
  };

  // [key, label, icon, badge kind]. A key is a tab, or a merged page from MERGED.
  const GROUPS = [
    { id: 'main', l: '', items: [['dashboard', 'Dashboard', I.dash], ['expenses', 'Expenses', I.exp], ['smartcapture', 'Smart capture', I.cap], ['ailookup', 'Ask AI', I.ai]] },
    { id: 'money', l: 'Money', items: [['planner', 'Planner', I.plan, 'due'], ['banks', 'Bank accounts', I.bank], ['creditcards', 'Credit cards', I.card, 'cards'], ['emis', 'EMIs', I.emi], ['recurring', 'Recurring', I.rec], ['reports', 'Reports', I.rep]] },
    { id: 'friends', l: 'Friends & trips', items: [['livesplit', 'Live Split', I.split, 'owe'], ['trips', 'Trips', I.trip], ['petroldivide', 'Divide petrol', I.petrol]] },
    { id: 'home', l: 'Home & family', items: [['societies', 'Societies', I.soc, 'soc'], ['tenants', 'Tenants', I.ten, 'ten'], ['schoolkids', 'School kids', I.kids], ['trackers', 'Trackers', I.trk]] },
    { id: 'admin', l: 'Admin', items: [['admin', 'Admin panel', I.admin]] },
  ];
  // Merged pages: one menu entry, a tab strip on top of the page.
  const MERGED = {
    emis: { l: 'EMIs', tabs: [['emitracker', 'My EMIs'], ['friendemis', 'Friend EMIs'], ['emi', 'EMI calculator']] },
    trackers: { l: 'Trackers', tabs: [['tracker', 'Daily tracker'], ['habittracker', 'Habit tracker']] },
  };
  // Old names still find the page in search.
  const ALIASES = {
    ailookup: 'ai lookup question', livesplit: 'split friends owe', trips: 'own trips travel', emis: 'my emis friend emis emi calc calculator loan',
    trackers: 'daily tracker habit tracker', creditcards: 'cards bills', banks: 'bank fd deposits', petroldivide: 'fuel', schoolkids: 'school fees',
    smartcapture: 'sms scan capture', reports: 'export pdf', admin: 'users plans',
  };
  const MAIN_KEYS = GROUPS[0].items.map((i) => i[0]);
  const ITEMS = {};
  GROUPS.forEach((g) => g.items.forEach((i) => { ITEMS[i[0]] = i; }));

  // ── pure helpers (tested) ────────────────────────────────────────────────
  function navKey(tab) {
    for (const k of Object.keys(MERGED)) if (MERGED[k].tabs.some((t) => t[0] === tab)) return k;
    return tab;
  }
  function mergedTabs(key, can) { return MERGED[key] ? MERGED[key].tabs.filter((t) => can(t[0])) : []; }
  function canKey(key, can) { return MERGED[key] ? mergedTabs(key, can).length > 0 : can(key); }
  // Which tab a menu entry opens: the last tab used on a merged page, else its first open tab.
  function targetTab(key, can, last) {
    if (!MERGED[key]) return key;
    const tabs = mergedTabs(key, can).map((t) => t[0]);
    return tabs.includes(last) ? last : (tabs[0] || '');
  }
  function matches(key, q) {
    const it = ITEMS[key];
    return !!it && `${it[1]} ${ALIASES[key] || ''}`.toLowerCase().includes(q);
  }
  // Groups as they should show. opts: { can, pins, collapsed, q, rail }.
  function buildGroups(opts) {
    const can = opts.can, q = String(opts.q || '').trim().toLowerCase(), rail = !!opts.rail;
    const ok = (k) => canKey(k, can);
    if (q) {
      const hits = GROUPS.flatMap((g) => g.items.map((i) => i[0])).filter((k) => ok(k) && matches(k, q));
      return [{ id: 'results', l: 'Results', head: true, exp: true, fold: false, items: hits }];
    }
    const pins = (opts.pins || []).filter((k) => ITEMS[k] && ok(k) && !MAIN_KEYS.includes(k));
    const out = [];
    GROUPS.forEach((g, gi) => {
      if (gi === 1 && !rail && pins.length) out.push({ id: 'pinned', l: 'Pinned', head: true, exp: true, fold: false, items: pins });
      const items = g.items.map((i) => i[0]).filter((k) => ok(k) && (rail || g.id === 'main' || !pins.includes(k)));
      if (!items.length) return;
      out.push({ id: g.id, l: g.l, head: !!g.l, exp: rail || !(opts.collapsed || {})[g.id], fold: !!g.l, items });
    });
    return out;
  }
  function relTime(iso, now) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const m = Math.round(((now || Date.now()) - t) / 60000);
    if (m < 1) return 'Just now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    const d = Math.round(m / 1440);
    return d === 1 ? 'Yesterday' : `${d} days ago`;
  }

  // ── state ────────────────────────────────────────────────────────────────
  const S = { q: '', pop: '', ready: false, notifs: null, badges: { due: 0, cards: 0, owe: 0 }, badgesAt: 0, pref: { pins: [], collapsed: {}, rail: false, last: {} } };
  // app.js exposes its page state through window.__navState().
  const g = (n, d) => { const st = typeof root.__navState === 'function' ? root.__navState() : {}; return st[n] == null ? d : st[n]; };
  const can = (tab) => (typeof root.canAccessTab === 'function' ? !!root.canAccessTab(tab) : true);
  const cur = () => g('currentTab', 'dashboard');
  const user = () => g('_currentUser', null) || {};
  const e = (v) => (typeof root.escHtml === 'function' ? root.escHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const svg = (d, sz = 16) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;
  const prefKey = () => `em.nav.${user().id || 'anon'}`;
  const isPhone = () => root.innerWidth <= 768;
  function loadPref() {
    try { const p = JSON.parse(root.localStorage.getItem(prefKey()) || 'null'); if (p) S.pref = { pins: [], collapsed: {}, rail: false, last: {}, ...p }; } catch (_e) {}
  }
  function savePref() { try { root.localStorage.setItem(prefKey(), JSON.stringify(S.pref)); } catch (_e) {} }
  const money = (v) => (root.DashboardUi ? root.DashboardUi.compact(v) : `₹${Math.round(v)}`);
  const unread = () => Math.max(0, Number(g('_notificationUnread', 0)) || 0);
  const approvals = () => g('_approvalBadgeCounts', {}) || {};

  function badgeFor(key) {
    const b = S.badges, a = approvals(), kind = (ITEMS[key] || [])[3];
    if (kind === 'due' && b.due > 0.5) return { t: money(b.due), c: 'is-gold', title: `${money(b.due)} left to pay this month` };
    if (kind === 'cards' && b.cards > 0) return { t: String(b.cards), c: 'is-soft', title: `${b.cards} card bill${b.cards === 1 ? '' : 's'} due` };
    if (kind === 'owe' && b.owe > 0) return { dot: 'is-red', title: `You owe ${b.owe} friend${b.owe === 1 ? '' : 's'}` };
    const n = kind === 'soc' ? Number(a.societies || 0) : kind === 'ten' ? Number(a.tenants || 0) : 0;
    if (n > 0) return { t: n > 99 ? '99+' : String(n), c: 'is-red', title: `${n} waiting for approval` };
    return null;
  }

  // ── render ───────────────────────────────────────────────────────────────
  function itemHtml(key, rail) {
    const it = ITEMS[key], on = navKey(cur()) === key, b = badgeFor(key), pinned = S.pref.pins.includes(key);
    const canPin = !rail && !MAIN_KEYS.includes(key);
    const dot = b && (b.dot || rail) ? `<i class="sbx-dot ${b.dot || b.c}"></i>` : '';
    const pill = b && b.t && !rail ? `<em class="sbx-pill ${b.c}" title="${e(b.title)}">${e(b.t)}</em>` : '';
    return `<div class="sbx-row${on ? ' on' : ''}">
      <button type="button" class="sbx-it" data-sb="go" data-k="${key}" data-tab="${key}"${on ? ' aria-current="page"' : ''} title="${e(rail ? it[1] : (b && b.title) || '')}">
        <span class="sbx-ic">${svg(it[2])}${dot}</span><span class="sbx-l">${e(it[1])}</span>${pill}
      </button>${canPin ? `<button type="button" class="sbx-pin${pinned ? ' on' : ''}" data-sb="pin" data-k="${key}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${e(it[1])}" title="${pinned ? 'Unpin' : 'Pin to the top'}">★</button>` : ''}
    </div>`;
  }
  function navHtml() {
    const rail = railOn();
    const groups = buildGroups({ can, pins: S.pref.pins, collapsed: S.pref.collapsed, q: S.q, rail });
    const body = groups.map((gr, i) => {
      const head = gr.head && !rail
        ? (gr.fold ? `<button type="button" class="sbx-gh" data-sb="grp" data-g="${gr.id}" aria-expanded="${gr.exp}"><span>${e(gr.l)}</span><i class="${gr.exp ? '' : 'is-shut'}">▾</i></button>` : `<div class="sbx-gh is-static"><span>${e(gr.l)}</span></div>`)
        : (rail && i > 0 ? '<hr class="sbx-hr">' : '');
      return `<div class="sbx-grp">${head}${gr.exp ? gr.items.map((k) => itemHtml(k, rail)).join('') : ''}</div>`;
    }).join('');
    const none = S.q && !groups[0].items.length ? `<div class="sbx-none">No page called “${e(S.q)}”</div>` : '';
    return body + none;
  }
  function avatarHtml(cls) {
    const u = user(), ini = String(u.display_name || u.username || 'U').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    return u.avatar_url
      ? `<span class="${cls}"><img src="${e(u.avatar_url)}" alt="" onerror="this.remove()"><b>${e(ini)}</b></span>`
      : `<span class="${cls}"><b>${e(ini)}</b></span>`;
  }
  function railOn() { return !!S.pref.rail && !isPhone(); }
  function render() {
    const el = root.document.getElementById('sidebar');
    if (!el || !S.ready) return;
    const u = user(), rail = railOn(), n = unread(), admin = g('_userRole', 'user') === 'admin';
    el.classList.add('sbx');
    el.classList.toggle('is-rail', rail);
    root.document.body.classList.toggle('sbx-railed', rail);
    const bell = can('notifications') ? `<button type="button" class="sbx-ib sbx-bell" data-sb="bell" aria-label="Notifications, ${n} unread" aria-expanded="${S.pop === 'bell'}">${svg(I.bell)}${n ? `<em>${n > 99 ? '99+' : n}</em>` : ''}</button>` : '';
    el.innerHTML = `
      <div class="sbx-brand">
        <img src="/favicon.svg" alt="Expense Lite AI" width="34" height="34">
        <span class="sbx-bt"><b>Expense Lite AI</b><small>TRACK · PLAN · ASK AI</small></span>
        ${bell}
      </div>
      <div class="sbx-tools">
        <label class="sbx-q">${svg(I.search, 14)}<input id="sbxQ" type="search" placeholder="Search pages…" aria-label="Search menu" autocomplete="off" value="${e(S.q)}"><kbd>Ctrl K</kbd></label>
        ${can('expenses') ? `<button type="button" class="sbx-add" data-sb="add" title="Add expense" aria-label="Add expense"><b>+</b><span>Add expense</span></button>` : ''}
      </div>
      <div class="sbx-nav" id="sbxNav">${navHtml()}</div>
      <div class="sbx-foot">
        ${can('videos') ? `<button type="button" class="sbx-it sbx-help" data-sb="help" title="Help &amp; videos"><span class="sbx-ic">${svg(I.help)}</span><span class="sbx-l">Help &amp; videos</span></button>` : ''}
        <button type="button" class="sbx-me" data-sb="me" aria-haspopup="menu" aria-expanded="${S.pop === 'me'}" title="${e(u.display_name || 'Profile')}">
          ${avatarHtml('sbx-av')}
          <span class="sbx-mt"><span class="sbx-mn"><b>${e(u.display_name || 'Profile')}</b>${admin ? '<i>ADMIN</i>' : ''}</span><small>${e(u.email || u.username || '')}</small></span>
          <span class="sbx-dots" aria-hidden="true">⋯</span>
        </button>
        <button type="button" class="sbx-rail" data-sb="rail" aria-label="${rail ? 'Expand menu' : 'Collapse menu'}" title="${rail ? 'Expand menu' : 'Collapse menu'}"><span>«</span><span class="sbx-l">Collapse</span></button>
      </div>`;
    const q = el.querySelector('#sbxQ');
    q.addEventListener('input', () => { S.q = q.value; const nav = root.document.getElementById('sbxNav'); if (nav) nav.innerHTML = navHtml(); });
    q.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { S.q = ''; q.value = ''; root.document.getElementById('sbxNav').innerHTML = navHtml(); q.blur(); }
      if (ev.key === 'Enter') { const first = el.querySelector('#sbxNav [data-sb="go"]'); if (first) first.click(); }
    });
    renderBar();
    renderTop();
  }
  function renderCounts() {
    if (!S.ready) return;
    const nav = root.document.getElementById('sbxNav');
    const bell = root.document.querySelector('#sidebar .sbx-bell');
    if (bell) {
      const n = unread();
      bell.setAttribute('aria-label', `Notifications, ${n} unread`);
      bell.innerHTML = `${svg(I.bell)}${n ? `<em>${n > 99 ? '99+' : n}</em>` : ''}`;
    }
    if (nav) nav.innerHTML = navHtml();
    renderTop();
  }

  // Phone: top bar title and bell, bottom bar.
  function renderTop() {
    const t = root.document.getElementById('sbxMTitle');
    const k = navKey(cur());
    if (t) t.textContent = MERGED[k] ? MERGED[k].l : (ITEMS[k] ? ITEMS[k][1] : 'Expense Lite AI');
    const mb = root.document.getElementById('sbxMBell');
    if (mb) {
      mb.hidden = !can('notifications');
      mb.innerHTML = `${svg(I.bell, 18)}${unread() ? '<i></i>' : ''}`;
      mb.setAttribute('aria-label', `Notifications, ${unread()} unread`);
    }
  }
  function renderBar() {
    let bar = root.document.getElementById('sbxBar');
    if (!bar) {
      bar = root.document.createElement('nav');
      bar.id = 'sbxBar';
      bar.className = 'sbx-bar';
      bar.setAttribute('aria-label', 'App');
      bar.addEventListener('click', onBar);
      root.document.body.appendChild(bar);
      root.document.body.classList.add('has-sbx-bar');
    }
    const k = navKey(cur());
    const split = can('livesplit') ? ['livesplit', 'Split', I.split] : can('planner') ? ['planner', 'Planner', I.plan] : null;
    const tabs = [['dashboard', 'Home', I.home], can('expenses') ? ['expenses', 'Expenses', I.exp] : null, can('expenses') ? ['+', '', I.plus] : null, split, ['more', 'More', I.more]].filter(Boolean);
    bar.style.gridTemplateColumns = `repeat(${tabs.length}, minmax(0, 1fr))`;
    bar.innerHTML = tabs.map(([key, l, d]) => {
      if (key === '+') return `<button type="button" class="sbx-fab" data-bar="+" aria-label="Add expense">${svg(d, 20)}</button>`;
      const on = key === k;
      const dot = key === 'livesplit' && S.badges.owe > 0 ? '<i class="sbx-dot is-red"></i>' : '';
      return `<button type="button" data-bar="${key}"${on ? ' class="on" aria-current="page"' : ''}><span>${svg(d, 16)}${dot}</span>${e(l)}</button>`;
    }).join('');
  }
  function onBar(ev) {
    const b = ev.target.closest('[data-bar]');
    if (!b) return;
    const k = b.getAttribute('data-bar');
    if (k === '+') quickAdd();
    else if (k === 'more') { if (typeof root.toggleSidebar === 'function') root.toggleSidebar(true); }
    else go(k);
  }

  // Tab strip for merged pages (EMIs, Trackers).
  function renderPageTabs() {
    const mount = root.document.getElementById('pageTabs');
    if (!mount) return;
    const tab = cur(), k = navKey(tab), tabs = mergedTabs(k, can);
    const show = !!MERGED[k] && tabs.length > 1;
    root.document.body.classList.toggle('has-ptabs', show);
    if (!show) { mount.hidden = true; mount.innerHTML = ''; return; }
    mount.hidden = false;
    mount.innerHTML = `<div class="sbx-pt" role="tablist" aria-label="${e(MERGED[k].l)}"><b>${e(MERGED[k].l)}</b>${tabs.map(([t, l]) => `<button type="button" role="tab" aria-selected="${t === tab}" data-pt="${t}"${t === tab ? ' class="on"' : ''}>${e(l)}</button>`).join('')}</div>`;
  }

  // ── actions ──────────────────────────────────────────────────────────────
  function go(key) {
    const tab = targetTab(key, can, S.pref.last[key]);
    closePop();
    if (!tab || typeof root.switchTab !== 'function') return;
    if (S.q) { S.q = ''; }
    root.switchTab(tab);
  }
  function setActive(tab) {
    const k = navKey(tab);
    if (MERGED[k] && S.pref.last[k] !== tab) { S.pref.last[k] = tab; savePref(); }
    renderPageTabs();
    if (!S.ready) return;
    renderCounts();
    renderBar();
    refreshBadges();
  }
  function quickAdd() {
    closePop();
    if (root.innerWidth <= 768 && typeof root.toggleSidebar === 'function') root.toggleSidebar(false);
    if (root.DashboardUi && typeof root.DashboardUi.openQuickAdd === 'function') root.DashboardUi.openQuickAdd();
    else if (typeof root.showExpenseForm === 'function') root.showExpenseForm();
  }
  function openSearch() {
    if (isPhone()) { if (typeof root.toggleSidebar === 'function') root.toggleSidebar(true); }
    else if (S.pref.rail) { S.pref.rail = false; savePref(); render(); }
    const q = root.document.getElementById('sbxQ');
    if (q) { q.focus(); q.select(); }
  }
  async function logoutAsk() {
    closePop();
    const ok = typeof root.confirmDialog === 'function'
      ? await root.confirmDialog('You’ll need your password or an OTP to sign back in on this device.', { title: 'Log out?', confirmText: 'Log out', cancelText: 'Stay', icon: '⎋' })
      : root.confirm('Log out?');
    if (ok && typeof root.logout === 'function') root.logout();
  }

  // ── pop-overs: bell and profile menu ─────────────────────────────────────
  function closePop() {
    if (!S.pop) return;
    S.pop = '';
    const p = root.document.getElementById('sbxPop');
    if (p) p.remove();
    root.document.querySelectorAll('[data-sb="bell"],[data-sb="me"],#sbxMBell').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  function openPop(kind, anchor) {
    if (S.pop === kind) { closePop(); return; }
    closePop();
    S.pop = kind;
    anchor.setAttribute('aria-expanded', 'true');
    const p = root.document.createElement('div');
    p.id = 'sbxPop';
    p.className = `sbx-pop is-${kind}`;
    root.document.body.appendChild(p);
    p.addEventListener('click', onPopClick);
    paintPop();
    place(p, anchor, kind);
    if (kind === 'bell') loadNotifs();
  }
  function place(p, anchor, kind) {
    const r = anchor.getBoundingClientRect(), w = p.offsetWidth, vw = root.innerWidth, vh = root.innerHeight;
    const left = Math.max(8, Math.min(r.left, vw - w - 8));
    p.style.left = `${left}px`;
    if (kind === 'me') p.style.bottom = `${Math.max(8, vh - r.top + 8)}px`;
    else p.style.top = `${Math.min(r.bottom + 8, vh - 80)}px`;
    if (kind === 'bell' && isPhone()) { p.style.left = '8px'; p.style.right = '8px'; p.style.width = 'auto'; }
  }
  function paintPop() {
    const p = root.document.getElementById('sbxPop');
    if (!p) return;
    if (S.pop === 'me') {
      p.setAttribute('role', 'menu');
      p.innerHTML = [['profile', '👤', 'Profile settings'], ['dev', '🔐', 'Logged-in devices'], can('videos') ? ['help', '▶', 'Help & videos'] : null, ['out', '⎋', 'Log out']].filter(Boolean)
        .map(([k, i, l]) => `<button type="button" role="menuitem" data-pop="${k}"${k === 'out' ? ' class="is-out"' : ''}><span>${i}</span>${e(l)}</button>`).join('');
      return;
    }
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Notifications');
    const list = S.notifs;
    const rows = list == null ? '<div class="sbx-pe">Loading…</div>'
      : !list.length ? '<div class="sbx-pe">You’re all caught up.</div>'
        : list.map((x, i) => `<button type="button" class="sbx-pn${x.is_read ? '' : ' is-new'}" data-pop="n-${i}"><i></i><span><b>${e(x.title || 'Notification')}</b><small>${e(x.body || '')}</small><em>${e(relTime(x.created_at))}</em></span></button>`).join('');
    p.innerHTML = `<div class="sbx-ph"><b>Notifications</b>${unread() ? '<button type="button" data-pop="readall">Mark all read</button>' : ''}</div>${rows}<button type="button" class="sbx-pall" data-pop="all">Open all notifications</button>`;
  }
  async function loadNotifs() {
    S.notifs = null;
    const r = await root.api('/api/notifications?limit=5&offset=0').catch(() => null);
    S.notifs = r && Array.isArray(r.notifications) ? r.notifications.slice(0, 5) : [];
    if (S.pop === 'bell') paintPop();
  }
  async function onPopClick(ev) {
    const b = ev.target.closest('[data-pop]');
    if (!b) return;
    const k = b.getAttribute('data-pop');
    if (k === 'profile' || k === 'dev') { closePop(); if (typeof root.showProfileSettings === 'function') root.showProfileSettings(k === 'dev' ? 'dev' : undefined); }
    else if (k === 'help') { closePop(); go('videos'); }
    else if (k === 'out') logoutAsk();
    else if (k === 'all') { closePop(); go('notifications'); }
    else if (k === 'readall') {
      const r = await root.api('/api/notifications/read-all', { method: 'POST', body: { is_read: true } });
      if (r && !r.error) {
        (S.notifs || []).forEach((x) => { x.is_read = true; });
        if (typeof root.setNotificationUnread === 'function') root.setNotificationUnread(0);
        if (typeof root.toast === 'function') root.toast('All caught up', 'success');
        paintPop();
      }
    } else if (k.startsWith('n-')) {
      const x = (S.notifs || [])[Number(k.slice(2))];
      if (!x) return;
      closePop();
      if (!x.is_read) {
        root.api(`/api/notifications/${x.id}/read`, { method: 'PUT', body: { is_read: true } })
          .then(() => { if (typeof root.refreshNotificationUnreadCount === 'function') root.refreshNotificationUnreadCount(); }).catch(() => {});
      }
      const tab = typeof root.getNotificationTargetTab === 'function' ? root.getNotificationTargetTab(x) : '';
      go(tab && canKey(navKey(tab), can) ? tab : 'notifications');
    }
  }

  // ── badges ───────────────────────────────────────────────────────────────
  // Planner: left to pay this month. Credit cards: bills due. Live Split: friends you owe.
  async function refreshBadges(force) {
    if (!S.ready || (!force && Date.now() - S.badgesAt < 60000)) return;
    S.badgesAt = Date.now();
    const today = new Date(), ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const jobs = [];
    if (can('planner') && root.PlannerUi) {
      jobs.push(root.api(`/api/planner/monthly?month=${ym}`).then((raw) => {
        if (!raw || raw.error) return;
        const m = root.PlannerUi.buildModel(raw, false, ym, {});
        S.badges.due = Math.max(0, Number(m.remaining) || 0);
        S.badges.cards = (m.unpaid || []).filter((i) => i.type === 'card' && i.left > 0.5).length;
      }).catch(() => {}));
    }
    if (can('livesplit') && cur() !== 'dashboard') {
      jobs.push(root.api(`/api/dashboard?year=${today.getFullYear()}`).then((d) => { if (d && !d.error) S.badges.owe = Number(d.oweCount || 0) || (Number(d.totalOwe) > 0.5 ? 1 : 0); }).catch(() => {}));
    }
    await Promise.all(jobs);
    renderCounts();
    renderBar();
  }
  // The dashboard already loads these numbers; it passes them here so nothing is fetched twice.
  function setBadges(b) {
    Object.assign(S.badges, b || {});
    if (S.ready) { renderCounts(); renderBar(); }
  }

  // ── events ───────────────────────────────────────────────────────────────
  function onClick(ev) {
    const b = ev.target.closest('[data-sb]');
    if (!b) return;
    const k = b.getAttribute('data-sb'), key = b.getAttribute('data-k');
    if (k === 'go') go(key);
    else if (k === 'pin') {
      const pins = S.pref.pins, on = pins.includes(key);
      S.pref.pins = on ? pins.filter((x) => x !== key) : pins.concat(key);
      savePref();
      renderCounts();
      if (typeof root.toast === 'function') root.toast(on ? `${ITEMS[key][1]} unpinned` : `${ITEMS[key][1]} pinned to the top`, 'success');
    } else if (k === 'grp') {
      const id = b.getAttribute('data-g');
      S.pref.collapsed[id] = !S.pref.collapsed[id];
      savePref();
      renderCounts();
    } else if (k === 'bell') openPop('bell', b);
    else if (k === 'me') openPop('me', b);
    else if (k === 'add') quickAdd();
    else if (k === 'help') go('videos');
    else if (k === 'rail') { S.pref.rail = !S.pref.rail; savePref(); closePop(); render(); }
  }
  function init() {
    const doc = root.document, el = doc.getElementById('sidebar');
    if (!el) return;
    loadPref();
    S.ready = true;
    if (!S.bound) {
      S.bound = true;
      el.addEventListener('click', onClick);
      doc.addEventListener('click', (ev) => {
        if (!S.pop) return;
        if (ev.target.closest('#sbxPop,[data-sb="bell"],[data-sb="me"],#sbxMBell')) return;
        closePop();
      });
      doc.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 'k') { ev.preventDefault(); openSearch(); }
        else if (ev.key === 'Escape' && S.pop) closePop();
      });
      const mb = doc.getElementById('sbxMBell');
      if (mb) mb.addEventListener('click', () => openPop('bell', mb));
      const pt = doc.getElementById('pageTabs');
      if (pt) pt.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pt]'); if (b && typeof root.switchTab === 'function') root.switchTab(b.getAttribute('data-pt')); });
      let wasPhone = isPhone();
      root.addEventListener('resize', () => { if (isPhone() !== wasPhone) { wasPhone = isPhone(); closePop(); render(); } });
    }
    render();
    renderPageTabs();
    refreshBadges(true);
  }

  const api_ = { GROUPS, MERGED, ITEMS, navKey, mergedTabs, canKey, targetTab, buildGroups, relTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.SidebarUi = Object.assign({}, api_, { init, render, renderCounts, setActive, refreshBadges, setBadges, quickAdd, openSearch });
})(typeof window !== 'undefined' ? window : globalThis);
