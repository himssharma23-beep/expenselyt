// Friend EMIs page (tab "friendemis"): EMIs you carry on your card for a friend who pays you back.
// Hero stats, loan cards with an inline schedule, a "By friend" panel and the month panel.
// Loaded before app.js. The shared page state (_friendEmiRecords, _friendEmiFilter, ...) lives in app.js;
// the panel-only state (picked friend, open menu, month) lives here.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONFULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const TILES = ['#1B5E3F', '#2F55B5', '#B4533A', '#8E5BA8', '#C27C0E', '#2F7A6B', '#B4235F'];

  const iso = v => String(v || '').slice(0, 10);
  const dayMon = v => { const d = iso(v); return d ? Number(d.slice(8, 10)) + ' ' + MON3[Number(d.slice(5, 7)) - 1] : '-'; };
  const dayMonYr = v => { const d = iso(v); return d ? dayMon(d) + ' ' + d.slice(2, 4) : '-'; };
  const daysFrom = (a, b) => Math.round((Date.parse(iso(a) + 'T00:00:00Z') - Date.parse(iso(b) + 'T00:00:00Z')) / 864e5);
  const money = n => (typeof fmtCur === 'function' ? fmtCur(n) : '₹' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN'));
  const cur0 = n => money(Math.round(Number(n) || 0)).replace(/[.,]00(?=\D*$)/, '');
  const isPaid = inst => Number(inst.paid_amount) > 0;
  const initials = name => String(name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase() || '?';
  const hash = s => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
  const tileColor = id => TILES[Math.abs(Number(id) || 0) % TILES.length];
  const friendColor = name => TILES[hash(String(name || '').trim().toLowerCase()) % TILES.length];
  const sameId = (a, b) => String(a) === String(b);
  const friendOf = r => String(r.friend_name || '').trim() || 'Friend';
  const firstName = name => String(name || '').trim().split(/\s+/)[0] || 'there';
  const attr = v => escHtml(JSON.stringify(String(v)));
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const thisMonth = () => (typeof currentMonthStr === 'function' ? currentMonthStr() : today().slice(0, 7));

  // Panel-only state.
  let pickFriend = '';
  let menuId = null;
  let importOpen = false;
  let month = '';
  let filterTouched = false;

  function nextUnpaid(r) {
    return (r.installments || []).slice().sort((a, b) => a.installment_no - b.installment_no).find(inst => !isPaid(inst)) || null;
  }
  function owed(r) { return r.status === 'completed' ? 0 : Math.max(0, Number(r.remaining) || 0); }
  function received(r) { return Number(r.totalPaid) || (r.installments || []).reduce((s, i) => s + (Number(i.paid_amount) || 0), 0); }
  function cardLabel(r) {
    if (!r.credit_card_id) return '';
    const c = (typeof _emiCardMap !== 'undefined' && _emiCardMap || {})[r.credit_card_id];
    if (!c) return 'Credit card';
    return c.card_name + (c.last4 ? ' ··' + c.last4 : '');
  }

  // "Active" here means anything that is not completed yet.
  function matchesFilter(r, key) {
    if (key === 'all') return true;
    if (key === 'active') return r.status !== 'completed';
    return r.status === key;
  }

  function sortRecords(list) {
    const rank = r => (r.status === 'completed' ? 1 : 0);
    return list.slice().sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      const na = iso(nextUnpaid(a)?.due_date) || '9999', nb = iso(nextUnpaid(b)?.due_date) || '9999';
      if (na !== nb) return na < nb ? -1 : 1;
      return Number(b.id) - Number(a.id);
    });
  }

  function friendEmiStats(records) {
    const open = records.filter(r => r.status !== 'completed');
    const running = records.filter(r => r.status === 'active' || r.status === 'pending').length;
    const completed = records.length - open.length;
    const principal = records.reduce((s, r) => s + (Number(r.principal) || 0), 0);
    const grand = records.reduce((s, r) => s + (Number(r.grand_total) || 0), 0);
    const owe = open.reduce((s, r) => s + owed(r), 0);
    const monthly = open.reduce((s, r) => s + (Number(r.monthly_emi) || 0), 0);
    return { total: records.length, running, open: open.length, completed, principal, grand, owe, monthly };
  }

  // One row per friend, most money still owed first.
  function friendSummaries(records) {
    const map = new Map();
    for (const r of records) {
      const name = friendOf(r);
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, { name, n: 0, total: 0, got: 0, left: 0, active: 0, next: null, loan: null, phone: '' });
      const o = map.get(key);
      o.n += 1;
      o.total += Number(r.grand_total) || 0;
      o.got += received(r);
      o.left += owed(r);
      if (r.friend_phone && !o.phone) o.phone = r.friend_phone;
      if (r.status !== 'completed') {
        o.active += 1;
        const nx = nextUnpaid(r);
        if (nx && (!o.next || iso(nx.due_date) < iso(o.next.due_date))) { o.next = nx; o.loan = r; }
      }
    }
    return [...map.values()].sort((a, b) => (b.left - a.left) || (b.total - a.total) || a.name.localeCompare(b.name));
  }

  function reminderText(r, inst) {
    return `Hi ${firstName(friendOf(r))}, a reminder for EMI #${inst.installment_no} of ${Number(r.tenure_months) || (r.installments || []).length} – ${r.name}: ${money(inst.emi_amount)} due on ${dayMonYr(inst.due_date)}. Thanks!`;
  }
  function whatsappLink(phone, text) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    const to = d.length === 10 ? '91' + d : d.length > 10 ? d : '';
    return 'https://wa.me/' + to + '?text=' + encodeURIComponent(text);
  }

  // ---- state changes -------------------------------------------------------
  function friendEmiDefaultFilter() {
    if (filterTouched) return;
    _friendEmiFilter = (_friendEmiRecords || []).some(r => r.status !== 'completed') ? 'active' : 'all';
  }
  function friendEmiSetFilter(key) { filterTouched = true; _friendEmiFilter = key; menuId = null; renderFriendEmiTracker(); }
  function friendEmiSetTag(tag) { _friendEmiTagFilter = _friendEmiTagFilter === tag ? '' : tag; renderFriendEmiTracker(); }
  function friendEmiPick(name) {
    pickFriend = name && pickFriend.toLowerCase() !== String(name).toLowerCase() ? String(name) : '';
    menuId = null;
    renderFriendEmiTracker();
  }
  function friendEmiToggle(id) { _friendEmiExpandedId = sameId(_friendEmiExpandedId, id) ? null : id; menuId = null; renderFriendEmiTracker(); }
  function friendEmiMenu(id, event) {
    if (event) event.stopPropagation();
    menuId = sameId(menuId, id) ? null : id;
    importOpen = false;
    renderFriendEmiTracker();
  }
  function friendEmiImportMenu(event) {
    if (event) event.stopPropagation();
    importOpen = !importOpen;
    menuId = null;
    renderFriendEmiTracker();
  }
  function friendEmiCloseMenus() {
    if (!menuId && !importOpen) return;
    menuId = null; importOpen = false;
    if (typeof currentTab !== 'undefined' && currentTab === 'friendemis') renderFriendEmiTracker();
  }
  // A menu item was picked: forget the open menu and drop it from the page without a re-render.
  function friendEmiMenuDone() {
    menuId = null; importOpen = false;
    document.querySelectorAll('.fem-page .emt-menu').forEach(el => el.remove());
  }
  if (typeof document !== 'undefined' && !root.__femMenuListener) {
    root.__femMenuListener = true;
    document.addEventListener('click', event => {
      if (event.target.closest && event.target.closest('.emt-menu, .emt-menu-btn')) return;
      friendEmiCloseMenus();
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') friendEmiCloseMenus(); });
  }
  function friendEmiChangeMonth(delta) {
    const [y, m] = (month || thisMonth()).split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    renderFriendEmiTracker();
  }
  function friendEmiGoToMonth(value) { if (/^\d{4}-\d{2}$/.test(String(value || ''))) { month = value; renderFriendEmiTracker(); } }

  // Reload the records without the loading screen (after a payment or an edit).
  async function friendEmiRefresh() {
    const data = await api('/api/emi/records?for_friend=1');
    if (data) _friendEmiRecords = Array.isArray(data) ? data : (data.records || []);
    if (typeof currentTab === 'undefined' || currentTab === 'friendemis') renderFriendEmiTracker();
  }

  // ---- pay pop-up ----------------------------------------------------------
  function findInstallment(instId) {
    for (const r of _friendEmiRecords || []) {
      const inst = (r.installments || []).find(i => sameId(i.id, instId));
      if (inst) return { record: r, inst };
    }
    return null;
  }

  function showFriendEmiPayModal(instId) {
    const found = findInstallment(instId);
    if (!found) return;
    const { record, inst } = found;
    const paid = isPaid(inst);
    const manual = Number(inst.principal_component) < 0 || Number(inst.interest_component) < 0;
    const amt = paid ? inst.paid_amount : inst.emi_amount;
    const date = paid && inst.paid_date ? iso(inst.paid_date) : today();
    const info = (l, v, c) => `<div><span>${l}</span><b class="emt-mono" style="color:${c}">${v}</b></div>`;
    const who = firstName(friendOf(record));
    showModal(`<div class="modal-title">${paid ? 'Received · #' + inst.installment_no : 'Record #' + inst.installment_no + ' from ' + escHtml(who)}</div>
      <div class="emt-pay-sub">${escHtml(record.name || '')} &middot; due ${dayMonYr(inst.due_date)}</div>
      <div class="emt-pay-info">
        ${info('Due amount', money(inst.emi_amount), 'var(--t1)')}
        ${info('Principal', manual ? '—' : money(inst.principal_component), '#1B5E3F')}
        ${info('Interest', manual ? '—' : money(inst.interest_component), '#B4533A')}
      </div>
      <div class="fg">
        <label class="fl">Amount received (&#8377;)<input class="fi" type="number" id="payAmt" value="${Number(amt) || 0}" step="0.01" min="0" oninput="friendEmiPayHint(${inst.id})"></label>
        <label class="fl">Received on<input class="fi" type="date" id="payDate" value="${date}" oninput="friendEmiPayHint(${inst.id})"></label>
      </div>
      <label class="fl" style="margin-top:8px">Notes (optional)<input class="fi" type="text" id="payNotes" value="${escHtml(inst.notes || '')}" placeholder="e.g. UPI from ${escHtml(who)}"></label>
      <div class="fem-hint" id="femPayHint"></div>
      <div class="emt-pay-actions">
        ${paid ? `<button class="btn btn-g emt-unpay" onclick="friendEmiUnpay(${inst.id})">Mark as not received</button>` : ''}
        <span style="flex:1"></span>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p" id="femPayCta" data-paid="${paid ? 1 : 0}" onclick="doPayInstallment(${inst.id},${Number(record.id) || Number(inst.emi_id) || 0})">${paid ? 'Save' : 'Mark received · ' + money(amt)}</button>
      </div>`);
    friendEmiPayHint(inst.id);
  }

  // Live hint under the pay fields: short / extra amount and how late the money came.
  function friendEmiPayHint(instId) {
    const found = findInstallment(instId);
    const el = document.getElementById('femPayHint');
    if (!found || !el) return;
    const { inst } = found;
    const amt = Number(document.getElementById('payAmt')?.value) || 0;
    const date = document.getElementById('payDate')?.value || '';
    const due = Number(inst.emi_amount) || 0;
    const bits = [];
    const diff = Math.round((amt - due) * 100) / 100;
    if (amt > 0 && diff < 0) bits.push(`<span class="is-warn">${money(-diff)} short of the EMI</span>`);
    else if (diff > 0) bits.push(`<span class="is-ok">${money(diff)} more than the EMI</span>`);
    const late = date ? daysFrom(date, inst.due_date) : 0;
    if (late > 0) bits.push(`<span class="is-warn">${late} day${late === 1 ? '' : 's'} after the due date</span>`);
    el.innerHTML = bits.join(' · ');
    el.style.display = bits.length ? '' : 'none';
    const cta = document.getElementById('femPayCta');
    if (cta && cta.dataset.paid !== '1') cta.textContent = 'Mark received · ' + money(amt);
  }

  async function friendEmiUnpay(instId) {
    const r = await api('/api/emi/installments/' + instId + '/pay', { method: 'PUT', body: { paid_amount: 0, paid_date: null, notes: '' } });
    if (r?.success) { closeModal(); toast('Marked as not received', 'success'); await friendEmiRefresh(); }
    else toast(r?.error || 'Failed', 'error');
  }

  // ---- card + schedule -----------------------------------------------------
  function renderFriendEmiSchedule(r) {
    const list = (r.installments || []).slice().sort((a, b) => a.installment_no - b.installment_no);
    if (!list.length) return '<div class="emt-empty-sched">No installments found.</div>';
    const now = today();
    const totalPaid = list.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
    const unpaid = list.filter(i => !isPaid(i)).length;
    const next = nextUnpaid(r);
    let bal = Number(r.principal) || 0;
    const chip = (l, v, c) => `<span class="emt-chip">${l} <b class="emt-mono" style="color:${c}">${v}</b></span>`;
    const rows = list.map(inst => {
      const paid = isPaid(inst);
      const due = iso(inst.due_date);
      const late = !paid && due < now;
      const isNext = next && sameId(next.id, inst.id);
      const manual = Number(inst.principal_component) < 0 || Number(inst.interest_component) < 0;
      if (!manual) bal = Math.max(0, Math.round((bal - Number(inst.principal_component)) * 100) / 100);
      const sub = paid ? 'got ' + dayMon(inst.paid_date || due) : late ? 'overdue' : isNext ? 'next' : '';
      const subCls = paid ? 'is-paid' : late ? 'is-late' : 'is-next';
      const btn = paid
        ? `<button type="button" class="emt-paid" title="Received — tap to change" onclick="showFriendEmiPayModal(${inst.id})">Paid &#10003;</button>`
        : `<button type="button" class="emt-pay ${late ? 'is-late' : isNext ? 'is-next' : ''}" aria-label="Record #${inst.installment_no} as received" onclick="showFriendEmiPayModal(${inst.id})">Pay</button>`;
      const edit = paid ? '' : `<button type="button" class="emt-edit-amt" title="Edit amount" aria-label="Edit amount of #${inst.installment_no}" onclick="showEditInstallmentModal(${inst.id},${Number(inst.emi_amount) || 0},${r.id})">&#9998;</button>`;
      return `<div class="emt-srow${isNext ? ' is-next' : ''}${late ? ' is-late' : ''}">
        <span class="emt-mono emt-no">${inst.installment_no}</span>
        <span class="emt-due"><span>${dayMonYr(due)}</span>${sub ? `<small class="${subCls}">${sub}</small>` : ''}</span>
        <span class="emt-mono emt-r emt-amt">${money(paid ? inst.paid_amount : inst.emi_amount)}${edit}</span>
        <span class="emt-mono emt-r emt-hide-m">${manual ? '—' : money(inst.principal_component)}</span>
        <span class="emt-mono emt-r emt-hide-m emt-int">${manual ? '—' : money(inst.interest_component)}</span>
        <span class="emt-mono emt-r emt-hide-m emt-bal">${manual ? '—' : money(bal)}</span>
        <span class="emt-r">${btn}</span>
      </div>`;
    }).join('');
    return `<div class="emt-sched">
      <div class="emt-sched-bar">
        ${chip('Total', money(r.grand_total), 'var(--t1)')}
        ${chip('Paid', money(totalPaid), '#1B5E3F')}
        ${chip('Remaining', money(Math.max(0, r.grand_total - totalPaid)), '#C27C0E')}
        ${chip('Interest', money(Math.max(0, r.grand_total - r.principal)), '#B4533A')}
        <span style="flex:1"></span>
        ${unpaid ? `<button type="button" class="emt-ghost" onclick="showBulkEditModal(${r.id},${Number(r.monthly_emi) || 0},${unpaid})">Bulk edit (${unpaid} unpaid)</button>` : ''}
        <button type="button" class="emt-ghost" onclick="showEditEmiInfoModal(${r.id})">Edit info</button>
      </div>
      <div class="emt-srow emt-shead"><span>#</span><span>DUE</span><span class="emt-r">EMI</span><span class="emt-r emt-hide-m">PRINCIPAL</span><span class="emt-r emt-hide-m">INTEREST</span><span class="emt-r emt-hide-m">BALANCE</span><span class="emt-r">STATUS</span></div>
      <div class="emt-srows">${rows}</div>
    </div>`;
  }

  const WA_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.5-.3Z"/></svg>';

  function renderFriendEmiCard(r) {
    const now = today();
    const open = sameId(_friendEmiExpandedId, r.id);
    const menuOpen = sameId(menuId, r.id);
    const hasSchedule = (r.installments || []).length > 0;
    const next = r.status === 'completed' ? null : nextUnpaid(r);
    const dl = next ? daysFrom(next.due_date, now) : 0;
    const friend = friendOf(r);
    const status = {
      active: ['Active', '#1B5E3F', '#E6F0EA'],
      pending: ['Starts ' + dayMon(r.start_date || next?.due_date), '#8A5A00', '#FDF1D8'],
      saved: ['Saved', '#8A5A00', '#FDF1D8'],
      completed: ['Completed', '#4A5A51', '#EEF1EF'],
    }[r.status] || [r.status, '#4A5A51', '#EEF1EF'];
    const card = cardLabel(r);
    const tenure = Number(r.tenure_months) || (r.installments || []).length;
    const paidN = Number(r.paidCount) || 0;
    const pct = tenure ? Math.min(100, paidN / tenure * 100) : 0;
    let nextTxt = 'All paid', nextCls = '';
    if (r.status === 'saved') nextTxt = 'Not activated yet';
    else if (next) {
      nextTxt = dl < 0 ? `#${next.installment_no} overdue ${Math.abs(dl)}d` : `#${next.installment_no} due ${dayMon(next.due_date)}${dl <= 7 ? ' · ' + dl + 'd' : ''}`;
      nextCls = dl < 0 ? 'is-late' : dl <= 7 ? 'is-soon' : '';
    }
    const unpaid = (r.installments || []).filter(i => !isPaid(i)).length;
    const item = (label, handler, cls = '') => `<button type="button" role="menuitem" class="emt-mi ${cls}" onclick="event.stopPropagation();friendEmiMenuDone();${handler}">${label}</button>`;
    const menu = menuOpen ? `<div class="emt-menu emt-card-menu" role="menu">
      ${item('Edit EMI', `showEditEmiInfoModal(${r.id})`)}
      ${item('Show only ' + escHtml(firstName(friend)), `friendEmiPick(${attr(friend)})`)}
      ${r.status !== 'saved' ? item(r.credit_card_id ? 'Change paid-from card' : 'Add to credit card', `showAddEmiToCreditCardModal(${r.id},${r.credit_card_id || 0},${r.gst_rate || 0})`) : ''}
      ${unpaid ? item('Bulk edit amount', `showBulkEditModal(${r.id},${Number(r.monthly_emi) || 0},${unpaid})`) : ''}
      ${item('Download PDF', `downloadEmiDetailPdf(${r.id})`)}
      ${item('Delete EMI', `deleteEmiRecord(${r.id})`, 'is-danger')}
    </div>` : '';
    const remind = next ? `<a class="emt-icon fem-wa" href="${escHtml(whatsappLink(r.friend_phone, reminderText(r, next)))}" target="_blank" rel="noopener" title="Remind ${escHtml(firstName(friend))} on WhatsApp" aria-label="Remind ${escHtml(friend)} on WhatsApp">${WA_ICON}</a>` : '';
    return `<div class="emt-card${dl < 0 && next ? ' is-late' : ''}" id="emiCard${r.id}">
      <div class="emt-card-top">
        <span class="emt-tile" style="background:${tileColor(r.id)}">${escHtml(initials(r.name))}</span>
        <div class="emt-card-main">
          <div class="emt-title-row">
            <span class="emt-name">${escHtml(r.name)}</span>
            <span class="emt-pill" style="color:${status[1]};background:${status[2]}">${escHtml(status[0])}</span>
            ${card ? `<span class="emt-pill emt-pill-card"><i></i>${escHtml(card)}</span>` : ''}
          </div>
          <div class="fem-who">
            <button type="button" class="fem-friend" title="Show only ${escHtml(friend)}" onclick="friendEmiPick(${attr(friend)})"><i style="background:${friendColor(friend)}">${escHtml(initials(friend))}</i>${escHtml(friend)}</button>
            ${r.tag ? `<button type="button" class="emt-pill emt-pill-tag${_friendEmiTagFilter === r.tag ? ' is-on' : ''}" title="Filter by tag" onclick="friendEmiSetTag(${attr(r.tag)})">${escHtml(r.tag)}</button>` : ''}
            <span class="emt-meta emt-mono">${[cur0(r.principal), (Number(r.annual_rate) || 0) + '%', tenure + ' mo'].join(' · ')}</span>
          </div>
        </div>
        <div class="emt-card-amt"><span class="emt-mono"><b>${money(r.monthly_emi)}</b><small>/mo</small></span><span class="emt-next ${nextCls}">${nextTxt}</span></div>
      </div>
      <div class="emt-card-bottom">
        <div class="emt-prog">
          <div class="emt-track"><div style="width:${pct}%"></div></div>
          <span>${r.status === 'saved' ? 'Saved · activate to start the schedule' : `${paidN} of ${tenure} received · ${money(received(r))} of ${money(r.grand_total)}`}</span>
        </div>
        <div class="emt-actions">
          ${r.status === 'saved' ? `<button type="button" class="emt-btn" onclick="showActivateModal(${r.id})">Activate</button>` : ''}
          ${next ? `<button type="button" class="emt-btn${dl < 0 ? ' is-late' : ''}" onclick="showFriendEmiPayModal(${next.id})">Got #${next.installment_no}</button>` : ''}
          ${remind}
          ${hasSchedule ? `<button type="button" class="emt-sch${open ? ' is-on' : ''}" aria-expanded="${open}" onclick="friendEmiToggle(${r.id})">${open ? 'Hide schedule' : 'Schedule'}</button>` : ''}
          <button type="button" class="emt-icon emt-menu-btn" aria-label="More for ${escHtml(r.name)}" aria-expanded="${menuOpen}" onclick="friendEmiMenu(${r.id},event)"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button>
        </div>
      </div>
      ${menu}
      ${open && hasSchedule ? renderFriendEmiSchedule(r) : ''}
    </div>`;
  }

  // ---- side panel ----------------------------------------------------------
  function buildFriendPanelHtml(all) {
    const friends = friendSummaries(all);
    const got = friends.reduce((s, o) => s + o.got, 0), left = friends.reduce((s, o) => s + o.left, 0);
    const pct = got + left > 0 ? got / (got + left) * 100 : 0;
    const rows = friends.map(o => {
      const on = pickFriend && pickFriend.toLowerCase() === o.name.toLowerCase();
      const owes = o.left > 0.009;
      const p = o.got + o.left > 0 ? o.got / (o.got + o.left) * 100 : 0;
      return `<div class="fem-frow${on ? ' is-on' : ''}">
        <div class="fem-frow-top">
          <button type="button" class="fem-fpick" aria-pressed="${on ? 'true' : 'false'}" onclick="friendEmiPick(${attr(o.name)})">
            <span class="fem-av" style="background:${friendColor(o.name)}">${escHtml(initials(o.name))}</span>
            <span class="fem-fname"><b>${escHtml(o.name)}</b><small>${o.n} EMI${o.n === 1 ? '' : 's'}${o.active ? ' · ' + o.active + ' running' : ' · all done'}</small></span>
          </button>
          <span class="fem-fowe"><b class="emt-mono" style="color:${owes ? '#B4533A' : '#1B5E3F'}">${owes ? money(o.left) : 'Settled'}</b><small>${owes ? 'owes you' : cur0(o.got) + ' paid'}</small></span>
        </div>
        <div class="fem-ftrack"><div style="width:${p}%"></div></div>
        ${o.next ? `<a class="fem-remind" href="${escHtml(whatsappLink(o.phone, reminderText(o.loan, o.next)))}" target="_blank" rel="noopener">${WA_ICON}Remind on WhatsApp</a>` : ''}
      </div>`;
    }).join('');
    return `<div class="emt-side fem-bycard">
        <div class="fem-byhead"><b>By friend</b><span>${friends.length} friend${friends.length === 1 ? '' : 's'}</span></div>
        <div class="emt-kpis">
          <div class="emt-kpi"><span>Collected</span><b class="emt-mono" style="color:#9FD5B0">${cur0(got)}</b></div>
          <div class="emt-kpi"><span>Still owed</span><b class="emt-mono" style="color:${left > 0 ? '#F6D88F' : '#fff'}">${money(left)}</b></div>
        </div>
        <div class="emt-mtrack"><div style="width:${pct}%"></div></div>
      </div>
      <div class="fem-flist">
        ${rows || '<div class="fem-none">No friends yet.</div>'}
        ${pickFriend ? `<button type="button" class="fem-showall" onclick="friendEmiPick('')">Show all friends</button>` : ''}
      </div>`;
  }

  function buildFriendMonthHtml(all) {
    const ym = month || thisMonth();
    const [y, m] = ym.split('-').map(Number);
    const items = [];
    for (const r of all) {
      const n = Number(r.tenure_months) || (r.installments || []).length;
      for (const inst of r.installments || []) {
        if (iso(inst.due_date).slice(0, 7) === ym) items.push({ r, inst, n });
      }
    }
    items.sort((a, b) => (iso(a.inst.due_date) < iso(b.inst.due_date) ? -1 : iso(a.inst.due_date) > iso(b.inst.due_date) ? 1 : 0));
    const rows = items.map(({ r, inst, n }) => {
      const d = iso(inst.due_date);
      const done = isPaid(inst);
      return `<div class="fem-mrow">
        <span class="fem-mday">${Number(d.slice(8, 10))}</span>
        <span class="fem-mname"><b>${escHtml(r.name)}</b><small>${escHtml(friendOf(r))} · #${inst.installment_no} of ${n}</small></span>
        <b class="emt-mono fem-mamt">${money(done ? inst.paid_amount : inst.emi_amount)}</b>
        ${done ? '<span class="fem-mok" title="Received">&#10003;</span>' : `<button type="button" class="fem-gotit" onclick="showFriendEmiPayModal(${inst.id})">Got it</button>`}
      </div>`;
    }).join('');
    return `<div class="fem-month">
      <div class="fem-mhead">
        <button type="button" class="fem-mnav" aria-label="Previous month" onclick="friendEmiChangeMonth(-1)">&#8249;</button>
        <span class="fem-mlabel">Due in ${MONFULL[m - 1]} ${y}${ym !== thisMonth() ? `<button type="button" onclick="friendEmiGoToMonth(${attr(thisMonth())})">This month</button>` : ''}</span>
        <button type="button" class="fem-mnav" aria-label="Next month" onclick="friendEmiChangeMonth(1)">&#8250;</button>
      </div>
      ${rows || '<span class="fem-none">Nothing due from friends this month.</span>'}
    </div>`;
  }

  // ---- page ----------------------------------------------------------------
  function renderFriendEmiTracker() {
    const main = document.getElementById('main');
    if (!main) return;
    const searchFocused = document.activeElement?.id === 'friendEmiSearch';
    const searchCursor = searchFocused ? document.getElementById('friendEmiSearch')?.selectionStart : null;
    const all = _friendEmiRecords || [];
    if (pickFriend && !all.some(r => friendOf(r).toLowerCase() === pickFriend.toLowerCase())) pickFriend = '';
    const st = friendEmiStats(all);
    const q = String(_friendEmiSearch || '').trim().toLowerCase();
    let records = all.filter(r => matchesFilter(r, _friendEmiFilter));
    if (pickFriend) records = records.filter(r => friendOf(r).toLowerCase() === pickFriend.toLowerCase());
    if (_friendEmiTagFilter) records = records.filter(r => r.tag === _friendEmiTagFilter);
    if (q) records = records.filter(r => [r.name, r.friend_name, r.tag, r.description].some(v => String(v || '').toLowerCase().includes(q)));
    records = sortRecords(records);
    _friendEmiFiltered = records;

    const count = key => all.filter(r => matchesFilter(r, key)).length;
    const filters = [['active', 'Active'], ['pending', 'Not started'], ['completed', 'Completed'], ['all', 'All']]
      .map(([key, label]) => `<button type="button" class="emt-seg${_friendEmiFilter === key ? ' is-on' : ''}" aria-pressed="${_friendEmiFilter === key}" onclick="friendEmiSetFilter('${key}')">${label} <span>${count(key)}</span></button>`).join('');
    const stat = (k, v, sub) => `<div class="emt-stat"><span>${k}</span><b class="emt-mono">${v}</b><small>${sub}</small></div>`;
    const emptyTxt = q ? `No friend EMI matches “${escHtml(_friendEmiSearch)}”.`
      : all.length ? 'Nothing here. Try another filter.'
        : 'No friend EMIs yet. Use <b>Friend EMI</b> to add a loan you carry on your card for a friend.';

    main.innerHTML = `<div class="tab-content emt-page fem-page">
      <div class="emt-hero">
        <div class="emt-hero-top">
          <div class="emt-hero-title"><h1>Friend EMIs</h1><span>EMIs you carry for friends · ${st.running} running · ${st.completed} completed</span></div>
          <div class="emt-hero-actions">
            <button type="button" class="emt-hbtn" onclick="downloadEmisPdf(_friendEmiFiltered)">PDF overview</button>
            <button type="button" class="emt-hbtn emt-menu-btn" aria-expanded="${importOpen}" onclick="friendEmiImportMenu(event)">Import &#9662;</button>
            <button type="button" class="emt-hbtn is-main" onclick="showAddFriendEmiModal()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Friend EMI</button>
            ${importOpen ? `<div class="emt-menu emt-import-menu fem-import-menu" role="menu">
              <button type="button" role="menuitem" class="emt-mi" onclick="friendEmiMenuDone();showEmiImportModal(true)"><b>Import EMI</b><small>Full loan with schedule</small></button>
              <button type="button" role="menuitem" class="emt-mi" onclick="friendEmiMenuDone();showEmiImportModal(true,'simple')"><b>Import paid-only EMI</b><small>Just the payments you made</small></button>
            </div>` : ''}
          </div>
        </div>
        <div class="emt-stats">
          ${stat('TOTAL LOANS', st.total, st.running + ' active / upcoming')}
          ${stat('TOTAL PRINCIPAL', cur0(st.principal), 'all EMIs ever')}
          ${stat('GRAND TOTAL (P+I)', cur0(st.grand), 'principal + interest')}
          ${stat('FRIENDS OWE YOU', cur0(st.owe), st.monthly > 0 ? cur0(st.monthly) + ' a month' : 'all settled')}
        </div>
      </div>
      <div class="emt-layout fem-layout">
        <div class="emt-main">
          <div class="emt-toolbar">
            <label class="emt-search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input type="search" id="friendEmiSearch" aria-label="Search friend EMIs" placeholder="Search name, friend or tag" value="${escHtml(_friendEmiSearch || '')}" oninput="_friendEmiSearch=this.value;renderFriendEmiTracker()"></label>
            <div class="emt-segs" role="group" aria-label="Filter">${filters}</div>
          </div>
          ${pickFriend || _friendEmiTagFilter ? `<div class="emt-tagbar">Showing
            ${pickFriend ? `<button type="button" class="fem-friend is-on" onclick="friendEmiPick('')"><i style="background:${friendColor(pickFriend)}">${escHtml(initials(pickFriend))}</i>${escHtml(pickFriend)} &#10005;</button>` : ''}
            ${_friendEmiTagFilter ? `<button type="button" class="emt-pill emt-pill-tag is-on" onclick="friendEmiSetTag(${attr(_friendEmiTagFilter)})">${escHtml(_friendEmiTagFilter)} &#10005;</button>` : ''}
          </div>` : ''}
          <div id="emiCards" class="emt-cards">${records.length ? records.map(renderFriendEmiCard).join('') : `<div class="emt-empty">${emptyTxt}</div>`}</div>
        </div>
        <aside class="fem-side">
          ${buildFriendPanelHtml(all)}
          ${buildFriendMonthHtml(all)}
        </aside>
      </div>
    </div>`;

    if (searchFocused) {
      const el = document.getElementById('friendEmiSearch');
      if (el) { el.focus(); if (searchCursor !== null) el.setSelectionRange(searchCursor, searchCursor); }
    }
  }

  // ---- add form ------------------------------------------------------------
  function friendEmiSchedulePreview(P, R, N, customEmi) {
    const r = R / 12 / 100;
    const auto = !P || !N ? 0 : r === 0 ? Math.round(P / N * 100) / 100 : Math.round((P * r * Math.pow(1 + r, N)) / (Math.pow(1 + r, N) - 1) * 100) / 100;
    const emi = customEmi > 0 ? customEmi : auto;
    let error = '';
    if (P > 0 && N > 0 && r > 0 && emi <= Math.round(P * r * 100) / 100) error = 'EMI is too small — it doesn’t cover the monthly interest';
    else if (P > 0 && N > 0 && emi * N + 0.01 < P) error = 'EMI × tenure doesn’t cover the principal';
    let interest;
    if (customEmi > 0) interest = Math.max(0, Math.round((emi * N - P) * 100) / 100);
    else {
      let bal = P; interest = 0;
      for (let m = 1; m <= N; m++) { const i = Math.round(bal * r * 100) / 100; bal = Math.max(0, Math.round((bal - (emi - i)) * 100) / 100); interest += i; }
      interest = Math.round(interest * 100) / 100;
    }
    return { auto, emi, interest, grand: Math.round((P + interest) * 100) / 100, error };
  }

  function femFormValues() {
    const v = id => document.getElementById(id)?.value ?? '';
    return {
      name: v('femi_name').trim(), friend: v('femi_friend').trim(), P: parseFloat(v('femi_principal')) || 0,
      R: parseFloat(v('femi_rate')) || 0, N: parseInt(v('femi_tenure'), 10) || 0, start: v('femi_start'),
      emi: parseFloat(v('femi_emi')) || 0, card: parseInt(v('femi_card'), 10) || 0, phone: v('femi_phone').trim(), tag: v('femi_tag').trim(),
    };
  }

  function _calcFriendEmiPreview() {
    const f = femFormValues();
    const el = document.getElementById('femi_preview');
    const emiEl = document.getElementById('femi_emi');
    if (!el) return;
    const p = friendEmiSchedulePreview(f.P, f.R, f.N, f.emi);
    if (emiEl) emiEl.placeholder = p.auto ? 'Auto · ' + p.auto : 'Auto';
    document.querySelectorAll('.fem-chip[data-n]').forEach(b => b.classList.toggle('is-on', Number(b.dataset.n) === f.N));
    if (!f.P || !f.N) { el.className = 'fem-preview'; el.innerHTML = 'Fill in principal and tenure to see the plan.'; return; }
    if (p.error) { el.className = 'fem-preview is-err'; el.textContent = p.error; return; }
    const who = f.friend ? escHtml(firstName(f.friend)) : 'Your friend';
    el.className = 'fem-preview is-ok';
    el.innerHTML = `<b>${who} pays ${money(p.emi)} × ${f.N}</b><span>Interest ${money(p.interest)} · total ${money(p.grand)}${f.start ? ' · first due ' + dayMonYr(f.start) : ''}</span>`;
  }

  function femSetTenure(n) { const el = document.getElementById('femi_tenure'); if (el) { el.value = n; _calcFriendEmiPreview(); } }

  async function showAddFriendEmiModal() {
    if (typeof _emiCardMap !== 'undefined' && !Object.keys(_emiCardMap || {}).length) {
      const cards = await Promise.resolve(api('/api/cc/cards')).catch(() => null);
      (cards?.cards || []).forEach(c => { _emiCardMap[c.id] = c; });
    }
    const friends = [...new Set((_friendEmiRecords || []).map(friendOf).filter(n => n !== 'Friend'))].sort((a, b) => a.localeCompare(b));
    const cards = Object.values((typeof _emiCardMap !== 'undefined' && _emiCardMap) || {});
    const pre = pickFriend || '';
    const prePhone = pre ? ((_friendEmiRecords || []).find(r => friendOf(r).toLowerCase() === pre.toLowerCase() && r.friend_phone)?.friend_phone || '') : '';
    showModal(`<div class="modal-title">New friend EMI</div>
      <div class="emt-pay-sub">A loan on your card that a friend pays back each month.</div>
      <div class="fg">
        <label class="fl full">EMI name<input type="text" id="femi_name" class="fi" placeholder="e.g. Rahul’s phone" oninput="_calcFriendEmiPreview()"></label>
        <label class="fl">Friend<input type="text" id="femi_friend" class="fi" list="femi_friends" placeholder="Friend’s name" value="${escHtml(pre)}" oninput="_calcFriendEmiPreview()" onchange="femFillPhone()"></label>
        <label class="fl">Friend’s WhatsApp<input type="tel" id="femi_phone" class="fi" inputmode="tel" placeholder="10-digit mobile (optional)" value="${escHtml(prePhone)}"></label>
        <label class="fl">Principal (&#8377;)<input type="number" id="femi_principal" class="fi" placeholder="50000" min="1" oninput="_calcFriendEmiPreview()"></label>
        <label class="fl">Rate (% a year)<input type="number" id="femi_rate" class="fi" placeholder="0" step="0.01" min="0" oninput="_calcFriendEmiPreview()"></label>
        <label class="fl">Tenure (months)<input type="number" id="femi_tenure" class="fi" placeholder="12" min="1" oninput="_calcFriendEmiPreview()"></label>
        <label class="fl">First EMI date<input type="date" id="femi_start" class="fi" value="${today()}" oninput="_calcFriendEmiPreview()"></label>
      </div>
      <div class="fem-chips" role="group" aria-label="Quick tenure">${[3, 6, 9, 12, 18, 24].map(n => `<button type="button" class="fem-chip" data-n="${n}" onclick="femSetTenure(${n})">${n} mo</button>`).join('')}</div>
      <div class="fg">
        <label class="fl">EMI amount (&#8377;)<input type="number" id="femi_emi" class="fi" placeholder="Auto" step="0.01" min="0" oninput="_calcFriendEmiPreview()"></label>
        <label class="fl">Paid from<select id="femi_card" class="fi"><option value="">Cash / account</option>${cards.map(c => `<option value="${Number(c.id)}">${escHtml(c.card_name + (c.last4 ? ' ··' + c.last4 : ''))}</option>`).join('')}</select></label>
        <label class="fl full">Tag (optional)<input type="text" id="femi_tag" class="fi" placeholder="e.g. Phones"></label>
      </div>
      <datalist id="femi_friends">${friends.map(n => `<option value="${escHtml(n)}"></option>`).join('')}</datalist>
      <div id="femi_preview" class="fem-preview">Fill in principal and tenure to see the plan.</div>
      <div class="emt-pay-actions">
        <span style="flex:1"></span>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p" id="femi_save" onclick="doSaveFriendEmi()">Create EMI</button>
      </div>`);
  }

  // Pick up the number already saved for a friend typed into the form.
  function femFillPhone() {
    const name = document.getElementById('femi_friend')?.value.trim().toLowerCase();
    const phoneEl = document.getElementById('femi_phone');
    if (!name || !phoneEl || phoneEl.value) return;
    const hit = (_friendEmiRecords || []).find(r => friendOf(r).toLowerCase() === name && r.friend_phone);
    if (hit) phoneEl.value = hit.friend_phone;
  }

  async function doSaveFriendEmi() {
    const f = femFormValues();
    if (!f.name) { toast('Enter an EMI name', 'warning'); return; }
    if (!f.friend) { toast('Enter your friend’s name', 'warning'); return; }
    if (!f.P || !f.N) { toast('Enter principal and tenure', 'warning'); return; }
    if (!f.start) { toast('Pick the first EMI date', 'warning'); return; }
    const digits = f.phone.replace(/\D/g, '');
    if (digits && digits.length < 10) { toast('WhatsApp number looks too short', 'warning'); return; }
    const p = friendEmiSchedulePreview(f.P, f.R, f.N, f.emi);
    if (p.error) { toast(p.error, 'warning'); return; }
    const btn = document.getElementById('femi_save');
    if (btn) btn.disabled = true;
    const saved = await api('/api/emi/records', { method: 'POST', body: {
      name: f.name, principal: f.P, annual_rate: f.R, tenure_months: f.N,
      monthly_emi: p.emi, total_interest: p.interest,
      gst_rate: 0, total_gst: 0, total_amount: p.grand, grand_total: p.grand,
      tag: f.tag || null, credit_card_id: f.card || null,
      for_friend: 1, friend_name: f.friend, friend_phone: digits || null,
    } });
    if (!saved?.id) { if (btn) btn.disabled = false; toast(saved?.error || 'Save failed', 'error'); return; }
    const activated = await api('/api/emi/records/' + saved.id + '/activate', { method: 'POST', body: { start_date: f.start, add_expenses: false } });
    if (!activated?.success) toast('Saved but activation failed', 'warning');
    else toast(`EMI created · ${f.name} ${money(p.emi)} × ${f.N}`, 'success');
    closeModal();
    filterTouched = false;
    await loadFriendEmiTracker();
  }

  Object.assign(root, {
    renderFriendEmiTracker, renderFriendEmiCard, renderFriendEmiSchedule, friendEmiRefresh, friendEmiDefaultFilter,
    friendEmiSetFilter, friendEmiSetTag, friendEmiMenuDone, friendEmiPick, friendEmiToggle, friendEmiMenu, friendEmiImportMenu,
    friendEmiChangeMonth, friendEmiGoToMonth, showFriendEmiPayModal, friendEmiPayHint, friendEmiUnpay,
    showAddFriendEmiModal, _calcFriendEmiPreview, femSetTenure, femFillPhone, doSaveFriendEmi,
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { friendEmiStats, friendSummaries, sortRecords, matchesFilter, whatsappLink, reminderText, friendEmiSchedulePreview };
  }
})(typeof window !== 'undefined' ? window : globalThis);
