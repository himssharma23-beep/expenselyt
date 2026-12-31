// Renders the Admin panel with sample data in a headless browser and checks the hero, tab bar, every section
// (users, societies, expense stats, public stats, plans, subscriptions, currencies, notifications, portal access,
// AI learning), the main pop-ups and the phone layout.
// Usage: node scripts/test-admin-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/admin-ui.js');

// Pure helpers.
{
  assert.equal(ui.ini('Himanshu Sharma'), 'HS');
  assert.equal(ui.ini(''), '?');
  assert.equal(ui.fd('2026-12-03T10:00:00Z'), '03 Dec 2026');
  assert.equal(ui.fd(null), '—');
  assert.equal(ui.fmtRate(83.5), '83.5');
  assert.equal(ui.fmtRate(0.012345), '0.0123');
  assert.equal(ui.limitLabel(true, -1, 'day'), 'Unlimited');
  assert.equal(ui.limitLabel(true, 5, 'week'), '5/week');
  assert.equal(ui.limitLabel(false, 5, 'week'), 'Off');
  assert.equal(ui.deviceLabel('okhttp/4.9'), 'Android app');
  assert.equal(ui.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), 'iPhone browser');
  assert.equal(ui.intentGroup('friend_balance'), 'Friends & trips');
  assert.equal(ui.intentGroup('credit_card_due'), 'Cards & money');
  assert.equal(ui.intentGroup('top_category'), 'Spending');
  assert.deepEqual(ui.aiTotals({ fallback_by_day: [{ total_count: 10, fallback_count: 2 }, { total_count: 5, fallback_count: 1 }], unknown_intents: [{}], unresolved_queries: [{}, {}] }), { total: 15, fallback: 3, answered: 12, unknown: 1, attention: 2 });
  const us = [{ is_active: true }, { is_active: false }, { is_active: true, deleted_at: 'x' }, { is_active: true, display_name: 'Riya', username: 'riya' }];
  assert.deepEqual(ui.userCounts(us), { all: 4, active: 2, inactive: 1, deleted: 1 });
  assert.equal(ui.filterUsers(us, 'active', 'riy').length, 1);
  assert.equal(ui.shortNum(12500), '12.5k');
  assert.equal(ui.shortNum(250000), '2.5L');
}

// app.js no longer carries the old copies.
{
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  for (const n of ['renderAdminShell', 'syncAdminBackupButton', '_renderAdminUsersPage', 'showAdminCreateUserModal', 'showAdminUserModal', 'adminGenOtp', 'doGenOtp', 'adminResetLink', 'renderAdminSocieties', 'renderAdminExpenseStats', 'renderAdminPublicStats', 'loadAdminPlans', '_renderAdminSubsPage', 'showNewSubModal', 'showSubModal', 'renderAdminCurrencies', 'openAdminCurrencyModal', 'renderAdminPortalAccess', 'renderAdminAiLearning']) {
    assert.ok(!new RegExp(`^(async )?function ${n.replace('$', '\\$')}\\(`, 'm').test(app), `app.js no longer defines ${n}`);
  }
  for (const n of ['loadAdmin', 'adminCreateUser', 'adminSaveUser', 'adminSaveSub', 'saveAdminCurrency', 'adminSavePublicStats', 'adminAiRunTest', 'loadAdminPortalAccess']) {
    assert.ok(new RegExp(`^(async )?function ${n}\\(`, 'm').test(app), `app.js keeps ${n}`);
  }
  const html = fs.readFileSync('views/app.html', 'utf8');
  assert.ok(html.indexOf('/js/admin-ui.js') > 0 && html.indexOf('/js/admin-ui.js') < html.indexOf('/js/app.js'), 'admin-ui.js loads before app.js');
  assert.ok(html.includes('/css/admin.css'), 'admin.css is linked');
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modalOverlay" style="display:none"><div id="modalContent" class="modal"></div></div>');
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'admin.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `
      (function(){const m={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}}});})();
      var _userRole='admin', _currentUserId=1, _currentUser={id:1,display_name:'Himanshu',username:'him'};
      var adminSection='users', _adminBackupDownloading=false, _adminExpenseStatsSearch='', _adminCurrencies=[];
      var _adminUsersData=[], _adminUserFilter='all', _adminUserSearch='', _adminSocietiesData=[], _adminSocietySearch='';
      var _adminSubUsers=[], _adminSubPlans=[], _adminSubsData=[], _adminSubSearch='';
      var _adminAiDays=30, _adminAiReport=null, _adminAiTestResult=null, _adminAiTestError='', _adminAiLoadError='', _adminPublicStats=null, _adminExpenseStats=null;
      var _adminPortalAccessState={logs:[],summary:null,page:1,page_size:20,total:0,total_pages:1,filters:{portal_type:'all',access_kind:'all',search:'',from_date:'',to_date:''}};
      var ALL_PAGES=[{key:'expenses',label:'Expenses'},{key:'planner',label:'Planner'},{key:'livesplit',label:'Live Split'}];
      var AI_LOOKUP_MODE_OPTIONS=[{key:'both',label:'Both'},{key:'basic',label:'Basic'}];
      var ADMIN_AI_INTENTS=[{key:'top_category',label:'Top category',description:'Biggest spend category',examples:['what is my top category']},{key:'friend_balance',label:'Friend balance',description:'Who owes whom',examples:['who owes me']},{key:'credit_card_due',label:'Card due',description:'Card bill due',examples:['when is my card due']}];
      function _adminAiIntentMeta(k){return ADMIN_AI_INTENTS.find(x=>x.key===k)||{key:k,label:k,description:'',examples:[]};}
      function getAdminCurrencyLabel(c){return ({USD:'USD (United States)',EUR:'EUR (Euro)',INR:'INR (India)'})[c]||c;}
      function planWhatsAppLimitLabel(p){return p.live_split_wa_enabled?'10/month':'Disabled';}
      function cleanMojibakeText(s){return s;}
      const old=new Date(Date.now()-90*864e5).toISOString(), now=new Date().toISOString();
      window.__data={
        users:[
          {id:1,display_name:'Himanshu',username:'him',email:'him@example.com',mobile:'+919800000000',role:'admin',is_active:true,created_at:'2025-01-02',updated_at:'2026-12-01',subscription:{plan_name:'Pro'}},
          {id:2,display_name:'Riya Kapoor',username:'riya',email:'riya@example.com',mobile:'',role:'user',is_active:true,created_at:'2026-02-10',updated_at:'2026-11-01',subscription:{plan_name:'Free'}},
          {id:3,display_name:'Old Guy',username:'old',email:'old@example.com',mobile:'+911',role:'user',is_active:false,created_at:'2024-02-10',updated_at:'2025-11-01'},
          {id:4,display_name:'Gone User',username:'gone',email:'gone@example.com',role:'user',is_active:true,deleted_at:'2026-10-01',created_at:'2024-02-10',updated_at:'2026-10-01'},
        ],
        societies:[{id:7,name:'Green Park',location:'Pune',member_count:42,owner_name:'Asha',owner_email:'asha@example.com',map_layout_key:'gp1',show_map_in_portal:true},{id:8,name:'Blue Hills',location:'',member_count:1,owner_name:'Raj',owner_email:'',show_map_in_portal:false}],
        plans:[{id:1,name:'Free',is_free:true,auto_assign_on_signup:true,is_active:true,price_monthly:0,price_yearly:0,ai_query_limit:5,pages:['expenses'],description:'Starter'},{id:2,name:'Pro',is_active:true,price_monthly:99,price_yearly:999,ai_query_limit:-1,pages:['expenses','planner','livesplit'],voice_ai_enabled:true,voice_ai_limit:10,live_split_wa_enabled:true,live_split_wa_limit:10},{id:3,name:'Legacy',is_active:false,price_monthly:49,price_yearly:0,pages:[]}],
        subs:[{id:11,display_name:'Himanshu',username:'him',plan_id:2,plan_name:'Pro',billing_cycle:'yearly',start_date:'2026-01-01',end_date:null,status:'active'},{id:12,display_name:'Riya Kapoor',username:'riya',plan_id:1,plan_name:'Free',billing_cycle:'monthly',start_date:'2026-02-10',end_date:'2026-03-10',status:'expired'}],
        curs:[{currency_code:'USD',rate_to_inr:83.5,is_active:true,updated_at:now},{currency_code:'EUR',rate_to_inr:90.1,is_active:false,updated_at:old},{currency_code:'INR',rate_to_inr:1,is_active:true,updated_at:now}],
        exp:{expense_items:1200,users:[{username:'him',display_name:'Himanshu',expense_items:900,email:'him@example.com'},{username:'riya',display_name:'Riya',expense_items:300},{username:'old',display_name:'Old',expense_items:0}]},
        pub:{unique_users:3,expense_items:1200,app_downloads:5000,daily_visitors:150},
      };
      window.__calls=[];
      api=async(url,o)=>{__calls.push([url,o?JSON.parse(JSON.stringify(o)):o]);const c=x=>JSON.parse(JSON.stringify(x));
        if(url==='/api/admin/public-stats')return {stats:c(__data.pub)};
        if(url==='/api/admin/subscriptions')return {subscriptions:c(__data.subs)};
        if(url==='/api/admin/societies')return {societies:c(__data.societies)};
        if(url==='/api/admin/plans')return {plans:c(__data.plans)};
        if(url==='/api/admin/currencies')return {currencies:c(__data.curs)};
        if(url==='/api/admin/users')return {users:c(__data.users)};
        if(url==='/api/admin/expense-stats')return {stats:c(__data.exp)};
        if(/\\/otp$/.test(url))return {otp:'482913'};
        if(/\\/reset-link$/.test(url))return {link:'https://expenselyt.com/reset?t=abc'};
        if(url.startsWith('/api/v1/admin/push-notifications/dashboard'))return {summary:{total_notifications:4,sent_today:12,failed_today:1,delivery_success_percent:96,active_scheduled_jobs:2,pending_deliveries:3}};
        if(url.startsWith('/api/v1/admin/push-notifications/campaigns'))return {campaigns:[{id:5,title:'New year offer',body:'Pro at half price',status:'completed',sent_count:80,total_recipients:100,target_mode:'all',send_mode:'immediate',created_at:now}],pagination:{page:1,page_size:12,total:1,total_pages:1}};
        if(url.startsWith('/api/v1/admin/push-notifications/templates'))return {templates:[]};
        if(url.startsWith('/api/v1/admin/push-notifications/logs'))return {logs:[{notification_title:'New year offer',display_name:'Riya',provider:'expo',status:'failed',attempt_no:2,created_at:now,error_message:'DeviceNotRegistered'}],pagination:{page:1,page_size:20,total:1,total_pages:1}};
        if(url.startsWith('/api/v1/admin/push-notifications/devices'))return {devices:[{display_name:'Riya',email:'riya@example.com',platform:'android',device_name:'Pixel 8',app_version:'3.2.0',token_preview:'ExponentPushToken[ab…]',last_seen_at:now}],pagination:{page:1,page_size:20,total:1,total_pages:1}};
        return {error:'unexpected '+url};};
      toast=(m,t)=>{window.__toast=m;};
      window.__did=[];
      adminUpdateUser=(id,d)=>__did.push(['update',id,d]);
      adminImpersonateUser=(id)=>__did.push(['imp',id]);
      adminRestoreUser=(id)=>__did.push(['restore',id]);
      adminDeleteUser=(id)=>__did.push(['delete',id]);
      showCapturePermissions=(id)=>__did.push(['cap',id]);
      adminToggleSocietyMapPermission=(id,on)=>__did.push(['map',id,on]);
      adminSaveSub=(id)=>__did.push(['sub',id,document.getElementById('subPlan').value,document.getElementById('subCycle').value,(document.getElementById('subStatus')||{}).value]);
      saveAdminCurrency=(c)=>__did.push(['cur',c,document.getElementById('adminCurrencyCode').value,document.getElementById('adminCurrencyRate').value,document.getElementById('adminCurrencyActive').value]);
      adminDownloadDatabaseBackup=()=>{};
      async function loadAdminUsers(){_adminUsersData=(await api('/api/admin/users')).users;_renderAdminUsersPage();}
      function _adminUserHandleSearchInput(i){_adminUserSearch=i.value;_renderAdminUsersPage();}
      async function loadAdminSocieties(){_adminSocietiesData=(await api('/api/admin/societies')).societies;renderAdminSocieties();}
      async function loadAdminExpenseStats(){_adminExpenseStats=(await api('/api/admin/expense-stats')).stats;renderAdminExpenseStats();}
      async function loadAdminPublicStats(){_adminPublicStats=(await api('/api/admin/public-stats')).stats;renderAdminPublicStats();}
      async function loadAdminSubscriptions(){_adminSubsData=(await api('/api/admin/subscriptions')).subscriptions;_adminSubUsers=__data.users.map(u=>({id:u.id,name:u.display_name,username:u.username}));_adminSubPlans=__data.plans.map(p=>({id:p.id,name:p.name}));_renderAdminSubsPage();}
      async function loadAdminCurrencies(){_adminCurrencies=(await api('/api/admin/currencies')).currencies;renderAdminCurrencies();}
      async function loadAdminPortalAccess(p){_adminPortalAccessState.page=p||1;_adminPortalAccessState.logs=[{logged_at:now,portal_type:'society',access_kind:'otp_login',display_name:'Asha Rao',phone_number:'+9198',unit_label:'A-101',property_type:'Flat',location_label:'Green Park',ip_address:'1.2.3.4',user_agent:'okhttp/4'}];_adminPortalAccessState.summary={total:10,tenant_total:4,society_total:6,session_open_total:2};_adminPortalAccessState.total=1;renderAdminPortalAccess();}
      async function loadAdminAiLearning(){_adminAiReport={fallback_by_day:[{total_count:20,fallback_count:3}],top_intents:[{detected_intent:'top_category',ask_count:9},{detected_intent:'friend_balance',ask_count:3}],top_questions:[{normalized_question:'top category',ask_count:9,last_seen_at:now}],top_fallback_questions:[{normalized_question:'tax saved',fail_count:2,last_seen_at:now}],unknown_intents:[{normalized_question:'weather',ask_count:1,last_seen_at:now}],recent_queries:[{question:'top category?',normalized_question:'top category',detected_intent:'top_category',answer_type:'summary',was_fallback:false,response_preview:'Food',created_at:now,user_label:'Riya'}],unresolved_queries:[]};renderAdminAiLearning();}
      async function loadAdmin(){renderAdminShell();({users:loadAdminUsers,societies:loadAdminSocieties,expense_stats:loadAdminExpenseStats,public_stats:loadAdminPublicStats,plans:loadAdminPlans,subscriptions:loadAdminSubscriptions,currencies:loadAdminCurrencies,notifications:()=>loadAdminNotifications(),portal_access:()=>loadAdminPortalAccess(1),ai:loadAdminAiLearning})[adminSection]();}
    ` });
    await page.addScriptTag({ path: 'public/js/admin-ui.js' });
    await page.addScriptTag({ path: 'public/js/admin-push-notifications.js' });

    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = (sel) => page.$$eval(sel, (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const shot = async (name) => { if (shotDir) { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, name), fullPage: true }); } };
    const click = async (sel) => { await page.click(sel); await tick(); };
    const go = async (k) => { await page.evaluate((x) => admGo(x), k); await tick(250); };
    const modalOpen = () => page.evaluate(() => document.getElementById('modalOverlay').style.display !== 'none');
    const did = () => page.evaluate(() => __did.slice());

    // Hero + tabs + users.
    await page.evaluate(() => loadAdmin()); await tick(300);
    assert.equal(await text('.adm-hero-t b'), 'Admin panel');
    assert.match(await text('.adm-hero-t small'), /signed in as Himanshu \(admin\)/);
    assert.deepEqual(await texts('.adm-hk span'), ['USERS', 'EXPENSE ITEMS', 'SUBSCRIPTIONS', 'SOCIETIES']);
    assert.deepEqual(await texts('.adm-hk b'), ['4', '1,200', '2', '2']);
    assert.equal((await page.$$('.adm-tab')).length, 10);
    assert.equal(await text('.adm-tab.is-on'), 'Users 4');
    assert.deepEqual(await texts('.adm-seg-b'), ['All 4', 'Active 2', 'Inactive 1', 'Deleted 1']);
    assert.equal((await page.$$('.adm-urow:not(.adm-th)')).length, 4);
    assert.deepEqual(await texts('.adm-urow .adm-acts .adm-btn'), ['Impersonate', 'Restore'], 'impersonate only for active non-admin others; restore for deleted');
    await shot('users.png');

    await click('.adm-seg-b:nth-child(4)');
    assert.equal((await page.$$('.adm-urow:not(.adm-th)')).length, 1);
    await click('.adm-seg-b:nth-child(1)');
    // Own admin role cannot be dropped.
    await page.$eval('.adm-role', (el) => { el.value = 'user'; el.dispatchEvent(new Event('change')); });
    assert.equal(await page.evaluate(() => __toast), 'You can’t remove your own admin role');
    assert.equal(await page.$eval('.adm-role', (el) => el.value), 'admin');
    await page.$$eval('.adm-role', (els) => { els[1].value = 'admin'; els[1].dispatchEvent(new Event('change')); });
    assert.deepEqual((await did()).pop(), ['update', 2, { role: 'admin' }]);

    // ⋯ menu.
    await click('.adm-urow:nth-of-type(4) .adm-more');
    assert.deepEqual(await texts('.adm-menu .adm-mi'), ['Edit user', 'Capture permissions', 'Generate OTP', 'Password reset link', 'Delete user']);
    await page.keyboard.press('Escape'); await tick();
    assert.equal(await page.$('.adm-menu'), null, 'Escape closes the menu');
    await click('.adm-urow:nth-of-type(3) .adm-more');
    assert.ok(!(await texts('.adm-menu .adm-mi')).includes('Delete user'), 'no self delete');
    await page.mouse.click(5, 5); await tick();
    assert.equal(await page.$('.adm-menu'), null, 'outside click closes the menu');

    // Edit user pop-up.
    await page.evaluate(() => showAdminUserModal(2)); await tick();
    assert.ok(await modalOpen());
    assert.equal(await text('.skd-mh-t b'), 'Edit user');
    assert.equal(await page.$eval('#auName', (el) => el.value), 'Riya Kapoor');
    await click('.adm-pw .adm-btn');
    assert.equal((await page.$eval('#auPwd', (el) => el.value)).length, 14);
    await shot('user-edit.png');

    // Create user pop-up keeps the ids adminCreateUser reads.
    await page.evaluate(() => showAdminCreateUserModal()); await tick();
    for (const id of ['acuUsername', 'acuEmail', 'acuName', 'acuMobile', 'acuPassword', 'acuActive']) assert.ok(await page.$('#' + id), id);
    assert.equal(await page.$eval('input[name="acuRole"]:checked', (el) => el.value), 'user');

    // OTP.
    await page.evaluate(() => adminGenOtp(2)); await tick();
    assert.equal(await page.$eval('.adm-pk[data-v="mobile"]', (el) => el.disabled), true, 'no phone → mobile disabled');
    await click('.adm-pk[data-v="password_reset"]');
    assert.equal(await page.$eval('#otpPurpose', (el) => el.value), 'password_reset');
    await click('#admOtpGo');
    assert.equal(await text('.adm-otp > span'), '482913');
    assert.equal(await text('#admOtpGo'), 'New code');
    const otpCall = await page.evaluate(() => __calls.find((c) => /otp$/.test(c[0])));
    assert.deepEqual(otpCall[1].body, { purpose: 'password_reset', channel: 'email' });
    await shot('otp.png');

    // Reset link.
    await page.evaluate(() => adminResetLink(3)); await tick();
    assert.equal(await text('#resetLinkBox'), 'https://expenselyt.com/reset?t=abc');
    assert.match(await page.$eval('.adm-wa', (el) => el.href), /^https:\/\/wa\.me\/911\?text=/);
    await page.evaluate(() => closeModal());

    // Societies.
    await go('societies');
    assert.equal((await page.$$('.adm-soc')).length, 2);
    assert.deepEqual(await page.$$eval('.adm-sw', (els) => els.map((e) => e.getAttribute('aria-checked'))), ['true', 'false']);
    await click('.adm-soc:nth-child(2) .adm-sw');
    assert.deepEqual((await did()).pop(), ['map', 8, true]);
    await page.type('#adminSocietySearch', 'green'); await tick();
    assert.equal((await page.$$('.adm-soc')).length, 1);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'adminSocietySearch', 'search keeps focus');

    // Expense stats (field is expense_items).
    await go('expense_stats');
    assert.deepEqual(await texts('.adm-kpi b'), ['1,200', '2', '75%']);
    assert.deepEqual(await texts('.adm-erow .adm-bar-v b'), ['900', '300', '0']);

    // Public stats.
    await go('public_stats');
    assert.equal(await text('#admPubState'), 'Saved · showing on the homepage');
    await page.$eval('#adminPublicAppDownloads', (el) => { el.value = '12500'; el.dispatchEvent(new Event('input')); });
    assert.equal(await text('#admPubState'), 'Unsaved changes');
    assert.deepEqual(await texts('#admPubPrev span'), ['3', '1.2k', '12.5k', '150']);

    // Plans.
    await go('plans');
    assert.equal((await page.$$('.adm-plan')).length, 3);
    assert.deepEqual(await texts('.adm-plan:nth-child(1) .adm-chip'), ['FREE', 'SIGNUP DEFAULT']);
    assert.deepEqual(await texts('.adm-plan:nth-child(3) .adm-chip'), ['INACTIVE']);
    assert.equal(await text('.adm-plan:nth-child(2) .adm-pages span'), '3 PAGES');
    await shot('plans.png');

    // Subscriptions + pop-up chip pickers.
    await go('subscriptions');
    assert.equal((await page.$$('.adm-srow:not(.adm-th)')).length, 2);
    assert.deepEqual(await texts('.adm-bar .adm-pill'), ['Pro 1', 'Free 1']);
    await page.evaluate(() => showSubModal(12)); await tick();
    assert.equal(await page.$eval('#subPlan', (el) => el.value), '1');
    await click('.adm-pk[data-f="subPlan"][data-v="2"]');
    await click('.adm-pk[data-f="subCycle"][data-v="yearly"]');
    await click('.adm-pk[data-f="subStatus"][data-v="active"]');
    await click('.skd-foot .btn-p');
    assert.deepEqual((await did()).pop(), ['sub', 12, '2', 'yearly', 'active']);
    await page.evaluate(() => showNewSubModal()); await tick();
    assert.ok(await page.$('#subUser') && await page.$('#subStart'));
    await page.evaluate(() => closeModal());

    // Currencies.
    await go('currencies');
    assert.equal((await page.$$('.adm-crow:not(.adm-th)')).length, 3);
    assert.deepEqual(await texts('.adm-code'), ['EUR', 'INR', 'USD']);
    assert.match(await text('.adm-crow:nth-of-type(3)'), /old/, 'stale rate flagged');
    assert.equal((await page.$$('.adm-crow:nth-of-type(4) .adm-ib')).length, 1, 'INR has no delete');
    await page.evaluate(() => openAdminCurrencyModal()); await tick();
    await page.type('#adminCurrencyCode', 'gbp'); await page.type('#adminCurrencyRate', '105');
    assert.match(await text('#admCurPrev'), /1 GBP = ₹105/);
    await click('.adm-check input');
    await click('.skd-foot .btn-p');
    assert.deepEqual((await did()).pop(), ['cur', '', 'GBP', '105', '0']);
    await page.evaluate(() => closeModal());

    // Notifications.
    await go('notifications');
    assert.equal((await page.$$('.adm-k6 .adm-kpi')).length, 6);
    assert.deepEqual(await texts('#adminContent > .adm-bar .adm-seg-b'), ['Campaigns', 'Templates', 'Delivery logs', 'Device tokens']);
    assert.match(await text('.adm-camp-del'), /80 \/ 100 delivered/);
    assert.ok((await texts('.adm-camp .adm-btn')).includes('Send test to me'));
    await shot('notifications.png');
    await click('#adminContent > .adm-bar .adm-seg-b:nth-child(2)');
    assert.match(await text('.adm-empty'), /No templates yet/);
    await click('#adminContent > .adm-bar .adm-seg-b:nth-child(3)');
    assert.match(await text('.adm-lrow:not(.adm-th)'), /DeviceNotRegistered/);
    await click('#adminContent > .adm-bar .adm-seg-b:nth-child(4)');
    assert.match(await text('.adm-drow:not(.adm-th)'), /Pixel 8/);

    // Portal access.
    await go('portal_access');
    assert.deepEqual(await texts('.adm-k4 .adm-kpi b'), ['10', '4', '6', '2']);
    assert.match(await text('.adm-prow:not(.adm-th)'), /Asha Rao.*Society portal.*OTP login.*A-101.*Android app/);
    await click('.adm-seg-b[onclick*="tenant"]');
    assert.equal(await page.evaluate(() => _adminPortalAccessState.filters.portal_type), 'tenant');

    // AI learning.
    await go('ai');
    assert.deepEqual(await texts('.adm-k5 .adm-kpi b'), ['20', '17', '3', '1', '0']);
    assert.equal((await page.$$('.adm-ibar')).length, 2);
    assert.equal((await page.$$('.adm-dir > div')).length, 3);
    await click('.adm-seg-b[onclick*="Friends"]');
    assert.equal((await page.$$('.adm-dir > div')).length, 1);
    await page.type('#admAiDq', 'zzz'); await tick();
    assert.equal((await page.$$('.adm-dir > div')).length, 0);
    await shot('ai.png');
    await noOverflow(1280, 'desktop');

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    for (const k of ['users', 'societies', 'expense_stats', 'public_stats', 'plans', 'subscriptions', 'currencies', 'notifications', 'portal_access', 'ai']) {
      await go(k);
      await noOverflow(390, `phone ${k}`);
    }
    await go('users');
    assert.equal(await page.$eval('.adm-urow:not(.adm-th) .adm-hm', (el) => getComputedStyle(el).display), 'none', 'phone hides secondary columns');
    await shot('phone-users.png');

    assert.deepEqual(errors, [], 'no page errors');
    console.log('admin design test passed');
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err); process.exit(1); });
