// Renders the Reports page with sample data in a headless browser: KPIs, the year → month → items drill-down, the category
// filter and pop-up, the scheduled switch, By category (sort + heatmap), Compare, Export (CSV + PDF payload) and the phone
// layout. Usage: node scripts/test-reports-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const RM = require('../public/js/reports-model.js');

const TODAY = '2026-12-31';
// [year, month, category, isExtra, amount, count, scheduledAmount, scheduledCount]
const rows = [];
const add = (y, m, c, x, a, n, s = 0, sn = 0) => rows.push([y, m, c, x, a, n, s, sn]);
for (const y of [2023, 2024, 2025, 2026]) {
  const g = { 2023: 1, 2024: 1.1, 2025: 1.25, 2026: 1.4 }[y];
  for (let m = 1; m <= 12; m++) {
    add(y, m, 'Groceries', 0, Math.round(8000 * g), 6);
    add(y, m, 'Rent', 0, Math.round(20000 * g), 1);
    if (m % 2 === 0) add(y, m, 'Dining', 1, Math.round(3000 * g), 3);
    if (m % 3 === 0) add(y, m, 'Fuel', 0, Math.round(4000 * g), 2);
  }
}
add(2024, 6, 'Plot', 0, 4000000, 1);            // one huge year → "Typical scale"
add(2026, 12, 'groceries ', 1, 1200, 1);         // case / space variant merges into Groceries
add(2026, 12, '', 0, 500, 1);                    // Uncategorised
add(2026, 11, 'Shopping', 1, 9000, 2);
for (const m of [1, 2, 3]) add(2027, m, 'Car EMI', 0, 15000, 1, 15000, 1); // scheduled (future) entries
const payload = { rows, categories: [{ name: 'Groceries', icon: '🥦' }, { name: 'Rent', icon: '🏠' }, { name: 'Plot', icon: '🏗' }], today: TODAY };
const decItems = [
  { id: 1, purchase_date: '2026-12-02', item_name: 'Big Basket', category: 'Groceries', amount: 6400, is_extra: 0, bank_label: 'HDFC' },
  { id: 2, purchase_date: '2026-12-05', item_name: 'Flat rent', category: 'Rent', amount: 28000, is_extra: 0 },
  { id: 3, purchase_date: '2026-12-12', item_name: 'Dinner out', category: 'Dining', amount: 4200, is_extra: 1 },
  { id: 4, purchase_date: '2026-12-15', item_name: 'Petrol', category: 'Fuel', amount: 5600, is_extra: 0 },
  { id: 5, purchase_date: '2026-12-20', item_name: 'Cake', category: 'groceries', amount: 1200, is_extra: 1 },
  { id: 6, purchase_date: '2026-12-22', item_name: 'Misc', category: '', amount: 500, is_extra: 0 },
  { id: 7, purchase_date: '2026-12-28', item_name: 'Veg market', category: 'Groceries', amount: 4800, is_extra: 0, subcategory: 'Vegetables' },
];

// Model first.
{
  const M = RM.prepare(payload);
  assert.deepEqual(M.years, [2023, 2024, 2025, 2026, 2027]);
  assert.equal(M.hasSched, true);
  assert.equal(M.cats.get('groceries').icon, '🥦');
  assert.equal(M.cats.get('groceries').name, 'Groceries');
  assert.equal(M.cats.get('__none').name, 'Uncategorised');
  assert.equal(M.cats.get('fuel').icon, '⛽', 'icon guessed from the name');
  assert.equal(M.cats.get('plot').color, RM.PALETTE[0], 'biggest lifetime category gets the first colour');
  const yr = RM.yearRows(M);
  assert.deepEqual(yr.map(y => y.year), [2023, 2024, 2025, 2026, 2027]);
  assert.equal(yr[4].future, true);
  assert.equal(yr[4].total, 45000);
  assert.equal(yr[0].total, 8000 * 12 + 20000 * 12 + 3000 * 6 + 4000 * 4);
  assert.equal(RM.hasOutlier(yr.map(y => y.total)), true);
  const noS = RM.prepare(payload, { sched: false });
  assert.deepEqual(noS.years, [2023, 2024, 2025, 2026], 'hiding scheduled drops 2027');
  const dec = RM.catRows(M, { years: [2026], month: 12 });
  assert.equal(dec.find(c => c.key === 'groceries').total, 11200 + 1200);
  const C = RM.compare(M, 2025, 2026, ['rent']);
  assert.ok(!C.rows.some(r => r.key === 'rent'), 'leave-out works');
  assert.equal(C.rows[0].key, 'groceries', 'biggest rise first');
  const mx = RM.matrix(M, { mode: 'month', year: 2026, keys: ['rent', 'fuel'] });
  assert.equal(mx.cols.length, 12);
  assert.equal(mx.rows[1].cells[0], 0);
  assert.equal(mx.rows[1].cells[2], 5600);
  assert.equal(RM.short(12345678), '₹1.23Cr');
  assert.equal(RM.short(250000), '₹2.5L');
  assert.equal(RM.short(1234567, '$'), '$1.23M');
  assert.equal(RM.short(-4500), '−₹4.5k');
  assert.equal(RM.csv([['a,b', 'q"x'], [1, null]]), '"a,b","q""x"\n1,');
  const K = RM.kpis(M, { lvl: 'year', y: 2026 }, {});
  assert.deepEqual(K.map(k => k.k), ['total', 'fair', 'extra', 'delta', 'pm', 'peak']);
  assert.equal(K[5].v, 'Dec');
}

(async () => {
  const shotDir = process.argv[2] || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1366, height: 1000, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main>');
    for (const css of ['app.css', 'reports.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/reports-model.js' });
    await page.addScriptTag({ path: 'public/js/reports-ui.js' });
    await page.addScriptTag({ content: `
      window.__p=${JSON.stringify(payload)};window.__items=${JSON.stringify(decItems)};window.__calls=[];window.__pdf=null;window.__printed=0;
      api=async(url)=>{__calls.push(url);const c=x=>JSON.parse(JSON.stringify(x));
        if(url==='/api/reports/summary')return c(__p);
        if(url==='/api/expenses?year=2026&month=12')return {expenses:c(__items)};
        if(/^\\/api\\/expenses\\?year=\\d+&month=\\d+$/.test(url))return {expenses:[]};
        return {error:'unexpected '+url};};
      toast=(m)=>{window.__toast=m;};
      downloadSharedWebReport=async(r,a,d)=>{window.__pdf=[r,a,d];};
      window.print=()=>{window.__printed++;};
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (loadReports|renderReportYears|drillToMonths|drillToExpenses|renderReportExpenses|printReport|rptSortArr)\(/.test(app), 'app.js no longer defines the old reports page');
    assert.ok(!/_rptYearsData|_reportChart|reportDrillYear/.test(app), 'old reports state is gone from app.js');
    assert.ok(/currentTab === 'reports'\) loadReports\(\)/.test(app), 'switchTab still loads the page');
    const html = fs.readFileSync('views/app.html', 'utf8');
    assert.ok(html.indexOf('/js/reports-ui.js') > 0 && html.indexOf('/js/reports-ui.js') < html.indexOf('/js/app.js'), 'reports-ui.js loads before app.js');
    assert.ok(html.indexOf('/js/reports-model.js') < html.indexOf('/js/reports-ui.js'));
    assert.ok(html.includes('/css/reports.css'));

    await page.evaluate(() => loadReports());
    await page.waitForSelector('.rpx-hero');

    const text = sel => page.$eval(sel, el => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 120) => new Promise(r => setTimeout(r, ms));
    const click = async sel => { await page.click(sel); await tick(); };
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const shot = async name => { if (shotDir) await page.screenshot({ path: path.join(shotDir, name), fullPage: true }); };

    // All years.
    assert.equal(await text('.rpx-hero h1'), 'Reports');
    assert.equal(await text('.rpx-crumbs'), 'All years');
    assert.deepEqual(await texts('.rpx-tabs button'), ['Over time', 'By category', 'Compare']);
    assert.equal(await page.$$eval('.rpx-kpi', els => els.length), 6);
    assert.deepEqual(await page.$$eval('.rpx-kpi', els => els.map(e => e.dataset.k)), ['spent', 'avg', 'big', 'growth', 'xshare', 'sched']);
    assert.equal(await text('.rpx-kpi[data-k="big"] b'), '2024');
    assert.equal(await text('.rpx-kpi[data-k="sched"] b'), '₹45k');
    assert.equal(await page.$$eval('.rpx-bar', els => els.length), 5);
    assert.ok(await page.$('.rpx-bar[data-v="2027"] .rpx-bs'), '2027 shows the hatched scheduled part');
    assert.ok(await page.$('[data-act="clip"]'), 'typical scale offered for the 2024 outlier');
    assert.deepEqual(await texts('.rpx-yrow.rpx-click .rpx-ybadge'), ['2027', '2026', '2025', '2024', '2023']);
    assert.ok((await text('.rpx-cpanel')).includes('Plot'));
    const hb = await page.evaluate(() => document.querySelector('.rpx-hero').getBoundingClientRect().height);
    assert.ok(hb < 140, 'compact hero: ' + hb);
    const kb = await page.evaluate(() => [...document.querySelectorAll('.rpx-kpi')].map(e => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(kb).size, 1, 'six KPIs on one row on desktop');
    await shot('rpx-all.png');
    // Typical scale caps the 2024 bar.
    const h2024 = async () => page.$eval('.rpx-bar[data-v="2024"] .rpx-bt', el => parseFloat(el.style.height));
    const h2023 = async () => page.$eval('.rpx-bar[data-v="2023"] .rpx-bt', el => parseFloat(el.style.height));
    assert.equal(await page.$eval('[data-act="clip"]', el => el.getAttribute('aria-pressed')), 'true', 'typical scale is on by default');
    assert.ok(await page.$('.rpx-bar[data-v="2024"] .rpx-cut'), 'cut marker on the capped bar');
    assert.equal(await h2024(), 100);
    const capped = await h2023();
    await click('[data-act="clip"]');
    assert.equal(await page.$('.rpx-cut'), null, 'true scale has no cut');
    assert.ok(capped > (await h2023()) * 3, 'other bars are much taller under the typical scale');
    await click('[data-act="clip"]');
    // Scheduled off.
    await click('.rpx-sw');
    assert.equal(await page.$$eval('.rpx-bar', els => els.length), 4);
    assert.equal(await text('.rpx-kpi[data-k="sched"] b'), 'hidden');
    assert.ok((await text('.rpx-foot')).includes('hidden'));
    await click('.rpx-sw');
    assert.equal(await page.$$eval('.rpx-bar', els => els.length), 5);

    // Year.
    await click('.rpx-yrow[data-v="2026"]');
    assert.equal(await text('.rpx-hero h1'), 'Reports · 2026');
    assert.equal(await text('.rpx-crumbs'), 'All years › 2026');
    assert.deepEqual(await page.$$eval('.rpx-kpi', els => els.map(e => e.dataset.k)), ['total', 'fair', 'extra', 'delta', 'pm', 'peak']);
    assert.equal(await text('.rpx-kpi[data-k="peak"] b'), 'Dec');
    assert.equal(await page.$$eval('.rpx-bar', els => els.length), 12);
    assert.equal(await page.$$eval('.rpx-mrow.rpx-click', els => els.length), 12);
    assert.ok(await page.$('.rpx-mrow .rpx-mix i'), 'category mix bar');
    await shot('rpx-year.png');

    // Month (via bar).
    await click('.rpx-bar[data-v="12"]');
    await page.waitForSelector('.rpx-irow');
    assert.equal(await text('.rpx-hero h1'), 'December 2026');
    assert.equal(await text('.rpx-crumbs'), 'All years › 2026 › December');
    assert.ok(await page.evaluate(() => __calls.includes('/api/expenses?year=2026&month=12')));
    assert.deepEqual(await texts('.rpx-irow .rpx-imain b'), ['Veg market', 'Misc', 'Cake', 'Petrol', 'Dinner out', 'Flat rent', 'Big Basket']);
    assert.equal(await text('.rpx-ifoot > span'), '7 items · ₹50,700');
    assert.deepEqual(await page.$$eval('.rpx-kpi', els => els.map(e => e.dataset.k)), ['total', 'fair', 'extra', 'dm', 'dy', 'pd']);
    assert.equal(await text('.rpx-kpi[data-k="total"] b'), '₹50,700');
    assert.ok(await page.$('.rpx-donut'));
    assert.ok((await texts('.rpx-dleg button')).length >= 5);
    assert.ok((await text('.rpx-irow:nth-child(1) .rpx-imain small')).includes('Vegetables'));
    await shot('rpx-month.png');
    // search
    await page.type('#rpxSearch', 'gro');
    await tick();
    assert.deepEqual(await texts('.rpx-irow .rpx-imain b'), ['Veg market', 'Cake', 'Big Basket']);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'rpxSearch', 'search keeps focus while typing');
    await page.evaluate(() => { const i = document.getElementById('rpxSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await tick();
    // type filter + sort
    await click('[data-act="mtype"][data-v="extra"]');
    assert.deepEqual(await texts('.rpx-irow .rpx-imain b'), ['Cake', 'Dinner out']);
    await click('[data-act="mtype"][data-v="all"]');
    await page.select('[data-act="msort"]', 'amount');
    await tick();
    assert.equal((await texts('.rpx-irow .rpx-imain b'))[0], 'Flat rent');
    // group by category
    await click('[data-act="mmode"][data-v="cats"]');
    const agg = await texts('.rpx-agg .rpx-imain b');
    assert.equal(agg[0], 'Rent');
    assert.ok(agg.includes('Uncategorised'));
    await click('.rpx-agg[data-v="groceries"]');
    assert.equal(await page.evaluate(() => ReportsUi.state.cat), 'groceries');
    assert.ok((await text('.rpx-chip')).includes('Groceries'));
    assert.deepEqual(await texts('.rpx-irow .rpx-imain b'), ['Big Basket', 'Veg market', 'Cake'], 'items filtered to the category (biggest first)');
    await click('[data-act="clearcat"]');
    // prev / next month
    await click('[data-act="mprev"]');
    assert.equal(await text('.rpx-hero h1'), 'November 2026');
    await click('[data-act="mnext"]');
    assert.equal(await text('.rpx-hero h1'), 'December 2026');
    assert.equal(await page.$eval('[data-act="mnext"]', el => el.disabled), false, 'Jan 2027 exists (scheduled)');

    // Category pop-up from the donut legend.
    await click('.rpx-dleg button');
    await page.waitForSelector('.rpx-pop');
    assert.equal(await text('#rpxPopT'), 'Rent');
    assert.equal(await page.$$eval('.rpx-pbars span', els => els.length), 12);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'rpx-x', 'focus moves into the pop-up');
    await shot('rpx-pop-cat.png');
    await click('[data-act="popfilter"]');
    assert.equal(await page.$('.rpx-pop'), null);
    assert.equal(await page.evaluate(() => ReportsUi.state.cat), 'rent');
    await click('.rpx-dleg button');
    assert.equal(await text('[data-act="popfilter"]'), 'Remove filter');
    await page.keyboard.press('Escape');
    await tick();
    assert.equal(await page.$('.rpx-pop'), null, 'Escape closes');
    await page.select('[data-act="catsel"]', '');
    await tick();
    assert.equal(await page.evaluate(() => ReportsUi.state.cat), null);

    // Breadcrumb back to all, then By category.
    await click('.rpx-crumb[data-act="all"]');
    assert.equal(await text('.rpx-hero h1'), 'Reports');
    await click('[data-act="view"][data-v="cat"]');
    const names = await texts('.rpx-crow:not(.rpx-hd) .rpx-cname b');
    assert.equal(names[0], 'Plot');
    assert.ok(names.includes('Car EMI'));
    await click('[data-act="csort"][data-v="name"]');
    const az = await texts('.rpx-crow:not(.rpx-hd) .rpx-cname b');
    assert.deepEqual(az, az.slice().sort((a, b) => a.localeCompare(b)));
    await click('[data-act="csort"][data-v="extra"]');
    assert.equal((await texts('.rpx-crow:not(.rpx-hd) .rpx-cname b'))[0], 'Dining');
    assert.equal(await page.$$eval('.rpx-heat .rpx-hc', els => els.length), 5, 'heatmap: one column per year');
    assert.ok((await text('.rpx-hmap')).includes('far bigger'), 'outlier note for Plot');
    await shot('rpx-cat.png');
    // category filter from the hero
    await page.select('[data-act="catsel"]', 'fuel');
    await tick();
    assert.deepEqual(await texts('.rpx-crow:not(.rpx-hd) .rpx-cname b'), ['Fuel']);
    await page.select('[data-act="catsel"]', '');
    await tick();

    // Compare.
    await click('[data-act="view"][data-v="cmp"]');
    assert.equal(await page.$eval('[data-act="ca"]', el => el.value), '2025');
    assert.equal(await page.$eval('[data-act="cb"]', el => el.value), '2026');
    assert.ok((await text('.rpx-cmpsum')).includes('BIGGEST RISE'));
    const withRent = await texts('.rpx-cmprow:not(.rpx-hd) .rpx-cname b');
    assert.ok(withRent.includes('Rent'));
    await page.select('[data-act="cex"]', 'rent');
    await tick();
    assert.ok(!(await texts('.rpx-cmprow:not(.rpx-hd) .rpx-cname b')).includes('Rent'), 'left out');
    await page.select('[data-act="ca"]', '2023');
    await tick();
    assert.equal(await page.evaluate(() => ReportsUi.state.ca), 2023);
    await shot('rpx-cmp.png');

    // Export.
    await click('[data-act="export"]');
    await page.waitForSelector('.rpx-scopes');
    assert.deepEqual(await texts('.rpx-scopes button b'), ['This view', 'Whole year', 'All years']);
    await shot('rpx-pop-export.png');
    const x = await page.evaluate(() => ReportsUi.buildExport());
    assert.equal(x.title, 'Expense Report - 2023 vs 2026');
    assert.equal(x.subtitle, 'Leaving out Rent');
    await click('[data-act="exscope"][data-v="all"]');
    await click('[data-act="pdf"]');
    await tick();
    const pdf = await page.evaluate(() => window.__pdf);
    assert.equal(pdf[0], 'printReport');
    assert.deepEqual(pdf[1], ['custom']);
    assert.equal(pdf[2].rptCustom.title, 'Expense Report - All Years');
    assert.deepEqual(pdf[2].rptCustom.tables.map(t => t.title), ['Yearly breakdown', 'By category']);
    assert.equal(pdf[2].rptCustom.tables[0].rows[0][0], '2027 (scheduled)');
    assert.equal(await page.$('.rpx-pop'), null, 'PDF closes the pop-up');
    // CSV
    await page.evaluate(() => { window.__csv = null; const o = URL.createObjectURL; URL.createObjectURL = b => { window.__csvBlob = b; return o.call(URL, b); }; HTMLAnchorElement.prototype.click = function () { window.__csv = this.download; }; });
    await click('[data-act="export"]');
    await click('[data-act="exscope"][data-v="year"]');
    await click('[data-act="csv"]');
    assert.equal(await page.evaluate(() => window.__csv), 'expense-report-2026.csv');
    const csvText = await page.evaluate(() => window.__csvBlob.text());
    assert.ok(csvText.includes('Monthly breakdown') && csvText.includes('December'));
    await click('[data-act="print"]');
    await tick(150);
    assert.equal(await page.evaluate(() => window.__printed), 1);

    // Phone.
    await click('[data-act="view"][data-v="time"]');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await tick(300);
    await noOverflow(390, 'phone all years');
    const pk = await page.evaluate(() => [...document.querySelectorAll('.rpx-kpi')].map(e => Math.round(e.getBoundingClientRect().top)));
    assert.equal(pk[0], pk[1]);
    assert.ok(pk[2] > pk[0], 'KPIs 2 per row on phone');
    const yh = await page.evaluate(() => document.querySelector('.rpx-yrow.rpx-click').getBoundingClientRect().height);
    assert.ok(yh <= 52, 'compact phone year row: ' + yh);
    await shot('rpx-phone-all.png');
    await page.evaluate(() => ReportsUi._goMonth(12, 2026));
    await page.waitForSelector('.rpx-irow');
    await noOverflow(390, 'phone month');
    await shot('rpx-phone-month.png');
    await click('[data-act="view"][data-v="cat"]');
    await noOverflow(390, 'phone categories');
    await shot('rpx-phone-cat.png');
    await click('[data-act="view"][data-v="cmp"]');
    await noOverflow(390, 'phone compare');
    await click('[data-act="export"]');
    const pp = await page.$eval('.rpx-pop', el => el.getBoundingClientRect().toJSON());
    assert.ok(pp.width <= 390 && Math.round(pp.bottom) === 844, 'export is a bottom sheet on phone');
    await shot('rpx-phone-export.png');

    assert.deepEqual(errors, []);
    console.log('reports design checks passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
