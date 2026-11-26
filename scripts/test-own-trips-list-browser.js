const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width: 1200, height: 1050 });
    await page.setRequestInterception(true);
    page.on('request', request => request.respond({
      contentType: 'text/html',
      body: '<main id="main" class="main"></main><div id="modal"></div>',
    }));
    await page.goto('https://own-trips.test/');
    for (const file of ['app.css', 'own-trips-list.css']) await page.addStyleTag({ path: path.join(__dirname, '../public/css', file) });
    await page.addScriptTag({ content: `
      const escHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      const fmtCur = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value);
      const normalizeInputDate = value => String(value || '').slice(0,10);
      const todayStr = () => '2026-10-30';
      const isTripSettlementExpense = item => item.split_mode === 'settlement';
      let _selectedTripId=null, _tripDetail=null, _tripsFiltered=[], tripsPage=1, TRIPS_PAGE_SIZE=8;
      const _currentUser={currency_code:'INR'}, _currentUserId=10;
      const names=['Amsterdam Netherlands','Phu Quoc','Phuket Vietnam','South Korea','Goa 2027','Kerela 2027','Singapore 2026'];
      const starts=['2027-03-26','2027-03-25','2027-03-23','2027-03-19','2027-01-22','2027-01-21','2026-11-20'];
      let _trips=names.map((name,i)=>({id:i+1,name,destination:name,start_date:starts[i],end_date:i===0?'2027-03-30':i===3?'2027-03-28':i===5?'2027-01-26':i===6?'2026-11-24':null,status:'upcoming',category:i===0||i===2||i===6?'Office Trip':i===3?'':'Family Trip',total_expenditure:[198001,364000,135000,0,250000,304660,121981.58][i],members:[{member_name:'Priya'},{member_name:'Amit'}],member_share_totals:[{member_name:'Priya',share_total:1000}],isOwner:true,packing_summary:i===6?{item_count:4,total_checks:8,remaining:4,percent:50,ready_members:0,member_count:2}:{item_count:0,total_checks:0,remaining:0,percent:0}}));
      _trips.push(...Array.from({length:15},(_,i)=>({id:8+i,name:'Past trip '+i,destination:'Past trip '+i,start_date:'2025-05-01',status:i===14?'cancelled':'completed',total_expenditure:100,members:[],isOwner:i!==0,userPermission:i===0?'view':'owner',packing_summary:{item_count:0,total_checks:0}})));
      let opened=null, packingOpened=null, tileEditor=null;
      const selectOwnTripTab=tab=>{packingOpened=tab;};
      const openTripDetail=async id=>{opened=id;_selectedTripId=id;return _trips.find(trip=>trip.id===id);};
      const showTripExpenseModal=async()=>{tileEditor='expense';};
      const ownTripPayment=async(index=null)=>{tileEditor=index===null?'payment':'suggested settlement';};
      const tripDetailModel=trip=>({transfers:trip.id===9?[{from:'Priya',to:'Amit',amount:100}]:[]});
      const showTripExcelImport=()=>{}, downloadTripsPdf=()=>{}, showTripShareModal=()=>{}, showTripItineraryModal=()=>{}, downloadTripPdfById=()=>{}, showTripSettlementModal=()=>{}, tripDelete=()=>{};
      const todayISO=todayStr;
      let tripsResponse = null;
      const api=async url=>url==='/api/trips'?tripsResponse:({trip:_trips.find(t=>String(t.id)===url.split('/').pop())});
      const openModal=(title,html)=>{document.getElementById('modal').innerHTML='<h2>'+title+'</h2>'+html;};
    ` });
    const source = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
    await page.addScriptTag({ content: source.slice(source.indexOf('let tripsFilters ='), source.indexOf('function handleTripRowAction(')) });
    await page.addScriptTag({ content: source.slice(source.indexOf('function canEditTripExpensesByStatus('), source.indexOf('function toggleTripItineraryCollapse(', source.indexOf('function canEditTripExpensesByStatus('))) });
    await page.addScriptTag({ content: source.slice(source.indexOf('let _tripModalExistingMembers ='), source.indexOf('async function saveTripModal(')) });
    await page.addScriptTag({ path: path.join(__dirname, '../public/js/own-trips-list.js') });
    await page.evaluate(() => renderTripList());
    assert.equal(await page.$eval('.own-trips-page', n => Math.round(n.getBoundingClientRect().width)), 960);
    assert.ok(await page.$eval('.own-trips-table tbody tr', n => n.getBoundingClientRect().height <= 68), 'Trip rows should stay compact');
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 7);
    assert.equal(await page.$eval('.own-count', n => n.textContent), '22 trips');
    assert.equal(await page.$eval('.own-countdown b', n => n.textContent), '21');
    assert.equal(await page.$eval('.own-attention .own-summary-value', n => n.textContent), '6');
    await page.click('#ownNextTileToggle');
    assert.equal(await page.$('.own-next'), null);
    assert.equal(await page.$eval('#ownNextTileToggle', n => n.textContent), 'Show next trip');
    assert.equal(await page.$eval('#ownNextTileToggle', n => n === document.activeElement), true);
    assert.equal(await page.$$eval('.own-summary-card', nodes => nodes.length), 2);
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 7);
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval('.own-countdown b', n => n.textContent), '21');
    await page.select('#ownPinnedTrip', '2');
    assert.equal(await page.$eval('.own-next-main strong', n => n.textContent), 'Phu Quoc');
    await page.evaluate(() => setTripsFilter('search', 'Singapore'));
    assert.equal(await page.$eval('.own-next-main strong', n => n.textContent), 'Phu Quoc');
    for (const [label, tab, editor] of [
      ['Add expense', 'expenses', 'expense'],
      ['Packing items', 'packing', null],
      ['Record payment', 'payments', 'payment'],
      ['Record settlement', 'settlement', 'payment'],
    ]) {
      await page.evaluate(() => { tileEditor = null; });
      await page.click(`.own-tile-actions button[aria-label="${label}"]`);
      assert.deepEqual(await page.evaluate(() => [opened, packingOpened, tileEditor]), [2, tab, editor]);
    }
    await page.select('#ownPinnedTrip', '8');
    assert.deepEqual(await page.$$eval('.own-tile-actions button', nodes => nodes.map(n => n.getAttribute('aria-label'))), ['Packing items', 'View settlement']);
    await page.select('#ownPinnedTrip', '9');
    await page.click('.own-tile-actions button[aria-label="Add expense"]');
    assert.deepEqual(await page.evaluate(() => [opened, packingOpened, tileEditor]), [9, 'expenses', 'expense']);
    await page.click('.own-tile-actions button[aria-label="Record settlement"]');
    assert.deepEqual(await page.evaluate(() => [opened, packingOpened, tileEditor]), [9, 'settlement', 'suggested settlement']);
    await page.select('#ownPinnedTrip', '');
    await page.evaluate(() => resetOwnTripsFilters());
    assert.equal(await page.$eval('.own-next-main strong', n => n.textContent), 'Singapore 2026');
    assert.equal(await page.$eval('.own-toolbar-fields #ownTripsMember', n => n.value), 'all');
    assert.deepEqual(await page.$$eval('#ownTripsMember option', nodes => nodes.map(n => n.textContent)), ['All users', 'Amit', 'Priya']);
    assert.match(await page.$eval('.own-member-count', n => n.textContent), /2 members/);
    await page.select('#ownTripsMember', 'Priya');
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 7);
    assert.match(await page.$eval('.own-trips-table th.own-spend', n => n.textContent), /USER SHARE/);
    assert.match(await page.$eval('.own-trips-table td.own-spend', n => n.textContent), /1,000/);
    await page.evaluate(() => resetOwnTripsFilters());
    assert.match(await page.$eval('.own-table-footer', n => n.textContent), /Showing 7 of 22/);
    await page.click('.own-more');
    await page.waitForSelector('#tripRowFloatingMenu',{visible:true});
    assert.match(await page.$eval('#tripRowFloatingMenu', n => n.textContent), /Duplicate/);
    await page.screenshot({ path: path.join(os.tmpdir(), 'own-trips-list-desktop.png'), fullPage: true });
    await page.keyboard.press('Escape');
    assert.equal(await page.$('#tripRowFloatingMenu'), null);
    await page.click('.own-table-footer button');
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 14);
    await page.evaluate(() => setTripsFilter('status','upcoming'));
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 7);
    await page.type('#tripsSearchInput', 'Singapore');
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 1);
    assert.equal(await page.$eval('#tripsSearchInput', n=>n === document.activeElement), true);
    assert.match(await page.$eval('.own-packing-progress', n => n.textContent), /50% packed/);
    await page.click('.own-packing-progress');
    assert.equal(await page.evaluate(()=>opened),7);
    assert.equal(await page.evaluate(()=>packingOpened),'packing');
    await page.evaluate(()=>resetOwnTripsFilters());
    await page.select('#ownTripsSort','earliest');
    assert.match(await page.$eval('.own-trip-name',n=>n.textContent),/Past trip/);
    await page.evaluate(()=>resetOwnTripsFilters());
    await page.click('.own-attention');
    assert.equal(await page.$$('.own-trips-table tbody tr').then(n => n.length), 6);
    assert.equal(await page.$eval('#ownTripsPacking',n=>n.value),'missing');
    await page.evaluate(()=>resetOwnTripsFilters());
    await page.click('.own-more');
    await page.$$eval('#tripRowFloatingMenu button', nodes=>nodes.find(n=>n.textContent==='Duplicate').click());
    await page.waitForSelector('#tripDestination');
    assert.equal(await page.$eval('#tripDestination',n=>n.value),'Amsterdam Netherlands (copy)');
    assert.match(await page.$eval('#modal .btn-p',n=>n.getAttribute('onclick')),/saveTripModal\(null\)/);
    await page.evaluate(()=>{document.getElementById('modal').innerHTML='';});
    await page.evaluate(()=>setTripsFilter('search','nothing matches'));
    assert.match(await page.$eval('.own-empty',n=>n.textContent),/No trips match/);
    await page.evaluate(()=>resetOwnTripsFilters());
    await page.evaluate(()=>setTripsFilter('status','completed'));
    await page.click('.own-more');
    assert.doesNotMatch(await page.$eval('#tripRowFloatingMenu',n=>n.textContent),/Delete|Duplicate|Edit trip/);
    await page.keyboard.press('Escape');
    await page.evaluate(()=>resetOwnTripsFilters());
    for (const width of [320, 390]) {
      await page.setViewport({width,height:844});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Narrow layout must fit the screen');
    }
    await page.screenshot({path:path.join(os.tmpdir(),'own-trips-list-narrow.png'),fullPage:true});
    await page.evaluate(async()=>{tripsResponse={error:'Trip query failed'};await loadTrips();});
    assert.match(await page.$eval('.own-load-warning',n=>n.textContent),/previously loaded/);
    assert.equal(await page.$eval('.own-count',n=>n.textContent),'22 trips');
    assert.equal(await page.evaluate(()=>_trips.length),22);
    await page.evaluate(async()=>{_trips=[];await loadTrips();});
    assert.match(await page.$eval('[role=alert]',n=>n.textContent),/Could not load your trips/);
    assert.equal(await page.$('.own-count'),null);
    assert.equal(await page.$('.own-summary'),null);
    await page.evaluate(async()=>{tripsResponse={trips:[{id:1,name:'Existing saved trip',destination:'Existing saved trip',status:'upcoming',start_date:'2027-01-01',isOwner:true,members:[]}]};await loadTrips();});
    assert.equal(await page.$eval('.own-count',n=>n.textContent),'1 trip');
    assert.match(await page.$eval('.own-trip-name',n=>n.textContent),/Existing saved trip/);
    assert.equal(await page.$('[role=alert]'),null);
    await page.select('#ownPinnedTrip', '1');
    await page.click('#ownNextTileToggle');
    await page.reload();
    await page.addScriptTag({ path: path.join(__dirname, '../public/js/own-trips-list.js') });
    assert.equal(await page.evaluate(() => ownTripsShowNextTile), false);
    assert.equal(await page.evaluate(() => ownTripsPinnedTripId), '1');
    assert.deepEqual(errors,[]);
    console.log('Own Trips browser checks passed: trip tile preferences and shortcuts, summary data, filters, menus, and responsive layout.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
