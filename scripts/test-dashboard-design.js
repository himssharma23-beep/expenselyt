// Renders the Dashboard page with sample data in a headless browser and checks the hero, key numbers,
// chart modes and typical scale, month picking, insights, coming-up rows (planner, cards, recurring),
// Live Split card, top items/categories, recent vs scheduled, Ask AI, budget and customise pop-ups,
// quick add, and the phone layout.
// Usage: node scripts/test-dashboard-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/dashboard-ui.js');

const FAIR = [200000, 260000, 270000, 220000, 260000, 190000, 1220000, 150000, 2857010.41, 280000, 270386.04, 255000];
const EXTRA = [50000, 40000, 100000, 40000, 20000, 40000, 50000, 190000, 30000, 40000, 160000, 47488.16];
const mm = (i) => String(i + 1).padStart(2, '0');
const DATA = {
  today: '2026-12-30', selectedYear: '2026', years: ['2026', '2025'],
  monthlyTotals: FAIR.map((v, i) => ({ month: mm(i), total: v + EXTRA[i], count: 100 })),
  monthlyByType: FAIR.flatMap((v, i) => [{ month: mm(i), is_extra: false, total: v }, { month: mm(i), is_extra: true, total: EXTRA[i] }]),
  spendBreakdown: [],
  yearTotal: { total: FAIR.reduce((a, b) => a + b, 0) + EXTRA.reduce((a, b) => a + b, 0), count: 1900 },
  monthTotal: { total: 302488.16, count: 164 }, prevMonthTotal: { total: 430386.04, count: 170 },
  monthByType: { fair: 255000, extra: 47488.16 },
  totalOwed: 29736.99, totalOwe: 307487.32, owedCount: 2, oweCount: 3,
  topItems: [['Plot Byana', 1000000], ['PLOT registry payment', 970000], ['Plot payment', 960000], ['Plot stamp duty', 385000], ['Home Loan', 255000], ['Govt. Registry fees', 220000], ['Thailand 2026', 145000]].map(([item_name, total]) => ({ item_name, total, count: 1 })),
  topCategories: [{ category: 'Property', total: 3535000, count: 5 }, { category: 'Travel', total: 270000, count: 9 }, { category: 'Uncategorised', total: 120000, count: 40 }],
  recentExpenses: [
    { id: 1, purchase_date: '2026-12-30', item_name: 'Milk', category: 'Daily', is_extra: false, amount: 68 },
    { id: 2, purchase_date: '2026-12-30', item_name: 'Petrol', category: 'Car', is_extra: false, amount: 1500 },
    { id: 3, purchase_date: '2026-12-29', item_name: 'Dinner out', category: 'Friends', is_extra: true, amount: 1840 },
  ],
  upcomingExpenses: [{ id: 9, purchase_date: '2028-02-01', item_name: 'Cred loan 2027 · instalment 14', is_extra: false, amount: 12550 }],
  upcomingCount: 5, upcomingTotal: 62754.27,
};

// Pure helpers.
{
  assert.equal(ui.compact(302488.16, 'INR'), '₹3.02L');
  assert.equal(ui.compact(2887010.41, 'INR'), '₹28.9L');
  assert.equal(ui.compact(12500000, 'INR'), '₹1.25Cr');
  assert.equal(ui.compact(1840, 'INR'), '₹1.8k');
  assert.equal(ui.compact(250000, 'USD'), '$250k');
  assert.equal(ui.median([0, 4, 1, 3, 0]), 3);
  assert.equal(ui.median([1, 2, 3, 4]), 2.5);
  assert.equal(ui.niceCeil(613000), 800000);
  assert.equal(ui.greeting(8), 'Good morning');
  assert.equal(ui.greeting(20), 'Good evening');
  const m = ui.buildModel(DATA);
  assert.equal(m.tm, 11);
  assert.equal(m.td, 30);
  assert.equal(m.dim, 31);
  assert.equal(Math.round(m.delta), -30);
  assert.equal(Math.round(m.typical), 311244);
  const bars = ui.chartBars(m, 'both', true, 11);
  assert.ok(bars[8].cut && bars[6].cut, 'plot months are cut on typical scale');
  assert.equal(bars[11].label, '₹3.02L');
  assert.ok(!ui.chartBars(m, 'both', false, 11).some((b) => b.cut));
  // Extra mode scales to a typical extra month, so August and November are cut.
  assert.deepEqual(ui.chartBars(m, 'extra', true, 11).filter((b) => b.cut).map((b) => b.i), [7, 10]);
  const ins = ui.insights(m, { cards: 132565 }, 0).map((x) => x.t);
  assert.match(ins[0], /September and July make up \d+% of 2026/);
  assert.match(ins[1], /December so far is 30% below November/);
  assert.match(ins[2], /August had the most extra spending/);
  assert.match(ins[3], /Card bills of .* are due/);
  const b = ui.budgetModel(302488.16, 350000, m);
  assert.equal(Math.round(b.pct), 86);
  assert.equal(b.tone, 'a');
  assert.equal(ui.budgetModel(10, 0, m), null);
  // No type split: everything counts as fair.
  const flat = ui.months({ monthlyTotals: [{ month: '03', total: 50 }] });
  assert.deepEqual([flat.fair[2], flat.extra[2], flat.tot[2]], [50, 0, 50]);
}

// app.js no longer carries the old dashboard; the module loads before app.js.
{
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  assert.ok(!/^(async )?function loadDashboard\(/m.test(app), 'app.js no longer defines loadDashboard');
  assert.ok(!app.includes('_dashCharts'), 'old chart instances are gone');
  const html = fs.readFileSync('views/app.html', 'utf8');
  assert.ok(html.indexOf('/js/dashboard-ui.js') > 0 && html.indexOf('/js/dashboard-ui.js') < html.indexOf('/js/app.js'), 'dashboard-ui.js loads before app.js');
  assert.ok(html.includes('/css/dashboard.css'), 'dashboard.css is linked');
  assert.ok(html.indexOf('/js/planner-ui.js') < html.indexOf('/js/dashboard-ui.js'), 'planner helpers load first');
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 1400, deviceScaleFactor: 1 });
    // A real origin, so localStorage works (about:blank blocks it).
    await page.setRequestInterception(true);
    page.on('request', (req) => req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><main id="main"></main><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent" class="modal"></div></div>' }));
    await page.goto('http://dashboard.test/');
    for (const css of ['app.css', 'dashboard.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `
      var currentTab = 'dashboard', dashFilters = { year: 2026 }, expFilters = { year: 2026, month: 11, page: 3 };
      var _currentUser = { id: 7, display_name: 'Himanshu Sharma', role: 'user', currency_code: 'INR' };
      window._currentUser = _currentUser;
      window.__data = ${JSON.stringify(DATA)};
      window.__calls = []; window.__toasts = []; window.__tabs = []; window.__forms = []; window.__noAccess = [];
      function toast(m, t){ window.__toasts.push([m, t]); }
      function switchTab(t){ window.__tabs.push(t); }
      function canAccessTab(t){ return !window.__noAccess.includes(t); }
      function canAccessFeature(k){ return !window.__noAccess.includes(k); }
      async function showExpenseForm(){ window.__forms.push('form'); }
      function showExpenseScanModal(){ window.__forms.push('scan'); }
      function startExpenseVoiceCapture(c){ window.__forms.push('voice:' + c); }
      async function api(url, opts = {}) {
        const method = opts.method || 'GET';
        window.__calls.push([method, url, opts.body || null]);
        if (url.startsWith('/api/dashboard')) return JSON.parse(JSON.stringify(window.__data));
        if (url.startsWith('/api/planner/monthly')) return { accounts: [{ id: 1, bank_name: 'HDFC', balance: 200000, min_balance: 10000, is_default: true }],
          payments: [{ id: 1, name: 'Rent', amount: 25000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }, { id: 2, name: 'Maid', amount: 5000, paid_amount: 5000, status: 'paid', due_date: '2026-12-05' }],
          emiDues: [{ id: 3, emi_name: 'Cred loan', emi_amount: 12550, paid_amount: 0, due_date: '2026-12-31' }],
          ccDues: [{ id: 4, card_name: 'HDFC Regalia', last4: '1234', net_payable: 100000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }, { id: 5, card_name: 'Amex', net_payable: 32565, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }] };
        if (url.startsWith('/api/planner/preview')) return { accounts: [], projectedDefaults: [{ id: 9, name: 'Rent', amount: 25000, paid_amount: 0, due_date: '2027-01-31' }], emiDues: [{ id: 8, emi_name: 'Cred loan', emi_amount: 12550, paid_amount: 0, due_date: '2027-01-31' }] };
        if (url === '/api/recurring') return { entries: [{ id: 1, description: 'Mummy LIC', amount: 1531, interval_months: 3, start_month: '2026-10', due_day: 10, is_active: true, last_applied: '2026-10' }, { id: 2, description: 'Old gym', amount: 900, interval_months: 1, is_active: false }] };
        if (url === '/api/ai/lookup/status') return { success: true, modes: { offline: true, online: false }, dailyFreeLimit: 10, remainingFreeQueries: 7, usedToday: 3, canAsk: true };
        if (url === '/api/ai/lookup') return { success: true, answer: 'You spent **₹3,02,488.16** this month.', ai_status: { success: true, modes: { offline: true }, dailyFreeLimit: 10, remainingFreeQueries: 6, canAsk: true } };
        if (url === '/api/expenses' && method === 'POST') return { success: true, id: 99 };
        return { success: true };
      }
    ` });
    for (const js of ['planner-ui.js', 'recurring-ui.js', 'ai-lookup-ui.js', 'dashboard-ui.js']) await page.addScriptTag({ path: 'public/js/' + js });
    const settle = (ms = 40) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = (sel) => page.$$eval(sel, (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    const click = (sel) => page.$eval(sel, (el) => el.click());

    await page.evaluate(() => loadDashboard());
    await settle();
    // Hero.
    assert.match(await text('.dsh-hello'), /Wednesday, 30 December 2026/);
    assert.match(await text('.dsh-hello h2'), /, Himanshu$/);
    assert.match(await text('.dsh-spent'), /SPENT IN DECEMBER ₹3,02,488\.16 ↓ 29\.7% vs Nov 164 expenses this month/);
    assert.match(await text('.dsh-pace'), /Day 30 of 31 · ₹10,083\/day on track for ≈ ₹3.13L/);
    assert.deepEqual(await texts('.dsh-qa'), ['+ Add expense', '🎙 Voice', '⌗ Scan bill', '⇄ Split', '✦ Ask AI']);
    // Key numbers.
    const kpis = await texts('.dsh-kpi');
    assert.match(kpis[0], /THIS YEAR ₹72,39,884\.61 1,900 expenses · ₹6.03L\/month avg/);
    assert.match(kpis[1], /TYPICAL MONTH ₹3,11,244/);
    assert.match(kpis[2], /YOU ARE OWED ₹29,736\.99 2 Live Split friends/);
    assert.match(kpis[3], /YOU OWE ₹3,07,487\.32 3 Live Split friends/);
    // Chart: December picked, mode switch, typical scale.
    assert.equal((await texts('.dsh-bar')).length, 12);
    assert.match(await text('.dsh-bar.on'), /₹3.02L\s*Dec/);
    assert.match(await text('.dsh-selp'), /December 2026 · so far ₹3,02,488\.16 Fair ₹2.55L Extra ₹47.5k vs typical −3%/);
    assert.equal(await page.$$eval('.dsh-cut', (els) => els.length), 0);
    await click('[data-a="clip"]');
    assert.equal(await page.$$eval('.dsh-cut', (els) => els.length), 2);
    await click('[data-a="sel:8"]');
    assert.match(await text('.dsh-selp'), /September 2026 ₹28,87,010\.41 .* vs typical \+828%/);
    await click('[data-a="mode:extra"]');
    assert.equal(await text('.dsh-seg button.on'), 'Extra');
    await click('[data-a="openmonth"]');
    assert.deepEqual(await page.evaluate(() => [expFilters.year, expFilters.month, expFilters.page, window.__tabs.at(-1)]), [2026, 8, 1, 'expenses']);
    // Coming up (loaded after the main call).
    const due = await texts('.dsh-row');
    assert.equal(due.length, 4);
    assert.match(due[0], /Credit card bills 2 cards · due this month ₹1,32,565/);
    assert.match(due[1], /Left to pay in December Planner · after this ₹19,885 stays ₹37,550/);
    assert.match(due[2], /Mummy LIC Recurring · Quarterly · 10 Jan ₹1,531/);
    assert.match(due[3], /January planned dues Planner preview ₹37,550/);
    await click('.dsh-row');
    assert.equal(await page.evaluate(() => window.__tabs.at(-1)), 'creditcards');
    const ins = await texts('.dsh-ins');
    assert.equal(ins.length, 4);
    assert.match(ins[3], /Card bills of ₹1,32,565 are due/);
    // Live Split card.
    assert.match(await text('.dsh-g3 .dsh-card:nth-child(2)'), /YOU OWE OVERALL −₹2,77,750\.33/);
    // Top: items vs categories.
    assert.match((await texts('.dsh-top'))[0], /Plot Byana ₹10.0L/);
    await click('[data-a="group"]');
    assert.deepEqual((await texts('.dsh-top')).map((t) => t.split(' ₹')[0]), ['Property', 'Travel', 'Uncategorised']);
    // Activity: recent vs scheduled.
    assert.equal((await texts('.dsh-act')).length, 3);
    assert.match((await texts('.dsh-act'))[0], /30 DEC Milk Today · Daily FAIR ₹68\.00/);
    await click('[data-a="act:up"]');
    assert.match(await text('.dsh-note'), /Future-dated entries/);
    assert.match((await texts('.dsh-act'))[0], /1 FEB Cred loan 2027 · instalment 14 Scheduled FAIR ₹12,550\.00/);
    // Ask AI.
    assert.equal(await text('.dsh-g2 .dsh-col .dsh-ch small'), '7/10 left today');
    await click('[data-a="sugg:0"]');
    await settle();
    assert.match(await text('.dsh-ans'), /“How much did I spend this month\?” You spent ₹3,02,488\.16 this month\./);
    const askCall = await page.evaluate(() => window.__calls.find((c) => c[1] === '/api/ai/lookup'));
    assert.equal(askCall[2].mode, 'offline');
    assert.equal(await text('.dsh-g2 .dsh-col .dsh-ch small'), '6/10 left today');
    // Budget pop-up.
    assert.match(await text('.dsh-g2 .dsh-col .dsh-card:last-child'), /Set a monthly budget/);
    await click('[data-a="budget"]');
    assert.ok(await page.$('.modal.dsh-modal.is-420'));
    await click('[data-m="ok"]');
    assert.equal(await text('#dshErr'), 'Enter a budget above 0');
    await page.$eval('#dshBud', (el) => { el.value = '350000'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.match(await text('#dshBudHint'), /December so far is 86% of ₹3,50,000/);
    await click('[data-m="ok"]');
    assert.match(await text('.dsh-g2 .dsh-col .dsh-card:last-child'), /₹3,02,488 of ₹3,50,000 86% ₹47,512 left for 1 day/);
    assert.equal(await page.evaluate(() => localStorage.getItem('em.dash.budget.7')), '350000');
    // Customise pop-up hides cards and remembers the choice.
    await click('[data-a="custom"]');
    assert.equal((await texts('.dsh-wrow')).length, 10);
    await click('[data-m="w-insights"]');
    await click('[data-m="w-top"]');
    await click('[data-m="ok"]');
    assert.equal(await page.$$eval('.dsh-ins', (els) => els.length), 0);
    assert.equal(await page.$$eval('.dsh-top', (els) => els.length), 0);
    assert.ok(await page.$('.dsh-mix'), 'fair vs extra still shown');
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('em.dash.widgets.7'))).top, false);
    await click('[data-a="custom"]'); await click('[data-m="w-insights"]'); await click('[data-m="w-top"]'); await click('[data-m="ok"]');
    // Quick add.
    await click('[data-a="qa:add"]');
    await click('[data-m="ok"]');
    assert.equal(await text('#dshErr'), 'Enter an amount');
    await page.$eval('#dshAmt', (el) => { el.value = '450'; });
    await click('[data-m="quick-3"]');
    assert.equal(await page.$eval('#dshItem', (el) => el.value), 'Eating out');
    assert.equal(await text('#dshType button.on'), 'Extra');
    await click('[data-m="ok"]');
    await settle();
    const add = await page.evaluate(() => window.__calls.find((c) => c[1] === '/api/expenses'));
    assert.deepEqual(add[2], { item_name: 'Eating out', amount: 450, purchase_date: '2026-12-30', is_extra: true });
    assert.equal(await page.evaluate(() => document.getElementById('modalOverlay').style.display), 'none');
    assert.match(await page.evaluate(() => window.__toasts.at(-1)[0]), /₹450\.00 · Eating out added/);
    // Voice, scan, split.
    await click('[data-a="qa:voice"]'); await settle(100);
    await click('[data-a="qa:scan"]');
    await click('[data-a="qa:split"]');
    assert.deepEqual(await page.evaluate(() => window.__forms), ['form', 'voice:expense', 'scan']);
    assert.equal(await page.evaluate(() => window.__tabs.at(-1)), 'livesplit');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'dashboard-desktop.png'), fullPage: true });

    // Without access, the related actions and cards go away.
    await page.evaluate(() => { window.__noAccess = ['ailookup', 'expense_scan', 'livesplit', 'planner', 'recurring']; window.DashboardUi && loadDashboard(); });
    await settle();
    assert.deepEqual(await texts('.dsh-qa'), ['+ Add expense', '🎙 Voice']);
    assert.equal(await page.$$eval('#dshAiQ', (els) => els.length), 0);
    assert.match(await text('.dsh-g3 .dsh-card:first-child'), /Nothing due/);
    await page.evaluate(() => { window.__noAccess = []; });

    // Year with no data.
    await page.evaluate(() => { window.__data = { ...window.__data, selectedYear: '2025', monthlyTotals: [], monthlyByType: [], yearTotal: { total: 0, count: 0 }, recentExpenses: [], topItems: [] }; dashFilters.year = 2025; loadDashboard(); });
    await settle();
    assert.match(await text('.dsh-nodata'), /No expenses in 2025 yet/);
    await page.evaluate((d) => { window.__data = d; dashFilters.year = 2026; loadDashboard(); }, DATA);
    await settle();

    // Phone layout: nothing wider than the screen, KPIs two across, quick actions in one row.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await settle();
    const overflow = await page.evaluate(() => [...document.querySelectorAll('.dsh *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getClientRects().length).map((el) => el.className).slice(0, 5));
    assert.deepEqual(overflow, []);
    const kpiTops = await page.$$eval('.dsh-kpi', (els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    assert.equal(kpiTops[0], kpiTops[1]);
    assert.notEqual(kpiTops[1], kpiTops[2]);
    const qaTops = await page.$$eval('.dsh-qa', (els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
    assert.equal(qaTops, 1);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'dashboard-phone.png'), fullPage: true });
    await click('[data-a="qa:add"]');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'dashboard-phone-add.png') });

    assert.deepEqual(errors, []);
    console.log('dashboard design test passed');
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
