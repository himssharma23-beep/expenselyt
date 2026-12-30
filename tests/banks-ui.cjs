const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');
test('Bank accounts, balance previews, history and deposits',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setOfflineMode(true);
 await p.setContent('<div id="main"></div><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','banks'])await p.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 for(const name of ['utils','app'])await p.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await p.addStyleTag({content:'* {animation:none!important;transition:none!important}'});
 await p.evaluate(()=>{
   currentTab='banks';
   window.api=async (url,opts)=>{window.request={url,opts};return {success:true,history:[{entry_type:'fund_added',direction:'credit',amount:2000,balance_after:20000,note:'Cash deposit',transaction_date:'2026-12-01'}]}};
   window.loadBankAccounts=async()=>{};
   window.toast=()=>{};
   _bankAccounts=['HDFC','SBI','ICICI','Axis'].map((bank_name,i)=>({bank_name,id:i+1,account_name:i?'Savings':'Primary family savings account',account_type:'savings',is_default:i===0,balance:[20000,6700,2500,5200][i],min_balance:[5000,1000,2000,1000][i]}));
   _fixedDepositPeople=['Aman'];
   _fixedDeposits=['SBI','Axis','HDFC'].map((bank_name,i)=>({id:i+1,bank_name,person_name:'Aman',fd_number:'FD00'+i,deposit_date:'2026-06-01',maturity_date:'2027-06-01',amount_deposited:100000,maturity_amount:107500,interest_amount:7500,interest_rate:7.25,status:'ongoing'}));
   renderBankAccounts();
 });
 for(const width of [1280,768,360,320]){
  await p.setViewport({width,height:910});
  await p.evaluate(()=>toggleBankFixedDepositsPanel(false));
  const check=async name=>{
    if (process.env.BANK_UI_SCREENSHOTS) await p.screenshot({path:path.join(process.env.BANK_UI_SCREENSHOTS,'bank'+width+name+'.png')});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.bk-card,.bk-pop .modal-body')].every(el=>el.scrollWidth<=el.clientWidth+1)),name);
  };
  await check('accounts');
  assert.equal(await p.$eval('.bk.tab-content', bank=>{
    const standard=document.createElement('div');
    standard.className='tab-content';
    bank.after(standard);
    const aligned=bank.offsetWidth===standard.offsetWidth &&
      bank.offsetLeft===standard.offsetLeft &&
      getComputedStyle(bank).paddingInline===getComputedStyle(standard).paddingInline;
    standard.remove();
    return aligned;
  }),true,'Bank page matches standard layout at '+width);
  assert.equal(await p.$$eval('.bk-card-actions button[onclick^="showBankTransferModal"]', buttons=>buttons.length),4);
  assert.ok(await p.$eval('#bankCard_2 .bk-card-actions',row=>new Set([...row.children].map(b=>Math.round(b.getBoundingClientRect().top))).size===1),'card actions share one row at '+width);
  await p.click('#bankCard_3 button[onclick^="showBankTransferModal"]');
  assert.equal(await p.$eval('#bankTransferFrom',el=>el.value),'3');
  assert.notEqual(await p.$eval('#bankTransferTo',el=>el.value),'3');
  await p.evaluate(()=>closeModal());
  await p.click('.bk-hero button[onclick^="showBankTransferModal"]');
  assert.equal(await p.$eval('#bankTransferFrom',el=>el.value),'1');
  await p.evaluate(()=>closeModal());
  for(const [name,fn] of [['account','showBankModal'],['transfer','showBankTransferModal'],['money','showBankAddAmount'],['history','showBankHistoryModal']]){
    await p.evaluate(f=>window[f](1),fn);
    await check(name);
    if(name==='account'){
      await p.click('.bk-pop .bk-seg button:last-child');
      assert.equal(await p.$eval('#baType',el=>el.value),'salary');
    }
    if(name==='transfer'){
      await p.click('.bk-chips button');
      assert.equal(await p.$eval('#bankTransferAmount',el=>Number(el.value)),15000);
      assert.match(await p.$eval('.bk-result',el=>el.textContent), /5,000/);
    }
    if(name==='history')assert.match(await p.$eval('#bankHistoryModalBody',el=>el.textContent),/Cash deposit/);
    await p.evaluate(()=>closeModal());
  }
  await p.evaluate(()=>toggleBankFixedDepositsPanel(true));
  await check('deposits');
  await p.type('.bk-filter input[oninput]', 'FD001');
  assert.equal(await p.$$eval('.bk-deposits article',cards=>cards.length),1);
  await p.evaluate(()=>setFixedDepositNumberSearch(''));
  await p.evaluate(()=>showFixedDepositModal(1));
  await check('fd');
  await p.click('.bk-chips button:nth-child(3)');
  assert.equal(await p.$eval('#fdTenureYears',el=>el.value),'2');
  await p.evaluate(()=>showFixedDepositImportModal());
  await check('import');
  await p.evaluate(()=>closeModal());
 }
 // Balance is edited inline on the card: Escape cancels, a negative value is refused, Enter saves.
 await p.evaluate(()=>toggleBankFixedDepositsPanel(false));
 await p.evaluate(()=>{window.toasts=[];window.toast=(m,type)=>toasts.push([type,m]);window.loadBankAccounts=async()=>renderBankAccounts();});
 await p.click('#bankBalWrap_2');
 assert.equal(await p.$eval('#bankBalInput_2',el=>[el.value,document.activeElement===el].join()),'6700,true');
 assert.equal(await p.$$eval('.bk-pop',els=>els.filter(el=>el.offsetParent).length),0,'no dialog opens');
 await p.keyboard.press('Escape');
 assert.equal(await p.$('#bankBalInput_2'),null);
 await p.click('#bankBalWrap_2');
 await p.$eval('#bankBalInput_2',el=>{el.value='-5';});
 await p.keyboard.press('Enter');
 assert.deepEqual(await p.evaluate(()=>toasts.at(-1)),['warning','Enter a balance of 0 or more']);
 await p.$eval('#bankBalInput_2',el=>{el.value='';});
 await p.type('#bankBalInput_2','7250.5');
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>request.opts?.method==='PATCH');
 assert.deepEqual(await p.evaluate(()=>[request.url,request.opts.body]),['/api/banks/2/balance',{balance:7250.5}]);
 await p.waitForFunction(()=>!document.getElementById('bankBalInput_2'));
 await p.evaluate(()=>showBankAddAmount(1));
 await p.click('#bkDirection button:last-child');
 await p.click('#bkQuick button');
 await p.click('#bankAddSave');
 assert.equal(await p.evaluate(()=>request.opts.body.amount),-1000);
 assert.deepEqual(errors,[]);
});
