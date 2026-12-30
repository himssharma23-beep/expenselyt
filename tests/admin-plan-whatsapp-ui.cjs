const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');

test('Admin plan editor saves Live Split WhatsApp limits separately from nudges',async t=>{
  const browser=await puppeteer.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setOfflineMode(true);
  await page.setContent('<div id="main"><div id="adminContent"></div></div><div id="modalOverlay" style="display:none"><div id="modalContent"></div></div>');
  await page.addStyleTag({path:path.resolve(__dirname,'../public/css/app.css')});
  for(const name of ['utils','app'])await page.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
  await page.evaluate(()=>{
    window.toast=()=>{};
    window.plan={id:7,name:'Pro',pages:['livesplit'],is_active:true,live_split_nudge_enabled:true,live_split_nudge_limit:10,
      live_split_wa_enabled:true,live_split_wa_limit:20,live_split_wa_limit_period:'month',live_split_wa_same_friend_daily_limit:2};
    window.api=async(url,opts={})=>{
      if(opts.method==='PUT'){window.saved=opts.body;return {success:true};}
      return {plans:[window.plan]};
    };
  });
  await page.evaluate(()=>loadAdminPlans());
  assert.match(await page.$eval('.admin-plan-meta-row',el=>el.textContent),/WhatsApp Reminders: 20\/month · 2\/friend\/day/);
  await page.evaluate(()=>showPlanModal(7));
  await page.waitForSelector('#pLsWaEnabled');
  assert.equal(await page.$eval('#pLsWaHint',el=>el.textContent),'20/month');
  assert.equal(await page.$eval('#pLsWaSameFriendHint',el=>el.textContent),'2/friend/day');
  await page.$eval('#pLsWaLimit',el=>{el.value='-1';el.dispatchEvent(new Event('input'));});
  assert.equal(await page.$eval('#pLsWaHint',el=>el.textContent),'Unlimited');
  await page.select('#pLsWaPeriod','week');
  await page.$eval('#pLsWaSameFriend',el=>{el.value='0';});
  await page.evaluate(()=>adminSavePlan(7));
  const saved=await page.evaluate(()=>window.saved);
  assert.deepEqual([saved.live_split_wa_enabled,saved.live_split_wa_limit,saved.live_split_wa_limit_period,saved.live_split_wa_same_friend_daily_limit],
    [1,-1,'week',1],'a friend cap of 0 is stored as 1, like nudges');
  assert.equal(saved.live_split_nudge_limit,10,'nudge settings are untouched');
  // Turning it off greys the fields and reports Disabled.
  await page.evaluate(()=>showPlanModal(7));
  await page.waitForSelector('#pLsWaEnabled');
  await page.click('#pLsWaEnabled');
  assert.equal(await page.$eval('#pLsWaHint',el=>el.textContent),'Disabled');
  assert.equal(await page.evaluate(()=>planWhatsAppFormValues().live_split_wa_enabled),0);
  assert.deepEqual(errors,[]);
});
