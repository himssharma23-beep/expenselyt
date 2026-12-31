// Renders the Manage categories popup with sample data in a headless browser: toolbar (search, All/Default/Yours,
// Add), compact cards with chips, expand, add/rename/delete flows with the styled confirm, and the phone layout.
// Usage: node scripts/test-categories-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const sub = (id, name, mine = false) => ({ id, name, is_global: !mine, can_edit: mine, can_delete: mine });
const cat = (id, name, icon, subs, mine = false) => ({ id, name, icon, is_global: !mine, can_edit: mine, can_delete: mine, can_add_subcategories: true, subcategories: subs });
const LIBRARY = [
  cat(1, 'Apparel', '👕', [sub(11, 'Clothing'), sub(12, 'Fashion'), sub(13, 'Laundry'), sub(14, 'Shoes')]),
  cat(2, 'Food', '🍔', [sub(21, 'Beverages'), sub(22, 'Dinner'), sub(23, 'Eating out'), sub(24, 'Groceries'), sub(25, 'Snacks'), sub(26, 'Tiffin', true)]),
  cat(3, 'Health', '', [sub(31, 'Hospital'), sub(32, 'Medicine')]),
  cat(4, 'Pets', '🐶', []),
  cat(5, 'Side hustle', '💼', [sub(51, 'Tools', true)], true),
];

(async () => {
  const shotDir = process.argv[2] || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const html = fs.readFileSync('views/app.html', 'utf8');
  assert.ok(html.indexOf('/js/categories-ui.js') > html.indexOf('/js/app.js'), 'categories-ui.js loads after app.js');
  assert.ok(html.includes('/css/categories.css'));
  assert.ok(fs.readFileSync('scripts/build.js', 'utf8').includes('public/js/categories-ui.js'));

  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
    await page.setViewport({ width: 1280, height: 900 });
    await page.setContent('<main id="main"></main><div class="overlay" id="modalOverlay" style="display:none" onclick="closeModal(event)"><div class="modal" id="modalContent"></div></div><div id="toast"></div>');
    for (const css of ['app.css', 'expenses.css', 'categories.css']) await page.addStyleTag({ path: `public/css/${css}` });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `window.__lib=${JSON.stringify(LIBRARY)};window.__calls=[];` });
    await page.addScriptTag({ path: 'public/js/app.js' });
    await page.addScriptTag({ content: `
      const c=x=>JSON.parse(JSON.stringify(x));let nextId=100;
      const out=()=>({success:true,categories:__lib.map(x=>x.name),library:c(__lib)});
      api=async(url,o={})=>{__calls.push([url,o.method||'GET',o.body?c(o.body):null]);
        if(url==='/api/expenses/categories'&&o.method==='POST'){__lib.push({id:nextId++,name:o.body.name,icon:o.body.icon,is_global:false,can_edit:true,can_delete:true,can_add_subcategories:true,subcategories:[]});return out();}
        let m=url.match(/^\\/api\\/expenses\\/categories\\/(\\d+)\\/subcategories$/);
        if(m){__lib.find(x=>x.id==m[1]).subcategories.push({id:nextId++,name:o.body.name,is_global:false,can_edit:true,can_delete:true});return out();}
        m=url.match(/^\\/api\\/expenses\\/categories\\/(\\d+)$/);
        if(m&&o.method==='DELETE'){__lib=__lib.filter(x=>x.id!=m[1]);return out();}
        if(m&&o.method==='PUT'){Object.assign(__lib.find(x=>x.id==m[1]),{name:o.body.name,icon:o.body.icon});return out();}
        m=url.match(/^\\/api\\/expenses\\/subcategories\\/(\\d+)$/);
        if(m&&o.method==='DELETE'){__lib.forEach(x=>x.subcategories=x.subcategories.filter(s=>s.id!=m[1]));return out();}
        if(m&&o.method==='PUT'){__lib.forEach(x=>x.subcategories.forEach(s=>{if(s.id==m[1])s.name=o.body.name}));return out();}
        if(url.startsWith('/api/expenses/categories'))return out();
        return {};};
      toast=(m)=>{window.__toast=m;};
    ` });
    await page.addScriptTag({ path: 'public/js/categories-ui.js' });

    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = (sel) => page.$$eval(sel, (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
    const click = async (sel) => { await page.click(sel); await tick(); };
    const visibleNames = () => page.$$eval('.ctx-card:not([hidden]) .ctx-name b', (els) => els.map((e) => e.textContent));
    const shot = async (n) => { if (shotDir) await page.screenshot({ path: path.join(shotDir, n), fullPage: false }); };
    const noOverflow = async (w, label) => { const x = await page.$eval('#modalContent', (el) => el.scrollWidth - el.clientWidth); assert.ok(x <= 1, `no horizontal overflow (${label}): ${x}`); };

    await page.evaluate(() => { _expenseCategoryLibrary = []; return showExpenseCategoriesManager(); });
    await page.waitForSelector('.ctx-card');
    assert.ok(await page.$('#modalContent.ctx-modal'));
    assert.ok((await text('#modalContent .modal-head')).includes('Manage categories'));
    assert.deepEqual(await texts('.ctx-seg button'), ['All 5', 'Default 4', 'Yours 1']);
    assert.ok((await text('.ctx-sum')).startsWith('5 categories 13 subcategories 1 yours'));
    assert.deepEqual(await visibleNames(), ['Apparel', 'Food', 'Health', 'Pets', 'Side hustle']);
    assert.ok((await text('.ctx-card[data-id="2"] .ctx-main small')).includes('6 subcategories · 1 yours'));
    assert.deepEqual(await texts('.ctx-card[data-id="2"] .ctx-chips span'), ['Beverages', 'Dinner', 'Eating out', 'Groceries']);
    assert.equal(await text('.ctx-card[data-id="2"] .ctx-more'), '+2 more');
    assert.equal(await text('.ctx-card[data-id="4"] .ctx-main small'), 'No subcategories');
    assert.notEqual(await text('.ctx-card[data-id="3"] .ctx-ic'), '');
    // Defaults: no edit/delete; yours: edit + delete.
    assert.equal(await page.$$eval('.ctx-card[data-id="1"] .ctx-acts .ctx-ib', (e) => e.length), 2, 'add-sub + expand');
    assert.equal(await page.$$eval('.ctx-card[data-id="5"] .ctx-acts .ctx-ib', (e) => e.length), 4);
    assert.equal(await text('.ctx-card[data-id="5"] .ctx-badge'), 'YOURS');
    const h = await page.$eval('.ctx-card[data-id="1"]', (el) => el.getBoundingClientRect().height);
    assert.ok(h < 90, `compact card: ${h}`);
    const cols = await page.$$eval('.ctx-card', (els) => new Set(els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().top))).size);
    assert.equal(cols, 1, 'two cards per row on desktop');
    await noOverflow(1280, 'desktop');
    await shot('ctx-desktop.png');

    // Search filters without re-rendering (focus stays).
    await page.type('#ctxCatSearch', 'tiff');
    await tick();
    assert.deepEqual(await visibleNames(), ['Food'], 'matches a subcategory');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ctxCatSearch');
    await page.$eval('#ctxCatSearch', (el) => { el.value = 'zzz'; el.dispatchEvent(new Event('input')); });
    await tick();
    assert.equal(await page.$eval('.ctx-none', (el) => el.hidden), false);
    await page.$eval('#ctxCatSearch', (el) => { el.value = ''; el.dispatchEvent(new Event('input')); });
    await tick();
    // Filter segment.
    await click('.ctx-seg button:nth-child(3)');
    assert.deepEqual(await visibleNames(), ['Side hustle']);
    await click('.ctx-seg button:nth-child(2)');
    assert.equal((await visibleNames()).length, 4);
    await click('.ctx-seg button:nth-child(1)');

    // Expand shows all subcategories, yours ones editable, plus Add subcategory.
    await click('.ctx-card[data-id="2"] .ctx-more');
    assert.ok(await page.$('.ctx-card[data-id="2"].is-open'));
    assert.equal(await page.$$eval('.ctx-card[data-id="2"] .ctx-sub', (e) => e.length), 6);
    assert.equal(await page.$$eval('.ctx-card[data-id="2"] .ctx-sub.mine .ctx-mini', (e) => e.length), 2);
    assert.ok(await page.$('.ctx-card[data-id="2"] .ctx-subadd'));
    await shot('ctx-expanded.png');

    // Add subcategory: editor focuses, Enter saves.
    await click('.ctx-card[data-id="2"] .ctx-subadd');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'expenseCategoryEditorName', 'editor gets focus');
    assert.ok(/new subcategory in food/i.test(await text('.ctx-card[data-id="2"] .ctx-ed-h')));
    await page.keyboard.type('Brunch');
    await page.keyboard.press('Enter');
    await tick(250);
    assert.ok((await texts('.ctx-card[data-id="2"] .ctx-sub-n')).includes('Brunch'));
    // Rename a subcategory; Escape cancels another edit.
    await click('.ctx-card[data-id="2"] .ctx-sub.mine .ctx-mini');
    await page.$eval('#expenseCategoryEditorName', (el) => { el.value = 'Lunch box'; });
    await click('.ctx-subed .ctx-btn.p');
    await tick(200);
    assert.ok((await texts('.ctx-card[data-id="2"] .ctx-sub-n')).includes('Lunch box'));
    // Delete a subcategory with the styled confirm (cancel, then confirm).
    await click('.ctx-card[data-id="2"] .ctx-sub.mine .ctx-mini.d');
    await page.waitForSelector('.confirm-overlay');
    assert.ok((await text('.confirm-box')).includes('Delete subcategory?'));
    await click('.confirm-btn-no');
    await tick(300);
    await click('.ctx-card[data-id="2"] .ctx-sub.mine .ctx-mini.d');
    await page.waitForSelector('.confirm-overlay');
    await click('.confirm-btn-yes');
    await tick(300);
    assert.equal(await page.$$eval('.ctx-card[data-id="2"] .ctx-sub', (e) => e.length), 6);

    // Add a category: emoji options, Escape cancels, then Add.
    await click('.ctx-addbtn');
    assert.ok(await page.$('.ctx-addwrap .ctx-ed'));
    assert.equal(await page.evaluate(() => document.activeElement.id), 'expenseCategoryEditorName');
    await page.keyboard.press('Escape');
    await tick();
    assert.equal(await page.$('.ctx-addwrap'), null, 'Escape cancels');
    assert.equal(await page.$eval('#modalOverlay', (el) => el.style.display), 'flex', 'Escape did not close the popup');
    await click('.ctx-addbtn');
    await page.type('#expenseCategoryEditorName', 'Travel');
    await tick();
    assert.ok((await page.$$eval('.ctx-icopt', (e) => e.length)) > 0);
    await shot('ctx-add.png');
    await click('.ctx-icopt');
    await click('.ctx-addwrap .ctx-btn.p');
    await tick(200);
    assert.ok((await visibleNames()).includes('Travel'));
    assert.deepEqual(await texts('.ctx-seg button'), ['All 6', 'Default 4', 'Yours 2']);

    // Edit + delete a custom category.
    await click('.ctx-card[data-id="5"] .ctx-acts .ctx-ib:nth-child(2)');
    assert.ok(/edit category/i.test(await text('.ctx-card[data-id="5"] .ctx-ed-h')));
    await page.$eval('#expenseCategoryEditorName', (el) => { el.value = 'Freelance'; });
    await click('.ctx-card[data-id="5"] .ctx-ed .ctx-btn.p');
    await tick(200);
    assert.ok((await visibleNames()).includes('Freelance'));
    await click('.ctx-card[data-id="5"] .ctx-ib.d');
    await page.waitForSelector('.confirm-overlay');
    assert.ok((await text('.confirm-box')).includes('Freelance'));
    await click('.confirm-btn-yes');
    await tick(300);
    assert.ok(!(await visibleNames()).includes('Freelance'));
    assert.ok(String(await page.evaluate(() => window.__toast)).includes('deleted'));

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await tick(200);
    const phoneCols = await page.$$eval('.ctx-card', (els) => new Set(els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().left))).size);
    assert.equal(phoneCols, 1, 'one column on phones');
    await noOverflow(390, 'phone');
    await shot('ctx-phone.png');

    assert.deepEqual(errors, [], 'no page errors');
    console.log('categories design test passed');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
