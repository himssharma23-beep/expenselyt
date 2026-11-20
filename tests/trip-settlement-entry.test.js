const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const mobileRoot = path.resolve(__dirname, '../../ExpenseManager_mobile');
const parser = require(path.join(mobileRoot, 'node_modules/@babel/parser'));

function functionsFrom(file) {
  const source = fs.readFileSync(file, 'utf8'), functions = {};
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration') functions[node.id.name] = source.slice(node.start, node.end);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(parser.parse(source, { sourceType: 'unambiguous', plugins: ['jsx'] }));
  return functions;
}

for (const platform of ['web', 'mobile']) {
  const functions = functionsFrom(platform === 'web'
    ? path.resolve(__dirname, '../public/js/app.js')
    : path.join(mobileRoot, 'src/screens/TripsScreen.js'));
  for (const scenario of [
    { name: 'review new Settlement expense', review: true, editing: false, type: '  Settlement ', details: 'Settlement' },
    { name: 'review existing Settlement expense', review: true, editing: true, type: '  Settlement ', details: 'Settlement' },
    { name: 'select settlement with blank expense fields', review: false, editing: false, type: '', details: '' },
    { name: 'select settlement with existing expense fields', review: false, editing: true, type: 'Travel', details: 'Taxi' },
  ]) test(`${platform}: ${scenario.name}`, async () => {
    const { review, editing, type, details } = scenario;
    const payloads = [], notices = [];
    const members = [{ id: 10, member_name: 'Deepak' }, { id: 20, member_name: 'Himanshu' }];
    const context = vm.createContext({
      console, Set, Number, parseFloat, parseInt,
      computeShares: () => { throw Error('Payment must not calculate expense shares'); },
    });
    const persist = async (url, options) => { payloads.push({ url, body: options.body || options }); return { success: true }; };
    if (platform === 'web') {
      const fields = Object.fromEntries(Object.entries({ tripExpenseType: type, tripExpenseAmount: '1255', tripExpenseOrigAmount: '1255', tripExpensePrice: '1255', tripExpenseQty: '1', tripExpenseDetails: details, tripExpenseDate: '2026-11-13', tripExpenseOrigCurrency: 'INR', tripExpenseSave: '', tripExpenseTypeRow: '', tripExpenseDetailsRow: '', tripSettlementDetailsRow: '' }).map(([key, value]) => [key, { value, style: {} }]));
      Object.assign(context, {
        document: { getElementById: key => fields[key] || null, querySelectorAll: () => [] },
        _selectedTripId: 1, _tripDetail: { members }, _tripExpIsSettlement: false,
        _tripExpPaidBy: 'm10', _tripExpSel: new Set(['m20', 'm10', 'm30']), _tripExpMode: 'equal',
        _memberKey: m => 'm' + m.id, _currentUser: { currency_code: 'INR' },
        _tripSelectedPeople: () => [...context._tripExpSel].map(key => ({ key, name: 'Himanshu' })),
        tripRefreshSelectionChips: () => {}, tripExpenseToggleLedgerFields: () => {}, tripUpdateSplitInputs: () => {},
        getTripExpenseEffectiveRate: () => 1, api: persist, closeModal: () => {}, openTripDetail: async () => {},
        toast: message => notices.push(message),
      });
      vm.runInContext(functions.tripExpenseSetEntryKind, context);
      vm.runInContext(functions.saveTripExpenseModal, context);
      if (review) await context.saveTripExpenseModal(editing ? 99 : null);
      else context.tripExpenseSetEntryKind('settlement');
      assert.equal(payloads.length, 0);
      assert.equal(context._tripExpIsSettlement, true);
      assert.deepEqual([...context._tripExpSel], ['m20']);
      assert.equal(fields.tripExpenseSave.textContent, 'Save payment');
      assert.equal(fields.tripExpenseAmount.value, '1255');
      assert.equal(fields.tripExpenseTypeRow.style.display, 'none');
      assert.equal(fields.tripExpenseDetailsRow.style.display, 'none');
      assert.equal(fields.tripSettlementDetailsRow.style.display, '');
      if (!review && !editing) {
        const date = fields.tripExpenseDate.value;
        fields.tripExpenseDate.value = '';
        await context.saveTripExpenseModal();
        assert.deepEqual(notices, ['Date is required']);
        assert.equal(payloads.length, 0);
        notices.length = 0;
        fields.tripExpenseDate.value = date;
      }
      await context.saveTripExpenseModal(editing ? 99 : null);
    } else {
      Object.assign(context, {
        selectedTrip: { id: 1 }, expenseModal: { id: editing ? 99 : null, expense_type: type, amount: '1255', details, expense_date: '2026-11-13' },
        isSettlementEntry: false, selectedMembers: ['m20', 'm10', 'm30'], paidBy: 'm10', editorTripMembers: members,
        num: Number, memberKey: m => 'm' + m.id, currentUser: { currency_code: 'INR' },
        peopleForKeys: keys => keys.map(key => ({ key, name: 'Himanshu' })),
        getTripCurrencyMeta: () => ({ conversion_rate_to_default: 1 }),
        setIsSettlementEntry: value => { context.isSettlementEntry = value; },
        setSelectedMembers: fn => { context.selectedMembers = fn(context.selectedMembers); },
        setSplitMode: () => {}, setSplitValues: () => {}, setPaymentSourceMode: () => {},
        setExpenseModal: () => {}, setTripVoiceBusy: () => {}, setTripVoiceTranscript: () => {}, setTripVoicePrefill: () => {},
        openTrip: async () => {}, loadTrips: async () => {},
        post: persist, put: persist, Alert: { alert: (...args) => notices.push(args.join(' ')) },
      });
      vm.runInContext(functions.changeEntryType, context);
      vm.runInContext(functions.saveExpense, context);
      if (review) await context.saveExpense();
      else context.changeEntryType(true);
      assert.equal(payloads.length, 0);
      assert.equal(context.isSettlementEntry, true);
      assert.deepEqual(context.selectedMembers, ['m20']);
      await context.saveExpense();
    }
    if (review) assert.match(notices[0], /receiving member/);
    else assert.ok(notices.every(message => message === 'Payment added' || message === 'Payment updated'));
    assert.equal(payloads.length, 1);
    const { body, url } = payloads[0];
    assert.equal(url, `/api/trips/1/expenses${editing ? '/99' : ''}`);
    assert.equal(body.split_mode, 'settlement');
    assert.equal(body.expense_type, 'Settlement');
    assert.equal(body.details, 'Settlement');
    if (platform === 'mobile') assert.equal(body.category, 'Settlement');
    assert.equal(Number(body.amount), 1255);
    assert.equal(body.paid_by_key, 'm10');
    assert.equal(body.splits.length, 1);
    assert.equal(body.splits[0].member_key, 'm20');
    assert.equal(body.splits[0].share_amount, 1255);
    assert.equal(body.bank_account_id, null);
    assert.equal(body.card_id, null);
  });
}

test('trip expense API defaults omitted settlement labels on create and update', async () => {
  const normalizers = functionsFrom(path.resolve(__dirname, '../db/postgres-core.js'));
  const routes = fs.readFileSync(path.resolve(__dirname, '../routes/api.js'), 'utf8');
  const saved = [];
  const handlers = {};
  const persist = (_userId, _recordId, payload) => {
    saved.push(context.normalizeTripExpensePayload(payload));
    return 99;
  };
  const context = vm.createContext({
    getCoreDb: () => ({ addTripExpense: persist, updateTripExpense: persist }),
    router: {
      post: (_path, handler) => { handlers.post = handler; },
      put: (_path, handler) => { handlers.put = handler; },
    },
  });
  const needed = [
    'num', 'validationError', 'normalizeText', 'normalizeOptionalText',
    'normalizeAmount', 'normalizeTripExpenseType', 'normalizeDateValue',
    'normalizeCoreCurrencyCode', 'normalizeTripMemberKeyValue',
    'normalizeTripSplitModeValue', 'normalizeBankAccountId', 'normalizeCardId',
    'normalizeDiscountPercent', '_deriveTripStoredSplitValues', 'normalizeTripExpensePayload',
  ];
  vm.runInContext(needed.map(name => normalizers[name]).join('\n'), context);
  for (const [start, end] of [
    ["router.post('/trips/:id/expenses',", "router.post('/trips/:id/expenses/import-excel/sheets'"],
    ["router.put('/trips/:id/expenses/:eid',", "router.get('/currencies'"],
  ]) {
    vm.runInContext(routes.slice(routes.indexOf(start), routes.indexOf(end)), context);
  }
  const req = {
    session: { userId: 7 },
    params: { id: 1, eid: 99 },
    body: {
      expense_type: null,
      details: '',
      split_mode: ' Settlement ',
      amount: 1255,
      expense_date: '2026-11-13',
      paid_by_key: 'm10',
      paid_by_name: 'Deepak',
      splits: [{ member_key: 'm20', member_name: 'Himanshu', share_amount: 1255 }],
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  };
  for (const [method, handler] of Object.entries(handlers)) {
    const body = method === 'put' ? { ...req.body, expense_type: '  ', details: '  ' } : req.body;
    await handler({ ...req, body }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    const payload = saved.at(-1);
    assert.equal(payload.expense_type, 'Settlement');
    assert.equal(payload.details, 'Settlement');
    assert.equal(payload.split_mode, 'settlement');
    assert.equal(payload.splits[0].member_key, '20');
  }
  await handlers.post({ ...req, body: { ...req.body, split_mode: 'equal' } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(saved.length, 2);
});
