// Renders the AI Lookup page with sample data in a headless browser and checks the header, suggestions, answers
// (text + rows + source + follow-ups), mode switch, the recent / clear / plan pop-ups and the phone layout.
// Usage: node scripts/test-ai-lookup-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/ai-lookup-ui.js');

const status = { success: true, isAdmin: false, planName: 'Pro', dailyFreeLimit: 20, remainingFreeQueries: 17, usedToday: 3, canAsk: true,
  message: 'Plan includes 20 AI lookups per day. 17 remaining today.', allowed_modes: { offline: true, online: true }, modes: { offline: true, online: false }, online_model: '' };
const history = [
  { id: 11, question: 'What did I spend today?', response_preview: 'Your total expenses for 2026-12-30 are ₹1,260.00 across 3 transaction(s).\n- Beer: ₹750.00 (extra)\n- Rasgulle: ₹240.00\n- Cholle: ₹270.00', detected_intent: 'expense_today_total', created_at: '2026-12-30T09:00:00Z' },
  { id: 12, question: 'Which EMIs are active?', response_preview: 'You have 2 active EMIs.', detected_intent: 'active_emis', created_at: '2026-12-02T09:00:00Z' },
  { id: 13, question: 'Show my bank account balances', response_preview: 'Total balance ₹1,19,598.67', detected_intent: 'bank_balances', created_at: '2026-09-08T09:00:00Z' },
];
const ANSWER = 'Your bank accounts hold **₹1,19,598.67** in total.\n- SBI - Hims: ₹72,151.14 (min ₹3,000)\n- HDFC - HIMS: ₹38,281.00\n- PNB: ₹5,591.77\n- Note without amount here';

// Pure helpers.
{
  const b = ui.parseAnswer(ANSWER);
  assert.equal(b.length, 2);
  assert.equal(b[0].type, 'p');
  assert.deepEqual(b[1].rows.slice(0, 3), [
    { label: 'SBI - Hims', value: '₹72,151.14', note: '(min ₹3,000)' },
    { label: 'HDFC - HIMS', value: '₹38,281.00', note: '' },
    { label: 'PNB', value: '₹5,591.77', note: '' },
  ]);
  assert.deepEqual(b[1].rows[3], { label: 'Note without amount here', value: '', note: '' });
  assert.deepEqual(ui.parseAnswer('- Trip A: 12.73 L, ₹1,403.86 for 35 km')[0].rows[0], { label: 'Trip A', value: '₹1,403.86', note: '12.73 L, for 35 km' });
  assert.deepEqual(ui.parseAnswer('A\nB\n\nC').map(x => x.lines), [['A', 'B'], ['C']]);
  assert.deepEqual(['active_emis', 'bank_balances', 'credit_card_due', 'friends_owe_me', 'i_owe_friends', 'petrol_month_total', 'recurring_payments', 'trip_list', 'expense_year_total', 'top_category', 'extra_expense_year', 'financial_overview', 'unknown'].map(i => ui.areaOf(i, '')),
    ['emis', 'banks', 'cards', 'friends', 'friends', 'petrol', 'recurring', 'trips', 'expenses', 'expenses', 'expenses', 'overview', 'other']);
  assert.equal(ui.areaOf('', 'how much did I spend on food'), 'expenses');
  assert.equal(ui.areaOf(null, 'my loan'), 'emis');
  assert.deepEqual(ui.planInfo({ isAdmin: true, modes: { offline: true } }).chip, '★ Admin · unlimited');
  assert.deepEqual(ui.planInfo({ dailyFreeLimit: -1, planName: 'Gold', modes: { offline: true } }).chip, '★ Gold · unlimited');
  assert.deepEqual([ui.planInfo(status).chip, ui.planInfo({ ...status, remainingFreeQueries: 0 }).tone], ['17/20 left today', 'red']);
  assert.equal(ui.planInfo({ modes: { offline: false, online: false } }).chip, 'Not in your plan');
  assert.equal(ui.modeBlock(status, 'offline'), null);
  assert.match(ui.modeBlock(status, 'online'), /set up on the server/);
  assert.match(ui.modeBlock({ modes: {}, allowed_modes: {} }, 'online'), /not included|isn’t included/);
  assert.deepEqual([ui.pickMode('online', status), ui.pickMode('offline', { modes: { online: true } }), ui.pickMode('online', null)], ['offline', 'online', 'online']);
  assert.deepEqual(ui.followUps('banks', 'Show my bank account balances'), ['How much is my credit card due this month?', 'What are my recurring monthly payments?']);
  assert.ok(!ui.followUps('expenses', 'what are my top expenses?').includes('What are my top expenses?'), 'never suggests the same question');
  assert.equal(ui.dayLabel('2026-12-02T09:00:00Z'), '02 Dec');
  assert.equal(ui.filterHistory(history, 'beer').length, 1);
  assert.equal(ui.rewriteQuestion("Tell me today's expenses"), 'what did i spend today');
  assert.equal(ui.plainText('**a** `b`'), 'a b');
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
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'tracker.css', 'ai-lookup.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/ai-lookup-ui.js' });
    await page.addScriptTag({ content: `
      window.__s=${JSON.stringify(status)};window.__h=${JSON.stringify(history)};window.__calls=[];window.__ans=${JSON.stringify(ANSWER)};window.__fail=false;
      var _userRole='user';(function(){const m={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}}});})();var _aiLookupAccessModes={offline:true,online:true};
      api=async(url,options)=>{__calls.push([url,options?JSON.parse(JSON.stringify(options)):options]);const c=x=>JSON.parse(JSON.stringify(x));const m=options&&options.method;
        if(url==='/api/ai/lookup/status')return c(__s);
        if(url==='/api/ai/lookup/history'&&!m)return {success:true,history:c(__h)};
        if(url==='/api/ai/lookup'&&m==='POST'){await new Promise(r=>setTimeout(r,60));if(__fail)return {error:'Server busy'};__s.usedToday++;__s.remainingFreeQueries--;
          __h.unshift({id:99,question:options.body.question,response_preview:__ans,detected_intent:'bank_balances',created_at:'2026-12-30T10:00:00Z'});
          return {success:true,answer:__ans,lookup_mode:'offline',ai_status:c(__s),ai_meta:{resolved_intent:'bank_balances',provider:'offline'}};}
        if(url==='/api/ai/lookup/history'&&m==='DELETE'){__h=[];return {success:true,removed:3};}
        let x=url.match(/^\\/api\\/ai\\/lookup\\/history\\/(\\d+)$/);
        if(x&&m==='DELETE'){__h=__h.filter(h=>h.id!==Number(x[1]));return {success:true,removed:1};}
        return {error:'unexpected '+url};};
      toast=(m,t)=>{window.__toast=m;window.__toastType=t;};
      navigator.clipboard&&(navigator.clipboard.writeText=async t=>{window.__copied=t;});
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (loadAiLookup|doAiAsk|aiAskSuggestion|setAiLookupMode|_aiAssistantBubble|_renderAiStatusBanner|toggleAiLookupVoiceCapture)\(/.test(app), 'app.js no longer defines the AI Lookup page');
    assert.ok(/currentTab === 'ailookup'\) loadAiLookup\(\)/.test(app), 'switchTab still loads the page');
    assert.ok(/let _aiLookupAccessModes/.test(app), 'access modes stay in app.js');
    await page.evaluate(() => loadAiLookup());
    await page.waitForSelector('.ail-hero');

    const text = sel => page.$eval(sel, el => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 150) => new Promise(r => setTimeout(r, ms));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const shot = async name => { if (shotDir) { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, name), fullPage: true }); } };

    // Header + empty state.
    assert.equal(await text('.ail-htitle b'), 'AI Lookup');
    assert.equal(await text('.ail-plan'), '17/20 left today');
    assert.deepEqual(await texts('.ail-mode'), ['Offline', 'Online']);
    assert.deepEqual(await page.$$eval('.ail-mode', els => els.map(e => e.className)), ['ail-mode is-on', 'ail-mode is-locked']);
    assert.equal(await text('[data-act="hist"]'), 'Recent 3');
    assert.equal(await page.$('[data-act="new"]'), null, 'no New chat before the first question');
    assert.equal(await text('.ail-mline'), 'Offline · instant answers for common questions, no AI call');
    assert.equal(await text('.ail-empty b'), 'What would you like to know?');
    assert.equal((await texts('.ail-sug')).length, 9);
    assert.equal(await text('.ail-sug'), 'EX EXPENSES What is my total expense this year? ›');
    assert.equal(await page.$eval('#aiSendBtn', el => el.className), 'ail-send is-dim');
    const hb = await page.$eval('.ail-hero', el => el.getBoundingClientRect().height);
    assert.ok(hb <= 64, 'compact header: ' + hb);
    await shot('ai-laptop-empty.png');

    // Locked mode explains why.
    await page.click('.ail-mode[data-mode="online"]');
    assert.match(await page.evaluate(() => __toast), /set up on the server/);
    assert.equal(await page.evaluate(() => __toastType), 'warning');

    // Ask from a suggestion.
    await page.click('.ail-sug[data-q="Show my bank account balances"]');
    await page.waitForSelector('.ail-dots');
    assert.equal(await page.$eval('#aiSendBtn', el => el.disabled), true, 'Ask is disabled while waiting');
    await page.waitForSelector('.ail-rows');
    const call = await lastCall('/api/ai/lookup', 'POST');
    assert.deepEqual(call[1].body, { question: 'Show my bank account balances', history: [], mode: 'offline' });
    assert.equal(await text('.ail-ub'), 'Show my bank account balances');
    assert.equal(await text('.ail-card p'), 'Your bank accounts hold ₹1,19,598.67 in total.');
    assert.equal(await page.$eval('.ail-card p strong .ail-amt', el => el.textContent), '₹1,19,598.67');
    assert.deepEqual(await texts('.ail-r'), ['SBI - Hims (min ₹3,000) ₹72,151.14', 'HDFC - HIMS ₹38,281.00', 'PNB ₹5,591.77', 'Note without amount here']);
    assert.equal(await text('.ail-src'), 'From Banks');
    assert.equal(await text('.ail-meta'), 'Offline · just now');
    assert.deepEqual(await texts('.ail-follow button'), ['How much is my credit card due this month?', 'What are my recurring monthly payments?']);
    assert.equal(await text('.ail-plan'), '16/20 left today', 'plan chip updates from ai_status');
    assert.equal(await text('[data-act="hist"]'), 'Recent 4', 'history refreshed');
    assert.ok(await page.$('[data-act="new"]'));
    await page.click('[data-act="copy"]');
    await tick();
    assert.equal(await page.evaluate(() => __toast), 'Answer copied');

    // Typed follow-up keeps the conversation.
    await page.type('#aiInput', 'And my cards?');
    assert.equal(await page.$eval('#aiSendBtn', el => el.className), 'ail-send');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.ail-rows').length === 2);
    const call2 = await lastCall('/api/ai/lookup', 'POST');
    assert.equal(call2[1].body.history.length, 2);
    assert.equal(await page.$eval('#aiInput', el => el.value), '');
    await shot('ai-laptop-chat.png');

    // Error + retry.
    await page.evaluate(() => { __fail = true; });
    await page.click('.ail-follow button');
    await page.waitForSelector('.ail-card.is-err');
    assert.equal(await text('.ail-card.is-err p'), 'Server busy');
    await page.evaluate(() => { __fail = false; });
    await page.click('[data-act="retry"]');
    await page.waitForFunction(() => !document.querySelector('.ail-card.is-err') && document.querySelectorAll('.ail-rows').length === 3);
    assert.equal((await texts('.ail-ub')).length, 3, 'retry replaces the failed turn');

    // New chat.
    await page.click('[data-act="new"]');
    assert.ok(await page.$('.ail-empty'));

    // Recent pop-up.
    await page.click('[data-act="hist"]');
    await page.waitForSelector('.ail-h');
    assert.equal(await page.$eval('#modalContent', el => el.className), 'modal pln-modal skd-modal trk-modal ail-modal ail-wide');
    assert.equal(await text('.skd-mh-t'), 'Recent questions 6 saved · newest first');
    const hrows = await texts('.ail-h .ail-hmain');
    assert.equal(hrows.length, 6);
    assert.equal(hrows[3], 'EXPENSES 30 Dec What did I spend today? Your total expenses for 2026-12-30 are ₹1,260.00 across 3 transaction(s). - Beer: ₹750.00 (extra) - Rasgulle: ₹240.00 - Cholle: ₹270.00'.replace(/ - /g, ' - '));
    assert.equal(await page.$eval('.ail-h .ail-hact', el => getComputedStyle(el).opacity), '0', 'actions show on hover');
    await page.type('#ailHq', 'emis');
    assert.deepEqual(await texts('.ail-h .ail-hmain b'), ['Which EMIs are active?']);
    await page.$eval('#ailHq', el => { el.value = 'zzz'; el.dispatchEvent(new Event('input')); });
    assert.equal(await text('.ail-none'), 'Nothing found.');
    await page.$eval('#ailHq', el => { el.value = ''; el.dispatchEvent(new Event('input')); });
    await page.click('.ail-h[data-id="12"] [data-hact="del"]');
    await page.waitForFunction(() => !document.querySelector('.ail-h[data-id="12"]'));
    assert.ok(await lastCall('/api/ai/lookup/history/12', 'DELETE'));
    assert.equal(await text('.skd-mh-t small'), '5 saved · newest first');
    assert.equal(await text('[data-act="hist"]'), 'Recent 5');
    await shot('ai-laptop-history.png');
    // Load an old answer into the chat.
    await page.click('.ail-h[data-id="11"] [data-hact="load"]');
    await page.waitForSelector('.ail-rows');
    assert.equal(await page.$eval('#modalOverlay', el => el.style.display), 'none');
    assert.equal(await text('.ail-src'), 'From history · 30 Dec');
    assert.deepEqual(await texts('.ail-r'), ['Beer (extra) ₹750.00', 'Rasgulle ₹240.00', 'Cholle ₹270.00']);

    // Clear all.
    await page.click('[data-act="hist"]');
    await page.waitForSelector('[data-hact="clear"]');
    await page.click('[data-hact="clear"]');
    await page.waitForSelector('#ailClearGo');
    assert.equal(await text('.ail-ctext b'), 'Remove all 5 saved questions?');
    await page.click('#modalContent [data-hact="back"]');
    await page.waitForSelector('.ail-h');
    await page.click('[data-hact="clear"]');
    await page.waitForSelector('#ailClearGo');
    await page.click('#ailClearGo');
    await tick();
    assert.ok(await lastCall('/api/ai/lookup/history', 'DELETE'));
    assert.equal(await text('[data-act="hist"]'), 'Recent 0');
    assert.equal(await page.evaluate(() => __toast), 'History cleared');

    // Plan pop-up.
    await page.click('[data-act="plan"]');
    await page.waitForSelector('.ail-pk');
    assert.equal(await text('.skd-mh-t b'), 'Pro plan');
    assert.deepEqual(await texts('.ail-pk div'), ['Used today 6', 'Daily limit 20', 'Model Offline only']);
    assert.deepEqual(await page.$$eval('.ail-pm', els => els.map(e => e.className)), ['ail-pm is-off', 'ail-pm is-on']);
    assert.match(await text('.ail-pm.is-off em'), /set up on the server/);
    await shot('ai-laptop-plan.png');
    await page.evaluate(() => closeModal());

    // Limit reached.
    await page.evaluate(() => { __s.canAsk = false; __s.remainingFreeQueries = 0; __s.message = 'Plan includes 20 AI lookups per day. 0 remaining today.'; });
    await page.evaluate(() => loadAiLookup());
    await page.waitForSelector('.ail-warn');
    assert.equal(await page.$eval('#aiSendBtn', el => el.disabled), true);
    assert.equal(await page.$eval('.ail-plan', el => el.className), 'ail-plan is-red');
    await page.evaluate(() => { __s.canAsk = true; __s.remainingFreeQueries = 14; __s.modes.online = true; __s.online_model = 'gpt-4.1-mini'; localStorage.setItem('ai_lookup_mode', 'online'); });
    await page.evaluate(() => loadAiLookup());
    await page.waitForSelector('.ail-hero');
    assert.equal(await text('.ail-mline'), 'Online · gpt-4.1-mini · answers any question from your live data', 'saved mode is restored');
    await page.click('.ail-mode[data-mode="offline"]');
    assert.equal(await page.evaluate(() => localStorage.getItem('ai_lookup_mode')), 'offline');
    await noOverflow(1280, 'laptop');

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.evaluate(() => loadAiLookup());
    await page.waitForSelector('.ail-sug');
    await noOverflow(390, 'phone empty');
    const sugW = await page.$$eval('.ail-sug', els => els.map(e => Math.round(e.getBoundingClientRect().left)));
    assert.equal(new Set(sugW).size, 1, 'one suggestion per row on phones');
    assert.equal(await page.$eval('.ail-hint', el => getComputedStyle(el).display), 'none');
    await shot('ai-phone-empty.png');
    await page.click('.ail-sug[data-q="Show my bank account balances"]');
    await page.waitForSelector('.ail-rows');
    await noOverflow(390, 'phone chat');
    const inBar = await page.$eval('.ail-inbar', el => getComputedStyle(el).position);
    assert.equal(inBar, 'sticky');
    await shot('ai-phone-chat.png');
    await page.click('[data-act="hist"]');
    await page.waitForSelector('.ail-h');
    assert.equal(await page.$eval('.ail-h .ail-hact', el => getComputedStyle(el).opacity), '1', 'actions always visible on phones');
    await noOverflow(390, 'phone history');
    await shot('ai-phone-history.png');

    assert.deepEqual(errors, []);
    console.log('AI Lookup design test passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
