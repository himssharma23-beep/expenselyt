// Browser check for the Live Split redesign: hero tiles, compact rows, trip wizard without dates,
// and the square category picker used when adding "my share" to Expenses.
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true });
  const shots = process.env.LS_SCREENSHOTS || '';
  try {
    const page = await browser.newPage();
    const errors = [];
    const posts = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setOfflineMode(true);
    await page.setContent('<div id="main"></div><div id="modalOverlay" style="display:none"><div id="modalContent"></div></div>');
    for (const name of ['app', 'payment-manager-workbooks', 'live-split']) await page.addStyleTag({ path: path.resolve(__dirname, '../public/css/' + name + '.css') });
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
    for (const name of ['utils', 'live-split-currency', 'live-split-balances', 'live-split-bulk-edit', 'live-split']) await page.addScriptTag({ path: path.resolve(__dirname, '../public/js/' + name + '.js') });
    await page.exposeFunction('recordPost', (url, body) => posts.push({ url, body }));
    await page.evaluate(async () => {
      window._currentUser = { id: 1, display_name: 'Test', currency_code: 'INR' };
      window._liveSplitAccess = { nudge: { enabled: true, can_use: true } };
      const friends = ['Deepak Kataria', 'Harpreet Singh', 'Navjot Singh', 'Saurav Shama'].map((name, i) => ({ id: i + 1, name, linked_user_id: null }));
      const library = [
        { name: 'Groceries', icon: '🛒', subcategories: [{ name: 'Vegetables' }, { name: 'Dairy' }] },
        { name: 'Dining out', icon: '🍜', subcategories: [] },
        { name: 'Travel', icon: '✈️', subcategories: [{ name: 'Hotel' }] },
        { name: 'Fuel', icon: '⛽', subcategories: [] },
        { name: 'Shopping', icon: '🛍️', subcategories: [] },
        { name: 'Bills', icon: '💡', subcategories: [] },
        { name: 'Health', icon: '💊', subcategories: [] },
        { name: 'Gifts', icon: '🎁', subcategories: [] },
        { name: 'Education', icon: '📚', subcategories: [] },
      ];
      window.api = async (url, opts = {}) => {
        if (opts.method === 'POST') { window.recordPost(url, opts.body || {}); return { success: true }; }
        if (url.endsWith('/friends')) return { friends };
        if (url.endsWith('/groups')) return { groups: friends.slice(0, 3).map((f, i) => ({ id: f.id, paid_by: i === 1 ? f.name : 'You', divide_date: '2026-12-22', total_amount: 2 * (i + 1) * 500, details: 'Lunch', split_mode: 'equal', splits: [{ friend_id: f.id, friend_name: f.name, share_amount: (i + 1) * 500 }] })) };
        if (url.includes('/trips/1/ledger')) return { trip: { id: 1, name: 'Reliance', status: 'active', total_amount: 712.81, my_share_amount: 516.25, members: friends.slice(0, 2), is_owner: true, expense_count: 2, payment_obligations: [{ from_name: 'Test', to_name: 'Deepak Kataria', amount: 516.25 }], groups: [{ id: 91, trip_id: 1, divide_date: '2026-12-02', details: 'Surf Excel', paid_by: 'Deepak Kataria', total_amount: 139.25, split_mode: 'equal', splits: [{ friend_id: 1, friend_name: 'Deepak Kataria', share_amount: 0 }, { friend_id: null, friend_name: 'You', share_amount: 139.25 }] }, { id: 92, trip_id: 1, divide_date: '2026-12-02', details: 'Eggs', paid_by: 'Deepak Kataria', total_amount: 243, split_mode: 'equal', splits: [{ friend_id: null, friend_name: 'You', share_amount: 243 }] }] } };
        if (url.endsWith('/trips')) return { trips: [{ id: 1, name: 'Reliance', total_amount: 712.81, my_share_amount: 516.25, status: 'active', members: friends.slice(0, 2), is_owner: true, expense_count: 4 }, { id: 2, name: 'Gillz lodge', total_amount: 11333, my_share_amount: 2000, status: 'active', members: friends, is_owner: true, expense_count: 6, added_to_expense: true, added_to_expense_is_extra: true }] };
        if (url.includes('/expenses/categories')) return { categories: library.map((c) => c.name), library };
        return { success: true, accounts: [], groups: [], rates: [], categories: [], invites: [], cards: [] };
      };
      window.toast = () => {};
      await loadLiveSplit();
    });

    for (const width of [1366, 390]) {
      await page.setViewport({ width, height: 900 });
      const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, 'lsd' + width + name + '.png'), fullPage: true }); };
      const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.ls-row,.ls-tools,.modal-body,.ls-hero')].every((el) => el.scrollWidth <= el.clientWidth + 1));
      await shot('home');
      assert.ok(await noOverflow(), 'home overflow ' + width);

      // Hero: net amount plus two tiles that filter the friends list.
      assert.equal(await page.$$eval('.ls-hero .ls-tile', (els) => els.length), 2);
      await page.click('.ls-tile[data-tone=owe]');
      assert.equal(await page.$eval('.ls-tile[data-tone=owe]', (el) => el.getAttribute('aria-pressed')), 'true');
      assert.equal(await page.$$eval('.ls-friends .ls-row:not([hidden])', (els) => els.length), 1);
      await page.click('.ls-tile[data-tone=owe]');
      assert.equal(await page.$$eval('.ls-friends .ls-row:not([hidden])', (els) => els.length), 3);

      // Rows: status pill on its own line, voice split lives in the ⋯ menu.
      assert.deepEqual(await page.$$eval('.ls-friends .ls-status', (els) => els.map((e) => e.textContent)), ['Owes you', 'You owe', 'Owes you']);
      assert.equal(await page.$$eval('.ls-friends .ls-row > .ls-actions > [aria-label="Voice split"]', (els) => els.length), 0);
      assert.ok(await page.$eval('.ls-friends .ls-more div', (el) => el.textContent.includes('Voice split')));
      assert.match(await page.$eval('.ls-trips', (el) => el.textContent), /Added extra/);
      assert.equal(await page.$$eval('.ls-trips .ls-active', (els) => els.length), 2);

      // Trip details: green summary card, member tiles, who pays whom, compact rows.
      await page.evaluate(() => liveSplitOpenTripDetails(1));
      await page.waitForSelector('#modalContent .ls-trip-hero', { visible: true });
      await shot('tripdetail');
      assert.ok(await page.$eval('#modalContent .modal-head', (el) => /Trip · Reliance/.test(el.textContent) && /Active/.test(el.textContent)));
      assert.match(await page.$eval('#modalContent .ls-trip-payments', (el) => el.textContent), /Deepak Kataria/);
      assert.ok(await noOverflow(), 'trip detail overflow ' + width);
      await page.evaluate(() => closeModal());

      // New trip: name only, no start/end dates.
      await page.click('[onclick="liveSplitOpenTripCreate()"]');
      await page.waitForSelector('#modalContent .tw-panel');
      await shot('trip');
      assert.equal(await page.$$eval('#modalContent .tw-panel:not([hidden]) input[type=date]', (els) => els.filter((el) => !el.closest('details:not([open])')).length), 0);
      assert.ok(!(await page.$eval('#modalContent', (el) => /Start Date|End Date/i.test(el.textContent))));
      await page.evaluate(() => closeModal());

      // Add my share: square category tiles + subcategories, sent with the request.
      await page.click('.ls-trips .ls-share-add');
      await page.waitForSelector('#modalContent .ls-cat', { visible: true });
      const tiles = await page.$$eval('#modalContent .ls-cat-grid .ls-cat', (els) => els.map((el) => [el.textContent.trim(), Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)]));
      assert.equal(tiles.length, 8);
      for (const [, w, h] of tiles) assert.ok(Math.abs(w - h) <= 2 || h === 92, 'square tiles ' + w + 'x' + h);
      assert.equal(await page.$eval('#modalContent .ls-cat-grid', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), 4);
      await page.click('#modalContent .ls-cat[data-cat="Groceries"]');
      await page.waitForSelector('#modalContent .ls-subcats button');
      await page.click('#modalContent .ls-subcats button[data-sub="Dairy"]');
      assert.equal(await page.$eval('#lsCategoryChosen', (el) => el.textContent), 'Groceries › Dairy');
      await page.click('#modalContent .ls-cat-more');
      assert.equal(await page.$$eval('#modalContent .ls-cat', (els) => els.length), 9);
      await shot('share');
      assert.ok(await noOverflow(), 'share overflow ' + width);
      await page.click('#modalContent .ls-share-choice.extra');
      await new Promise((r) => setTimeout(r, 150));
      const post = posts.pop();
      assert.match(post.url, /\/trips\/1\/add-to-expense$/);
      assert.deepEqual(post.body, { expense_type: 'extra', category: 'Groceries', subcategory: 'Dairy' });
      await page.evaluate(() => closeModal());
    }
    assert.deepEqual(errors, []);
    console.log('Live Split design checks passed');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
