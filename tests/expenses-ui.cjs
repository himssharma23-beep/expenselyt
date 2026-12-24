const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');
test('Expense dashboard, filters and entry dialogs',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setOfflineMode(true);
 await p.setContent('<div id="main"></div><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','expenses'])await p.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 for(const name of ['utils','app'])await p.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await p.addStyleTag({content:'* {animation:none!important;transition:none!important}'});
 await p.evaluate(()=>{
   currentTab='expenses';
   window.todayStr=()=> '2026-12-24';
   expFilters.year=2026;expFilters.month=11;
   _expenseCategories=['Food','Travel','Health','Culture','Beauty','Gift','Books','Bills','Home','Other'];
   const accounts=['HDFC','SBI','OBC','PNB'].map((bank_name,i)=>({id:i+1,account_name:'Hims',bank_name,balance:24680.25}));
   const expenses=['Car petrol','Soda','Honey chilli potato','Eye medicine','Coffee'].map((item_name,i)=>({id:i+1,item_name,amount:100*(i+1),category:i===2?'Food':'',bank_account_id:i<2?1:2,is_extra:i===1,purchase_date:i?'2026-12-23':'2026-12-24'}));
   const library=_expenseCategories.map((name,id)=>({id:id+1,name,can_edit:true,can_delete:true,can_add_subcategories:true,subcategories:[{id:1,name:'General'}]}));
   window.api=async (url,options)=>{
     if (options?.method) window.lastWrite={url,...options};
     return {accounts,expenses,expense:expenses[0],cards:[{id:8,card_name:'Visa',last4:'1234',default_discount_pct:5}],categories:_expenseCategories,library,success:true};
   };
   window.getShowExpensePageIncomeHistoryPreference=()=>false;
   window.toast=()=>{};
   window.canAccessFeature=()=>true;
   return loadExpenses();
 });
 for(const width of [1280,768,360,320]){
   await p.setViewport({width,height:900});
   const check=async name=>{
     if(process.env.EX_SHOTS)await p.screenshot({path:path.join(process.env.EX_SHOTS,name+width+'.png')});
     assert.deepEqual(errors,[]);
     assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('html,.ex-hero,.ex-row,.ex-controls,.modal-body')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[],name+width);
   };
   await check('expenses');
   assert.equal(await p.$eval('.ex-month-select',el=>el.selectedOptions[0].textContent),'Dec');
   const before=await p.$eval('.ex-total strong',el=>el.textContent);
   await p.click('.ex-controls>div:last-child .ex-tabs button:last-child');
   assert.equal((await p.$$('.ex-row')).length,1);
   assert.equal(await p.$eval('.ex-total strong',el=>el.textContent),before);
   await p.click('.ex-controls>div:last-child .ex-tabs button:first-child');
   assert.equal((await p.$$('.ex-row')).length,5);
   assert.deepEqual(await p.$$eval('.ex-day',days=>days.map(day=>Array.from(day.children,el=>el.textContent))),[
     ['24','Thu','Today','₹100.00','1 entry',''],
     ['23','Wed','Yesterday','₹1,400.00','4 entries','']
   ]);
   await p.select('[aria-label="Account"]','bank-1');
   assert.equal((await p.$$('.ex-row')).length,2);
   await p.select('[aria-label="Account"]','');
   await p.click('.ex-edit button:last-child');
   await check('delete');
   await p.click('.ep-danger .fa .btn-g');
   assert.notEqual(await p.evaluate(()=>window.lastWrite?.method),'DELETE');
   await p.evaluate(()=>showExpenseCategoriesManager());
   await check('categories');
   await p.evaluate(()=>closeModal());
   await p.click('.ex-info button');
   await check('category-picker');
   await p.click('.expense-cat-picker-card-trigger');
   await check('subcategory');
   await p.click('.expense-cat-picker-close');
   await p.evaluate(()=>closeModal());
   await p.click('.ex-edit button');
   await check('edit');
   assert.equal(await p.$eval('#eName',el=>el.value),'Car petrol');
   await p.evaluate(()=>closeModal());
   await p.click('.ex-buttons>button:last-child');
   await check('add');
   await p.click('[data-source=card]');
   assert.ok(await p.evaluate(()=>document.getElementById('ccLink').checked && document.getElementById('ccLinkDisc').value==='5'));
   await p.click('[data-source=bank]');
   assert.ok(await p.evaluate(()=>!document.getElementById('ccLink').checked && document.getElementById('eBank').value==='1'));
   await p.click('#ex-categories button');
   assert.equal(await p.$eval('#eCategory',el=>el.value),'Food');
   await p.evaluate(()=>closeModal());
   await p.click('.ex-buttons>button:first-of-type');
   await check('income');
   assert.ok(await p.$eval('#expenseFormIncomeSection',el=>el.offsetHeight>0));
   await p.click('[data-source=income][value="2"]');
   await p.type('#eIncomeAmount','50');
   await p.click('.ep-income-types button');
   await p.type('#eIncomeNote','January');
   await p.click('#exSave');
   assert.deepEqual(await p.evaluate(()=>[window.lastWrite.body.bank_account_id,window.lastWrite.body.note]),[2,'Salary · January']);
   await p.evaluate(()=>closeModal());
 }
});
