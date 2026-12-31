// Renders the Friend EMIs page with sample loans in a headless browser and checks layout and actions.
// Usage: node scripts/test-friend-emi-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { friendEmiStats, friendSummaries, whatsappLink, reminderText, friendEmiSchedulePreview } = require('../public/js/friend-emi-ui.js');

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
function record(id, name, friend, principal, rate, n, emi, start, paidCount, extra = {}) {
  const installments = schedule(id, principal, rate, n, emi, start, paidCount);
  const grand = installments.reduce((s, i) => s + i.emi_amount, 0);
  const paid = installments.reduce((s, i) => s + i.paid_amount, 0);
  return { id, name, friend_name: friend, for_friend: true, tag: '', description: '', principal, annual_rate: rate, tenure_months: n, monthly_emi: emi, start_date: start, status: paidCount >= n ? 'completed' : (paidCount === 0 && start > '2026-12-30' ? 'pending' : 'active'), installments, paidCount, grand_total: Math.round(grand * 100) / 100, totalPaid: paid, remaining: Math.round((grand - paid) * 100) / 100, gst_rate: 0, ...extra };
}

// Pure helpers first.
{
  const recs = [record(1, 'A', 'Rahul Verma', 12000, 0, 3, 4000, '2026-11-10', 1), record(2, 'B', 'rahul verma', 6000, 0, 2, 3000, '2026-10-10', 2), record(3, 'C', 'Asha', 9000, 0, 3, 3000, '2027-02-01', 0)];
  const st = friendEmiStats(recs);
  assert.deepEqual([st.total, st.running, st.completed, st.owe, st.monthly], [3, 2, 1, 17000, 7000]);
  const f = friendSummaries(recs);
  assert.deepEqual(f.map(o => [o.name, o.n, o.left, o.active]), [['Asha', 1, 9000, 1], ['Rahul Verma', 2, 8000, 1]]);
  assert.equal(whatsappLink('+91 98765-43210', 'hi'), 'https://wa.me/919876543210?text=hi');
  assert.equal(whatsappLink('', 'a b'), 'https://wa.me/?text=a%20b');
  assert.match(reminderText(recs[0], recs[0].installments[1]), /^Hi Rahul, a reminder for EMI #2 of 3 – A: .*4,000.* due on 10 Dec 26\. Thanks!$/);
  assert.equal(friendEmiSchedulePreview(12000, 0, 3, 0).emi, 4000);
  assert.equal(friendEmiSchedulePreview(12000, 0, 3, 5000).interest, 3000);
  assert.match(friendEmiSchedulePreview(100000, 12, 12, 500).error, /interest/);
}

(async () => {
  const shotDir = process.argv[2] || '';
  const records = [
    record(1, 'iPhone 16 for Rahul', 'Rahul Verma', 79900, 14, 12, 7174, '2026-10-05', 3, { credit_card_id: 2, friend_phone: '9876543210', tag: 'Phones' }),
    record(2, 'Laptop – Asha', 'Asha Nair', 64000, 0, 8, 8000, '2026-09-20', 2),
    record(3, 'Bike for Rahul', 'Rahul Verma', 45000, 12, 6, 7765, '2027-01-15', 0),
    record(4, 'TV for Karan', 'Karan Mehta', 30000, 0, 3, 10000, '2025-02-10', 3),
  ];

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
    await page.addScriptTag({ path: 'public/js/friend-emi-ui.js' });
    await page.addScriptTag({ content: `
      setCurrencyPrefs({currency_code:'INR'});
      window.__records=${JSON.stringify(records)};window.__calls=[];
      var currentTab='friendemis';
      api=async(url,options)=>{__calls.push([url,options]);if(url.startsWith('/api/emi/records?for_friend=1'))return {records:JSON.parse(JSON.stringify(__records))};if(url==='/api/cc/cards')return {cards:[{id:2,card_name:'Amazon Pay',bank_name:'ICICI',last4:'1005'}]};if(url==='/api/emi/records'&&options&&options.method==='POST')return {success:true,id:99};return {success:true};};
      toast=()=>{};showModal=html=>{document.getElementById('modal').innerHTML=html;};closeModal=()=>{document.getElementById('modal').innerHTML='';};
      confirmDialog=async()=>true;
      todayStr=()=> '2026-12-30';currentMonthStr=()=> '2026-12';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    const slice = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
    await page.addScriptTag({ content: slice("let _emiFilter = 'active';", 'function showEmiImportModal(') + slice('async function reRenderEmiCard(', 'async function showActivateModal(') + slice('async function doPayInstallment(', 'function _emiExpTypeToggle(') + slice('function showEditInstallmentModal(', 'let _ccCards = [];') });
    await page.evaluate(() => loadFriendEmiTracker());

    const info = await page.evaluate(() => ({
      title: document.querySelector('.emt-hero-title h1').textContent,
      sub: document.querySelector('.emt-hero-title span').textContent,
      stats: [...document.querySelectorAll('.emt-stat')].map(s => s.querySelector('span').textContent + '=' + s.querySelector('small').textContent),
      cards: [...document.querySelectorAll('.emt-card .emt-name')].map(n => n.textContent),
      friendPills: [...document.querySelectorAll('.emt-card .fem-friend')].map(n => n.textContent),
      filters: [...document.querySelectorAll('.emt-seg')].map(b => b.textContent.trim()),
      friends: [...document.querySelectorAll('.fem-frow')].map(r => r.querySelector('.fem-fname b').textContent + ':' + r.querySelector('.fem-fowe small').textContent),
      reminders: [...document.querySelectorAll('.fem-remind')].map(a => a.getAttribute('href').split('?')[0]),
      monthRows: [...document.querySelectorAll('.fem-mrow')].map(r => r.querySelector('.fem-mname small').textContent),
      monthLabel: document.querySelector('.fem-mlabel').textContent,
      gotBtn: document.querySelector('#emiCard2 .emt-btn')?.textContent,
    }));
    assert.equal(info.title, 'Friend EMIs');
    assert.equal(info.sub, 'EMIs you carry for friends · 3 running · 1 completed');
    assert.deepEqual(info.stats, ['TOTAL LOANS=3 active / upcoming', 'TOTAL PRINCIPAL=all EMIs ever', 'GRAND TOTAL (P+I)=principal + interest', 'FRIENDS OWE YOU=₹22,939 a month']);
    assert.deepEqual(info.cards, ['Laptop – Asha', 'iPhone 16 for Rahul', 'Bike for Rahul']);
    assert.deepEqual(info.friendPills, ['ANAsha Nair', 'RVRahul Verma', 'RVRahul Verma']);
    assert.deepEqual(info.filters, ['Active 3', 'Not started 1', 'Completed 1', 'All 4']);
    assert.deepEqual(info.friends, ['Rahul Verma:owes you', 'Asha Nair:owes you', 'Karan Mehta:₹30,000 paid']);
    assert.deepEqual(info.reminders, ['https://wa.me/919876543210', 'https://wa.me/']);
    assert.deepEqual(info.monthRows, ['Rahul Verma · #3 of 12', 'Asha Nair · #4 of 8']);
    assert.equal(info.monthLabel.trim(), 'Due in December 2026');
    assert.equal(info.gotBtn, 'Got #3');

    // Laptop: list and side panel side by side, hero stats in one row.
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { main: r('.emt-main'), side: r('.fem-side'), stat1: r('.emt-stat:nth-child(1)'), stat4: r('.emt-stat:nth-child(4)'), width: document.documentElement.scrollWidth };
    });
    assert.ok(box.side.left > box.main.right, 'side panel beside the list ' + JSON.stringify(box));
    assert.ok(Math.abs(box.side.width - 340) < 2, 'side panel is 340px wide: ' + box.side.width);
    assert.equal(Math.round(box.stat1.top), Math.round(box.stat4.top));
    assert.ok(box.width <= 1280, 'no horizontal overflow on laptop');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'fem-laptop.png'), fullPage: true });

    // Pick a friend from the panel, then clear it.
    await page.click('.fem-frow:nth-child(1) .fem-fpick');
    assert.deepEqual(await page.$$eval('.emt-card .emt-name', n => n.map(x => x.textContent)), ['iPhone 16 for Rahul', 'Bike for Rahul']);
    assert.ok(await page.$('.fem-showall'));
    await page.click('.fem-showall');
    assert.equal(await page.$$eval('.emt-card', n => n.length), 3);

    // Schedule, menu and the pay pop-up.
    await page.evaluate(() => friendEmiToggle(1));
    assert.equal(await page.$$eval('#emiCard1 .emt-srows .emt-srow', rows => rows.length), 12);
    assert.match(await page.$eval('#emiCard1 .emt-srows .emt-srow .emt-due small', el => el.textContent), /^got /);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'fem-schedule.png'), fullPage: true });
    await page.click('#emiCard2 .emt-menu-btn');
    assert.equal(await page.$$eval('#emiCard2 .emt-mi', items => items.map(i => i.textContent.trim()).join('|')), 'Edit EMI|Show only Asha|Add to credit card|Bulk edit amount|Download PDF|Delete EMI');
    await page.click('.emt-search');
    assert.equal(await page.$('#emiCard2 .emt-menu'), null, 'menu closes on outside click');
    await page.click('#emiCard2 .emt-menu-btn');
    await page.click('#emiCard2 .emt-mi:nth-child(2)');
    assert.deepEqual(await page.$$eval('.emt-card .emt-name', n => n.map(x => x.textContent)), ['Laptop – Asha']);
    await page.evaluate(() => friendEmiPick(''));

    await page.click('#emiCard2 .emt-btn');
    assert.equal(await page.$eval('#modal .modal-title', el => el.textContent), 'Record #3 from Asha');
    assert.match(await page.$eval('#femPayCta', el => el.textContent), /^Mark received · ₹8,000/);
    await page.$eval('#payAmt', el => { el.value = '7000'; el.dispatchEvent(new Event('input')); });
    assert.match(await page.$eval('#femPayHint', el => el.textContent), /₹1,000(\.00)? short of the EMI · 40 days after the due date/);
    await page.evaluate(() => doPayInstallment(203, 2));
    const pay = await page.evaluate(() => __calls.find(c => c[0] === '/api/emi/installments/203/pay'));
    assert.equal(pay[1].body.paid_amount, 7000);
    assert.equal(await page.$eval('#modal', el => el.innerHTML), '');
    // A received installment offers "Mark as not received".
    await page.evaluate(() => showFriendEmiPayModal(201));
    assert.equal(await page.$eval('#modal .modal-title', el => el.textContent), 'Received · #1');
    assert.ok(await page.$('#modal .emt-unpay'));
    await page.evaluate(() => closeModal());

    // Edit info shows the friend fields and saves the number.
    await page.evaluate(() => showEditEmiInfoModal(1));
    assert.equal(await page.$eval('#editEmiPhone', el => el.value), '9876543210');
    await page.$eval('#editEmiPhone', el => { el.value = '91234 56789'; });
    await page.evaluate(() => doEditEmiInfo(1));
    const edit = await page.evaluate(() => __calls.find(c => c[0] === '/api/emi/records/1' && c[1] && c[1].method === 'PUT'));
    assert.deepEqual([edit[1].body.friend_name, edit[1].body.friend_phone, 'planner_advance_month' in edit[1].body], ['Rahul Verma', '9123456789', false]);

    // New friend EMI form.
    await page.evaluate(() => showAddFriendEmiModal());
    await page.$eval('#femi_name', el => { el.value = 'Watch for Asha'; });
    await page.$eval('#femi_friend', el => { el.value = 'Asha Nair'; });
    await page.$eval('#femi_principal', el => { el.value = '12000'; });
    await page.click('.fem-chip[data-n="6"]');
    assert.match(await page.$eval('#femi_preview', el => el.textContent), /Asha pays ₹2,000(\.00)? × 6/);
    await page.select('#femi_card', '2');
    await page.evaluate(() => doSaveFriendEmi());
    const created = await page.evaluate(() => __calls.find(c => c[0] === '/api/emi/records' && c[1] && c[1].method === 'POST'));
    assert.deepEqual([created[1].body.for_friend, created[1].body.friend_name, created[1].body.credit_card_id, created[1].body.monthly_emi, created[1].body.tenure_months], [1, 'Asha Nair', 2, 2000, 6]);
    assert.ok(await page.evaluate(() => __calls.some(c => c[0] === '/api/emi/records/99/activate')));

    // Month navigation.
    await page.evaluate(() => friendEmiChangeMonth(1));
    assert.match(await page.$eval('.fem-mlabel', el => el.textContent), /Due in January 2027/);
    assert.equal(await page.$$eval('.fem-mrow', rows => rows.length), 3);
    await page.evaluate(() => friendEmiGoToMonth('2026-12'));

    // Phone: single column, no sideways scroll.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.evaluate(() => { _friendEmiExpandedId = 1; renderFriendEmiTracker(); });
    const phone = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, side: document.querySelector('.fem-side').getBoundingClientRect().top, main: document.querySelector('.emt-main').getBoundingClientRect().bottom, firstCard: document.querySelector('.emt-card').getBoundingClientRect().top }));
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone: ' + phone.width);
    assert.ok(phone.side >= phone.main, 'side panel below the list on phone');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'fem-phone.png'), fullPage: true });

    assert.deepEqual(errors, []);
    console.log('Friend EMIs design check passed', JSON.stringify({ firstCardTopOnPhone: Math.round(phone.firstCard) }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
