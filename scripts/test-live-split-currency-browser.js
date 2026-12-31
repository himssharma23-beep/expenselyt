const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),puppeteer=require('puppeteer');
(async()=>{
 const browser=await puppeteer.launch({headless:true});
 try {
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setContent('<main id="main"></main><div id="modal"></div>');
  await page.addScriptTag({path:path.join(__dirname,'../public/js/utils.js')});
  await page.addScriptTag({path:path.join(__dirname,'../public/js/live-split-currency.js')});
  await page.addScriptTag({content:`
    let _currentUser=null,_currentUserId=null;
    let profile={id:2,display_name:'Harpreet',username:'harpreet',currency_code:'CAD'};
    renderUserBox=()=>{};renderImpersonationBanner=()=>{};
    let own=[],sent=[],rates=[{currency_code:'INR',rate_to_inr:1},{currency_code:'CAD',rate_to_inr:68}];
    const shared=[{id:1,owner_user_id:1,owner_name:'Himanshu',currency_code:'INR',paid_by:'You',total_amount:610503.06,friend_share_amount:305251.53,friend_id:11,friend_name:'Harpreet',friend_linked_user_id:2,target_user_id:2,divide_date:'2026-11-02',details:'Shared expense',split_mode:'equal',splits:[{friend_id:11,friend_name:'Harpreet',linked_user_id:2,share_amount:305251.53}]}];
    api=async(url,opts)=>{
      if(url==='/api/auth/me')return {...profile};
      if(opts?.method==='POST'){sent.push({url,...opts.body});return {success:true};}
      if(url==='/api/live-split/friends')return {friends:[{id:21,name:'Himanshu',linked_user_id:1,linked_user_display_name:'Himanshu'},{id:22,name:'Deepak',linked_user_id:3,linked_user_display_name:'Deepak'},{id:23,name:'Navjot',linked_user_id:4,linked_user_display_name:'Navjot'}]};
      if(url==='/api/live-split/groups')return {groups:own};
      if(url==='/api/live-split/currency-rates')return {rates};
      if(url.startsWith('/api/live-split/groups/shared'))return {groups:shared};
      if(url==='/api/banks')return {accounts:[{id:7,bank_name:'TD',account_name:'Chequing'},{id:8,bank_name:'TD',account_name:'Savings'}]};
      if(url==='/api/cc/cards')return {cards:[{id:12,card_name:'Visa'}]};
      if(url==='/api/expenses/categories')return {categories:['Food & Drink','Travel']};
      return {trips:[],invites:[]};
    };
    openModal=(title,html)=>{document.getElementById('modal').innerHTML=html;};closeModal=()=>{document.getElementById('modal').innerHTML='';};toast=()=>{};
  `});
  const app=fs.readFileSync(path.join(__dirname,'../public/js/app.js'),'utf8');
  const profileStart=app.indexOf('async function refreshCurrentUser()');
  const profileEnd=app.indexOf('async function stopImpersonation()',profileStart);
  assert.ok(profileStart>=0&&profileEnd>profileStart);
  await page.addScriptTag({content:app.slice(profileStart,profileEnd)});
  await page.evaluate(()=>refreshCurrentUser());
  assert.equal(await page.evaluate(()=>window._currentUser.currency_code),'CAD');
  await page.addScriptTag({path:path.join(__dirname,'../public/js/live-split-balances.js')});
  const source=fs.readFileSync(path.join(__dirname,'../public/js/live-split.js'),'utf8');const end=source.indexOf('  bindAvatarPreviewClicks();',source.indexOf('  window.loadLiveSplit'));
  await page.addScriptTag({content:source.slice(0,end)+'})();'});
  await page.evaluate(()=>loadLiveSplit());
  assert.equal(await page.$('[aria-label="Live Split currency"]'),null);
  assert.match(await page.$eval('section[data-live-split-currency="INR"]',e=>e.textContent),/3,05,251.53/);
  await page.evaluate(()=>{own=[{id:2,currency_code:'CAD',paid_by:'You',total_amount:50,divide_date:'2026-11-02',details:'CAD expense',splits:[{friend_id:22,friend_name:'Deepak',linked_user_id:3,share_amount:25}]}];return loadLiveSplit();});
  assert.equal(await page.$$eval('[data-live-split-balances]',items=>items.length),2);
  assert.equal(await page.evaluate(()=>{
    const trips=document.querySelector('[data-live-split-trips]');
    return [...document.querySelectorAll('[data-live-split-balances]')].every(section=>!!(section.compareDocumentPosition(trips)&Node.DOCUMENT_POSITION_FOLLOWING));
  }),true);
  assert.match(await page.$eval('section[data-live-split-currency="CAD"]',e=>e.textContent),/25.00/);
  assert.match(await page.$eval('section[data-live-split-currency="INR"]',e=>e.textContent),/3,05,251.53/);
  assert.equal(await page.$$eval('.summary-card', items=>items.length),1);
  assert.equal(await page.$eval('[data-live-split-total-currency]',e=>e.dataset.liveSplitTotalCurrency),'CAD');
  const expectedCAD=require('../public/js/live-split-currency').formatLiveSplitMoney(25-305251.53/68,'CAD');
  assert.equal(await page.$eval('.summary-amount',e=>e.textContent),expectedCAD);
  assert.ok((await page.$eval('section[data-live-split-currency="CAD"]',e=>e.textContent)).includes('Deepak'));
  assert.equal(await page.$$eval('.friend-card', items=>items.filter(e=>e.textContent.includes('Navjot')).length),0);
  await page.click('[onclick="liveSplitSetFriendFilter(\'hide_settled\')"]');
  assert.equal(await page.$$eval('.friend-card', items=>items.filter(e=>e.textContent.includes('Navjot')).length),1);
  assert.equal(await page.$eval('.summary-amount',e=>e.textContent),expectedCAD);
  await page.click('[onclick="liveSplitSetFriendFilter(\'hide_settled\')"]');
  assert.equal(await page.$$eval('.friend-card', items=>items.filter(e=>e.textContent.includes('Navjot')).length),0);
  await page.evaluate(async()=>{profile={...profile,currency_code:'INR'};await refreshCurrentUser();return loadLiveSplit();});
  assert.equal(await page.$eval('[data-live-split-total-currency]',e=>e.dataset.liveSplitTotalCurrency),'INR');
  const expectedINR=require('../public/js/live-split-currency').formatLiveSplitMoney(25*68-305251.53,'INR');
  assert.equal(await page.$eval('.summary-amount',e=>e.textContent),expectedINR);
  assert.match(await page.$eval('section[data-live-split-currency="CAD"]',e=>e.textContent),/25.00/);
  await page.click('section[data-live-split-currency="INR"] [onclick^="liveSplitOpenSettle"]');
  const bankGroup = '[aria-labelledby="liveSplitSettleBankLabel"]';
  await page.waitForSelector(bankGroup);
  assert.match(await page.$eval('#modal',e=>e.textContent),/3,05,251.53/);
  assert.deepEqual(await page.$$eval(`${bankGroup} button`,buttons=>buttons.map(button=>button.textContent)),['None','TD - Chequing','TD - Savings']);
  assert.equal(await page.$eval(`${bankGroup} [aria-pressed="true"]`,button=>button.textContent),'None');
  assert.doesNotMatch(await page.$eval('#modal',e=>e.textContent),/Also record this|Credit Card|Do not update bank/);
  await page.click(`${bankGroup} button:nth-child(2)`);
  assert.equal(await page.$eval(`${bankGroup} [aria-pressed="true"]`,button=>button.textContent),'TD - Chequing');
  await page.evaluate(()=>{liveSplitSettleField('amount','100');return liveSplitSaveSettle();});
  const settlement=await page.evaluate(()=>sent.find(item=>item.url==='/api/live-split/groups'));
  assert.equal(settlement.currency_code,'INR');assert.equal(settlement.total_amount,100);assert.equal(settlement.split_mode,'settlement');
  assert.deepEqual(settlement.finance,{bank_account_id:7});

  await page.evaluate(()=>liveSplitOpenSettle(21));
  assert.equal(await page.$eval(`${bankGroup} [aria-pressed="true"]`,button=>button.textContent),'None');
  await page.click('[onclick="liveSplitSettleField(\'direction\',\'paid\')"]');
  assert.equal(await page.$eval('#liveSplitSettleBankLabel',label=>label.textContent),'Deduct From Bank');
  await page.click(`${bankGroup} button:nth-child(3)`);
  await page.click(`${bankGroup} button:first-child`);
  await page.evaluate(()=>{liveSplitSettleField('amount','100');return liveSplitSaveSettle();});
  const paid=await page.evaluate(()=>sent.filter(item=>item.url==='/api/live-split/groups').at(-1));
  assert.equal(paid.paid_by,'You');
  assert.deepEqual(paid.finance,{bank_account_id:null});

  await page.evaluate(()=>liveSplitAddToExpense(25,'Dinner','2026-12-11','lsAddToExpenseBtn',2));
  await page.waitForSelector('.ls-cat[data-cat="Food & Drink"]');
  await page.click('.ls-cat[data-cat="Food & Drink"]');
  await page.click('[onclick^="liveSplitConfirmAddToExpense(\'fair\'"]');
  await page.waitForFunction(()=>sent.some(item=>item.url==='/api/live-split/groups/2/add-to-expense'));
  const share=await page.evaluate(()=>sent.find(item=>item.url==='/api/live-split/groups/2/add-to-expense'));
  assert.deepEqual(share,{url:'/api/live-split/groups/2/add-to-expense',is_extra:false,category:'Food & Drink'});
  assert.deepEqual(errors,[]);console.log('Live Split browser checks passed: CAD viewer, INR native balance, independent CAD/INR scopes, unchanged amounts.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
