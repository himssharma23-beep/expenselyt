// Renders the Recurring page with sample data in a headless browser and checks the hero, filters, rows, the
// add / edit / apply / delete pop-ups and the phone layout. Usage: node scripts/test-recurring-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/recurring-ui.js');

const TODAY = '2026-12-20';
const entries = [
  { id: 1, type: 'expense', description: 'House rent', amount: 25000, interval_months: 1, start_month: '2026-01', due_day: 1, bank_account_id: 11, recurring_bank_name: 'HDFC', recurring_account_name: 'Savings', expense_category: 'Rent', reminder_enabled: 1, reminder_days_before: 2, reminder_frequency: 'daily', reminder_silent: 0, is_active: 1, last_applied: '2026-12', is_extra: 0, also_expense: 0, discount_pct: 0 },
  { id: 2, type: 'cc_txn', description: 'Netflix', amount: 649, interval_months: 1, start_month: '2026-01', due_day: 5, card_id: 21, card_name: 'Regalia', bank_name: 'HDFC', last4: '1234', discount_pct: 5, also_expense: 1, expense_category: 'Entertainment', is_active: 1, last_applied: '2026-11', reminder_enabled: 0, reminder_days_before: 0, reminder_frequency: 'once' },
  { id: 3, type: 'expense', description: 'School fee', amount: 18000, interval_months: 3, start_month: '2026-10', due_day: 10, school_kid_id: 31, school_kid_name: 'Aarav', expense_category: 'Education', is_active: 1, last_applied: '2026-10', reminder_enabled: 0, reminder_days_before: 0, reminder_frequency: 'once' },
  { id: 4, type: 'expense', description: 'Mutual fund SIP', amount: 5000, interval_months: 1, start_month: '2026-01', due_day: 28, bank_account_id: 12, recurring_bank_name: 'ICICI', recurring_account_name: 'Main', expense_category: 'Investment', is_active: 1, last_applied: '2026-11', reminder_enabled: 0, reminder_days_before: 0, reminder_frequency: 'once' },
  { id: 5, type: 'expense', description: 'Gym', amount: 1500, interval_months: 1, start_month: '2026-01', due_day: 15, is_active: 0, is_extra: 1, last_applied: '2026-11', reminder_enabled: 0, reminder_days_before: 0, reminder_frequency: 'once' },
];
const lookups = {
  banks: [{ id: 11, bank_name: 'HDFC', account_name: 'Savings', is_default: true }, { id: 12, bank_name: 'ICICI', account_name: 'Main' }],
  cards: [{ id: 21, bank_name: 'HDFC', card_name: 'Regalia', last4: '1234' }, { id: 22, bank_name: 'Axis', card_name: 'Ace', last4: '9876' }],
  kids: [{ id: 31, kid_name: 'Aarav', age_years: 9 }, { id: 32, kid_name: 'Mira', age_years: 6 }],
  categories: ['Rent', 'Entertainment', 'Education', 'Investment', 'Food'],
};

// Pure helpers first.
{
  const cur = '2026-12';
  assert.equal(ui.addMonthKey('2026-12', 1), '2027-01');
  assert.equal(ui.appliesToMonth({ interval_months: 1, start_month: '2027-05' }, cur), true, 'monthly applies even before the start (server rule)');
  assert.equal(ui.appliesToMonth(entries[2], '2026-12'), false);
  assert.equal(ui.appliesToMonth(entries[2], '2027-01'), true);
  assert.equal(ui.appliesToMonth({ interval_months: 3, start_month: '2027-03' }, '2026-12'), false, 'not before the start');
  assert.equal(ui.dueDateFor('2027-02', 28), '2027-02-28');
  assert.equal(ui.dueDateFor('2026-12', 40), '2026-12-28', 'clamped to 28');
  assert.equal(ui.nextDueMonth(entries[2], cur), '2027-01');
  assert.deepEqual([1, 2, 3, 6, 12, 4].map(ui.freqLabel), ['Monthly', 'Every 2 months', 'Quarterly', 'Every 6 months', 'Yearly', 'Every 4 months']);
  assert.equal(ui.monthlyEquivalent(entries[2]), 6000);
  assert.deepEqual(entries.map(e => ui.entryStatus(e, cur, TODAY).label), ['Added ✓', 'Pending', 'Next Jan', 'Due 28 Dec', 'Paused']);
  assert.deepEqual(entries.map(e => ui.sourceLabel(e)), ['HDFC · Savings', 'HDFC Regalia ••1234', 'Default bank', 'ICICI · Main', 'Default bank']);
  assert.deepEqual(ui.nextDates(entries[0], cur, 4), ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01'], 'skips the month already added');
  assert.deepEqual(ui.nextDates(entries[2], cur, 3), ['2027-01-10', '2027-04-10', '2027-07-10']);
  assert.deepEqual(ui.nextDates({ interval_months: 6, start_month: '2027-03', due_day: 5 }, cur, 2), ['2027-03-05', '2027-09-05']);
  const H = ui.heroStats(entries, cur, TODAY);
  assert.equal(H.active, 4);
  assert.equal(H.perMonth, 36649);
  assert.equal(H.perYear, 439788);
  assert.deepEqual([H.monthAdded, H.monthTotal, H.dueLeft], [1, 3, 5649]);
  assert.deepEqual(H.pending.map(e => e.id), [2]);
  assert.deepEqual([H.next.date, H.next.entry.id], ['2026-12-28', 4]);
  assert.deepEqual(H.sources.map(s => s.label), ['HDFC · Savings', 'Default bank', 'ICICI · Main', 'HDFC Regalia ••1234']);
  assert.deepEqual(ui.sortEntries(entries).map(e => e.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(['all', 'due', 'expense', 'card', 'paused'].map(f => entries.filter(e => ui.matchesFilter(e, f, cur)).length), [5, 3, 4, 1, 1]);
  const base = { type: 'expense', amount: '120', description: 'Milk', due_day: 3, interval: 1, start_month: cur, category: '', rem_on: false, rem_days: 1, rem_freq: 'once', is_active: true };
  assert.equal(ui.buildBody({ ...base, amount: '0' }).field, 'amount');
  assert.equal(ui.buildBody({ ...base, description: ' ' }).field, 'desc');
  assert.equal(ui.buildBody({ ...base, description: 'x'.repeat(141) }).field, 'desc');
  assert.equal(ui.buildBody({ ...base, due_day: 29 }).field, 'due');
  assert.equal(ui.buildBody({ ...base, interval: 25 }).field, 'repeat');
  assert.equal(ui.buildBody({ ...base, type: 'cc_txn' }).field, 'card');
  assert.equal(ui.buildBody({ ...base, type: 'cc_txn', card_id: 2, discount: 101 }).field, 'disc');
  assert.equal(ui.buildBody({ ...base, rem_on: true, rem_days: 40 }).field, 'remdays');
  const ok = ui.buildBody({ ...base, id: 7, is_active: false, category: ' Food ' }).body;
  assert.equal(ok.is_active, 0, 'edit keeps paused entries paused');
  assert.equal(ok.expense_category, 'Food');
  assert.equal('apply_current_month' in ok, false);
  const cc = ui.buildBody({ ...base, type: 'cc_txn', card_id: '22', discount: '', also_expense: true, rem_on: true }).body;
  assert.deepEqual([cc.type, cc.card_id, cc.bank_account_id, cc.discount_pct, cc.also_expense, cc.reminder_enabled, cc.apply_current_month], ['cc_txn', 22, null, 0, 1, 0, 0]);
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
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'tracker.css', 'habit.css', 'recurring.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/recurring-ui.js' });
    await page.addScriptTag({ content: `
      window.__e=${JSON.stringify(entries)};window.__l=${JSON.stringify(lookups)};window.__calls=[];
      api=async(url,options)=>{__calls.push([url,options]);const c=x=>JSON.parse(JSON.stringify(x));const m=options&&options.method;
        if(url==='/api/recurring'&&!m)return {entries:c(__e)};
        if(url==='/api/banks')return {accounts:c(__l.banks)};
        if(url==='/api/cc/cards')return {cards:c(__l.cards)};
        if(url==='/api/school-kids')return {kids:c(__l.kids)};
        if(url==='/api/expenses/categories')return {categories:c(__l.categories)};
        if(url==='/api/recurring'&&m==='POST')return {success:true,id:9};
        if(url==='/api/recurring/apply')return {success:true,applied:1,ids:[2]};
        let x=url.match(/^\\/api\\/recurring\\/(\\d+)$/);
        if(x&&m==='PUT'){const e=__e.find(r=>r.id===Number(x[1]));if(e)Object.assign(e,options.body);return {success:true};}
        if(x&&m==='DELETE'){window.__e=__e.filter(r=>r.id!==Number(x[1]));return {success:true};}
        return {error:'unexpected '+url};};
      toast=(m)=>{window.__toast=m;};
      todayStr=()=> '${TODAY}';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (loadRecurring|renderRecurring|showRecurringModal|saveRecurring|deleteRecurring|applyRecurringNow|toggleRecurringActive|recurringTypeToggle|_findRecurringEntryById)\(/.test(app), 'app.js no longer defines the recurring page');
    assert.ok(!/_recurringEntries|_recurringSchoolKids/.test(app), 'old recurring state is gone from app.js');
    assert.ok(/currentTab === 'recurring'\) loadRecurring\(\)/.test(app), 'switchTab still loads the page');
    assert.ok(/function _bankDropdownOptions/.test(app), 'shared bank dropdown helper stays');
    await page.evaluate(() => loadRecurring());
    await page.waitForSelector('.rcr-hero');

    const text = sel => page.$eval(sel, el => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);
    const tick = (ms = 150) => new Promise(r => setTimeout(r, ms));
    const pop = () => page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { cls: el.className, w: r.width, h: r.height }; });
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const row = id => `.rcr-row[data-id="${id}"]`;

    // Hero.
    assert.equal(await text('.rcr-hero .hbt-htitle small'), 'RECURRING · EVERY MONTH');
    assert.equal(await text('.rcr-hero h1'), '₹36,649 / month');
    assert.equal(await text('.rcr-hero .hbt-htitle span'), '4 active entries · added by itself on each due day');
    assert.equal(await text('[data-act="apply"]'), 'Apply now · 1');
    assert.deepEqual(await texts('.rcr-kpi'), ['ADDED · DEC 1 / 3 1 waiting', 'DUE THIS MONTH ₹5,649 2 entries left', 'NEXT AUTO-ADD 28 Dec Mutual fund SIP', 'PER YEAR ₹4,39,788 ₹36,649 × 12']);
    assert.equal(await page.$eval('.rcr-prog i', el => el.style.width), '33%');
    assert.deepEqual(await texts('.rcr-src'), ['HDFC · Savings ₹25,000', 'Default bank ₹6,000', 'ICICI · Main ₹5,000', 'HDFC Regalia ••1234 ₹649']);

    // Toolbar + rows.
    assert.deepEqual(await texts('.rcr-toolbar .emt-seg'), ['All 5', 'Due this month 3', 'Expenses 4', 'Card 1', 'Paused 1']);
    assert.deepEqual(await texts('.rcr-row .rcr-name b'), ['House rent', 'Netflix', 'School fee', 'Mutual fund SIP', 'Gym']);
    assert.deepEqual(await texts('.rcr-row .rcr-day b'), ['1', '5', '10', '28', '15']);
    assert.deepEqual(await texts('.rcr-row .rcr-pill'), ['Added ✓', 'Pending', 'Next Jan', 'Due 28 Dec', 'Paused']);
    assert.deepEqual(await texts('.rcr-row .rcr-amt'), ['₹25,000', '₹649', '₹18,000 ≈₹6,000/mo', '₹5,000', '₹1,500']);
    assert.deepEqual(await texts(row(2) + ' .rcr-b'), ['CARD', '−5%', '+EXPENSE']);
    assert.deepEqual(await page.$$eval(row(1) + ' .rcr-b', els => els.map(e => e.className)), ['rcr-b is-exp', 'rcr-b is-bell']);
    assert.deepEqual(await texts(row(5) + ' .rcr-b'), ['EXPENSE', 'EXTRA']);
    assert.equal(await text(row(2) + ' .rcr-main > small'), 'Monthly · HDFC Regalia ••1234 · Entertainment');
    assert.equal(await text(row(3) + ' .rcr-main > small'), 'Quarterly · Default bank · Education · Aarav');
    assert.ok(await page.$(row(5) + '.is-off'));
    assert.equal(await page.$eval(row(5) + ' .rcr-switch', el => el.getAttribute('aria-checked')), 'false');
    assert.equal(await text('.rcr-foot'), '5 entries shown ₹36,649/mo');
    assert.equal(await page.$eval(row(1) + ' .rcr-acts', el => getComputedStyle(el).opacity), '0', 'edit / delete show on hover');
    const box = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { hero: r('.rcr-hero'), row: r('.rcr-row'), k1: r('.rcr-kpi:nth-child(1)'), k4: r('.rcr-kpi:nth-child(4)') }; });
    assert.ok(box.hero.height < 210, 'compact hero: ' + box.hero.height);
    assert.ok(box.row.height <= 56, 'compact row: ' + box.row.height);
    assert.equal(Math.round(box.k1.top), Math.round(box.k4.top), 'four KPIs in one line');
    await noOverflow(1280, 'laptop list');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-laptop-list.png'), fullPage: true });

    // Filters + search.
    await page.click('[data-f="card"]');
    assert.deepEqual(await texts('.rcr-row .rcr-name b'), ['Netflix']);
    await page.click('[data-f="due"]');
    assert.deepEqual(await texts('.rcr-row .rcr-name b'), ['House rent', 'Netflix', 'Mutual fund SIP']);
    await page.click('[data-f="paused"]');
    assert.deepEqual(await texts('.rcr-row .rcr-name b'), ['Gym']);
    await page.click('[data-f="all"]');
    await page.type('#rcrSearch', 'aarav');
    assert.deepEqual(await texts('.rcr-row .rcr-name b'), ['School fee']);
    assert.equal(await text('.rcr-foot'), '1 entry shown ₹6,000/mo');
    await page.$eval('#rcrSearch', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.type('#rcrSearch', 'zzz');
    assert.equal(await text('.rcr-none'), 'Nothing matches this filter.');
    await page.$eval('#rcrSearch', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$$eval('.rcr-row', n => n.length), 5);

    // Switch pauses and resumes, sending the full entry with is_active.
    await page.click(row(4) + ' .rcr-switch');
    await tick();
    let put = await lastCall('/api/recurring/4', 'PUT');
    assert.equal(put[1].body.is_active, 0);
    assert.equal(put[1].body.expense_category, 'Investment', 'switch keeps the category');
    assert.equal(await text(row(4) + ' .rcr-pill'), 'Paused');
    assert.equal(await page.evaluate(() => window.__toast), 'Mutual fund SIP · paused');
    await page.click(row(4) + ' .rcr-switch');
    await tick();
    assert.equal((await lastCall('/api/recurring/4', 'PUT'))[1].body.is_active, 1);
    assert.equal(await text(row(4) + ' .rcr-pill'), 'Due 28 Dec');

    // Add pop-up.
    await page.click('[data-act="add"]');
    await page.waitForSelector('#rcrForm');
    let p = await pop();
    assert.ok(/rcr-wide/.test(p.cls) && p.w > 760 && p.w <= 820, 'wide add pop-up: ' + JSON.stringify(p));
    assert.equal(await text('.skd-mh-t b'), 'New recurring');
    assert.deepEqual(await texts('#rcrType .trk-opt b'), ['Expense', 'Card spend']);
    assert.deepEqual(await texts('#rcrDueChips .pln-qchip'), ['1st', '5', '10', '15', '20', '28']);
    assert.equal(await page.$eval('#rcrDue', el => el.value), '20', 'due day starts at today');
    assert.equal(await text('#rcrDueChips .is-on'), '20');
    assert.deepEqual(await texts('#rcrRepeat .emt-seg'), ['Monthly', '2 months', 'Quarterly', '6 months', 'Yearly']);
    assert.deepEqual(await texts('#rcrSrc .pln-bchip b'), ['Default bank', 'HDFC default', 'ICICI']);
    assert.deepEqual(await texts('#rcrKids .pln-qchip'), ['None', 'Aarav', 'Mira']);
    assert.equal(await page.$$eval('#rcrCats option', n => n.length), 5);
    assert.deepEqual(await texts('#rcrTog .trk-sw b'), ['Extra spending', 'Add Dec entry now']);
    assert.equal(await page.$eval('[data-f="apply_now"]', el => el.checked), true);
    // Save with nothing filled in.
    await page.click('#rcrMain');
    assert.equal(await text('#rcrErr'), 'Enter an amount above 0');
    await page.type('#rcrAmt', '1200');
    await page.type('#rcrDesc', 'Internet');
    assert.equal(await text('.rcr-samt'), '₹1,200');
    // Due 25: not passed yet, so the "add now" switch goes away.
    await page.$eval('#rcrDue', el => { el.value = ''; }); await page.type('#rcrDue', '25'); await page.$eval('#rcrDue', el => el.dispatchEvent(new Event('change', { bubbles: true })));
    assert.deepEqual(await texts('#rcrTog .trk-sw b'), ['Extra spending']);
    assert.equal(await page.$$eval('#rcrDueChips .is-on', n => n.length), 0);
    await page.click('#rcrDueChips [data-due="5"]');
    assert.equal(await page.$eval('#rcrDue', el => el.value), '5');
    assert.deepEqual(await texts('#rcrTog .trk-sw b'), ['Extra spending', 'Add Dec entry now']);
    await page.click('#rcrRepeat [data-repeat="3"]');
    assert.equal(await text('.rcr-swhen'), 'Quarterly · day 5');
    assert.deepEqual(await texts('.rcr-dates span'), ['5 Dec 2026', '5 Mar 2027', '5 Jun 2027', '5 Sep 2027']);
    assert.ok((await text('#rcrSum')).includes('Per month ₹400'));
    await page.click('#rcrSrc [data-bank="12"]');
    await page.click('#rcrKids [data-kid="32"]');
    await page.type('#rcrCat', 'Utilities');
    await page.click('#rcrRem .trk-sw');
    await page.waitForSelector('#rcrRemDays');
    await page.click('#rcrRem [data-remfreq="weekly"]');
    assert.ok((await text('#rcrSum')).includes('Reminder 1d before · weekly'));
    assert.ok((await text('#rcrSum')).includes('School kid Mira'));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-pop-add.png') });
    // Card spend: card required, reminder hidden.
    await page.click('#rcrType [data-type="cc_txn"]');
    assert.equal(await page.$('#rcrRemDays'), null, 'reminders are for expenses only');
    assert.deepEqual(await texts('#rcrTog .trk-sw b'), ['Also add to Expenses', 'Add Dec entry now']);
    await page.click('#rcrMain');
    assert.equal(await text('#rcrErr'), 'Choose a credit card');
    await page.click('#rcrSrc [data-card="22"]');
    await page.type('#rcrDisc', '10');
    assert.ok((await text('#rcrSum')).includes('After discount ₹1,080'));
    await page.click('#rcrType [data-type="expense"]');
    assert.ok(await page.$('#rcrRemDays'), 'reminder settings come back');
    await page.click('#rcrMain');
    await tick();
    const post = await lastCall('/api/recurring', 'POST');
    assert.deepEqual(post[1].body, { type: 'expense', description: 'Internet', amount: 1200, interval_months: 3, start_month: '2026-12', due_day: 5, expense_category: 'Utilities', school_kid_id: 32, reminder_enabled: 1, reminder_days_before: 1, reminder_frequency: 'weekly', reminder_silent: 0, is_active: 1, card_id: null, bank_account_id: 12, discount_pct: 0, also_expense: 0, is_extra: 0, apply_current_month: 1 });
    assert.equal(await page.evaluate(() => window.__toast), 'Recurring added · Internet · Dec entry added');
    assert.equal(await page.$eval('#modalOverlay', el => getComputedStyle(el).display), 'none');

    // Edit a paused entry: stays paused, keeps its category.
    await page.click(row(5) + ' .rcr-main');
    await page.waitForSelector('#rcrForm');
    assert.equal(await text('.skd-mh-t b'), 'Edit recurring');
    assert.deepEqual(await texts('#rcrTog .trk-sw b'), ['Extra spending', 'Active']);
    assert.equal(await page.$eval('[data-f="is_active"]', el => el.checked), false);
    assert.equal(await page.$eval('[data-f="is_extra"]', el => el.checked), true);
    assert.ok((await text('#rcrSum')).includes('Paused · nothing is added'));
    await page.$eval('#rcrAmt', el => { el.value = ''; }); await page.type('#rcrAmt', '1800');
    await page.click('#rcrMain');
    await tick();
    put = await lastCall('/api/recurring/5', 'PUT');
    assert.equal(put[1].body.is_active, 0, 'paused entry stays paused after edit');
    assert.equal(put[1].body.amount, 1800);
    assert.equal(put[1].body.is_extra, 1);
    assert.equal('apply_current_month' in put[1].body, false);

    // Edit a card entry with a 2-month custom repeat kept.
    await page.evaluate(() => { __e.find(e => e.id === 2).interval_months = 4; });
    await page.evaluate(() => loadRecurring());
    await page.click(row(2) + ' [data-act="edit"]');
    await page.waitForSelector('#rcrForm');
    assert.equal(await text('#rcrRepeat .is-on'), 'Every 4 mo');
    assert.equal(await text('#rcrSrc .pln-bchip.is-on b'), 'Regalia');
    assert.equal(await page.$eval('#rcrDisc', el => el.value), '5');
    assert.equal(await page.$eval('#rcrCat', el => el.value), 'Entertainment');
    await page.click('#rcrMain');
    await tick();
    put = await lastCall('/api/recurring/2', 'PUT');
    assert.deepEqual([put[1].body.interval_months, put[1].body.card_id, put[1].body.discount_pct, put[1].body.also_expense, put[1].body.expense_category], [4, 21, 5, 1, 'Entertainment']);

    // Apply now.
    await page.evaluate(() => { __e.find(e => e.id === 2).interval_months = 1; });
    await page.evaluate(() => loadRecurring());
    await page.click('[data-act="apply"]');
    await page.waitForSelector('.rcr-alist');
    assert.equal(await text('.skd-mh-t b'), 'Apply December 2026');
    assert.equal(await text('.skd-mh-t small'), '1 entry waiting · ₹649');
    assert.deepEqual(await texts('.rcr-arow .rcr-main b'), ['Netflix']);
    assert.ok((await texts('.rcr-ahint'))[1].includes('Mutual fund SIP · 28 Dec'));
    assert.equal(await text('#rcrMain'), 'Add 1 entry');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-pop-apply.png') });
    await page.click('#rcrMain');
    await tick();
    assert.ok(await lastCall('/api/recurring/apply', 'POST'));
    assert.equal(await page.evaluate(() => window.__toast), 'Added 1 entry for December 2026');

    // Delete from the row.
    await page.hover(row(3));
    await page.click(row(3) + ' [data-act="delete"]');
    await page.waitForSelector('.skd-confirm');
    assert.equal(await text('.skd-mh-t b'), 'Delete School fee?');
    assert.ok((await text('.skd-confirm')).includes('Expenses already applied stay. To pause instead, use the switch.'));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-pop-delete.png') });
    await page.click('#rcrMain');
    await tick();
    assert.ok(await lastCall('/api/recurring/3', 'DELETE'));
    assert.equal(await page.$(row(3)), null);

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await tick(400);
    await noOverflow(390, 'phone list');
    const pb = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { k1: r('.rcr-kpi:nth-child(1)'), k2: r('.rcr-kpi:nth-child(2)'), k3: r('.rcr-kpi:nth-child(3)'), row: r('.rcr-row'), pill: r('.rcr-row .rcr-pill'), amt: r('.rcr-row .rcr-amt'), apply: r('[data-act="apply"]'), add: r('[data-act="add"]') }; });
    assert.equal(Math.round(pb.k1.top), Math.round(pb.k2.top));
    assert.ok(pb.k3.top > pb.k1.top + 10, 'KPIs 2×2 on phone');
    assert.ok(pb.row.height <= 60, 'compact phone row: ' + pb.row.height);
    assert.ok(pb.pill.top > pb.amt.top, 'status sits under the amount');
    assert.ok(pb.row.right <= 390);
    assert.equal(Math.round(pb.apply.top), Math.round(pb.add.top), 'hero buttons share a line');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-phone-list.png'), fullPage: true });
    await page.click(row(1) + ' .rcr-main');
    await page.waitForSelector('#rcrForm');
    p = await pop();
    assert.ok(p.w <= 390, 'form fits the phone: ' + JSON.stringify(p));
    await noOverflow(390, 'phone form');
    const pf = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { sum: r('#rcrSum'), type: r('#rcrType') }; });
    assert.ok(pf.sum.top < pf.type.top, 'summary first on phone');
    assert.ok(pf.sum.height < 260, 'compact phone summary: ' + pf.sum.height);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'rcr-pop-phone.png') });
    await page.evaluate(() => closeModal());

    assert.deepEqual(errors, []);
    console.log('recurring design checks passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
