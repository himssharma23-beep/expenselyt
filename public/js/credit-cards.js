(function () {
  window.__creditCardsLoaded = true;

  // State shared with app.js (_ccCards, _ccSelectedCardId, _ccView, _ccMonthlyYear,
  // _ccHistoryCycles, _ccBillMatchState, _ccRepairState) is declared there.
  let detail = null; // { card, cycle, txns, years }
  let importState = null; // Excel import pop-up
  let billFileName = '';

  const n = (v) => {
    const val = Number(v);
    return Number.isFinite(val) ? val : 0;
  };
  const r2 = (v) => Math.round(n(v) * 100) / 100;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PALETTE = [['#123F2A', '#2A7A55'], ['#1D3B4F', '#2F6E8E'], ['#3A2A1A', '#9A6A2A'], ['#2B2148', '#5C4A9A'], ['#3B1F2B', '#8E3B5A']];
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const ymd = (raw) => {
    if (!raw) return '';
    const s = typeof normalizeInputDate === 'function' ? normalizeInputDate(raw) : '';
    return s || String(raw).slice(0, 10);
  };
  const dayMon = (raw) => {
    const s = ymd(raw);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '—';
    return `${Number(s.slice(8))} ${MON[Number(s.slice(5, 7)) - 1]}`;
  };
  const dayMonYear = (raw) => {
    const s = ymd(raw);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${dayMon(s)} ${s.slice(0, 4)}` : '—';
  };
  const utc = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const daysBetween = (a, b) => Math.round((utc(ymd(b)) - utc(ymd(a))) / 864e5);
  const isoUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (s, days) => isoUtc(utc(s) + days * 864e5);
  const onDay = (y, m, day) => {
    while (m < 0) { m += 12; y -= 1; }
    while (m > 11) { m -= 12; y += 1; }
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return isoUtc(Date.UTC(y, m, Math.min(day, last)));
  };
  // The bill date on or after `from` for a card that bills on `day`.
  const billOnOrAfter = (from, day) => {
    const y = Number(from.slice(0, 4));
    const m = Number(from.slice(5, 7)) - 1;
    const same = onDay(y, m, day);
    return same >= from ? same : onDay(y, m + 1, day);
  };
  const curSym = () => escHtml(String(fmtCur(0)).replace(/[\d.,\s\u00a0]/g, '') || '₹');
  const cardLabel = (card) => `${card?.bank_name || ''} ${card?.card_name || ''}`.trim() || 'Card';
  const jsArg = (v) => escHtml(JSON.stringify(String(v ?? '')));
  const colorsOf = (card) => PALETTE[Math.abs(Number(card?.id) || 0) % PALETTE.length];
  const expiryText = (card) => (card?.expiry_month && card?.expiry_year
    ? `${String(card.expiry_month).padStart(2, '0')}/${String(card.expiry_year).slice(-2)}`
    : '');
  const isPaid = (status) => status === 'paid' || status === 'closed';
  const statusInfo = (status) => {
    if (isPaid(status)) return { label: 'Paid', tone: 'green' };
    if (status === 'partial') return { label: 'Partly paid', tone: 'amber' };
    if (status === 'billed') return { label: 'Billed', tone: 'amber' };
    return { label: 'Open', tone: 'red' };
  };

  const ICONS = {
    card: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18"/><path d="M7 15h4"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M4 7h16"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    pdf: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    repair: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    rupee: '<path d="M7 5h10"/><path d="M7 9h10"/><path d="M8 5c5 0 6 8 0 8h-1l7 7"/>',
    spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="M6 6l2.5 2.5"/><path d="M15.5 15.5L18 18"/><path d="M6 18l2.5-2.5"/><path d="M15.5 8.5L18 6"/>',
    alert: '<path d="M12 8v5"/><path d="M12 16.5v.5"/><circle cx="12" cy="12" r="9"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/>',
  };
  const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  // ---------- Pop-up shell (same look as the petrol and bank pop-ups) ----------
  function ccPopup({ title, sub = '', mark = 'card', tone = '', wide = false, body, footer }) {
    openModal(escHtml(title), `${body}<div class="fa">${footer}</div>`);
    const modal = document.getElementById('modalContent');
    modal.classList.add('pt-pop', 'cc-pop');
    if (wide) modal.classList.add('pt-pop-wide');
    const heading = modal.querySelector('.modal-head h3');
    heading.insertAdjacentHTML('beforebegin', `<span class="pt-mark ${tone}">${icon(mark, 20)}</span>`);
    if (sub) heading.insertAdjacentHTML('beforeend', `<small>${escHtml(sub)}</small>`);
    const close = modal.querySelector('.modal-head-actions button:last-child');
    if (close) { close.setAttribute('aria-label', 'Close'); close.textContent = '✕'; }
    modal.append(modal.querySelector('.modal-body > .fa'));
    return modal;
  }
  const popError = (msg) => {
    const el = document.querySelector('.cc-pop .pt-err');
    if (el) el.textContent = msg || '';
    if (msg) toast(msg, 'warning');
    return false;
  };
  const footer = (cta, action, { tone = '', cancel = 'Cancel', id = 'ccCta' } = {}) => `<span class="pt-err" role="alert"></span>
    <button type="button" class="btn btn-g" onclick="closeModal()">${escHtml(cancel)}</button>
    ${cta ? `<button type="button" class="btn btn-p ${tone}" id="${id}" onclick="${action}">${cta}</button>` : ''}`;
  const busy = (on, label) => {
    const btn = document.getElementById('ccCta');
    if (!btn) return;
    btn.disabled = !!on;
    if (label) btn.textContent = label;
  };

  // ---------- Card list ----------
  function dueChip(cycle) {
    if (!cycle) return { text: 'No open cycle', tone: 'grey' };
    if (isPaid(cycle.status)) return { text: 'Paid', tone: 'green' };
    const pay = n(cycle.net_payable);
    if (!pay) return { text: 'Nothing due', tone: 'grey' };
    if (!cycle.due_date) return { text: 'Due date not set', tone: 'grey' };
    const left = daysBetween(today(), cycle.due_date);
    const when = left < 0 ? `${Math.abs(left)}d late` : left === 0 ? 'today' : `${left}d left`;
    return { text: `${cycle.status === 'billed' ? 'Bill due' : 'Due'} ${dayMon(cycle.due_date)} · ${when}`, tone: left <= 7 ? 'red' : left <= 25 ? 'amber' : 'green' };
  }

  function cardFace(card, { small = false } = {}) {
    const [c1, c2] = colorsOf(card);
    const exp = expiryText(card);
    return `<span class="cc-face${small ? ' cc-face-sm' : ''}" style="background:linear-gradient(135deg,${c1} 0%,${c2} 100%)">
      <span class="cc-face-top"><strong>${escHtml(card.card_name || 'Card name')}</strong><small>${escHtml(String(card.bank_name || 'Bank').toUpperCase())}</small></span>
      <span class="cc-face-bot"><span class="pt-line"><i class="cc-chip" aria-hidden="true"></i><b class="pt-mono">•••• ${escHtml(card.last4 || '0000')}</b></span><small class="pt-mono">${escHtml(exp || 'MM/YY')}</small></span>
    </span>`;
  }

  function cardTileHtml(card) {
    const cycle = card.currentCycle || null;
    const pay = n(cycle?.net_payable);
    const limit = n(card.credit_limit);
    const pct = limit > 0 ? (pay / limit) * 100 : 0;
    const chip = dueChip(cycle);
    const disc = n(card.default_discount_pct);
    return `<article class="cc-item" data-card-id="${Number(card.id)}">
      <button type="button" class="cc-open" onclick="openCcDetail(${Number(card.id)})" aria-label="Open ${escHtml(card.card_name)}">
        ${cardFace(card)}
        <span class="cc-item-body">
          <span class="cc-pay-line"><span><b class="pt-mono">${fmtCur(pay)}</b><small>this billing cycle${disc > 0 ? ` · <em class="cc-off">${disc}% off</em>` : ''}</small></span><span class="cc-due cc-${chip.tone}">${escHtml(chip.text)}</span></span>
          ${limit > 0 ? `<span class="cc-bar" aria-hidden="true"><i style="width:${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%" class="${pct > 70 ? 'cc-hot' : pct > 40 ? 'cc-warm' : ''}"></i></span>
          <span class="cc-bar-meta"><span>${pct > 0 && pct < 1 ? '<1' : Math.round(pct)}% of limit used</span><span class="pt-mono">Limit ${fmtCur(limit)}</span></span>` : '<span class="cc-bar-meta"><span>No credit limit set</span></span>'}
        </span>
      </button>
      <div class="cc-item-foot">
        <span class="cc-tact">
          <button type="button" class="cc-spend" title="Add transaction" aria-label="Add transaction to ${escHtml(card.card_name)}" onclick="showCcTxnModal(${Number(card.id)})">+ Spend</button>
          <button type="button" class="pt-ib" title="Edit card" aria-label="Edit ${escHtml(card.card_name)}" onclick="showCcCardModal(${Number(card.id)})">${icon('edit', 13)}</button>
          <button type="button" class="pt-ib pt-del" title="Delete card" aria-label="Delete ${escHtml(card.card_name)}" onclick="deleteCcCard(${Number(card.id)})">${icon('trash', 13)}</button>
        </span>
      </div>
    </article>`;
  }

  async function loadCreditCards() {
    document.getElementById('main').innerHTML = '<div class="tab-content"><div style="color:var(--t3);padding:40px;text-align:center">Loading...</div></div>';
    const data = await api('/api/cc/cards');
    _ccCards = data?.cards || [];
    detail = null;
    renderCcList();
  }

  function renderCcList() {
    const cards = (_ccCards || []).slice().sort((a, b) => {
      const da = a.currentCycle?.due_date ? ymd(a.currentCycle.due_date) : '9999';
      const db = b.currentCycle?.due_date ? ymd(b.currentCycle.due_date) : '9999';
      return da < db ? -1 : da > db ? 1 : 0;
    });
    const open = (c) => c.currentCycle && !isPaid(c.currentCycle.status) ? c.currentCycle : null;
    const dueAll = cards.reduce((s, c) => s + n(open(c)?.net_payable), 0);
    const limitAll = cards.reduce((s, c) => s + n(c.credit_limit), 0);
    const limitedUse = cards.reduce((s, c) => s + (n(c.credit_limit) > 0 ? n(open(c)?.net_payable) : 0), 0);
    const week = cards.reduce((s, c) => {
      const cy = open(c);
      return s + (cy?.due_date && daysBetween(today(), cy.due_date) <= 7 ? n(cy.net_payable) : 0);
    }, 0);
    const spentEver = cards.reduce((s, c) => s + n(c.totalSpent), 0);
    const next = cards.find((c) => n(open(c)?.net_payable) > 0);
    const banks = [...new Set(cards.map((c) => String(c.bank_name || '').toUpperCase()).filter(Boolean))].join(' · ');

    document.getElementById('main').innerHTML = `
      <div class="tab-content pt cc">
        <section class="pt-hero">
          <div class="pt-head">
            <div class="pt-line">
              <span class="pt-hero-mark">${icon('card', 22)}</span>
              <div class="pt-grow">
                <p class="cc-kicker">Current cycle due · all cards</p>
                <h1 class="pt-mono">${fmtCur(dueAll)}</h1>
                <p>${next ? `Next: ${escHtml(next.card_name)} ${fmtCur(open(next).net_payable)} on ${dayMonYear(open(next).due_date)}` : 'Nothing due right now'}</p>
              </div>
            </div>
            <div class="pt-line cc-hero-btns">
              <button type="button" class="cc-ghost-btn" onclick="downloadCreditCardsPdf()">${icon('pdf', 14)} PDF</button>
              <button type="button" class="pt-light" onclick="showCcCardModal()">${icon('plus', 14)} Add card</button>
            </div>
          </div>
          <div class="pt-stats">
            <div><small>Cards</small><b>${cards.length}</b><span>${escHtml(banks || 'none yet')}</span></div>
            <div><small>Credit used</small><b class="pt-gold">${limitAll ? `${Math.round((limitedUse / limitAll) * 100)}%` : '—'}</b><span>${limitAll ? `${fmtCur(limitedUse)} of ${fmtCur(limitAll)}` : 'set limits to track'}</span></div>
            <div><small>Due this week</small><b>${fmtCur(week)}</b><span>within 7 days</span></div>
            <div><small>Spent ever</small><b>${fmtCur(spentEver)}</b><span>all cards, all time</span></div>
          </div>
        </section>
        <div class="pt-bar"><strong>My credit cards</strong><span>Sorted by nearest due date · tap a card to open it</span></div>
        <div class="cc-grid">
          ${cards.map(cardTileHtml).join('')}
          <button type="button" class="pt-new cc-new" onclick="showCcCardModal()"><span>+</span>${cards.length ? 'Add a credit card' : 'Add your first credit card'}</button>
        </div>
      </div>`;
  }

  // ---------- Card detail ----------
  async function openCcDetail(cardId) {
    _ccSelectedCardId = cardId;
    _ccView = 'current';
    await renderCcDetail();
  }

  async function renderCcDetail() {
    const cardId = _ccSelectedCardId;
    document.getElementById('main').innerHTML = '<div class="tab-content"><div style="color:var(--t3);padding:40px;text-align:center">Loading...</div></div>';
    const [mainData, yearsData] = await Promise.all([
      api(`/api/cc/cards/${cardId}/current`),
      api(`/api/cc/cards/${cardId}/years`),
    ]);
    if (!mainData || !mainData.card) { loadCreditCards(); return; }
    detail = { card: mainData.card, cycle: mainData.cycle || null, txns: mainData.txns || [], years: yearsData?.years || [] };
    const card = detail.card;
    const known = _findCcCardById(card.id);
    if (known) Object.assign(known, { ...card, currentCycle: known.currentCycle });

    let bodyHtml = '';
    if (_ccView === 'history') {
      const hData = await api(`/api/cc/cards/${cardId}/cycles`);
      _ccHistoryCycles = hData?.cycles || [];
      bodyHtml = historyHtml(_ccHistoryCycles);
    } else if (_ccView === 'monthly') {
      if (!detail.years.includes(_ccMonthlyYear) && detail.years.length) _ccMonthlyYear = detail.years[0];
      const mData = await api(`/api/cc/cards/${cardId}/monthly?year=${_ccMonthlyYear}`);
      bodyHtml = monthlyHtml(mData?.months || [], detail.years);
    } else if (_ccView === 'yearly') {
      const yData = await api(`/api/cc/cards/${cardId}/yearly`);
      bodyHtml = yearlyHtml(yData?.years || []);
    } else {
      bodyHtml = currentHtml(card, detail.cycle, detail.txns);
    }

    const cycle = detail.cycle;
    const used = n(cycle?.net_payable);
    const limit = n(card.credit_limit);
    const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    const exp = expiryText(card);
    const tabs = [['current', 'Current cycle', 'Current'], ['history', 'Billing history', 'History'], ['monthly', 'Monthly', 'Monthly'], ['yearly', 'Yearly', 'Yearly']];

    document.getElementById('main').innerHTML = `
      <div class="tab-content pt cc">
        <section class="pt-hero">
          <div class="pt-head">
            <div class="pt-line">
              <button type="button" class="pt-back" onclick="loadCreditCards()" aria-label="Back to cards">${icon('back', 16)}</button>
              <span class="cc-mini" style="background:linear-gradient(135deg,${colorsOf(card)[0]},${colorsOf(card)[1]})" aria-hidden="true"><b class="pt-mono">••${escHtml(card.last4)}</b></span>
              <div class="pt-grow">
                <h1>${escHtml(card.card_name)}</h1>
                <p>${escHtml(card.bank_name)} •••• ${escHtml(card.last4)}${exp ? ` · expires ${exp}` : ''}</p>
              </div>
            </div>
            <div class="pt-line pt-hero-acts">
              <button type="button" onclick="showRepairCcCardModal(${Number(card.id)})">${icon('repair', 14)} Repair cycles</button>
              <button type="button" class="cc-white" onclick="showCcCardModal(${Number(card.id)})">${icon('edit', 14)} Edit card</button>
            </div>
          </div>
          <div class="cc-chips">
            <span>Bill on day <b>${Number(card.bill_gen_day || 1)}</b></span>
            <span>Due <b>${Number(card.due_days || 20)} days after</b></span>
            <span>Discount <b>${n(card.default_discount_pct)}%</b></span>
            <span>Limit <b>${limit ? fmtCur(limit) : '—'}</b></span>
          </div>
          ${limit ? `<div class="cc-hero-bar"><span aria-hidden="true"><i style="width:${pct}%"></i></span><div><span>${fmtCur(used)} this cycle</span><span class="pt-mono">${fmtCur(Math.max(0, limit - used))} available</span></div></div>` : ''}
        </section>
        <div class="cc-tabs" role="tablist">
          ${tabs.map(([k, l, sm]) => `<button type="button" role="tab" aria-selected="${_ccView === k}" aria-label="${l}" onclick="ccSwitchView('${k}')"><span class="cc-lg">${l}</span><span class="cc-sm" aria-hidden="true">${sm}</span></button>`).join('')}
        </div>
        ${bodyHtml}
      </div>`;
  }

  function ccSwitchView(view) {
    _ccView = view;
    renderCcDetail();
  }

  function kpi(label, value, sub = '', cls = '') {
    return `<div><small>${escHtml(label)}</small><b class="pt-mono ${cls}">${value}</b>${sub ? `<span>${escHtml(sub)}</span>` : ''}</div>`;
  }

  function currentHtml(card, cycle, txns) {
    if (!cycle) {
      return `<div class="pt-empty"><strong>No active billing cycle</strong><span>Use Repair cycles to create one from the bill day.</span>
        <button type="button" class="btn btn-p btn-sm" onclick="showRepairCcCardModal(${Number(card.id)})">Repair cycles</button></div>`;
    }
    const end = ymd(cycle.cycle_end);
    const left = cycle.due_date ? daysBetween(today(), cycle.due_date) : null;
    const toBill = Math.max(0, daysBetween(today(), end));
    const label = jsArg(cardLabel(card));
    const rows = txns.slice().sort((a, b) => (ymd(a.txn_date) < ymd(b.txn_date) ? 1 : -1)).map((t) => {
      const src = t.source && t.source !== 'manual' ? `<em class="cc-src">${escHtml(t.source)}</em>` : '';
      return `<div class="cc-row">
        <span class="pt-date"><b>${dayMon(t.txn_date)}</b><small class="pt-mob">${escHtml(t.description)} ${src}</small></span>
        <span class="pt-wide cc-desc">${escHtml(t.description)} ${src}</span>
        <span class="pt-mono cc-r"><b>${fmtCur(t.amount)}</b></span>
        <span class="pt-wide pt-mono cc-r pt-soft">${n(t.discount_pct) > 0 ? `${n(t.discount_pct)}%` : '—'}</span>
        <span class="pt-wide pt-mono cc-r cc-saved">${n(t.discount_amount) > 0 ? fmtCur(t.discount_amount) : '—'}</span>
        <span class="pt-wide pt-mono cc-r">${fmtCur(t.amount)}</span>
        <span class="pt-acts">
          <button type="button" class="pt-ib" title="Edit" aria-label="Edit ${escHtml(t.description)}" onclick="showCcTxnModal(${Number(card.id)},${Number(t.id)})">${icon('edit', 13)}</button>
          <button type="button" class="pt-ib pt-del" title="Delete" aria-label="Delete ${escHtml(t.description)}" onclick="deleteCcTxn(${Number(t.id)})">${icon('trash', 13)}</button>
        </span>
      </div>`;
    }).join('');
    const billMatch = typeof canAccessFeature === 'function' ? canAccessFeature('creditcard_bill_match') : true;

    return `
      <div class="cc-kpis">
        ${kpi('Cycle', `${dayMon(cycle.cycle_start)} – ${dayMon(cycle.cycle_end)}`, `${toBill} day${toBill === 1 ? '' : 's'} to bill`)}
        ${kpi('Payment due', cycle.due_date ? dayMonYear(cycle.due_date) : '—', left == null ? '' : left < 0 ? `${Math.abs(left)} days late` : `${left} days left`, left != null && left <= 7 ? 'pt-red' : 'cc-amber')}
        ${kpi('Spent', fmtCur(cycle.total_amount), `${txns.length} transaction${txns.length === 1 ? '' : 's'}`)}
        ${kpi('Discount', fmtCur(cycle.total_discount), 'saved', 'cc-green')}
        ${kpi('Payable', fmtCur(cycle.net_payable), 'this cycle', 'cc-green')}
      </div>
      <section class="pt-panel">
        <div class="pt-entries-head">
          <strong>Transactions</strong>
          <div class="pt-line pt-acts-bar">
            ${billMatch ? `<button type="button" title="Verify bill PDF" aria-label="Verify bill PDF" onclick="showCcBillMatchModal(${Number(cycle.id)})">${icon('spark', 14)}<span>Verify bill PDF</span></button>` : ''}
            <button type="button" title="Import Excel" aria-label="Import Excel" onclick="showCcExcelImportModal(${Number(cycle.id)},'${ymd(cycle.cycle_start)}','${ymd(cycle.cycle_end)}',${n(card.default_discount_pct)})">${icon('upload', 14)}<span>Import Excel</span></button>
            <button type="button" title="PDF" aria-label="PDF" onclick="downloadCcCyclePdf(${Number(card.id)},${Number(cycle.id)},${label})">${icon('pdf', 14)}<span>PDF</span></button>
            <button type="button" title="Close / Mark paid" aria-label="Close / Mark paid" onclick="showCloseCycleModal(${Number(cycle.id)},${n(cycle.net_payable)})">${icon('check', 14)}<span>Close / Mark paid</span></button>
            <button type="button" class="pt-primary" title="Add transaction" aria-label="Add transaction" onclick="showCcTxnModal(${Number(card.id)})">${icon('plus', 14)}<span>Transaction</span></button>
          </div>
        </div>
        ${txns.length ? `<div class="pt-table">
          <div class="cc-row pt-th"><span>Date</span><span class="pt-wide">Description</span><span class="cc-r">Amount</span><span class="pt-wide cc-r">Disc</span><span class="pt-wide cc-r">Discount</span><span class="pt-wide cc-r">Payable</span><span></span></div>
          ${rows}
          <div class="cc-row pt-total"><span>Total</span><span class="pt-wide">${txns.length} transaction${txns.length === 1 ? '' : 's'}</span><span class="pt-mono cc-r">${fmtCur(cycle.total_amount)}</span><span class="pt-wide"></span><span class="pt-wide pt-mono cc-r">${fmtCur(cycle.total_discount)}</span><span class="pt-wide pt-mono cc-r">${fmtCur(cycle.net_payable)}</span><span></span></div>
        </div>` : `<div class="pt-empty"><strong>No transactions this cycle</strong><span>Add a transaction or import your Excel to get started.</span></div>`}
      </section>`;
  }

  function historyHtml(cycles) {
    const card = detail?.card || _findCcCardById(_ccSelectedCardId) || {};
    const label = jsArg(cardLabel(card));
    const billMatch = typeof canAccessFeature === 'function' ? canAccessFeature('creditcard_bill_match') : true;
    const now = today();
    const items = cycles.map((c) => {
      const st = statusInfo(c.status);
      const txns = c.txns || [];
      const imported = !txns.length && (isPaid(c.status) || c.status === 'billed' || c.status === 'partial') && n(c.net_payable) > 0;
      const future = c.status === 'open' && ymd(c.cycle_start) > now;
      const paidBits = isPaid(c.status) && c.paid_date ? ` · paid on ${dayMonYear(c.paid_date)}${n(c.paid_amount) ? ` · ${fmtCur(c.paid_amount)}` : ''}` : '';
      const rows = txns.map((t) => `<div class="cc-hrow">
        <span>${dayMon(t.txn_date)}</span>
        <span class="cc-desc">${escHtml(t.description)}${t.source === 'emi' ? ' <em class="cc-src">emi</em>' : ''}</span>
        <b class="pt-mono">${fmtCur(t.amount)}</b>
        ${c.status === 'open' ? `<span class="pt-acts">
          <button type="button" class="pt-ib" aria-label="Edit ${escHtml(t.description)}" onclick="showCcTxnModal(${Number(card.id)},${Number(t.id)})">${icon('edit', 12)}</button>
          <button type="button" class="pt-ib pt-del" aria-label="Delete ${escHtml(t.description)}" onclick="deleteCcTxn(${Number(t.id)})">${icon('trash', 12)}</button>
        </span>` : '<span></span>'}
      </div>`).join('');
      return `<article class="cc-cycle cc-st-${st.tone}${future ? ' cc-future' : ''}">
        <div class="cc-cycle-top">
          <i class="cc-stripe" aria-hidden="true"></i>
          <div class="pt-grow">
            <div class="pt-line pt-wrap"><strong>${dayMonYear(c.cycle_start)} – ${dayMonYear(c.cycle_end)}</strong>
              <span class="cc-tag cc-${st.tone}">${st.label}</span>
              ${imported ? '<span class="cc-tag cc-grey">Imported</span>' : ''}
              ${future ? '<span class="cc-tag cc-grey">Future</span>' : ''}
              ${c.bill_match ? '<span class="cc-tag cc-blue">PDF verified</span>' : ''}
            </div>
            <small>Due ${c.due_date ? dayMonYear(c.due_date) : '—'}${paidBits}</small>
          </div>
          <div class="cc-cycle-amt"><b class="pt-mono">${fmtCur(c.net_payable)}</b><small>${imported ? 'Imported total' : txns.length ? `Spent ${fmtCur(c.total_amount)} · saved ${fmtCur(c.total_discount)}` : 'No spends'}</small></div>
        </div>
        <div class="cc-cycle-acts">
          <button type="button" class="cc-toggle" aria-expanded="false" onclick="ccToggleCycle(this)">${txns.length} transaction${txns.length === 1 ? '' : 's'}</button>
          <span class="pt-grow"></span>
          ${c.status === 'open' ? `<button type="button" class="cc-mini-btn cc-pine" onclick="showCcTxnModal(${Number(card.id)},null,${Number(c.id)})">+ Transaction</button>` : ''}
          <button type="button" class="cc-mini-btn" onclick="showCcExcelImportModal(${Number(c.id)},'${ymd(c.cycle_start)}','${ymd(c.cycle_end)}',${n(card.default_discount_pct)})">Import Excel</button>
          ${billMatch ? `<button type="button" class="cc-mini-btn" onclick="showCcBillMatchModal(${Number(c.id)})">${c.bill_match ? 'View bill match' : 'Verify PDF'}</button>` : ''}
          <button type="button" class="cc-mini-btn" onclick="downloadCcCyclePdf(${Number(card.id)},${Number(c.id)},${label})">PDF</button>
          ${future ? `<button type="button" class="cc-mini-btn cc-redtxt" onclick="deleteFutureCycle(${Number(c.id)})">Delete</button>` : `<button type="button" class="cc-mini-btn cc-strong" onclick="showEditCycleModal(${Number(c.id)})">${c.status === 'open' ? 'Edit cycle' : 'Edit / status'}</button>`}
        </div>
        <div class="cc-cycle-rows" hidden>${rows || `<div class="cc-hrow cc-none">${imported ? `Only an imported total (${fmtCur(c.net_payable)}) — no itemised rows.` : 'No transactions in this cycle.'}</div>`}</div>
      </article>`;
    }).join('');
    return `<div class="cc-stack">
      <div class="pt-line cc-right">
        <button type="button" class="cc-mini-btn" onclick="downloadCcHistoryPdf(${Number(card.id)},${label})">${icon('pdf', 13)} PDF history</button>
        <button type="button" class="cc-mini-btn cc-fill" onclick="showImportHistoryModal(${Number(card.id)})">${icon('history', 13)} Import historical data</button>
      </div>
      ${items || '<div class="pt-empty"><strong>No billing history yet</strong><span>Import past bill totals with the button above.</span></div>'}
    </div>`;
  }

  function ccToggleCycle(btn) {
    const box = btn.closest('.cc-cycle')?.querySelector('.cc-cycle-rows');
    if (!box) return;
    box.hidden = !box.hidden;
    btn.setAttribute('aria-expanded', String(!box.hidden));
  }

  function barsHtml(bars) {
    return `<div class="cc-chart">${bars.map((b) => `<div class="cc-bar-col" title="${escHtml(b.title)}">
      <span class="pt-mono">${escHtml(b.v)}</span><i style="height:${b.h}%" class="${b.on ? '' : 'cc-empty-bar'}"></i><small>${escHtml(b.l)}</small></div>`).join('')}</div>`;
  }
  const shortAmt = (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v ? String(Math.round(v)) : '');

  function monthlyHtml(months, availYears) {
    const card = detail?.card || {};
    const yearTotal = months.reduce((s, m) => s + n(m.total_amount), 0);
    const yearNet = months.reduce((s, m) => s + n(m.net_payable), 0);
    const yearDisc = months.reduce((s, m) => s + n(m.total_discount), 0);
    const byKey = {};
    months.forEach((m) => { byKey[m.month] = m; });
    const all = MON.map((l, i) => ({ l, m: byKey[`${_ccMonthlyYear}-${String(i + 1).padStart(2, '0')}`] }));
    const max = Math.max(1, ...all.map((x) => n(x.m?.net_payable)));
    const years = availYears.length ? availYears : [_ccMonthlyYear];
    return `<div class="cc-stack">
      <div class="pt-line pt-wrap cc-split">
        <div class="cc-years">${years.map((y) => `<button type="button" aria-pressed="${Number(y) === Number(_ccMonthlyYear)}" onclick="ccPickYear(${Number(y)})">${y}</button>`).join('')}</div>
        <button type="button" class="cc-mini-btn" onclick="downloadCcMonthlySummaryPdf(${Number(card.id)},${jsArg(cardLabel(card))},${Number(_ccMonthlyYear)})">${icon('pdf', 13)} PDF</button>
      </div>
      <div class="cc-kpis cc-k4">
        ${kpi('Year spent', fmtCur(yearTotal))}
        ${kpi('Discount saved', fmtCur(yearDisc), '', 'cc-green')}
        ${kpi('Payable', fmtCur(yearNet))}
        ${kpi('Active months', String(months.length))}
      </div>
      <section class="pt-panel"><strong>${_ccMonthlyYear} · monthly spend</strong>
        ${barsHtml(all.map((x) => { const v = n(x.m?.net_payable); return { l: x.l, v: shortAmt(v), h: Math.max(3, (v / max) * 100), on: v > 0, title: `${x.l} ${fmtCur(v)}` }; }))}
      </section>
      ${summaryTable('Month', months.slice().reverse().map((m) => ({ l: `${MONTH[Number(String(m.month).slice(5, 7)) - 1]} ${String(m.month).slice(0, 4)}`, ...m })))}
    </div>`;
  }

  function yearlyHtml(years) {
    const card = detail?.card || {};
    const total = years.reduce((s, y) => s + n(y.total_amount), 0);
    const disc = years.reduce((s, y) => s + n(y.total_discount), 0);
    const net = years.reduce((s, y) => s + n(y.net_payable), 0);
    const max = Math.max(1, ...years.map((y) => n(y.net_payable)));
    return `<div class="cc-stack">
      <div class="pt-line cc-right"><button type="button" class="cc-mini-btn" onclick="downloadCcYearlySummaryPdf(${Number(card.id)},${jsArg(cardLabel(card))})">${icon('pdf', 13)} PDF</button></div>
      <div class="cc-kpis cc-k4">
        ${kpi('All-time spent', fmtCur(total))}
        ${kpi('Discount saved', fmtCur(disc), '', 'cc-green')}
        ${kpi('Payable', fmtCur(net))}
        ${kpi('Years active', String(years.length))}
      </div>
      <section class="pt-panel"><strong>Year over year</strong>
        ${years.length ? barsHtml(years.slice().reverse().map((y) => ({ l: String(y.year), v: shortAmt(n(y.net_payable)), h: Math.max(3, (n(y.net_payable) / max) * 100), on: true, title: `${y.year} ${fmtCur(y.net_payable)}` }))) : '<div class="pt-empty"><strong>No spending recorded yet</strong></div>'}
      </section>
      ${summaryTable('Year', years.map((y) => ({ l: String(y.year), ...y })))}
    </div>`;
  }

  function summaryTable(col, rows) {
    if (!rows.length) return '<div class="pt-empty"><strong>No spending recorded yet</strong></div>';
    return `<div class="pt-table cc-sum">
      <div class="cc-srow pt-th"><span>${col}</span><span class="cc-r">Spent</span><span class="cc-r">Discount</span><span class="cc-r">Payable</span><span class="cc-r">Txns</span></div>
      ${rows.map((r) => `<div class="cc-srow"><span><b>${escHtml(r.l)}</b></span><span class="pt-mono cc-r">${fmtCur(r.total_amount)}</span><span class="pt-mono cc-r cc-saved">${n(r.total_discount) ? fmtCur(r.total_discount) : '—'}</span><span class="pt-mono cc-r"><b>${fmtCur(r.net_payable)}</b></span><span class="pt-mono cc-r">${Number(r.txn_count) || '—'}</span></div>`).join('')}
    </div>`;
  }

  function ccPickYear(year) {
    _ccMonthlyYear = Number(year);
    renderCcDetail();
  }

  // ---------- Card pop-up ----------
  function cardDraft() {
    const v = (id) => document.getElementById(id)?.value ?? '';
    const exp = v('ccExp');
    return {
      id: document.getElementById('ccCardForm')?.dataset.cardId || 0,
      bank_name: v('ccBank').trim(),
      card_name: v('ccName').trim(),
      last4: v('ccLast4').trim(),
      expiry_month: exp ? Number(exp.slice(5, 7)) : '',
      expiry_year: exp ? Number(exp.slice(0, 4)) : '',
      bill_gen_day: v('ccBillDay'),
      due_days: v('ccDueDays'),
    };
  }

  function refreshCardDraft() {
    const d = cardDraft();
    const face = document.getElementById('ccFacePreview');
    if (face) face.innerHTML = cardFace({ ...d, id: Number(d.id) || (_ccCards || []).length });
    const day = Math.min(28, Math.max(1, Number(d.bill_gen_day) || 1));
    const end = billOnOrAfter(today(), day);
    const start = addDays(onDay(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 2, day), 1);
    const dueEl = document.getElementById('ccCurrentDueDate');
    const due = dueEl?.value || addDays(end, Number(d.due_days) || 0);
    const box = document.getElementById('ccCyclePreview');
    if (box) {
      box.innerHTML = `<div><span>Current cycle</span><b>${dayMon(start)} – ${dayMon(end)}</b></div>
        <div><span>Bill on</span><b>${dayMonYear(end)}</b></div>
        <div><span>Payment due</span><b>${dayMonYear(due)}</b></div>`;
    }
  }

  async function showCcCardModal(id) {
    let card = { bank_name: '', card_name: '', last4: '', expiry_month: '', expiry_year: '', bill_gen_day: 1, due_days: 20, default_discount_pct: 0, credit_limit: '' };
    let currentCycle = null;
    if (id) {
      const c = _findCcCardById(id);
      if (c) { card = c; currentCycle = c.currentCycle || (detail?.card && _sameId(detail.card.id, id) ? detail.cycle : null); }
      else {
        const data = await api(`/api/cc/cards/${id}/current`);
        if (data?.card) { card = data.card; currentCycle = data.cycle || null; }
      }
    }
    const exp = card.expiry_month && card.expiry_year ? `${card.expiry_year}-${String(card.expiry_month).padStart(2, '0')}` : '';
    ccPopup({
      title: id ? 'Edit credit card' : 'Add credit card',
      sub: id ? `${card.bank_name} •••• ${card.last4}` : 'Billing cycles are created from the bill day',
      mark: 'card',
      wide: true,
      body: `<div class="cc-form-grid" id="ccCardForm" data-card-id="${Number(id) || 0}">
        <div class="pt-form">
          <span class="cc-sec">Card</span>
          <div class="pt-two">
            <label class="pt-label">Bank *<input type="text" id="ccBank" list="ccBankList" value="${escHtml(card.bank_name)}" placeholder="HDFC, SBI, ICICI" maxlength="80" oninput="ccRefreshCardDraft()"></label>
            <label class="pt-label">Card name *<input type="text" id="ccName" value="${escHtml(card.card_name)}" placeholder="e.g. Regalia Gold" maxlength="80" oninput="ccRefreshCardDraft()"></label>
            <label class="pt-label">Last 4 digits *<input type="text" class="pt-mono" id="ccLast4" inputmode="numeric" maxlength="4" value="${escHtml(card.last4)}" placeholder="1234" oninput="this.value=this.value.replace(/\\D/g,'');ccRefreshCardDraft()"></label>
            <label class="pt-label">Expiry<input type="month" id="ccExp" value="${exp}" oninput="ccRefreshCardDraft()"></label>
          </div>
          <datalist id="ccBankList">${['HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'BOB', 'IDFC First', 'AU', 'Yes Bank', 'IndusInd', 'RBL', 'AMEX'].map((b) => `<option value="${b}"></option>`).join('')}</datalist>
          <span class="cc-sec">Billing</span>
          <div class="pt-two">
            <label class="pt-label">Bill generates on day *<input type="number" class="pt-mono" id="ccBillDay" min="1" max="28" value="${Number(card.bill_gen_day) || 1}" oninput="ccRefreshCardDraft()"></label>
            <label class="pt-label">Due (days after bill) *<input type="number" class="pt-mono" id="ccDueDays" min="1" max="60" value="${Number(card.due_days) || 20}" oninput="ccRefreshCardDraft()"></label>
            <label class="pt-label">Credit limit<span class="pt-money"><span>${curSym()}</span><input type="number" id="ccLimit" min="0" value="${n(card.credit_limit) || ''}" placeholder="optional"></span></label>
            <label class="pt-label">Default discount %<input type="number" class="pt-mono" id="ccDisc" min="0" max="100" step="0.1" value="${n(card.default_discount_pct)}"></label>
          </div>
          ${currentCycle ? `<label class="pt-label">Current cycle due date<input type="date" id="ccCurrentDueDate" value="${ymd(currentCycle.due_date)}" oninput="ccRefreshCardDraft()"></label>` : ''}
        </div>
        <aside class="cc-aside">
          <span class="cc-sec">Preview</span>
          <div id="ccFacePreview"></div>
          <span class="cc-sec">Cycle</span>
          <div class="cc-cyprev" id="ccCyclePreview"></div>
        </aside>
      </div>`,
      footer: footer(id ? 'Save card' : 'Add card', `saveCcCard(${Number(id) || 'null'})`),
    });
    refreshCardDraft();
    if (typeof bindModalSubmit === 'function') bindModalSubmit(() => saveCcCard(id || null));
  }

  async function saveCcCard(id) {
    const existing = id ? _findCcCardById(id) : null;
    const currentCycle = existing?.currentCycle || (detail?.card && _sameId(detail.card.id, id) ? detail.cycle : null);
    const thisYear = new Date().getFullYear();
    const v = (el) => document.getElementById(el)?.value ?? '';
    try {
      const bankName = v('ccBank').trim();
      const cardName = v('ccName').trim();
      const last4 = v('ccLast4').trim();
      const exp = v('ccExp');
      const billDay = parseIntegerField(v('ccBillDay'), 'Bill day', { min: 1, max: 28, required: true });
      const dueDays = parseIntegerField(v('ccDueDays'), 'Due days', { min: 1, max: 60, required: true });
      const discountPct = parseMoneyField(v('ccDisc'), 'Default discount %', { min: 0, required: false }) ?? 0;
      const creditLimit = parseMoneyField(v('ccLimit'), 'Credit limit', { min: 0, required: false }) ?? 0;
      if (!bankName || !cardName) return popError('Bank and card name are needed');
      if (!/^\d{4}$/.test(last4)) return popError('Last 4 digits must be 4 numbers');
      if (discountPct > 100) return popError('Discount can’t be more than 100%');
      const expiryYear = exp ? Number(exp.slice(0, 4)) : null;
      if (expiryYear && (expiryYear < thisYear - 1 || expiryYear > thisYear + 30)) return popError('Check the expiry year');
      const body = {
        bank_name: bankName,
        card_name: cardName,
        last4,
        expiry_month: exp ? Number(exp.slice(5, 7)) : null,
        expiry_year: expiryYear,
        bill_gen_day: billDay,
        due_days: dueDays,
        default_discount_pct: discountPct,
        credit_limit: creditLimit,
      };
      busy(true, 'Saving…');
      const r = id
        ? await api(`/api/cc/cards/${id}`, { method: 'PUT', body })
        : await api('/api/cc/cards', { method: 'POST', body });
      if (!(r?.success || r?.id)) { busy(false, id ? 'Save card' : 'Add card'); return popError(r?.error || 'Could not save the card'); }
      if (id && currentCycle) {
        const wantDue = v('ccCurrentDueDate');
        const changed = billDay !== Number(existing?.bill_gen_day || detail?.card?.bill_gen_day || 1) || dueDays !== Number(existing?.due_days || detail?.card?.due_days || 20);
        let cycleId = currentCycle.id;
        let cycleDue = ymd(currentCycle.due_date);
        if (changed) {
          const refreshed = await api(`/api/cc/cards/${id}/current`);
          cycleId = refreshed?.cycle?.id || null;
          cycleDue = ymd(refreshed?.cycle?.due_date);
        }
        if (wantDue && cycleId && wantDue !== cycleDue) {
          const cr = await api(`/api/cc/cycles/${cycleId}`, { method: 'PUT', body: { due_date: wantDue } });
          if (!cr?.success) toast(cr?.error || 'Card saved but the due date could not be changed', 'warning');
        }
      }
      closeModal();
      toast(id ? `${cardName} updated` : `${cardName} added`, 'success');
      const cardsData = await api('/api/cc/cards');
      if (!cardsData?.error) _ccCards = cardsData?.cards || [];
      if (detail && _ccSelectedCardId && _sameId(_ccSelectedCardId, id)) await renderCcDetail();
      else renderCcList();
    } catch (err) {
      popError(err?.message || 'Please check the card details');
    }
  }

  async function deleteCcCard(id) {
    const card = _findCcCardById(id);
    const ok = await confirmDialog(`Delete <b>${escHtml(card?.card_name || 'this card')}</b> and all its billing cycles? Every transaction on this card goes too. This can’t be undone.`, { title: 'Delete credit card?', confirmText: 'Delete card', icon: '🗑' });
    if (!ok) return;
    const r = await api(`/api/cc/cards/${id}`, { method: 'DELETE' });
    if (r?.success) { toast('Card deleted', 'success'); loadCreditCards(); }
    else toast(r?.error || 'Could not delete the card', 'error');
  }

  // ---------- Transaction pop-up ----------
  async function findTxn(cardId, txnId) {
    const local = (detail?.txns || []).find((t) => _sameId(t.id, txnId)) || _findCcTxnInCycles(_ccHistoryCycles, txnId)?.txn;
    if (local) return local;
    const data = await api(`/api/cc/cards/${cardId}/current`);
    const found = (data?.txns || []).find((t) => _sameId(t.id, txnId));
    if (found) return found;
    const history = await api(`/api/cc/cards/${cardId}/cycles`);
    return _findCcTxnInCycles(history?.cycles || [], txnId)?.txn || null;
  }

  function refreshTxnDraft() {
    const amt = n(document.getElementById('ctAmt')?.value);
    const disc = n(document.getElementById('ctDisc')?.value);
    const saved = r2((amt * disc) / 100);
    const box = document.getElementById('ctCalc');
    if (box) {
      box.innerHTML = `<div><small>Amount</small><b class="pt-mono">${fmtCur(amt)}</b></div>
        <div><small>Discount</small><b class="pt-mono cc-green">${fmtCur(saved)}</b></div>
        <div><small>Payable</small><b class="pt-mono">${fmtCur(amt)}</b></div>`;
    }
    const form = document.getElementById('ctForm');
    const date = document.getElementById('ctDate')?.value || '';
    const hint = document.getElementById('ctCycleHint');
    if (hint && form) {
      const start = form.dataset.start;
      const end = form.dataset.end;
      if (start && end && date) {
        const inside = date >= start && date <= end;
        hint.className = `pt-hint${inside ? '' : ' cc-amber'}`;
        hint.textContent = inside
          ? `Goes into the ${dayMon(start)} – ${dayMon(end)} cycle`
          : (form.dataset.fixed ? `Outside ${dayMon(start)} – ${dayMon(end)}: it will still be saved to this cycle` : 'Outside the current cycle: it goes to the cycle its date belongs to');
      } else hint.textContent = '';
    }
    const cta = document.getElementById('ccCta');
    if (cta && form) cta.textContent = `${form.dataset.edit ? 'Save' : 'Add'}${amt > 0 ? ` · ${fmtCur(amt)}` : ''}`;
  }

  async function showCcTxnModal(cardId, txnId, cycleId) {
    const card = _findCcCardById(cardId) || detail?.card || { default_discount_pct: 0, card_name: '' };
    let txn = { txn_date: '', description: '', amount: '', discount_pct: n(card.default_discount_pct) };
    if (txnId) {
      const found = await findTxn(cardId, txnId);
      if (!found) { toast('Transaction not found', 'error'); return; }
      txn = found;
    }
    let range = null;
    if (cycleId) {
      const cy = (_ccHistoryCycles || []).find((c) => _sameId(c.id, cycleId));
      if (cy) range = { start: ymd(cy.cycle_start), end: ymd(cy.cycle_end) };
    } else {
      const cy = (detail?.card && _sameId(detail.card.id, cardId) ? detail.cycle : null) || card.currentCycle;
      if (cy) range = { start: ymd(cy.cycle_start), end: ymd(cy.cycle_end) };
    }
    let date = ymd(txn.txn_date);
    if (!date) {
      date = today();
      if (range && (date < range.start || date > range.end)) date = date > range.end ? range.end : range.start;
    }
    const category = typeof expenseCategoryDatalistHtml === 'function' ? expenseCategoryDatalistHtml('') : '';
    ccPopup({
      title: txnId ? 'Edit transaction' : 'Add transaction',
      sub: `${card.card_name || 'Card'}${card.last4 ? ` •••• ${card.last4}` : ''}`,
      mark: 'rupee',
      body: `<div class="pt-form" id="ctForm" data-card-id="${Number(cardId)}" data-start="${range?.start || ''}" data-end="${range?.end || ''}" ${cycleId ? 'data-fixed="1"' : ''} ${txnId ? 'data-edit="1"' : ''}>
        <div class="cc-amt-row">
          <label class="pt-label">Amount *<span class="pt-money pt-big"><span>${curSym()}</span><input type="number" id="ctAmt" min="0" step="0.01" placeholder="0.00" value="${txn.amount || ''}" oninput="ccRefreshTxnDraft()"></span></label>
          <label class="pt-label">Description *<input type="text" id="ctDesc" maxlength="200" value="${escHtml(txn.description)}" placeholder="e.g. Amazon order"></label>
        </div>
        <div class="pt-two">
          <label class="pt-label">Date *<input type="date" id="ctDate" value="${date}" oninput="ccRefreshTxnDraft()"></label>
          <label class="pt-label"><span class="pt-split">Discount %<small>card default ${n(card.default_discount_pct)}%</small></span><input type="number" class="pt-mono" id="ctDisc" min="0" max="100" step="0.1" value="${n(txn.discount_pct)}" oninput="ccRefreshTxnDraft()"></label>
        </div>
        <div class="cc-calc" id="ctCalc"></div>
        <p class="pt-hint" id="ctCycleHint"></p>
        ${txnId ? '' : `<label class="pt-check" id="ctExpWrap">
          <input type="checkbox" id="ctAddExpense" onchange="document.getElementById('ctExpExtra').hidden=!this.checked;this.closest('.pt-check').classList.toggle('pt-on',this.checked)">
          <span><strong>Also add as an expense</strong><small>Saves the same amount on your Expenses page</small></span>
        </label>
        <div class="pt-two" id="ctExpExtra" hidden>
          <label class="pt-label">Expense type<select id="ctExpType"><option value="0">Fair / regular</option><option value="1">Extra / non-essential</option></select></label>
          <label class="pt-label">Category${category}</label>
        </div>`}
      </div>`,
      footer: footer('Add', `saveCcTxn(${Number(cardId)},${Number(txnId) || 'null'},${Number(cycleId) || 'null'})`),
    });
    refreshTxnDraft();
    if (typeof bindModalSubmit === 'function') bindModalSubmit(() => saveCcTxn(cardId, txnId || null, cycleId || null));
    setTimeout(() => document.getElementById(txnId ? 'ctDesc' : 'ctAmt')?.focus(), 50);
  }

  async function saveCcTxn(cardId, txnId, cycleId) {
    const body = {
      card_id: cardId,
      txn_date: document.getElementById('ctDate')?.value || '',
      description: (document.getElementById('ctDesc')?.value || '').trim(),
      amount: Number(document.getElementById('ctAmt')?.value),
      discount_pct: Number(document.getElementById('ctDisc')?.value || 0),
    };
    if (!Number.isFinite(body.amount) || body.amount <= 0) return popError('Enter an amount');
    if (!body.description) return popError('Add a description');
    if (!body.txn_date) return popError('Pick a date');
    if (!Number.isFinite(body.discount_pct) || body.discount_pct < 0 || body.discount_pct > 100) return popError('Discount % must be between 0 and 100');
    const addAsExpense = !txnId && document.getElementById('ctAddExpense')?.checked;
    const expenseType = parseInt(document.getElementById('ctExpType')?.value || '0', 10) || 0;
    const expenseCategory = document.getElementById('eCategory')?.value.trim() || null;
    busy(true, 'Saving…');
    let r;
    if (txnId) r = await api(`/api/cc/txns/${txnId}`, { method: 'PUT', body });
    else if (cycleId) r = await api(`/api/cc/cycles/${cycleId}/txns`, { method: 'POST', body });
    else r = await api('/api/cc/txns', { method: 'POST', body });
    if (!(r?.success || r?.id)) { busy(false); refreshTxnDraft(); return popError(r?.error || 'Could not save the transaction'); }
    if (addAsExpense) {
      await api('/api/expenses', { method: 'POST', body: { item_name: body.description, category: expenseCategory, amount: body.amount, purchase_date: body.txn_date, is_extra: expenseType ? 1 : 0 } });
    }
    closeModal();
    toast(`${txnId ? 'Updated' : 'Added'} · ${body.description} ${fmtCur(body.amount)}${addAsExpense ? ' (also in expenses)' : ''}`, 'success');
    if (detail && _sameId(_ccSelectedCardId, cardId)) renderCcDetail();
    else loadCreditCards();
  }

  async function deleteCcTxn(txnId) {
    const t = (detail?.txns || []).find((x) => _sameId(x.id, txnId)) || _findCcTxnInCycles(_ccHistoryCycles, txnId)?.txn;
    const what = t ? `<b>${escHtml(t.description)}</b> (${fmtCur(t.amount)})` : 'this transaction';
    if (!await confirmDialog(`Delete ${what}? The cycle total updates right away.`, { title: 'Delete transaction?', confirmText: 'Delete', icon: '🗑' })) return;
    const r = await api(`/api/cc/txns/${txnId}`, { method: 'DELETE' });
    if (r?.success) { toast('Transaction deleted', 'success'); renderCcDetail(); }
    else toast(r?.error || 'Could not delete the transaction', 'error');
  }

  // ---------- Close cycle ----------
  function refreshCloseDraft() {
    const form = document.getElementById('ccCloseForm');
    if (!form) return;
    const due = n(form.dataset.due);
    const paid = n(document.getElementById('ccPaidAmt')?.value);
    const hint = document.getElementById('ccCloseHint');
    if (!hint) return;
    if (paid >= due - 0.01) { hint.className = 'pt-hint cc-green'; hint.textContent = 'Marked paid. A new billing cycle is created automatically.'; }
    else if (paid > 0) { hint.className = 'pt-hint cc-amber'; hint.textContent = `Part payment: ${fmtCur(due - paid)} stays due on this cycle.`; }
    else { hint.className = 'pt-hint cc-amber'; hint.textContent = 'Closed as billed (unpaid). A new cycle starts automatically.'; }
  }
  function ccSetPaid(value) {
    const el = document.getElementById('ccPaidAmt');
    if (el) el.value = r2(value).toFixed(2);
    refreshCloseDraft();
  }

  function showCloseCycleModal(cycleId, netPayable) {
    const cy = detail?.cycle && _sameId(detail.cycle.id, cycleId) ? detail.cycle : (_ccHistoryCycles || []).find((c) => _sameId(c.id, cycleId));
    const due = n(netPayable);
    ccPopup({
      title: 'Close billing cycle',
      sub: detail?.card ? `${detail.card.card_name} •••• ${detail.card.last4}` : '',
      mark: 'check',
      body: `<div class="pt-form" id="ccCloseForm" data-due="${due}">
        <div class="cc-payable"><span><b>Payable</b><small>${cy ? `${dayMonYear(cy.cycle_start)} – ${dayMonYear(cy.cycle_end)}` : 'this cycle'}</small></span><strong class="pt-mono">${fmtCur(due)}</strong></div>
        <div class="pt-two">
          <label class="pt-label">Amount paid<span class="pt-money"><span>${curSym()}</span><input type="number" id="ccPaidAmt" min="0" step="0.01" value="${due.toFixed(2)}" oninput="ccRefreshCloseDraft()"></span></label>
          <label class="pt-label">Payment date<input type="date" id="ccPaidDate" value="${today()}"></label>
        </div>
        <div class="pt-chips">
          <button type="button" class="pt-chip pt-pill" onclick="ccSetPaid(${due})">Full ${fmtCur(due)}</button>
          <button type="button" class="pt-chip pt-pill" onclick="ccSetPaid(${r2(due / 2)})">Half</button>
          <button type="button" class="pt-chip pt-pill" onclick="ccSetPaid(0)">Not paid yet</button>
        </div>
        <p class="pt-hint" id="ccCloseHint"></p>
      </div>`,
      footer: footer('Close cycle', `doCloseCycle(${Number(cycleId)})`),
    });
    refreshCloseDraft();
  }

  async function doCloseCycle(cycleId) {
    const body = {
      paid_amount: n(document.getElementById('ccPaidAmt')?.value),
      paid_date: document.getElementById('ccPaidDate')?.value || '',
    };
    if (body.paid_amount > 0 && !body.paid_date) return popError('Pick the payment date');
    busy(true, 'Closing…');
    const r = await api(`/api/cc/cycles/${cycleId}/close`, { method: 'POST', body });
    if (r?.success) { closeModal(); toast('Cycle closed · new cycle started', 'success'); renderCcDetail(); }
    else { busy(false, 'Close cycle'); popError(r?.error || 'Could not close the cycle'); }
  }

  // ---------- Edit cycle ----------
  function ccPickStatus(status) {
    document.querySelectorAll('#csStatusBox .pt-kind').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.status === status)));
    const input = document.getElementById('csStatus');
    if (input) input.value = status;
    const wrap = document.getElementById('csPaidWrap');
    if (wrap) wrap.hidden = status !== 'paid';
  }

  function showEditCycleModal(cycleId) {
    const cycle = (_ccHistoryCycles || []).find((c) => _sameId(c.id, cycleId));
    if (!cycle) { toast('Cycle not found', 'warning'); return; }
    const status = isPaid(cycle.status) ? 'paid' : cycle.status === 'partial' ? 'billed' : cycle.status;
    const paidDate = ymd(cycle.paid_date || cycle.due_date) || today();
    const kinds = [['open', 'Open', 'still spending'], ['billed', 'Billed', 'bill out, unpaid'], ['paid', 'Paid', 'settled']];
    ccPopup({
      title: 'Edit cycle',
      sub: `${detail?.card?.card_name || 'Card'} · ${dayMon(cycle.cycle_start)} – ${dayMon(cycle.cycle_end)}`,
      mark: 'clock',
      body: `<div class="pt-form">
        <div class="cc-three">
          <label class="pt-label">From<input type="date" id="csStart" value="${ymd(cycle.cycle_start)}"></label>
          <label class="pt-label">To<input type="date" id="csEnd" value="${ymd(cycle.cycle_end)}"></label>
          <label class="pt-label">Due date<input type="date" id="csDue" value="${ymd(cycle.due_date)}"></label>
        </div>
        <div class="pt-field"><span class="pt-label">Status</span>
          <input type="hidden" id="csStatus" value="${status}">
          <div class="pt-kinds" id="csStatusBox" role="radiogroup">${kinds.map(([k, l, s]) => `<button type="button" class="pt-kind" role="radio" data-status="${k}" aria-checked="${k === status}" onclick="ccPickStatus('${k}')"><strong>${l}</strong><small>${s}</small></button>`).join('')}</div>
        </div>
        <div class="pt-two">
          <label class="pt-label">Total amount<span class="pt-money"><span>${curSym()}</span><input type="number" id="csTotal" min="0" step="0.01" value="${n(cycle.total_amount || cycle.net_payable).toFixed(2)}"></span></label>
          <label class="pt-label" id="csPaidWrap" ${status === 'paid' ? '' : 'hidden'}>Paid on<input type="date" id="csPaidDate" value="${paidDate}"></label>
        </div>
        <p class="pt-hint">Saved discount stays at ${fmtCur(cycle.total_discount || 0)}. Changing the total recalculates the payable.</p>
      </div>`,
      footer: footer('Save cycle', `doEditCycle(${Number(cycleId)})`),
    });
  }

  async function doEditCycle(cycleId) {
    const v = (id) => document.getElementById(id)?.value || '';
    const status = v('csStatus');
    const body = {
      cycle_start: v('csStart'),
      cycle_end: v('csEnd'),
      due_date: v('csDue'),
      total_amount: n(v('csTotal')),
      status,
      paid_date: status === 'paid' ? v('csPaidDate') : null,
    };
    if (!body.cycle_start || !body.cycle_end || body.cycle_end < body.cycle_start) return popError('Check the cycle dates');
    if (status === 'paid' && !body.paid_date) return popError('Paid date is needed when the cycle is paid');
    busy(true, 'Saving…');
    const r = await api(`/api/cc/cycles/${cycleId}`, { method: 'PUT', body });
    if (r?.success) { closeModal(); toast('Cycle saved', 'success'); renderCcDetail(); }
    else { busy(false, 'Save cycle'); popError(r?.error || 'Could not save the cycle'); }
  }

  async function deleteFutureCycle(cycleId) {
    if (!await confirmDialog('Delete this future cycle and all its transactions?', { title: 'Delete cycle?', confirmText: 'Delete', icon: '🗑' })) return;
    const r = await api(`/api/cc/cycles/${cycleId}`, { method: 'DELETE' });
    if (r?.success) { toast('Cycle deleted', 'success'); renderCcDetail(); }
    else toast(r?.error || 'Could not delete the cycle', 'error');
  }

  // ---------- Repair ----------
  function showRepairCcCardModal(cardId) {
    const card = _findCcCardById(cardId) || detail?.card;
    _ccRepairState = { cardId, loading: false };
    ccPopup({
      title: 'Repair cycles',
      sub: card ? cardLabel(card) : '',
      mark: 'repair',
      body: `<div class="pt-form">
        <p>Rebuild cycle dates from bill day <b>${Number(card?.bill_gen_day || 1)}</b> and move each transaction into the cycle its date belongs to.</p>
        <div class="cc-notes">
          <span>${icon('check', 14)} Duplicate last and current cycles are cleaned up.</span>
          <span>${icon('check', 14)} Paid cycles and imported totals are kept.</span>
          <span>${icon('check', 14)} Empty future open cycles are removed.</span>
        </div>
        <div class="cc-status" id="ccRepairStatus" hidden></div>
      </div>`,
      footer: footer('Repair now', `runRepairCcCardCycles(${Number(cardId)})`, { cancel: 'Close' }),
    });
  }

  async function runRepairCcCardCycles(cardId) {
    const statusEl = document.getElementById('ccRepairStatus');
    _ccRepairState = { cardId, loading: true };
    busy(true, 'Repairing…');
    try {
      const res = await api(`/api/cc/cards/${cardId}/repair-cycles`, { method: 'POST', body: {} });
      if (!res?.success) throw new Error(res?.error || 'Repair failed');
      const current = res?.result?.current_cycle || null;
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.className = 'cc-status cc-ok';
        statusEl.innerHTML = `<b>Repair completed</b><span>${current?.cycle_start && current?.cycle_end ? `Current cycle is now ${dayMonYear(current.cycle_start)} – ${dayMonYear(current.cycle_end)}.` : 'Cycle repair finished.'}</span>`;
      }
      toast('Billing cycles repaired', 'success');
      // Refresh the page behind the pop-up; the pop-up stays open with the result.
      if (detail && _sameId(_ccSelectedCardId, cardId)) await renderCcDetail();
    } catch (err) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.className = 'cc-status cc-bad';
        statusEl.innerHTML = `<b>Repair failed</b><span>${escHtml(err.message || 'Could not repair billing cycles right now.')}</span>`;
      }
      popError(err.message || 'Could not repair billing cycles right now.');
    } finally {
      _ccRepairState = { cardId, loading: false };
      busy(false, 'Repair again');
    }
  }

  // ---------- Verify bill PDF ----------
  function billMatchBody() {
    const result = _ccBillMatchState?.result || null;
    const showUploader = !result || !!_ccBillMatchState?.showUploader;
    const cy = (_ccHistoryCycles || []).find((c) => _sameId(c.id, _ccBillMatchState?.cycleId)) || (detail?.cycle && _sameId(detail.cycle.id, _ccBillMatchState?.cycleId) ? detail.cycle : null);
    const period = cy ? `${dayMonYear(cy.cycle_start)} – ${dayMonYear(cy.cycle_end)}` : 'this cycle';
    const saved = result ? `<div class="cc-status cc-info"><b>Saved verification for this billing period</b><span>${result.saved_file_name ? `Last PDF: ${escHtml(result.saved_file_name)}` : 'This cycle already has a saved result.'}${result.saved_at ? ` · verified ${dayMonYear(result.saved_at)}` : ''}</span></div>` : '';
    return `<div class="pt-form">
      <p class="pt-hint">Upload the bill PDF for <b>${escHtml(period)}</b>. AI reads the statement and matches each line mainly by date and amount; merchant names may differ.</p>
      ${saved}
      ${showUploader ? `<label class="pt-drop${billFileName ? ' pt-on' : ''}">
          <span class="cc-pdf-badge">PDF</span>
          <strong id="ccBillFileName">${escHtml(billFileName || 'Choose the statement PDF')}</strong>
          <small>${billFileName ? 'Ready to verify' : result ? 'Pick a new PDF only to replace the saved result' : 'PDF statement from your bank'}</small>
          <input type="file" id="ccBillMatchFile" accept="application/pdf,.pdf" onchange="ccBillPicked(this)">
        </label>
        <label class="pt-label">PDF password (optional)<input type="password" id="ccBillMatchPassword" autocomplete="off" placeholder="Only if the PDF is protected" value="${escHtml(_ccBillMatchState?.password || '')}"></label>` : ''}
      <div id="ccBillMatchResult">${result ? renderCcBillMatchResult(result) : ''}</div>
    </div>`;
  }

  function billMatchFooter() {
    const result = _ccBillMatchState?.result || null;
    const showUploader = !result || !!_ccBillMatchState?.showUploader;
    const cycleId = Number(_ccBillMatchState?.cycleId || 0);
    if (!showUploader) return footer('Upload again', 'toggleCcBillMatchUploader(true)', { cancel: 'Close' });
    return footer(result ? 'Verify again' : 'Verify PDF', `runCcBillMatch(${cycleId})`, { cancel: result ? 'Keep saved' : 'Close' });
  }

  function refreshCcBillMatchModal() {
    const modal = document.getElementById('modalContent');
    const body = modal?.querySelector('.modal-body');
    if (body) body.innerHTML = billMatchBody();
    const fa = modal?.querySelector(':scope > .fa');
    if (fa) fa.innerHTML = billMatchFooter();
    if (fa && _ccBillMatchState?.result && _ccBillMatchState?.showUploader) {
      const keep = fa.querySelector('.btn-g');
      if (keep) keep.setAttribute('onclick', 'toggleCcBillMatchUploader(false)');
    }
  }

  function toggleCcBillMatchUploader(showUploader) {
    _ccBillMatchState = { ...(_ccBillMatchState || {}), showUploader: !!showUploader, loading: false };
    billFileName = '';
    refreshCcBillMatchModal();
  }

  function ccBillPicked(input) {
    billFileName = input?.files?.[0]?.name || '';
    const label = input.closest('.pt-drop');
    if (label) {
      label.classList.toggle('pt-on', !!billFileName);
      label.querySelector('strong').textContent = billFileName || 'Choose the statement PDF';
      label.querySelector('small').textContent = billFileName ? 'Ready to verify' : 'PDF statement from your bank';
    }
  }

  function showCcBillMatchModal(cycleId) {
    const cycle = (_ccHistoryCycles || []).find((c) => _sameId(c.id, cycleId)) || (detail?.cycle && _sameId(detail.cycle.id, cycleId) ? detail.cycle : null);
    _ccBillMatchState = { cycleId, result: cycle?.bill_match || null, loading: false, showUploader: !cycle?.bill_match, password: '', file: null };
    billFileName = '';
    const card = detail?.card;
    ccPopup({
      title: 'Verify bill PDF',
      sub: `${card?.card_name || 'Card'}${cycle ? ` · ${dayMon(cycle.cycle_start)} – ${dayMon(cycle.cycle_end)}` : ''}`,
      mark: 'spark',
      wide: !!cycle?.bill_match,
      body: billMatchBody(),
      footer: billMatchFooter(),
    });
    refreshCcBillMatchModal();
  }

  async function runCcBillMatch(cycleId) {
    const file = document.getElementById('ccBillMatchFile')?.files?.[0];
    const password = document.getElementById('ccBillMatchPassword')?.value || '';
    const resultBox = document.getElementById('ccBillMatchResult');
    if (!file) return popError('Choose the bill PDF first');
    const fd = new FormData();
    fd.append('file', file);
    if (password.trim()) fd.append('password', password.trim());
    _ccBillMatchState = { ..._ccBillMatchState, loading: true, password, file: { name: file.name } };
    busy(true, 'Checking…');
    if (resultBox) resultBox.innerHTML = '<p class="pt-hint">Reading the statement and matching it with your entries…</p>';
    try {
      const response = await fetch(`/api/cc/cycles/${cycleId}/bill-match`, { method: 'POST', body: fd });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.error) throw new Error(data?.error || `Bill verification failed (HTTP ${response.status})`);
      _ccBillMatchState = { cycleId, result: data, loading: false, showUploader: false, password: '', file: null };
      billFileName = '';
      const idx = (_ccHistoryCycles || []).findIndex((c) => _sameId(c.id, cycleId));
      if (idx >= 0) _ccHistoryCycles[idx] = { ..._ccHistoryCycles[idx], bill_match: data };
      if (detail?.cycle && _sameId(detail.cycle.id, cycleId)) detail.cycle = { ...detail.cycle, bill_match: data };
      document.getElementById('modalContent')?.classList.add('pt-pop-wide');
      refreshCcBillMatchModal();
      toast(`Bill checked: ${data?.summary?.matched_count || 0} matched`, 'success');
    } catch (err) {
      _ccBillMatchState = { ..._ccBillMatchState, loading: false };
      if (resultBox) resultBox.innerHTML = '';
      busy(false, 'Verify PDF');
      popError(err.message || 'Could not verify this PDF right now.');
    }
  }

  // ---------- Excel import ----------
  function showCcExcelImportModal(cycleId, cycleStart, cycleEnd, defaultDiscount) {
    const t = today();
    const defaultDate = cycleEnd < t ? cycleEnd : (cycleStart > t ? cycleStart : t);
    importState = { cycleId, sheets: [], preview: null };
    ccPopup({
      title: 'Import transactions',
      sub: `${detail?.card?.card_name || 'Card'} · ${dayMon(cycleStart)} – ${dayMon(cycleEnd)}`,
      mark: 'upload',
      body: `<div class="pt-form">
        <label class="pt-drop" id="ccXlsxDrop">
          ${icon('upload', 26)}
          <strong id="ccXlsxName">Choose an Excel file</strong>
          <small>.xlsx, .xls or .ods · into ${dayMon(cycleStart)} – ${dayMon(cycleEnd)}</small>
          <input type="file" id="ccXlsxFile" accept=".xlsx,.xls,.ods" onchange="ccXlsxPicked(this)">
        </label>
        <div class="pt-cols"><small>Columns we read</small><div class="pt-chips"><span>THING / Description</span><span>AMOUNT</span><span>Date (optional)</span></div></div>
        <div class="cc-three">
          <label class="pt-label">Password<input type="password" id="ccXlsxPass" placeholder="if any" autocomplete="new-password"></label>
          <label class="pt-label">Date for rows without one<input type="date" id="ccImportDate" value="${defaultDate}" onchange="ccResetImportPreview()"></label>
          <label class="pt-label">Discount %<input type="number" class="pt-mono" id="ccImportDisc" min="0" max="100" step="0.01" value="${n(defaultDiscount)}"></label>
        </div>
        <div id="ccXlsxSheetArea"></div>
        <div id="ccXlsxPreview" data-cycle-id="${Number(cycleId)}"></div>
      </div>`,
      footer: footer('Read file', 'loadCcExcelSheets()'),
    });
  }

  function ccXlsxPicked(input) {
    const name = input?.files?.[0]?.name || '';
    const drop = document.getElementById('ccXlsxDrop');
    if (drop) drop.classList.toggle('pt-on', !!name);
    const label = document.getElementById('ccXlsxName');
    if (label) label.textContent = name || 'Choose an Excel file';
    document.getElementById('ccXlsxSheetArea').innerHTML = '';
    ccResetImportPreview();
    const cta = document.getElementById('ccCta');
    if (cta) { cta.textContent = 'Read file'; cta.setAttribute('onclick', 'loadCcExcelSheets()'); cta.disabled = false; }
  }

  function ccResetImportPreview() {
    const el = document.getElementById('ccXlsxPreview');
    if (el) el.innerHTML = '';
    if (importState) importState.preview = null;
    const cta = document.getElementById('ccCta');
    if (cta && importState?.sheets?.length) { cta.textContent = 'Preview'; cta.setAttribute('onclick', 'previewCcExcelImport()'); }
  }

  async function loadCcExcelSheets() {
    const file = document.getElementById('ccXlsxFile')?.files?.[0];
    if (!file) return popError('Choose a file first');
    popError('');
    const password = document.getElementById('ccXlsxPass')?.value || '';
    const area = document.getElementById('ccXlsxSheetArea');
    area.innerHTML = '<p class="pt-hint">Reading file…</p>';
    const fd = new FormData();
    fd.append('file', file);
    if (password) fd.append('password', password);
    let data;
    try {
      const res = await fetch('/api/cc/import-excel/sheets', { method: 'POST', body: fd });
      const raw = await res.text();
      data = JSON.parse(raw);
      if (!res.ok && !data?.error) data = { error: `Server error ${res.status}` };
    } catch (e) {
      area.innerHTML = '';
      return popError(`Could not read the file: ${e.message}`);
    }
    if (data.error) { area.innerHTML = ''; return popError(data.error); }
    importState.sheets = data.sheets || [];
    area.innerHTML = `<div class="pt-field"><span class="pt-split"><span class="pt-label">Sheets</span><button type="button" class="pt-link" onclick="document.querySelectorAll('.cc-sheet').forEach(b=>b.setAttribute('aria-pressed','true'));ccResetImportPreview()">Select all</button></span>
      <div class="pt-chips">${importState.sheets.map((s, i) => `<button type="button" class="pt-chip pt-pill cc-sheet" data-sheet="${escHtml(s)}" aria-pressed="${i === 0}" onclick="this.setAttribute('aria-pressed',String(this.getAttribute('aria-pressed')!=='true'));ccResetImportPreview()">${escHtml(s)}</button>`).join('')}</div></div>`;
    const cta = document.getElementById('ccCta');
    if (cta) { cta.textContent = 'Preview'; cta.setAttribute('onclick', 'previewCcExcelImport()'); }
    if (importState.sheets.length === 1) previewCcExcelImport();
  }

  const getSelectedCcSheets = () => [...document.querySelectorAll('.cc-sheet[aria-pressed=true]')].map((b) => b.dataset.sheet);

  async function previewCcExcelImport() {
    const file = document.getElementById('ccXlsxFile')?.files?.[0];
    const sheets = getSelectedCcSheets();
    const password = document.getElementById('ccXlsxPass')?.value || '';
    const defaultTxnDate = document.getElementById('ccImportDate')?.value || '';
    if (!file) return popError('Choose a file first');
    if (!defaultTxnDate) return popError('Pick a date for rows without one');
    if (!sheets.length) return popError('Select at least one sheet');
    popError('');
    const box = document.getElementById('ccXlsxPreview');
    box.innerHTML = '<p class="pt-hint">Loading preview…</p>';
    const fd = new FormData();
    fd.append('file', file);
    fd.append('sheets', JSON.stringify(sheets));
    fd.append('default_txn_date', defaultTxnDate);
    if (password) fd.append('password', password);
    const data = await fetch('/api/cc/import-excel/preview', { method: 'POST', body: fd }).then((r) => r.json()).catch((e) => ({ error: e.message }));
    if (data.error) { box.innerHTML = ''; return popError(data.error); }
    if (!data.count) { box.innerHTML = ''; return popError(`No valid rows found (${data.skipped || 0} skipped)`); }
    importState.preview = data;
    box.innerHTML = `<div class="cc-prev">
      <p><b>${data.count}</b> rows ready <span class="pt-soft">(${data.skipped || 0} skipped)</span></p>
      <div class="cc-prev-list">${(data.preview || []).map((r) => `<div class="cc-hrow"><span>${dayMon(r.txn_date)}</span><span class="cc-desc">${escHtml(r.description)}</span><b class="pt-mono">${fmtCur(r.amount)}</b><span></span></div>`).join('')}</div>
    </div>`;
    const cta = document.getElementById('ccCta');
    if (cta) { cta.textContent = `Import ${data.count} row${data.count === 1 ? '' : 's'}`; cta.setAttribute('onclick', `doCcExcelImport(${Number(importState.cycleId)})`); }
  }

  async function doCcExcelImport(cycleId) {
    const file = document.getElementById('ccXlsxFile')?.files?.[0];
    const sheets = getSelectedCcSheets();
    if (!file || !cycleId || !sheets.length) return popError('Choose a file and at least one sheet');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('sheets', JSON.stringify(sheets));
    fd.append('cycle_id', String(cycleId));
    fd.append('default_txn_date', document.getElementById('ccImportDate')?.value || '');
    fd.append('discount_pct', document.getElementById('ccImportDisc')?.value || '0');
    const password = document.getElementById('ccXlsxPass')?.value || '';
    if (password) fd.append('password', password);
    busy(true, 'Importing…');
    const data = await fetch('/api/cc/import-excel', { method: 'POST', body: fd }).then((r) => r.json()).catch((e) => ({ error: e.message }));
    if (data.success) {
      closeModal();
      toast(`Imported ${data.imported} transaction${data.imported === 1 ? '' : 's'}`, 'success');
      renderCcDetail();
    } else {
      busy(false, 'Import');
      popError(`Import failed: ${data.error || 'unknown error'}`);
    }
  }

  // ---------- Import historical bill totals ----------
  function historyRowsHtml(cardId, year) {
    const card = _findCcCardById(cardId) || detail?.card || {};
    return MONTH.map((name, i) => {
      const paid = new Date(year, i, (Number(card.bill_gen_day) || 1) + (Number(card.due_days) || 20));
      const paidStr = `${paid.getFullYear()}-${String(paid.getMonth() + 1).padStart(2, '0')}-${String(paid.getDate()).padStart(2, '0')}`;
      return `<div class="cc-ih-row"><b>${MON[i]}</b>
        <span class="pt-money"><span>${curSym()}</span><input type="number" id="ihAmt_${i + 1}" min="0" step="0.01" placeholder="0.00" aria-label="${name} bill total"></span>
        <input type="date" id="ihDate_${i + 1}" value="${paidStr}" aria-label="${name} paid on"></div>`;
    }).join('');
  }

  function ccPickHistoryYear(cardId, year) {
    document.querySelectorAll('#ihYears button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.year) === year)));
    const rows = document.getElementById('ihRows');
    rows.dataset.year = String(year);
    rows.innerHTML = historyRowsHtml(cardId, year);
  }

  function showImportHistoryModal(cardId) {
    const card = _findCcCardById(cardId) || detail?.card;
    if (!card) return;
    const now = new Date().getFullYear();
    const years = [];
    for (let y = now - 5; y <= now; y += 1) years.push(y);
    const pick = now - 1;
    ccPopup({
      title: 'Import historical cycles',
      sub: `${card.card_name} · add older bill totals`,
      mark: 'history',
      wide: true,
      body: `<div class="pt-form">
        <p class="pt-hint">Enter the bill total for each month from your old statements. Leave a month blank to skip it. Months that already have a cycle are skipped.</p>
        <div class="cc-years" id="ihYears">${years.map((y) => `<button type="button" data-year="${y}" aria-pressed="${y === pick}" onclick="ccPickHistoryYear(${Number(cardId)},${y})">${y}</button>`).join('')}</div>
        <div class="cc-ih-head"><span>Month</span><span>Bill total</span><span>Paid on</span></div>
        <div class="cc-ih" id="ihRows" data-year="${pick}">${historyRowsHtml(cardId, pick)}</div>
      </div>`,
      footer: footer('Import', `doImportHistory(${Number(cardId)})`),
    });
  }

  async function doImportHistory(cardId) {
    const year = Number(document.getElementById('ihRows')?.dataset.year);
    if (!year) return popError('Pick a year');
    const rows = [];
    for (let m = 1; m <= 12; m += 1) {
      const amt = parseFloat(document.getElementById(`ihAmt_${m}`)?.value);
      if (!amt || amt <= 0) continue;
      rows.push({ year, month: m, amount: amt, paid_date: document.getElementById(`ihDate_${m}`)?.value || null });
    }
    if (!rows.length) return popError('Enter at least one month’s total');
    busy(true, 'Importing…');
    const r = await api('/api/cc/cycles/import', { method: 'POST', body: { card_id: cardId, rows } });
    if (r?.success) {
      closeModal();
      toast(r.imported > 0 ? `Imported ${r.imported} billing cycle${r.imported === 1 ? '' : 's'}` : 'Nothing new imported: those months already exist', r.imported > 0 ? 'success' : 'info');
      _ccView = 'history';
      renderCcDetail();
    } else {
      busy(false, 'Import');
      popError(r?.error || 'Import failed');
    }
  }

  Object.assign(window, {
    loadCreditCards,
    renderCcList,
    openCcDetail,
    renderCcDetail,
    ccSwitchView,
    ccToggleCycle,
    ccPickYear,
    showCcCardModal,
    ccRefreshCardDraft: refreshCardDraft,
    saveCcCard,
    deleteCcCard,
    showCcTxnModal,
    ccRefreshTxnDraft: refreshTxnDraft,
    saveCcTxn,
    deleteCcTxn,
    showCloseCycleModal,
    ccRefreshCloseDraft: refreshCloseDraft,
    ccSetPaid,
    doCloseCycle,
    showEditCycleModal,
    ccPickStatus,
    doEditCycle,
    deleteFutureCycle,
    showRepairCcCardModal,
    runRepairCcCardCycles,
    showCcBillMatchModal,
    refreshCcBillMatchModal,
    toggleCcBillMatchUploader,
    ccBillPicked,
    runCcBillMatch,
    showCcExcelImportModal,
    ccXlsxPicked,
    ccResetImportPreview,
    loadCcExcelSheets,
    previewCcExcelImport,
    doCcExcelImport,
    showImportHistoryModal,
    ccPickHistoryYear,
    doImportHistory,
  });
})();
