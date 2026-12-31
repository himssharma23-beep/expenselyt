// My EMIs page (tab "emitracker"): hero stats, loan cards with an inline schedule, and the month panel.
// Loaded before app.js. The page state (_emiRecords, _emiFilter, _emiMonth, ...) lives in app.js.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONFULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const TILES = ['#1B5E3F', '#2F55B5', '#B4533A', '#8E5BA8', '#C27C0E', '#2F7A6B', '#B4235F'];
  const RUNNING = ['active', 'pending'];

  const iso = v => String(v || '').slice(0, 10);
  const dayMon = v => { const d = iso(v); return d ? Number(d.slice(8, 10)) + ' ' + MON3[Number(d.slice(5, 7)) - 1] : '-'; };
  const dayMonYr = v => { const d = iso(v); return d ? dayMon(d) + ' ' + d.slice(2, 4) : '-'; };
  const daysFrom = (a, b) => Math.round((Date.parse(iso(a) + 'T00:00:00Z') - Date.parse(iso(b) + 'T00:00:00Z')) / 864e5);
  const cur0 = n => fmtCur(Math.round(Number(n) || 0)).replace(/[.,]00(?=\D*$)/, '');
  const isPaid = inst => Number(inst.paid_amount) > 0;
  const initials = name => String(name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase() || '#';
  const tileColor = id => TILES[Math.abs(Number(id) || 0) % TILES.length];
  const sameId = (a, b) => String(a) === String(b);

  function nextUnpaid(r) { return (r.installments || []).find(inst => !isPaid(inst)) || null; }
  function cardLabel(r) {
    if (!r.credit_card_id) return '';
    const c = (_emiCardMap || {})[r.credit_card_id];
    if (!c) return 'Credit card';
    return c.card_name + (c.last4 ? ' ··' + c.last4 : '');
  }

  function matchesFilter(r, key) {
    if (key === 'all') return true;
    if (key === 'active') return RUNNING.includes(r.status);
    return r.status === key;
  }

  function sortRecords(list) {
    const rank = r => (RUNNING.includes(r.status) ? 0 : r.status === 'saved' ? 1 : 2);
    return list.slice().sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      const na = iso(nextUnpaid(a)?.due_date) || '9999', nb = iso(nextUnpaid(b)?.due_date) || '9999';
      if (na !== nb) return na < nb ? -1 : 1;
      return Number(b.id) - Number(a.id);
    });
  }

  function emiTrackerStats(records) {
    const running = records.filter(r => RUNNING.includes(r.status));
    const completed = records.filter(r => r.status === 'completed').length;
    const saved = records.filter(r => r.status === 'saved').length;
    const principal = records.reduce((s, r) => s + (Number(r.principal) || 0), 0);
    const grand = records.reduce((s, r) => s + (Number(r.grand_total) || 0), 0);
    const left = running.reduce((s, r) => s + Math.max(0, Number(r.remaining) || 0), 0);
    const monthly = records.filter(r => r.status === 'active').reduce((s, r) => s + (Number(r.monthly_emi) || 0), 0);
    return { total: records.length, running: running.length, completed, saved, principal, grand, interest: grand - principal, left, monthly };
  }

  function emiTrackerDefaultFilter() {
    if (_emiFilterTouched) return;
    const hasRunning = (_emiRecords || []).some(r => RUNNING.includes(r.status));
    _emiFilter = hasRunning ? 'active' : 'all';
  }

  function emiTrackerSetFilter(key) { _emiFilterTouched = true; _emiFilter = key; _emiMenuId = null; renderEmiTracker(); }
  function emiTrackerSetTag(tag) { _emiTagFilter = _emiTagFilter === tag ? '' : tag; renderEmiTracker(); }
  function emiTrackerToggle(id) { _emiExpandedId = sameId(_emiExpandedId, id) ? null : id; _emiMenuId = null; renderEmiTracker(); }
  function emiTrackerMenu(id, event) {
    if (event) event.stopPropagation();
    _emiMenuId = sameId(_emiMenuId, id) ? null : id;
    _emiImportOpen = false;
    renderEmiTracker();
  }
  function emiTrackerImportMenu(event) {
    if (event) event.stopPropagation();
    _emiImportOpen = !_emiImportOpen;
    _emiMenuId = null;
    renderEmiTracker();
  }
  function emiTrackerCloseMenus() {
    if (!_emiMenuId && !_emiImportOpen) return;
    _emiMenuId = null; _emiImportOpen = false;
    if (typeof currentTab !== 'undefined' && currentTab === 'emitracker') renderEmiTracker();
  }
  if (typeof document !== 'undefined' && !root.__emtMenuListener) {
    root.__emtMenuListener = true;
    document.addEventListener('click', event => {
      if (event.target.closest && event.target.closest('.emt-menu, .emt-menu-btn')) return;
      emiTrackerCloseMenus();
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') emiTrackerCloseMenus(); });
  }

  // Reload records and the month summary without the loading screen (after a payment or an edit).
  async function emiTrackerRefresh() {
    const [data, summary] = await Promise.all([api('/api/emi/records'), api('/api/emi/summary?month=' + _emiMonth)]);
    if (data) _emiRecords = Array.isArray(data) ? data : (data.records || []);
    _emiMonthlySummary = summary || null;
    if (typeof currentTab === 'undefined' || currentTab === 'emitracker') renderEmiTracker();
  }

  function findInstallment(instId) {
    for (const r of _emiRecords || []) {
      const inst = (r.installments || []).find(i => sameId(i.id, instId));
      if (inst) return { record: r, inst };
    }
    const fromMonth = (_emiMonthlySummary?.installments || []).find(i => sameId(i.id, instId));
    return fromMonth ? { record: { name: fromMonth.name, tenure_months: '' }, inst: fromMonth } : null;
  }

  function showMyEmiPayModal(instId, emiId) {
    const found = findInstallment(instId);
    if (!found) return;
    const { record, inst } = found;
    const paid = isPaid(inst);
    const manual = Number(inst.principal_component) < 0 || Number(inst.interest_component) < 0;
    const amt = paid ? inst.paid_amount : inst.emi_amount;
    const date = paid && inst.paid_date ? iso(inst.paid_date) : todayStr();
    const info = (l, v, c) => `<div><span>${l}</span><b class="emt-mono" style="color:${c}">${v}</b></div>`;
    showModal(`<div class="modal-title">${paid ? 'Payment' : 'Pay EMI'} #${inst.installment_no}</div>
      <div class="emt-pay-sub">${escHtml(record.name || '')} &middot; due ${dayMonYr(inst.due_date)}</div>
      <div class="emt-pay-info">
        ${info('Due amount', fmtCur(inst.emi_amount), 'var(--t1)')}
        ${info('Principal', manual ? '—' : fmtCur(inst.principal_component), '#1B5E3F')}
        ${info('Interest', manual ? '—' : fmtCur(inst.interest_component), '#B4533A')}
      </div>
      <div class="fg">
        <label class="fl">Amount paid (&#8377;)<input class="fi" type="number" id="payAmt" value="${Number(amt) || 0}" step="0.01"></label>
        <label class="fl">Paid on<input class="fi" type="date" id="payDate" value="${date}"></label>
      </div>
      <label class="fl" style="margin-top:8px">Notes (optional)<input class="fi" type="text" id="payNotes" value="${escHtml(inst.notes || '')}" placeholder="e.g. Paid via NEFT"></label>
      <div class="emt-pay-actions">
        ${paid ? `<button class="btn btn-g emt-unpay" onclick="emiTrackerUnpay(${inst.id})">Mark as unpaid</button>` : ''}
        <span style="flex:1"></span>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p" onclick="doPayInstallment(${inst.id},${Number(emiId) || Number(inst.emi_id) || 0})">${paid ? 'Save payment' : 'Mark paid'}</button>
      </div>`);
  }

  async function emiTrackerUnpay(instId) {
    const r = await api('/api/emi/installments/' + instId + '/pay', { method: 'PUT', body: { paid_amount: 0, paid_date: null, notes: '' } });
    if (r?.success) { closeModal(); toast('Marked unpaid', 'success'); await emiTrackerRefresh(); }
    else toast(r?.error || 'Failed', 'error');
  }

  function renderMyEmiSchedule(r) {
    const list = (r.installments || []).slice().sort((a, b) => a.installment_no - b.installment_no);
    if (!list.length) return '<div class="emt-empty-sched">No installments found.</div>';
    const today = todayStr();
    const hasGst = Number(r.gst_rate) > 0;
    const totalPaid = list.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
    const unpaid = list.filter(i => !isPaid(i)).length;
    const next = nextUnpaid(r);
    let bal = Number(r.principal) || 0;
    const chip = (l, v, c) => `<span class="emt-chip">${l} <b class="emt-mono" style="color:${c}">${v}</b></span>`;
    const rows = list.map(inst => {
      const paid = isPaid(inst);
      const due = iso(inst.due_date);
      const late = !paid && due < today;
      const isNext = next && sameId(next.id, inst.id);
      const manual = Number(inst.principal_component) < 0 || Number(inst.interest_component) < 0;
      if (!manual) bal = Math.max(0, Math.round((bal - Number(inst.principal_component)) * 100) / 100);
      const sub = paid ? 'paid ' + dayMon(inst.paid_date || due) : late ? 'overdue' : isNext ? 'next' : '';
      const subCls = paid ? 'is-paid' : late ? 'is-late' : 'is-next';
      const btn = paid
        ? `<button type="button" class="emt-paid" title="Paid — tap to change" onclick="showMyEmiPayModal(${inst.id},${r.id})">Paid &#10003;</button>`
        : `<button type="button" class="emt-pay ${late ? 'is-late' : isNext ? 'is-next' : ''}" onclick="showMyEmiPayModal(${inst.id},${r.id})">Pay</button>`;
      const edit = paid ? '' : `<button type="button" class="emt-edit-amt" title="Edit amount" aria-label="Edit amount of #${inst.installment_no}" onclick="showEditInstallmentModal(${inst.id},${inst.emi_amount},${r.id})">&#9998;</button>`;
      return `<div class="emt-srow${hasGst ? ' has-gst' : ''}${isNext ? ' is-next' : ''}${late ? ' is-late' : ''}">
        <span class="emt-mono emt-no">${inst.installment_no}</span>
        <span class="emt-due"><span>${dayMonYr(due)}</span>${sub ? `<small class="${subCls}">${sub}</small>` : ''}</span>
        <span class="emt-mono emt-r emt-amt">${fmtCur(paid ? inst.paid_amount : inst.emi_amount)}${edit}</span>
        <span class="emt-mono emt-r emt-hide-m">${manual ? '—' : fmtCur(inst.principal_component)}</span>
        <span class="emt-mono emt-r emt-hide-m emt-int">${manual ? '—' : fmtCur(inst.interest_component)}</span>
        ${hasGst ? `<span class="emt-mono emt-r emt-hide-m">${manual ? '—' : fmtCur(inst.gst_amount || 0)}</span>` : ''}
        <span class="emt-mono emt-r emt-hide-m emt-bal">${manual ? '—' : fmtCur(bal)}</span>
        <span class="emt-r">${btn}</span>
      </div>`;
    }).join('');
    return `<div class="emt-sched">
      <div class="emt-sched-bar">
        ${chip('Total', fmtCur(r.grand_total), 'var(--t1)')}
        ${chip('Paid', fmtCur(totalPaid), '#1B5E3F')}
        ${chip('Remaining', fmtCur(Math.max(0, r.grand_total - totalPaid)), '#C27C0E')}
        ${chip('Interest', fmtCur(Math.max(0, r.grand_total - r.principal)), '#B4533A')}
        <span style="flex:1"></span>
        ${unpaid ? `<button type="button" class="emt-ghost" onclick="showBulkEditModal(${r.id},${r.monthly_emi},${unpaid})">Bulk edit (${unpaid} unpaid)</button>` : ''}
        <button type="button" class="emt-ghost" onclick="showEditEmiInfoModal(${r.id})">Edit info</button>
      </div>
      <div class="emt-srow emt-shead${hasGst ? ' has-gst' : ''}"><span>#</span><span>DUE</span><span class="emt-r">EMI</span><span class="emt-r emt-hide-m">PRINCIPAL</span><span class="emt-r emt-hide-m">INTEREST</span>${hasGst ? '<span class="emt-r emt-hide-m">GST</span>' : ''}<span class="emt-r emt-hide-m">BALANCE</span><span class="emt-r">STATUS</span></div>
      <div class="emt-srows">${rows}</div>
    </div>`;
  }

  function renderMyEmiCard(r) {
    const today = todayStr();
    const open = sameId(_emiExpandedId, r.id);
    const menuOpen = sameId(_emiMenuId, r.id);
    const running = RUNNING.includes(r.status);
    const hasSchedule = (r.installments || []).length > 0;
    const next = running ? nextUnpaid(r) : null;
    const dl = next ? daysFrom(next.due_date, today) : 0;
    const status = {
      active: ['Active', '#1B5E3F', '#E6F0EA'],
      pending: ['Starts ' + dayMon(r.start_date || next?.due_date), '#8A5A00', '#FDF1D8'],
      saved: ['Saved', '#8A5A00', '#FDF1D8'],
      completed: ['Completed', '#4A5A51', '#EEF1EF'],
    }[r.status] || [r.status, '#4A5A51', '#EEF1EF'];
    const card = cardLabel(r);
    const tenure = Number(r.tenure_months) || 0;
    const paidN = Number(r.paidCount) || 0;
    const pct = tenure ? Math.min(100, paidN / tenure * 100) : 0;
    const paidSum = Number(r.totalPaid) || (r.installments || []).reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
    let nextTxt = 'All paid', nextCls = '';
    if (r.status === 'saved') nextTxt = 'Not activated yet';
    else if (next) {
      nextTxt = dl < 0 ? `#${next.installment_no} overdue ${Math.abs(dl)}d` : `#${next.installment_no} due ${dayMon(next.due_date)}${dl <= 7 ? ' · ' + dl + 'd' : ''}`;
      nextCls = dl < 0 ? 'is-late' : dl <= 7 ? 'is-soon' : '';
    }
    const metaBits = [cur0(r.principal), (Number(r.annual_rate) || 0) + '%', tenure + ' mo'];
    const item = (label, handler, cls = '') => `<button type="button" role="menuitem" class="emt-mi ${cls}" onclick="event.stopPropagation();_emiMenuId=null;${handler}">${label}</button>`;
    const menu = menuOpen ? `<div class="emt-menu emt-card-menu" role="menu">
      ${item('Edit EMI info', `showEditEmiInfoModal(${r.id})`)}
      ${item('Split with friends', `openEmiFriendSplit(${r.id})`)}
      ${hasSchedule ? item(r.expenses_added ? 'In Expenses · add again' : 'Add to Expenses', `showAddEmiExpensesModal(${r.id},${r.expenses_added ? 1 : 0})`) : ''}
      ${r.status !== 'saved' ? item(r.credit_card_id ? 'Change credit card' : 'Add to credit card', `showAddEmiToCreditCardModal(${r.id},${r.credit_card_id || 0},${r.gst_rate || 0})`) : ''}
      ${hasSchedule && (r.installments || []).some(i => !isPaid(i)) ? item('Bulk edit amount', `showBulkEditModal(${r.id},${r.monthly_emi},${(r.installments || []).filter(i => !isPaid(i)).length})`) : ''}
      ${item('Download PDF', `downloadEmiDetailPdf(${r.id})`)}
      ${item('Delete EMI', `deleteEmiRecord(${r.id})`, 'is-danger')}
    </div>` : '';
    return `<div class="emt-card${dl < 0 && next ? ' is-late' : ''}" id="emiCard${r.id}">
      <div class="emt-card-top">
        <span class="emt-tile" style="background:${tileColor(r.id)}">${escHtml(initials(r.name))}</span>
        <div class="emt-card-main">
          <div class="emt-title-row">
            <span class="emt-name">${escHtml(r.name)}</span>
            <span class="emt-pill" style="color:${status[1]};background:${status[2]}">${escHtml(status[0])}</span>
            ${card ? `<span class="emt-pill emt-pill-card"><i></i>${escHtml(card)}</span>` : ''}
            ${r.tag ? `<button type="button" class="emt-pill emt-pill-tag${_emiTagFilter === r.tag ? ' is-on' : ''}" title="Filter by tag" onclick="emiTrackerSetTag(${escHtml(JSON.stringify(r.tag))})">${escHtml(r.tag)}</button>` : ''}
          </div>
          <span class="emt-meta emt-mono" title="${escHtml(r.description || '')}">${metaBits.join(' · ')}${r.description ? `<span class="emt-desc"> · ${escHtml(r.description)}</span>` : ''}</span>
        </div>
        <div class="emt-card-amt"><span class="emt-mono"><b>${fmtCur(r.monthly_emi)}</b><small>/mo</small></span><span class="emt-next ${nextCls}">${nextTxt}</span></div>
      </div>
      <div class="emt-card-bottom">
        <div class="emt-prog">
          <div class="emt-track"><div style="width:${pct}%"></div></div>
          <span>${r.status === 'saved' ? 'Saved from the calculator · activate to start the schedule' : `${paidN} of ${tenure} paid · ${fmtCur(paidSum)} of ${fmtCur(r.grand_total)}`}</span>
        </div>
        <div class="emt-actions">
          ${r.status === 'saved' ? `<button type="button" class="emt-btn" onclick="showActivateModal(${r.id})">Activate</button>` : ''}
          ${next ? `<button type="button" class="emt-btn${dl < 0 ? ' is-late' : ''}" onclick="showMyEmiPayModal(${next.id},${r.id})">Pay #${next.installment_no}</button>` : ''}
          ${hasSchedule ? `<button type="button" class="emt-sch${open ? ' is-on' : ''}" aria-expanded="${open}" onclick="emiTrackerToggle(${r.id})">${open ? 'Hide schedule' : 'Schedule'}</button>` : ''}
          <button type="button" class="emt-icon emt-menu-btn" aria-label="More for ${escHtml(r.name)}" aria-expanded="${menuOpen}" onclick="emiTrackerMenu(${r.id},event)"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button>
        </div>
      </div>
      ${menu}
      ${open && hasSchedule ? renderMyEmiSchedule(r) : ''}
    </div>`;
  }

  function buildEmiMonthlySummaryHtml() {
    const s = _emiMonthlySummary || { installments: [], totalDue: 0, totalPaid: 0 };
    const [y, m] = String(_emiMonth).split('-').map(Number);
    const isNow = _emiMonth === currentMonthStr();
    const items = (s.installments || []).slice().sort((a, b) => (iso(a.due_date) < iso(b.due_date) ? -1 : 1));
    const due = Number(s.totalDue) || 0, paid = Number(s.totalPaid) || 0, left = Math.round((due - paid) * 100) / 100;
    const pct = due > 0 ? Math.min(100, paid / due * 100) : 0;
    const kpi = (l, v, c = '#fff') => `<div class="emt-kpi"><span>${l}</span><b class="emt-mono" style="color:${c}">${v}</b></div>`;
    const rows = items.map(i => {
      const d = iso(i.due_date);
      const done = isPaid(i);
      return `<div class="emt-mrow">
        <span class="emt-mday"><b>${Number(d.slice(8, 10))}</b><small>${MON3[Number(d.slice(5, 7)) - 1].toUpperCase()}</small></span>
        <span class="emt-mname"><b>${escHtml(i.name)}</b><small>#${i.installment_no}${i.tag ? ' · ' + escHtml(i.tag) : ''}</small></span>
        <span class="emt-mamt"><b class="emt-mono">${fmtCur(done ? i.paid_amount : i.emi_amount)}</b>${done ? '<small class="is-paid">Paid &#10003;</small>' : `<button type="button" onclick="showMyEmiPayModal(${i.id},${i.emi_id})">Pay</button>`}</span>
      </div>`;
    }).join('');
    return `<div class="emt-side-in">
      <div class="emt-mhead">
        <button type="button" class="emt-mnav" aria-label="Previous month" onclick="emiChangeMonth(-1)">&#8249;</button>
        <div class="emt-mlabel">
          <span id="emiMonthLabel">${MONFULL[m - 1]} ${y}</span>
          ${isNow ? '<small>This month</small>' : `<button type="button" onclick="emiGoToMonth(currentMonthStr())">Back to this month</button>`}
          <input type="month" id="emiMonthPicker" value="${_emiMonth}" onchange="emiGoToMonth(this.value)" aria-label="Pick month" class="emt-mpick">
        </div>
        <button type="button" class="emt-mnav" aria-label="Next month" onclick="emiChangeMonth(1)">&#8250;</button>
      </div>
      <div class="emt-kpis">
        ${kpi('Total due', fmtCur(due))}
        ${kpi('Paid', fmtCur(paid), '#9FD5B0')}
        ${kpi('Remaining', fmtCur(left), left > 0 ? '#F6D88F' : '#fff')}
        ${kpi('EMIs', items.filter(isPaid).length + ' / ' + items.length)}
      </div>
      <div class="emt-mtrack"><div style="width:${pct}%"></div></div>
      <div class="emt-mlist">${rows || '<div class="emt-mnone">No EMIs due this month.</div>'}</div>
    </div>`;
  }

  function renderEmiTracker() {
    const main = document.getElementById('main');
    if (!main) return;
    const searchFocused = document.activeElement?.id === 'emiSearch';
    const searchCursor = searchFocused ? document.getElementById('emiSearch')?.selectionStart : null;
    const all = _emiRecords || [];
    const st = emiTrackerStats(all);
    const q = String(_emiSearch || '').trim().toLowerCase();
    let records = all.filter(r => matchesFilter(r, _emiFilter));
    if (_emiTagFilter) records = records.filter(r => r.tag === _emiTagFilter);
    if (q) records = records.filter(r => [r.name, r.tag, r.description].some(v => String(v || '').toLowerCase().includes(q)));
    records = sortRecords(records);
    _emiFiltered = records;

    const count = key => all.filter(r => matchesFilter(r, key)).length;
    const filters = [['active', 'Active'], ['pending', 'Not started'], ['saved', 'Saved'], ['completed', 'Completed'], ['all', 'All']]
      .filter(([key]) => key !== 'saved' || count('saved') > 0 || _emiFilter === 'saved')
      .map(([key, label]) => `<button type="button" class="emt-seg${_emiFilter === key ? ' is-on' : ''}" aria-pressed="${_emiFilter === key}" onclick="emiTrackerSetFilter('${key}')">${label} <span>${count(key)}</span></button>`).join('');
    const stat = (k, v, sub) => `<div class="emt-stat"><span>${k}</span><b class="emt-mono">${v}</b><small>${sub}</small></div>`;
    const sub = `${st.running} running · ${st.completed} completed${st.saved ? ' · ' + st.saved + ' saved' : ''}`;
    const emptyTxt = q ? `No EMI matches “${escHtml(_emiSearch)}”.` : all.length ? 'Nothing here. Try another filter.' : 'No EMIs yet. Use <b>New EMI</b> to calculate one and save it here.';

    main.innerHTML = `<div class="tab-content emt-page">
      <div class="emt-hero">
        <div class="emt-hero-top">
          <div class="emt-hero-title"><h1>My EMIs</h1><span>${sub}</span></div>
          <div class="emt-hero-actions">
            <button type="button" class="emt-hbtn" onclick="downloadEmisPdf(_emiFiltered)">PDF overview</button>
            <button type="button" class="emt-hbtn emt-menu-btn" aria-expanded="${!!_emiImportOpen}" onclick="emiTrackerImportMenu(event)">Import &#9662;</button>
            <button type="button" class="emt-hbtn is-main" onclick="switchTab('emi')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>New EMI</button>
            ${_emiImportOpen ? `<div class="emt-menu emt-import-menu" role="menu">
              <button type="button" role="menuitem" class="emt-mi" onclick="_emiImportOpen=false;showEmiImportModal()"><b>Import EMI</b><small>Full loan with schedule</small></button>
              <button type="button" role="menuitem" class="emt-mi" onclick="_emiImportOpen=false;showEmiImportModal(false,'simple')"><b>Import paid-only EMI</b><small>Just the payments you made</small></button>
            </div>` : ''}
          </div>
        </div>
        <div class="emt-stats">
          ${stat('TOTAL LOANS', st.total, st.running + ' active / upcoming')}
          ${stat('TOTAL PRINCIPAL', cur0(st.principal), 'all EMIs')}
          ${stat('GRAND TOTAL (P+I)', cur0(st.grand), 'interest ' + cur0(st.interest))}
          ${stat('LEFT ON ' + st.running + ' RUNNING', cur0(st.left), cur0(st.monthly) + ' a month')}
        </div>
      </div>
      <div class="emt-layout">
        <div class="emt-main">
          <div class="emt-toolbar">
            <label class="emt-search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input type="search" id="emiSearch" aria-label="Search EMIs" placeholder="Search name, tag or note" value="${escHtml(_emiSearch || '')}" oninput="_emiSearch=this.value;renderEmiTracker()"></label>
            <div class="emt-segs" role="group" aria-label="Filter">${filters}</div>
          </div>
          ${_emiTagFilter ? `<div class="emt-tagbar">Tag <button type="button" class="emt-pill emt-pill-tag is-on" onclick="emiTrackerSetTag(${escHtml(JSON.stringify(_emiTagFilter))})">${escHtml(_emiTagFilter)} &#10005;</button></div>` : ''}
          <div id="emiCards" class="emt-cards">${records.length ? records.map(renderMyEmiCard).join('') : `<div class="emt-empty">${emptyTxt}</div>`}</div>
        </div>
        <aside class="emt-side" id="emiMonthlySummary">${buildEmiMonthlySummaryHtml()}</aside>
      </div>
    </div>`;

    if (searchFocused) {
      const el = document.getElementById('emiSearch');
      if (el) { el.focus(); if (searchCursor !== null) el.setSelectionRange(searchCursor, searchCursor); }
    }
  }

  function renderEmiMonthlySummary() {
    const el = document.getElementById('emiMonthlySummary');
    if (el) el.innerHTML = buildEmiMonthlySummaryHtml();
  }

  Object.assign(root, {
    renderEmiTracker, renderMyEmiCard, renderMyEmiSchedule, buildEmiMonthlySummaryHtml, renderEmiMonthlySummary,
    emiTrackerStats, emiTrackerDefaultFilter, emiTrackerSetFilter, emiTrackerSetTag, emiTrackerToggle, emiTrackerMenu,
    emiTrackerImportMenu, emiTrackerRefresh, emiTrackerUnpay, showMyEmiPayModal,
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = { emiTrackerStats, sortRecords, matchesFilter };
})(typeof window !== 'undefined' ? window : globalThis);
