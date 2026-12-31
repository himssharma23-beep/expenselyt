// Renders the My EMIs page with sample loans in a headless browser and checks layout and actions.
// Usage: node scripts/test-emi-tracker-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

function schedule(id, principal, rate, n, emi, start, paidCount) {
  const r = rate / 1200;
  let bal = principal;
  const out = [];
  const [y, m, d] = start.split('-').map(Number);
  for (let i = 1; i <= n; i++) {
    const interest = Math.round(bal * r * 100) / 100;
    const princ = i === n ? bal : Math.round((emi - interest) * 100) / 100;
    bal = Math.round((bal - princ) * 100) / 100;
    const due = new Date(Date.UTC(y, m - 1 + i - 1, d)).toISOString().slice(0, 10);
    const amt = Math.round((princ + interest) * 100) / 100;
    out.push({ id: id * 100 + i, emi_id: id, installment_no: i, due_date: due, principal_component: princ, interest_component: interest, gst_amount: 0, emi_amount: amt, paid_amount: i <= paidCount ? amt : 0, paid_date: i <= paidCount ? due : null });
  }
  return out;
}
function record(id, name, tag, principal, rate, n, emi, start, paidCount, extra = {}) {
  const installments = schedule(id, principal, rate, n, emi, start, paidCount);
  const grand = installments.reduce((s, i) => s + i.emi_amount, 0);
  const paid = installments.reduce((s, i) => s + i.paid_amount, 0);
  return { id, name, tag, description: '', principal, annual_rate: rate, tenure_months: n, monthly_emi: emi, start_date: start, status: paidCount >= n ? 'completed' : (paidCount === 0 && start > '2026-12-30' ? 'pending' : 'active'), installments, paidCount, grand_total: Math.round(grand * 100) / 100, totalPaid: paid, remaining: Math.round((grand - paid) * 100) / 100, gst_rate: 0, ...extra };
}

(async () => {
  const shotDir = process.argv[2] || '';
  const records = [
    record(1, 'Cred loan 2027', 'Loan', 205000, 11.99, 18, 12550, '2027-01-03', 0),
    record(2, 'iPhone 18 Pro', 'Gadget', 152456.86, 16.08, 12, 13838, '2027-01-08', 0, { credit_card_id: 2 }),
    record(3, 'M3 Pro Water Filter', 'Home', 24757.07, 17, 6, 4386.15, '2026-11-05', 1, { credit_card_id: 2, description: 'Bought on Amazon sale' }),
    record(4, 'Nitin Washing machine', 'Home', 21651.30, 15.96, 6, 3779, '2026-12-12', 1),
    record(5, 'Old bike loan', 'Loan', 60000, 10, 6, 10294.66, '2025-01-05', 6),
    { id: 6, name: 'Saved TV plan', tag: '', principal: 40000, annual_rate: 14, tenure_months: 9, monthly_emi: 4719, status: 'saved', installments: [], paidCount: 0, grand_total: 42471, totalPaid: 0, remaining: 42471, gst_rate: 0 },
  ];
  const month = records.flatMap(r => r.installments.filter(i => i.due_date.startsWith('2026-12')).map(i => ({ ...i, name: r.name, tag: r.tag })));
  const summary = { installments: month, totalDue: month.reduce((s, i) => s + i.emi_amount, 0), totalPaid: month.reduce((s, i) => s + i.paid_amount, 0) };

  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modal"></div>');
    await page.addStyleTag({ path: 'public/css/app.css' });
    await page.addStyleTag({ path: 'public/css/emi-tracker.css' });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/emi-tracker-ui.js' });
    await page.addScriptTag({ content: `
      setCurrencyPrefs({currency_code:'INR'});
      window.__records=${JSON.stringify(records)};window.__summary=${JSON.stringify(summary)};window.__calls=[];
      var currentTab='emitracker';
      api=async(url,options)=>{__calls.push([url,options]);if(url.startsWith('/api/emi/records'))return {records:JSON.parse(JSON.stringify(__records))};if(url.startsWith('/api/emi/summary'))return __summary;if(url==='/api/cc/cards')return {cards:[{id:2,card_name:'Amazon Pay',bank_name:'ICICI',last4:'1005'}]};return {success:true};};
      toast=()=>{};showModal=html=>{document.getElementById('modal').innerHTML=html;};closeModal=()=>{document.getElementById('modal').innerHTML='';};
      todayStr=()=> '2026-12-30';currentMonthStr=()=> '2026-12';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    const slice = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
    await page.addScriptTag({ content: slice("let _emiFilter = 'active';", 'function showEmiImportModal(') + slice('async function reRenderEmiCard(', 'async function showActivateModal(') + slice('async function doPayInstallment(', 'function _emiExpTypeToggle(') });
    await page.evaluate(() => { _emiMonth = '2026-12'; return loadEmiTracker(); });

    const info = await page.evaluate(() => ({
      sub: document.querySelector('.emt-hero-title span').textContent,
      stats: [...document.querySelectorAll('.emt-stat b')].map(b => b.textContent),
      cards: [...document.querySelectorAll('.emt-card .emt-name')].map(n => n.textContent),
      filters: [...document.querySelectorAll('.emt-seg')].map(b => b.textContent.trim()),
      pill: document.querySelector('.emt-pill-card')?.textContent,
      monthRows: document.querySelectorAll('.emt-mrow').length,
    }));
    assert.equal(info.sub, '4 running · 1 completed · 1 saved');
    assert.equal(info.stats[0], '6');
    assert.deepEqual(info.cards, ['M3 Pro Water Filter', 'Cred loan 2027', 'iPhone 18 Pro', 'Nitin Washing machine']);
    assert.deepEqual(info.filters, ['Active 4', 'Not started 2', 'Saved 1', 'Completed 1', 'All 6']);
    assert.equal(info.pill, 'Amazon Pay ··1005');
    assert.equal(info.monthRows, 2);

    // Laptop: the list and the month panel sit side by side, the hero stats in one row.
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { main: r('.emt-main'), side: r('.emt-side'), stat1: r('.emt-stat:nth-child(1)'), stat4: r('.emt-stat:nth-child(4)'), width: document.documentElement.scrollWidth };
    });
    assert.ok(box.side.left > box.main.right, 'month panel beside the list ' + JSON.stringify(box));
    assert.equal(Math.round(box.stat1.top), Math.round(box.stat4.top));
    assert.ok(box.width <= 1280, 'no horizontal overflow on laptop');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'emt-laptop.png'), fullPage: true });

    // Schedule, menu and pay modal.
    await page.evaluate(() => emiTrackerToggle(3));
    assert.equal(await page.$$eval('#emiCard3 .emt-srows .emt-srow', rows => rows.length), 6);
    assert.equal(await page.$eval('#emiCard3 .emt-srows .emt-srow', row => row.querySelector('.emt-paid') !== null), true);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'emt-schedule.png'), fullPage: true });
    await page.click('#emiCard4 .emt-menu-btn');
    assert.equal(await page.$$eval('#emiCard4 .emt-mi', items => items.map(i => i.textContent.trim()).join('|')), 'Edit EMI info|Split with friends|Add to Expenses|Add to credit card|Bulk edit amount|Download PDF|Delete EMI');
    await page.click('.emt-search');
    assert.equal(await page.$('#emiCard4 .emt-menu'), null, 'menu closes on outside click');
    await page.click('#emiCard4 .emt-btn');
    assert.match(await page.$eval('#modal .modal-title', el => el.textContent), /Pay EMI #2/);
    await page.evaluate(() => doPayInstallment(402, 4));
    const pay = await page.evaluate(() => __calls.find(c => c[0] === '/api/emi/installments/402/pay'));
    assert.ok(pay[1].body.paid_amount > 0);
    assert.equal(await page.$eval('#modal', el => el.innerHTML), '');

    // Search and tag filter.
    await page.evaluate(() => { _emiSearch = 'phone'; renderEmiTracker(); });
    assert.deepEqual(await page.$$eval('.emt-card .emt-name', n => n.map(x => x.textContent)), ['iPhone 18 Pro']);
    await page.evaluate(() => { _emiSearch = ''; emiTrackerSetTag('Home'); });
    assert.equal(await page.$$eval('.emt-card', n => n.length), 2);
    await page.evaluate(() => emiTrackerSetTag('Home'));

    // Phone: single column, no sideways scroll.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.evaluate(() => { _emiExpandedId = 3; renderEmiTracker(); });
    const phone = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, side: document.querySelector('.emt-side').getBoundingClientRect().top, main: document.querySelector('.emt-main').getBoundingClientRect().bottom, firstCard: document.querySelector('.emt-card').getBoundingClientRect().top }));
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone: ' + phone.width);
    assert.ok(phone.side >= phone.main, 'month panel below the list on phone');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'emt-phone.png'), fullPage: true });

    assert.deepEqual(errors, []);
    console.log('My EMIs design check passed', JSON.stringify({ firstCardTopOnPhone: Math.round(phone.firstCard) }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
