// Renders the real app shell from views/app.html with the new sidebar in a headless browser and checks
// groups, access filtering, badges, merged pages (EMIs, Trackers) and their tab strip, pins, folding,
// search (Ctrl K), the bell and profile pop-overs, log-out confirm, quick add, the icon rail,
// and the phone layout (drawer, bottom bar).
// Usage: node scripts/test-sidebar-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/sidebar-ui.js');

// Pure helpers.
{
  const all = () => true;
  assert.equal(ui.navKey('friendemis'), 'emis');
  assert.equal(ui.navKey('habittracker'), 'trackers');
  assert.equal(ui.navKey('planner'), 'planner');
  assert.equal(ui.targetTab('emis', all, 'friendemis'), 'friendemis');
  assert.equal(ui.targetTab('emis', all, 'nope'), 'emitracker');
  assert.equal(ui.targetTab('emis', (t) => t === 'emi', ''), 'emi');
  assert.equal(ui.targetTab('emis', () => false, ''), '');
  assert.equal(ui.targetTab('planner', all, ''), 'planner');
  const ids = (gs) => gs.map((g) => g.id);
  const base = ui.buildGroups({ can: (t) => t !== 'admin', pins: [], collapsed: {}, q: '' });
  assert.deepEqual(ids(base), ['main', 'money', 'friends', 'home']);
  assert.deepEqual(base[1].items, ['planner', 'banks', 'creditcards', 'emis', 'recurring', 'reports']);
  const pinned = ui.buildGroups({ can: all, pins: ['planner', 'dashboard', 'gone'], collapsed: { friends: true }, q: '' });
  assert.deepEqual(ids(pinned), ['main', 'pinned', 'money', 'friends', 'home', 'admin']);
  assert.deepEqual(pinned[1].items, ['planner']);
  assert.ok(!pinned[2].items.includes('planner'), 'a pinned page leaves its group');
  assert.equal(pinned[3].exp, false);
  const rail = ui.buildGroups({ can: all, pins: ['planner'], collapsed: { friends: true }, q: '', rail: true });
  assert.ok(!ids(rail).includes('pinned') && rail[1].items.includes('planner') && rail.every((g) => g.exp), 'rail shows every group open, no pinned group');
  assert.deepEqual(ui.buildGroups({ can: all, q: 'habit' })[0].items, ['trackers']);
  assert.deepEqual(ui.buildGroups({ can: all, q: 'emi calc' })[0].items, ['emis']);
  assert.deepEqual(ui.buildGroups({ can: all, q: 'ai lookup' })[0].items, ['ailookup']);
  assert.deepEqual(ui.buildGroups({ can: (t) => t !== 'tracker' && t !== 'habittracker', q: 'tracker' })[0].items, []);
  assert.equal(ui.relTime('2026-12-30T10:00:00Z', Date.parse('2026-12-30T10:20:00Z')), '20 min ago');
  assert.equal(ui.relTime('2026-12-29T10:00:00Z', Date.parse('2026-12-30T10:20:00Z')), 'Yesterday');
}

// app.html and app.js wiring.
const html = fs.readFileSync('views/app.html', 'utf8');
{
  assert.ok(!html.includes('class="nav-btn'), 'old nav buttons are gone');
  assert.ok(html.indexOf('src="/js/sidebar-ui.js') > 0 && html.indexOf('src="/js/sidebar-ui.js') < html.indexOf('src="/js/app.js'), 'sidebar-ui.js loads before app.js');
  assert.ok(html.indexOf('src="/js/dashboard-ui.js') < html.indexOf('src="/js/sidebar-ui.js'), 'dashboard helpers load first');
  assert.ok(html.includes('/css/sidebar.css') && html.includes('id="pageTabs"') && html.includes('id="sbxMBell"'));
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  assert.ok(app.includes('SidebarUi.init()') && app.includes('SidebarUi.setActive(currentTab)') && app.includes('window.__navState'));
  assert.ok(!app.includes("querySelectorAll('.nav-btn"), 'app.js no longer toggles old nav buttons');
}
const shell = html.slice(html.indexOf('<div class="app-mobile-topbar">'), html.indexOf('<script src="/js/utils.js'));

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (req.url().endsWith('/favicon.svg')) return req.respond({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync('public/favicon.svg') });
      return req.respond({ status: 200, contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><body class="app-page">${shell}</body>` });
    });
    await page.goto('http://sidebar.test/');
    for (const css of ['app.css', 'dashboard.css', 'sidebar.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `
      var currentTab = 'expenses', _userRole = 'user', _notificationUnread = 2, _approvalBadgeCounts = { societies: 3, tenants: 0 };
      var _currentUser = { id: 7, display_name: 'Himanshu Sharma', email: 'hs@example.test', role: 'user', currency_code: 'INR' };
      window._currentUser = _currentUser;
      window.__navState = () => ({ currentTab, _currentUser, _userRole, _notificationUnread, _approvalBadgeCounts });
      window.__calls = []; window.__toasts = []; window.__tabs = []; window.__noAccess = ['admin', 'smartcapture']; window.__out = 0; window.__prof = [];
      function toast(m, t){ window.__toasts.push([m, t]); }
      function canAccessTab(t){ return !window.__noAccess.includes(t); }
      function switchTab(t){ if (!canAccessTab(t)) return; window.__tabs.push(t); currentTab = t; if (innerWidth <= 768) toggleSidebar(false); SidebarUi.setActive(t); }
      function toggleSidebar(open){ const s = document.getElementById('sidebar'), b = document.getElementById('sidebarBackdrop'); if (innerWidth > 768) return; const o = typeof open === 'boolean' ? open : !s.classList.contains('open'); s.classList.toggle('open', o); b.classList.toggle('show', o); document.body.classList.toggle('sidebar-open', o); }
      function showProfileSettings(t){ window.__prof.push(t || 'profile'); }
      function logout(){ window.__out++; }
      function setNotificationUnread(n){ _notificationUnread = n; SidebarUi.renderCounts(); }
      function refreshNotificationUnreadCount(){}
      function getNotificationTargetTab(x){ return x.target_screen || ''; }
      async function showExpenseForm(){}
      async function api(url, opts = {}) {
        window.__calls.push([opts.method || 'GET', url, opts.body || null]);
        if (url.startsWith('/api/planner/monthly')) return { accounts: [{ id: 1, bank_name: 'HDFC', balance: 200000, min_balance: 10000, is_default: true }],
          payments: [{ id: 1, name: 'Rent', amount: 25000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }],
          emiDues: [], ccDues: [{ id: 4, card_name: 'HDFC Regalia', net_payable: 100000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }, { id: 5, card_name: 'Amex', net_payable: 32565, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }] };
        if (url.startsWith('/api/dashboard')) return { oweCount: 3, totalOwe: 3000 };
        if (url.startsWith('/api/notifications?')) return { notifications: [
          { id: 11, title: 'Add expenses', body: 'Did you log your expenses today?', is_read: false, created_at: new Date(Date.now() - 600000).toISOString() },
          { id: 12, title: 'Navjot nudged you', body: 'Live Split · ₹120.31', is_read: true, created_at: new Date(Date.now() - 90000000).toISOString(), target_screen: 'livesplit' } ] };
        if (url.startsWith('/api/notifications/read-all')) return { success: true };
        if (url.startsWith('/api/expenses')) return { success: true };
        return {};
      }` });
    for (const js of ['planner-ui.js', 'recurring-ui.js', 'dashboard-ui.js', 'sidebar-ui.js']) await page.addScriptTag({ path: 'public/js/' + js });
    await page.evaluate(() => { localStorage.clear(); SidebarUi.init(); SidebarUi.setActive(currentTab); });
    await new Promise((r) => setTimeout(r, 450));

    const state = () => page.evaluate(() => {
      const sb = document.getElementById('sidebar');
      return {
        heads: [...sb.querySelectorAll('.sbx-gh span')].map((x) => x.textContent),
        items: [...sb.querySelectorAll('.sbx-it[data-sb="go"]')].map((x) => x.querySelector('.sbx-l').textContent),
        active: [...sb.querySelectorAll('.sbx-row.on .sbx-l')].map((x) => x.textContent),
        pills: Object.fromEntries([...sb.querySelectorAll('.sbx-row')].filter((r) => r.querySelector('.sbx-pill')).map((r) => [r.querySelector('.sbx-l').textContent, r.querySelector('.sbx-pill').textContent])),
        dots: [...sb.querySelectorAll('.sbx-row')].filter((r) => r.querySelector('.sbx-dot')).map((r) => r.querySelector('.sbx-l').textContent),
        bell: sb.querySelector('.sbx-bell em')?.textContent || '',
        width: sb.getBoundingClientRect().width,
        ptabs: [...document.querySelectorAll('#pageTabs button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')),
        tab: currentTab,
      };
    });
    const click = (sel) => page.$eval(sel, (el) => el.click());
    const go = (label) => page.evaluate((l) => [...document.querySelectorAll('#sidebar .sbx-it[data-sb="go"]')].find((b) => b.querySelector('.sbx-l').textContent === l).click(), label);

    let st = await state();
    assert.deepEqual(st.heads, ['Money', 'Friends & trips', 'Home & family']);
    assert.deepEqual(st.items, ['Dashboard', 'Expenses', 'Ask AI', 'Planner', 'Bank accounts', 'Credit cards', 'EMIs', 'Recurring', 'Reports', 'Live Split', 'Trips', 'Divide petrol', 'Societies', 'Tenants', 'School kids', 'Trackers']);
    assert.deepEqual(st.active, ['Expenses']);
    const due = await page.evaluate(() => DashboardUi.compact(PlannerUi.buildModel({ accounts: [{ id: 1, bank_name: 'HDFC', balance: 200000, min_balance: 10000, is_default: true }], payments: [{ id: 1, name: 'Rent', amount: 25000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }], emiDues: [], ccDues: [{ id: 4, card_name: 'HDFC Regalia', net_payable: 100000, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }, { id: 5, card_name: 'Amex', net_payable: 32565, paid_amount: 0, status: 'pending', due_date: '2026-12-31' }] }, false, new Date().toISOString().slice(0, 7), {}).remaining));
    assert.deepEqual(st.pills, { Planner: due, 'Credit cards': '2', Societies: '3' });
    assert.ok(due.startsWith('₹'), `planner badge is money: ${due}`);
    assert.deepEqual(st.dots, ['Live Split'], 'red dot when you owe friends');
    assert.equal(st.bell, '2');
    assert.ok(st.width > 240 && st.width < 256, `sidebar width ${st.width}`);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-desktop.png') });

    // Merged EMIs page: one entry, a tab strip, remembers the last tab.
    await go('EMIs');
    st = await state();
    assert.equal(st.tab, 'emitracker');
    assert.deepEqual(st.ptabs, ['My EMIs*', 'Friend EMIs', 'EMI calculator']);
    await page.evaluate(() => document.querySelector('#pageTabs [data-pt="friendemis"]').click());
    st = await state();
    assert.equal(st.tab, 'friendemis');
    assert.deepEqual(st.active, ['EMIs']);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-emis.png') });
    await go('Planner');
    assert.deepEqual((await state()).ptabs, []);
    await go('EMIs');
    assert.equal((await state()).tab, 'friendemis', 'EMIs reopens on the last tab');
    // A merged page with one open tab shows no strip.
    await page.evaluate(() => { window.__noAccess.push('habittracker'); SidebarUi.render(); });
    await go('Trackers');
    st = await state();
    assert.equal(st.tab, 'tracker');
    assert.deepEqual(st.ptabs, []);

    // Pins and folding are saved per user.
    await page.evaluate(() => document.querySelector('#sidebar .sbx-pin[data-k="planner"]').click());
    st = await state();
    assert.deepEqual(st.heads, ['Pinned', 'Money', 'Friends & trips', 'Home & family']);
    assert.equal(st.items.filter((x) => x === 'Planner').length, 1);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('em.nav.7')).pins), ['planner']);
    await page.evaluate(() => document.querySelector('#sidebar [data-sb="grp"][data-g="friends"]').click());
    st = await state();
    assert.ok(!st.items.includes('Live Split') && st.items.includes('Societies'));
    await page.evaluate(() => document.querySelector('#sidebar [data-sb="grp"][data-g="friends"]').click());

    // Search with Ctrl K, old names find merged pages, Enter opens the first hit.
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sbxQ');
    await page.keyboard.type('emi calc');
    st = await state();
    assert.deepEqual(st.heads, ['Results']);
    assert.deepEqual(st.items, ['EMIs']);
    await page.keyboard.press('Enter');
    assert.equal((await state()).tab, 'friendemis');
    await page.focus('#sbxQ');
    await page.keyboard.type('zzz');
    assert.match(await page.$eval('#sbxNav', (n) => n.textContent), /No page called/);
    await page.keyboard.press('Escape');
    assert.equal((await state()).heads[0], 'Pinned');

    // Bell pop-over.
    await click('#sidebar [data-sb="bell"]');
    await new Promise((r) => setTimeout(r, 50));
    const pop = await page.$eval('#sbxPop', (p) => ({ t: p.innerText, n: p.querySelectorAll('.sbx-pn').length, unread: p.querySelectorAll('.sbx-pn.is-new').length }));
    assert.equal(pop.n, 2);
    assert.equal(pop.unread, 1);
    assert.match(pop.t, /Add expenses[\s\S]*10 min ago/);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-bell.png') });
    await click('#sbxPop [data-pop="readall"]');
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(await page.evaluate(() => __calls.some(([m, u]) => m === 'POST' && u === '/api/notifications/read-all')));
    assert.equal((await state()).bell, '');
    await click('#sbxPop [data-pop="n-1"]');
    assert.equal((await state()).tab, 'livesplit', 'a notification opens its page');
    assert.equal(await page.$('#sbxPop'), null);

    // Profile menu and log-out confirm.
    await click('#sidebar [data-sb="me"]');
    assert.deepEqual(await page.$$eval('#sbxPop button', (b) => b.map((x) => x.lastChild.textContent)), ['Profile settings', 'Logged-in devices', 'Help & videos', 'Log out']);
    await click('#sbxPop [data-pop="dev"]');
    assert.deepEqual(await page.evaluate(() => __prof), ['dev']);
    await click('#sidebar [data-sb="me"]');
    await click('#sbxPop [data-pop="out"]');
    await page.waitForSelector('.confirm-overlay .confirm-btn-yes');
    assert.match(await page.$eval('.confirm-overlay', (o) => o.innerText), /Log out\?/);
    await click('.confirm-overlay .confirm-btn-yes');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(await page.evaluate(() => __out), 1);

    // Quick add from the sidebar.
    await click('#sidebar [data-sb="add"]');
    await page.waitForSelector('#dshAmt');
    await page.evaluate(() => closeModal());

    // Icon rail.
    await click('#sidebar [data-sb="rail"]');
    await new Promise((r) => setTimeout(r, 450));
    st = await state();
    assert.ok(st.width > 68 && st.width < 76, `rail width ${st.width}`);
    assert.ok(await page.$eval('#sidebar .sbx-l', (l) => getComputedStyle(l).display === 'none'));
    assert.ok(!st.heads.length);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-rail.png') });
    await click('#sidebar [data-sb="rail"]');
    await new Promise((r) => setTimeout(r, 450));
    assert.ok((await state()).width > 240);

    // Phone: drawer, bottom bar, page title, bell, merged-page strip.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 450));
    await page.evaluate(() => SidebarUi.render());
    const bar = await page.$$eval('#sbxBar button', (b) => b.map((x) => x.getAttribute('data-bar')));
    assert.deepEqual(bar, ['dashboard', 'expenses', '+', 'livesplit', 'more']);
    assert.equal(await page.$eval('#sbxMTitle', (t) => t.textContent), 'Live Split');
    assert.ok(await page.$eval('#sbxMBell', (b) => !b.hidden && getComputedStyle(b).display === 'flex'));
    await click('#sbxBar [data-bar="more"]');
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(await page.$eval('#sidebar', (s) => s.classList.contains('open') && s.getBoundingClientRect().left >= 0));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-phone-drawer.png') });
    await go('EMIs');
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(await page.$eval('#sidebar', (s) => !s.classList.contains('open')));
    assert.ok(await page.$eval('#pageTabs', (p) => getComputedStyle(p).position === 'fixed' && p.getBoundingClientRect().top === 64));
    assert.equal(await page.$eval('#sbxMTitle', (t) => t.textContent), 'EMIs');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `no sideways scroll on phones (${overflow}px)`);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'sidebar-phone.png') });

    assert.deepEqual(errors, []);
    console.log('sidebar design test passed');
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err); process.exit(1); });
