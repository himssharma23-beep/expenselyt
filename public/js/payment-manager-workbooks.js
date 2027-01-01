/* Payment manager: saved group bills where one person collects the money.
   The maths lives in payment-manager-workbook-model.js, shared with the server and the mobile app. */
(function(){
  const M=()=>paymentManagerWorkbookModel;
  let state=null;
  const esc=v=>escHtml(String(v??''));
  const cur=()=>state?.doc?.currency_code||window._currentUser?.currency_code||'INR';
  const money=(v,c)=>formatLiveSplitMoney(Number(v)||0,c||cur());
  const sym=()=>money(0).replace(/[\d.,\s]/g,'')||'';
  const apiCall=async(url,options)=>{const r=await api(url,options);if(!r?.success)throw Error(r?.error||'Could not load payment manager');return r;};
  const ICONS={
    back:'<path d="M15 18l-6-6 6-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',x:'<path d="M18 6L6 18M6 6l12 12"/>',check:'<path d="M20 6L9 17l-5-5"/>',
    users:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    receipt:'<path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2l-3 2-3-2-3 2-3-2-3 2-3-2z"/><path d="M8 9h8M8 13h5"/>',
    link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    send:'<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>',trash:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    undo:'<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
    wallet:'<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    alert:'<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',scale:'<path d="M12 3v18M5 7h14M5 7l-3 7a4 4 0 0 0 6 0L5 7zM19 7l-3 7a4 4 0 0 0 6 0l-3-7z"/>'
  };
  const svg=(n,s=16)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  const initials=n=>String(n||'').trim().split(/\s+/).map(w=>w[0]||'').join('').slice(0,2).toUpperCase()||'?';
  const fmtDay=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d||'');return m?new Date(+m[1],m[2]-1,+m[3]).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):(d||'');};
  const members=()=>state.doc.people;
  const name=key=>members().find(p=>p.key===key)?.name||key;
  // Bill rows left completely empty are ignored; a bill with an amount but no name is called "Bill N".
  const blank=e=>!String(e.title||'').trim()&&String(e.amount??'').trim()==='';
  const prune=doc=>({...doc,expenses:doc.expenses.filter(e=>!blank(e)).map((e,i)=>String(e.title||'').trim()?e:{...e,title:'Bill '+(i+1)})});
  const plan=()=>M().calculate(prune(state.doc));
  const changed=()=>!!state.record&&JSON.stringify({...prune(state.doc),checklist:null})!==JSON.stringify({...state.record.document,checklist:null});
  const dirty=()=>!state.record||changed();
  const STEPS=[['setup','Setup'],['shares','Shares'],['collect','Collect']];
  const MODES=[['equal','Equal'],['percent','%'],['parts','Parts'],['amount','Amounts'],['fraction','Fractions']];
  const MODE_HINT={percent:'%',parts:'Parts',amount:'Amount',fraction:'e.g. 1/4'};

  function friendly(p){
    const e=p.errors[0]||'';
    if(e.startsWith('Final shares'))return `Shares are ${money(Math.abs(p.difference))} ${p.difference>0?'short of':'over'} the total`;
    return ({
      'Add between 1 and 200 expenses.':'Add at least one bill with an amount',
      'Enter a positive amount for each expense.':'Enter an amount for every bill',
      'Choose who paid for each expense.':'Choose who paid each bill',
      'Select participants for each expense.':'Pick who shares each bill',
      'Choose between 2 and 50 members.':'Add at least one more person',
      'Choose a payment manager.':'Choose who collects the money'
    })[e]||e.replace(/\.$/,'');
  }
  function status(){
    if(!state.record)return ['New split','is-muted'];
    if(changed())return ['Unsaved changes','is-warn'];
    if(!state.record.posted)return ['Draft','is-muted'];
    return state.record.synced?['Synced to Live Split','is-good']:['Needs sync','is-warn'];
  }

  // ── modal ──
  const title=sub=>`<span class="pmx-mh"><span class="pmx-mh-ic">${svg('wallet',18)}</span><span class="pmx-mh-t"><b>Payment manager</b><small>${esc(sub)}</small></span></span>`;
  function paint(html,view,sub){
    const modal=document.getElementById('modalContent'),overlay=document.getElementById('modalOverlay');
    const open=modal?.classList.contains('pmx-modal')&&overlay?.style.display==='flex';
    const keep=open&&state.view===view?modal.querySelector('.modal-body')?.scrollTop||0:0;
    if(open){modal.querySelector('.modal-head h3').innerHTML=title(sub);modal.querySelector('.modal-body').innerHTML=html;if(typeof repairMojibakeInNode==='function')repairMojibakeInNode(modal);}
    else{window.__modalClassName='pmx-modal';window.__modalOverlayClassName='pmx-overlay';openModal(title(sub),html);}
    const body=document.querySelector('#modalContent .modal-body');if(body)body.scrollTop=keep;
    state.view=view;
  }

  // ── saved splits ──
  window.openPaymentWorkbooks=async()=>{
    try{
      const [saved,friends,banks,cards]=await Promise.all([apiCall('/api/live-split/payment-workbooks'),api('/api/live-split/friends'),api('/api/banks'),api('/api/cc/cards')]);
      state={saved:saved.workbooks,friends:friends?.friends||[],banks:banks?.accounts||[],cards:cards?.cards||[],doc:null,record:null,step:'setup',busy:false,roundStep:'10',view:''};
      list();
    }catch(e){toast(e.message,'error');}
  };
  function savedCard(w){
    const n=w.document.people.length,pc=n?Math.round(100*w.plan.paid_count/n):0,c=w.document.currency_code;
    const st=!w.posted?['Draft','is-muted']:w.synced?['Synced','is-good']:['Needs sync','is-warn'];
    return `<button type="button" class="pmx-card" onclick="pwOpen(${Number(w.id)})"><span class="pmx-av is-lg">${esc(initials(w.document.title))}</span><span class="pmx-card-main">
      <span class="pmx-card-top"><b>${esc(w.document.title)}</b><strong>${money(w.plan.total,c)}</strong></span>
      <span class="pmx-card-meta"><span>${esc(fmtDay(w.document.date))} · ${n} people</span><em class="pmx-pill ${st[1]}">${st[0]}</em></span>
      <span class="pmx-progress"><i style="width:${pc}%"></i></span>
      <span class="pmx-card-foot"><span>${w.plan.paid_count} of ${n} paid</span><span>${pc>=100?'All collected':money(w.plan.pending,c)+' to collect'}</span></span>
    </span></button>`;
  }
  function list(){
    const s=state.saved;
    const waiting=s.reduce((a,w)=>a+Math.max(0,w.document.people.length-w.plan.paid_count),0);
    const done=s.filter(w=>w.document.people.length&&w.plan.paid_count>=w.document.people.length).length;
    const empty=`<div class="pmx-empty"><span class="pmx-empty-ic">${svg('receipt',26)}</span><h4>No splits yet</h4>
      <p>Add the people and the bills. We work out each share, who pays the collector and who gets money back.</p>
      <ol class="pmx-how"><li><b>1</b>Add people &amp; bills</li><li><b>2</b>Check the shares</li><li><b>3</b>Tick off payments</li></ol>
      <button type="button" class="pmx-btn is-main" onclick="pwNew()">${svg('plus')} Create your first split</button></div>`;
    paint(`<div class="pmx pmx-index">
      ${s.length?`<div class="pmx-intro"><div class="pmx-stats"><div><b>${s.length}</b><span>Splits</span></div><div><b>${waiting}</b><span>Yet to pay</span></div><div><b>${done}</b><span>Fully collected</span></div></div><button type="button" class="pmx-btn is-main" onclick="pwNew()">${svg('plus')} New split</button></div>
      <div class="pmx-list">${s.map(savedCard).join('')}</div>`:empty}
    </div>`,'list','Group bills where one person collects the money');
  }
  const newBill=()=>({key:M().key(),title:'',amount:'',paid_by:state.doc.manager_key||members()[0]?.key||'',participants:members().map(p=>p.key),mode:'equal',values:{},payment_source:'none',payment_account_id:null});
  window.pwNew=()=>{
    state.doc=M().fresh(typeof todayLocal==='function'?todayLocal():new Date().toLocaleDateString('en-CA'),window._currentUser?.currency_code||'INR');
    state.doc.people[0].name=window._currentUser?.display_name||window._currentUser?.username||'You';
    state.doc.expenses.push(newBill());
    state.record=null;state.step='setup';render();
  };
  window.pwOpen=async id=>{
    try{const r=await apiCall('/api/live-split/payment-workbooks/'+id);state.record=r.workbook;state.doc=structuredClone(r.workbook.document);state.step=r.workbook.posted?'collect':'setup';render();}
    catch(e){toast(e.message,'error');}
  };
  window.pwList=async()=>{
    if(state.busy)return;
    if(state.doc&&dirty()&&(state.record||state.doc.title||state.doc.expenses.some(e=>!blank(e)))&&!await confirmDialog('Leave this split without saving your changes?'))return;
    try{state.saved=(await apiCall('/api/live-split/payment-workbooks')).workbooks;state.doc=null;state.record=null;list();}catch(e){toast(e.message,'error');}
  };

  // ── editing ──
  window.pwTab=step=>{state.step=step;render();};
  window.pwField=(field,value,repaint=false)=>{state.doc[field]=value;repaint?render():refresh();};
  window.pwAddFriend=id=>{
    const friend=state.friends.find(f=>Number(f.id)===Number(id));
    if(!friend||members().some(p=>Number(p.friend_id)===Number(id)))return;
    const key='friend:'+friend.id;members().push({key,friend_id:Number(friend.id),name:friend.name,post_to_live_split:true});
    state.doc.expenses.forEach(e=>{if(e.mode==='equal'&&!e.participants.includes(key))e.participants.push(key);});
    render();
  };
  window.pwGuest=()=>{
    const el=document.getElementById('pwGuestName'),n=el?.value.trim();if(!n)return;
    if(members().some(p=>p.name.toLowerCase()===n.toLowerCase()))return toast('Someone with this name is already in the split','error');
    const key='guest:'+M().key();members().push({key,name:n,post_to_live_split:false});
    state.doc.expenses.forEach(e=>{if(e.mode==='equal')e.participants.push(key);});
    render();setTimeout(()=>document.getElementById('pwGuestName')?.focus(),0);
  };
  window.pwMember=(key,field,value)=>{const p=members().find(p=>p.key===key);if(p)p[field]=value;refresh();};
  window.pwRemoveMember=key=>{
    state.doc.people=members().filter(p=>p.key!==key);
    state.doc.expenses.forEach(e=>{e.participants=e.participants.filter(k=>k!==key);if(e.values)delete e.values[key];if(e.paid_by===key){e.paid_by='';e.payment_source='none';e.payment_account_id=null;}});
    delete state.doc.overrides[key];delete state.doc.checklist[key];
    if(state.doc.manager_key===key)state.doc.manager_key=members()[0]?.key||'';
    render();
  };
  window.pwExpenseAdd=()=>{state.doc.expenses.push(newBill());render();setTimeout(()=>{const all=document.querySelectorAll('.pmx-bill-name');all[all.length-1]?.focus();},0);};
  window.pwExpense=(key,field,value,repaint=false)=>{
    const e=state.doc.expenses.find(e=>e.key===key);if(!e)return;e[field]=value;
    if(field==='paid_by'&&value!=='self'){e.payment_source='none';e.payment_account_id=null;}
    if(field==='payment_source')e.payment_account_id=null;
    if(field==='mode')defaults(e);
    repaint?render():refresh();
  };
  function defaults(e){
    const selected=members().filter(p=>e.participants.includes(p.key));e.values={};
    if(e.mode==='equal'||!selected.length)return;
    if(['parts','fraction'].includes(e.mode)){selected.forEach(p=>e.values[p.key]=e.mode==='parts'?'1':'1/'+selected.length);return;}
    let amounts;try{amounts=M().allocate(e.mode==='percent'?10000:M().money(e.amount||0),selected);}catch{return;}
    selected.forEach(p=>e.values[p.key]=String(amounts[p.key]/100));
  }
  window.pwParticipant=(key,person)=>{const e=state.doc.expenses.find(e=>e.key===key);e.participants=e.participants.includes(person)?e.participants.filter(k=>k!==person):[...e.participants,person];defaults(e);render();};
  window.pwAll=(key,on)=>{const e=state.doc.expenses.find(e=>e.key===key);e.participants=on?members().map(p=>p.key):[];defaults(e);render();};
  window.pwValue=(expense,key,value)=>{state.doc.expenses.find(e=>e.key===expense).values[key]=value;refresh();};
  window.pwExpenseRemove=key=>{state.doc.expenses=state.doc.expenses.filter(e=>e.key!==key);render();};
  window.pwOverride=(key,value)=>{state.doc.overrides[key]=value;refresh();};
  window.pwRoundStep=value=>{state.roundStep=value;render();};
  window.pwRound=()=>{
    try{
      const step=M().money(state.roundStep);if(!step)throw Error('Choose a rounding step.');
      const p=plan();if(p.errors.length&&!p.errors[0].startsWith('Final shares'))throw Error(friendly(p));
      for(const x of p.people)state.doc.overrides[x.key]=(Math.round(Math.round(x.share*100)/step)*step/100).toFixed(2);
      render();
    }catch(e){toast(e.message,'error');}
  };
  window.pwGive=()=>{const k=document.getElementById('pwGiveTo')?.value;try{state.doc.overrides=M().distribute(prune(state.doc),[k]);render();}catch(e){toast(e.message,'error');}};
  window.pwResetShares=()=>{state.doc.overrides={};render();};
  window.pwFinance=value=>{state.doc.finance.add_expense=value;refresh();};

  window.pwSave=async publish=>{
    if(state.busy)return;
    if(publish&&!plan().valid)return toast(friendly(plan()),'error');
    state.busy=true;render();
    try{
      const url='/api/live-split/payment-workbooks'+(state.record?'/'+state.record.id:'');
      const result=await apiCall(url,{method:state.record?'PUT':'POST',body:{revision:state.record?.revision,document:prune(state.doc),publish}});
      state.record=result.workbook;state.doc=structuredClone(result.workbook.document);
      if(publish){state.step='collect';if(typeof window.loadLiveSplit==='function')await window.loadLiveSplit();}
      toast(publish?'Saved and synced to Live Split':'Draft saved','success');
    }catch(e){toast(e.message,'error');}finally{state.busy=false;render();}
  };
  window.pwChecklist=async(key,paid,reset=false)=>{
    if(state.busy||!state.record||changed()||!plan().valid)return;
    if(reset&&!await confirmDialog('Mark everyone as pending again?'))return;
    state.busy=true;render();
    try{
      const r=await apiCall('/api/live-split/payment-workbooks/'+state.record.id+'/checklist',{method:'PATCH',body:{key,paid,reset,revision:state.record.revision}});
      state.record=r.workbook;state.doc.checklist={...r.workbook.document.checklist};
    }catch(e){toast(e.message,'error');}finally{state.busy=false;render();}
  };
  window.pwReminder=async how=>{
    const p=plan();if(!p.valid)return toast(friendly(p),'error');
    const d=state.doc,mgr=name(d.manager_key);
    const due=p.people.filter(x=>x.key!==d.manager_key&&!d.checklist[x.key]&&x.balance<0);
    const back=p.people.filter(x=>x.key!==d.manager_key&&x.balance>0);
    const lines=[`*${d.title||'Split'}* · ${fmtDay(d.date)}`,`Total ${money(p.total)} · collected by ${mgr}`,''];
    if(due.length){lines.push(`Please pay ${mgr}:`);due.forEach(x=>lines.push(`• ${x.name}: ${money(-x.balance)}`));}
    else lines.push('Everyone has paid. Thank you!');
    if(back.length){lines.push('',`${mgr} pays back:`);back.forEach(x=>lines.push(`• ${x.name}: ${money(x.balance)}`));}
    const text=lines.join('\n');
    if(how==='wa'){window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener');return;}
    try{await navigator.clipboard.writeText(text);toast('Reminder copied. Paste it in your group chat.','success');}catch{toast('Could not copy the reminder','error');}
  };

  // ── step 1: people and bills ──
  function personRow(p){
    const mgr=state.doc.manager_key===p.key,kind=p.key==='self'?'You':p.friend_id?'Friend':'Guest';
    return `<div class="pmx-person"><span class="pmx-av">${esc(initials(p.name))}</span><span class="pmx-pname"><b>${esc(p.name)}</b><small>${kind}${mgr?' · <em>Collects the money</em>':''}</small></span>${p.key==='self'?'':`<label class="pmx-ls" title="Add this person to Live Split when you sync"><span>Live Split</span><input type="checkbox" class="pmx-switch" ${p.post_to_live_split?'checked':''} onchange="pwMember('${p.key}','post_to_live_split',this.checked)"></label><button type="button" class="pmx-icon" aria-label="Remove ${esc(p.name)}" onclick="pwRemoveMember('${p.key}')">${svg('x',15)}</button>`}</div>`;
  }
  function billCard(e,i){
    const ppl=members(),chosen=ppl.filter(p=>e.participants.includes(p.key)),accounts=e.payment_source==='bank'?state.banks:state.cards,mode=e.mode||'equal';
    const opt=(v,n,on)=>`<option value="${esc(v)}" ${on?'selected':''}>${esc(n)}</option>`;
    return `<div class="pmx-bill">
      <div class="pmx-bill-top"><span class="pmx-bill-no">${i+1}</span><input class="fi pmx-bill-name" value="${esc(e.title)}" maxlength="160" placeholder="Bill name, e.g. Dinner" aria-label="Bill name" oninput="pwExpense('${e.key}','title',this.value)"><span class="pmx-amt"><i>${esc(sym())}</i><input class="fi" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(e.amount)}" placeholder="0.00" aria-label="Amount" oninput="pwExpense('${e.key}','amount',this.value)"></span><button type="button" class="pmx-icon" aria-label="Remove bill" onclick="pwExpenseRemove('${e.key}')">${svg('trash',15)}</button></div>
      <div class="pmx-grid2"><label class="pmx-f"><span>Paid by</span><select class="fi" onchange="pwExpense('${e.key}','paid_by',this.value,true)">${opt('','Choose',!e.paid_by)}${ppl.map(p=>opt(p.key,p.name,e.paid_by===p.key)).join('')}</select></label>
      <div class="pmx-f"><span>How to split</span><div class="pmx-seg" role="radiogroup">${MODES.map(([v,n])=>`<button type="button" role="radio" aria-checked="${mode===v}" class="${mode===v?'is-on':''}" onclick="pwExpense('${e.key}','mode','${v}',true)">${n}</button>`).join('')}</div></div></div>
      <div class="pmx-who"><span>Shared by <b>${chosen.length}</b> of ${ppl.length}</span><span class="pmx-links"><button type="button" onclick="pwAll('${e.key}',true)">Everyone</button><button type="button" onclick="pwAll('${e.key}',false)">Clear</button></span></div>
      <div class="pmx-chips">${ppl.map(p=>{const on=e.participants.includes(p.key);return `<button type="button" class="pmx-chip ${on?'is-on':''}" aria-pressed="${on}" onclick="pwParticipant('${e.key}','${p.key}')">${on?svg('check',12):''}<span>${esc(p.name)}</span><em data-pw-share="${e.key}|${p.key}"></em></button>`;}).join('')}</div>
      ${mode!=='equal'&&chosen.length?`<div class="pmx-values">${chosen.map(p=>`<label class="pmx-f"><span>${esc(p.name)}</span><input class="fi" ${mode==='fraction'?'':'type="number" min="0" step="any" inputmode="decimal"'} value="${esc(e.values?.[p.key]??'')}" placeholder="${MODE_HINT[mode]}" oninput="pwValue('${e.key}','${p.key}',this.value)"></label>`).join('')}</div>`:''}
      ${e.paid_by==='self'?`<div class="pmx-grid2"><label class="pmx-f"><span>You paid from</span><select class="fi" onchange="pwExpense('${e.key}','payment_source',this.value,true)">${[['none','Not recorded'],['bank','Bank account'],['card','Credit card']].map(([v,n])=>opt(v,n,e.payment_source===v)).join('')}</select></label>${e.payment_source!=='none'?`<label class="pmx-f"><span>Account</span><select class="fi" onchange="pwExpense('${e.key}','payment_account_id',this.value)">${opt('','Choose account',!e.payment_account_id)}${accounts.map(a=>opt(a.id,`${a.card_name||a.bank_name||''} ${a.account_name||a.last4||''}`.trim(),Number(e.payment_account_id)===Number(a.id))).join('')}</select></label>`:''}</div>`:''}
    </div>`;
  }
  function setup(){
    const d=state.doc,ppl=members();
    const friends=state.friends.filter(f=>!ppl.some(p=>Number(p.friend_id)===Number(f.id))&&Number(f.linked_user_id)!==Number(window._currentUser?.id));
    return `<section class="pmx-sec"><div class="pmx-grid2 is-title"><label class="pmx-f"><span>What is it for?</span><input class="fi" value="${esc(d.title)}" maxlength="120" placeholder="e.g. New year party" oninput="pwField('title',this.value)"></label><label class="pmx-f"><span>Date</span><input class="fi" type="date" value="${esc(d.date)}" onchange="pwField('date',this.value)"></label></div></section>
    <section class="pmx-sec"><div class="pmx-sh"><h4>${svg('users')} People <em>${ppl.length}</em></h4></div>
      <div class="pmx-people">${ppl.map(personRow).join('')}</div>
      <div class="pmx-add"><select class="fi" onchange="pwAddFriend(this.value)" ${friends.length?'':'disabled'} aria-label="Add a friend"><option value="">${friends.length?'+ Add a friend':'All your friends are added'}</option>${friends.map(f=>`<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
      <div class="pmx-inline"><input class="fi" id="pwGuestName" placeholder="Or add a guest by name" maxlength="120" onkeydown="if(event.key==='Enter'){event.preventDefault();pwGuest()}"><button type="button" class="pmx-btn" onclick="pwGuest()">Add</button></div></div>
      <label class="pmx-f pmx-collector"><span>Who collects the money?</span><select class="fi" onchange="pwField('manager_key',this.value,true)">${ppl.map(p=>`<option value="${esc(p.key)}" ${d.manager_key===p.key?'selected':''}>${esc(p.name)}${p.key==='self'?' (you)':''}</option>`).join('')}</select></label>
      <p class="pmx-hint">${svg('link',13)}<span>People with Live Split on get this split in their Live Split when you sync. Guests don't need the app.</span></p>
    </section>
    <section class="pmx-sec"><div class="pmx-sh"><h4>${svg('receipt')} Bills <em data-pw-total></em></h4></div>
      ${d.expenses.length?`<div class="pmx-bills">${d.expenses.map(billCard).join('')}</div>`:''}
      <button type="button" class="pmx-addbill" onclick="pwExpenseAdd()">${svg('plus')} Add ${d.expenses.length?'another':'a'} bill</button>
    </section>`;
  }

  // ── step 2: shares ──
  function shares(){
    const p=plan(),d=state.doc,mgr=name(d.manager_key);
    return `<div class="pmx-summary"><div><span>Total</span><b data-pw-total></b></div><div><span>People</span><b>${members().length}</b></div><div><span>Collects</span><b>${esc(mgr)}</b></div></div>
    <section class="pmx-sec is-flush"><div class="pmx-sh"><h4>${svg('scale')} Each person's share</h4>${Object.keys(d.overrides||{}).length?`<button type="button" class="pmx-link" onclick="pwResetShares()">${svg('undo',13)} Reset</button>`:''}</div>
      <div class="pmx-shead"><span>Person</span><span>Paid</span><span>Share</span><span>Balance</span></div>
      ${p.people.map(x=>{const edited=d.overrides?.[x.key]!=null&&String(d.overrides[x.key]).trim()!=='';return `<div class="pmx-srow"><span class="pmx-pcell"><span class="pmx-av is-sm">${esc(initials(x.name))}</span><b>${esc(x.name)}</b></span><span class="pmx-paid"><small>Paid </small>${money(x.paid)}</span><span class="pmx-share"><input class="fi ${edited?'is-edited':''}" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.overrides?.[x.key]??'')}" placeholder="${Number(x.base_share).toFixed(2)}" aria-label="${esc(x.name)} share" oninput="this.classList.toggle('is-edited',this.value.trim()!=='');pwOverride('${x.key}',this.value)"></span><span class="pmx-net" data-pw-balance="${x.key}"></span></div>`;}).join('')}
      <p class="pmx-hint is-pad">Type a different amount to change someone's share.</p>
    </section>
    <section class="pmx-sec"><div class="pmx-sh"><h4>Round the shares</h4></div>
      <div class="pmx-round"><div class="pmx-seg" role="radiogroup">${['1','5','10','50','100'].map(v=>`<button type="button" role="radio" aria-checked="${state.roundStep===v}" class="${state.roundStep===v?'is-on':''}" onclick="pwRoundStep('${v}')">${esc(sym())}${v}</button>`).join('')}</div><button type="button" class="pmx-btn" onclick="pwRound()">Round everyone</button></div>
      <div class="pmx-left" id="pwLeftover"></div>
    </section>
    <label class="pmx-toggle"><span><b>Add my share to my expenses</b><small data-pw-myshare></small></span><input type="checkbox" class="pmx-switch" ${d.finance.add_expense?'checked':''} onchange="pwFinance(this.checked)"></label>
    <section class="pmx-sec"><div class="pmx-sh"><h4>${svg('send')} Who pays whom</h4></div><div id="pwTransfers" class="pmx-transfers"></div>
      <p class="pmx-hint">Everyone pays their share to ${esc(mgr)}, who pays back anyone who paid a bill. Only people with Live Split on are posted.</p></section>`;
  }

  // ── step 3: collect ──
  function collect(){
    const p=plan(),d=state.doc,n=members().length,pc=n?Math.round(100*p.paid_count/n):0,locked=!state.record||changed()||!p.valid;
    const banner=!p.valid?`<div class="pmx-banner">${svg('alert',15)}<span>Fix the shares before you tick off payments.</span><button type="button" class="pmx-btn is-sm" onclick="pwTab('shares')">Go to shares</button></div>`
      :locked?`<div class="pmx-banner">${svg('alert',15)}<span>Save your changes to start ticking off payments.</span><button type="button" class="pmx-btn is-sm" onclick="pwSave(false)">Save now</button></div>`
      :state.record.posted&&!state.record.synced?`<div class="pmx-banner">${svg('alert',15)}<span>Your saved changes aren't in Live Split yet.</span></div>`:'';
    return `<div class="pmx-hero"><div class="pmx-hero-top"><div class="pmx-hero-amt"><span>Collected</span><b>${money(p.collected)}</b><small>of ${money(p.total)}</small></div><div class="pmx-ring" style="--p:${pc}"><b>${p.paid_count}/${n}</b><small>paid</small></div></div>
      <div class="pmx-hero-foot"><span>${p.pending>0?money(p.pending)+' still to collect':'Everyone has paid'}</span><span>Collected by ${esc(name(d.manager_key))}</span></div></div>
    ${banner}
    <div class="pmx-share-row"><button type="button" class="pmx-btn" onclick="pwReminder('copy')">${svg('copy',15)} Copy reminder</button><button type="button" class="pmx-btn" onclick="pwReminder('wa')">${svg('send',15)} Send on WhatsApp</button></div>
    <section class="pmx-sec is-flush"><div class="pmx-sh"><h4>Tap a name when they pay</h4></div>
      ${p.people.map(x=>{const paid=!!d.checklist[x.key],mgr=x.key===d.manager_key;
        const sub=[mgr?'Collects the money':'',x.paid>0?`Paid ${money(x.paid)} upfront · ${x.balance>0?'gets back '+money(x.balance):x.balance<0?'still owes '+money(-x.balance):'settled'}`:''].filter(Boolean).join(' · ');
        return `<button type="button" class="pmx-pay ${paid?'is-paid':''}" aria-pressed="${paid}" ${locked||state.busy?'disabled':''} onclick="pwChecklist('${x.key}',${!paid})"><span class="pmx-tick">${paid?svg('check',14):''}</span><span class="pmx-av">${esc(initials(x.name))}</span><span class="pmx-pname"><b>${esc(x.name)}</b><small>${sub}</small></span><span class="pmx-pay-amt"><b>${money(x.share)}</b><em class="pmx-pill ${paid?'is-good':'is-muted'}">${paid?'Paid':'Pending'}</em></span></button>`;}).join('')}
    </section>
    ${state.record&&p.paid_count?`<button type="button" class="pmx-link is-center" onclick="pwChecklist('',false,true)" ${locked?'disabled':''}>${svg('undo',13)} Mark everyone as pending</button>`:''}`;
  }

  // ── frame ──
  function footButtons(){
    const p=plan(),busy=state.busy,draft=dirty()?`<button type="button" class="pmx-btn" onclick="pwSave(false)" ${busy?'disabled':''}>${busy?'Saving…':'Save draft'}</button>`:'';
    let main;
    if(state.step==='setup')main=`<button type="button" class="pmx-btn is-main" onclick="pwTab('shares')">Next: shares ${svg('arrow',15)}</button>`;
    else if(dirty()||!state.record.posted||!state.record.synced)main=`<button type="button" class="pmx-btn is-main" onclick="pwSave(true)" ${busy||!p.valid?'disabled':''}>${busy?'Saving…':state.record?.posted?'Update Live Split':'Save & sync to Live Split'}</button>`;
    else main=`<button type="button" class="pmx-btn is-main" onclick="pwList()">${svg('check',15)} Done</button>`;
    return draft+main;
  }
  function render(){
    const at=STEPS.findIndex(s=>s[0]===state.step),st=status();
    paint(`<div class="pmx pmx-edit">
      <div class="pmx-bar"><button type="button" class="pmx-back" onclick="pwList()">${svg('back')} All splits</button><span class="pmx-pill ${st[1]}" id="pwStatus">${st[0]}</span></div>
      <nav class="pmx-steps" aria-label="Steps">${STEPS.map(([k,n],j)=>`<button type="button" class="${k===state.step?'is-on':''} ${j<at?'is-done':''}" aria-current="${k===state.step?'step':'false'}" onclick="pwTab('${k}')"><i>${j<at?svg('check',12):j+1}</i><span>${n}</span></button>`).join('')}</nav>
      <fieldset class="pmx-body" ${state.busy?'disabled':''}>${state.step==='setup'?setup():state.step==='shares'?shares():collect()}</fieldset>
      <footer class="pmx-foot"><div class="pmx-check" id="pwVerification" role="status"></div><div class="pmx-foot-btns" id="pwFootBtns"></div></footer>
    </div>`,(state.record?.id||'new')+':'+state.step,state.doc.title||(state.record?'Untitled split':'New split'));
    refresh();
  }
  function refresh(){
    if(!state?.doc)return;
    const p=plan(),d=state.doc;
    const v=document.getElementById('pwVerification');
    if(v){v.className='pmx-check '+(p.valid?'is-ok':'is-warn');v.innerHTML=p.valid?`${svg('check',14)}<span>Balanced · ${money(p.total)} between ${members().length} people</span>`:`${svg('alert',14)}<span>${esc(friendly(p))}</span>`;}
    document.querySelectorAll('[data-pw-total]').forEach(el=>el.textContent=money(p.total));
    document.querySelectorAll('[data-pw-balance]').forEach(el=>{const x=p.people.find(x=>x.key===el.dataset.pwBalance);if(!x){el.innerHTML='';return;}
      el.innerHTML=x.balance<0?`<em class="pmx-pill is-bad">Owes ${money(-x.balance)}</em>`:x.balance>0?`<em class="pmx-pill is-good">Gets ${money(x.balance)}</em>`:'<em class="pmx-pill is-muted">Settled</em>';});
    document.querySelectorAll('[data-pw-share]').forEach(el=>{const [ek,pk]=el.dataset.pwShare.split('|'),e=p.expenses.find(e=>e.key===ek),v=e?.shares?.[pk];el.textContent=v!=null&&e.amount>0?money(v):'';});
    const tr=document.getElementById('pwTransfers');
    if(tr)tr.innerHTML=!p.valid?'<p class="pmx-hint">Balance the shares to see who pays whom.</p>':!p.entries.length?'<p class="pmx-hint">No money needs to move.</p>':p.entries.map(e=>`<div class="pmx-tr"><span class="pmx-av is-sm">${esc(initials(name(e.from)))}</span><span class="pmx-tr-txt"><b>${esc(name(e.from))}</b>${svg('arrow',13)}<b>${esc(name(e.to))}</b><small>${e.kind==='collection'?'Their share':'Pays back a bill'}</small></span><strong>${money(e.amount)}</strong></div>`).join('');
    const left=document.getElementById('pwLeftover');
    if(left){const only=p.errors.length===1&&p.errors[0].startsWith('Final shares');
      left.innerHTML=only?`<span>${money(Math.abs(p.difference))} ${p.difference>0?'still to share':'too much'}. ${p.difference>0?'Add it to':'Take it from'}</span><select class="fi" id="pwGiveTo" aria-label="Person">${p.people.map(x=>`<option value="${esc(x.key)}" ${x.key===d.manager_key?'selected':''}>${esc(x.name)}</option>`).join('')}</select><button type="button" class="pmx-btn is-sm" onclick="pwGive()">Apply</button>`:'';}
    const mine=document.querySelector('[data-pw-myshare]');
    if(mine){const me=p.people.find(x=>x.key==='self');mine.textContent=me&&me.share>0?`Your share ${money(me.share)} is saved as your expense when you sync`:'You have no share in this split';}
    const st=status(),pill=document.getElementById('pwStatus');if(pill){pill.textContent=st[0];pill.className='pmx-pill '+st[1];}
    const btns=document.getElementById('pwFootBtns');if(btns)btns.innerHTML=footButtons();
  }
})();
