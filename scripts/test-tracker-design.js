// Renders the Tracker workspace (daily trackers + expense buckets) with sample data in a headless browser and
// checks layout, the calendar and the pop-ups. Usage: node scripts/test-tracker-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/tracker-ui.js');

const trackers = [
  { id: 1, name: 'Milk', unit: 'L', price_per_unit: 64, default_qty: 1.5, is_active: true, auto_add_to_expense: true, expense_bank_account_id: 1, expense_category: 'Groceries', current_month_total: 2976, current_month_days: 31 },
  { id: 2, name: 'Newspaper', unit: 'paper', price_per_unit: 8, default_qty: 1, is_active: true, auto_add_to_expense: false, expense_bank_account_id: null, expense_category: '', current_month_total: 248, current_month_days: 31 },
  { id: 3, name: 'Water can', unit: 'can', price_per_unit: 40, default_qty: 0.5, is_active: false, auto_add_to_expense: false, expense_bank_account_id: null, expense_category: '', current_month_total: 100, current_month_days: 5 },
];
const decEntries = [];
for (let d = 1; d <= 31; d++) {
  const date = `2026-12-${String(d).padStart(2, '0')}`;
  const qty = d === 5 ? 2 : d === 6 ? 0 : 1.5;
  decEntries.push({ entry_date: date, quantity: qty, amount: qty * 64, is_auto: d === 5 || d === 6 ? 0 : 1, added_to_expense: 0, price_per_unit: 64, unit: 'L', tracker_name: 'Milk' });
}
const summaries = {
  '2026-12': { days: 31, total_qty: 46, total_amount: 2944, auto_days: 29, edited_days: 2, added_to_expense: 0 },
  '2026-11': { days: 30, total_qty: 45, total_amount: 2880, auto_days: 30, edited_days: 0, added_to_expense: 0 },
  '2026-10': { days: 31, total_qty: 46.5, total_amount: 2976, auto_days: 31, edited_days: 0, added_to_expense: 1 },
};
const buckets = [
  { id: 11, name: 'Axis ELSS SIP', start_date: '2024-04-01', end_date: null, is_tax_saver: true, is_active: true, total_amount: 105000, expense_count: 21, template_count: 1 },
  { id: 12, name: 'Term insurance', start_date: '2022-01-10', end_date: '2052-01-10', is_tax_saver: false, is_active: true, total_amount: 180000, expense_count: 5, template_count: 1 },
  { id: 13, name: 'Old gym', start_date: '2021-01-01', end_date: '2022-01-01', is_tax_saver: false, is_active: false, total_amount: 12000, expense_count: 12, template_count: 0 },
];
const bucketEntries = [
  { id: 101, name: 'SIP', entry_type: 'SIP', entry_date: '2024-04-05', amount: 5000, is_template: true, is_auto_generated: false, auto_add_enabled: true, auto_add_frequency: 'monthly', auto_add_day: 5, auto_add_interval_months: 1, reminder_enabled: true, reminder_days_before: 2, reminder_frequency: 'once', reminder_silent: false },
  { id: 102, name: 'SIP', entry_type: 'SIP', entry_date: '2026-12-05', amount: 5000, is_template: false, is_auto_generated: true, auto_add_enabled: false, auto_add_frequency: 'none', reminder_enabled: false },
  { id: 103, name: 'SIP', entry_type: 'SIP', entry_date: '2026-11-05', amount: 5000, is_template: false, is_auto_generated: true, auto_add_enabled: false, auto_add_frequency: 'none', reminder_enabled: false },
  { id: 104, name: 'Lump sum', entry_type: 'Investment', entry_date: '2025-03-20', amount: 20000, is_template: false, is_auto_generated: false, auto_add_enabled: false, auto_add_frequency: 'none', reminder_enabled: true, reminder_days_before: 1 },
];

// Pure helpers first.
{
  assert.equal(ui.rateLine(trackers[0]), '₹64.00 / L · 1.5 L/day');
  assert.equal(ui.stepFor(1.5), 0.5);
  assert.equal(ui.stepFor(0.5), 0.25);
  assert.deepEqual(ui.trackerHero(trackers), { total: 3224, active: 2, count: 3 });
  assert.deepEqual(ui.lastMonths('2026-02', 3), ['2025-12', '2026-01', '2026-02']);
  assert.equal(ui.addMonthKey('2026-12', 1), '2027-01');
  assert.equal(ui.shortDate('2026-12-20'), "20 Dec '26");
  const cells = ui.calendarCells(2026, 12, decEntries.slice(0, 28), '2026-12-28');
  assert.equal(cells.filter(c => c.blank).length, 1, 'Dec 2026 starts on a Tuesday');
  assert.deepEqual(cells.slice(1, 8).map(c => c.state), ['auto', 'auto', 'auto', 'auto', 'edited', 'zero', 'auto']);
  assert.equal(cells.find(c => c.day === 28).isToday, true);
  assert.equal(cells.find(c => c.day === 29).state, 'future');
  assert.equal(ui.calendarCells(2026, 12, [], '2026-12-28')[3].state, 'missing');
  assert.deepEqual(ui.bucketList(buckets, 'all', '').map(b => b.id), [12, 11, 13]);
  assert.deepEqual(ui.bucketList(buckets, 'tax', '').map(b => b.id), [11]);
  assert.deepEqual(ui.bucketList(buckets, 'active', 'term').map(b => b.id), [12]);
  assert.equal(ui.freqValue(bucketEntries[0]), 'monthly');
  assert.equal(ui.freqValue({ auto_add_enabled: 1, auto_add_frequency: 'monthly', auto_add_interval_months: 12 }), 'monthly:12');
  assert.deepEqual(ui.freqBody('monthly:6', '2026-01-31'), { auto_add_enabled: 1, auto_add_frequency: 'monthly', auto_add_interval_months: 6, auto_add_day: 28 });
  assert.deepEqual(ui.freqBody('none', '2026-01-31').auto_add_enabled, 0);
  assert.equal(ui.repeatLabel(bucketEntries[0]), "Monthly on day 5 · from 5 Apr '24");
  const st = ui.bucketStats(bucketEntries, '2026-12-30');
  assert.deepEqual([st.total, st.thisYear, st.recurringMonthly, st.actual.map(e => e.id)], [30000, 10000, 5000, [102, 103, 104]]);
  assert.equal(ui.perMonth({ amount: 12000, auto_add_enabled: 1, auto_add_frequency: 'monthly', auto_add_interval_months: 12 }), 1000);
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
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'tracker.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/tracker-ui.js' });
    await page.addScriptTag({ content: `
      setCurrencyPrefs({currency_code:'INR'});
      window.__t=${JSON.stringify(trackers)};window.__e=${JSON.stringify(decEntries)};window.__s=${JSON.stringify(summaries)};
      window.__b=${JSON.stringify(buckets)};window.__be=${JSON.stringify(bucketEntries)};window.__calls=[];
      let _bankAccounts=[];let _expenseCategories=[];
      loadExpenseCategories=async()=>{_expenseCategories=['Groceries','Food'];};
      downloadTrackerMonthPdf=(...a)=>{window.__pdf=a;};downloadTrackersOverviewPdf=(...a)=>{window.__pdf=a;};
      api=async(url,options)=>{__calls.push([url,options]);const c=x=>JSON.parse(JSON.stringify(x));
        if(url==='/api/trackers'&&!options)return {trackers:c(__t)};
        if(url==='/api/expense-buckets'&&!options)return {buckets:c(__b)};
        if(url==='/api/banks')return {accounts:[{id:1,bank_name:'HDFC',account_name:'Salary',is_default:1},{id:2,bank_name:'SBI',account_name:''}]};
        let m=url.match(/^\\/api\\/trackers\\/(\\d+)\\/summary\\?year=(\\d+)&month=(\\d+)$/);
        if(m){const k=m[2]+'-'+String(m[3]).padStart(2,'0');return {summary:m[1]==='1'?c(__s[k]||{days:0,total_amount:0}):{days:0,total_amount:m[1]==='2'?248:0}};}
        m=url.match(/^\\/api\\/trackers\\/1\\/entries\\?year=2026&month=12$/);if(m)return {entries:c(__e)};
        if(/^\\/api\\/trackers\\/\\d+\\/entries\\?/.test(url))return {entries:[]};
        if(url==='/api/expense-buckets/11/entries'&&!options)return {entries:c(__be)};
        if(/^\\/api\\/expense-buckets\\/\\d+\\/entries$/.test(url)&&!options)return {entries:[]};
        if(/autofill/.test(url))return {success:true,filled:0};
        if(/month-expense/.test(url))return {success:true,amount:2880};
        return {success:true,id:99};};
      toast=(m)=>{window.__toast=m;};
      todayStr=()=> '2026-12-30';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (loadTracker|renderTrackerGrid|renderTrackerDetail|showTrackerModal|renderExpenseBucketGrid|renderExpenseBucketDetail|showExpenseBucketEntryModal|openTrackerDetail)\(/.test(app), 'app.js no longer defines the tracker page');
    assert.ok(/fixedDepositFilteredRows/.test(app), 'fixed deposit code stays in app.js');
    await page.evaluate(() => loadTracker());
    await page.waitForSelector('.trk-hero');

    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.textContent.replace(/\s+/g, ' ').trim()));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => (u instanceof RegExp ? false : c[0] === u) && (!m || (c[1] && c[1].method === m))), url, method);
    const callsTo = (re, method) => page.evaluate((src, m) => __calls.filter(c => new RegExp(src).test(c[0]) && (!m || (c[1] && c[1].method === m))), re, method);
    const tick = (ms = 80) => new Promise(r => setTimeout(r, ms));
    const pop = () => page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { cls: el.className, w: r.width, h: r.height }; });
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };

    // Head + daily list.
    assert.equal(await text('.trk-head h2'), 'Tracker workspace');
    assert.deepEqual(await texts('.trk-modes .emt-seg'), ['Daily trackers', 'Expense buckets']);
    assert.equal(await text('.trk-htitle small'), 'DAILY TRACKERS · DEC 2026');
    assert.equal(await text('.trk-htitle h1'), '₹3,224');
    assert.match(await text('.trk-htitle span'), /^2 active · 3 trackers/);
    assert.deepEqual(await texts('.trk-card:not(.trk-add) .trk-card-name b'), ['Milk', 'Newspaper', 'Water can']);
    assert.deepEqual(await texts('.trk-card:not(.trk-add) .trk-pill'), ['ACTIVE', 'ACTIVE', 'PAUSED']);
    assert.equal(await text('.trk-card:nth-child(1) .trk-card-name small'), '₹64.00 / L · 1.5 L/day');
    assert.equal(await text('.trk-card:nth-child(1) .trk-card-amt small'), 'Dec 2026 · 31 days · auto-adds');
    assert.equal(await text('.trk-card:nth-child(1) .trk-av'), 'MI');
    await page.waitForFunction(() => document.querySelectorAll('.trk-card:nth-child(1) .trk-spark rect').length === 6);
    assert.deepEqual(await page.$$eval('.trk-card:nth-child(1) .trk-spark rect', r => r.map(x => x.getAttribute('fill'))), ['#1B5E3F', '#1B5E3F', '#1B5E3F', '#1B5E3F', '#1B5E3F', '#C27C0E']);
    assert.equal(await page.$eval('.trk-card:nth-child(1) .trk-card-edit', el => getComputedStyle(el).opacity), '0');
    assert.equal(await text('.trk-add b'), '+ Newspaper, maid, water can…');
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { c1: r('.trk-card:nth-child(1)'), c2: r('.trk-card:nth-child(2)'), hero: r('.trk-hero') };
    });
    assert.equal(Math.round(box.c1.top), Math.round(box.c2.top));
    assert.ok(box.hero.height < 150, 'compact hero: ' + box.hero.height);
    assert.ok(box.c1.height < 120, 'compact tracker card: ' + box.c1.height);
    await noOverflow(1280, 'laptop list');
    await page.click('[data-act="pdf-overview"]');
    assert.deepEqual(await page.evaluate(() => window.__pdf), [2026, 12]);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-laptop-list.png'), fullPage: true });

    // Tracker detail.
    await page.click('.trk-card:nth-child(1)');
    await page.waitForSelector('.trk-cal .trk-day:not(.is-blank)');
    assert.ok(await lastCall('/api/trackers/1/autofill', 'POST'), 'opening a tracker auto-fills the month');
    assert.equal(await text('.trk-dtitle h1'), 'Milk');
    assert.deepEqual((await texts('.trk-mchip b')).slice(0, 3), ['Dec 2026', 'Nov 2026', 'Oct 2026']);
    assert.deepEqual((await texts('.trk-mchip small')).slice(0, 3), ['Current month', 'Ready to add', 'Added ✓']);
    assert.ok(await page.$('.trk-mchip.is-on:first-child'));
    assert.deepEqual(await texts('.trk-kpi small'), ['DECEMBER 2026', 'QUANTITY', 'AUTO DAYS', 'EDITED']);
    assert.deepEqual(await texts('.trk-kpi > b'), ['₹2,944', '46 L', '29', '2']);
    assert.equal(await page.$eval('.trk-toexp', el => el.disabled), true, 'current month cannot go to Expenses yet');
    assert.deepEqual(await texts('.trk-dow'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    assert.equal(await page.$$eval('.trk-day.is-blank', n => n.length), 1);
    assert.equal(await page.$$eval('.trk-day:not(.is-blank)', n => n.length), 31);
    assert.equal(await page.$eval('.trk-day[data-date="2026-12-05"]', el => el.className), 'trk-day is-edited');
    assert.equal(await page.$eval('.trk-day[data-date="2026-12-06"]', el => el.className), 'trk-day is-zero');
    assert.equal(await page.$eval('.trk-day[data-date="2026-12-31"]', el => el.className), 'trk-day is-future');
    assert.ok(await page.$('.trk-day.is-today[data-date="2026-12-30"] .trk-dn i'));
    assert.equal(await text('.trk-day[data-date="2026-12-05"] b'), '2');
    assert.equal(await text('.trk-day[data-date="2026-12-05"] small'), '₹128');
    assert.ok(await page.$('[data-act="reset-month"]'));
    const cal = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { d1: r('.trk-day[data-date="2026-12-01"]'), d2: r('.trk-day[data-date="2026-12-02"]'), card: r('.trk-calcard') }; });
    assert.equal(Math.round(cal.d1.top), Math.round(cal.d2.top));
    assert.ok(cal.card.height < 520, 'compact calendar: ' + cal.card.height);
    await noOverflow(1280, 'laptop detail');
    await page.click('[data-act="pdf-month"]');
    assert.deepEqual(await page.evaluate(() => window.__pdf), [1, 'Milk', 2026, 12]);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-laptop-detail.png'), fullPage: true });

    // Day pop-up: stepper, multiples, apply to next days.
    await page.click('.trk-day[data-date="2026-12-05"]');
    await page.waitForSelector('#trkDayQty');
    assert.match((await pop()).cls, /pln-modal skd-modal trk-modal/);
    assert.equal(await page.$eval('#trkDayQty', el => el.value), '2');
    assert.equal(await page.$eval('#trkDayQty', el => el.step), '0.5');
    assert.deepEqual(await texts('.trk-mults .pln-qchip'), ['Skip', '½× 0.75', '1×', '1.5× 2.25', '2× 3', '3× 4.5']);
    assert.ok(await page.$('#trkDefault'), 'edited day offers Back to default');
    await page.click('#trkPlus');
    assert.equal(await page.$eval('#trkDayQty', el => el.value), '2.5');
    assert.equal(await text('#trkCalc'), '2.5 × ₹64.00 = ₹160.00');
    assert.equal(await text('#trkMain'), 'Save · ₹160');
    await page.click('.trk-mults [data-mult="2"]');
    assert.equal(await page.$eval('#trkDayQty', el => el.value), '3');
    assert.ok(await page.$('.trk-mults [data-mult="2"].is-on'));
    await page.$eval('#trkApply', el => { el.value = '2'; });
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-pop-day.png') });
    await page.click('#trkMain');
    await tick(150);
    const posts = await callsTo('^/api/trackers/1/entries$', 'POST');
    assert.deepEqual(posts.map(c => c[1].body), [{ date: '2026-12-05', qty: 3, is_auto: 0 }, { date: '2026-12-06', qty: 3, is_auto: 0 }, { date: '2026-12-07', qty: 3, is_auto: 0 }]);
    assert.equal(await page.$eval('#modalOverlay', el => el.style.display), 'none');

    // Back to default.
    await page.click('.trk-day[data-date="2026-12-06"]');
    await page.waitForSelector('#trkDefault');
    assert.equal(await page.$eval('#trkDayQty', el => el.value), '0');
    await page.click('#trkDefault');
    await tick(150);
    assert.deepEqual((await callsTo('^/api/trackers/1/entries$', 'POST')).pop()[1].body, { date: '2026-12-06', qty: 1.5, is_auto: 1 });

    // Reset month.
    await page.click('[data-act="reset-month"]');
    await page.waitForSelector('.skd-confirm');
    assert.match(await text('.skd-confirm'), /Set 2 edited days back to the default 1.5 L/);
    const before = (await callsTo('^/api/trackers/1/entries$', 'POST')).length;
    await page.click('#trkMain');
    await tick(200);
    const resets = (await callsTo('^/api/trackers/1/entries$', 'POST')).slice(before).map(c => c[1].body);
    assert.deepEqual(resets, [{ date: '2026-12-05', qty: 1.5, is_auto: 1 }, { date: '2026-12-06', qty: 1.5, is_auto: 1 }]);

    // November: ready to add → To Expenses pop-up.
    await page.click('.trk-mchip[data-key="2026-11"]');
    await page.waitForFunction(() => document.querySelector('.trk-kpi small')?.textContent === 'NOVEMBER 2026');
    assert.equal(await page.$eval('.trk-toexp', el => el.disabled), false);
    assert.equal(await page.$$eval('.trk-day.is-missing', n => n.length), 30);
    await page.click('.trk-toexp');
    await page.waitForSelector('.trk-choice');
    assert.equal(await text('.trk-amt b'), '₹2,880.00');
    assert.deepEqual(await texts('.trk-opt b'), ['Same month', 'Next month']);
    assert.equal(await page.$eval('#trkExpBank', el => el.value), '1');
    assert.equal(await page.$eval('#eCategory', el => el.value), 'Groceries');
    await page.click('.trk-opt[data-month="2026-12"]');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-pop-toexp.png') });
    await page.click('#trkMain');
    await tick(150);
    assert.deepEqual((await lastCall('/api/trackers/1/month-expense', 'POST'))[1].body, { year: 2026, month: 11, expense_month: '2026-12', expense_category: 'Groceries', bank_account_id: 1 });
    assert.equal(await page.evaluate(() => window.__toast), '₹2,880.00 added to Expenses');

    // Tracker pop-up: presets and estimate.
    await page.click('.trk-dhero [data-act="edit-tracker"]');
    await page.waitForSelector('#trkName');
    assert.equal(await page.$eval('#trkName', el => el.value), 'Milk');
    assert.match(await text('#trkEst'), /About a month at default: ₹2,880/);
    assert.ok(await page.$('#trkDel'));
    assert.equal(await page.$eval('#trkAuto', el => el.checked), true);
    await page.evaluate(() => closeModal());
    await page.click('[data-act="back"]');
    await page.click('.trk-hero [data-act="add-tracker"]');
    await page.waitForSelector('.trk-presets');
    assert.deepEqual(await texts('.trk-presets .pln-qchip'), ['Milk', 'Newspaper', 'Water can', 'Maid', 'Bread']);
    await page.click('.trk-presets [data-preset="1"]');
    assert.deepEqual(await page.evaluate(() => ['trkName', 'trkUnit', 'trkPrice', 'trkQty'].map(i => document.getElementById(i).value)), ['Newspaper', 'paper', '8', '1']);
    assert.match(await text('#trkEst'), /₹240/);
    assert.deepEqual(await page.$$eval('#trkBank option', o => o.map(x => x.textContent)), ["Don't deduct", 'HDFC · Salary (default)', 'SBI']);
    const tp = await pop();
    assert.ok(tp.w <= 440 && tp.h < 640, 'compact tracker pop-up: ' + JSON.stringify(tp));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-pop-tracker.png') });
    await page.click('#trkMain');
    await tick(150);
    assert.deepEqual((await lastCall('/api/trackers', 'POST'))[1].body, { name: 'Newspaper', unit: 'paper', price_per_unit: 8, default_qty: 1, is_active: 1, auto_add_to_expense: 0, expense_bank_account_id: null, expense_category: null });

    // Buckets list.
    await page.click('.trk-modes [data-mode="bucket"]');
    await page.waitForSelector('.trk-bcard');
    assert.equal(await text('.trk-htitle small'), 'EXPENSE BUCKETS · ALL-TIME');
    assert.equal(await text('.trk-htitle h1'), '₹2,97,000');
    assert.deepEqual(await texts('.trk-hstats b'), ['3', '1']);
    assert.deepEqual(await texts('.trk-bcard:not(.trk-add) .trk-card-name b'), ['Term insurance', 'Axis ELSS SIP', 'Old gym']);
    assert.deepEqual(await page.$$eval('.trk-bcard:not(.trk-add)', n => n.map(x => x.className.split(' ')[1])), ['is-on', 'is-tax', 'is-off']);
    assert.deepEqual(await texts('.trk-bcard:nth-child(2) .trk-bchips em'), ['21 entries', '1 recurring', 'TAX SAVER']);
    assert.deepEqual(await texts('.trk-bcard:not(.trk-add) .trk-bfoot small'), ["Ends 10 Jan '52", 'Ongoing', "Ends 1 Jan '22"]);
    assert.equal(await page.$$eval('.trk-bcard:nth-child(3) [data-act="add-entry"]', n => n.length), 0, 'closed bucket has no + Expense');
    await page.click('.trk-btools [data-f="tax"]');
    assert.deepEqual(await texts('.trk-bcard:not(.trk-add) .trk-card-name b'), ['Axis ELSS SIP']);
    await page.click('.trk-btools [data-f="all"]');
    await page.type('#trkBucketSearch', 'gym');
    assert.deepEqual(await texts('.trk-bcard:not(.trk-add) .trk-card-name b'), ['Old gym']);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'trkBucketSearch');
    await page.$eval('#trkBucketSearch', el => { el.value = ''; el.dispatchEvent(new Event('input')); });
    await noOverflow(1280, 'laptop buckets');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-laptop-buckets.png'), fullPage: true });

    // Bucket pop-up.
    await page.click('.trk-hero [data-act="add-bucket"]');
    await page.waitForSelector('#trkBName');
    await page.type('#trkBName', 'School fees');
    await page.$eval('#trkBStart', el => { el.value = '2026-04-01'; });
    await page.$eval('#trkBEnd', el => { el.value = '2026-03-01'; });
    await page.click('#trkMain');
    assert.equal(await text('#trkErr'), 'The end date is before the start date.');
    await page.$eval('#trkBEnd', el => { el.value = ''; });
    await page.click('.trk-sw:has(#trkBTax)');
    await page.click('#trkMain');
    await tick(150);
    assert.deepEqual((await lastCall('/api/expense-buckets', 'POST'))[1].body, { name: 'School fees', start_date: '2026-04-01', end_date: null, is_tax_saver: 1, is_active: 1 });

    // Bucket detail.
    await page.click('.trk-bcard:nth-child(2)');
    await page.waitForSelector('.trk-erow');
    assert.equal(await text('.trk-dtitle h1'), 'Axis ELSS SIP');
    assert.equal(await text('.trk-dtitle .emt-hero-title span'), "since 1 Apr '24 · ongoing · tax saver");
    assert.deepEqual(await texts('.trk-kpi small'), ['BUCKET TOTAL', 'ENTRIES', 'THIS YEAR', 'RECURRING / MO']);
    assert.deepEqual(await texts('.trk-kpi > b'), ['₹30,000', '3', '₹10,000', '₹5,000']);
    assert.equal(await text('.trk-rrow .trk-rname small'), "Monthly on day 5 · from 5 Apr '24 · reminder");
    assert.deepEqual(await texts('.trk-erow:not(.is-total) .trk-edate'), ["5 Dec '26", "5 Nov '26", "20 Mar '25"]);
    assert.deepEqual(await texts('.trk-erow:not(.is-total) .trk-type'), ['SIP', 'SIP', 'Investment']);
    assert.equal(await page.$$eval('.trk-erow .trk-auto', n => n.length), 2);
    assert.equal(await page.$$eval('.trk-erow .trk-rem', n => n.length), 1);
    assert.equal(await text('.trk-erow.is-total > b'), '₹30,000');
    const bd = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { a: r('.trk-bdgrid > .trk-panel:nth-child(1)'), b: r('.trk-bdgrid > .trk-panel:nth-child(2)') }; });
    assert.equal(Math.round(bd.a.top), Math.round(bd.b.top), 'recurring and expenses side by side on laptop');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-laptop-bucket.png'), fullPage: true });

    // Entry pop-up: new expense.
    await page.click('.trk-dhero [data-act="add-entry"]');
    await page.waitForSelector('#trkEAmt');
    assert.deepEqual(await texts('.trk-types .pln-qchip'), ['Investment', 'SIP', 'Fee', 'Insurance', 'Subscription', 'Loan']);
    assert.deepEqual(await texts('.trk-freqs .pln-qchip'), ['One-time', 'Daily', 'Monthly', 'Quarterly', 'Half-yearly', 'Yearly']);
    assert.ok(await page.$('.trk-freqs [data-freq="none"].is-on'));
    await page.type('#trkEAmt', '7500');
    await page.type('#trkEName', 'Top-up');
    await page.click('.trk-types [data-type="Investment"]');
    await page.click('.trk-freqs [data-freq="monthly:3"]');
    await page.$eval('#trkEDate', el => { el.value = '2026-12-30'; el.dispatchEvent(new Event('input')); });
    assert.equal(await text('#trkEDateL'), 'Starts on');
    assert.match(await text('#trkEHint'), /day 28 every 3 months/);
    await page.click('.trk-sw:has(#trkERem)');
    assert.equal(await page.$eval('#trkERemF', el => el.hidden), false);
    const ep = await pop();
    assert.ok(ep.w <= 440 && ep.h < 700, 'compact entry pop-up: ' + JSON.stringify(ep));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-pop-entry.png') });
    await page.click('#trkMain');
    await tick(150);
    assert.deepEqual((await lastCall('/api/expense-buckets/11/entries', 'POST'))[1].body, {
      name: 'Top-up', entry_type: 'Investment', entry_date: '2026-12-30', amount: 7500,
      auto_add_enabled: 1, auto_add_frequency: 'monthly', auto_add_interval_months: 3, auto_add_day: 28,
      reminder_enabled: 1, reminder_days_before: 0, reminder_frequency: 'once', reminder_silent: 0,
    });

    // Edit an actual entry: no frequency. Edit the template: no One-time.
    await page.waitForSelector('.trk-erow');
    await page.click('.trk-erow:nth-child(1) [data-act="edit-entry"]');
    await page.waitForSelector('#trkEAmt');
    assert.equal(await page.$$eval('.trk-freqs', n => n.length), 0);
    assert.ok(await page.$('.trk-types [data-type="SIP"].is-on'));
    await page.evaluate(() => closeModal());
    await page.click('.trk-rrow [data-act="edit-entry"]');
    await page.waitForSelector('.trk-freqs');
    assert.deepEqual(await texts('.trk-freqs .pln-qchip'), ['Daily', 'Monthly', 'Quarterly', 'Half-yearly', 'Yearly']);
    assert.ok(await page.$('.trk-freqs [data-freq="monthly"].is-on'));
    assert.equal(await page.$eval('#trkERem', el => el.checked), true);
    assert.equal(await page.$eval('#trkERemDays', el => el.value), '2');
    await page.click('#trkMain');
    await tick(150);
    const put = await lastCall('/api/expense-buckets/11/entries/101', 'PUT');
    assert.equal(put[1].body.auto_add_frequency, 'monthly');
    assert.equal(put[1].body.auto_add_day, 5);

    // Delete entry confirm.
    await page.waitForSelector('.trk-erow');
    await page.click('.trk-erow:nth-child(3) [data-act="del-entry"]');
    await page.waitForSelector('.skd-confirm');
    assert.match(await text('.skd-confirm'), /Lump sum · ₹20,000 on 20 Mar '25/);
    await page.click('#trkMain');
    await tick(150);
    assert.ok(await lastCall('/api/expense-buckets/11/entries/104', 'DELETE'));

    // Import pop-up.
    await page.waitForSelector('.trk-dhero');
    await page.click('[data-act="import"]');
    await page.waitForSelector('#trkImpDrop');
    assert.equal(await page.$eval('#trkImpName', el => el.value), 'Axis ELSS SIP');
    await page.click('#trkMain');
    assert.equal(await text('#trkErr'), 'Pick a file first.');
    await page.evaluate(() => closeModal());

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await noOverflow(390, 'phone bucket detail');
    const pb = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { a: r('.trk-bdgrid > .trk-panel:nth-child(1)'), b: r('.trk-bdgrid > .trk-panel:nth-child(2)'), hero: r('.trk-dhero') }; });
    assert.ok(pb.b.top > pb.a.top + 10, 'panels stack on phone');
    assert.ok(pb.hero.height < 140, 'compact phone bucket hero: ' + pb.hero.height);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-phone-bucket.png'), fullPage: true });
    await page.click('[data-act="back"]');
    await noOverflow(390, 'phone buckets');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-phone-buckets.png'), fullPage: true });
    await page.click('.trk-modes [data-mode="daily"]');
    await noOverflow(390, 'phone list');
    const pl = await page.evaluate(() => ({ hero: document.querySelector('.trk-hero').getBoundingClientRect().height, card: document.querySelector('.trk-card').getBoundingClientRect().height, edit: getComputedStyle(document.querySelector('.trk-card-edit')).opacity }));
    assert.ok(pl.hero < 190, 'compact phone hero: ' + pl.hero);
    assert.ok(pl.card < 110, 'compact phone card: ' + pl.card);
    assert.equal(pl.edit, '1', 'edit button always visible on touch screens');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-phone-list.png'), fullPage: true });
    await page.click('.trk-card:nth-child(1)');
    await page.waitForSelector('.trk-cal .trk-day:not(.is-blank)');
    await noOverflow(390, 'phone detail');
    const pc = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { mon: r('.trk-dow:nth-child(1)'), sun: r('.trk-dow:nth-child(7)'), cal: r('.trk-cal'), day: r('.trk-day[data-date="2026-12-01"]'), amt: getComputedStyle(document.querySelector('.trk-day[data-date="2026-12-01"] small')).display };
    });
    assert.equal(Math.round(pc.mon.top), Math.round(pc.sun.top), 'seven columns fit the phone');
    assert.ok(pc.cal.right <= 390, 'calendar fits: ' + pc.cal.right);
    assert.ok(pc.day.height <= 48, 'compact phone day: ' + pc.day.height);
    assert.equal(pc.amt, 'none', 'day amount hidden on phones');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-phone-detail.png'), fullPage: true });
    await page.click('.trk-day[data-date="2026-12-10"]');
    await page.waitForSelector('#trkDayQty');
    const dp = await pop();
    assert.ok(dp.w <= 390, 'day pop-up fits the phone: ' + JSON.stringify(dp));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'trk-pop-phone.png') });
    await page.evaluate(() => closeModal());

    assert.deepEqual(errors, []);
    console.log('tracker design checks passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
