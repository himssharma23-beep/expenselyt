const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');

test('Live Split WhatsApp Cloud messages: consent, number, send, limits and I owe you',async t=>{
  const browser=await puppeteer.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{d.dismiss();errors.push('native dialog: '+d.message());});
  await page.setOfflineMode(true);
  await page.setViewport({width:360,height:800});
  await page.setContent('<div id="main"></div><div id="modalOverlay" style="display:none"><div id="modalContent"></div></div>');
  for(const name of ['app','society-forms','live-split'])await page.addStyleTag({path:path.resolve(__dirname,'../public/css/'+name+'.css')});
  await page.addStyleTag({content:'*{animation:none!important;transition:none!important}'});
  for(const name of ['utils','whatsapp-inbox','live-split-currency','live-split-balances','live-split-bulk-edit','live-split'])await page.addScriptTag({path:path.resolve(__dirname,'../public/js/'+name+'.js')});
  await page.evaluate(async()=>{
    window._currentUser={id:1,display_name:'Test',currency_code:'INR'};
    window._liveSplitAccess={nudge:{enabled:false}};
    window.toasts=[];window.toast=(m,type)=>window.toasts.push([type,m]);
    window.calls=[];
    const friends=[{id:1,name:'Anika'},{id:2,name:'Ravi'}];
    const approved={name:'live_split_payment_reminder',language:'en',status:'APPROVED',label:'Approved',approved:true,tone:'ready',reason:''};
    const access={enabled:true,limit:5,remaining:4,period:'month',same_friend_daily_limit:1,can_use:true,message:'4 WhatsApp reminders left this month.'};
    let contact=null,history=[];
    const owe={...approved,name:'live_split_i_owe_you'};
    const panelData=()=>({success:true,available:true,kind:'reminder',template:approved,templateStatus:{reminder:approved,owe},access,
      friend:{id:1,name:'Anika',linked:false},balance:{amount:500,currency:'INR',label:'₹500',owes_you:true},
      recipient:contact?{source:'contact',suffix:contact}:null,contact:contact?{suffix:contact}:null,linked_opted_in:false,
      blocker:contact?(history.length?'You can message the same friend 1 time per day on your plan.':''):'Add their WhatsApp number with their consent.',history});
    window.api=async(url,opts={})=>{
      if(url==='/api/live-split/whatsapp')return {success:true,server:true,available:true,access,
        last_by_friend:{2:{kind:'owe',status:'read',created_at:'2026-12-20T10:00:00Z',updated_at:'2026-12-20T11:00:00Z'}}};
      if(url.startsWith('/api/live-split/friends/1/whatsapp')){
        window.calls.push([url,opts.body||null]);
        if(opts.body?.type==='contact'){contact=opts.body.phone.slice(-4);}
        if(opts.body?.type==='send'){history=[{id:'a',status:'accepted',amount:500,currency:'INR',source:'contact',created_at:new Date().toISOString()}];
          return {...panelData(),sent:history[0]};}
        return panelData();
      }
      if(url.startsWith('/api/live-split/friends/2/whatsapp')){
        window.calls.push([url,opts.body||null]);
        const sent=opts.body?.type==='send'?{id:'b',kind:'owe',status:'accepted',amount:300,currency:'INR',source:'linked',created_at:new Date().toISOString()}:null;
        return {success:true,available:true,kind:'owe',template:owe,templateStatus:{reminder:approved,owe},access,sent,
          friend:{id:2,name:'Ravi',linked:true},balance:{amount:-300,currency:'INR',label:'₹300',owes_you:false,you_owe:true},
          recipient:{source:'linked',suffix:''},contact:null,linked_opted_in:true,blocker:'',history:sent?[sent]:[]};
      }
      if(url.endsWith('/friends'))return {friends};
      if(url.endsWith('/groups'))return {groups:[
        {id:1,paid_by:'You',divide_date:'2026-12-22',total_amount:1000,details:'Lunch',split_mode:'equal',splits:[{friend_id:1,friend_name:'Anika',share_amount:500}]},
        {id:2,paid_by:'Ravi',divide_date:'2026-12-22',total_amount:600,details:'Taxi',split_mode:'equal',splits:[{friend_id:2,friend_name:'Ravi',share_amount:300}]}]};
      if(url.endsWith('/trips'))return {trips:[]};
      return {success:true,accounts:[],groups:[],rates:[],categories:[],invites:[],cards:[],workbooks:[]};
    };
    await loadLiveSplit();
  });
  // The Cloud option appears in both directions: Anika owes you, you owe Ravi.
  await page.waitForSelector('button.ls-whatsapp');
  // The list re-renders once the latest WhatsApp statuses arrive.
  await page.waitForSelector('.ls-friends .ls-wa-last');
  assert.deepEqual(await page.$$eval('.ls-friends button.ls-whatsapp',els=>els.map(e=>[e.getAttribute('onclick'),e.getAttribute('aria-label')])),
    [['liveSplitOpenWhatsApp(1)','WhatsApp reminder for Anika'],['liveSplitOpenWhatsApp(2)','WhatsApp message to Ravi']]);
  assert.equal(await page.$$eval('.ls-friends a.ls-whatsapp',els=>els.length),0);
  // The friend list shows the latest WhatsApp message and whether it was read.
  assert.deepEqual(await page.$$eval('.ls-friends .ls-wa-last',els=>els.map(e=>e.textContent.replace(/\s+/g,' ').trim())),
    ['I owe you · 20 Dec · ✓✓Read']);

  await page.click('button.ls-whatsapp[onclick="liveSplitOpenWhatsApp(1)"]');
  await page.waitForSelector('#lsWaPhone');
  assert.equal(await page.$eval('#lsWaSend',el=>el.disabled),true);
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/owes you ₹500[\s\S]*Approved[\s\S]*4 WhatsApp reminders left this month · 1 per friend per day[\s\S]*Add their WhatsApp number with their consent/);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),['/api/live-split/friends/1/whatsapp?currency=INR',null]);

  // Consent is required before the number is saved.
  await page.type('#lsWaPhone','98765 43210');
  await page.click('#lsWaSave');
  assert.deepEqual(await page.evaluate(()=>window.toasts.at(-1)),['warning','Confirm that your friend agreed to WhatsApp messages.']);
  assert.equal(await page.evaluate(()=>window.calls.length),1);
  await page.click('#lsWaConsent');
  await page.click('#lsWaSave');
  await page.waitForFunction(()=>!document.getElementById('lsWaSend')?.disabled);
  assert.deepEqual(await page.evaluate(()=>window.calls[1][1]),{type:'contact',phone:'98765 43210',consent:true,currency:'INR'});
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/ending …3210/);

  // Sending asks in-app first and sends the server's amount, not a typed one.
  await page.click('#lsWaSend');
  await page.waitForSelector('.confirm-overlay .confirm-btn-yes',{visible:true});
  assert.match(await page.$eval('.confirm-box',el=>el.textContent),/Remind Anika that they owe you ₹500/);
  await page.click('.confirm-btn-yes');
  await page.waitForFunction(()=>window.calls.length===3);
  assert.deepEqual(await page.evaluate(()=>window.calls[2][1]),{type:'send',amount:500,kind:'reminder',currency:'INR'});
  await page.waitForFunction(()=>document.getElementById('lsWaSend')?.disabled);
  assert.deepEqual(await page.evaluate(()=>window.toasts.at(-1)),['success','WhatsApp reminder sent to Anika.']);
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/same friend 1 time per day[\s\S]*History · 1/);

  // I owe you: its own template and wording, and the signed amount goes back to the server.
  await page.evaluate(()=>closeModal());
  await page.click('button.ls-whatsapp[onclick="liveSplitOpenWhatsApp(2)"]');
  await page.waitForFunction(()=>/Ravi/.test(document.getElementById('waCloud')?.textContent||'')&&!document.getElementById('lsWaSend').disabled);
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/you owe ₹300[\s\S]*I owe you template[\s\S]*Approved[\s\S]*Lets them know you owe this amount/);
  await page.click('#lsWaSend');
  await page.waitForFunction(()=>document.querySelectorAll('.confirm-overlay').length===1&&/Tell Ravi that you owe them ₹300/.test(document.querySelector('.confirm-box').textContent));
  await page.click('.confirm-btn-yes');
  await page.waitForFunction(()=>window.calls.filter(c=>c[1]?.type==='send').length===2);
  assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)[1]),{type:'send',amount:-300,kind:'owe',currency:'INR'});
  await page.waitForFunction(()=>window.toasts.at(-1)?.[1]==='WhatsApp message sent to Ravi.');
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/₹300(\.00)? · I owe you/);

  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('#modalContent').scrollWidth<=innerWidth),'fits a 360px phone');
  if(process.env.LS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.LS_SCREENSHOTS,'ls-wa-360.png'),fullPage:true});
  assert.deepEqual(errors,[]);
});
