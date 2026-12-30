const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');
test('Live Split friends, trips and dialogs fit responsive widths',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.setOfflineMode(true);
 await page.setContent('<div id="main"></div><div id="modalOverlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','payment-manager-workbooks','live-split'])await page.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 await page.addStyleTag({content:'*{animation:none!important;transition:none!important}'});
 for(const name of ['utils','live-split-currency','live-split-balances','live-split-bulk-edit','live-split','payment-manager-workbook-model','payment-manager-workbooks'])await page.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await page.evaluate(async()=>{
  window._currentUser={id:1,display_name:'Test',currency_code:'INR'};
  window._liveSplitAccess={nudge:{enabled:true,can_use:true}};
  const friends=['Anika Patel','Ravi Sharma','Aman Singh','Kiran Shah'].map((name,i)=>({id:i+1,name,linked_user_id:i===2?i+2:null,linked_user_display_name:name}));
  window.api=async url=>{
    if(url.endsWith('/friends'))return {friends};
    if(url.endsWith('/groups'))return {groups:friends.slice(0,3).map((f,i)=>({id:f.id,paid_by:i===1?f.name:'You',divide_date:'2026-12-22',total_amount:2*(i+1)*500,details:'Lunch',split_mode:'equal',splits:[{friend_id:f.id,friend_name:f.name,linked_user_id:f.linked_user_id,share_amount:(i+1)*500}]}))};
    if(url.endsWith('/trips'))return {trips:['Summer holiday','Lake weekend'].map((name,i)=>({id:i+1,name,total_amount:32500,my_share_amount:3200,status:i?'completed':'active',members:friends,is_owner:true,expense_count:4}))};
    return {success:true,accounts:[{id:1,bank_name:'Savings'}],groups:[],rates:[],categories:[],invites:[],cards:[],workbooks:[{id:1,document:{title:"Mountain weekend",people:friends,currency_code:"INR",date:"2026-12-12"},plan:{total:3000,paid_count:2}}]};
  };
  window.toast=()=>{};
  await loadLiveSplit();
 });
 for(const width of [1260,768,360,320]){
  await page.setViewport({width,height:880});
  async function check(name){
    if(process.env.LS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.LS_SCREENSHOTS,'ls'+width+name+'.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.ls-row,.ls-tools,.modal-body')].every(el=>el.scrollWidth<=el.clientWidth+1)),name+width);
  }
  await check('home');
  const drafts=await page.$$eval('.ls-friends .ls-whatsapp',links=>links.map(a=>[
    a.previousElementSibling.getAttribute('onclick'),new URL(a.href).searchParams.get('text')
  ]));
  assert.equal(drafts.length,3);
  for(const [bell,message] of drafts){
    assert.deepEqual(message.split('\n').slice(1),["","Expense Lite AI","Web: https://expenselyt.com/","Android: https://play.google.com/store/apps/details?id=com.expenselyt.app","iPhone: https://apps.apple.com/app/id6761451207"]);
    assert.match(bell,/^liveSplitSendNudge/);
    assert.ok(message.includes(message.includes('Ravi Sharma')?'I owe you':'You owe me'));
  }
  assert.equal(await page.$$eval('.ls-friends [aria-label="Nudge"]',els=>els.length),1);
  for(const [id,direction] of [[1,'You owe me'],[2,'I owe you']]){
    await page.click('[aria-label="Nudge via WhatsApp"][onclick="liveSplitSendNudge('+id+')"]');
    const url=await page.$eval('#modalContent a[href^="https://wa.me/"]',a=>a.href);
    assert.ok(new URL(url).searchParams.get('text').includes(direction));
    await check('nudge'+id);
    await page.evaluate(()=>closeModal());
  }
  const net=await page.$eval('.ls-net',e=>e.textContent);
  await page.click('.ls-friends .ls-tabs button:last-child');
  assert.equal(await page.$$eval('.ls-friends .ls-row:not([hidden])',els=>els.length),1);
  assert.equal(await page.$eval('.ls-net',e=>e.textContent),net);
  await page.click('.ls-friends .ls-tabs button:first-child');
  await page.type('.ls-tools input[type=search]','anik');
  assert.equal(await page.$$eval('.ls-friends .ls-row:not([hidden])',els=>els.length),1);
  await page.$eval('.ls-tools input[type=search]',el=>{el.value='';el.dispatchEvent(new Event('input'));});
  await page.click('[onclick="liveSplitToggleCompletedTrips(true)"]');
  assert.match(await page.$eval('.ls-trip',el=>el.textContent),/Lake weekend/);
  await page.click('[onclick="liveSplitToggleCompletedTrips(false)"]');
  for(const [name,selector] of [['settle','[onclick^="liveSplitOpenSettle"]'],['ledger','.ls-friends .ls-person'],['add','[onclick="liveSplitOpenCreate()"]'],['trip','[onclick="liveSplitOpenTripCreate()"]'],['payments','[onclick="liveSplitOpenPaymentManager()"]']]){
    await page.click(selector);
    await page.waitForSelector('#modalContent.modal .modal-head',{visible:true,timeout:1800}).catch(()=>assert.fail(name+errors));
    await check(name);
    if(name==='ledger'){
      const href=await page.$eval('#modalContent a[href^="https://wa.me/"]',a=>a.href);
      assert.deepEqual(new URL(href).searchParams.get('text').split('\n').slice(1),["","Expense Lite AI","Web: https://expenselyt.com/","Android: https://play.google.com/store/apps/details?id=com.expenselyt.app","iPhone: https://apps.apple.com/app/id6761451207"]);
    }
    if(name==='settle'){
      await page.click('.ls-quick button:last-child');
      assert.match(await page.$eval('#lsAfter',el=>el.textContent),/Owes you|You owe/);
    }
    await page.evaluate(()=>closeModal());
  }
 }
});