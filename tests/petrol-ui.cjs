const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');

const month={id:1,month_key:'2026-12',petrol_price:100,fake_increase_pct:10,fake_entries_enabled:true};
const members=[{friend_id:1,friend_name:'Deepak Sharma'},{friend_id:2,friend_name:'Sonu'}];
const people=(amt)=>{const base=Math.round(amt/3*100)/100;return [{friend_id:0,friend_name:'You',is_self:true,share_amount:Math.round((amt-base*2)*100)/100},{friend_id:1,friend_name:'Deepak Sharma',share_amount:base},{friend_id:2,friend_name:'Sonu',share_amount:base}];};
const entry=(id,date,remarks,km,avg,fake)=>{const lit=Math.round(km/avg*100)/100,amt=Math.round(lit*100*100)/100;return {id,entry_date:date,remarks,distance_km:km,average_kmpl:avg,petrol_price:100,petrol_used_litre:lit,amount_used:amt,is_fake:fake,members:people(amt)};};
const data={month,month_members:members,
  entries:[entry(1,'2026-12-02','Home to office',56,45,false),entry(2,'2026-12-03','Office to home with a very long remark that should not overflow the row',56,45,false),entry(3,'2026-12-02','Home to office (fake)',61.6,40.5,true)],
  adjustments:[{friend_id:2,friend_name:'Sonu',adjust_amount:-10,note:'Round off'}],
  totals:[{friend_id:0,friend_name:'You',real_total:83,fake_total:105,adjustment:0},{friend_id:1,friend_name:'Deepak Sharma',real_total:83,fake_total:105,adjustment:0},{friend_id:2,friend_name:'Sonu',real_total:83,fake_total:105,adjustment:-10}],
  live_split_friends:[{id:1,name:'Deepak Sharma'},{id:2,name:'Sonu'},{id:3,name:'Ravi'}]};
const months=[{month_key:'2026-12',petrol_price:100,fake_increase_pct:10,fake_entries_enabled:true,members_count:2,entries_count:3,total_amount:249,my_share:83,fake_total:105},
  {month_key:'2026-11',petrol_price:98.5,fake_increase_pct:0,fake_entries_enabled:false,members_count:0,entries_count:12,total_amount:1500,my_share:1500,fake_total:0}];

test('Petrol months: list, detail, pop-ups and request bodies',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setOfflineMode(true);
 await p.setContent('<div id="main"></div><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','petrol'])await p.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 for(const name of ['utils','app','petrol-divide'])await p.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await p.addStyleTag({content:'* {animation:none!important;transition:none!important}'});
 await p.evaluate((data,months)=>{
   currentTab='petroldivide';
   window.canAccessFeature=()=>true;
   window.toast=(m,type)=>{window.lastToast=[m,type]};
   window.requests=[];
   window.api=async(url,opts={})=>{
     window.requests.push({url,method:opts.method||'GET',body:opts.body});
     if(url==='/api/petrol-divide/months')return {months};
     if(url.startsWith('/api/petrol-divide/share-link'))return {url:'https://expenselyt.com/s/abc'};
     return JSON.parse(JSON.stringify(data));
   };
 },data,months);
 await p.evaluate(()=>loadPetrolDivide());
 const last=()=>p.evaluate(()=>window.requests.filter(r=>r.method!=='GET').pop());
 const check=async(name,width)=>{
   if(process.env.PETROL_UI_SCREENSHOTS)await p.screenshot({path:path.join(process.env.PETROL_UI_SCREENSHOTS,'petrol'+width+name+'.png'),fullPage:true});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.pt-tile,.pt-panel,.pt-row,.pt-pop .modal-body,.pt-hero')].every(el=>el.scrollWidth<=el.clientWidth+1)),name+' overflows at '+width);
 };
 for(const width of [1280,768,360,320]){
  await p.setViewport({width,height:900});
  await p.evaluate(()=>petrolBackToList());
  assert.equal(await p.$$eval('.pt-tile',els=>els.length),2);
  assert.match(await p.$eval('.pt-stats',el=>el.textContent),/2026 my share/i);
  assert.match(await p.$eval('.pt-tile .pt-badge',el=>el.textContent),/Fake 10%/i);
  assert.match(await p.$eval('.pt-new',el=>el.textContent),/Add January 2027/,'next free month after Dec 2026');
  await check('list',width);

  await p.click('.pt-tile .pt-open');
  await p.waitForSelector('.pt-people');
  assert.equal(await p.$$eval('.pt-table .pt-row[data-entry-id]',els=>els.length),2);
  assert.equal(await p.$$eval('button.pt-person',els=>els.length),2,'self card is not a button');
  await check('detail',width);
  await p.click('.pt-fake-tab');
  assert.equal(await p.$$eval('.pt-table .pt-row[data-entry-id]',els=>els.length),1);
  assert.equal(await p.$$eval('.pt-row[data-entry-id] button[title="Edit entry"]',els=>els.length),0,'fake rows are not edited');
  await check('fake',width);
  await p.evaluate(()=>petrolSwitchTab('real'));

  // Entry pop-up with the live calculation.
  await p.click('.pt-acts-bar .pt-primary');
  await check('entry',width);
  assert.equal(await p.$eval('#petrolEntryAverage',el=>el.value),'45.0','average copied from the last trip');
  assert.equal(await p.$$eval('.pt-pop [data-friend][aria-pressed=true]',els=>els.length),2);
  await p.type('#petrolEntryDistance','90');
  assert.match(await p.$eval('#ptCalcAmt',el=>el.textContent),/200/);
  assert.match(await p.$eval('.pt-pop .fa .btn-p',el=>el.textContent),/Add trip · .*200/);
  await p.click('.pt-pop [data-route="Office to home"]');
  await p.click('.pt-pop [data-friend="2"]');
  await p.evaluate(()=>petrolSaveEntryFromModal());
  const saved=(await p.evaluate(()=>window.requests.find(r=>r.url==='/api/petrol-divide/entries'&&r.method==='POST')));
  assert.deepEqual({...saved.body,entry_date:undefined},{month_key:'2026-12',entry_date:undefined,remarks:'Office to home',distance_km:90,average_kmpl:45,member_friend_ids:[1]});
  assert.equal(await p.$eval('#modalOverlay',el=>el.style.display),'none');

  // Missing distance shows an inline error.
  await p.evaluate(()=>petrolOpenEntryModal(1));
  assert.equal(await p.$eval('#petrolEntryDistance',el=>el.value),'56.0');
  await p.evaluate(()=>{document.getElementById('petrolEntryDistance').value='';petrolSaveEntryFromModal();});
  assert.match(await p.$eval('.pt-err',el=>el.textContent),/distance/i);
  await p.evaluate(()=>closeModal());

  // Month pop-up.
  await p.evaluate(()=>petrolEditMonth('2026-12'));
  await p.waitForSelector('#ptMonthChips');
  await check('month',width);
  await p.click('#ptMonthChips [data-friend="3"]');
  await p.click('#petrolMonthFakeEnabled');
  assert.match(await p.$eval('#ptFakeNote',el=>el.textContent),/removes/);
  await p.evaluate(()=>petrolSaveMonthConfigFromModal('2026-12',false));
  const cfg=(await p.evaluate(()=>window.requests.find(r=>r.url==='/api/petrol-divide/config'))).body;
  assert.deepEqual(cfg,{month_key:'2026-12',petrol_price:100,member_friend_ids:[1,2,3],self_only:false,fake_entries_enabled:false});
  await p.evaluate(()=>window.requests=[]);

  // Fake, adjustment, share and import pop-ups.
  await p.evaluate(()=>petrolOpenGenerateFakeModal());
  await check('fakepop',width);
  await p.click('.pt-pop [data-pct="20"]');
  assert.match(await p.$eval('#ptFakeKpis',el=>el.textContent),/Extra/);
  await p.evaluate(()=>petrolGenerateFakeFromModal());
  assert.deepEqual((await last()).body,{month_key:'2026-12',increase_pct:20});

  await p.click('button.pt-person');
  await check('adjust',width);
  await p.evaluate(()=>{document.getElementById('petrolAdjAmt').value='25';petrolSaveAdjustmentFromModal(1);});
  assert.deepEqual((await last()).body.adjustments,[{friend_id:2,adjust_amount:-10,note:'Round off'},{friend_id:1,adjust_amount:25,note:''}]);

  await p.evaluate(()=>petrolOpenShareModal('real'));
  await p.click('.pt-pop [data-kind="summary"]');
  await p.evaluate(()=>petrolCreateShareLinkFromModal());
  await p.waitForSelector('#petrolShareLinkOut:not([hidden])');
  assert.deepEqual((await last()).body,{month_key:'2026-12',view_mode:'real',share_type:'summary',expires_at:null});
  assert.match(await p.$eval('.pt-wa',el=>el.href),/^https:\/\/wa\.me\/\?text=/);
  await check('share',width);
  await p.evaluate(()=>closeModal());

  await p.evaluate(()=>petrolOpenImportModal());
  await check('import',width);
  await p.evaluate(()=>closeModal());
 }
 assert.deepEqual(errors,[]);
});
