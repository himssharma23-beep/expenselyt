// Renders the School Kids page with sample kids in a headless browser and checks layout, tabs and pop-ups.
// Usage: node scripts/test-school-kids-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/school-kids-ui.js');

const cls = (id, kid_id, kid_name, school_name, academic_year, class_label, total_expense, expense_count) =>
  ({ id, kid_id, kid_name, school_name, academic_year, class_label, total_expense, expense_count, expected_monthly_fee: 0, bus_fee: 0, other_fee: 0, details: '' });
const rows = [
  cls(1, 1, 'Aarav Sharma', 'DPS Sector 45', '2024-25', 'UKG', 52000, 6),
  cls(2, 1, 'Aarav Sharma', 'DPS Sector 45', '2025-26', '1st', 61000, 7),
  cls(3, 1, 'Aarav Sharma', 'DPS Sector 45', '2026-27', '2nd', 23500, 4),
  cls(4, 2, 'Meera Sharma', 'Little Steps', '2026-27', 'Nursery', 18000, 2),
];
const overview = {
  kids: [
    { id: 1, kid_name: 'Aarav Sharma', age_years: 7, date_of_birth: '2019-06-14', details: '', total_expense: 136500, class_count: 3, class_rows: rows.slice(0, 3) },
    { id: 2, kid_name: 'Meera Sharma', age_years: 3, date_of_birth: '2023-02-02', details: '', total_expense: 18000, class_count: 1, class_rows: rows.slice(3) },
  ],
  class_rows: rows,
  grand_total: 154500,
};
const expenses = [
  { id: 31, kid_id: 1, class_id: 3, expense_date: '2026-04-05', item_name: 'Apr fees', amount: 6500, notes: '', add_to_expense: true },
  { id: 32, kid_id: 1, class_id: 3, expense_date: '2026-04-12', item_name: 'Books & stationery', amount: 7000, notes: 'Set of 9', add_to_expense: false },
  { id: 33, kid_id: 1, class_id: 3, expense_date: '2026-07-01', item_name: 'Bus fees Q2', amount: 6000, notes: '', add_to_expense: false },
  { id: 34, kid_id: 1, class_id: 3, expense_date: '2026-11-20', item_name: 'Zoo trip', amount: 4000, notes: '', add_to_expense: false },
  { id: 35, kid_id: 1, class_id: 2, expense_date: '2025-05-01', item_name: 'May fees', amount: 6000, notes: '', add_to_expense: false },
];
const detail1 = { kid: overview.kids[0], classes: rows.slice(0, 3).map(r => ({ ...r, month_summary: [], expected_annual_total: r.id === 3 ? 90000 : 0 })), expenses, total_expense: 136500 };

// Pure helpers first.
{
  assert.equal(ui.catOf('April tuition fees'), 'fees');
  assert.equal(ui.catOf('Bus fees'), 'transport');
  assert.equal(ui.catOf('School trip fees'), 'other');
  assert.equal(ui.catOf('Uniform + shoes'), 'books');
  assert.equal(ui.catOf('Annual photo'), 'other');
  assert.equal(ui.academicYearOf('2026-12-30'), 2026);
  assert.equal(ui.academicYearOf('2027-03-31'), 2026);
  assert.equal(ui.academicYearOf('2027-04-01'), 2027);
  assert.equal(ui.yearLabel(2026), '2026-27');
  assert.equal(ui.yearLabel(2099), '2099-00');
  assert.equal(ui.nextClassLabel('UKG'), '1st');
  assert.equal(ui.nextClassLabel('Class 5'), '6th');
  assert.equal(ui.nextClassLabel('12th'), '');
  assert.equal(ui.ageOf('2019-12-31', '2026-12-30'), 6);
  assert.equal(ui.ageOf('2019-12-30', '2026-12-30'), 7);
  assert.equal(ui.dateInYear('2027-03-31', 2026), true);
  assert.equal(ui.dateInYear('2026-03-31', 2026), false);
  const m = ui.buildSchoolModel(overview, '2026-12-30');
  assert.deepEqual(m.years.map(y => [y.label, y.total, y.isCurrent]), [['2026-27', 41500, true], ['2025-26', 61000, false], ['2024-25', 52000, false]]);
  assert.deepEqual(m.years[0].cells.map(c => c.classes.map(r => r.class_label)), [['2nd'], ['Nursery']]);
  assert.deepEqual(m.years[2].cells.map(c => c.classes.length), [1, 0]);
  assert.deepEqual(m.kids.map(k => [k.initials, k.latest.class_label, Math.round(k.share * 100)]), [['AS', '2nd', 88], ['MS', 'Nursery', 12]]);
  const st = ui.kidStats(m.kids[0], m.currentStart);
  assert.deepEqual([st.total, st.thisYear, st.avg, st.highest.class_label], [136500, 23500, 45500, '1st']);
  const sm = ui.classSummary(rows[2], expenses.filter(e => e.class_id === 3));
  assert.deepEqual(sm.split.map(c => c.amount), [6500, 7000, 6000, 4000]);
  assert.deepEqual(sm.months.map(x => x.amount), [13500, 0, 0, 6000, 0, 0, 0, 4000, 0, 0, 0, 0]);
  assert.equal(sm.months[11].key, '2027-03');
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
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/school-kids-ui.js' });
    await page.addScriptTag({ content: `
      setCurrencyPrefs({currency_code:'INR'});
      window.__ov=${JSON.stringify(overview)};window.__d1=${JSON.stringify(detail1)};window.__calls=[];
      let _bankAccounts=[];let _ccCards=[];let _expenseCategories=[];
      getCcCardsForForm=async()=>{_ccCards=[{id:4,card_name:'Millennia',bank_name:'HDFC',last4:'4321',default_discount_pct:1.5}];return _ccCards;};
      loadExpenseCategories=async()=>{_expenseCategories=['Education','Food'];};
      api=async(url,options)=>{__calls.push([url,options]);const c=x=>JSON.parse(JSON.stringify(x));
        if(url==='/api/school-kids'&&!options)return c(__ov);
        if(url==='/api/school-kids/1'&&!options)return c(__d1);
        if(url==='/api/school-kids/2'&&!options)return {kid:c(__ov.kids[1]),classes:[],expenses:[]};
        if(url==='/api/banks')return {accounts:[{id:1,bank_name:'HDFC',account_name:'Salary',is_default:1},{id:2,bank_name:'SBI',account_name:''}]};
        return {success:true,kid:{id:9},class_row:{id:9}};};
      toast=(m)=>{window.__toast=m;};
      todayStr=()=> '2026-12-30';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (renderSchoolKidsPage|loadSchoolKids|showSchoolKidModal)\(/.test(app), 'app.js no longer defines the School Kids page');
    assert.ok(!/let _schoolKidTab/.test(app));
    await page.evaluate(() => loadSchoolKids());
    await page.waitForSelector('.skd-hero');

    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.textContent.replace(/\s+/g, ' ').trim()));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);
    const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
    const pop = () => page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { cls: el.className, w: r.width, h: r.height }; });

    // Hero.
    assert.equal(await text('.skd-htitle small'), 'SCHOOL KIDS · ALL-TIME');
    assert.equal(await text('.skd-htitle h1'), '₹1,54,500');
    assert.equal(await text('.skd-htitle span'), '2 kids · 4 class records · 3 school years');
    assert.deepEqual(await texts('.skd-kcard .skd-kname b'), ['Aarav Sharma', 'Meera Sharma']);
    assert.equal(await text('.skd-kcard:nth-child(1) .skd-kname small'), 'Age 7 · born 14 Jun 2019');
    assert.deepEqual(await texts('.skd-kcard .skd-kcls'), ['2nd · 2026-27', 'Nursery · 2026-27']);
    assert.deepEqual(await texts('.skd-kcard .skd-ktag'), ['TAP TO VIEW', 'TAP TO VIEW']);
    assert.equal(await page.$eval('.skd-kcard:nth-child(1) .skd-kbar i', el => el.style.width), '88%');

    // Overview: year by year.
    assert.deepEqual(await texts('.skd-tabs .emt-seg'), ['Overview']);
    assert.deepEqual(await texts('.skd-yrow:not(.skd-yhead):not(.skd-yfoot) .skd-ylabel'), ['2026-27CURRENT', '2025-26', '2024-25']);
    assert.equal(await page.$$eval('.skd-ycell.is-none', n => n.length), 2);
    assert.deepEqual(await texts('.skd-yfoot .skd-ft'), ['₹1,36,500', '₹18,000']);
    assert.equal(await text('.skd-yfoot .skd-yt'), '₹1,54,500');
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { k1: r('.skd-kcard:nth-child(1)'), k2: r('.skd-kcard:nth-child(2)'), hero: r('.skd-hero'), width: document.documentElement.scrollWidth };
    });
    assert.equal(Math.round(box.k1.top), Math.round(box.k2.top));
    assert.ok(box.hero.height < 260, 'compact hero: ' + box.hero.height);
    assert.ok(box.width <= 1280);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-laptop-overview.png'), fullPage: true });

    // Kid detail.
    await page.click('.skd-kcard:nth-child(1)');
    assert.deepEqual(await texts('.skd-tabs .emt-seg'), ['Overview', 'Aarav']);
    assert.equal(await text('.skd-kcard:nth-child(1) .skd-ktag'), 'SELECTED');
    assert.deepEqual(await texts('.skd-kpi span'), ['TOTAL', 'THIS YEAR', 'AVERAGE / YEAR', 'HIGHEST']);
    assert.deepEqual(await texts('.skd-kpi b'), ['₹1,36,500', '₹23,500', '₹45,500', '₹61,000']);
    assert.equal(await text('.skd-kpi.is-high small'), '1st · 2025-26');
    assert.deepEqual(await texts('.skd-jrow .skd-yr'), ['2026-27', '2025-26', '2024-25']);
    assert.ok(await page.$('.skd-jrow.is-current:first-child'));
    assert.equal(await page.$eval('.skd-jrow .skd-acts', el => getComputedStyle(el).opacity), '0');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-laptop-kid.png'), fullPage: true });

    // Class detail.
    await page.click('.skd-jrow:first-child');
    await page.waitForSelector('.skd-erow');
    assert.deepEqual(await texts('.skd-tabs .emt-seg'), ['Overview', 'Aarav', 'Class · 2nd 2026-27']);
    assert.equal(await text('.skd-clshead h2'), 'DPS Sector 45');
    assert.equal(await text('.skd-ctotal b'), '₹23,500');
    assert.equal(await text('.skd-ctotal small'), '4 expenses · expected ₹90,000 / year');
    assert.deepEqual(await texts('.skd-srow b'), ['₹6,500', '₹7,000', '₹6,000', '₹4,000']);
    assert.equal(await page.$$eval('.skd-mbar', n => n.length), 12);
    assert.deepEqual(await texts('.skd-erow .skd-emain b'), ['Zoo trip', 'Bus fees Q2', 'Books & stationery', 'Apr fees']);
    assert.match((await texts('.skd-erow .skd-emain small')).pop(), /Fees · in Expenses/);
    assert.equal(await text('.skd-efoot b'), '₹23,500');
    const cbox = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { side: r('.skd-cside'), list: r('.skd-elist') };
    });
    assert.ok(cbox.list.left > cbox.side.right, 'list beside the summary on laptop');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-laptop-class.png'), fullPage: true });

    // Expense pop-up: quick chip, date warning, add to main Expenses charged to a card.
    await page.click('.skd-clshead [data-act="add-exp"]');
    await page.waitForSelector('#skdExpAmt');
    assert.equal(await page.$eval('#skdExpClass', el => el.value), '3');
    let p = await pop();
    assert.match(p.cls, /pln-modal skd-modal/);
    assert.ok(p.w <= 440 && p.h < 560, 'compact expense pop-up: ' + JSON.stringify(p));
    await page.$eval('#skdExpDate', el => { el.value = '2026-05-03'; el.dispatchEvent(new Event('input')); });
    await page.click('.pln-qchip[data-q="Monthly fees"]');
    assert.equal(await page.$eval('#skdExpItem', el => el.value), 'May fees');
    await page.type('#skdExpAmt', '6500');
    assert.equal(await text('#skdMain'), 'Add expense · ₹6,500');
    await page.$eval('#skdExpDate', el => { el.value = '2026-03-03'; el.dispatchEvent(new Event('input')); });
    assert.equal(await text('#skdExpWarn'), 'This date is outside 2026-27 (Apr 2026 – Mar 2027).');
    await page.$eval('#skdExpDate', el => { el.value = '2026-05-03'; el.dispatchEvent(new Event('input')); });
    assert.equal(await page.$eval('#skdLedger', el => el.hidden), true);
    await page.click('#skdExpAdd');
    await page.click('#skdPayMode [data-mode="card"]');
    assert.equal(await page.$eval('#skdExpDisc', el => el.value), '1.5');
    await tick(250);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-expense.png') });
    await page.click('#skdMain');
    await tick();
    let call = await lastCall('/api/school-kids/1/expenses', 'POST');
    assert.deepEqual(call[1].body, { class_id: 3, expense_date: '2026-05-03', item_name: 'May fees', amount: 6500, notes: '', add_to_expense: true, expense_type: 'fair', category: 'Education', bank_account_id: null, card_id: 4, card_discount_pct: 1.5 });
    assert.equal(await page.evaluate(() => window.__toast), 'Added ₹6,500');

    // Expense pop-up for the other kid's class posts to that kid.
    await page.click('.skd-clshead [data-act="add-exp"]');
    await page.waitForSelector('#skdExpAmt');
    await page.select('#skdExpClass', '4');
    await page.type('#skdExpAmt', '1200');
    await page.type('#skdExpItem', 'Uniform');
    await page.click('#skdMain');
    await tick();
    call = await lastCall('/api/school-kids/2/expenses', 'POST');
    assert.equal(call[1].body.class_id, 4);
    assert.equal(call[1].body.add_to_expense, false);

    // The page follows the class the expense went into; switch back with the class picker.
    await page.waitForSelector('.skd-clshead');
    assert.equal(await text('.skd-clshead h2'), 'Little Steps');
    await page.select('.skd-switch', '3');
    // Validation message stays inside the pop-up.
    await page.waitForSelector('.skd-erow');
    await page.click('.skd-clshead [data-act="add-exp"]');
    await page.waitForSelector('#skdExpAmt');
    await page.click('#skdMain');
    assert.equal(await text('#skdErr'), 'Enter the amount.');
    await page.evaluate(() => closeModal());

    // Edit and delete an expense.
    await page.click('.skd-erow:nth-child(2) [data-act="edit-exp"]');
    await page.waitForSelector('#skdExpAmt');
    assert.equal(await page.$eval('#skdExpItem', el => el.value), 'Zoo trip');
    assert.equal(await page.$$eval('#skdExpClass option', o => o.length), 3, 'edit keeps to the same kid');
    await page.click('#skdMain');
    await tick();
    assert.ok(await lastCall('/api/school-kids/1/expenses/34', 'PUT'));
    await page.waitForSelector('.skd-erow');
    await page.click('.skd-erow:nth-child(2) [data-act="del-exp"]');
    await page.waitForSelector('.skd-confirm');
    assert.equal(await text('.skd-confirm p'), 'Delete Zoo trip of ₹4,000 from 2nd · 2026-27?');
    assert.ok(await page.$('.skd-mh-ic.is-red'));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-confirm.png') });
    await page.click('#skdMain');
    await tick();
    assert.ok(await lastCall('/api/school-kids/1/expenses/34', 'DELETE'));

    // Class pop-up: add defaults to the next year and class, warns on a duplicate year.
    await page.waitForSelector('.skd-tabs');
    await page.click('.skd-tabs [data-tab="kid"]');
    await page.click('.skd-kh-acts [data-act="add-class"]');
    await page.waitForSelector('#skdClsYear');
    assert.equal(await page.$eval('#skdClsYear', el => el.value), '2027-28');
    assert.equal(await page.$eval('#skdClsLabel', el => el.value), '3rd');
    assert.equal(await text('.skd-cchip.is-on'), '3rd');
    assert.equal(await page.$eval('#skdClsSchool', el => el.value), 'DPS Sector 45');
    assert.equal(await page.$eval('#skdClsKid', el => el.value), '1');
    await page.select('#skdClsYear', '2026-27');
    assert.equal(await text('#skdClsDup'), 'Aarav already has 2nd in 2026-27.');
    await page.select('#skdClsYear', '2027-28');
    await page.click('.skd-cchip[data-cls="4th"]');
    assert.equal(await page.$eval('#skdClsLabel', el => el.value), '4th');
    p = await pop();
    assert.ok(p.h < 580, 'compact class pop-up: ' + JSON.stringify(p));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-class.png') });
    await page.click('#skdMain');
    await tick();
    call = await lastCall('/api/school-kids/1/classes', 'POST');
    assert.deepEqual(call[1].body, { school_name: 'DPS Sector 45', academic_year: '2027-28', class_label: '4th', expected_monthly_fee: 0, bus_fee: 0, other_fee: 0, details: '' });

    // Switching kid in the class pop-up moves the defaults.
    await page.click('.skd-kh-acts [data-act="add-class"]');
    await page.waitForSelector('#skdClsKid');
    await page.select('#skdClsKid', '2');
    assert.equal(await page.$eval('#skdClsLabel', el => el.value), 'LKG');
    assert.equal(await page.$eval('#skdClsYear', el => el.value), '2027-28');
    await page.evaluate(() => closeModal());

    // Kid pop-up: age hint, delete flow.
    await page.click('.skd-kh-acts [data-act="edit-kid"]');
    await page.waitForSelector('#skdKidName');
    assert.equal(await text('#skdKidAge'), 'Age 7 today');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-kid.png') });
    await page.click('#skdKidDel');
    await page.waitForSelector('.skd-confirm');
    assert.match(await text('.skd-confirm p'), /Delete Aarav Sharma, 3 class records and ₹1,36,500 of school expenses\?/);
    await page.evaluate(() => closeModal());
    await page.click('[data-act="add-kid"]');
    await page.type('#skdKidName', 'Ira');
    await page.$eval('#skdKidDob', el => { el.value = '2022-01-10'; el.dispatchEvent(new Event('input')); });
    assert.equal(await text('#skdKidAge'), 'Age 4 today');
    await page.click('#skdMain');
    await tick();
    call = await lastCall('/api/school-kids', 'POST');
    assert.deepEqual(call[1].body, { kid_name: 'Ira', date_of_birth: '2022-01-10', details: '' });

    // Scan and import pop-ups open compactly.
    await page.click('.skd-hero [data-act="scan"]');
    await page.waitForSelector('#skdScanClass');
    assert.equal(await text('#skdMain'), 'Scan');
    await page.click('#skdMain');
    assert.equal(await text('#skdErr'), 'Pick at least one image.');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-scan.png') });
    await page.evaluate(() => closeModal());
    await page.click('.skd-hero [data-act="import"]');
    await page.waitForSelector('#skdImpFile');
    assert.equal(await text('#skdMain'), 'Read file');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-import.png') });
    await page.evaluate(() => closeModal());

    // Phone: no sideways scroll, kid cards scroll sideways, actions visible.
    await page.click('.skd-tabs [data-tab="overview"]');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await tick(100);
    let phone = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, hero: document.querySelector('.skd-hero').getBoundingClientRect().height }));
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone overview: ' + phone.width);
    assert.ok(phone.hero < 300, 'compact phone hero: ' + phone.hero);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-phone-overview.png'), fullPage: true });
    await page.click('.skd-kcard:nth-child(1)');
    phone = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, k1: document.querySelector('.skd-kpi:nth-child(1)').getBoundingClientRect().top, k2: document.querySelector('.skd-kpi:nth-child(2)').getBoundingClientRect().top }));
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone kid: ' + phone.width);
    assert.equal(Math.round(phone.k1), Math.round(phone.k2));
    assert.equal(await page.$eval('.skd-jrow .skd-acts', el => getComputedStyle(el).opacity), '1');
    assert.match(await text('.skd-jrow:first-child .skd-jmain small'), /^DPS Sector 45 · /);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-phone-kid.png'), fullPage: true });
    await page.click('.skd-jrow:first-child');
    await page.waitForSelector('.skd-erow');
    phone = await page.evaluate(() => ({ width: document.documentElement.scrollWidth }));
    assert.ok(phone.width <= 390, 'no horizontal overflow on phone class: ' + phone.width);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-phone-class.png'), fullPage: true });
    await page.click('.skd-clshead [data-act="add-exp"]');
    await page.waitForSelector('#skdExpAmt');
    await page.click('#skdExpAdd');
    p = await page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, sticky: getComputedStyle(el.querySelector('.emt-pay-actions')).position }; });
    assert.ok(p.w <= 390, 'expense pop-up fits the phone: ' + JSON.stringify(p));
    assert.equal(p.sticky, 'sticky');
    await tick(250);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'skd-pop-phone.png') });
    await page.evaluate(() => closeModal());

    assert.deepEqual(errors, []);
    console.log('School Kids design check passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
