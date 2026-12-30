const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');

const iso=(d)=>d.toISOString().slice(0,10);
const shift=(days)=>{const d=new Date();d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()+days);return iso(d);};
const cycle={id:11,cycle_start:shift(-13),cycle_end:shift(17),due_date:shift(37),status:'open',total_amount:3000,total_discount:150,net_payable:3000};
const cycle2={id:21,cycle_start:shift(-20),cycle_end:shift(10),due_date:shift(3),status:'billed',total_amount:90000,total_discount:0,net_payable:90000};
const cards=[
  {id:1,bank_name:'HDFC',card_name:'Regalia Gold',last4:'4321',expiry_month:8,expiry_year:2029,bill_gen_day:15,due_days:20,default_discount_pct:5,credit_limit:200000,currentCycle:cycle,totalSpent:120000,totalNet:118000,totalTxns:40},
  {id:2,bank_name:'SBI',card_name:'SimplyCLICK with a very long card name for overflow',last4:'9876',expiry_month:null,expiry_year:null,bill_gen_day:5,due_days:20,default_discount_pct:0,credit_limit:100000,currentCycle:cycle2,totalSpent:90000,totalNet:90000,totalTxns:3},
];
const txns=[
  {id:101,txn_date:shift(-2),description:'Amazon order with a very long description that must not overflow the row',amount:2000,discount_pct:5,discount_amount:100,source:'manual'},
  {id:102,txn_date:shift(-5),description:'Fuel',amount:1000,discount_pct:5,discount_amount:50,source:'excel'},
];
const history=[
  {...cycle,txns},
  {id:10,cycle_start:shift(-43),cycle_end:shift(-14),due_date:shift(6),status:'billed',total_amount:5000,total_discount:0,net_payable:5000,txns:[]},
  {id:9,cycle_start:shift(-74),cycle_end:shift(-44),due_date:shift(-24),status:'paid',paid_date:shift(-26),paid_amount:4000,total_amount:4000,total_discount:0,net_payable:4000,txns:[],bill_match:{summary:{matched_count:3}}},
];
const year=new Date().getFullYear();
const months=[{month:`${year}-03`,total_amount:4000,total_discount:0,net_payable:4000,txn_count:4},{month:`${year}-11`,total_amount:3000,total_discount:150,net_payable:3000,txn_count:2}];
const years=[{year,total_amount:7000,total_discount:150,net_payable:7000,txn_count:6,cycle_count:3},{year:year-1,total_amount:52000,total_discount:900,net_payable:52000,txn_count:80,cycle_count:12}];

test('Credit cards: list, detail tabs, pop-ups and request bodies',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setOfflineMode(true);
 await p.setContent('<div id="main"></div><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','petrol','credit-cards'])await p.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 for(const name of ['utils','app','credit-cards'])await p.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await p.addStyleTag({content:'* {animation:none!important;transition:none!important}'});
 await p.evaluate((d)=>{
   currentTab='creditcards';
   window.canAccessFeature=()=>true;
   window.toast=(m,type)=>{window.lastToast=[m,type]};
   window.confirmDialog=async()=>true;
   window.requests=[];
   window.api=async(url,opts={})=>{
     window.requests.push({url,method:opts.method||'GET',body:opts.body});
     const copy=(v)=>JSON.parse(JSON.stringify(v));
     if((opts.method||'GET')!=='GET')return {success:true,id:99};
     if(url==='/api/cc/cards')return {cards:copy(d.cards)};
     let m=url.match(/^\/api\/cc\/cards\/(\d+)\/current$/);
     if(m){const card=d.cards.find(c=>c.id===Number(m[1]));return {card:copy(card),cycle:copy(card.currentCycle),txns:card.id===1?copy(d.txns):[]};}
     if(/\/years$/.test(url))return {years:[d.year,d.year-1]};
     if(/\/cycles$/.test(url))return {cycles:copy(d.history)};
     if(/\/monthly\?year=/.test(url))return {months:copy(d.months)};
     if(/\/yearly$/.test(url))return {years:copy(d.years)};
     return {};
   };
 },{cards,txns,history,months,years,year});
 const last=()=>p.evaluate(()=>window.requests.filter(r=>r.method!=='GET').pop());
 const check=async(name,width)=>{
   if(process.env.CC_UI_SCREENSHOTS)await p.screenshot({path:path.join(process.env.CC_UI_SCREENSHOTS,'cc'+width+name+'.png'),fullPage:true});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.cc-item,.pt-panel,.cc-row,.cc-srow,.cc-cycle,.pt-pop .modal-body,.pt-hero,.cc-kpis')].every(el=>el.scrollWidth<=el.clientWidth+1)),name+' overflows at '+width);
 };

 for(const width of [1280,768,360,320]){
  await p.setViewport({width,height:900});
  await p.evaluate(()=>loadCreditCards());
  await p.waitForSelector('.cc-item');
  // List: sorted by nearest due date, hero totals, due chips and usage bars.
  assert.deepEqual(await p.$$eval('.cc-item',els=>els.map(e=>e.dataset.cardId)),['2','1']);
  assert.match(await p.$eval('.pt-hero h1',el=>el.textContent),/93,000/);
  assert.match(await p.$eval('.pt-hero p:last-child',el=>el.textContent),/Next: SimplyCLICK/);
  assert.match(await p.$eval('.pt-stats',el=>el.textContent),/HDFC · SBI|SBI · HDFC/);
  assert.match(await p.$eval('.pt-stats',el=>el.textContent),/31%/,'93k of 300k used');
  assert.match(await p.$eval('.cc-item[data-card-id="2"] .cc-due',el=>el.className+el.textContent),/cc-red.*Bill due .*3d left/);
  assert.match(await p.$eval('.cc-item[data-card-id="1"] .cc-due',el=>el.className),/cc-amber|cc-green/);
  assert.match(await p.$eval('.cc-item[data-card-id="2"] .cc-bar i',el=>el.className),/cc-hot/);
  assert.match(await p.$eval('.cc-item[data-card-id="1"] .cc-off',el=>el.textContent),/5% off/i);
  assert.match(await p.$eval('.cc-new',el=>el.textContent),/Add a credit card/);
  await check('list',width);

  // Add-card pop-up: validation, live preview, request body.
  await p.click('.cc-new');
  await p.waitForSelector('.cc-pop #ccBank');
  await check('cardform',width);
  await p.type('#ccBank','ICICI');
  await p.type('#ccName','Amazon Pay');
  await p.type('#ccLast4','12ab');
  assert.equal(await p.$eval('#ccLast4',el=>el.value),'12','letters are stripped');
  await p.evaluate(()=>saveCcCard(null));
  assert.match(await p.$eval('.cc-pop .pt-err',el=>el.textContent),/4 numbers/);
  await p.type('#ccLast4','34');
  await p.$eval('#ccExp',el=>{el.value='2030-04';el.dispatchEvent(new Event('input'));});
  assert.match(await p.$eval('#ccFacePreview',el=>el.textContent),/Amazon Pay[\s\S]*1234[\s\S]*04\/30/);
  assert.match(await p.$eval('#ccCyclePreview',el=>el.textContent),/Bill on/);
  await p.evaluate(()=>saveCcCard(null));
  await p.waitForFunction(()=>document.getElementById('modalOverlay').style.display==='none');
  const added=await p.evaluate(()=>window.requests.find(r=>r.url==='/api/cc/cards'&&r.method==='POST'));
  assert.deepEqual(added.body,{bank_name:'ICICI',card_name:'Amazon Pay',last4:'1234',expiry_month:4,expiry_year:2030,bill_gen_day:1,due_days:20,default_discount_pct:0,credit_limit:0});

  // Detail: current cycle.
  await p.click('.cc-item[data-card-id="1"] .cc-open');
  await p.waitForSelector('.cc-tabs');
  assert.equal(await p.$$eval('.cc-kpis>div',els=>els.length),5);
  assert.equal(await p.$$eval('.pt-table .cc-row:not(.pt-th):not(.pt-total)',els=>els.length),2);
  assert.match(await p.$eval('.pt-hero',el=>el.textContent),/HDFC •••• 4321 · expires 08\/29/);
  assert.match(await p.$eval('.cc-chips',el=>el.textContent),/Bill on day 15[\s\S]*20 days after[\s\S]*5%/);
  await check('current',width);

  // Transaction pop-up: payable equals the amount, discount is only "saved".
  await p.click('.pt-acts-bar .pt-primary');
  await p.waitForSelector('#ctAmt');
  assert.equal(await p.$eval('#ctDisc',el=>el.value),'5');
  await p.type('#ctAmt','1000');
  assert.match(await p.$eval('#ctCalc',el=>el.textContent),/Discount.*50[\s\S]*Payable.*1,000/);
  assert.match(await p.$eval('#ccCta',el=>el.textContent),/Add · .*1,000/);
  assert.match(await p.$eval('#ctCycleHint',el=>el.textContent),/Goes into/);
  await check('txn',width);
  await p.evaluate(()=>saveCcTxn(1,null,null));
  assert.match(await p.$eval('.cc-pop .pt-err',el=>el.textContent),/description/i);
  await p.type('#ctDesc','Swiggy');
  await p.evaluate(()=>saveCcTxn(1,null,null));
  await p.waitForSelector('.cc-tabs');
  const txn=await p.evaluate(()=>window.requests.filter(r=>r.url==='/api/cc/txns'&&r.method==='POST').pop());
  assert.deepEqual({...txn.body,txn_date:undefined},{card_id:1,txn_date:undefined,description:'Swiggy',amount:1000,discount_pct:5});

  // Close cycle pop-up with the quick chips.
  await p.evaluate(()=>showCloseCycleModal(11,3000));
  await p.waitForSelector('#ccPaidAmt');
  await p.click('.cc-pop .pt-chip:nth-child(2)');
  assert.equal(await p.$eval('#ccPaidAmt',el=>el.value),'1500.00');
  assert.match(await p.$eval('#ccCloseHint',el=>el.textContent),/Part payment/);
  await check('close',width);
  await p.evaluate(()=>doCloseCycle(11));
  assert.equal((await last()).url,'/api/cc/cycles/11/close');
  assert.equal((await last()).body.paid_amount,1500);

  // Billing history.
  await p.evaluate(()=>ccSwitchView('history'));
  await p.waitForSelector('.cc-cycle');
  assert.equal(await p.$$eval('.cc-cycle',els=>els.length),3);
  assert.deepEqual(await p.$$eval('.cc-cycle .cc-tag:first-of-type',els=>els.map(e=>e.textContent)),['Open','Billed','Paid']);
  assert.match(await p.$eval('.cc-cycle:nth-of-type(3)',el=>el.textContent),/PDF verified[\s\S]*paid on/);
  assert.match(await p.$eval('.cc-cycle:nth-of-type(2)',el=>el.textContent),/Imported total/);
  assert.equal(await p.$eval('.cc-cycle .cc-cycle-rows',el=>el.hidden),true);
  await p.click('.cc-cycle .cc-toggle');
  assert.equal(await p.$eval('.cc-cycle .cc-cycle-rows',el=>el.hidden),false);
  assert.equal(await p.$eval('.cc-cycle .cc-toggle',el=>el.getAttribute('aria-expanded')),'true');
  await check('history',width);
  // + Transaction inside an open cycle posts to that cycle.
  await p.click('.cc-cycle .cc-pine');
  await p.waitForSelector('#ctAmt');
  await p.type('#ctAmt','250');
  await p.type('#ctDesc','Cab');
  await p.evaluate(()=>saveCcTxn(1,null,11));
  await p.waitForSelector('.cc-cycle');
  assert.equal((await last()).url,'/api/cc/cycles/11/txns');
  // Edit cycle: the paid date only shows for Paid.
  await p.evaluate(()=>showEditCycleModal(10));
  await p.waitForSelector('#csStatusBox');
  assert.equal(await p.$eval('#csPaidWrap',el=>el.hidden),true);
  await p.click('#csStatusBox [data-status="paid"]');
  assert.equal(await p.$eval('#csPaidWrap',el=>el.hidden),false);
  await check('cycle',width);
  await p.evaluate(()=>doEditCycle(10));
  const put=await last();
  assert.equal(put.url,'/api/cc/cycles/10');
  assert.equal(put.body.status,'paid');
  assert.ok(put.body.paid_date);

  // Pop-ups that only need to open cleanly.
  for(const open of ['showCcBillMatchModal(11)','showCcExcelImportModal(11,"2026-12-01","2026-12-31",5)','showImportHistoryModal(1)','showRepairCcCardModal(1)']){
    await p.evaluate(code=>eval(code),open);
    await p.waitForSelector('.cc-pop .pt-mark');
    await check('pop-'+open.slice(4,16),width);
    await p.evaluate(()=>closeModal());
  }
  await p.evaluate(()=>showImportHistoryModal(1));
  await p.type('#ihAmt_3','4200');
  await p.evaluate(()=>doImportHistory(1));
  const imp=await p.evaluate(()=>window.requests.filter(r=>r.url==='/api/cc/cycles/import').pop());
  assert.equal(imp.body.rows.length,1);
  assert.equal(imp.body.rows[0].month,3);
  assert.equal(imp.body.rows[0].amount,4200);

  // Monthly and yearly.
  await p.evaluate(()=>ccSwitchView('monthly'));
  await p.waitForSelector('.cc-chart');
  assert.equal(await p.$$eval('.cc-bar-col',els=>els.length),12);
  assert.equal(await p.$$eval('.cc-bar-col i:not(.cc-empty-bar)',els=>els.length),2);
  assert.equal(await p.$$eval('.cc-srow:not(.pt-th)',els=>els.length),2);
  await check('monthly',width);
  await p.evaluate(()=>ccSwitchView('yearly'));
  await p.waitForSelector('.cc-chart');
  assert.equal(await p.$$eval('.cc-bar-col',els=>els.length),2);
  await check('yearly',width);
  await p.evaluate(()=>ccSwitchView('current'));
 }
 assert.deepEqual(errors,[]);
});
