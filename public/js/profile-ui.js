/* Profile settings pop-up — compact redesign (prf- prefix).
 * Loaded before app.js. Uses app.js / utils.js globals at call time (api, toast,
 * showModal, closeModal, confirmDialog, escHtml, fmtDate, refreshCurrentUser,
 * getShowExpensePageIncomeHistoryPreference, setShowExpensePageIncomeHistoryPreference,
 * getCurrencyPrefsForCode, setCurrencyPrefs, _currentUser, currentTab …).
 * Same endpoints as before: PUT/DELETE /api/auth/profile, POST /api/auth/profile-photo,
 * POST /api/auth/change-password, GET /api/auth/sessions, POST /api/auth/logout-session,
 * POST /api/auth/logout-other-sessions, GET/POST /api/live-split/whatsapp. */
(function (root) {
  'use strict';

  const M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY = 86400000;
  const STALE_DAYS = 30;
  const CURRENCIES = [
    ['INR', '₹', 'Indian rupee'], ['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['GBP', '£', 'British pound'],
    ['AED', 'AED', 'UAE dirham'], ['CAD', 'C$', 'Canadian dollar'], ['AUD', 'A$', 'Australian dollar'],
    ['SGD', 'S$', 'Singapore dollar'], ['JPY', '¥', 'Japanese yen'], ['CNY', '¥', 'Chinese yuan'], ['THB', '฿', 'Thai baht'],
  ];

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function e(v) { return typeof escHtml === 'function' ? escHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function js(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n').replace(/</g, '\\x3c'); }
  function initials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).map((w) => w.charAt(0)).slice(0, 2).join('').toUpperCase() || 'U';
  }
  function pwStrength(p) {
    const s = String(p || '');
    if (!s) return 0;
    let n = 0;
    if (s.length >= 6) n += 1;
    if (s.length >= 10) n += 1;
    if (/[A-Z]/.test(s) && /[a-z]/.test(s)) n += 1;
    if (/\d/.test(s) && /[^A-Za-z0-9]/.test(s)) n += 1;
    return Math.max(1, n);
  }
  function phoneOk(m) {
    const s = String(m || '').trim();
    return /^\+?\d[\d\s-]{8,16}$/.test(s) && s.replace(/\D/g, '').length >= 10;
  }
  function daysSince(v, now) {
    const t = Date.parse(v || '');
    if (Number.isNaN(t)) return 0;
    return Math.floor(((now || Date.now()) - t) / DAY);
  }
  function fmtStamp(v, now) {
    const d = new Date(v || '');
    if (!v || Number.isNaN(d.getTime())) return '—';
    const yr = new Date(now || Date.now()).getFullYear();
    const h = d.getHours();
    return `${d.getDate()} ${M3[d.getMonth()]}${d.getFullYear() !== yr ? ` ${d.getFullYear()}` : ''}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  }
  function relTime(v, now) {
    const t = Date.parse(v || '');
    if (Number.isNaN(t)) return '—';
    const mins = Math.max(0, Math.round(((now || Date.now()) - t) / 60000));
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
    const days = Math.round(mins / 1440);
    if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
    return fmtStamp(v, now).split(',')[0];
  }
  function lastSeen(s) { return (s && (s.last_seen_at || s.created_at)) || ''; }
  function isStale(s, now) { return !!s && !s.current && daysSince(lastSeen(s), now) > STALE_DAYS; }
  function groupSessions(list, now) {
    const sessions = Array.isArray(list) ? list : [];
    const mobile = sessions.filter((s) => s.kind === 'mobile');
    const web = sessions.filter((s) => s.kind !== 'mobile');
    return { web, mobile, stale: sessions.filter((s) => isStale(s, now)), total: sessions.length };
  }
  // Returns { error, tab } or null when the form can be saved.
  function validate(f) {
    if (!String(f.name || '').trim()) return { error: 'Display name can’t be empty', tab: 'profile' };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(f.email || '').trim())) return { error: 'Enter a valid email', tab: 'profile' };
    if (String(f.mobile || '').trim() && !phoneOk(f.mobile)) return { error: 'Mobile number looks incomplete', tab: 'profile' };
    if (f.cur0 || f.new1 || f.new2) {
      if (!f.cur0) return { error: 'Enter your current password', tab: 'sec' };
      if (String(f.new1 || '').length < 6) return { error: 'New password needs 6+ characters', tab: 'sec' };
      if (f.new1 !== f.new2) return { error: 'New passwords don’t match', tab: 'sec' };
    }
    return null;
  }

  // ── icons ────────────────────────────────────────────────────────────────
  const I = {
    cam: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    x: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    wa: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#1DA851" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/></svg>',
    phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2F55B5" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>',
    web: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#1B5E3F" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/></svg>',
  };

  // ── state for the open pop-up ────────────────────────────────────────────
  const st = { tab: 'profile', snap: null, preview: '', sessions: null, err: '' };

  function $(id) { return document.getElementById(id); }
  function avatarHtml(url, name, size) {
    const txt = `<span class="prf-av-i">${e(initials(name))}</span>`;
    return url ? `<img src="${e(url)}" alt="" onerror="this.remove()">${txt}` : txt;
  }
  function sw(id, on, label, extra) {
    return `<button type="button" class="prf-sw${on ? ' on' : ''}" id="${id}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${e(label)}"${extra || ''}><span></span></button>`;
  }
  function roleLabel(u) { return u?.role === 'admin' ? 'Admin' : 'User'; }

  function readForm() {
    return {
      name: $('pfName')?.value || '',
      email: $('pfEmail')?.value || '',
      mobile: $('pfMobile')?.value || '',
      currency: $('pfCurrency')?.value || 'INR',
      avatar: $('pfAvatar')?.value || '',
      file: !!$('pfPhoto')?.files?.[0],
      income: $('pfShowExpenseIncomeHistory')?.getAttribute('aria-checked') === 'true',
      cur0: $('pfCurrentPwd')?.value || '',
      new1: $('pfNewPwd')?.value || '',
      new2: $('pfConfirmPwd')?.value || '',
    };
  }
  function isDirty(f) {
    const s = st.snap || {};
    return f.file || !!(f.cur0 || f.new1 || f.new2)
      || ['name', 'email', 'mobile', 'currency', 'avatar', 'income'].some((k) => String(f[k]).trim() !== String(s[k]).trim());
  }

  function refreshChrome() {
    const f = readForm();
    const dirty = isDirty(f);
    const stat = $('prfStat');
    if (stat) {
      stat.textContent = st.err || (dirty ? 'Unsaved changes' : 'All changes saved');
      stat.className = `prf-stat${st.err ? ' is-err' : dirty ? ' is-dirty' : ''}`;
    }
    const save = $('prfSave');
    if (save) save.classList.toggle('is-idle', !dirty);
    const cancel = $('prfCancel');
    if (cancel) cancel.textContent = dirty ? 'Discard' : 'Close';
    const hn = $('prfHeroName');
    if (hn) hn.textContent = f.name.trim() || 'Your profile';
    const he = $('prfHeroMail');
    if (he) he.textContent = `${f.email.trim() || '—'} · ${roleLabel(root._currentUser)}`;
    const url = st.preview || f.avatar.trim();
    ['prfHeroAv', 'prfRowAv'].forEach((id) => { const el = $(id); if (el) el.innerHTML = avatarHtml(url, f.name); });
    const pl = $('prfPicL');
    if (pl) pl.textContent = f.file ? `${$('pfPhoto').files[0].name} — save to upload` : (f.avatar.trim() || 'No picture — initials shown');
    const rm = $('prfPicRm');
    if (rm) rm.hidden = !(f.file || f.avatar.trim());
    // password meter
    const n = pwStrength(f.new1);
    const col = ['#D5DED9', '#B42318', '#C27C0E', '#2F7A6B', '#1B5E3F'][n];
    document.querySelectorAll('#prfMeter > i').forEach((bar, i) => { bar.style.background = i < n ? col : '#E4EAE6'; });
    const ml = $('prfMeterL');
    if (ml) {
      ml.textContent = !f.new1 ? 'Leave blank to keep current' : (f.new2 && f.new2 !== f.new1 ? 'Passwords don’t match' : ['', 'Weak', 'Okay', 'Good', 'Strong'][n]);
      ml.style.color = f.new1 ? (f.new2 && f.new2 !== f.new1 ? '#B42318' : col) : '#6B7A71';
    }
  }

  function setTab(tab) {
    st.tab = tab;
    document.querySelectorAll('#prfTabs [data-ptab]').forEach((b) => {
      const on = b.dataset.ptab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.prf-pane').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
  }

  function currencyOptions(code) {
    const known = CURRENCIES.some(([c]) => c === code);
    return (known ? CURRENCIES : [[code, code, 'Current'], ...CURRENCIES])
      .map(([c, sym, l]) => `<option value="${e(c)}"${c === code ? ' selected' : ''}>${e(sym)} ${e(c)} · ${e(l)}</option>`).join('');
  }

  function profilePane(u, income) {
    return `<section class="prf-pane" data-pane="profile">
      <div class="prf-grid">
        <label class="prf-l">Display name<input class="prf-in" id="pfName" value="${e(u.display_name || '')}" autocomplete="name"></label>
        <label class="prf-l">Email<input class="prf-in" id="pfEmail" type="email" value="${e(u.email || '')}" autocomplete="email"></label>
        <label class="prf-l">Mobile number<input class="prf-in prf-mono" id="pfMobile" type="tel" value="${e(u.mobile || '')}" placeholder="+91 98765 43210" autocomplete="tel"></label>
        <label class="prf-l">Currency<select class="prf-in" id="pfCurrency">${currencyOptions(u.currency_code || 'INR')}</select></label>
      </div>
      <div class="prf-row">
        <span class="prf-av prf-av-40" id="prfRowAv"></span>
        <span class="prf-rt"><b>Profile picture</b><small class="prf-mono" id="prfPicL"></small></span>
        <label class="prf-btn prf-ghost">Upload<input type="file" id="pfPhoto" accept="image/*" class="prf-file"></label>
        <button type="button" class="prf-btn prf-ghost prf-red" id="prfPicRm">Remove</button>
        <input type="hidden" id="pfAvatar" value="${e(u.avatar_url || '')}">
      </div>
      <div id="pfWhatsAppOptIn" hidden></div>
      <input type="hidden" id="prfIncomeSnap" value="${income ? '1' : '0'}">
    </section>`;
  }

  function securityPane(u) {
    const audit = [
      ['Created', u?.created_at ? `${fd(u.created_at)}${u.created_by ? ` by #${u.created_by}` : ''}` : 'Not available'],
      ['Modified', u?.updated_at ? `${fd(u.updated_at)}${u.updated_by ? ` by #${u.updated_by}` : ''}` : 'Not available'],
      ['Deleted', u?.deleted_at ? `${fd(u.deleted_at)}${u.deleted_by ? ` by #${u.deleted_by}` : ''}` : 'Not deleted'],
    ];
    return `<section class="prf-pane" data-pane="sec" hidden>
      <span class="prf-sec">CHANGE PASSWORD</span>
      <label class="prf-l">Current password<input class="prf-in" id="pfCurrentPwd" type="password" autocomplete="current-password"></label>
      <div class="prf-grid">
        <label class="prf-l">New password<input class="prf-in" id="pfNewPwd" type="password" autocomplete="new-password" placeholder="At least 6 characters"></label>
        <label class="prf-l">Confirm new password<input class="prf-in" id="pfConfirmPwd" type="password" autocomplete="new-password"></label>
      </div>
      <div class="prf-meter-row"><span class="prf-meter" id="prfMeter"><i></i><i></i><i></i><i></i></span><span class="prf-meter-l" id="prfMeterL"></span></div>
      <label class="prf-check"><input type="checkbox" id="prfShowPw">Show passwords</label>
      <span class="prf-sec">DANGER ZONE</span>
      <div class="prf-danger">
        <span class="prf-rt"><b>Delete account</b><small>Signs you out everywhere and disables your account. Data is kept for admin review and can only be restored by an admin.</small></span>
        <button type="button" class="prf-btn prf-solid-red" id="prfDelAsk">Delete account…</button>
        <div class="prf-del" id="prfDelBox" hidden>
          <label class="prf-l">Type DELETE to confirm<input class="prf-in prf-mono" id="prfDelIn" autocomplete="off"></label>
          <div class="prf-del-a"><button type="button" class="prf-btn prf-ghost" id="prfDelNo">Cancel</button><button type="button" class="prf-btn prf-solid-red" id="prfDelYes" disabled>Delete my account</button></div>
        </div>
      </div>
      <div class="prf-audit"><span class="prf-sec">AUDIT</span>${audit.map(([l, v]) => `<span><span>${l}</span><b>${e(v)}</b></span>`).join('')}</div>
    </section>`;
  }

  function fd(v) {
    const d = new Date(v || '');
    if (Number.isNaN(d.getTime())) return typeof fmtDate === 'function' ? fmtDate(v) : String(v || '');
    return `${d.getDate()} ${M3[d.getMonth()]} ${d.getFullYear()}`;
  }

  function devicesPane() {
    return `<section class="prf-pane" data-pane="dev" hidden><div id="pfSessionSummary" class="prf-muted">Loading active devices…</div><div id="pfSessionsList"></div></section>`;
  }

  // Six colour themes (theme-colors.js). The tiles keep their real colours (data-theme-keep), whatever
  // theme is showing. Picking one saves it on the account at once, so the phone app follows.
  function themeTiles() {
    const app = root.AppTheme;
    const list = (app && app.themes) || (root.ThemeColors && root.ThemeColors.THEMES) || [];
    if (!list.length) return '';
    const cur = (app && app.current) || 'forest';
    const tile = (t) => {
      const on = t.id === cur;
      return `<button type="button" class="prf-theme${on ? ' on' : ''}" role="radio" aria-checked="${on ? 'true' : 'false'}" data-theme-id="${e(t.id)}">`
        + `<span class="prf-theme-sw" aria-hidden="true" style="background:${e(t.swatch[2])}"><i style="background:${e(t.swatch[0])}"></i><b style="background:${e(t.swatch[1])}"></b></span>`
        + `<span class="prf-theme-t"><b>${e(t.name)}${t.mode === 'dark' ? ' <em>DARK</em>' : ''}</b><small>${e(t.blurb)}</small></span>`
        + '</button>';
    };
    return '<span class="prf-sec">THEME</span>'
      + `<div class="prf-themes" id="prfThemes" role="radiogroup" aria-label="Theme" data-theme-keep>${list.map(tile).join('')}</div>`
      + '<small class="prf-muted prf-theme-note">Applies to this website and the phone app on this account.</small>';
  }

  async function pickTheme(id) {
    const app = root.AppTheme;
    if (!app || id === app.current) return;
    const tiles = document.querySelectorAll('#prfThemes [data-theme-id]');
    tiles.forEach((b) => { b.disabled = true; });
    try {
      await app.choose(id);
      tiles.forEach((b) => { const on = b.dataset.themeId === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      if (typeof toast === 'function') toast('Theme changed', 'success');
    } catch (err) {
      if (typeof toast === 'function') toast(err.message || 'Could not change the theme', 'error');
    } finally {
      tiles.forEach((b) => { b.disabled = false; });
    }
  }

  function prefsPane(income) {
    return `<section class="prf-pane" data-pane="pref" hidden>
      ${themeTiles()}
      <span class="prf-sec">EXPENSES</span>
      <div class="prf-row prf-pref${income ? ' is-on' : ''}" id="prfIncomeRow">
        <span class="prf-rt"><b>Show income history in Expenses</b><small>Bank top-ups appear in the Expenses list. They don’t change expense totals.</small></span>
        ${sw('pfShowExpenseIncomeHistory', income, 'Show income history in Expenses')}
      </div>
    </section>`;
  }

  function sessionRow(s, now) {
    const stale = isStale(s, now);
    const mob = s.kind === 'mobile';
    const months = Math.max(1, Math.round(daysSince(lastSeen(s), now) / 30));
    return `<div class="prf-dev${s.current ? ' is-cur' : ''}">
      <span class="prf-dev-ic${mob ? ' is-mob' : ''}">${mob ? I.phone : I.web}</span>
      <span class="prf-rt"><span class="prf-dev-t"><b>${e(s.label || 'Device')}</b>${s.current ? '<em class="prf-tag">THIS DEVICE</em>' : ''}${stale ? `<em class="prf-tag is-amb">Inactive ${months} mo</em>` : ''}</span><small>${e(s.subtitle || '')}</small></span>
      <span class="prf-dev-m"><span>Active <b class="${stale ? 'is-amb' : ''}">${s.current ? 'now' : e(relTime(lastSeen(s), now))}</b></span><span>Signed in ${e(fmtStamp(s.created_at, now))}</span></span>
      <button type="button" class="prf-btn prf-ghost prf-red prf-sm" onclick="logoutSingleDevice('${js(s.id)}','${js(s.kind)}',${s.current ? 'true' : 'false'})">${s.current ? 'Log out here' : 'Log out'}</button>
    </div>`;
  }

  function renderActiveLoginSessions(payload) {
    const listEl = $('pfSessionsList');
    const summaryEl = $('pfSessionSummary');
    if (!listEl || !summaryEl) return;
    st.sessions = payload || {};
    const now = Date.now();
    const g = groupSessions(st.sessions.sessions, now);
    const tabBtn = document.querySelector('#prfTabs [data-ptab="dev"]');
    if (tabBtn) tabBtn.textContent = `Devices · ${g.total}`;
    summaryEl.className = 'prf-dev-bar';
    summaryEl.innerHTML = `<span class="prf-counts"><span>Active logins <b class="prf-mono">${g.total}</b></span><span>Browser <b class="prf-mono">${g.web.length}</b></span><span>Mobile <b class="prf-mono">${g.mobile.length}</b></span></span>
      ${g.stale.length ? `<button type="button" class="prf-btn prf-ghost prf-amb prf-sm" onclick="prfLogoutInactive()">Log out inactive (${g.stale.length})</button>` : ''}
      ${g.total > 1 ? '<button type="button" class="prf-btn prf-ghost prf-red prf-sm" onclick="logoutOtherDevices()">Log out all other devices</button>' : ''}`;
    if (!g.total) { listEl.innerHTML = '<div class="prf-muted">No active sessions found.</div>'; return; }
    listEl.innerHTML = [['BROWSERS', g.web], ['MOBILE APP', g.mobile]].filter(([, items]) => items.length)
      .map(([l, items]) => `<div class="prf-grp"><span class="prf-sec">${l} · ${items.length}</span><div class="prf-list">${items.map((s) => sessionRow(s, now)).join('')}</div></div>`).join('');
  }

  async function loadActiveLoginSessions() {
    const listEl = $('pfSessionsList');
    const summaryEl = $('pfSessionSummary');
    if (!listEl || !summaryEl) return;
    try {
      const data = await api('/api/auth/sessions');
      if (data?.error) throw new Error(data.error);
      renderActiveLoginSessions(data || {});
    } catch (err) {
      summaryEl.className = 'prf-muted';
      summaryEl.textContent = 'Could not load active devices.';
      listEl.innerHTML = `<div class="prf-muted prf-red">${e(err.message || 'Could not load active devices.')}</div>`;
    }
  }

  async function logoutSingleDevice(sessionId, kind, isCurrent) {
    const ok = await confirmDialog(isCurrent ? 'Log out of this device? You’ll go back to the sign-in page.' : 'Log out this device?');
    if (!ok) return;
    try {
      const data = await api('/api/auth/logout-session', { method: 'POST', body: { session_id: sessionId, kind } });
      if (data?.current_session_revoked) { root.location.href = data.redirect || '/login'; return; }
      if (data && data.success === false) throw new Error(data.error || 'Could not log out that device');
      toast('Device logged out', 'success');
      await loadActiveLoginSessions();
    } catch (err) {
      toast(err.message || 'Could not log out that device', 'error');
    }
  }

  async function prfLogoutInactive() {
    const stale = groupSessions(st.sessions?.sessions, Date.now()).stale;
    if (!stale.length) return;
    const ok = await confirmDialog(`Log out ${stale.length} login${stale.length === 1 ? '' : 's'} not used in the last ${STALE_DAYS} days?`);
    if (!ok) return;
    let done = 0;
    for (const s of stale) {
      try {
        const r = await api('/api/auth/logout-session', { method: 'POST', body: { session_id: s.id, kind: s.kind } });
        if (r?.success !== false) done += 1;
      } catch (_) { /* keep going */ }
    }
    toast(`${done} inactive login${done === 1 ? '' : 's'} logged out`, done ? 'success' : 'error');
    await loadActiveLoginSessions();
  }

  async function logoutOtherDevices() {
    const total = Number(st.sessions?.summary?.total || st.sessions?.sessions?.length || 0);
    const ok = await confirmDialog(`Log out ${total > 1 ? `${total - 1} other login${total - 1 === 1 ? '' : 's'}` : 'every other browser and device'}? This device stays signed in.`);
    if (!ok) return;
    try {
      const data = await api('/api/auth/logout-other-sessions', { method: 'POST' });
      const n = Number(data?.revoked_count || 0);
      toast(`Logged out ${n} other session${n === 1 ? '' : 's'}`, 'success');
      await loadActiveLoginSessions();
    } catch (err) {
      toast(err.message || 'Could not log out other devices', 'error');
    }
  }

  // Linked friends can remind this user through WhatsApp only after this opt-in. Uses the saved profile number.
  async function loadProfileWhatsAppOptIn(next) {
    const slot = $('pfWhatsAppOptIn');
    if (!slot) return;
    let data = next;
    if (!data) {
      try { data = await api('/api/live-split/whatsapp'); } catch (_) { return; }
    }
    if (!data?.success || !data.server) { slot.hidden = true; return; }
    const o = data.optin || {};
    const note = !o.mobile_valid ? 'Save a valid mobile number above first'
      : o.mobile_changed ? `Your number changed since you allowed this. Turn it on again to use …${o.mobile_suffix}.`
      : o.opted_in ? `Friends can send reminders and balance updates to …${o.mobile_suffix}. Reply STOP in WhatsApp to turn this off.`
      : `Off — linked friends can only nudge you in the app. Your number is never shown to them.`;
    slot.hidden = false;
    slot.innerHTML = `<span class="prf-sec">WHATSAPP</span>
      <div class="prf-row prf-wa${o.opted_in ? ' is-on' : ''}${o.mobile_valid ? '' : ' is-off'}">
        <span class="prf-wa-ic">${I.wa}</span>
        <span class="prf-rt"><b>Allow Live Split reminders from friends</b><small class="${o.mobile_valid ? '' : 'prf-amb'}">${e(note)}</small></span>
        ${sw('pfWhatsAppOptInToggle', !!o.opted_in, 'Allow Live Split WhatsApp reminders', o.mobile_valid ? '' : ' disabled')}
      </div>`;
    const toggle = $('pfWhatsAppOptInToggle');
    toggle.onclick = async () => {
      const enabled = toggle.getAttribute('aria-checked') !== 'true';
      toggle.disabled = true;
      let result = null;
      try { result = await api('/api/live-split/whatsapp', { method: 'POST', body: { enabled } }); } catch (err) { result = { error: err.message }; }
      if (!result?.success) {
        toggle.disabled = false;
        toast(result?.error || 'Could not update WhatsApp reminders.', 'error');
        return;
      }
      toast(enabled ? 'Friends can now send you WhatsApp reminders.' : 'WhatsApp reminders from friends turned off.', 'success');
      loadProfileWhatsAppOptIn(result);
    };
  }

  async function uploadCurrentProfilePhoto() {
    const file = $('pfPhoto')?.files?.[0];
    if (!file) return '';
    const fdata = new FormData();
    fdata.append('photo', file);
    const res = await fetch('/api/auth/profile-photo', { method: 'POST', body: fdata });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) throw new Error(data?.error || 'Profile photo upload failed');
    return data.avatar_url || '';
  }

  async function reloadLists() {
    const tabNow = typeof currentTab !== 'undefined' ? currentTab : '';
    if (tabNow === 'expenses' && typeof loadExpenses === 'function') loadExpenses();
    else if (tabNow === 'livesplit' && typeof loadLiveSplit === 'function') await loadLiveSplit();
  }

  function fail(msg, tab) {
    st.err = msg;
    if (tab) setTab(tab);
    refreshChrome();
  }

  async function saveProfileSettings() {
    const f = readForm();
    if (!isDirty(f)) { toast('Nothing to save', 'info'); return; }
    const bad = validate(f);
    if (bad) { fail(bad.error, bad.tab); return; }
    const btn = $('prfSave');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const done = () => { if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; } };
    try {
      let avatar_url = f.avatar.trim();
      if (f.file) avatar_url = (await uploadCurrentProfilePhoto()) || avatar_url;
      const s = st.snap || {};
      const profileChanged = f.file || ['name', 'email', 'mobile', 'currency', 'avatar'].some((k) => String(f[k]).trim() !== String(s[k]).trim());
      if (profileChanged) {
        const currencyPrefs = typeof getCurrencyPrefsForCode === 'function'
          ? getCurrencyPrefsForCode(f.currency, root._currentUser?.locale_code)
          : { currency_code: f.currency, locale_code: root._currentUser?.locale_code || 'en-IN' };
        const res = await api('/api/auth/profile', {
          method: 'PUT',
          body: { display_name: f.name.trim(), email: f.email.trim(), mobile: f.mobile.trim(), avatar_url, ...currencyPrefs },
        });
        if (!res?.success) { done(); fail(res?.error || 'Profile update failed', 'profile'); return; }
        if (typeof setCurrencyPrefs === 'function') setCurrencyPrefs(res.user || currencyPrefs);
        // Saved: if the password step below fails, a retry must not send the profile again.
        Object.assign(st.snap, { name: f.name, email: f.email, mobile: f.mobile, currency: f.currency, avatar: avatar_url });
        const photo = $('pfPhoto');
        if (photo) photo.value = '';
        if ($('pfAvatar')) $('pfAvatar').value = avatar_url;
      }
      if (typeof setShowExpensePageIncomeHistoryPreference === 'function') setShowExpensePageIncomeHistoryPreference(f.income);
      let pwChanged = false;
      if (f.cur0 || f.new1 || f.new2) {
        const pw = await api('/api/auth/change-password', { method: 'POST', body: { current_password: f.cur0, new_password: f.new1 } });
        if (!pw?.success) {
          done();
          fail(pw?.error || 'Password change failed', 'sec');
          if (profileChanged) { toast('Profile saved · password not changed', 'warning'); reloadLists(); }
          return;
        }
        pwChanged = true;
      }
      if (typeof refreshCurrentUser === 'function') await refreshCurrentUser();
      done();
      showProfileSettings(st.tab);
      toast(`Profile saved${pwChanged ? ' · password changed' : ''}`, 'success');
      if (profileChanged || f.income !== s.income) await reloadLists();
    } catch (err) {
      done();
      fail(err.message || 'Could not save changes');
    }
  }

  async function deleteOwnAccount() {
    if (($('prfDelIn')?.value || '').trim() !== 'DELETE') return;
    const btn = $('prfDelYes');
    if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
    const res = await api('/api/auth/profile', { method: 'DELETE' });
    if (!res?.success) {
      if (btn) { btn.disabled = false; btn.textContent = 'Delete my account'; }
      toast(res?.error || 'Account deletion failed', 'error');
      return;
    }
    root.location.href = res.redirect || '/login';
  }

  function bind() {
    const modal = $('modalContent').querySelector('.modal-inner') || $('modalContent');
    modal.querySelectorAll('#prfTabs [data-ptab]').forEach((b) => { b.onclick = () => setTab(b.dataset.ptab); });
    modal.querySelectorAll('#prfThemes [data-theme-id]').forEach((b) => { b.onclick = () => pickTheme(b.dataset.themeId); });
    modal.addEventListener('input', () => { st.err = ''; refreshChrome(); });
    modal.addEventListener('change', () => { st.err = ''; refreshChrome(); });
    const photo = $('pfPhoto');
    photo.onchange = () => {
      if (st.preview) { try { URL.revokeObjectURL(st.preview); } catch (_) {} }
      const file = photo.files?.[0];
      st.preview = file && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
      refreshChrome();
    };
    $('prfHeroPick').onchange = (ev) => {
      // The hero camera uses its own input; mirror the chosen file into #pfPhoto.
      const file = ev.target.files?.[0];
      if (!file) return;
      try { const dt = new DataTransfer(); dt.items.add(file); photo.files = dt.files; } catch (_) { return; }
      photo.onchange();
    };
    $('prfPicRm').onclick = () => {
      photo.value = '';
      if (st.preview) { try { URL.revokeObjectURL(st.preview); } catch (_) {} }
      st.preview = '';
      $('pfAvatar').value = '';
      refreshChrome();
    };
    const income = $('pfShowExpenseIncomeHistory');
    income.onclick = () => {
      const on = income.getAttribute('aria-checked') !== 'true';
      income.setAttribute('aria-checked', on ? 'true' : 'false');
      income.classList.toggle('on', on);
      $('prfIncomeRow').classList.toggle('is-on', on);
      refreshChrome();
    };
    $('prfShowPw').onchange = (ev) => {
      ['pfCurrentPwd', 'pfNewPwd', 'pfConfirmPwd'].forEach((id) => { $(id).type = ev.target.checked ? 'text' : 'password'; });
    };
    $('prfDelAsk').onclick = () => { $('prfDelBox').hidden = false; $('prfDelAsk').hidden = true; $('prfDelIn').focus(); };
    $('prfDelNo').onclick = () => { $('prfDelBox').hidden = true; $('prfDelAsk').hidden = false; $('prfDelIn').value = ''; $('prfDelYes').disabled = true; };
    $('prfDelIn').addEventListener('input', (ev) => { ev.stopPropagation(); $('prfDelYes').disabled = ev.target.value.trim() !== 'DELETE'; });
    $('prfDelYes').onclick = deleteOwnAccount;
    $('prfCancel').onclick = () => closeModal();
    $('prfSave').onclick = saveProfileSettings;
    modal.querySelector('.prf-body').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && ev.target.type !== 'file' && ev.target.id !== 'prfDelIn') { ev.preventDefault(); saveProfileSettings(); }
    });
  }

  function showProfileSettings(tab) {
    const u = root._currentUser;
    if (!u) return;
    const income = typeof getShowExpensePageIncomeHistoryPreference === 'function' ? !!getShowExpensePageIncomeHistoryPreference() : false;
    st.tab = ['profile', 'sec', 'dev', 'pref'].includes(tab) ? tab : 'profile';
    st.err = '';
    st.preview = '';
    st.sessions = null;
    st.snap = { name: u.display_name || '', email: u.email || '', mobile: u.mobile || '', currency: u.currency_code || 'INR', avatar: u.avatar_url || '', income };
    const chips = [
      [roleLabel(u), u.role === 'admin' ? 'is-gold' : ''],
      [u.currency_code || 'INR', ''],
      u.created_at ? [`Since ${fd(u.created_at)}`, ''] : null,
    ].filter(Boolean);
    root.__modalClassName = 'prf-modal';
    showModal(`<div class="prf-hero">
        <label class="prf-av prf-av-56 prf-av-pick" aria-label="Change profile picture" title="Change profile picture"><span id="prfHeroAv" class="prf-av-fill"></span><span class="prf-cam">${I.cam}</span><input type="file" id="prfHeroPick" accept="image/*" class="prf-file"></label>
        <div class="prf-ht"><h2 id="prfHeroName"></h2><span id="prfHeroMail"></span><span class="prf-chips">${chips.map(([l, c]) => `<span class="prf-chip ${c}">${e(l)}</span>`).join('')}</span></div>
        <button type="button" class="prf-x" aria-label="Close" onclick="closeModal()">${I.x}</button>
      </div>
      <div class="prf-tabs" id="prfTabs" role="tablist">
        ${[['profile', 'Profile'], ['sec', 'Security'], ['dev', 'Devices'], ['pref', 'Preferences']].map(([k, l]) => `<button type="button" role="tab" data-ptab="${k}">${l}</button>`).join('')}
      </div>
      <div class="prf-body">${profilePane(u, income)}${securityPane(u)}${devicesPane()}${prefsPane(income)}</div>
      <div class="prf-foot"><span class="prf-stat" id="prfStat" role="status"></span><div class="prf-foot-a"><button type="button" class="prf-btn prf-ghost prf-lg" id="prfCancel">Close</button><button type="button" class="prf-btn prf-solid prf-lg" id="prfSave">Save changes</button></div></div>`);
    bind();
    setTab(st.tab);
    refreshChrome();
    setTimeout(() => { loadActiveLoginSessions(); loadProfileWhatsAppOptIn(); }, 0);
  }

  Object.assign(root, {
    showProfileSettings, saveProfileSettings, deleteOwnAccount, uploadCurrentProfilePhoto,
    loadProfileWhatsAppOptIn, renderActiveLoginSessions, loadActiveLoginSessions,
    logoutSingleDevice, logoutOtherDevices, prfLogoutInactive,
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { initials, pwStrength, phoneOk, daysSince, fmtStamp, relTime, isStale, groupSessions, validate, themeTiles };
  }
})(typeof window !== 'undefined' ? window : globalThis);
