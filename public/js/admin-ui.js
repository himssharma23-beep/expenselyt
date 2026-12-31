/* Admin panel — compact redesign (adm- prefix).
 * Loaded before app.js. Uses app.js globals at call time (api, toast, openModal,
 * closeModal, escHtml, fmtDate, adminSection, _adminUsersData …). All saves and
 * deletes still go through the existing app.js functions (adminCreateUser,
 * adminSaveUser, adminSaveSub, saveAdminCurrency, adminSavePlan …), so the
 * modal inputs keep the element ids those functions read. */
(function (root) {
  'use strict';

  const TILES = ['#1B5E3F', '#2F55B5', '#B4533A', '#8E5BA8', '#C27C0E', '#2F7A6B'];
  const M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY = 86400000;

  // ── small pure helpers (exported for tests) ──────────────────────────────
  function e(v) { return typeof escHtml === 'function' ? escHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function js(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n').replace(/</g, '\\x3c'); }
  function num(n) { return Number(n || 0).toLocaleString('en-IN'); }
  function ini(name) {
    return String(name || '?').trim().split(/\s+/).filter(Boolean).map((w) => w.charAt(0)).slice(0, 2).join('').toUpperCase() || '?';
  }
  function tileFor(key) {
    const s = String(key || '');
    let h = 0;
    for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return TILES[h % TILES.length];
  }
  function dateOnly(v) {
    if (!v) return '';
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = new Date(v);
    return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function fd(v) {
    const iso = dateOnly(v);
    if (!iso) return '—';
    const a = iso.split('-');
    return `${a[2]} ${M3[Number(a[1]) - 1]} ${a[0]}`;
  }
  function daysSince(v, now) {
    const iso = dateOnly(v);
    if (!iso) return Infinity;
    return Math.floor(((now || Date.now()) - Date.parse(`${iso}T00:00:00Z`)) / DAY);
  }
  function fmtRate(r) {
    const n = Number(r || 0);
    if (!n) return '0';
    if (n >= 1) return String(Number(n.toFixed(4)));
    return n.toPrecision(3);
  }
  function limitLabel(enabled, limit, period) {
    const n = Number(limit);
    if (!enabled || n === 0) return 'Off';
    if (n === -1) return 'Unlimited';
    return `${n}/${period || 'day'}`;
  }
  function deviceLabel(ua) {
    const s = String(ua || '');
    if (/ExpenselytSociety/i.test(s)) return 'iOS society app';
    if (/ExpenselytTenant/i.test(s)) return 'iOS tenant app';
    if (/okhttp|Expo/i.test(s)) return 'Android app';
    if (/iPhone|iPad/i.test(s)) return 'iPhone browser';
    if (/Android/i.test(s)) return 'Android browser';
    if (!s) return 'Unknown device';
    return 'Browser';
  }
  function userStatus(u) {
    if (u?.deleted_at) return 'deleted';
    return u?.is_active ? 'active' : 'inactive';
  }
  function filterUsers(list, filter, q) {
    const s = String(q || '').trim().toLowerCase();
    return (list || []).filter((u) => {
      if (filter && filter !== 'all' && userStatus(u) !== filter) return false;
      if (!s) return true;
      return [u.display_name, u.username, u.email, u.mobile].join(' ').toLowerCase().includes(s);
    });
  }
  function userCounts(list) {
    const c = { all: 0, active: 0, inactive: 0, deleted: 0 };
    (list || []).forEach((u) => { c.all += 1; c[userStatus(u)] += 1; });
    return c;
  }
  function intentGroup(key) {
    const k = String(key || '');
    if (/friend|owe|trip/.test(k)) return 'Friends & trips';
    if (/card|emi|recurring|bank|financial/.test(k)) return 'Cards & money';
    return 'Spending';
  }
  function aiTotals(report) {
    const r = report || {};
    const byDay = Array.isArray(r.fallback_by_day) ? r.fallback_by_day : [];
    const total = byDay.reduce((s, d) => s + Number(d.total_count || 0), 0);
    const fallback = byDay.reduce((s, d) => s + Number(d.fallback_count || 0), 0);
    return {
      total,
      fallback,
      answered: Math.max(0, total - fallback),
      unknown: (r.unknown_intents || []).length,
      attention: (r.unresolved_queries || []).length,
    };
  }

  // ── shared UI bits ───────────────────────────────────────────────────────
  const IC = {
    shield: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#F6D88F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    down: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
    dots: '<svg width="13" height="13" viewBox="0 0 24 24" fill="#33443A" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
    edit: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#1B5E3F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    bin: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>',
  };
  function chip(label, fg, bg, extra) { return `<span class="adm-chip${extra ? ` ${extra}` : ''}" style="color:${fg};background:${bg}">${e(label)}</span>`; }
  function seg(items, current, onclick, label) {
    return `<div class="adm-seg" role="group" aria-label="${e(label || 'Filter')}">${items.map(([v, l]) => {
      const on = String(current) === String(v);
      return `<button type="button" class="adm-seg-b${on ? ' is-on' : ''}" aria-pressed="${on}" onclick="${onclick(v)}">${e(l)}</button>`;
    }).join('')}</div>`;
  }
  function kpi(l, v, s, c, vc) {
    return `<div class="adm-kpi" style="border-top-color:${c || '#1B5E3F'}"><span>${e(l)}</span><b class="adm-mono"${vc ? ` style="color:${vc}"` : ''}>${e(v)}</b><small>${e(s || '')}</small></div>`;
  }
  function ibtn(icon, label, onclick) {
    return `<button type="button" class="adm-ib" aria-label="${e(label)}" title="${e(label)}" onclick="${onclick}">${icon}</button>`;
  }
  function content() { return document.getElementById('adminContent'); }

  function openAdmModal({ icon, red, title, sub, body, foot, wide }) {
    root.__modalClassName = `pln-modal skd-modal adm-modal${wide ? ' adm-modal-wide' : ''}`;
    const head = `<span class="skd-mh"><span class="skd-mh-ic${red ? ' is-red' : ''}">${icon}</span><span class="skd-mh-t"><b>${e(title)}</b>${sub ? `<small>${e(sub)}</small>` : ''}</span></span>`;
    openModal(head, `${body}<div class="emt-pay-actions skd-foot adm-mfoot">${foot}</div>`);
  }
  // Chip groups that write into a hidden field the app.js save functions read.
  function pickGroup(fieldId, value, options, label) {
    return `<div class="adm-pick" role="group" aria-label="${e(label)}">${options.map(([v, l, s]) => {
      const on = String(value) === String(v);
      return `<button type="button" class="adm-pk${on ? ' is-on' : ''}${s ? ' has-sub' : ''}" aria-pressed="${on}" data-f="${e(fieldId)}" data-v="${e(v)}" onclick="admPick(this)"><b>${e(l)}</b>${s ? `<small>${e(s)}</small>` : ''}</button>`;
    }).join('')}</div><input type="hidden" id="${e(fieldId)}" value="${e(value)}">`;
  }
  function admPick(el) {
    if (!el || el.disabled) return;
    const f = el.getAttribute('data-f');
    const input = document.getElementById(f);
    if (input) {
      input.value = el.getAttribute('data-v');
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const grp = el.closest('.adm-pick');
    if (grp) grp.querySelectorAll('.adm-pk').forEach((b) => { const on = b === el; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
  }

  // ── header (hero + KPIs + tabs) ──────────────────────────────────────────
  const TABS = [['users', 'Users'], ['societies', 'Societies'], ['expense_stats', 'Expense stats'], ['public_stats', 'Public stats'], ['plans', 'Plans'], ['subscriptions', 'Subscriptions'], ['currencies', 'Currencies'], ['notifications', 'Notifications'], ['portal_access', 'Portal access'], ['ai', 'AI learning']];
  const head = { at: 0, busy: false, users: null, active: null, items: null, subs: null, plans: null, socs: null, members: null, curs: null };

  function headCount(key) {
    if (key === 'users') return head.users;
    if (key === 'societies') return head.socs;
    if (key === 'plans') return head.plans;
    if (key === 'subscriptions') return head.subs;
    if (key === 'currencies') return head.curs;
    return null;
  }
  function kpisHtml() {
    const d = (v) => (v == null ? '…' : num(v));
    const cards = [
      ['USERS', d(head.users), head.active == null ? 'all accounts' : `${num(head.active)} active`],
      ['EXPENSE ITEMS', d(head.items), 'saved by users'],
      ['SUBSCRIPTIONS', d(head.subs), head.plans == null ? '' : `${head.plans} plan${head.plans === 1 ? '' : 's'}`],
      ['SOCIETIES', d(head.socs), head.members == null ? '' : `${num(head.members)} members`],
    ];
    return cards.map(([l, v, s]) => `<div class="adm-hk"><span>${l}</span><b class="adm-mono">${e(v)}</b><small>${e(s)}</small></div>`).join('');
  }
  function paintHead() {
    const k = document.getElementById('admKpis');
    if (k) k.innerHTML = kpisHtml();
    document.querySelectorAll('[data-admn]').forEach((el) => {
      const v = headCount(el.getAttribute('data-admn'));
      el.textContent = v == null ? '' : num(v);
      el.hidden = v == null;
    });
  }
  function setHead(patch) { Object.assign(head, patch); paintHead(); }
  async function refreshHead(force) {
    if (head.busy || (!force && Date.now() - head.at < 60000)) { paintHead(); return; }
    head.busy = true;
    try {
      const [pub, subs, socs, plans, curs] = await Promise.all([
        api('/api/admin/public-stats'), api('/api/admin/subscriptions'), api('/api/admin/societies'), api('/api/admin/plans'), api('/api/admin/currencies'),
      ]);
      const st = pub?.stats || {};
      const socList = Array.isArray(socs?.societies) ? socs.societies : [];
      setHead({
        at: Date.now(),
        users: head.users != null ? head.users : (st.unique_users != null ? Number(st.unique_users) : null),
        items: st.expense_items != null ? Number(st.expense_items) : head.items,
        subs: Array.isArray(subs?.subscriptions) ? subs.subscriptions.length : head.subs,
        socs: socList.length,
        members: socList.reduce((s, x) => s + Number(x.member_count || 0), 0),
        plans: Array.isArray(plans?.plans) ? plans.plans.length : head.plans,
        curs: Array.isArray(curs?.currencies) ? curs.currencies.length : head.curs,
      });
    } catch (_) {
      paintHead();
    } finally {
      head.busy = false;
    }
  }

  function renderAdminShell() {
    const me = (typeof _currentUser !== 'undefined' && _currentUser) ? (_currentUser.display_name || _currentUser.username || '') : '';
    const tabs = TABS.map(([k, l]) => {
      const on = adminSection === k;
      const n = headCount(k);
      return `<button type="button" role="tab" aria-selected="${on}" class="adm-tab${on ? ' is-on' : ''}" onclick="admGo('${k}')">${l}<span class="adm-tab-n adm-mono" data-admn="${k}"${n == null ? ' hidden' : ''}>${n == null ? '' : num(n)}</span></button>`;
    }).join('');
    document.getElementById('main').innerHTML = `
      <div class="tab-content adm">
        <div class="adm-hero">
          <div class="adm-hero-top">
            <span class="adm-hero-ic">${IC.shield}</span>
            <div class="adm-hero-t"><b>Admin panel</b><small>Expense Lite AI${me ? ` · signed in as ${e(me)} (admin)` : ''}</small></div>
            <button type="button" id="adminBackupBtn" class="adm-backup" onclick="adminDownloadDatabaseBackup()"${_adminBackupDownloading ? ' disabled' : ''}>${IC.down}<span>${_adminBackupDownloading ? 'Preparing backup…' : 'Live DB backup'}</span></button>
          </div>
          <div class="adm-kpis" id="admKpis">${kpisHtml()}</div>
        </div>
        <div class="adm-tabs" role="tablist" aria-label="Admin sections">${tabs}</div>
        <div id="adminContent"><div class="adm-loading">Loading…</div></div>
      </div>`;
    refreshHead(false);
  }
  function admGo(key) { adminSection = key; _admUserMenu = null; loadAdmin(); }
  function syncAdminBackupButton() {
    const btn = document.getElementById('adminBackupBtn');
    if (!btn) return;
    btn.disabled = !!_adminBackupDownloading;
    const t = btn.querySelector('span');
    if (t) t.textContent = _adminBackupDownloading ? 'Preparing backup…' : 'Live DB backup';
  }

  // ── users ────────────────────────────────────────────────────────────────
  let _admUserMenu = null;

  function userRow(u) {
    const st = userStatus(u);
    const del = st === 'deleted';
    const stC = { active: ['Active', '#1B5E3F', '#E6F0EA'], inactive: ['Inactive', '#8A5A00', '#FDF1D8'], deleted: ['Deleted', '#B42318', '#FBE3E0'] }[st];
    const plan = u.subscription?.plan_name || '';
    const isMe = Number(u.id || 0) === Number(_currentUserId || 0);
    const canImp = !del && !!u.is_active && !isMe && u.role !== 'admin';
    const name = u.display_name || u.username || 'User';
    const open = Number(_admUserMenu) === Number(u.id);
    const items = [
      ['Edit user', `showAdminUserModal(${Number(u.id)})`, ''],
      ['Capture permissions', `showCapturePermissions(${Number(u.id)})`, ''],
      ['Generate OTP', `adminGenOtp(${Number(u.id)})`, ''],
      ['Password reset link', `adminResetLink(${Number(u.id)})`, ''],
    ];
    if (!del && !isMe) items.push(['Delete user', `adminDeleteUser(${Number(u.id)})`, 'is-red']);
    return `<div class="adm-row adm-urow${del ? ' is-dim' : ''}">
      <span class="adm-who"><span class="adm-av" style="background:${del ? '#A9B6AE' : tileFor(u.username || u.id)}">${e(ini(name))}</span><span class="adm-who-t"><span class="adm-who-n"><b>${e(name)}</b>${chip(stC[0], stC[1], stC[2], 'sm')}</span><span class="adm-mono adm-sub">@${e(u.username || '')}</span></span></span>
      <span class="adm-hm adm-col"><span class="adm-ell">${e(u.email || '')}</span><span class="adm-mono adm-sub${u.mobile ? '' : ' is-mute'}">${e(u.mobile || 'No phone')}</span></span>
      <span class="adm-hm"><select class="adm-role${u.role === 'admin' ? ' is-admin' : ''}" aria-label="Role for ${e(name)}" onchange="admRole(${Number(u.id)}, this)"${del ? ' disabled' : ''}><option value="user"${u.role === 'admin' ? '' : ' selected'}>User</option><option value="admin"${u.role === 'admin' ? ' selected' : ''}>Admin</option></select></span>
      <span class="adm-hm">${plan ? chip(plan, '#1B5E3F', '#E6F0EA') : chip('No plan', '#6B7A71', '#EEF1EF')}</span>
      <span class="adm-hm adm-col"><span class="adm-s11">${fd(u.created_at)}</span><span class="adm-s9">edited ${fd(u.updated_at)}</span></span>
      <span class="adm-acts">
        ${canImp ? `<button type="button" class="adm-btn sm" onclick="adminImpersonateUser(${Number(u.id)},'${js(name)}')">Impersonate</button>` : ''}
        ${del ? `<button type="button" class="adm-btn ghost sm" onclick="adminRestoreUser(${Number(u.id)})">Restore</button>` : ''}
        <button type="button" class="adm-ib adm-more" aria-label="More for ${e(name)}" aria-haspopup="menu" aria-expanded="${open}" onclick="admUserMenu(${Number(u.id)}, event)">${IC.dots}</button>
      </span>
      ${open ? `<div class="adm-menu" role="menu">${items.map(([l, fn, cls]) => `<button type="button" role="menuitem" class="adm-mi ${cls}" onclick="admCloseMenu();${fn}">${e(l)}</button>`).join('')}</div>` : ''}
    </div>`;
  }

  function _renderAdminUsersPage() {
    const list = _adminUsersData || [];
    const counts = userCounts(list);
    const rows = filterUsers(list, _adminUserFilter, _adminUserSearch);
    setHead({ users: list.length, active: counts.active });
    content().innerHTML = `
      <section class="adm-card">
        <div class="adm-bar">
          <input class="adm-in adm-grow" id="adminUserSearch" type="search" aria-label="Search users" placeholder="Search name, username, email, phone" value="${e(_adminUserSearch)}" oninput="_adminUserHandleSearchInput(this)">
          ${seg([['all', `All ${counts.all}`], ['active', `Active ${counts.active}`], ['inactive', `Inactive ${counts.inactive}`], ['deleted', `Deleted ${counts.deleted}`]], _adminUserFilter || 'all', (v) => `_adminUserSetFilter('${v}')`, 'User status')}
          <button type="button" class="adm-btn" onclick="showAdminCreateUserModal()">+ User</button>
        </div>
        <div class="adm-row adm-urow adm-th"><span>USER</span><span class="adm-hm">CONTACT</span><span class="adm-hm">ROLE</span><span class="adm-hm">PLAN</span><span class="adm-hm">CREATED</span><span class="adm-r">ACTIONS</span></div>
        ${rows.map(userRow).join('') || '<div class="adm-empty">No users match.</div>'}
        <div class="adm-foot">Showing ${rows.length} of ${list.length} users</div>
      </section>`;
  }
  function _adminUserSetFilter(v) { _adminUserFilter = v; _renderAdminUsersPage(); }
  function admUserMenu(id, ev) {
    if (ev) ev.stopPropagation();
    _admUserMenu = Number(_admUserMenu) === Number(id) ? null : Number(id);
    _renderAdminUsersPage();
  }
  function admCloseMenu() {
    if (_admUserMenu == null) return;
    _admUserMenu = null;
    if (adminSection === 'users' && content()) _renderAdminUsersPage();
  }
  function admRole(id, sel) {
    const v = sel.value;
    if (Number(id) === Number(_currentUserId || 0) && v !== 'admin') {
      sel.value = 'admin';
      toast('You can’t remove your own admin role', 'warning');
      return;
    }
    adminUpdateUser(id, { role: v });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (ev) => {
      if (_admUserMenu == null) return;
      if (ev.target.closest && (ev.target.closest('.adm-menu') || ev.target.closest('.adm-more'))) return;
      admCloseMenu();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') admCloseMenu(); });
  }

  function genPw(n) {
    const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?';
    let out = '';
    for (let i = 0; i < (n || 14); i += 1) out += c[Math.floor(Math.random() * c.length)];
    return out;
  }
  function admGenPw(id) {
    const el = document.getElementById(id);
    if (el) { el.value = genPw(14); el.focus(); }
  }
  function adminGenStrongPassword() { admGenPw('acuPassword'); }

  function showAdminCreateUserModal() {
    openAdmModal({
      icon: '+', title: 'Add user', sub: 'Creates the account with a password',
      body: `<div class="adm-form">
        <div class="adm-g2"><label class="adm-lbl">Username *<input class="fi adm-mono" id="acuUsername" placeholder="username123" autocomplete="off"></label><label class="adm-lbl">Email *<input class="fi" id="acuEmail" type="email" placeholder="user@example.com" autocomplete="off"></label></div>
        <div class="adm-g2"><label class="adm-lbl">Display name *<input class="fi" id="acuName" placeholder="Full name"></label><label class="adm-lbl">Mobile (optional)<input class="fi adm-mono" id="acuMobile" type="tel" placeholder="+91 98765 43210"></label></div>
        <label class="adm-lbl">Password *<span class="adm-pw"><input class="fi adm-mono" id="acuPassword" type="text" autocomplete="new-password" placeholder="At least 6 characters"><button type="button" class="adm-btn ghost" onclick="adminGenStrongPassword()">Generate</button></span></label>
        <div class="adm-line">
          <div class="adm-seg" role="radiogroup" aria-label="Role"><label class="adm-seg-b adm-radio"><input type="radio" name="acuRole" value="user" checked><span>User</span></label><label class="adm-seg-b adm-radio"><input type="radio" name="acuRole" value="admin"><span>Admin</span></label></div>
          <label class="adm-check"><input type="checkbox" id="acuActive" checked> Account active</label>
        </div>
      </div>`,
      foot: '<span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="adminCreateUser()">Create user</button>',
    });
  }

  function showAdminUserModal(id, name, mobile, isActive, isDeleted) {
    const u = (_adminUsersData || []).find((x) => Number(x.id) === Number(id)) || { id, display_name: name, mobile, is_active: !!isActive, deleted_at: isDeleted ? '1' : null };
    const del = !!u.deleted_at;
    const isMe = Number(u.id || 0) === Number(_currentUserId || 0);
    openAdmModal({
      icon: e(ini(u.display_name || u.username)), title: 'Edit user', sub: [u.username ? `@${u.username}` : '', u.email || ''].filter(Boolean).join(' · '),
      body: `<div class="adm-form">
        <div class="adm-g2"><label class="adm-lbl">Display name *<input class="fi" id="auName" value="${e(u.display_name || '')}"></label><label class="adm-lbl">Mobile (optional)<input class="fi adm-mono" id="auMobile" type="tel" value="${e(u.mobile || '')}" placeholder="+91 98765 43210"></label></div>
        <label class="adm-lbl">New password (blank keeps current)<span class="adm-pw"><input class="fi adm-mono" id="auPwd" type="text" autocomplete="new-password" placeholder="At least 6 characters"><button type="button" class="adm-btn ghost" onclick="admGenPw('auPwd')">Generate</button></span></label>
        <label class="adm-check"><input type="checkbox" id="auActive"${u.is_active ? ' checked' : ''}> Account active</label>
      </div>`,
      foot: `${del ? `<button class="btn adm-btn-ok" onclick="adminRestoreUser(${Number(u.id)})">Restore user</button>` : (isMe ? '' : `<button class="btn adm-btn-danger" onclick="adminDeleteUser(${Number(u.id)})">Soft delete…</button>`)}<span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="adminSaveUser(${Number(u.id)})">Save user</button>`,
    });
  }

  const otp = { id: null, purpose: 'login', channel: 'email', code: '' };
  function otpBody() {
    const u = (_adminUsersData || []).find((x) => Number(x.id) === Number(otp.id)) || {};
    const hasPhone = !!u.mobile;
    return `<div class="adm-form">
      <span class="adm-lbl">Purpose</span>
      ${pickGroup('otpPurpose', otp.purpose, [['login', 'Login'], ['password_reset', 'Password reset'], ['verify_mobile', 'Verify mobile']], 'Purpose')}
      <span class="adm-lbl">Send by</span>
      <div class="adm-pick" role="group" aria-label="Channel">
        ${[['email', 'Email', u.email || 'No email'], ['mobile', 'Mobile / SMS', u.mobile || 'No phone on file']].map(([v, l, s]) => {
          const on = otp.channel === v; const dis = v === 'mobile' && !hasPhone;
          return `<button type="button" class="adm-pk has-sub${on ? ' is-on' : ''}" aria-pressed="${on}" data-f="otpChannel" data-v="${v}"${dis ? ' disabled' : ''} onclick="admPick(this)"><b>${l}</b><small>${e(s)}</small></button>`;
        }).join('')}
      </div><input type="hidden" id="otpChannel" value="${e(otp.channel)}">
      ${otp.code ? `<div class="adm-otp"><span class="adm-mono">${e(otp.code)}</span><small>Valid 10 minutes · share it with the user</small><button type="button" class="adm-btn ghost sm" onclick="admCopy('${js(otp.code)}','Code copied')">Copy</button></div>` : ''}
    </div>`;
  }
  function adminGenOtp(userId) {
    Object.assign(otp, { id: Number(userId), purpose: 'login', channel: 'email', code: '' });
    const u = (_adminUsersData || []).find((x) => Number(x.id) === Number(userId)) || {};
    openAdmModal({
      icon: '#', title: 'Generate OTP', sub: [u.display_name, u.username ? `@${u.username}` : ''].filter(Boolean).join(' · '),
      body: `<div id="admOtpBox">${otpBody()}</div>`,
      foot: `<span class="adm-sp"></span><button class="btn btn-g" id="admOtpCancel" onclick="closeModal()">Cancel</button><button class="btn btn-p" id="admOtpGo" onclick="doGenOtp(${Number(userId)})">Generate OTP</button>`,
    });
  }
  async function doGenOtp(userId) {
    const purpose = document.getElementById('otpPurpose')?.value || 'login';
    const channel = document.getElementById('otpChannel')?.value || 'email';
    const r = await api(`/api/admin/users/${userId}/otp`, { method: 'POST', body: { purpose, channel } });
    if (!r?.otp) { toast(r?.error || 'Failed to generate OTP', 'error'); return; }
    Object.assign(otp, { id: Number(userId), purpose, channel, code: String(r.otp) });
    const box = document.getElementById('admOtpBox');
    if (box) box.innerHTML = otpBody();
    const go = document.getElementById('admOtpGo'); if (go) go.textContent = 'New code';
    const c = document.getElementById('admOtpCancel'); if (c) c.textContent = 'Done';
  }
  async function admCopy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || 'Copied', 'success'); } catch (_) { toast('Could not copy', 'error'); }
  }
  async function adminResetLink(userId) {
    const r = await api(`/api/admin/users/${userId}/reset-link`, { method: 'POST' });
    if (!r?.link) { toast(r?.error || 'Failed', 'error'); return; }
    const u = (_adminUsersData || []).find((x) => Number(x.id) === Number(userId)) || {};
    const msg = `Reset your Expense Lite password (valid 24 hours): ${r.link}`;
    const phone = String(u.mobile || '').replace(/\D/g, '');
    const wa = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
    const mail = `mailto:${encodeURIComponent(u.email || '')}?subject=${encodeURIComponent('Reset your Expense Lite password')}&body=${encodeURIComponent(msg)}`;
    openAdmModal({
      icon: '⚿', title: 'Password reset link', sub: [u.display_name, u.email].filter(Boolean).join(' · '),
      body: `<div class="adm-form"><span class="adm-s12 adm-mute">Valid for 24 hours. Share it only with the account owner.</span>
        <div class="adm-linkbox adm-mono" id="resetLinkBox">${e(r.link)}</div>
        <div class="adm-line"><button type="button" class="adm-btn" onclick="admCopy(document.getElementById('resetLinkBox').textContent,'Link copied')">Copy link</button><a class="adm-btn ghost adm-wa" href="${e(wa)}" target="_blank" rel="noopener">WhatsApp</a>${u.email ? `<a class="adm-btn ghost" href="${e(mail)}">Email</a>` : ''}</div>
        <span class="adm-s11 adm-mute">Making a new link cancels this one.</span></div>`,
      foot: '<span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Close</button>',
    });
  }

  // ── societies ────────────────────────────────────────────────────────────
  function renderAdminSocieties() {
    const q = String(_adminSocietySearch || '').trim().toLowerCase();
    const list = _adminSocietiesData || [];
    setHead({ socs: list.length, members: list.reduce((s, x) => s + Number(x.member_count || 0), 0) });
    const rows = list.filter((it) => !q || [it.name, it.location, it.owner_name, it.owner_email, it.map_layout_key].join(' ').toLowerCase().includes(q));
    const prev = document.getElementById('adminSocietySearch');
    const focus = prev && document.activeElement === prev ? prev.selectionStart : null;
    content().innerHTML = `
      <div class="adm-bar adm-bar-plain">
        <input class="adm-in adm-grow" id="adminSocietySearch" type="search" aria-label="Search societies" placeholder="Search society, owner, location, email" value="${e(_adminSocietySearch)}" oninput="_adminSocietySearch=this.value;renderAdminSocieties()">
        <span class="adm-s11 adm-mute">Turn each society’s MAP / MOB PDF on or off in its portal</span>
        <button type="button" class="adm-btn ghost" onclick="loadAdminSocieties()">Refresh</button>
      </div>
      <div class="adm-grid">${rows.map((s) => {
        const on = s.show_map_in_portal !== false;
        const members = Number(s.member_count || 0);
        return `<div class="adm-card adm-soc">
          <div class="adm-soc-h"><span class="adm-tile">${e(ini(s.name))}</span><span class="adm-col adm-flex"><b>${e(s.name || 'Society')}</b><small>${e(s.location || 'No location')} · ${members} member${members === 1 ? '' : 's'}</small></span><span class="adm-mono adm-s10 adm-mute">#${Number(s.id || 0)}</span></div>
          <div class="adm-soc-o"><span class="adm-col adm-flex"><b>${e(s.owner_name || '—')}</b><span class="adm-ell">${e(s.owner_email || 'No email')}</span></span><span class="adm-s10" style="color:${s.map_layout_key ? '#1B5E3F' : '#9AA8A0'}">${e(s.map_layout_key ? `Layout ${s.map_layout_key}` : 'No map layout')}</span></div>
          <div class="adm-soc-s"><span class="adm-col"><b class="adm-s12">Portal MAP / MOB</b><small>${on ? 'Members can open the plot map and PDF' : 'Hidden from members'}</small></span>
            <button type="button" role="switch" aria-checked="${on}" aria-label="Show map for ${e(s.name || 'society')}" class="adm-sw${on ? ' is-on' : ''}" onclick="adminToggleSocietyMapPermission(${Number(s.id)}, ${!on})"><i></i></button></div>
        </div>`;
      }).join('') || '<div class="adm-card adm-empty">No societies match.</div>'}</div>`;
    if (focus != null) { const n = document.getElementById('adminSocietySearch'); if (n) { n.focus(); try { n.setSelectionRange(focus, focus); } catch (_) {} } }
  }

  // ── expense stats ────────────────────────────────────────────────────────
  function renderAdminExpenseStats() {
    const stats = _adminExpenseStats || {};
    const total = Number(stats.expense_items || 0);
    const users = (Array.isArray(stats.users) ? stats.users : []).slice().sort((a, b) => Number(b.expense_items || 0) - Number(a.expense_items || 0));
    const withItems = users.filter((u) => Number(u.expense_items || 0) > 0);
    const max = Math.max(1, ...users.map((u) => Number(u.expense_items || 0)));
    const top = users[0];
    const q = String(_adminExpenseStatsSearch || '').trim().toLowerCase();
    const rows = q ? users.filter((u) => [u.username, u.display_name, u.email, u.mobile].join(' ').toLowerCase().includes(q)) : users;
    setHead({ items: total });
    const prev = document.getElementById('admExpQ');
    const focus = prev && document.activeElement === prev ? prev.selectionStart : null;
    content().innerHTML = `
      <div class="adm-k3">
        ${kpi('TOTAL EXPENSE ITEMS', num(total), 'all users, all time')}
        ${kpi('USERS WITH ITEMS', num(withItems.length), withItems.length ? `average ${num(Math.round(total / withItems.length))} each` : 'none yet')}
        ${kpi('TOP USER SHARE', total && top ? `${Math.round(Number(top.expense_items || 0) / total * 100)}%` : '—', top ? `@${top.username || ''}` : '', '#C27C0E', '#8A5A00')}
      </div>
      <section class="adm-card">
        <div class="adm-bar"><b class="adm-s13 adm-flex">Items per user</b><input class="adm-in adm-grow" id="admExpQ" type="search" aria-label="Search users" placeholder="Search username, name, email, phone" value="${e(_adminExpenseStatsSearch)}" oninput="_adminExpenseStatsSearch=this.value;renderAdminExpenseStats()"><button type="button" class="adm-btn ghost" onclick="loadAdminExpenseStats()">Refresh</button></div>
        ${rows.map((u, i) => {
          const n = Number(u.expense_items || 0);
          return `<div class="adm-row adm-erow"><span class="adm-mono adm-s11 adm-mute">${i + 1}</span>
            <span class="adm-col adm-min"><b class="adm-s13">${e(u.display_name || u.username || '—')}</b><span class="adm-mono adm-sub adm-ell">@${e(u.username || '')}</span></span>
            <span class="adm-hm adm-col adm-min"><span class="adm-s11 adm-ell">${e(u.email || '—')}</span><span class="adm-mono adm-s10 adm-mute">${e(u.mobile || '—')}</span></span>
            <span class="adm-bar-v"><span class="adm-track"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span><b class="adm-mono">${num(n)}</b></span></div>`;
        }).join('') || '<div class="adm-empty">No users found.</div>'}
        <div class="adm-foot">${rows.length} of ${users.length} users</div>
      </section>`;
    if (focus != null) { const n = document.getElementById('admExpQ'); if (n) { n.focus(); try { n.setSelectionRange(focus, focus); } catch (_) {} } }
  }

  // ── public stats ─────────────────────────────────────────────────────────
  function shortNum(n) {
    const v = Number(n || 0);
    if (v >= 100000) return `${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(v);
  }
  function renderAdminPublicStats() {
    const st = _adminPublicStats || {};
    setHead({ items: st.expense_items != null ? Number(st.expense_items) : head.items });
    content().innerHTML = `
      <div class="adm-2col">
        <section class="adm-card adm-pad">
          <div class="adm-line"><b class="adm-s13 adm-flex">Landing page counters</b><button type="button" class="adm-btn ghost sm" onclick="loadAdminPublicStats()">Refresh live</button></div>
          <div class="adm-g2">
            <div class="adm-live"><span>Unique users <i>LIVE</i></span><b class="adm-mono">${num(st.unique_users)}</b></div>
            <div class="adm-live"><span>Expense items <i>LIVE</i></span><b class="adm-mono">${num(st.expense_items)}</b></div>
          </div>
          <span class="adm-sec">EDITABLE</span>
          <div class="adm-g2">
            <label class="adm-lbl">App downloads<input class="fi adm-mono" id="adminPublicAppDownloads" type="number" min="0" step="1" value="${Number(st.app_downloads || 0)}" oninput="admPubDirty()"></label>
            <label class="adm-lbl">Daily visitors<input class="fi adm-mono" id="adminPublicDailyVisitors" type="number" min="0" step="1" value="${Number(st.daily_visitors || 0)}" oninput="admPubDirty()"></label>
          </div>
          <div class="adm-line"><span class="adm-s11 adm-flex" id="admPubState">Saved · showing on the homepage</span><button type="button" class="adm-btn" onclick="adminSavePublicStats()">Save public stats</button></div>
        </section>
        <section class="adm-card adm-pad">
          <b class="adm-s13">Preview · homepage</b>
          <div class="adm-prev" id="admPubPrev">${pubCircles(st.unique_users, st.expense_items, st.app_downloads, st.daily_visitors)}</div>
          <span class="adm-s11 adm-mute">Users and expense items update by themselves. Downloads and visitors use the numbers you save.</span>
        </section>
      </div>`;
  }
  function pubCircles(u, i, d, v) {
    return [['Users', shortNum(u)], ['Expenses', shortNum(i)], ['Downloads', shortNum(d)], ['Daily visitors', shortNum(v)]]
      .map(([l, x]) => `<div><span class="adm-mono">${e(x)}</span><small>${l}</small></div>`).join('');
  }
  function admPubDirty() {
    const st = _adminPublicStats || {};
    const dl = document.getElementById('adminPublicAppDownloads')?.value;
    const dv = document.getElementById('adminPublicDailyVisitors')?.value;
    const dirty = String(Number(dl || 0)) !== String(Number(st.app_downloads || 0)) || String(Number(dv || 0)) !== String(Number(st.daily_visitors || 0));
    const lab = document.getElementById('admPubState');
    if (lab) { lab.textContent = dirty ? 'Unsaved changes' : 'Saved · showing on the homepage'; lab.classList.toggle('is-warn', dirty); }
    const p = document.getElementById('admPubPrev');
    if (p) p.innerHTML = pubCircles(st.unique_users, st.expense_items, dl, dv);
  }

  // ── plans ────────────────────────────────────────────────────────────────
  function normPlan(plan) {
    const per = (v, d) => (['day', 'week', 'month', 'year'].includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : d);
    return {
      ...plan,
      description: typeof cleanMojibakeText === 'function' ? cleanMojibakeText(plan.description) : plan.description,
      pages: Array.isArray(plan.pages) ? plan.pages : [],
      ai_lookup_mode: (typeof AI_LOOKUP_MODE_OPTIONS !== 'undefined' && AI_LOOKUP_MODE_OPTIONS.find((o) => o.key === plan.ai_lookup_mode)?.key) || 'both',
      allow_live_split_friend_delete: !!plan.allow_live_split_friend_delete,
      live_split_nudge_enabled: !!plan.live_split_nudge_enabled,
      live_split_wa_enabled: !!plan.live_split_wa_enabled,
      voice_ai_enabled: !!plan.voice_ai_enabled,
      live_split_nudge_limit: plan.live_split_nudge_limit != null ? Number(plan.live_split_nudge_limit) : 0,
      live_split_nudge_limit_period: per(plan.live_split_nudge_limit_period, 'day'),
      live_split_nudge_same_friend_daily_limit: plan.live_split_nudge_same_friend_daily_limit != null ? Number(plan.live_split_nudge_same_friend_daily_limit) : 1,
      live_split_wa_limit: plan.live_split_wa_limit != null ? Number(plan.live_split_wa_limit) : 0,
      live_split_wa_limit_period: per(plan.live_split_wa_limit_period, 'month'),
      live_split_wa_same_friend_daily_limit: plan.live_split_wa_same_friend_daily_limit != null ? Number(plan.live_split_wa_same_friend_daily_limit) : 1,
      voice_ai_limit: plan.voice_ai_limit != null ? Number(plan.voice_ai_limit) : 0,
      voice_ai_limit_period: per(plan.voice_ai_limit_period, 'day'),
    };
  }
  function planCard(p) {
    const tags = [];
    if (p.is_free) tags.push(chip('FREE', '#2F55B5', '#E8EEFB', 'sm'));
    if (p.auto_assign_on_signup) tags.push(chip('SIGNUP DEFAULT', '#1B5E3F', '#E6F0EA', 'sm'));
    if (!p.is_active) tags.push(chip('INACTIVE', '#5B6B62', '#EEF1EF', 'sm'));
    const cur = (v) => (typeof fmtCur === 'function' ? fmtCur(v) : `₹${num(v)}`);
    const price = Number(p.price_monthly) || Number(p.price_yearly) ? `${cur(p.price_monthly || 0)}/mo · ${cur(p.price_yearly || 0)}/yr` : 'Free';
    const ai = p.ai_query_limit === -1 || p.ai_query_limit == null ? 'Unlimited' : (Number(p.ai_query_limit) === 0 ? 'Off' : `${p.ai_query_limit}/day`);
    const mode = (typeof AI_LOOKUP_MODE_OPTIONS !== 'undefined' && AI_LOOKUP_MODE_OPTIONS.find((o) => o.key === p.ai_lookup_mode)?.label) || 'Both';
    const nudgeOn = !!p.live_split_nudge_enabled && Number(p.live_split_nudge_limit) !== 0;
    const waOn = !!p.live_split_wa_enabled && Number(p.live_split_wa_limit) !== 0;
    const lims = [
      ['AI queries', ai, true], ['AI mode', mode, true],
      ['Voice AI', limitLabel(p.voice_ai_enabled, p.voice_ai_limit, p.voice_ai_limit_period), !!p.voice_ai_enabled && Number(p.voice_ai_limit) !== 0],
      ['Nudges', limitLabel(p.live_split_nudge_enabled, p.live_split_nudge_limit, p.live_split_nudge_limit_period), nudgeOn],
      ['Same-friend cap', nudgeOn ? (Number(p.live_split_nudge_same_friend_daily_limit) === -1 ? 'Unlimited' : `${p.live_split_nudge_same_friend_daily_limit || 1}/friend/day`) : '—', nudgeOn],
      ['WhatsApp', typeof planWhatsAppLimitLabel === 'function' ? planWhatsAppLimitLabel(p) : (waOn ? limitLabel(true, p.live_split_wa_limit, p.live_split_wa_limit_period) : 'Off'), waOn],
      ['Delete friend', p.allow_live_split_friend_delete ? 'Allowed' : 'Blocked', null],
    ];
    const pages = (p.pages || []).map((k) => (typeof ALL_PAGES !== 'undefined' && ALL_PAGES.find((x) => x.key === k)?.label) || k);
    return `<div class="adm-card adm-plan${p.auto_assign_on_signup ? ' is-def' : ''}${p.is_active ? '' : ' is-dim'}">
      <div class="adm-plan-h"><span class="adm-col adm-flex"><span class="adm-tags"><b class="adm-s16">${e(p.name)}</b>${tags.join('')}</span><small>${e(p.description || 'No description yet')}</small></span><b class="adm-mono adm-price">${e(price)}</b></div>
      <div class="adm-lims">${lims.map(([l, v, on]) => `<div><span>${l}</span><b style="color:${on === false ? '#9AA8A0' : (on === null ? (p.allow_live_split_friend_delete ? '#1B5E3F' : '#B42318') : '#17231C')}">${e(v)}</b></div>`).join('')}</div>
      <div class="adm-pages"><span>${pages.length} PAGES</span>${pages.map((x) => `<i>${e(x)}</i>`).join('')}</div>
      <div class="adm-line adm-end"><button type="button" class="adm-btn ghost sm" onclick="adminDuplicatePlan(${Number(p.id)})">Duplicate</button><button type="button" class="adm-btn ghost sm is-red" onclick="adminDeletePlan(${Number(p.id)})">Delete</button><button type="button" class="adm-btn sm" onclick="showPlanModal(${Number(p.id)})">Edit</button></div>
    </div>`;
  }
  async function loadAdminPlans() {
    const data = await api('/api/admin/plans');
    const plans = (data?.plans || []).map(normPlan);
    setHead({ plans: plans.length });
    content().innerHTML = `
      <div class="adm-bar adm-bar-plain"><span class="adm-s12 adm-mute adm-flex">Access, pricing, AI limits and Live Split rules</span><button type="button" class="adm-btn" onclick="showPlanModal(null)">+ Plan</button></div>
      <div class="adm-grid adm-grid-plan">${plans.map(planCard).join('') || '<div class="adm-card adm-empty">No plans yet. Create one to control page access.</div>'}</div>`;
  }

  // ── subscriptions ────────────────────────────────────────────────────────
  function subStatusChip(s) {
    const st = String(s || '').toLowerCase();
    const m = { active: ['Active', '#1B5E3F', '#E6F0EA'], expired: ['Expired', '#B42318', '#FBE3E0'], cancelled: ['Cancelled', '#5B6B62', '#EEF1EF'] }[st] || [st || '—', '#5B6B62', '#EEF1EF'];
    return chip(m[0], m[1], m[2], 'sm');
  }
  function _renderAdminSubsPage() {
    const prev = document.getElementById('adminSubSearch');
    const focus = prev && document.activeElement === prev ? prev.selectionStart : null;
    const list = _adminSubsData || [];
    setHead({ subs: list.length });
    const q = String(_adminSubSearch || '').toLowerCase();
    const rows = q ? list.filter((s) => [s.display_name, s.username, s.plan_name, s.status].join(' ').toLowerCase().includes(q)) : list;
    const split = {};
    list.forEach((s) => { const k = s.plan_name || 'No plan'; split[k] = (split[k] || 0) + 1; });
    content().innerHTML = `
      <section class="adm-card">
        <div class="adm-bar">
          <input class="adm-in adm-grow" id="adminSubSearch" type="search" aria-label="Search subscriptions" placeholder="Search user, plan, status" value="${e(_adminSubSearch)}" oninput="_adminSubSearch=this.value;_renderAdminSubsPage()">
          <span class="adm-tags">${Object.keys(split).sort((a, b) => split[b] - split[a]).map((k) => `<span class="adm-pill">${e(k)} <b class="adm-mono">${split[k]}</b></span>`).join('')}</span>
          <button type="button" class="adm-btn" onclick="showNewSubModal()">+ Subscription</button>
        </div>
        <div class="adm-row adm-srow adm-th"><span>USER</span><span class="adm-hm">PLAN</span><span class="adm-hm">CYCLE</span><span class="adm-hm">START</span><span class="adm-hm">END</span><span class="adm-hm">STATUS</span><span></span></div>
        ${rows.map((s) => `<div class="adm-row adm-srow">
          <span class="adm-col adm-min"><b class="adm-s13 adm-ell">${e(s.display_name || s.username || '—')}</b><span class="adm-mono adm-sub">@${e(s.username || '')}</span></span>
          <span class="adm-hm">${chip(s.plan_name || '—', '#1B5E3F', '#E6F0EA', 'sm')}</span>
          <span class="adm-hm adm-s11 adm-cap">${e(s.billing_cycle || '—')}</span>
          <span class="adm-hm adm-s11">${fd(s.start_date)}</span>
          <span class="adm-hm adm-s11 adm-mute">${s.end_date ? fd(s.end_date) : 'No expiry'}</span>
          <span class="adm-hm">${subStatusChip(s.status)}</span>
          <span class="adm-acts adm-ract">${ibtn(IC.edit, `Edit ${s.display_name || s.username || 'subscription'}`, `showSubModal(${Number(s.id)})`)}${ibtn(IC.bin, `Delete ${s.display_name || s.username || 'subscription'}`, `adminDeleteSub(${Number(s.id)})`)}</span>
        </div>`).join('') || `<div class="adm-empty">${q ? 'No subscriptions match.' : 'No subscriptions yet.'}</div>`}
        <div class="adm-foot">Showing ${rows.length} of ${list.length} subscriptions</div>
      </section>`;
    if (focus != null) { const n = document.getElementById('adminSubSearch'); if (n) { n.focus(); try { n.setSelectionRange(focus, focus); } catch (_) {} } }
  }
  const CYCLES = [['monthly', 'Monthly'], ['yearly', 'Yearly'], ['lifetime', 'Lifetime']];
  function showNewSubModal() {
    const users = _adminSubUsers || [];
    const plans = _adminSubPlans || [];
    const today = typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date());
    openAdmModal({
      icon: '↻', title: 'New subscription', sub: 'Give a user a plan',
      body: `<div class="adm-form">
        <label class="adm-lbl">User<select class="fi" id="subUser">${users.map((u) => `<option value="${Number(u.id)}">${e(u.name)} (@${e(u.username)})</option>`).join('')}</select></label>
        <span class="adm-lbl">Plan</span>${pickGroup('subPlan', plans[0]?.id || '', plans.map((p) => [p.id, p.name]), 'Plan')}
        <span class="adm-lbl">Billing cycle</span>${pickGroup('subCycle', 'monthly', CYCLES, 'Billing cycle')}
        <div class="adm-g2"><label class="adm-lbl">Start date<input class="fi" type="date" id="subStart" value="${e(today)}"></label><label class="adm-lbl">End date (blank = no expiry)<input class="fi" type="date" id="subEnd"></label></div>
      </div>`,
      foot: '<span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="adminSaveSub(null)">Create</button>',
    });
  }
  function showSubModal(id) {
    const s = (_adminSubsData || []).find((x) => Number(x.id) === Number(id));
    if (!s) { toast('Subscription not found', 'error'); return; }
    openAdmModal({
      icon: '↻', title: 'Edit subscription', sub: [s.display_name, s.username ? `@${s.username}` : ''].filter(Boolean).join(' · '),
      body: `<div class="adm-form">
        <span class="adm-lbl">Plan</span>${pickGroup('subPlan', s.plan_id, (_adminSubPlans || []).map((p) => [p.id, p.name]), 'Plan')}
        <span class="adm-lbl">Billing cycle</span>${pickGroup('subCycle', s.billing_cycle || 'monthly', CYCLES, 'Billing cycle')}
        <label class="adm-lbl">End date (blank = no expiry)<input class="fi" type="date" id="subEnd" value="${e(dateOnly(s.end_date))}"></label>
        <span class="adm-lbl">Status</span>${pickGroup('subStatus', s.status || 'active', [['active', 'Active'], ['expired', 'Expired'], ['cancelled', 'Cancelled']], 'Status')}
      </div>`,
      foot: `<button class="btn adm-btn-danger" onclick="closeModal();adminDeleteSub(${Number(s.id)})">Delete</button><span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="adminSaveSub(${Number(s.id)})">Save</button>`,
    });
  }

  // ── currencies ───────────────────────────────────────────────────────────
  function renderAdminCurrencies() {
    const rows = (Array.isArray(_adminCurrencies) ? [..._adminCurrencies] : []).sort((a, b) => String(a.currency_code || '').localeCompare(String(b.currency_code || '')));
    setHead({ curs: rows.length });
    content().innerHTML = `
      <section class="adm-card">
        <div class="adm-bar">
          <span class="adm-col adm-flex"><b class="adm-s13">Currency master</b><small class="adm-s11 adm-mute">Trip expense forms use these saved rates</small></span>
          <button type="button" class="adm-btn ghost" onclick="seedAdminCurrencies()">Add all currencies</button>
          <button type="button" class="adm-btn ghost is-green" onclick="syncAdminCurrencyRates()">Sync latest rates</button>
          <button type="button" class="adm-btn" onclick="openAdminCurrencyModal()">+ Currency</button>
        </div>
        <div class="adm-row adm-crow adm-th"><span>CURRENCY</span><span class="adm-r">RATE TO INR</span><span class="adm-hm adm-pl">₹1,000 BUYS</span><span class="adm-hm">STATUS</span><span class="adm-hm">UPDATED</span><span></span></div>
        ${rows.map((c) => {
          const code = String(c.currency_code || '').toUpperCase();
          const rate = Number(c.rate_to_inr || 0);
          const old = daysSince(c.updated_at) > 45;
          const label = (typeof getAdminCurrencyLabel === 'function' ? getAdminCurrencyLabel(code) : code).replace(new RegExp(`^${code}\\s*\\(?`), '').replace(/\)$/, '') || code;
          return `<div class="adm-row adm-crow${c.is_active ? '' : ' is-dim'}">
            <span class="adm-who"><span class="adm-code adm-mono${code === 'INR' ? ' is-inr' : ''}">${e(code)}</span><span class="adm-s12 adm-ell">${e(label)}</span></span>
            <b class="adm-mono adm-r adm-s13">${rate ? e(fmtRate(rate)) : '<span class="adm-red">Set rate</span>'}</b>
            <span class="adm-hm adm-mono adm-s11 adm-pl">${rate ? `${(1000 / rate).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${e(code)}` : '—'}</span>
            <span class="adm-hm">${c.is_active ? chip('Active', '#1B5E3F', '#E6F0EA', 'sm') : chip('Inactive', '#5B6B62', '#EEF1EF', 'sm')}</span>
            <span class="adm-hm adm-s11${old ? ' adm-warn' : ''}">${fd(c.updated_at)}${old ? ' · old' : ''}</span>
            <span class="adm-acts adm-ract">${ibtn(IC.edit, `Edit ${code}`, `openAdminCurrencyModal('${js(code)}')`)}${code === 'INR' ? '' : ibtn(IC.bin, `Delete ${code}`, `deleteAdminCurrency('${js(code)}')`)}</span>
          </div>`;
        }).join('') || '<div class="adm-empty">No currencies added yet.</div>'}
      </section>`;
  }
  function openAdminCurrencyModal(currencyCode = '') {
    const item = (Array.isArray(_adminCurrencies) ? _adminCurrencies : []).find((x) => String(x.currency_code || '').toUpperCase() === String(currencyCode || '').toUpperCase()) || null;
    const quick = ['USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB', 'AUD', 'CAD'].filter((c) => !(_adminCurrencies || []).some((x) => String(x.currency_code).toUpperCase() === c));
    openAdmModal({
      icon: e(item ? item.currency_code : '¤'), title: item ? `Edit ${getAdminCurrencyLabel(item.currency_code)}` : 'Add currency', sub: 'Rate = how many rupees one unit costs',
      body: `<div class="adm-form">
        <div class="adm-g2 adm-g2n"><label class="adm-lbl">Code *<input class="fi adm-mono adm-up" id="adminCurrencyCode" maxlength="3" value="${e(item?.currency_code || '')}" placeholder="USD"${item ? ' readonly' : ''} oninput="this.value=this.value.toUpperCase();admCurPreview()"></label><label class="adm-lbl">Rate to INR *<input class="fi adm-mono" id="adminCurrencyRate" type="number" min="0" step="0.000001" value="${item?.rate_to_inr ?? ''}" placeholder="83.500000" oninput="admCurPreview()"></label></div>
        ${!item && quick.length ? `<div class="adm-tags">${quick.map((c) => `<button type="button" class="adm-qchip" onclick="var i=document.getElementById('adminCurrencyCode');i.value='${c}';admCurPreview()">${c}</button>`).join('')}</div>` : ''}
        <label class="adm-check"><input type="checkbox" ${item?.is_active === false ? '' : 'checked'} onchange="document.getElementById('adminCurrencyActive').value=this.checked?'1':'0'"> Active — show in trip forms</label>
        <input type="hidden" id="adminCurrencyActive" value="${item?.is_active === false ? '0' : '1'}">
        <div class="adm-note" id="admCurPrev"></div>
      </div>`,
      foot: `<span class="adm-sp"></span><button class="btn btn-g" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="saveAdminCurrency('${js(item?.currency_code || '')}')">${item ? 'Save' : 'Add currency'}</button>`,
    });
    admCurPreview();
  }
  function admCurPreview() {
    const box = document.getElementById('admCurPrev');
    if (!box) return;
    const code = String(document.getElementById('adminCurrencyCode')?.value || '').toUpperCase();
    const rate = Number(document.getElementById('adminCurrencyRate')?.value || 0);
    box.innerHTML = rate > 0 && /^[A-Z]{3}$/.test(code)
      ? `<b class="adm-mono">1 ${e(code)} = ₹${rate.toLocaleString('en-IN', { maximumFractionDigits: 6 })}</b><span class="adm-mono">₹1,000 = ${(1000 / rate).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${e(code)}</span>`
      : '<span>Enter a 3-letter code and a rate</span>';
  }

  // ── portal access ────────────────────────────────────────────────────────
  function portalFilter(key, value) {
    _adminPortalAccessState.filters[key] = value;
    loadAdminPortalAccess(1);
  }
  function renderAdminPortalAccess() {
    const S = _adminPortalAccessState;
    const sum = S.summary || {};
    const f = S.filters || {};
    const logs = Array.isArray(S.logs) ? S.logs : [];
    const accessM = { otp_login: ['OTP login', '#6B3FB0', '#F1EAFB'], widget_login: ['Widget login', '#2F55B5', '#E8EEFB'], session_open: ['Session open', '#1B5E3F', '#E6F0EA'] };
    const page = Number(S.page || 1), pages = Number(S.total_pages || 1);
    content().innerHTML = `
      <div class="adm-k4">
        ${kpi('ALL ACCESS EVENTS', num(sum.total), 'tenant + society portal opens')}
        ${kpi('TENANT PORTAL', num(sum.tenant_total), 'tenant access events', '#C27C0E')}
        ${kpi('SOCIETY PORTAL', num(sum.society_total), 'member access events', '#2F55B5')}
        ${kpi('SESSION OPENS', num(sum.session_open_total), 'already signed in', '#6B3FB0')}
      </div>
      <section class="adm-card">
        <div class="adm-bar">
          <input class="adm-in adm-grow" type="search" aria-label="Search portal access" placeholder="Name, phone, unit, society, IP" value="${e(f.search || '')}" onchange="portalFilter('search', this.value.trim())" onkeydown="if(event.key==='Enter'){this.blur()}">
          ${seg([['all', 'All portals'], ['society', 'Society'], ['tenant', 'Tenant']], f.portal_type || 'all', (v) => `portalFilter('portal_type','${v}')`, 'Portal')}
          ${seg([['all', 'All access'], ['otp_login', 'OTP'], ['widget_login', 'Widget'], ['session_open', 'Session']], f.access_kind || 'all', (v) => `portalFilter('access_kind','${v}')`, 'Access')}
          <input class="adm-in" type="date" aria-label="From" value="${e(f.from_date || '')}" onchange="portalFilter('from_date', this.value)">
          <input class="adm-in" type="date" aria-label="To" value="${e(f.to_date || '')}" onchange="portalFilter('to_date', this.value)">
          <button type="button" class="adm-btn ghost" onclick="_adminPortalAccessState.filters={portal_type:'all',access_kind:'all',search:'',from_date:'',to_date:''};loadAdminPortalAccess(1)">Clear</button>
          <button type="button" class="adm-btn ghost is-green" onclick="loadAdminPortalAccess(${page})">Refresh</button>
        </div>
        <div class="adm-row adm-prow adm-th"><span>PERSON</span><span>ACCESS</span><span class="adm-hm">UNIT · PLACE</span><span class="adm-hm">DEVICE</span><span class="adm-hm">WHEN</span></div>
        ${logs.map((it) => {
          const a = accessM[String(it.access_kind || '').toLowerCase()] || ['Access', '#5B6B62', '#EEF1EF'];
          const soc = String(it.portal_type || '').toLowerCase() === 'society';
          const name = it.display_name || '—';
          const when = it.logged_at ? (typeof fmtDate === 'function' ? fmtDate(it.logged_at) : fd(it.logged_at)) : '—';
          return `<div class="adm-row adm-prow">
            <span class="adm-who"><span class="adm-av sm" style="background:${tileFor(name)}">${e(ini(name))}</span><span class="adm-col adm-min"><b class="adm-s13 adm-ell">${e(name)}</b><span class="adm-mono adm-sub">${e(it.phone_number || '')}</span></span></span>
            <span class="adm-tags">${chip(soc ? 'Society portal' : 'Tenant portal', soc ? '#2F55B5' : '#8A5A00', soc ? '#E8EEFB' : '#FDF1D8', 'sm')}${chip(a[0], a[1], a[2], 'sm')}</span>
            <span class="adm-hm adm-col adm-min"><b class="adm-s12">${e(it.unit_label || '—')}</b><span class="adm-s10 adm-mute adm-ell">${e([it.location_label, it.property_type].filter(Boolean).join(' · '))}</span></span>
            <span class="adm-hm adm-col adm-min" title="${e(it.user_agent || '')}"><span class="adm-s12">${e(deviceLabel(it.user_agent))}</span><span class="adm-mono adm-s10 adm-mute">${e(it.ip_address || '')}</span></span>
            <span class="adm-hm adm-s11">${e(when)}</span>
          </div>`;
        }).join('') || '<div class="adm-empty">No portal access logs found for these filters.</div>'}
        <div class="adm-foot adm-line"><span class="adm-flex">Showing ${logs.length} of ${num(S.total)} records · page ${page} of ${pages}</span>
          <button type="button" class="adm-btn ghost sm"${page <= 1 ? ' disabled' : ''} onclick="loadAdminPortalAccess(${Math.max(1, page - 1)})">Previous</button>
          <button type="button" class="adm-btn ghost sm"${page >= pages ? ' disabled' : ''} onclick="loadAdminPortalAccess(${Math.min(pages, page + 1)})">Next</button></div>
      </section>`;
  }

  // ── AI learning ──────────────────────────────────────────────────────────
  let _admAiDq = '';
  let _admAiGrp = 'all';
  const AI_SAMPLES = ['what is my top category', 'how much did i spend on petrol', 'compare this month vs last month', 'who owes me money'];

  function aiMeta(key) { return typeof _adminAiIntentMeta === 'function' ? _adminAiIntentMeta(key) : { key, label: key, description: '', examples: [] }; }
  function aiQRow(item, opts) {
    const q = item.question || item.normalized_question || '';
    const name = item.user_label || 'User';
    const src = item.was_fallback ? ['Fallback', '#8A5A00', '#FDF1D8'] : (item.answer_type === 'admin_trained_answer' || item.answer_type === 'admin_taught' ? ['Trained', '#6B3FB0', '#F1EAFB'] : [item.answer_type || 'Answered', '#2F55B5', '#E8EEFB']);
    const unknown = !item.detected_intent || item.detected_intent === 'unknown';
    return `<div class="adm-aiq">
      <span class="adm-av sm" style="background:${tileFor(name)}">${e(ini(name))}</span>
      <span class="adm-col adm-flex adm-min"><b class="adm-s13">${e(q)}</b>
        <span class="adm-tags"><span class="adm-s10 adm-mute">${e(name)} · ${fd(item.created_at)}</span>${chip(src[0], src[1], src[2], 'sm')}${chip(item.detected_intent || 'unknown', unknown ? '#B42318' : '#1B5E3F', unknown ? '#FBE3E0' : '#E6F0EA', 'sm adm-mono')}</span>
        <span class="adm-ans">${e(item.response_preview || 'No answer preview saved.')}</span></span>
      <span class="adm-acts adm-col">
        ${opts?.teach ? `<button type="button" class="adm-btn ghost sm" onclick="showAdminAiTeachModal('${js(item.normalized_question || q)}')">Teach</button>` : ''}
        <button type="button" class="adm-btn sm" onclick="showAdminAiTrainingModal('${js(q)}','${js(item.detected_intent || '')}','${js(item.response_preview || '')}')">Train</button>
      </span>
    </div>`;
  }
  function renderAdminAiLearning() {
    const r = _adminAiReport || {};
    const t = aiTotals(r);
    const intents = (r.top_intents || []).slice(0, 8);
    const iMax = Math.max(1, ...intents.map((x) => Number(x.ask_count || 0)));
    const res = _adminAiTestResult;
    const meta = res?.ai_meta || {};
    const resKey = meta.resolved_intent || meta.detected_intent || 'unknown';
    const resConf = Number(meta.resolved_confidence ?? meta.detected_confidence ?? 0);
    const dq = _admAiDq.trim().toLowerCase();
    const dir = (typeof ADMIN_AI_INTENTS !== 'undefined' ? ADMIN_AI_INTENTS : []).filter((it) => (_admAiGrp === 'all' || intentGroup(it.key) === _admAiGrp) && (!dq || [it.key, it.label, it.description, ...(it.examples || [])].join(' ').toLowerCase().includes(dq)));
    const fallbacks = [...(r.top_fallback_questions || []).map((x) => ({ ...x, n: x.fail_count, kind: 'Fallback' })), ...(r.unknown_intents || []).map((x) => ({ ...x, n: x.ask_count, kind: 'Unknown intent' }))];
    const prev = document.getElementById('admAiDq');
    const focus = prev && document.activeElement === prev ? prev.selectionStart : null;
    content().innerHTML = `
      <div class="adm-bar adm-bar-plain"><span class="adm-s12 adm-mute adm-flex">Review questions, teach intent mappings and export real questions as training examples.</span>
        ${seg([[7, '7 days'], [30, '30 days'], [90, '90 days']], Number(_adminAiDays), (v) => `_adminAiDays=${v};loadAdminAiLearning()`, 'Time window')}
        <button type="button" class="adm-btn ghost" onclick="loadAdminAiLearning()">Refresh</button></div>
      ${_adminAiLoadError ? `<div class="adm-err">Could not load AI learning data: ${e(_adminAiLoadError)}</div>` : ''}
      <div class="adm-k5">
        ${kpi('QUESTIONS', num(t.total), `in ${Number(_adminAiDays)} days`)}
        ${kpi('ANSWERED', num(t.answered), 'matched an intent')}
        ${kpi('FALLBACKS', num(t.fallback), 'no good match', '#C27C0E', t.fallback ? '#8A5A00' : '')}
        ${kpi('UNKNOWN INTENTS', num(t.unknown), 'distinct questions', '#B42318', t.unknown ? '#B42318' : '')}
        ${kpi('NEEDS ATTENTION', num(t.attention), 'recent questions', '#6B3FB0')}
      </div>
      <section class="adm-card adm-pad">
        <div class="adm-line"><b class="adm-s13 adm-flex">Test a question</b><span class="adm-s10 adm-mute">Doesn’t use AI quota</span></div>
        <div class="adm-line"><input class="adm-in adm-grow" id="adminAiTestQuestion" type="text" aria-label="Test question" placeholder="e.g. what is the most expensive item" value="${e(res?.question || '')}" onkeydown="if(event.key==='Enter'){adminAiRunTest()}"><button type="button" class="adm-btn" onclick="adminAiRunTest()">Run test</button></div>
        <div class="adm-tags">${AI_SAMPLES.map((q) => `<button type="button" class="adm-qchip" onclick="document.getElementById('adminAiTestQuestion').value='${js(q)}'">${e(q)}</button>`).join('')}</div>
        ${_adminAiTestError ? `<div class="adm-err">${e(_adminAiTestError)}</div>` : ''}
        ${res ? `<div class="adm-res${resConf >= 0.5 ? '' : ' is-weak'}">
          <span class="adm-col adm-flex"><b class="adm-s13">${e(aiMeta(resKey).label)}${resConf >= 0.5 ? '' : ' (weak match)'}</b><span class="adm-mono adm-s11 adm-green">${e(resKey)} · ${Math.round(resConf * 100)}% match</span>
            <span class="adm-tags">${[meta.resolution_method, meta.answer_type, meta.learned_match ? `learned: ${meta.learned_match.example || meta.learned_match.method || ''}` : ''].filter(Boolean).map((x) => `<span class="adm-pill">${e(x)}</span>`).join('')}</span>
            <span class="adm-ans">${e(res.answer || '')}</span></span>
          <span class="adm-acts adm-col"><button type="button" class="adm-btn ghost sm" onclick="showAdminAiTeachModal('${js(res.question || '')}')">Teach mapping</button><button type="button" class="adm-btn sm" onclick="showAdminAiTrainingModal('${js(res.question || '')}','${js(resKey)}','${js(res.answer || '')}')">Export for training</button></span>
        </div>` : ''}
      </section>
      <div class="adm-2col adm-2col-w">
        <section class="adm-card adm-pad"><b class="adm-s13">Top intents</b>
          ${intents.map((x) => { const m = aiMeta(x.detected_intent); const n = Number(x.ask_count || 0); return `<div class="adm-ibar"><span class="adm-col adm-min"><b class="adm-s12">${e(m.label)}</b><span class="adm-mono adm-s10 adm-mute">${e(x.detected_intent)}</span></span><span class="adm-track"><i style="width:${(n / iMax * 100).toFixed(1)}%"></i></span><b class="adm-mono adm-s12">${n}</b></div>`; }).join('') || '<span class="adm-s12 adm-mute">No questions in this window.</span>'}
        </section>
        <section class="adm-card adm-pad"><b class="adm-s13">Top questions</b>
          ${(r.top_questions || []).slice(0, 8).map((x) => `<div class="adm-tq"><span class="adm-col adm-flex adm-min"><b class="adm-s12">${e(x.normalized_question)}</b><span class="adm-s10 adm-mute">Asked ${Number(x.ask_count || 0)} time${Number(x.ask_count) === 1 ? '' : 's'} · last ${fd(x.last_seen_at)}</span></span><button type="button" class="adm-btn sm" onclick="showAdminAiTrainingModal('${js(x.normalized_question)}','')">Train</button></div>`).join('') || '<span class="adm-s12 adm-mute">No questions in this window.</span>'}
        </section>
      </div>
      <section class="adm-card">
        <div class="adm-bar"><b class="adm-s13 adm-flex">Fallbacks &amp; unknown intents</b><span class="adm-s11 adm-mute">${fallbacks.length} question${fallbacks.length === 1 ? '' : 's'} to teach</span></div>
        ${fallbacks.map((x) => `<div class="adm-tq adm-pad-x"><span class="adm-col adm-flex adm-min"><b class="adm-s12">${e(x.normalized_question)}</b><span class="adm-s10 adm-mute">${x.kind} · ${Number(x.n || 0)} time${Number(x.n) === 1 ? '' : 's'} · last ${fd(x.last_seen_at)}</span></span><button type="button" class="adm-btn ghost sm" onclick="showAdminAiTeachModal('${js(x.normalized_question)}')">Teach</button><button type="button" class="adm-btn sm" onclick="showAdminAiTrainingModal('${js(x.normalized_question)}','')">Train</button></div>`).join('') || '<div class="adm-empty">Nothing to teach in this window.</div>'}
      </section>
      ${(r.unresolved_queries || []).length ? `<section class="adm-card"><div class="adm-bar"><b class="adm-s13 adm-flex">Needs attention</b><span class="adm-s11 adm-mute">Users likely didn’t get a useful answer</span></div>${r.unresolved_queries.slice(0, 20).map((x) => aiQRow(x, { teach: true })).join('')}</section>` : ''}
      <section class="adm-card"><div class="adm-bar"><b class="adm-s13 adm-flex">Recent questions</b><span class="adm-s11 adm-mute">${(r.recent_queries || []).length} in ${Number(_adminAiDays)} days</span></div>${(r.recent_queries || []).slice(0, 20).map((x) => aiQRow(x)).join('') || '<div class="adm-empty">No recent AI questions.</div>'}</section>
      <section class="adm-card adm-pad">
        <div class="adm-line"><span class="adm-col adm-flex"><b class="adm-s13">Intent directory · ${dir.length}</b><small class="adm-s11 adm-mute">Use these when teaching repeated fallback questions</small></span>
          <input class="adm-in" id="admAiDq" type="search" aria-label="Search intents" placeholder="Search intents" value="${e(_admAiDq)}" oninput="admAiDir('q',this.value)">
          ${seg([['all', 'All'], ['Spending', 'Spending'], ['Friends & trips', 'Friends & trips'], ['Cards & money', 'Cards & money']], _admAiGrp, (v) => `admAiDir('g','${v}')`, 'Intent group')}</div>
        <div class="adm-dir">${dir.map((it) => `<div><span class="adm-line"><b class="adm-s12 adm-flex">${e(it.label)}</b><span class="adm-mono adm-s9 adm-green">${e(it.key)}</span></span><span class="adm-s11">${e(it.description)}</span><i class="adm-s10 adm-mute">“${e((it.examples || [])[0] || '')}”</i></div>`).join('') || '<span class="adm-s12 adm-mute">No intents match.</span>'}</div>
      </section>`;
    if (focus != null) { const n = document.getElementById('admAiDq'); if (n) { n.focus(); try { n.setSelectionRange(focus, focus); } catch (_) {} } }
  }
  function admAiDir(k, v) { if (k === 'q') _admAiDq = String(v || ''); else _admAiGrp = v; renderAdminAiLearning(); }

  const api_ = {
    renderAdminShell, syncAdminBackupButton, admGo,
    _renderAdminUsersPage, _adminUserSetFilter, admUserMenu, admCloseMenu, admRole, admGenPw, adminGenStrongPassword,
    showAdminCreateUserModal, showAdminUserModal, adminGenOtp, doGenOtp, adminResetLink, admCopy, admPick,
    renderAdminSocieties, renderAdminExpenseStats, renderAdminPublicStats, admPubDirty, loadAdminPlans,
    _renderAdminSubsPage, showNewSubModal, showSubModal, renderAdminCurrencies, openAdminCurrencyModal, admCurPreview,
    portalFilter, renderAdminPortalAccess, renderAdminAiLearning, admAiDir,
  };
  Object.assign(root, api_);
  root.__admHead = head;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ini, tileFor, fd, dateOnly, daysSince, fmtRate, limitLabel, deviceLabel, userStatus, filterUsers, userCounts, intentGroup, aiTotals, shortNum, normPlan, ...api_ };
  }
})(typeof window !== 'undefined' ? window : globalThis);
