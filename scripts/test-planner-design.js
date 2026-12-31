// Renders the Monthly Planner page with sample dues in a headless browser and checks layout and actions.
// Usage: node scripts/test-planner-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { buildModel, shiftMonth } = require('../public/js/planner-ui.js');

const accounts = [
  { id: 1, bank_name: 'HDFC', account_name: 'Salary', balance: 60000, min_balance: 10000, is_default: 1 },
  { id: 2, bank_name: 'SBI', account_name: '', balance: 8000, min_balance: 5000, is_default: 0 },
];
const monthly = {
  payments: [
    { id: 1, name: 'Rent', amount: 25000, paid_amount: 25000, status: 'paid', due_date: '2026-12-05', paid_date: '2026-12-04', bank_account_id: 1, default_payment_id: 5 },
    { id: 2, name: 'Electricity', amount: 2400, paid_amount: 0, status: 'pending', due_date: '2026-12-01', bank_account_id: null, recurring_entry_id: 7 },
    { id: 3, name: 'Milk', amount: 1800, paid_amount: 0, status: 'pending', due_date: '2026-12-31', bank_account_id: 2, daily_tracker_id: 3 },
    { id: 4, name: 'Gift', amount: 1500, paid_amount: 500, status: 'partial', due_date: '2026-12-30', bank_account_id: 1 },
  ],
  skipped: [{ id: 9, name: 'Netflix', amount: 649, default_payment_id: 8 }],
  emiDues: [
    { id: 11, emi_name: 'Car loan', installment_no: 14, emi_amount: 12000, paid_amount: 0, due_date: '2026-12-10', bank_account_id: 1, principal_component: 9000, interest_component: 3000 },
    { id: 12, emi_name: 'Phone', installment_no: 3, emi_amount: 3000, paid_amount: 3000, due_date: '2026-12-03', paid_date: '2026-12-03', bank_account_id: 2 },
  ],
  ccDues: [{ id: 21, card_id: 4, card_name: 'HDFC Millennia', bank_name: 'HDFC', last4: '4321', due_date: '2026-12-31', net_payable: 18000, paid_amount: 0, status: 'billed', txn_count: 12 }],
};
const preview = {
  accounts,
  projectedDefaults: [
    { id: 5, name: 'Rent', amount: 25000, due_date: '2027-01-05', default_payment_id: 5, bank_account_id: 1, status: 'pending', paid_amount: 0, is_projected: 1 },
    { id: 'proj_rec_7', recurring_entry_id: 7, name: 'Electricity', amount: 2400, due_date: '2027-01-01', bank_account_id: null, status: 'pending', paid_amount: 0, is_projected: 1 },
  ],
  carryForwardPayments: [{ id: 2, name: 'Electricity', amount: 2400, paid_amount: 0, status: 'pending', due_date: '2026-12-01', recurring_entry_id: 7, is_carry_forward: 1, carry_forward_from: '2026-12' }],
  emiDues: [{ id: 13, emi_name: 'Car loan', installment_no: 15, emi_amount: 12000, paid_amount: 0, due_date: '2027-01-10', bank_account_id: 1 }],
  carryForwardEmiDues: [],
  projectedCcDues: [{ id: 'proj_cc_4', card_id: 4, card_name: 'HDFC Millennia', last4: '4321', due_date: '2027-01-31', net_payable: 0, paid_amount: 0, status: 'open', is_projected: 1 }],
  carryForwardCcDues: [],
  carryForwardMonth: '2026-12',
};

// Pure model first.
{
  const m = buildModel({ ...monthly, accounts }, false, '2026-12', {});
  assert.deepEqual([m.totalDue, m.paid, m.remaining, m.noBank, m.spendable, m.after], [63700, 28500, 35200, 20400, 53000, 17800]);
  assert.deepEqual(m.accounts.map(a => [a.dues, a.surplus]), [[33400, 16600], [1800, 1200]]);
  assert.equal(m.days.length, 31);
  assert.deepEqual([m.days[0].unpaid, m.days[2].count, m.days[2].unpaid, m.days[30].count], [1, 1, 0, 2]);
  const p = buildModel(preview, true, '2027-01', { 2: 13000 });
  assert.deepEqual([p.totalDue, p.carried, p.balance, p.spendable, p.after], [41800, 2400, 73000, 58000, 16200]);
  assert.equal(p.items.find(i => i.kind === 'card').tbd, true);
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modalOverlay" style="display:none"><div id="modalContent" class="modal"></div></div>');
    await page.addStyleTag({ path: 'public/css/app.css' });
    await page.addStyleTag({ path: 'public/css/emi-tracker.css' });
    await page.addStyleTag({ path: 'public/css/planner.css' });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/planner-ui.js' });
    await page.addScriptTag({ content: `
      setCurrencyPrefs({currency_code:'INR'});
      window.__monthly=${JSON.stringify(monthly)};window.__preview=${JSON.stringify(preview)};window.__accounts=${JSON.stringify(accounts)};window.__calls=[];
      var currentTab='planner';let _bankAccounts=[];let _ccSelectedCardId=null;let _ccView='history';window.__tabs=[];
      switchTab=t=>{__tabs.push(t);};
      api=async(url,options)=>{__calls.push([url,options]);const c=x=>JSON.parse(JSON.stringify(x));
        if(url.startsWith('/api/planner/monthly?month='))return c(__monthly);
        if(url.startsWith('/api/planner/preview?month='))return c(__preview);
        if(url==='/api/banks')return {accounts:c(__accounts)};
        if(url==='/api/planner/defaults'&&!options)return {defaults:[{id:5,name:'Rent',amount:25000,due_day:5,is_active:1,bank_account_id:1,auto_detect_bank:0}]};
        return {success:true,id:77};};
      toast=(m)=>{window.__toast=m;};confirmDialog=async()=>true;
      todayStr=()=> '2026-12-30';
      downloadPlannerPdf=()=>{window.__pdf=true;};
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    const slice = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
    const state = slice('function _localYM(', 'function renderPlannerDefaults(')
      .replace('let _plannerMonth = _localYM();', "let _plannerMonth = '2026-12';")
      .replace('const _todayMonth = _localYM();', "const _todayMonth = '2026-12';");
    assert.ok(!/function renderPlanner\(/.test(app), 'app.js no longer defines renderPlanner');
    await page.addScriptTag({ content: state });
    await page.evaluate(() => loadPlanner());

    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.textContent.replace(/\s+/g, ' ').trim()));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);

    assert.equal(await text('.pln-hero h1'), 'December 2026');
    assert.equal(await text('.pln-hero .emt-hero-title span'), '7 payments · 5 to go');
    assert.equal(await text('.pln-big span'), 'After paying all dues');
    assert.equal(await text('.pln-big b'), '₹17,800');
    assert.equal(await text('.pln-big small'), 'Spendable ₹53,000 − dues ₹35,200');
    assert.deepEqual(await texts('.pln-kpis .emt-stat span'), ['DUE THIS MONTH', 'ALREADY PAID', 'REMAINING', 'BANK SPENDABLE']);
    assert.equal(await text('.pln-kpis .emt-stat:nth-child(3) small'), '₹20,400 has no bank set');
    assert.equal(await text('.pln-carry'), 'Carries into January if unpaid · ₹35,200');
    assert.deepEqual(await texts('.pln-bank-res'), ['+₹16,600', '+₹1,200']);
    assert.deepEqual(await page.$$eval('.pln-list.is-topay .pln-row .pln-name', n => n.map(x => x.textContent)), ['Electricity', 'Car loan · #14', 'Gift', 'HDFC Millennia ··4321', 'Milk']);
    assert.deepEqual(await texts('.pln-list.is-topay .pln-row .pln-pill'), ['RECURRING', 'EMI', 'ONE-TIME', 'CARD BILL', 'DAILY TRACKER']);
    assert.equal(await text('.pln-list.is-topay .pln-row .pln-sub'), 'Overdue since 1 Dec');
    assert.equal(await text('.pln-list.is-topay .pln-row.is-onetime .pln-sub'), 'Due today · ₹500 of ₹1,500 paid');
    assert.equal(await text('.pln-list.is-topay .pln-row.is-onetime .pln-amt'), '₹1,000');
    assert.deepEqual(await page.$$eval('.pln-list.is-paid .pln-row .pln-name', n => n.map(x => x.textContent)), ['Rent', 'Phone · #3']);
    assert.ok(await page.$('.pln-day.is-today[data-day="30"]'));
    assert.deepEqual(await page.$$eval('.pln-day[data-day="3"] i, .pln-day[data-day="1"] i', n => n.map(x => x.className)), ['is-due', 'is-done']);

    // Laptop layout: big tile beside the KPIs, KPIs in one row, bank cards side by side.
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { big: r('.pln-big'), k1: r('.pln-kpis .emt-stat:nth-child(1)'), k4: r('.pln-kpis .emt-stat:nth-child(4)'), b1: r('.pln-bank:nth-child(1)'), b2: r('.pln-bank:nth-child(2)'), width: document.documentElement.scrollWidth };
    });
    assert.ok(box.k1.left > box.big.right, 'big tile left of the KPIs');
    assert.equal(Math.round(box.k1.top), Math.round(box.k4.top));
    assert.equal(Math.round(box.b1.top), Math.round(box.b2.top));
    assert.ok(box.width <= 1280, 'no horizontal overflow on laptop');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-laptop.png'), fullPage: true });

    // Day and type filters.
    await page.click('.pln-day[data-day="31"]');
    assert.equal(await page.$$eval('.pln-list.is-topay .pln-row', r => r.length), 2);
    assert.ok(await page.$('.pln-strip .pln-link'));
    await page.click('.emt-seg[data-type="card"]');
    assert.deepEqual(await page.$$eval('.pln-list.is-topay .pln-row .pln-name', n => n.map(x => x.textContent)), ['HDFC Millennia ··4321']);
    await page.click('.pln-strip .pln-link');
    await page.click('.emt-seg[data-type="other"]');
    assert.deepEqual(await page.$$eval('.pln-list.is-topay .pln-row .pln-name', n => n.map(x => x.textContent)), ['Gift', 'Milk']);
    await page.click('.emt-seg[data-type="all"]');

    // Pay the rest of a partly paid one-time payment from the preselected bank.
    await page.click('.pln-row.is-onetime .pln-check');
    assert.equal(await page.$eval('#plnPayAmt', el => el.value), '1000');
    assert.deepEqual(await texts('#plnPayBanks .pln-bchip.is-on b'), ['HDFC · Salary']);
    assert.equal(await text('#plnPayBanks .pln-bchip:nth-child(1) .pln-after'), 'after ₹49,000');
    assert.equal(await text('#plnPayGo'), 'Pay ₹1,000');
    const payBox = await page.$eval('#modalContent', el => ({ cls: el.className, h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width }));
    assert.match(payBox.cls, /pln-modal/);
    assert.ok(payBox.h < 520 && payBox.w <= 440, 'compact pay pop-up: ' + JSON.stringify(payBox));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-pop-pay.png') });
    await page.click('#plnPayGo');
    let call = await lastCall('/api/planner/monthly/4/pay', 'PUT');
    assert.deepEqual(call[1].body, { paid_amount: 1500, paid_date: '2026-12-30', bank_account_id: 1 });

    // Card bill: cumulative close with the expected previous amount.
    await page.click('.pln-row.is-card .pln-mini');
    await page.click('#plnPayGo');
    call = await lastCall('/api/cc/cycles/21/close', 'POST');
    assert.deepEqual(call[1].body, { paid_amount: 18000, paid_date: '2026-12-30', bank_account_id: 1, expected_paid_amount: 0 });

    // EMI: switch the bank chip, check the minimum-balance warning.
    await page.click('.pln-row.is-emi:not(.is-paid) .pln-mini');
    await page.click('#plnPayBanks .pln-bchip:nth-child(2)');
    assert.match(await text('#plnPayHint'), /takes SBI below its minimum balance of ₹5,000/);
    await page.$eval('#plnPayNote', el => { el.value = 'NEFT'; });
    await page.click('#plnPayGo');
    call = await lastCall('/api/emi/installments/11/pay', 'PUT');
    assert.deepEqual(call[1].body, { paid_amount: 12000, paid_date: '2026-12-30', notes: 'NEFT', bank_account_id: 2 });

    // Undo a paid row.
    await page.click('.pln-list.is-paid .pln-row .pln-check');
    await new Promise(r => setTimeout(r, 50));
    call = await lastCall('/api/planner/monthly/1/pay', 'PUT');
    assert.deepEqual(call[1].body, { paid_amount: 0, paid_date: null });

    // Add: quick chip + monthly repeat creates a default payment (day clamped to 28).
    await page.click('[data-act="add"]');
    await page.click('.pln-qchip[data-q="Maid"]');
    assert.equal(await page.$eval('#plnEdName', el => el.value), 'Maid');
    await page.$eval('#plnEdAmt', el => { el.value = '3000'; });
    await page.click('#plnEdRepeat [data-rep="monthly"]');
    assert.match(await text('#plnEdHint'), /every month on day 28 \(days after 28 use the 28th\)/);
    assert.ok(await page.$eval('#modalContent', el => el.getBoundingClientRect().height) < 560, 'compact add pop-up');
    assert.equal(await page.$eval('#plnEdRepeat .is-on', el => getComputedStyle(el).backgroundColor), 'rgb(27, 94, 63)');
    await new Promise(r => setTimeout(r, 300));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-pop-add.png') });
    await page.click('#plnEdGo');
    call = await lastCall('/api/planner/defaults', 'POST');
    assert.deepEqual(call[1].body, { name: 'Maid', amount: 3000, due_day: 28, category: null, is_active: 1, bank_account_id: null, auto_detect_bank: 0 });
    // One-time goes to this month only.
    await page.click('[data-act="add"]');
    await page.$eval('#plnEdName', el => { el.value = 'Doctor'; });
    await page.$eval('#plnEdAmt', el => { el.value = '800'; });
    await page.select('#plnEdBank', '2');
    await page.click('#plnEdGo');
    call = await lastCall('/api/planner/monthly', 'POST');
    assert.deepEqual(call[1].body, { month: '2026-12', name: 'Doctor', amount: 800, due_date: '2026-12-30', notes: null, bank_account_id: 2 });

    // Recurring-entry rows can be edited for the month but not deleted here.
    await page.click('.pln-row.is-recurring:not(.is-paid) .pln-ico');
    assert.equal(await page.$('#plnEdDel'), null);
    assert.equal(await text('#plnEdSrc'), 'Open Recurring');
    await page.$eval('#plnEdAmt', el => { el.value = '2600'; });
    await page.click('#plnEdGo');
    call = await lastCall('/api/planner/monthly/2', 'PUT');
    assert.equal(call[1].body.amount, 2600);

    // Delete a repeating payment for this and later months.
    await page.click('.pln-list.is-paid .pln-row.is-recurring .pln-ico');
    await page.click('#plnEdDel');
    assert.deepEqual(await texts('#plnDelScope .pln-opt b'), ['Only Dec', 'This and later']);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-pop-delete.png') });
    await page.click('#plnDelScope input[value="later"]');
    await page.click('#plnDelGo');
    await new Promise(r => setTimeout(r, 50));
    assert.ok(await lastCall('/api/planner/monthly/1', 'DELETE'));
    call = await lastCall('/api/planner/defaults/5', 'PUT');
    assert.equal(call[1].body.is_active, 0);

    // Skipped list, EMI view and card view.
    await page.click('[data-act="toggle-skipped"]');
    await page.click('[data-act="restore"]');
    assert.ok(await lastCall('/api/planner/monthly/9/restore', 'PUT'));
    await page.click('.pln-row.is-emi.is-paid .pln-ico');
    assert.match(await text('#modalContent .emt-pay-info'), /EMI ?₹3,000 Paid ?₹3,000 Paid on ?3 Dec/);
    await page.click('#plnViewOpen');
    await page.click('.pln-row.is-card .pln-ico');
    assert.deepEqual(await page.evaluate(() => [__tabs, _ccSelectedCardId, _ccView]), [['emitracker', 'creditcards'], 4, 'current']);
    await page.click('[data-act="pdf"]');
    assert.equal(await page.evaluate(() => window.__pdf), true);

    // Next month is a read-only preview with a balance simulation.
    await page.click('[data-act="next"]');
    await page.waitForSelector('.pln-page.is-preview');
    assert.equal(await text('.pln-hero h1'), 'January 2027 PREVIEW');
    assert.equal(await page.$eval('[data-act="next"]', b => b.disabled), true);
    assert.deepEqual(await texts('.pln-kpis .emt-stat span'), ['PROJECTED DUE', 'CARRIED IN', 'BANK BALANCE', 'SPENDABLE']);
    assert.equal(await text('.pln-big b'), '₹11,200');
    assert.equal(await text('.pln-list-head b'), 'Projected payments');
    assert.deepEqual(await page.$$eval('.pln-row .pln-name', n => n.map(x => x.textContent)), ['Electricity', 'Electricity', 'Rent', 'Car loan · #15', 'HDFC Millennia ··4321']);
    assert.deepEqual(await texts('.pln-row .pln-pill.is-carry, .pln-row .pln-pill.is-est'), ['CARRIED FROM DEC', 'ESTIMATED']);
    assert.equal(await text('.pln-row.is-card .pln-amt'), 'TBD');
    assert.equal(await page.$('.pln-row .pln-mini'), null, 'preview rows have no actions');
    await page.type('.pln-bank:nth-child(2) input[data-sim]', '5000');
    await page.click('.pln-bank:nth-child(2) [data-act="sim-apply"]');
    assert.equal(await text('.pln-added'), '+₹5,000 added');
    assert.equal(await text('.pln-big b'), '₹16,200');
    await page.click('[data-act="reset-sim"]');
    assert.equal(await text('.pln-big b'), '₹11,200');
    await page.click('[data-act="add"]');
    assert.equal(await page.$eval('#plnEdRepeat [data-rep="once"]', b => b.disabled), true);
    await page.evaluate(() => closeModal());
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-preview.png'), fullPage: true });

    // Phone: no sideways scroll, KPIs in two columns, actions visible.
    await page.click('[data-act="prev"]');
    await page.waitForSelector('.pln-page:not(.is-preview)');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    const phone = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { width: document.documentElement.scrollWidth, k1: r('.pln-kpis .emt-stat:nth-child(1)'), k2: r('.pln-kpis .emt-stat:nth-child(2)'), k3: r('.pln-kpis .emt-stat:nth-child(3)') };
    });
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone: ' + phone.width);
    assert.equal(Math.round(phone.k1.top), Math.round(phone.k2.top));
    assert.ok(phone.k3.top > phone.k1.top);
    assert.equal(await page.$eval('.pln-row.is-onetime .pln-acts', el => getComputedStyle(el).display), 'none');
    await page.click('.pln-row.is-onetime .pln-main');
    assert.equal(await page.$eval('#plnEdName', el => el.value), 'Gift');
    await page.evaluate(() => closeModal());
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-phone.png'), fullPage: true });
    await page.click('.pln-row.is-emi:not(.is-paid) .pln-check');
    const phonePop = await page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, sticky: getComputedStyle(el.querySelector('.emt-pay-actions')).position }; });
    assert.ok(phonePop.w <= 390 && phonePop.h <= 520, 'pay pop-up fits the phone: ' + JSON.stringify(phonePop));
    assert.equal(phonePop.sticky, 'sticky');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'pln-pop-phone.png') });
    await page.evaluate(() => closeModal());

    assert.deepEqual(errors, []);
    console.log('Planner design check passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
