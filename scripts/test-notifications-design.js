// Renders the Notifications page with sample data in a headless browser and checks the header, filters, grouped rows,
// row actions (read toggle, dismiss, open, nothing today), mark all read, the settings / clear pop-ups and the phone layout.
// Usage: node scripts/test-notifications-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/notifications-ui.js');

// Pure helpers.
{
  const now = new Date(2026, 11, 30, 22, 0);
  assert.equal(ui.categoryOf('daily_expense_reminder'), 'daily');
  assert.equal(ui.categoryOf('live_split_nudge'), 'livesplit');
  assert.equal(ui.categoryOf('emi_due_reminder'), 'due');
  assert.equal(ui.categoryOf('recurring_payment_reminder'), 'recurring');
  assert.equal(ui.categoryOf('expense_last_month'), 'summary');
  assert.equal(ui.categoryOf('admin_broadcast'), 'other');
  assert.equal(ui.metaOf({ type: 'admin_broadcast' }).tag, 'ANNOUNCEMENT');
  assert.equal(ui.metaOf({ type: 'live_split_payment_request' }).tag, 'PAYMENT REQUEST');
  assert.deepEqual([ui.t12('21:00'), ui.t12('18:42'), ui.t12('00:05'), ui.t12('12:00')], ['9 pm', '6:42 pm', '12:05 am', '12 pm']);
  assert.equal(ui.bucketOf(new Date(2026, 11, 30, 9).toISOString(), now), 'TODAY');
  assert.equal(ui.bucketOf(new Date(2026, 11, 29, 9).toISOString(), now), 'YESTERDAY');
  assert.equal(ui.bucketOf(new Date(2026, 11, 2, 18, 42).toISOString(), now), 'EARLIER');
  assert.equal(ui.whenLabel(new Date(2026, 11, 2, 18, 42).toISOString(), now), '2 Dec · 6:42 pm');
  assert.equal(ui.whenLabel(new Date(2025, 0, 2, 9).toISOString(), now), '2 Jan 2025 · 9 am');
  assert.equal(ui.amountOf({ data: { amount: 1250 } }), '₹1,250.00');
  assert.equal(ui.amountOf({ data: { amount: 0 } }), '');
  assert.equal(ui.headSub({ type_prefs: { daily: true }, quiet_enabled: true }, 3), '3 unread · daily reminder at 9 pm · quiet 11 pm–7 am');
  assert.equal(ui.headSub({}, 0), 'All read');
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modalOverlay" style="display:none"><div id="modalContent" class="modal"></div></div>');
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'tracker.css', 'notifications.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/notifications-ui.js' });
    await page.addScriptTag({ content: `
      (function(){const m={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}}});})();
      const ago=(d,h,mi)=>{const x=new Date();x.setDate(x.getDate()-d);x.setHours(h,mi||0,0,0);return x.toISOString();};
      window.__items=[
        {id:1,type:'daily_expense_reminder',title:'Add expenses',body:'Did you log your expenses today?',is_read:false,created_at:ago(0,0,5),target_screen:'Expenses'},
        {id:2,type:'live_split_nudge',title:'Riya nudged you',body:'Goa trip — you owe Riya',is_read:false,created_at:ago(0,0,2),target_screen:'LiveSplit',data:{amount:1250}},
        {id:3,type:'emi_due_reminder',title:'EMI due in 3 days',body:'Car loan EMI on 2 Jan',is_read:false,created_at:ago(1,10),data:{amount:18400}},
        {id:4,type:'expense_last_month',title:'November summary',body:'You spent ₹42,180 in November',is_read:true,created_at:ago(1,9)},
        {id:5,type:'recurring_payment_reminder',title:'Netflix renews tomorrow',body:'Recurring payment',is_read:true,created_at:ago(20,18,42)},
        {id:6,type:'admin_broadcast',title:'New: Habit tracker',body:'Track habits next to expenses',is_read:true,created_at:ago(25,9)},
      ];
      window.__prefs={push_enabled:true,type_prefs:{daily:true,livesplit:true,due:true,recurring:true,summary:true},daily_reminder_time:'21:00',quiet_enabled:true,quiet_from:'23:00',quiet_to:'07:00'};
      window.__calls=[];window.__switched=null;window.__badge=null;
      var currentTab='notifications';
      getNotificationTargetTab=item=>({Expenses:'expenses',LiveSplit:'livesplit'})[item.target_screen]||'';
      canAccessTab=()=>true;
      switchTab=t=>{window.__switched=t;currentTab=t;};
      setNotificationUnread=n=>{window.__badge=n;};
      const unread=()=>__items.filter(i=>!i.is_read).length;
      api=async(url,options)=>{__calls.push([url,options?JSON.parse(JSON.stringify(options)):options]);const c=x=>JSON.parse(JSON.stringify(x));const m=options&&options.method;
        if(url==='/api/notifications/preferences'&&!m)return {success:true,preferences:c(__prefs)};
        if(url==='/api/notifications/preferences'&&m==='PUT'){const b=options.body;__prefs={...__prefs,...b,type_prefs:{...__prefs.type_prefs,...(b.type_prefs||{})}};return {success:true,preferences:c(__prefs)};}
        if(url.startsWith('/api/notifications?'))return {success:true,notifications:c(__items),unread:unread()};
        if(url==='/api/notifications/read-all'){__items.forEach(i=>i.is_read=true);return {success:true,unread:0};}
        if(url==='/api/notifications/clear-read'){const n=__items.filter(i=>i.is_read).length;__items=__items.filter(i=>!i.is_read);return {success:true,removed:n,unread:unread()};}
        let x=url.match(/^\\/api\\/notifications\\/(\\d+)\\/read$/);
        if(x&&m==='PUT'){const it=__items.find(i=>i.id===Number(x[1]));it.is_read=options.body.is_read;return {success:true,notification:c(it),unread:unread()};}
        x=url.match(/^\\/api\\/notifications\\/(\\d+)$/);
        if(x&&m==='DELETE'){__items=__items.filter(i=>i.id!==Number(x[1]));return {success:true,removed:1,unread:unread()};}
        return {error:'unexpected '+url};};
      toast=(m,t)=>{window.__toast=m;window.__toastType=t;};
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (renderNotifications|loadNotifications|toggleNotificationPushEnabled|toggleNotificationRead|markAllNotificationsRead|openNotificationItem)\(/.test(app), 'app.js no longer defines the Notifications page');
    assert.ok(/loadNotifications\(\)/.test(app), 'switchTab still loads the page');
    assert.ok(/function setNotificationUnread\(/.test(app), 'nav badge helper stays in app.js');
    await page.evaluate(() => loadNotifications());
    await page.waitForSelector('.ntf-hero');

    const text = sel => page.$eval(sel, el => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 120) => new Promise(r => setTimeout(r, ms));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const shot = async name => { if (shotDir) { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, name), fullPage: true }); } };
    const click = async sel => { await page.click(sel); await tick(); };
    const row = id => `.ntf-row[data-id="${id}"]`;

    // Header.
    assert.equal(await text('.ntf-htitle b'), 'Notifications');
    assert.equal(await text('.ntf-htitle span'), '3 unread · daily reminder at 9 pm · quiet 11 pm–7 am');
    assert.equal(await text('.ntf-hic b'), '3');
    assert.equal(await page.$eval('.ntf-push', el => el.getAttribute('aria-checked')), 'true');
    assert.equal(await page.$('.ntf-warn'), null, 'no push-off banner while push is on');
    assert.equal(await page.evaluate(() => __badge), 3);

    // Filters + groups.
    assert.deepEqual(await texts('.ntf-seg button'), ['All 6', 'Unread 3', 'Reminders', 'Live Split']);
    assert.deepEqual(await texts('.ntf-sec'), ['TODAY', 'YESTERDAY', 'EARLIER']);
    assert.equal((await page.$$('.ntf-row')).length, 6);
    assert.equal((await page.$$('.ntf-row.is-unread')).length, 3);
    assert.deepEqual(await texts('.ntf-top i'), ['DAILY REMINDER', 'LIVE SPLIT', 'PAYMENT DUE', 'SUMMARY', 'RECURRING', 'ANNOUNCEMENT']);
    assert.equal(await text(`${row(2)} .ntf-top em`), '₹1,250.00');
    assert.equal(await text(`${row(3)} .ntf-top em`), '₹18,400.00');
    assert.deepEqual(await texts(`${row(1)} .ntf-foot button`), ['Add expense', 'Nothing today']);
    assert.deepEqual(await texts(`${row(2)} .ntf-foot button`), ['Open Live Split']);
    assert.deepEqual(await texts(`${row(3)} .ntf-foot button`), [], 'no button when there is no target page');
    assert.match(await text(`${row(5)} .ntf-foot small`), /^\d{1,2} [A-Z][a-z]{2}( \d{4})? · 6:42 pm$/);
    assert.match(await text(`${row(1)} .ntf-foot small`), /^Today · 12:05 am$/);
    assert.equal(await page.$eval(`${row(1)} .ntf-act`, el => getComputedStyle(el).opacity), '0', 'row actions hidden until hover on desktop');
    await shot('desktop.png');

    await click('.ntf-seg button[data-f="unread"]');
    assert.equal((await page.$$('.ntf-row')).length, 3);
    await click('.ntf-seg button[data-f="rem"]');
    assert.deepEqual(await page.$$eval('.ntf-row', els => els.map(e => e.dataset.id)), ['1', '3', '5']);
    await click('.ntf-seg button[data-f="split"]');
    assert.deepEqual(await page.$$eval('.ntf-row', els => els.map(e => e.dataset.id)), ['2']);
    await click('.ntf-seg button[data-f="all"]');

    // Row actions.
    await click(`${row(4)} [data-act="read"]`);
    assert.deepEqual((await lastCall('/api/notifications/4/read', 'PUT'))[1].body, { is_read: false });
    assert.equal(await text('.ntf-hic b'), '4');
    assert.equal(await text(`${row(4)} [data-act="read"]`), 'Mark read');
    await click(`${row(4)} [data-act="read"]`);
    assert.equal(await text('.ntf-hic b'), '3');

    await click(`${row(1)} [data-act="none"]`);
    assert.equal(await page.evaluate(() => __toast), 'Okay — nothing to log today');
    assert.equal((await page.$$(`${row(1)}.is-unread`)).length, 0);

    await click(`${row(6)} [data-act="dismiss"]`);
    assert.ok(await lastCall('/api/notifications/6', 'DELETE'));
    assert.equal(await page.$(row(6)), null);
    assert.equal(await page.evaluate(() => __toast), 'Dismissed');
    assert.deepEqual(await texts('.ntf-seg button'), ['All 5', 'Unread 2', 'Reminders', 'Live Split']);

    // Mark all read.
    await click('.ntf-tools [data-act="all"]');
    assert.equal(await page.evaluate(() => __toast), '2 marked read');
    assert.equal(await page.$('.ntf-hic b'), null);
    assert.equal(await text('.ntf-htitle span'), 'All read · daily reminder at 9 pm · quiet 11 pm–7 am');
    assert.equal(await page.$eval('.ntf-tools [data-act="all"]', el => el.disabled), true);

    // Settings pop-up.
    await click('[data-act="settings"]');
    assert.equal(await page.evaluate(() => document.getElementById('modalOverlay').style.display !== 'none'), true);
    assert.match(await page.$eval('#modalContent', el => el.className), /ntf-modal/);
    assert.equal(await text('.skd-mh-t b'), 'Notification settings');
    assert.deepEqual(await texts('.ntf-set .ntf-sec'), ['WHAT TO SEND', 'QUIET HOURS']);
    assert.equal((await page.$$('.ntf-st')).length, 5);
    assert.ok(await page.$('input[data-f="daily_reminder_time"]'), 'time field next to the daily reminder');
    await click('[data-sact="type"][data-k="summary"]');
    assert.equal(await page.$eval('[data-sact="type"][data-k="summary"]', el => el.getAttribute('aria-checked')), 'false');
    await click('[data-sact="type"][data-k="daily"]');
    assert.equal(await page.$('input[data-f="daily_reminder_time"]'), null, 'time hides when the daily reminder is off');
    await click('[data-sact="type"][data-k="daily"]');
    await page.$eval('input[data-f="daily_reminder_time"]', el => { el.value = '20:30'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.$eval('input[data-f="quiet_from"]', el => { el.value = '22:00'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await shot('settings.png');
    await click('#ntfSave');
    const saved = (await lastCall('/api/notifications/preferences', 'PUT'))[1].body;
    assert.deepEqual({ ...saved, time_zone: undefined }, { push_enabled: true, type_prefs: { daily: true, livesplit: true, due: true, recurring: true, summary: false }, daily_reminder_time: '20:30', quiet_enabled: true, quiet_from: '22:00', quiet_to: '07:00', time_zone: undefined });
    assert.ok(typeof saved.time_zone === 'string' && saved.time_zone.length, 'sends the browser time zone');
    assert.equal(await page.evaluate(() => __toast), 'Settings saved');
    assert.equal(await page.evaluate(() => document.getElementById('modalOverlay').style.display), 'none');
    assert.equal(await text('.ntf-htitle span'), 'All read · daily reminder at 8:30 pm · quiet 10 pm–7 am');

    // Clear read pop-up.
    await click('.ntf-tools [data-act="clear"]');
    assert.equal(await text('.skd-mh-t b'), 'Clear read notifications?');
    assert.equal(await text('#ntfClearGo'), 'Clear 5');
    await shot('clear.png');
    await click('#ntfClearGo');
    assert.ok(await lastCall('/api/notifications/clear-read', 'POST'));
    assert.equal(await page.evaluate(() => __toast), 'Read notifications cleared');
    assert.equal((await page.$$('.ntf-row')).length, 0);
    assert.match(await text('.ntf-none'), /You’re all caught up/);
    await click('.ntf-tools [data-act="clear"]').catch(() => {});
    assert.equal(await page.evaluate(() => document.getElementById('modalOverlay').style.display), 'none', 'disabled Clear read opens nothing');

    // Push off → banner, then Turn on.
    await page.evaluate(() => { __items.push({ id: 7, type: 'live_split_nudge', title: 'Aman nudged you', body: 'Dinner split', is_read: false, created_at: new Date().toISOString(), target_screen: 'LiveSplit', data: { amount: 640 } }); });
    await page.evaluate(() => loadNotifications()); await tick();
    await click('.ntf-push');
    assert.deepEqual((await lastCall('/api/notifications/preferences', 'PUT'))[1].body, { push_enabled: false });
    assert.equal(await page.$eval('.ntf-push', el => el.getAttribute('aria-checked')), 'false');
    assert.match(await text('.ntf-warn'), /Push is off — reminders still collect here/);
    await shot('push-off.png');
    await noOverflow(1280, 'desktop');

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await tick(200);
    await noOverflow(390, 'phone');
    assert.equal(await page.$eval(`${row(7)} .ntf-act`, el => getComputedStyle(el).opacity), '1', 'row actions always visible on phones');
    await shot('phone.png');
    await click('.ntf-warn button');
    assert.equal(await page.$('.ntf-warn'), null);
    assert.equal(await page.evaluate(() => __toast), 'Push notifications on');

    // Open a row → switches tab and marks read.
    await click(`${row(7)} .ntf-foot [data-act="go"]`);
    assert.equal(await page.evaluate(() => __switched), 'livesplit');
    assert.deepEqual((await lastCall('/api/notifications/7/read', 'PUT'))[1].body, { is_read: true });

    assert.deepEqual(errors, []);
    console.log('notifications design ok');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
