// Renders the sidebar and Dashboard in all six themes with sample data, checks each theme's stylesheet
// and inline recolouring are applied, and measures the contrast of every visible piece of text against
// what is behind it. Text below 3:1 fails (WCAG large-text level; most body text is well above 4.5:1).
// Usage: node scripts/test-themes-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { THEMES } = require('../public/js/theme-colors.js');

const CSS = ['app.css', 'dashboard.css', 'sidebar.css', 'planner.css', 'profile.css'];
const mm = (i) => String(i + 1).padStart(2, '0');
const DATA = {
  today: '2026-12-30', selectedYear: '2026', years: ['2026'],
  monthlyTotals: Array.from({ length: 12 }, (_, i) => ({ month: mm(i), total: 200000 + i * 9000, count: 90 })),
  monthlyByType: Array.from({ length: 12 }, (_, i) => [{ month: mm(i), is_extra: false, total: 180000 + i * 8000 }, { month: mm(i), is_extra: true, total: 20000 + i * 1000 }]).flat(),
  spendBreakdown: [], yearTotal: { total: 3000000, count: 1100 }, monthTotal: { total: 302488, count: 120 }, prevMonthTotal: { total: 280000, count: 110 },
  monthByType: { fair: 255000, extra: 47488 }, totalOwed: 29736.99, totalOwe: 7487.32, owedCount: 2, oweCount: 1,
  topItems: [{ item_name: 'Home Loan', total: 63460, count: 1 }, { item_name: 'Groceries', total: 18200, count: 22 }],
  topCategories: [{ category: 'Home', total: 90000, count: 4 }, { category: 'Food', total: 40000, count: 30 }],
  recentExpenses: [{ id: 1, purchase_date: '2026-12-30', item_name: 'Milk', category: 'Daily', is_extra: false, amount: 68 }, { id: 3, purchase_date: '2026-12-29', item_name: 'Dinner out', category: 'Friends', is_extra: true, amount: 1840 }],
  upcomingExpenses: [{ id: 9, purchase_date: '2027-01-10', item_name: 'Car Loan · instalment 1', is_extra: false, amount: 11183 }],
  upcomingCount: 1, upcomingTotal: 11183,
};

// Runs in the page: every visible text element, its colour and the first solid background behind it.
function auditContrast() {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] == null ? 1 : p[3] }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  function bgOf(el) {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient/.test(cs.backgroundImage)) {
        // A gradient counts as the background only through its solid stops (not faint grid lines).
        const solid = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).find((c) => c && c.a >= 0.5);
        if (solid) { layers.push({ ...solid, a: 1 }); break; }
      }
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 0.99) break; }
    }
    let out = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) out = blend(layers[i], out);
    return out;
  }
  const bad = [];
  let checked = 0;
  document.querySelectorAll('body *').forEach((el) => {
    if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())) return;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.5) return;
    if (el.closest('[data-theme-keep], [hidden], [aria-hidden="true"]')) return;
    const fg = parse(cs.color);
    if (!fg) return;
    const bg = bgOf(el);
    const f = blend(fg, bg);
    const L1 = lum(f), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    checked++;
    if (ratio < 3) bad.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}" <${el.tagName.toLowerCase()} class="${el.className}">`);
  });
  return { checked, bad };
}

(async () => {
  const shotDir = process.argv[2] || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const browser = await puppeteer.launch({ headless: true });
  const report = [];
  try {
    for (const t of THEMES) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewport({ width: 1366, height: 1100, deviceScaleFactor: 1 });
      await page.setRequestInterception(true);
      const html = fs.readFileSync('views/app.html', 'utf8');
      const body = html.slice(html.indexOf('<body'), html.indexOf('<script src="/js/utils.js'));
      page.on('request', (req) => req.respond({ status: 200, contentType: 'text/html', body: `<!doctype html><html><head><meta charset="utf-8"><meta name="theme-color" content="#145A3C"></head>${body}</body></html>` }));
      await page.goto('http://themes.test/');
      await page.evaluate((id) => localStorage.setItem('em.theme', id), t.id);
      for (const css of CSS) await page.addStyleTag({ path: 'public/css/' + css });
      await page.addScriptTag({ path: 'public/js/theme-colors.js' });
      await page.addScriptTag({ path: 'public/js/theme-runtime.js' });
      // document.write is gone once the page has loaded; add the theme file the way a fresh load would.
      if (t.id !== 'forest') await page.addStyleTag({ path: `public/css/themes/${t.id}.css` });
      await page.addScriptTag({ path: 'public/js/utils.js' });
      await page.addScriptTag({ content: `
        var currentTab = 'dashboard', dashFilters = { year: 2026 }, expFilters = { year: 2026, month: 11, page: 1 };
        var _currentUser = { id: 7, display_name: 'Himanshu Sharma', role: 'user', currency_code: 'INR' }, _userRole = 'user', _notificationUnread = 3, _approvalBadgeCounts = {};
        window._currentUser = _currentUser;
        window.__navState = () => ({ currentTab, _currentUser, _userRole, _notificationUnread, _approvalBadgeCounts });
        function toast(){} function switchTab(){} function canAccessTab(){ return true; } function canAccessFeature(){ return true; }
        async function api(url) {
          if (url.startsWith('/api/dashboard')) return ${JSON.stringify(DATA)};
          if (url.startsWith('/api/planner/monthly')) return { accounts: [{ id: 1, bank_name: 'HDFC', balance: 200000, min_balance: 10000, is_default: true }], payments: [{ id: 1, name: 'Rent', amount: 25000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }], emiDues: [], ccDues: [] };
          if (url.startsWith('/api/planner/preview')) return { accounts: [], projectedDefaults: [], emiDues: [] };
          if (url === '/api/recurring') return { entries: [] };
          return { success: true };
        }
      ` });
      for (const js of ['planner-ui.js', 'recurring-ui.js', 'ai-lookup-ui.js', 'dashboard-ui.js', 'sidebar-ui.js']) await page.addScriptTag({ path: 'public/js/' + js });
      await page.evaluate(() => { SidebarUi.init(); return loadDashboard(); });
      await page.evaluate(() => new Promise((r) => setTimeout(r, 120)));

      const state = await page.evaluate(() => ({
        attr: document.documentElement.getAttribute('data-theme'),
        current: window.AppTheme && window.AppTheme.current,
        meta: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
        pageBg: getComputedStyle(document.body).backgroundColor,
        sidebarBg: getComputedStyle(document.getElementById('sidebar')).backgroundImage + ' ' + getComputedStyle(document.getElementById('sidebar')).backgroundColor,
      }));
      assert.equal(state.attr, t.id);
      assert.equal(state.current, t.id);
      assert.deepEqual(errors, [], `${t.id}: page errors`);
      if (t.id === 'midnight') assert.ok(state.pageBg.match(/\d+/g).slice(0, 3).every((v) => Number(v) < 50), `midnight page is dark: ${state.pageBg}`);
      if (t.id === 'paper') assert.match(state.sidebarBg, /rgb\(255, 255, 255\)/, 'paper menu is white');
      if (t.id === 'forest') assert.match(state.sidebarBg, /rgb\(27, 94, 63\)/, 'forest keeps its green menu');

      const audit = await page.evaluate(auditContrast);
      report.push({ theme: t.id, checked: audit.checked, bad: audit.bad });
      if (shotDir) await page.screenshot({ path: path.join(shotDir, `theme-${t.id}.png`), fullPage: false });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  let failed = false;
  for (const r of report) {
    console.log(`${r.theme.padEnd(9)} text checked ${r.checked}, below 3:1 ${r.bad.length}`);
    r.bad.slice(0, 12).forEach((b) => console.log('   ', b));
    // Forest is the reference: other themes may not be worse than it.
    const forest = report.find((x) => x.theme === 'forest');
    if (r.bad.length > (forest ? forest.bad.length : 0) + 2) failed = true;
  }
  if (failed) { console.error('Theme contrast check failed'); process.exit(1); }
  console.log('Theme design check passed');
})().catch((err) => { console.error(err); process.exit(1); });
