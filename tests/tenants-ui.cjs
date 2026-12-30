const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');
test('Tenant dashboard, bill drafts and filters',async t=>{
 const browser=await puppeteer.launch({headless:true});
 t.after(()=>browser.close());
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setOfflineMode(true);
 await p.setContent('<div id="main"></div><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent"></div></div>');
 for(const name of ['app','tenants','society-forms'])await p.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
 for(const name of ['utils','whatsapp-inbox','app','tenant-invoice-summary','tenants'])await p.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
 await p.addStyleTag({content:'* {animation:none!important;transition:none!important}'});
 await p.evaluate(()=>{
   window.currentMonthStr=()=> '2026-12';
   const tenants=['Aman','Bea','Cole','Dia','Former'].map((tenant_name,i)=>({id:i+1,tenant_name,building_id:1,room_id:i+1,start_date:'2025-02-10',contact_number:i?'':'9999999999',is_active:i<4,rent_amount:12000}));
   const rooms=tenants.slice(0,4).map((active_tenant,i)=>({id:i+1,building_id:1,room_label:'Room '+(i+1),floor_label:'1st Floor',default_rent:12000,active_tenant}));
   const invoices=rooms.map(({id,active_tenant},i)=>({id,tenant_id:id,invoice_month:'2026-12',room_label_snapshot:'Room '+id,tenant_name_snapshot:active_tenant.tenant_name,total_amount:12500,paid_amount:i===0?500:12500,payment_status:i===0?'partial_paid':'paid',rent_amount_snapshot:12000,electricity_amount:500}));
   _tenantOverview={buildings:[{id:1,name:'Raman Enclave',address:'Sector 117',rooms},{id:2,name:'Other',rooms:[]}],tenants,rooms,invoices};
   _selectedTenantBuildingId=1;
   renderTenantsPage();
 });
 for(const width of [1280,768,360,320]){
   await p.setViewport({width,height:940});
   const check=async name=>{
     if(process.env.TN_SHOTS)await p.screenshot({path:path.join(process.env.TN_SHOTS,name+width+'.png')});
     assert.deepEqual(errors,[]);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+width);
   };
   await check('overview');
   assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.tenant-ledger-tab')].every(el=>el.getBoundingClientRect().right<=innerWidth)));
   assert.equal((await p.$$('.tn-bill')).length,4);
   assert.match(await p.$eval('.tn-bills',e=>e.textContent),/Generate Jan 2027/);
   for(const [action,name] of [['showTenantBuildingModal','building'],['showTenantInvoiceModal','invoice'],['showTenantPartialStatusModal','partial']]){
     await p.evaluate(fn=>window[fn](fn==='showTenantBuildingModal'?null:1),action);
     await check(name);
     assert.ok(await p.$('.tn-dialog .tn-mark'));
     await p.evaluate(()=>closeModal());
   }
   for(const [action,name] of [['showTenantRoomModal','room'],['showTenantRecordModal','tenant'],['showTenantBulkInvoiceModal','bulk']]){
     await p.click('.tn [onclick^="'+action+'"]');
     await check(name);
     assert.ok(await p.$eval('.tenant-editor-footer .btn-p, .tn-dialog .fa .btn-p',el=>{
       const rect=el.getBoundingClientRect();
       return rect.bottom<=innerHeight && rect.right<=innerWidth && rect.top>=0;
     }),name+width);
     if(name==='bulk'){
       assert.equal(await p.$eval('#tenantBulkInvoiceMonth',el=>el.value),'2027-01');
       await p.click('.tenant-bulk-extra summary');
       await p.type('#tenantBulkOtherWrap_1 .tenant-bulk-other-detail','Cleaning');
       await p.type('#tenantBulkOtherWrap_1 .tenant-bulk-other-amount','500');
       assert.match(await p.$eval('#tenantBulkInvoiceGrandTotal',el=>el.textContent),/60,500/);
       await p.click('#tenantBulkInclude_1');
       assert.equal(await p.$eval('#tn-generate',el=>el.textContent),'Generate 3 bills');
       assert.match(await p.$eval('#tenantBulkInvoiceGrandTotal',el=>el.textContent),/36,000/);
       await p.evaluate(()=>document.querySelectorAll('.tn-bill-person input:checked').forEach(el=>el.click()));
       assert.ok(await p.$eval('#tn-generate',el=>el.closest('button').disabled));
     }
     await p.evaluate(()=>closeModal());
   }
   await p.click('.tn-hero .tn-green');
   await check('draft');
   const url=new URL(await p.$eval('#tn-recipients a',a=>a.href));
   assert.equal(url.pathname,'/919999999999');
   assert.match(url.searchParams.get('text'),/Aman/);
   assert.doesNotMatch(url.searchParams.get('text'),/Cole/);
   await p.click('#tn-compose .tn-segment button:nth-child(2)');
   assert.equal((await p.$$('.tn-recipient')).length,1);
   await p.evaluate(()=>{
     window.api=async (path,options)=>{
       window.lastCloud={path,body:options?.body};
       return {success:true,enabled:true,kinds:['invoice','receipt','reminder'],history:[],
         templateStatus:{
           invoice:{name:'tenant_monthly_invoice',language:'en',status:'APPROVED',label:'Approved',approved:true,tone:'ready',reason:''},
           receipt:{name:'tenant_payment_received',language:'en',status:'REJECTED',label:'Rejected',approved:false,tone:'blocked',reason:'INVALID FORMAT'},
           reminder:{name:'tenant_payment_reminder',language:'en',status:'PENDING',label:'In review',approved:false,tone:'review',reason:''},
         },rows:[
         {id:1,invoice_id:101,name:'Aman',unit:'Room 1',consent:true,suffix:'1111',amounts:{invoice:12500,receipt:500,reminder:12000}},
         {id:2,invoice_id:102,name:'Bea',unit:'Room 2',consent:false,suffix:'2222',amounts:{invoice:12500}},
       ]};
     };
   });
   await p.click('#tn-cloud-mode');
   await p.waitForSelector('#tw-bulk',{visible:true,timeout:2500});
   assert.equal(await p.$eval('#tw-bulk',el=>el.textContent),'Send eligible (1)');
   assert.equal(await p.$eval('[data-deliver="1"]',el=>el.disabled),true);
   await check('cloud');
   assert.match(await p.$eval('[data-deliver="1"]',el=>el.closest('.wc-row').textContent),/Record consent to enable sending/);
   const native=d=>{d.dismiss();assert.fail('native dialog: '+d.message());};
   p.on('dialog',native);
   await p.click('#tw-bulk');
   await p.waitForSelector('.confirm-overlay .confirm-btn-yes',{visible:true,timeout:2000});
   assert.match(await p.$eval('.confirm-box',el=>el.textContent),/Invoice PDF[\s\S]*1[\s\S]*eligible tenant /);
   await p.click('.confirm-btn-yes');
   await p.waitForFunction(()=>window.lastCloud?.body,{timeout:2000});
   assert.deepEqual(await p.evaluate(()=>window.lastCloud),{path:'/api/tenants/buildings/1/whatsapp-cloud?month=2026-12',body:{type:'bulk',kind:'invoice',ids:[101]}});
   await p.waitForFunction(()=>!document.querySelector('.confirm-overlay'),{timeout:2000});
   p.off('dialog',native);
   await p.select('#waCloud select','receipt');
   assert.equal(await p.$eval('.wc-template',el=>el.dataset.tone),'blocked');
   assert.match(await p.$eval('.wc-template',el=>el.textContent),/Rejected[\s\S]*INVALID FORMAT/);
   assert.equal(await p.$eval('[data-deliver="0"]',el=>el.disabled),true,'rejected template blocks sending');
   assert.match(await p.$eval('[data-deliver="0"]',el=>el.closest('.wc-row').textContent),/Template rejected\. Fix it in WhatsApp Manager/);
   assert.equal(await p.$eval('#tw-bulk',el=>el.disabled),true);
   await p.click('#tn-cloud-mode');
   await p.evaluate(()=>closeModal());
   for(const tab of ['tenants','invoices','reports','overview']){
     await p.click('[data-tenant-tab="'+tab+'"]');
     await check(tab);
     if(tab==='invoices'){
       await p.click('.tn-segment button:nth-child(3)');
       assert.equal((await p.$$('.tenant-ledger-table-wrap tbody tr')).length,1);
       await p.click('.tn-segment button:first-child');
     }
     if(tab==='reports')assert.equal((await p.$$('.tn-breakdown tbody tr')).length,4);
     if(tab==='tenants'){
       assert.deepEqual(await p.$$eval('.tenant-ledger-table-wrap th',cells=>cells.map(c=>c.textContent.trim())),['Tenant','Room','Contact','Rent','Charges','Actions']);
       assert.ok(await p.$$eval('tr[data-state] .tenant-ledger-front-actions',groups=>groups.every(group=>{
         const buttons=[...group.children].map(el=>el.getBoundingClientRect());
         return buttons.every(rect=>rect.top===buttons[0].top && rect.right<=group.closest('td').getBoundingClientRect().right+1);
       })));
       await p.click('[data-mode="past"]');
       assert.equal(await p.$$eval('tr[data-state]',rows=>rows.filter(r=>r.offsetHeight).length),1);
     }
   }
 }
 await p.select('#tenantSelectedBuilding','2');
 assert.equal((await p.$$('.tn-bill')).length,0);
});
