// Run with node --test tests/society-dashboard-ui.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');

test('society dashboard uses real entry forms and fits phone and desktop widths', async t => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setOfflineMode(true);
  await page.setContent('<div id="main"></div><div id="modalOverlay" style="display:none"><div id="modalContent"></div></div>');
  const asset = file => path.resolve(__dirname, '../public', file);
  for (const name of ['app', 'society-forms', 'societies']) await page.addStyleTag({ path: asset('css/' + name + '.css') });
  for (const name of ['utils', 'society-forms', 'society-reminders', 'whatsapp-inbox', 'app']) await page.addScriptTag({ path: asset('js/' + name + '.js') });
  await page.evaluate(() => {
    const members = [
      { id: 1, member_name: 'Member A', selected_month_amount: 700 },
      { id: 2, member_name: 'Member B', selected_month_pending: 500, unit_label: '21', phone_number: '9000000001' },
      { id: 3, member_name: 'Member C', selected_month_pending: 0 },
    ];
    _societyMonth = '2026-12';
    _selectedSocietyId = 1;
    _societiesList = [{ id: 1, name: 'Test Society', bank_details: { bank_name: 'Main bank' } }];
    _societyDetail = {
      society: _societiesList[0], members,
      payment_status: { paid_members: members.slice(0, 1), pending_members: members.slice(1) },
      totals: { member_count: 3, selected_month_collected: 700 },
      matrix_months: ['2026-12'],
      functions: [{ id: 1, function_name: 'Festival', function_date: '2026-12-27', bank_accounts: ['Festival bank'] }],
    };
    renderSocietiesPage();
  });
  await page.evaluate(() => {
    window.open = url => { window.openedChat = url; };
    const history = [];
    window.api = async (path, options) => {
      if (path === '/api/societies/1/whatsapp-cloud?month=2026-12') {
        if (!window.checkedSetup) {
          window.checkedSetup=true;
          return {success:true,enabled:false,setup:['Add society ID 1 to WHATSAPP_SOCIETY_IDS.']};
        }
        window.cloudAction = options?.body || null;
        return { success:true, enabled:true, history:[], day:0, receipts:false, queued:1,
          templateStatus:{
            reminder:{name:'society_maintenance_reminder',language:'en',status:'APPROVED',label:'Approved',approved:true,tone:'ready',reason:''},
            receipt:{name:'society_payment_received',language:'en',status:'PENDING',label:'In review',approved:false,tone:'review',reason:''},
          }, members:[
          {id:2, name:'Member B', unit:'21', kind:'reminder', consent:true, suffix:'0001',amount:500},
          {id:3, name:'Member C', unit:'22', kind:'reminder', consent:false, suffix:'0002',amount:800},
          {id:4, name:'Member D', unit:'23', kind:'receipt', consent:true, suffix:'0003',amount:750},
        ] };
      }
      if (path === '/api/societies/1/whatsapp-history?month=2026-12') {
        if (options.body) history.unshift({ ...options.body, member_name: 'Member B', confirmed_at: new Date() });
        return {success:true, history:history.slice()};
      }
      window.savedPhone = { path, body: options.body };
      return { success: true };
    };
    societyReminderDialog();
  });
  assert.equal(await page.$$eval('.wa-entry', rows => rows.length), 2);
  assert.equal(await page.$eval('#waCount', el => el.textContent), '· 1 ticked');
  await page.click('#waMode');
  assert.match(await page.$eval('#waCloud',el=>el.textContent),/society ID 1 to WHATSAPP_SOCIETY_IDS/);
  await page.click('#waCloud button');
  await page.waitForSelector('#wcBulk',{visible:true,timeout:2000});
  assert.equal(await page.$eval('#wcBulk',el=>el.textContent),'Remind all eligible (1)');
  assert.equal(await page.$eval('[data-send="1"]',el=>el.disabled),true);
  assert.deepEqual(await page.$$eval('.wc-template',els=>els.map(e=>e.dataset.tone)),['ready','review']);
  assert.equal(await page.$eval('[data-send="0"]',el=>el.disabled),false);
  assert.equal(await page.$eval('[data-send="2"]',el=>el.disabled),true,'in-review receipt template blocks sending');
  const rowText = i => page.$eval(`[data-send="${i}"]`, el => el.closest('.wc-row').textContent);
  assert.match(await rowText(1), /Record consent to enable sending/);
  assert.match(await rowText(2), /Waiting for Meta to approve/);
  assert.doesNotMatch(await rowText(0), /Waiting for Meta|Record consent to enable/);
  // In-app dialogs only. A native confirm() would fail here.
  page.on('dialog', dialog => { dialog.dismiss(); assert.fail('native dialog: ' + dialog.message()); });
  await page.click('[data-consent="1"]');
  await page.waitForSelector('.confirm-overlay .confirm-btn-yes', {visible:true, timeout:2000});
  assert.match(await page.$eval('.confirm-box', el => el.textContent), /Record WhatsApp consent[\s\S]*Member C[\s\S]*…0002/);
  assert.equal(await page.evaluate(() => document.activeElement.className), 'confirm-btn-yes');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.confirm-overlay'), {timeout:2000});
  assert.equal(await page.evaluate(() => window.cloudAction), null, 'cancelled consent sends nothing');
  await page.click('#wcBulk');
  await page.waitForSelector('.confirm-overlay .confirm-btn-yes', {visible:true, timeout:2000});
  assert.match(await page.$eval('.confirm-box', el => el.textContent), /Send reminders now\?[\s\S]*1 approved reminder /);
  await page.click('.confirm-btn-yes');
  await page.waitForFunction(() => window.cloudAction, {timeout:2000});
  assert.deepEqual(await page.evaluate(()=>window.cloudAction),{type:'bulk',ids:[2]});
  await page.waitForFunction(() => !document.querySelector('.confirm-overlay'), {timeout:2000});
  await page.click('#waMode');
  await page.click('#waClear');
  assert.equal(await page.$eval('#waNext', el => el.disabled), true);
  await page.click('#waAll');
  await page.$eval('#waMessage', input => {
    input.value = 'Hi {name}, {amount} for {month} at ';
    input.setSelectionRange(input.value.length, input.value.length);
  });
  await page.click('[data-insert="{unit}"]');
  const preview = await page.$eval('#waPreview', el => el.textContent);
  assert.match(preview, /Hi Member, .*500 for December 2026 at 21/);
  await page.click('#waNext');
  const chat = new URL(await page.evaluate(() => window.openedChat));
  assert.equal(chat.pathname, '/919000000001');
  assert.equal(chat.searchParams.get('text'), preview);
  assert.equal(await page.$eval('#waSent', el => el.textContent), 'Sent 0 of 1');
  await page.click('#waNext');
  assert.equal(await page.$eval('#waPercent', el => el.textContent), '100%');
  await page.evaluate(() => { closeModal(); societyReminderDialog(); });
  assert.equal(await page.$eval('.wa-send', el => el.textContent), 'Resend');
  await page.click('.wa-send');
  assert.match(await page.$eval('#waSummary', el => el.textContent), /1 sent to 1/);
  await page.click('.wa-send');
  assert.match(await page.$eval('#waSummary', el => el.textContent), /2 sent to 1/);
  assert.equal(await page.$eval('#waSent', el => el.textContent), 'Sent 1 of 1');
  await page.click('.wa-missing');
  await page.type('.wa-edit input', '9000000002');
  await page.click('.wa-edit button');
  assert.deepEqual(await page.evaluate(() => window.savedPhone), {
    path: '/api/societies/1/members/3', body: { phone_numbers: ['919000000002'] },
  });
  assert.equal(await page.$eval('#waCount', el => el.textContent), '· 1 ticked');
  await page.click('#waReset');
  assert.match(await page.$eval('#waMessage', el => el.value), /Test Society/);
  await page.click('.sf-reminders .btn-g');
  await page.click('.sc-overview .sc-toggle button:last-child');
  assert.equal(await page.$$eval('.sc-person', rows => rows.length), 1);
  await page.evaluate(() => {
    window.currentMonthStr = () => '2026-12';
    _societyDetail.society.start_month = '2026-07';
    _societyDetail.members[1].contributions_by_month = { '2026-07': 300, '2026-11': 500, '2026-12': 0 };
    _societyDetail.contributions = [{ member_id: 2, month_key: '2026-11', amount: 500, notes: 'November receipt' }];
  });
  await page.click('.sc-person');
  const summary = () => page.$eval('.sf-history', el => el.textContent);
  assert.match(await summary(), /2 of 5 months recorded/);
  assert.match(await summary(), /November 2026\s+Yes · .*500/);
  assert.match(await summary(), /October 2026\s+No/);
  await page.click('.sf-history button');
  assert.match(await summary(), /July 2026/);
  await page.type('#societyContributionNotes', 'Draft');
  const changeMonth = value => page.$eval('#societyContributionMonth', (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }, value);
  await changeMonth('2026-11');
  assert.match(await summary(), /Already recorded .*500/);
  assert.equal(await page.$eval('#societyContributionNotes', el => el.value), 'November receipt');
  await changeMonth('2026-12');
  assert.equal(await page.$eval('#societyContributionNotes', el => el.value), 'Draft');
  assert.match(await page.$eval('#modalContent h3', el => el.textContent), /Member B/);
  await page.evaluate(() => { closeModal(); setSocietyTab('members'); });
  await page.type('.sc-toolbar input', 'Member A');
  assert.equal(await page.$eval('.sc-toolbar input', el => el.value), 'Member A');
  await page.evaluate(() => setSocietyTab('functions'));
  await page.click('.scf-card-actions button[onclick*="Contributor"]');
  assert.equal(await page.$eval('#functionEntryBank option:last-child', el => el.value), 'Festival bank');
  await page.click('.sf-banks button:first-child');
  assert.equal(await page.$eval('#functionEntryBank', el => el.value), 'Festival bank');
  await page.click('.sf-segment button:last-child');
  assert.equal(await page.$eval('#societyFunctionContributorType', el => el.value), 'outside');
  await page.click('.sf-presets button:first-child');
  assert.equal(await page.$eval('#societyFunctionContributorAmount', el => el.value), '500');
  await page.evaluate(() => { closeModal(); showSocietyFunctionModal(1); });
  await page.type('#functionBanks .sf-draft input', 'Cash');
  await page.keyboard.press('Enter');
  await page.click('.sf-segment button:nth-child(3)');
  assert.equal(await page.$eval('#sfStatus', el => el.textContent), 'Completed');
  const banks = await page.$$eval('#functionBanks input[type=hidden]', rows => rows.map(row => row.value));
  assert.deepEqual(banks, ['Festival bank', 'Cash']);
  await page.evaluate(() => { closeModal(); showSocietyModal(1); });
  await page.type('#societyLocation', 'Mohali');
  await page.click('.sf-tabs button:nth-child(2)');
  await page.type('#societyAccountNumber', '00123');
  await page.click('.sf-tabs button:first-child');
  assert.equal(await page.$eval('#societyLocation', el => el.value), 'Mohali');
  assert.equal(await page.$eval('#societyAccountNumber', el => el.value), '00123');
  await page.evaluate(() => { closeModal(); showSocietyElectionModal(); });
  await page.click('.sf-candidate');
  await page.type('#sfCandidateQuery', 'Member B');
  assert.equal(await page.$$eval('.sf-candidate:not([hidden])', rows => rows.length), 1);
  assert.equal(await page.$$eval('.society-election-candidate:checked', rows => rows.length), 1);
  await page.evaluate(() => { closeModal(); showSocietyCustomPdfModal(); });
  await page.click('[data-period="none"]');
  assert.equal(await page.$eval('#sfMonthCount', el => el.textContent), '0 of 1');
  await page.click('[data-period="all"]');
  await page.click('.sf-segment button[value="matrix"]');
  const options = await page.evaluate(() => {
    let selection;
    downloadSocietyCustomPdf = data => { selection = data; };
    downloadSocietyCustomPdfFromModal();
    return selection;
  });
  assert.equal(options.expense_scope, 'selected');
  assert.deepEqual(options.expense_months, ['2026-12']);
  await page.evaluate(() => closeModal());
  await page.evaluate(() => {
    _societyMemberSearch = '';
    _societyDetail.society.name = 'Raman Enclave – Mohali';
    Object.assign(_societyDetail.members[1], { member_name: 'Long member name for layout testing', selected_month_status: 'pending', unit_label: '1 FF' });
  });
  for (const width of [360, 768, 900, 1280]) {
    await page.setViewport({ width, height: 900 });
    assert.equal(await page.$eval('.sc-page', el => {
      const standard = document.createElement('div');
      standard.className = 'tab-content';
      el.after(standard);
      const delta = el.offsetWidth - standard.offsetWidth;
      standard.remove();
      return delta;
    }), 0);
    const menu = await page.$eval('.sc-controls .sc-tools', tools => {
      tools.open = true;
      const panel = tools.querySelector('div');
      const icons = [...panel.querySelectorAll('button svg path')];
      const result = {
        unique: new Set(icons.map(icon => icon.getAttribute('d'))).size,
        fits: panel.scrollWidth <= panel.clientWidth && panel.getBoundingClientRect().right <= innerWidth &&
          icons.every(icon => icon.getTotalLength() > 0),
      };
      tools.open = false;
      return result;
    });
    assert.deepEqual(menu, { unique: 15, fits: true });
    for (const tab of ['overview', 'members', 'matrix', 'requests', 'elections', 'functions', 'expenses', 'balances', 'report']) {
      await page.evaluate(key => setSocietyTab(key), tab);
      if (tab === 'members') {
        const layout = await page.evaluate(() => {
          const box = sel => document.querySelector(sel).getBoundingClientRect();
          const actions = document.querySelector('.sc-member-actions:has([aria-label="Open Society Portal"])');
          const wrap = actions.closest('.table-wrap');
          return {
            header: Math.abs(box('.sc-controls').y - box('.sc-identity').y),
            overflow: wrap.scrollWidth - wrap.clientWidth,
            rows: new Set([...actions.children].map(el => Math.round(el.getBoundingClientRect().y))).size,
            buttons: actions.children.length,
          };
        });
        assert.equal(layout.buttons, 5);
        assert.equal(layout.overflow, 0);
        assert.equal(layout.rows, 1);
        if (width >= 900) assert.ok(layout.header < 25);
      }
      const overflow = await page.$eval('.sc-panel', panel => panel.scrollWidth - panel.offsetWidth);
      assert.ok(overflow <= 1, tab + ' overflows at ' + width);
    }
  }
  assert.deepEqual(errors, []);
});
