// Renders the public landing page (views/landing.html) in a headless browser with mocked public APIs: live stats,
// plans with the monthly/yearly switch and "+N more", feature filters, tour tabs (click + arrow keys), store links,
// the phone menu, and no sideways scrolling at phone, tablet and desktop widths.
// Usage: node scripts/test-landing-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const ORIGIN = 'http://landing.test';
const PLANS = [
  // Same shape as GET /api/public/plans: price_monthly / price_yearly numbers, pages as an array.
  { name: 'Basic', description: 'Start tracking for free.', is_free: true, is_active: true, price_monthly: 0, price_yearly: 0, pages: ['dashboard', 'expenses', 'friends'] },
  { name: 'Friends plan <b>', description: 'Everything for a busy month.', is_free: false, is_active: true, price_monthly: 0, price_yearly: 0, pages: ['dashboard', 'expenses', 'planner', 'banks', 'creditcards', 'emitracker', 'emi', 'recurring', 'livesplit', 'trips', 'reports', 'ailookup'] },
  { name: 'Premium', description: 'Homes, kids and portals.', is_free: false, is_active: true, price_monthly: 0, price_yearly: 0, pages: ['societies', 'tenants', 'schoolkids'] },
];

function serve(page) {
  return page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.origin !== ORIGIN) return r.abort();
    const send = (body, type) => r.respond({ status: 200, contentType: type, body });
    if (url.pathname === '/') return send(fs.readFileSync('views/landing.html'), 'text/html; charset=utf-8');
    if (url.pathname === '/api/public/stats') return send(JSON.stringify({ stats: { unique_users: 112, expense_items: 13420, app_downloads: 84, daily_visitors: 41 } }), 'application/json');
    if (url.pathname === '/api/public/plans') return send(JSON.stringify({ plans: PLANS }), 'application/json');
    if (url.pathname === '/runtime-config.js') return send('window.__appRuntimeConfig={androidPlayStoreUrl:"https://play.example/app"};', 'text/javascript');
    const file = path.join('public', url.pathname);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return send(fs.readFileSync(file), url.pathname.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript');
    return r.respond({ status: 404, body: '' });
  });
}

(async () => {
  const shotDir = process.argv[2] || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const html = fs.readFileSync('views/landing.html', 'utf8');
  for (const must of ['rel="canonical"', 'application/ld+json', 'og:title', 'id="playStoreBadge"', 'id="appStoreBadge"', 'data-public-stat="unique_users"', 'id="plansGrid"', '/js/mobile-app-banner.js']) assert.ok(html.includes(must), `keeps ${must}`);
  assert.equal(html.charCodeAt(0), 0xfeff, 'keeps the BOM');

  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    serve(page);
    await page.setViewport({ width: 1366, height: 900 });
    await page.goto(ORIGIN + '/', { waitUntil: 'networkidle0' });
    await page.addStyleTag({ content: 'html{scroll-behavior:auto!important}' }); // clicks must not land mid smooth-scroll
    // Scroll targets to the middle first so the sticky top bar never sits over them.
    const tap = async (sel) => { await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' })); await page.click(sel); };

    // stats + store links
    const stats = await page.$$eval('[data-public-stat]', (n) => n.map((x) => x.textContent));
    assert.deepEqual(stats, ['112+', '13.4K+', '84+', '41+']);
    assert.equal(await page.$eval('#playStoreBadge', (a) => a.href), 'https://play.example/app');
    assert.ok((await page.$$eval('[data-store="play"]', (a) => a.map((x) => x.href))).every((h) => h === 'https://play.example/app'));
    assert.ok(await page.$eval('#appStoreBadge', (a) => a.href.includes('apps.apple.com')));

    // plans: escaped names, featured, more toggle, yearly switch
    let plans = await page.$$eval('#plansGrid .plan', (n) => n.map((p) => ({ name: p.querySelector('.plan-name').textContent, feat: p.classList.contains('feat'), price: p.querySelector('.plan-price').textContent, shown: [...p.querySelectorAll('li')].filter((l) => !l.hidden).length })));
    assert.deepEqual(plans.map((p) => p.name), ['Basic', 'Friends plan <b>', 'Premium']);
    assert.deepEqual(plans.map((p) => p.feat), [false, true, false]);
    assert.deepEqual(plans.map((p) => p.price), ['₹0/mo', '₹99/mo', '₹199/mo'], 'list prices when the plan has none');
    assert.equal(plans[1].shown, 7);
    assert.match(await page.$eval('#plansGrid .plan.feat .plan-yr', (b) => b.textContent), /or ₹1,089\/year · 1 month free/);
    await tap('#plansGrid .plan.feat .plan-more');
    assert.equal(await page.$$eval('#plansGrid .plan.feat li', (l) => l.filter((x) => !x.hidden).length), 12);
    assert.equal(await page.$eval('#billWrap', (b) => getComputedStyle(b).display), 'flex');
    assert.equal(await page.$eval('#billSave', (b) => b.textContent), '1 month free');
    await tap('#billWrap [data-bill="y"]');
    assert.equal(await page.$eval('#billWrap [data-bill="y"]', (b) => b.getAttribute('aria-pressed')), 'true');
    plans = await page.$$eval('#plansGrid .plan', (n) => n.map((p) => [p.querySelector('.plan-price').textContent, (p.querySelector('.plan-was') || {}).textContent || '']));
    assert.deepEqual(plans, [['₹0/mo', ''], ['₹1,089/yr', '₹1,188 you save ₹99'], ['₹2,189/yr', '₹2,388 you save ₹199']], 'yearly = 11 months');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'plans-yearly.png'), clip: await page.$eval('#plans', (s) => { const r = s.getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height }; }) });
    await tap('#billWrap [data-bill="m"]');
    assert.equal(await page.$eval('#plansGrid .plan.feat .plan-price', (b) => b.textContent), '₹99/mo');

    // features filter
    const total = await page.$$eval('#featGrid .fc', (n) => n.length);
    assert.equal(await page.$eval('#featSeg [data-f="all"] i', (i) => i.textContent), String(total));
    await tap('#featSeg [data-f="home"]');
    const visible = await page.$$eval('#featGrid .fc', (n) => n.filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.dataset.c));
    assert.ok(visible.length > 3 && visible.every((c) => c === 'home'));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'features-home.png'), clip: await page.$eval('#features', (s) => { const r = s.getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height }; }) });
    await tap('#featSeg [data-f="all"]');

    // tour tabs
    await tap('#tab-ai');
    assert.deepEqual(await page.$$eval('.spanel', (p) => p.filter((x) => !x.hidden).map((x) => x.id)), ['p-ai']);
    await page.focus('#tab-ai');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-home');
    assert.deepEqual(await page.$$eval('.spanel', (p) => p.filter((x) => !x.hidden).map((x) => x.id)), ['p-home']);
    await page.keyboard.press('Home');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-exp');

    // desktop layout
    assert.equal(await page.$eval('.nav-links', (n) => getComputedStyle(n).display), 'flex');
    assert.equal(await page.$eval('#menuBtn', (n) => getComputedStyle(n).display), 'none');
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(await overflow() <= 0, 'no sideways scroll on desktop');
    if (shotDir) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: path.join(shotDir, 'desktop-hero.png') });
      await page.screenshot({ path: path.join(shotDir, 'desktop-full.png'), fullPage: true });
    }

    for (const width of [1024, 820, 390, 360]) {
      await page.setViewport({ width, height: 860 });
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(await overflow() <= 0, `no sideways scroll at ${width}px (${await overflow()}px)`);
      if (shotDir && (width === 820 || width === 390)) await page.screenshot({ path: path.join(shotDir, `w${width}-full.png`), fullPage: true });
    }

    // phone: six feature cards with titles until "Show all"
    const shownCards = () => page.$$eval('#featGrid .fc', (n) => n.filter((c) => getComputedStyle(c).display !== 'none').length);
    assert.equal(await shownCards(), 6);
    assert.ok(await page.$eval('#featGrid .fc .m-t', (t) => getComputedStyle(t).display === 'block' && t.textContent === 'Expense tracker'), 'phone cards keep their titles');
    assert.equal(await page.$eval('#featMore', (b) => b.textContent), `Show all ${total} features`);
    await tap('#featMore');
    assert.equal(await shownCards(), total);
    assert.equal(await page.$eval('#featMore', (b) => getComputedStyle(b).display), 'none');
    assert.equal(await page.$eval('.hero-stores .store b', (b) => getComputedStyle(b).color), 'rgb(255, 255, 255)', 'store text stays white');

    // phone menu
    assert.equal(await page.$eval('#menuBtn', (n) => getComputedStyle(n).display), 'flex');
    assert.equal(await page.$eval('.nav-links', (n) => getComputedStyle(n).display), 'none');
    await page.evaluate(() => scrollTo(0, 0));
    await tap('#menuBtn');
    assert.equal(await page.$eval('#menuBtn', (b) => b.getAttribute('aria-expanded')), 'true');
    assert.ok(await page.$eval('#mobileMenu', (m) => m.getBoundingClientRect().height > 100));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'phone-menu.png') });
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#menuBtn', (b) => b.getAttribute('aria-expanded')), 'false');
    await tap('#menuBtn');
    await tap('#mobileMenu a[href="#plans"]');
    assert.equal(await page.$eval('#menuBtn', (b) => b.getAttribute('aria-expanded')), 'false', 'menu closes after a link');

    assert.deepEqual(errors, []);
    console.log('landing design test passed');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
