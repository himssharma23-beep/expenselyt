// Monthly Planner page (tab "planner"): hero with month nav and stats, bank cards, a "dues by day" strip,
// the "To pay" and "Paid" lists, and the add / edit / pay / delete pop-ups.
// Loaded before app.js. The shared state (_plannerMonth, _todayMonth, _previewDataCache, _previewBankBalances,
// _bankAccounts) lives in app.js; the view-only state (picked day, type filter, open sections) lives here.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONFULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const TYPE_LABEL = { recurring: 'Recurring', emi: 'EMI', tracker: 'Daily tracker', onetime: 'One-time', card: 'Card bill' };
  const SEGS = [['all', 'All'], ['emi', 'EMIs'], ['card', 'Cards'], ['recurring', 'Recurring'], ['other', 'Other']];
  const QUICK = ['Rent', 'Electricity', 'Netflix', 'Mobile recharge', 'Maid', 'Insurance'];

  const iso = v => String(v || '').slice(0, 10);
  const num = v => Number(v) || 0;
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const money = n => (typeof fmtCur === 'function' ? fmtCur(n) : '₹' + r2(n).toLocaleString('en-IN'));
  const cur0 = n => money(r2(n)).replace(/[.,]00(?=\D*$)/, '');
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const dayMon = v => { const d = iso(v); return d ? Number(d.slice(8, 10)) + ' ' + MON3[Number(d.slice(5, 7)) - 1] : ''; };
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const monthName = ym => (/^\d{4}-\d{2}$/.test(ym || '') ? MONFULL[Number(ym.slice(5, 7)) - 1] : '');
  const monthShort = ym => (/^\d{4}-\d{2}$/.test(ym || '') ? MON3[Number(ym.slice(5, 7)) - 1] : '');
  const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const daysIn = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const bankName = a => (a ? a.bank_name + (a.account_name ? ' · ' + a.account_name : '') : '');

  // View-only state.
  const view = { month: '', day: 0, type: 'all', paidOpen: true, skippedOpen: false, raw: null, preview: false, bankDraft: {} };

  // ── model ────────────────────────────────────────────────────────────────
  function payType(p) {
    if (p.daily_tracker_id) return 'tracker';
    if (p.default_payment_id || p.recurring_entry_id) return 'recurring';
    return 'onetime';
  }

  function fromPayment(p) {
    const amount = num(p.amount), paid = num(p.paid_amount);
    return {
      key: 'p' + p.id, kind: 'pay', id: p.id, name: p.name || 'Payment', type: payType(p),
      amount, paid, left: Math.max(0, r2(amount - paid)), done: p.status === 'paid',
      due: iso(p.due_date), paidDate: iso(p.paid_date), bankId: p.bank_account_id ? Number(p.bank_account_id) : null,
      carried: p.is_carry_forward ? (p.carry_forward_from || '') : '', estimated: false, tbd: false, raw: p,
    };
  }

  function fromEmi(i) {
    const amount = num(i.emi_amount), paid = num(i.paid_amount);
    return {
      key: 'e' + i.id, kind: 'emi', id: i.id, name: i.emi_name || 'EMI', inst: i.installment_no, type: 'emi',
      amount, paid, left: Math.max(0, r2(amount - paid)), done: amount > 0 && paid >= amount * 0.999,
      due: iso(i.due_date), paidDate: iso(i.paid_date), bankId: i.bank_account_id ? Number(i.bank_account_id) : null,
      carried: i.is_carry_forward ? (i.carry_forward_from || '') : '', estimated: false, tbd: false, raw: i,
    };
  }

  function fromCard(c) {
    const amount = num(c.net_payable), paid = num(c.paid_amount);
    return {
      key: 'c' + c.id, kind: 'card', id: c.id, name: (c.card_name || 'Card') + (c.last4 ? ' ··' + c.last4 : ''), type: 'card',
      amount, paid, left: Math.max(0, r2(amount - paid)), done: c.status === 'paid',
      due: iso(c.due_date), paidDate: iso(c.paid_date), bankId: null,
      carried: c.is_carry_forward ? (c.carry_forward_from || '') : '', estimated: !!c.is_projected, tbd: !!c.is_projected && amount <= 0, raw: c,
    };
  }

  // raw: the API response (monthly or preview). overrides: {bankId: simulated balance} (preview only).
  function buildModel(raw, preview, month, overrides) {
    raw = raw || {};
    overrides = overrides || {};
    let items;
    if (preview) {
      items = [
        ...(raw.carryForwardPayments || []).map(fromPayment),
        ...(raw.projectedDefaults || []).map(fromPayment),
        ...(raw.carryForwardEmiDues || []).map(fromEmi),
        ...(raw.emiDues || []).map(fromEmi),
        ...(raw.carryForwardCcDues || []).map(fromCard),
        ...(raw.projectedCcDues || []).map(fromCard),
      ].filter(i => !i.done);
    } else {
      items = [
        ...(raw.payments || []).map(fromPayment),
        ...(raw.emiDues || []).map(fromEmi),
        ...(raw.ccDues || []).map(fromCard),
      ];
    }
    items.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || String(a.name).localeCompare(String(b.name)));

    const accounts = (raw.accounts || []).map(a => {
      const actual = num(a.balance);
      const sim = preview && overrides[a.id] !== undefined ? num(overrides[a.id]) : actual;
      return { ...a, id: Number(a.id), actual, balance: sim, added: r2(sim - actual), min: num(a.min_balance), spend: r2(sim - num(a.min_balance)) };
    });
    const defaultBank = accounts.find(a => a.is_default) || null;
    const known = new Set(accounts.map(a => a.id));
    const bankOf = i => (i.bankId && known.has(i.bankId) ? i.bankId : (defaultBank ? defaultBank.id : null));

    const unpaid = items.filter(i => !i.done);
    const sum = (list, f) => r2(list.reduce((s, i) => s + f(i), 0));
    const totalDue = sum(items, i => i.amount);
    const paid = sum(items, i => i.paid);
    const remaining = sum(unpaid, i => i.left);
    const carried = sum(items.filter(i => i.carried), i => i.left);
    const noBank = sum(unpaid.filter(i => !(i.bankId && known.has(i.bankId))), i => i.left);
    const balance = r2(accounts.reduce((s, a) => s + a.balance, 0));
    const spendable = r2(accounts.reduce((s, a) => s + a.spend, 0));
    const dues = preview ? totalDue : remaining;
    const after = r2(spendable - dues);

    const banks = accounts.map(a => {
      const d = sum(unpaid.filter(i => bankOf(i) === a.id), i => i.left);
      return { ...a, dues: d, surplus: r2(a.spend - d) };
    });

    const n = daysIn(month);
    const days = [];
    for (let d = 1; d <= n; d++) days.push({ day: d, count: 0, unpaid: 0 });
    items.forEach(i => {
      if (!i.due || i.due.slice(0, 7) !== month) return;
      const slot = days[Number(i.due.slice(8, 10)) - 1];
      if (!slot) return;
      slot.count++;
      if (!i.done) slot.unpaid++;
    });

    return { items, unpaid, accounts: banks, defaultBank, totalDue, paid, remaining, carried, noBank, balance, spendable, dues, after, days, preview, month };
  }

  function matchType(i, t) {
    if (t === 'all') return true;
    if (t === 'other') return i.type === 'tracker' || i.type === 'onetime';
    return i.type === t;
  }
  function inDay(i, d) { return !d || (i.due && Number(i.due.slice(8, 10)) === d && i.due.slice(0, 7) === view.month); }

  // ── render ───────────────────────────────────────────────────────────────
  async function renderPlanner() {
    const maxMonth = shiftMonth(_todayMonth, 1);
    if (_plannerMonth < _todayMonth) _plannerMonth = _todayMonth;
    if (_plannerMonth > maxMonth) _plannerMonth = maxMonth;
    if (view.month !== _plannerMonth) { view.day = 0; view.bankDraft = {}; }
    view.month = _plannerMonth;
    view.preview = _plannerMonth > _todayMonth;
    try {
      if (view.preview) {
        if (!_previewDataCache) _previewDataCache = await api(`/api/planner/preview?month=${_plannerMonth}`);
        view.raw = _previewDataCache || {};
      } else {
        const [data, banks] = await Promise.all([api(`/api/planner/monthly?month=${_plannerMonth}`), api('/api/banks')]);
        view.raw = { ...(data || {}), accounts: banks?.accounts || [] };
      }
    } catch (err) {
      view.raw = view.raw || {};
      if (typeof toast === 'function') toast(err?.message || 'Could not load the planner', 'error');
    }
    _bankAccounts = view.raw.accounts || [];
    paint();
  }

  function model() { return buildModel(view.raw, view.preview, view.month, _previewBankBalances); }

  function paint() {
    const main = document.getElementById('main');
    if (!main) return;
    const m = model();
    main.innerHTML = `<div class="tab-content"><div class="emt-page pln-page${m.preview ? ' is-preview' : ''}" id="plnPage">
      ${heroHtml(m)}
      ${noteHtml(m)}
      ${m.accounts.length ? banksHtml(m) : ''}
      ${stripHtml(m)}
      ${listsHtml(m)}
    </div></div>`;
    bindPage();
  }

  function heroHtml(m) {
    const canPrev = view.month > _todayMonth;
    const canNext = view.month < shiftMonth(_todayMonth, 1);
    const [y] = view.month.split('-');
    const toGo = m.unpaid.length;
    const sub = `${m.items.length} payment${m.items.length === 1 ? '' : 's'} · ${toGo} to go`;
    const short = m.after < 0;
    const big = `<div class="pln-big${short ? ' is-short' : ''}">
        <span>${m.preview ? (short ? 'Projected shortfall — you need' : 'After all projected dues') : (short ? 'Shortfall — you need' : 'After paying all dues')}</span>
        <b class="emt-mono">${cur0(Math.abs(m.after))}</b>
        <small>Spendable ${cur0(m.spendable)} − dues ${cur0(m.dues)}</small>
      </div>`;
    const stat = (label, value, small, cls) => `<div class="emt-stat${cls ? ' ' + cls : ''}"><span>${label}</span><b class="emt-mono">${value}</b>${small ? `<small>${small}</small>` : ''}</div>`;
    const kpis = m.preview
      ? [stat('PROJECTED DUE', cur0(m.totalDue), `${m.items.length} item${m.items.length === 1 ? '' : 's'}`),
        stat('CARRIED IN', cur0(m.carried), m.carried ? `unpaid from ${monthShort(shiftMonth(view.month, -1))}` : 'nothing carried'),
        stat('BANK BALANCE', cur0(m.balance), m.accounts.some(a => a.added) ? 'incl. simulation' : `${m.accounts.length} bank${m.accounts.length === 1 ? '' : 's'}`),
        stat('SPENDABLE', cur0(m.spendable), 'above minimum balance')]
      : [stat('DUE THIS MONTH', cur0(m.totalDue), `${m.items.length} item${m.items.length === 1 ? '' : 's'}`),
        stat('ALREADY PAID', cur0(m.paid), `${m.items.length - toGo} done`),
        stat('REMAINING', cur0(m.remaining), m.noBank ? `${cur0(m.noBank)} has no bank set` : 'all have a bank', m.remaining ? 'is-amber' : ''),
        stat('BANK SPENDABLE', cur0(m.spendable), 'above minimum balance')];
    return `<section class="emt-hero pln-hero">
      <div class="emt-hero-top">
        <div class="pln-nav">
          <button class="pln-navbtn" data-act="prev" ${canPrev ? '' : 'disabled'} aria-label="Previous month">‹</button>
          <div class="emt-hero-title">
            <h1>${monthName(view.month)} ${y}${m.preview ? ' <em class="pln-badge">PREVIEW</em>' : ''}</h1>
            <span>${sub}</span>
          </div>
          <button class="pln-navbtn" data-act="next" ${canNext ? '' : 'disabled'} aria-label="Next month">›</button>
        </div>
        <div class="emt-hero-actions">
          <button class="emt-hbtn" data-act="pdf">PDF</button>
          <button class="emt-hbtn is-main" data-act="add">+ Payment</button>
        </div>
      </div>
      <div class="pln-stats">${big}<div class="pln-kpis">${kpis.join('')}</div></div>
    </section>`;
  }

  function noteHtml(m) {
    if (m.preview) {
      const sim = m.accounts.some(a => a.added);
      return `<div class="pln-preview-note">
        <div><b>Preview of ${monthName(view.month)}</b> — projected from your recurring payments, active EMIs and estimated card bills (from the latest cycle).${m.carried ? ` Unpaid dues from ${monthName(shiftMonth(view.month, -1))} are carried in.` : ''} Add money to a bank below to see how it changes; nothing is saved.</div>
        ${sim ? '<button class="pln-link" data-act="reset-sim">Reset simulation</button>' : ''}
      </div>`;
    }
    const pct = m.totalDue > 0 ? Math.min(100, Math.round((m.paid / m.totalDue) * 100)) : 0;
    return `<div class="pln-progress">
      <div class="pln-progress-top"><span><b class="emt-mono">${cur0(m.paid)}</b> paid of <b class="emt-mono">${cur0(m.totalDue)}</b></span><span>${pct}%</span></div>
      <div class="emt-track"><div style="width:${pct}%"></div></div>
      ${m.remaining > 0 ? `<div class="pln-carry">Carries into ${monthName(shiftMonth(view.month, 1))} if unpaid · <b class="emt-mono">${cur0(m.remaining)}</b></div>` : ''}
    </div>`;
  }

  function banksHtml(m) {
    const cards = m.accounts.map(a => {
      const short = a.surplus < 0;
      const base = Math.max(a.spend, a.dues, 0);
      const duePct = base > 0 ? Math.min(100, (a.dues / base) * 100) : 0;
      const draft = view.bankDraft[a.id] || '';
      return `<div class="pln-bank${short ? ' is-short' : ''}">
        <div class="pln-bank-top">
          <span class="pln-bank-name" title="${esc(bankName(a))}">${esc(a.bank_name || 'Bank')}${a.account_name ? `<small> · ${esc(a.account_name)}</small>` : ''}</span>
          ${a.is_default ? '<em class="pln-default">DEFAULT</em>' : ''}
          <b class="pln-bank-res emt-mono">${short ? 'short ' + cur0(-a.surplus) : '+' + cur0(a.surplus)}</b>
        </div>
        <div class="pln-split"><i class="is-dues" style="width:${duePct}%"></i><i class="is-free" style="width:${100 - duePct}%"></i></div>
        <div class="pln-bank-line">Spend <b class="emt-mono">${cur0(a.spend)}</b> · Dues <b class="emt-mono">${cur0(a.dues)}</b> · bal <span class="emt-mono">${cur0(a.balance)}</span></div>
        ${m.preview ? `<div class="pln-sim">
          <label><span>+ add ₹</span><input type="number" inputmode="decimal" step="0.01" data-sim="${a.id}" value="${esc(draft)}" placeholder="0"></label>
          <button class="pln-mini" data-act="sim-apply" data-bank="${a.id}">Apply</button>
          ${a.added ? `<em class="pln-added">${a.added > 0 ? '+' : '−'}${cur0(Math.abs(a.added))} added</em>` : ''}
        </div>` : ''}
      </div>`;
    });
    return `<div class="pln-banks">${cards.join('')}</div>`;
  }

  function stripHtml(m) {
    const t = today();
    const todayDay = t.slice(0, 7) === view.month ? Number(t.slice(8, 10)) : 0;
    const btns = m.days.map(d => {
      const dot = d.count ? `<i class="${d.unpaid ? 'is-due' : 'is-done'}"></i>` : '<i></i>';
      const cls = ['pln-day', d.day === view.day ? 'is-on' : '', d.day === todayDay ? 'is-today' : '', d.count ? 'has' : ''].filter(Boolean).join(' ');
      return `<button class="${cls}" data-act="day" data-day="${d.day}" title="${d.count ? `${d.count} due on ${d.day} ${monthShort(view.month)}` : ''}"><span>${d.day}</span>${dot}</button>`;
    }).join('');
    const counts = {};
    SEGS.forEach(([k]) => { counts[k] = m.items.filter(i => inDay(i, view.day) && matchType(i, k)).length; });
    const segs = SEGS.map(([k, label]) => `<button class="emt-seg${view.type === k ? ' is-on' : ''}" data-act="type" data-type="${k}">${label} <span>${counts[k]}</span></button>`).join('');
    return `<section class="pln-strip">
      <div class="pln-strip-top">
        <b>Dues by day</b>
        ${view.day ? `<button class="pln-link" data-act="day" data-day="0">Whole month</button>` : '<span class="pln-strip-hint">Tap a day to filter</span>'}
        <div class="emt-segs pln-segs">${segs}</div>
      </div>
      <div class="pln-days">${btns}</div>
    </section>`;
  }

  function subLine(i, m) {
    const t = today();
    const parts = [];
    if (i.done) {
      parts.push(`Paid${i.paidDate ? ' ' + dayMon(i.paidDate) : ''}`);
    } else if (m.preview) {
      parts.push(i.carried ? `Was due ${dayMon(i.due)}` : `Due ${dayMon(i.due)}`);
      if (i.tbd) parts.push('amount known after the bill');
    } else if (i.due && i.due < t) {
      parts.push(`<span class="is-late">Overdue since ${dayMon(i.due)}</span>`);
    } else if (i.due === t) {
      parts.push('<span class="is-soon">Due today</span>');
    } else if (i.due) {
      parts.push(`Due ${dayMon(i.due)} · pay ahead`);
    }
    if (!i.done && i.paid > 0) parts.push(`${cur0(i.paid)} of ${cur0(i.amount)} paid`);
    if (i.kind === 'card' && !m.preview && i.raw.txn_count) parts.push(`${i.raw.txn_count} txn${i.raw.txn_count > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }

  function rowHtml(i, m) {
    const bank = i.bankId ? m.accounts.find(a => a.id === i.bankId) : null;
    const due = i.due || '';
    const late = !i.done && !m.preview && due && due < today();
    const pills = [`<em class="pln-pill is-${i.type}">${TYPE_LABEL[i.type].toUpperCase()}</em>`];
    if (bank) pills.push(`<em class="pln-chip">${esc(bank.bank_name)}</em>`);
    // No bank on the payment: it is counted against the default bank, so say so.
    else if (!i.done && m.defaultBank) pills.push(`<em class="pln-chip" title="No bank set: counted against your default bank">${esc(m.defaultBank.bank_name)} · default</em>`);
    if (i.carried) pills.push(`<em class="pln-pill is-carry">CARRIED FROM ${monthShort(i.carried).toUpperCase()}</em>`);
    if (i.estimated) pills.push('<em class="pln-pill is-est">ESTIMATED</em>');
    const amt = i.done ? i.paid : (i.paid > 0 ? i.left : i.amount);
    const editable = !m.preview;
    const check = m.preview
      ? '<span class="pln-check is-off" aria-hidden="true"></span>'
      : i.done
        ? `<button class="pln-check is-done" data-act="undo" data-key="${i.key}" title="Mark unpaid" aria-label="Mark ${esc(i.name)} unpaid">✓</button>`
        : `<button class="pln-check${i.paid > 0 ? ' is-part' : ''}" data-act="pay" data-key="${i.key}" title="Pay" aria-label="Pay ${esc(i.name)}"></button>`;
    let acts = '';
    if (editable) {
      const editAct = i.kind === 'pay' ? 'edit' : 'view';
      const editLabel = i.kind === 'pay' ? 'Edit' : 'View';
      acts = `<div class="pln-acts">
        ${i.done ? (i.kind !== 'card' ? `<button class="pln-mini is-ghost" data-act="undo" data-key="${i.key}">Undo</button>` : '') : `<button class="pln-mini" data-act="pay" data-key="${i.key}">Pay</button>`}
        <button class="pln-ico" data-act="${editAct}" data-key="${i.key}" title="${editLabel}" aria-label="${editLabel} ${esc(i.name)}">${i.kind === 'pay' ? '✎' : '›'}</button>
      </div>`;
    }
    return `<div class="pln-row is-${i.type}${i.done ? ' is-paid' : ''}${late ? ' is-late' : ''}">
      ${check}
      <div class="pln-date"><b>${due ? due.slice(8, 10) : '--'}</b><span>${due ? MON3[Number(due.slice(5, 7)) - 1].toUpperCase() : ''}</span></div>
      <div class="pln-main"${editable ? ` data-act="${i.kind === 'pay' ? 'edit' : 'view'}" data-key="${i.key}" role="button" tabindex="0"` : ''}>
        <div class="pln-name-row"><span class="pln-name">${esc(i.name)}${i.inst ? `<small> · #${esc(i.inst)}</small>` : ''}</span>${pills.join('')}</div>
        <div class="pln-sub">${subLine(i, m)}</div>
      </div>
      <div class="pln-amt emt-mono${i.done ? ' is-paid' : ''}">${i.tbd ? 'TBD' : cur0(amt)}</div>
      ${acts}
    </div>`;
  }

  function listsHtml(m) {
    const shown = m.items.filter(i => inDay(i, view.day) && matchType(i, view.type));
    const toPay = shown.filter(i => !i.done);
    const paid = shown.filter(i => i.done).sort((a, b) => (b.paidDate || '').localeCompare(a.paidDate || ''));
    const filtered = view.day || view.type !== 'all';
    const empty = m.items.length
      ? (filtered ? 'Nothing due for this filter.' : (m.preview ? 'No projected payments.' : 'All paid for this month.'))
      : (m.preview ? 'No projected payments for this month.' : 'No payments yet. Add rent, bills or subscriptions with “+ Payment”.');
    const head = m.preview ? 'Projected payments' : 'To pay';
    let html = `<section class="pln-list is-topay${m.preview ? ' is-preview' : ''}">
      <div class="pln-list-head"><b>${head}</b><span>${toPay.length} · <span class="emt-mono">${cur0(toPay.reduce((s, i) => s + (i.paid > 0 ? i.left : i.amount), 0))}</span></span></div>
      ${toPay.length ? toPay.map(i => rowHtml(i, m)).join('') : `<div class="pln-empty">${empty}</div>`}
    </section>`;
    if (!m.preview && paid.length) {
      html += `<section class="pln-list is-paid">
        <div class="pln-list-head"><b>Paid</b><span>${paid.length} · <span class="emt-mono">${cur0(paid.reduce((s, i) => s + i.paid, 0))}</span></span>
          <button class="pln-link" data-act="toggle-paid">${view.paidOpen ? '▾ hide' : '▸ show'}</button></div>
        ${view.paidOpen ? paid.map(i => rowHtml(i, m)).join('') : ''}
      </section>`;
    }
    const skipped = (!m.preview && view.raw.skipped) || [];
    if (skipped.length) {
      html += `<section class="pln-list is-skipped">
        <div class="pln-list-head"><b>Skipped this month</b><span>${skipped.length}</span>
          <button class="pln-link" data-act="toggle-skipped">${view.skippedOpen ? '▾ hide' : '▸ show'}</button></div>
        ${view.skippedOpen ? skipped.map(p => `<div class="pln-row is-skip">
          <div class="pln-main"><div class="pln-name-row"><span class="pln-name">${esc(p.name)}</span></div><div class="pln-sub">Removed for ${monthName(view.month)} only</div></div>
          <div class="pln-amt emt-mono">${cur0(p.amount)}</div>
          <div class="pln-acts is-shown">
            <button class="pln-mini is-ghost" data-act="restore" data-id="${Number(p.id)}">Re-add</button>
            <button class="pln-mini is-danger" data-act="hard-delete" data-id="${Number(p.id)}">Delete</button>
          </div>
        </div>`).join('') : ''}
      </section>`;
    }
    return html;
  }

  // ── events ───────────────────────────────────────────────────────────────
  function bindPage() {
    const page = document.getElementById('plnPage');
    if (!page) return;
    page.addEventListener('click', onClick);
    page.addEventListener('input', e => {
      const id = e.target?.dataset?.sim;
      if (id) view.bankDraft[id] = e.target.value;
    });
    page.addEventListener('keydown', e => {
      const id = e.target?.dataset?.sim;
      if (id && e.key === 'Enter') { e.preventDefault(); applySim(Number(id)); return; }
      if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('role') === 'button') { e.preventDefault(); onClick(e); }
    });
  }

  function findItem(key) { return model().items.find(i => i.key === key) || null; }

  function onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const key = btn.dataset.key;
    switch (act) {
      case 'prev': case 'next':
        _plannerMonth = shiftMonth(view.month, act === 'prev' ? -1 : 1);
        _previewBankBalances = {};
        _previewDataCache = null;
        renderPlanner();
        break;
      case 'pdf': if (typeof downloadPlannerPdf === 'function') downloadPlannerPdf(); break;
      case 'add': openEdit(null); break;
      case 'day': { const d = Number(btn.dataset.day) || 0; view.day = d === view.day ? 0 : d; paint(); break; }
      case 'type': view.type = btn.dataset.type || 'all'; paint(); break;
      case 'toggle-paid': view.paidOpen = !view.paidOpen; paint(); break;
      case 'toggle-skipped': view.skippedOpen = !view.skippedOpen; paint(); break;
      case 'reset-sim': _previewBankBalances = {}; view.bankDraft = {}; paint(); break;
      case 'sim-apply': applySim(Number(btn.dataset.bank)); break;
      case 'pay': { const i = findItem(key); if (i) openPay(i); break; }
      case 'undo': { const i = findItem(key); if (i) undoPay(i); break; }
      case 'edit': { const i = findItem(key); if (i) openEdit(i); break; }
      case 'view': { const i = findItem(key); if (i) openView(i); break; }
      case 'restore': restore(Number(btn.dataset.id)); break;
      case 'hard-delete': hardDelete(Number(btn.dataset.id)); break;
      default: break;
    }
  }

  function applySim(bankId) {
    const raw = view.bankDraft[bankId];
    const add = parseFloat(raw);
    const acct = (view.raw.accounts || []).find(a => Number(a.id) === bankId);
    if (!acct) return;
    if (!Number.isFinite(add) || add === 0) { delete _previewBankBalances[bankId]; }
    else {
      const prev = _previewBankBalances[bankId] !== undefined ? num(_previewBankBalances[bankId]) : num(acct.balance);
      _previewBankBalances[bankId] = r2(prev + add);
    }
    view.bankDraft[bankId] = '';
    paint();
  }

  async function afterChange(message) {
    if (typeof closeModal === 'function') closeModal();
    if (message && typeof toast === 'function') toast(message, 'success');
    _previewDataCache = null;
    await renderPlanner();
  }

  function fail(r) { if (typeof toast === 'function') toast(r?.error || 'Something went wrong', 'error'); }

  // Planner pop-ups use the compact .pln-modal layout (see planner.css).
  function openPlnModal(title, html) {
    root.__modalClassName = 'pln-modal';
    openModal(title, html);
  }

  // ── pay ──────────────────────────────────────────────────────────────────
  function openPay(item) {
    const m = model();
    const accounts = m.accounts;
    const pre = (item.bankId && accounts.find(a => a.id === item.bankId)) || m.defaultBank || accounts[0] || null;
    const amount = item.paid > 0 ? item.left : (item.left || item.amount);
    const what = item.kind === 'card' ? 'Card bill' : item.kind === 'emi' ? `EMI · instalment #${esc(item.inst)}` : TYPE_LABEL[item.type];
    const chips = accounts.map(a => `<button type="button" class="pln-bchip${pre && pre.id === a.id ? ' is-on' : ''}" data-bank="${a.id}">
        <b>${esc(a.bank_name)}${a.account_name ? `<small> · ${esc(a.account_name)}</small>` : ''}</b>
        <span>spendable <span class="emt-mono">${cur0(a.spend)}</span></span>
        <span class="pln-after" data-after="${a.id}"></span>
      </button>`).join('');
    openPlnModal(`Pay · ${esc(item.name)}`, `
      <div class="emt-pay-sub">${what}${item.due ? ` · due ${dayMon(item.due)}` : ''}${item.paid > 0 ? ` · ${cur0(item.paid)} already paid` : ''}</div>
      <label class="pln-amtbox"><span>Amount</span><input type="number" inputmode="decimal" step="0.01" id="plnPayAmt" value="${r2(amount)}"></label>
      <div class="fg">
        <label class="fl">Paid on<input class="fi" type="date" id="plnPayDate" value="${today()}"></label>
        ${item.kind === 'emi' ? '<label class="fl">Note<input class="fi" id="plnPayNote" maxlength="240" placeholder="optional"></label>' : ''}
      </div>
      ${accounts.length ? `<div class="pln-flabel">Deduct from</div><div class="pln-bchips" id="plnPayBanks">${chips}</div>` : '<div class="pln-hint">No bank account added, so this is recorded as paid without changing any bank balance.</div>'}
      <div class="pln-hint" id="plnPayHint"></div>
      <div class="emt-pay-actions">
        <button class="btn btn-p" id="plnPayGo">Pay</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
      </div>`);
    let bankId = pre ? pre.id : null;
    const amtEl = document.getElementById('plnPayAmt');
    const refresh = () => {
      const amt = r2(parseFloat(amtEl.value) || 0);
      accounts.forEach(a => {
        const el = document.querySelector(`[data-after="${a.id}"]`);
        if (el) { const after = r2(a.spend - amt); el.textContent = 'after ' + cur0(after); el.classList.toggle('is-neg', after < 0); }
      });
      const go = document.getElementById('plnPayGo');
      if (go) go.textContent = amt > 0 ? `Pay ${cur0(amt)}` : 'Pay';
      const hint = document.getElementById('plnPayHint');
      const a = accounts.find(x => x.id === bankId);
      if (hint) {
        if (!a) hint.textContent = '';
        else if (a.spend - amt < 0) { hint.textContent = `This takes ${a.bank_name} below its minimum balance of ${cur0(a.min)}.`; hint.classList.add('is-warn'); }
        else { hint.textContent = `${cur0(amt)} comes off ${a.bank_name}${a.min ? `, keeping its minimum balance of ${cur0(a.min)}` : ''}.`; hint.classList.remove('is-warn'); }
      }
    };
    document.getElementById('plnPayBanks')?.addEventListener('click', e => {
      const chip = e.target.closest('.pln-bchip');
      if (!chip) return;
      bankId = Number(chip.dataset.bank);
      document.querySelectorAll('#plnPayBanks .pln-bchip').forEach(c => c.classList.toggle('is-on', c === chip));
      refresh();
    });
    amtEl.addEventListener('input', refresh);
    refresh();
    const submit = () => doPay(item, bankId);
    document.getElementById('plnPayGo').addEventListener('click', submit);
    if (typeof bindModalSubmit === 'function') bindModalSubmit(submit);
    setTimeout(() => { amtEl.focus(); amtEl.select(); }, 30);
  }

  let busy = false;
  async function doPay(item, bankId) {
    if (busy) return;
    const amt = r2(parseFloat(document.getElementById('plnPayAmt')?.value));
    const date = document.getElementById('plnPayDate')?.value || today();
    if (!(amt > 0)) { toast('Enter an amount greater than 0', 'warning'); return; }
    // A bank is needed only when the user has one; without banks the payment is just recorded.
    const hasBanks = (view.raw?.accounts || []).length > 0;
    if (!bankId && hasBanks) { toast('Pick a bank to deduct from', 'warning'); return; }
    const total = r2(item.paid + amt);
    busy = true;
    let r;
    try {
      if (item.kind === 'card') {
        r = await api(`/api/cc/cycles/${item.id}/close`, { method: 'POST', body: { paid_amount: total, paid_date: date, bank_account_id: bankId, expected_paid_amount: item.paid } });
      } else if (item.kind === 'emi') {
        const notes = document.getElementById('plnPayNote')?.value.trim() || '';
        r = await api(`/api/emi/installments/${item.id}/pay`, { method: 'PUT', body: { paid_amount: total, paid_date: date, notes, bank_account_id: bankId } });
      } else {
        r = await api(`/api/planner/monthly/${item.id}/pay`, { method: 'PUT', body: { paid_amount: total, paid_date: date, bank_account_id: bankId } });
      }
    } finally { busy = false; }
    if (r?.success) await afterChange(total >= item.amount - 0.01 ? `${item.name} paid` : `${cur0(amt)} paid on ${item.name}`);
    else fail(r);
  }

  async function undoPay(item) {
    if (item.kind === 'card') return;
    const bank = item.bankId ? (view.raw.accounts || []).find(a => Number(a.id) === item.bankId) : null;
    const ok = await confirmDialog(bank ? `Mark ${item.name} as unpaid? ${cur0(item.paid)} goes back to ${bank.bank_name}.` : `Mark ${item.name} as unpaid?`);
    if (!ok) return;
    const r = item.kind === 'emi'
      ? await api(`/api/emi/installments/${item.id}/pay`, { method: 'PUT', body: { paid_amount: 0, paid_date: null, notes: '' } })
      : await api(`/api/planner/monthly/${item.id}/pay`, { method: 'PUT', body: { paid_amount: 0, paid_date: null } });
    if (r?.success) await afterChange('Moved back to To pay');
    else fail(r);
  }

  // ── add / edit ───────────────────────────────────────────────────────────
  function openEdit(item) {
    const p = item ? item.raw : null;
    const editing = !!p;
    const preview = view.preview;
    const monthStart = `${view.month}-01`;
    const monthEnd = `${view.month}-${String(daysIn(view.month)).padStart(2, '0')}`;
    const t = today();
    const due = p ? iso(p.due_date) : (t.slice(0, 7) === view.month ? t : monthStart);
    const source = p ? (p.daily_tracker_id ? 'tracker' : p.recurring_entry_id ? 'recurring' : p.default_payment_id ? 'default' : 'manual') : '';
    const deletable = editing && (source === 'manual' || source === 'default');
    const sourceHint = source === 'tracker'
      ? 'This comes from your Daily Tracker. Changes here apply to this month only.'
      : source === 'recurring'
        ? 'This comes from your Recurring entries. Changes here apply to this month only.'
        : source === 'default'
          ? `This repeats every month. Changes here apply to ${monthName(view.month)} only.`
          : '';
    const banks = typeof _bankDropdownOptions === 'function' ? _bankDropdownOptions(p ? p.bank_account_id : null) : '';
    openPlnModal(editing ? 'Edit payment' : 'Add payment', `
      <label class="pln-amtbox"><span>Amount</span><input type="number" inputmode="decimal" step="0.01" id="plnEdAmt" value="${p ? r2(p.amount) : ''}" placeholder="0"></label>
      <div class="fg">
        <label class="fl full">Name<input class="fi" id="plnEdName" maxlength="120" value="${p ? esc(p.name) : ''}" placeholder="e.g. Rent, Netflix, Electricity"></label>
      </div>
      ${editing ? '' : `<div class="pln-quick">${QUICK.map(q => `<button type="button" class="pln-qchip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="pln-flabel">Repeats</div>
      <div class="emt-segs pln-repeat" id="plnEdRepeat">
        <button type="button" class="emt-seg${preview ? '' : ' is-on'}" data-rep="once" ${preview ? 'disabled' : ''}>One-time</button>
        <button type="button" class="emt-seg${preview ? ' is-on' : ''}" data-rep="monthly">Monthly</button>
      </div>`}
      <div class="fg">
        <label class="fl">Due date<input class="fi" type="date" id="plnEdDue" value="${due}" min="${monthStart}" max="${monthEnd}"></label>
        <label class="fl">Pay from<select class="fi" id="plnEdBank">${banks}</select></label>
        <label class="fl full">Note<input class="fi" id="plnEdNote" maxlength="240" value="${p ? esc(p.notes || '') : ''}" placeholder="optional"></label>
      </div>
      <div class="pln-hint" id="plnEdHint">${esc(sourceHint)}</div>
      <div class="emt-pay-actions">
        <button class="btn btn-p" id="plnEdGo">${editing ? 'Save' : 'Add'}</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
        ${deletable ? '<button class="btn btn-g pln-del" id="plnEdDel">Delete…</button>' : ''}
        ${source === 'recurring' ? '<button class="btn btn-g pln-del is-plain" id="plnEdSrc">Open Recurring</button>' : ''}
        ${source === 'tracker' ? '<button class="btn btn-g pln-del is-plain" id="plnEdSrc">Open Daily Tracker</button>' : ''}
      </div>`);
    let repeat = preview ? 'monthly' : 'once';
    const hint = document.getElementById('plnEdHint');
    const repeatHint = () => {
      if (editing || !hint) return;
      const day = Number((document.getElementById('plnEdDue')?.value || '').slice(8, 10)) || 1;
      hint.textContent = repeat === 'monthly'
        ? `Adds it to every month on day ${Math.min(day, 28)}${day > 28 ? ' (days after 28 use the 28th)' : ''}. Edit it later under Recurring payments.`
        : (preview ? '' : `Added to ${monthName(view.month)} only.`);
      if (preview && !editing) hint.textContent += ' One-time payments can be added once the month starts.';
    };
    document.getElementById('plnEdRepeat')?.addEventListener('click', e => {
      const b = e.target.closest('[data-rep]');
      if (!b || b.disabled) return;
      repeat = b.dataset.rep;
      document.querySelectorAll('#plnEdRepeat [data-rep]').forEach(x => x.classList.toggle('is-on', x === b));
      repeatHint();
    });
    document.getElementById('plnEdDue')?.addEventListener('change', repeatHint);
    document.querySelector('#modalContent .pln-quick')?.addEventListener('click', e => {
      const q = e.target.closest('[data-q]');
      if (!q) return;
      document.getElementById('plnEdName').value = q.dataset.q;
      document.getElementById('plnEdAmt').focus();
    });
    repeatHint();
    const submit = () => saveEdit(item, repeat);
    document.getElementById('plnEdGo').addEventListener('click', submit);
    document.getElementById('plnEdDel')?.addEventListener('click', () => openDelete(item, source));
    document.getElementById('plnEdSrc')?.addEventListener('click', () => {
      if (typeof closeModal === 'function') closeModal();
      if (typeof switchTab === 'function') switchTab(source === 'tracker' ? 'tracker' : 'recurring');
    });
    if (typeof bindModalSubmit === 'function') bindModalSubmit(submit);
    setTimeout(() => document.getElementById(editing ? 'plnEdAmt' : 'plnEdName')?.focus(), 30);
  }

  async function saveEdit(item, repeat) {
    if (busy) return;
    const name = document.getElementById('plnEdName').value.trim();
    const amount = Number(document.getElementById('plnEdAmt').value);
    const due = document.getElementById('plnEdDue').value || null;
    const bankVal = document.getElementById('plnEdBank')?.value;
    const notes = document.getElementById('plnEdNote').value.trim() || null;
    const bank_account_id = bankVal ? parseInt(bankVal, 10) : null;
    if (!name) { toast('Name is required', 'warning'); return; }
    if (!Number.isFinite(amount) || amount <= 0) { toast('Amount must be greater than 0', 'warning'); return; }
    if (due && due.slice(0, 7) !== view.month) { toast(`Pick a date in ${monthName(view.month)}`, 'warning'); return; }
    busy = true;
    let r;
    try {
      if (item) {
        r = await api(`/api/planner/monthly/${item.id}`, { method: 'PUT', body: { month: view.month, name, amount, due_date: due, notes, bank_account_id } });
      } else if (repeat === 'monthly') {
        const day = Math.min(28, Math.max(1, Number((due || '').slice(8, 10)) || 1));
        r = await api('/api/planner/defaults', { method: 'POST', body: { name, amount, due_day: day, category: null, is_active: 1, bank_account_id, auto_detect_bank: 0 } });
      } else {
        r = await api('/api/planner/monthly', { method: 'POST', body: { month: view.month, name, amount, due_date: due, notes, bank_account_id } });
      }
    } finally { busy = false; }
    if (r?.success || r?.id) await afterChange(item ? 'Saved' : repeat === 'monthly' ? `${name} added to every month` : `${name} added`);
    else fail(r);
  }

  // ── delete ───────────────────────────────────────────────────────────────
  function openDelete(item, source) {
    const p = item.raw;
    const mon = monthShort(view.month);
    const scoped = source === 'default';
    openPlnModal('Delete payment', `
      <div class="emt-pay-sub">${esc(p.name)} · ${cur0(p.amount)}</div>
      ${scoped ? `<div class="pln-scope" id="plnDelScope">
        <label class="pln-opt"><input type="radio" name="plnScope" value="one" checked><span><b>Only ${mon}</b><small>Skip it this month. It comes back next month.</small></span></label>
        <label class="pln-opt"><input type="radio" name="plnScope" value="later"><span><b>This and later</b><small>Skip it this month and stop repeating it.</small></span></label>
      </div>` : '<p class="pln-hint">This removes the payment from this month.</p>'}
      ${item.paid > 0 ? `<p class="pln-hint is-warn">${cur0(item.paid)} was already paid on it. Undo the payment first if you want the money back in the bank.</p>` : ''}
      <div class="emt-pay-actions">
        <button class="btn btn-p pln-danger" id="plnDelGo">Delete</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
      </div>`);
    document.getElementById('plnDelGo').addEventListener('click', async () => {
      const scope = document.querySelector('input[name="plnScope"]:checked')?.value || 'one';
      const r = await api(`/api/planner/monthly/${item.id}`, { method: 'DELETE' });
      if (!r?.success) { fail(r); return; }
      if (scoped && scope === 'later' && p.default_payment_id) {
        const data = await api('/api/planner/defaults');
        const d = (data?.defaults || []).find(x => Number(x.id) === Number(p.default_payment_id));
        if (d) {
          const r2b = await api(`/api/planner/defaults/${d.id}`, { method: 'PUT', body: { ...d, is_active: 0 } });
          if (!r2b?.success) { fail(r2b); return; }
        }
      }
      await afterChange(scoped && scope === 'later' ? 'Stopped repeating' : 'Removed');
    });
  }

  async function restore(id) {
    const r = await api(`/api/planner/monthly/${id}/restore`, { method: 'PUT' });
    if (r?.success) await afterChange('Added back');
    else fail(r);
  }

  async function hardDelete(id) {
    if (!await confirmDialog('Delete this payment from this month for good?')) return;
    const r = await api(`/api/planner/monthly/${id}/hard`, { method: 'DELETE' });
    if (r?.success) await afterChange('Deleted');
    else fail(r);
  }

  // ── view (EMI / card) ────────────────────────────────────────────────────
  function openView(item) {
    if (item.kind === 'card') {
      try { _ccSelectedCardId = item.raw.card_id; _ccView = 'current'; } catch (_) { /* card page state not loaded */ }
      if (typeof switchTab === 'function') switchTab('creditcards');
      return;
    }
    const i = item.raw;
    const bank = item.bankId ? (view.raw.accounts || []).find(a => Number(a.id) === item.bankId) : null;
    openPlnModal(esc(item.name), `
      <div class="emt-pay-sub">EMI · instalment #${esc(i.installment_no)}</div>
      <div class="emt-pay-info">
        <div><span>EMI</span><b class="emt-mono">${cur0(item.amount)}</b></div>
        <div><span>Paid</span><b class="emt-mono">${cur0(item.paid)}</b></div>
        <div><span>${item.done ? 'Paid on' : 'Due'}</span><b>${item.done ? dayMon(item.paidDate) || '-' : dayMon(item.due)}</b></div>
      </div>
      ${num(i.principal_component) || num(i.interest_component) ? `<div class="emt-pay-info">
        <div><span>Principal</span><b class="emt-mono">${cur0(i.principal_component)}</b></div>
        <div><span>Interest</span><b class="emt-mono">${cur0(i.interest_component)}</b></div>
        <div><span>From</span><b>${bank ? esc(bank.bank_name) : '-'}</b></div>
      </div>` : ''}
      <div class="emt-pay-actions">
        ${item.done ? '' : '<button class="btn btn-p" id="plnViewPay">Pay</button>'}
        <button class="btn btn-g" id="plnViewOpen">Open My EMIs</button>
        <button class="btn btn-g" onclick="closeModal()">Close</button>
      </div>`);
    document.getElementById('plnViewPay')?.addEventListener('click', () => openPay(item));
    document.getElementById('plnViewOpen').addEventListener('click', () => {
      if (typeof closeModal === 'function') closeModal();
      if (typeof switchTab === 'function') switchTab('emitracker');
    });
  }

  const api_ = { buildModel, matchType, shiftMonth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.PlannerUi = api_;
  Object.assign(root, { renderPlanner });
})(typeof window !== 'undefined' ? window : globalThis);
