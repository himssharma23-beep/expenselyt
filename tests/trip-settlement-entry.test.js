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
  test(`${platform}: only new expenses use the current rate`, () => {
    const helpers = require('../public/js/trip-expense-currency');
    const saved = helpers.savedTripConversion({ original_amount: 10000, amount: 825000.01, conversion_rate: 82.5 });
    const live = { currency_code: 'USD', conversion_rate_to_default: 90 };
    const user = { currency_code: 'INR' };
    const context = vm.createContext({ ...helpers });
    if (platform === 'web') {
      const fields = { tripExpenseOrigCurrency: { value: 'USD' }, tripExpenseOrigAmount: { value: '10000' },
        tripExpenseAmount: {}, tripExpenseConversionRateView: {} };
      Object.assign(context, { document: { getElementById: key => fields[key] }, _currentUser: user,
        getTripCurrencyMeta: () => live, tripSavedConversion: saved });
      for (const name of ['getTripExpenseEffectiveRate','formatTripCurrencyHintWithRate','recalcTripExpenseConvertedTotal'])
        vm.runInContext(functions[name], context);
      context.recalcTripExpenseConvertedTotal();
      assert.equal(fields.tripExpenseAmount.value, '825000.01');
      assert.equal(fields.tripExpenseConversionRateView.value, '1 USD = 82.5 INR');
      fields.tripExpenseOrigAmount.value = '20';
      context.recalcTripExpenseConvertedTotal();
      assert.equal(fields.tripExpenseAmount.value, '1650.00');
      context.tripSavedConversion = null;
      context.recalcTripExpenseConvertedTotal();
      assert.equal(fields.tripExpenseAmount.value, '1800.00');
    } else {
      let draft = { id: 99, original_currency_code: 'USD', conversion_rate: '82.5', savedConversion: saved };
      Object.assign(context, { currentUser: user, getTripCurrencyMeta: () => live, setExpenseModal: fn => { draft = fn(draft); } });
      vm.runInContext(functions.handleOriginalAmountChange, context);
      vm.runInContext(functions.handleOriginalCurrencyChange, context);
      context.handleOriginalAmountChange('10000');
      assert.equal(draft.amount, '825000.01');
      context.handleOriginalAmountChange('20');
      assert.equal(draft.amount, '1650');
      draft = { id: null, original_amount: '20' };
      context.handleOriginalCurrencyChange('USD');
      assert.equal(draft.amount, '1800');
    }
    assert.equal(helpers.savedTripConversion({ original_amount: 10, amount: 825 }).rate, 82.5);
  });

  test(`${platform}: Only assigns the full expense to B and keeps A as payer`, async () => {
    const members = [{id: 1, member_name: 'A'}, {id: 2, member_name: 'B'}];
    const people = keys => members.filter(m => keys.includes('m'+m.id)).map(m => ({key: 'm'+m.id, name: m.member_name}));
    let body;
    const persist = async (_, request) => { body = request.body || request; return {success:true}; };
    const noop = () => {};
    const context = vm.createContext({ num: Number, currentUser: {currency_code:'INR'}, Alert: {alert: assert.fail} });
    if (platform === 'mobile') {
      Object.assign(context, {
        selectedMembers: ['m1'], selectedTrip: {id: 1, members}, editorTripMembers: members, paidBy:'m1',
        expenseModal: {amount:'1000', details:'Taxi', expense_date:'2026-12-16'}, splitMode:'equal',
        isSettlementEntry:false, paymentSourceMode:'none', peopleForKeys:people, post:persist,
        setPaidBy:key => { context.paidBy = key; },
        setSelectedMembers:keys => { context.selectedMembers = typeof keys === 'function' ? keys(context.selectedMembers) : keys; },
        setSplitValues:noop, setIsSettlementEntry:noop, setExpenseModal:noop, setTripVoiceBusy:noop,
        setTripVoiceTranscript:noop, setTripVoicePrefill:noop, openTrip:noop, loadTrips:noop,
      });
      for (const name of ['round2','memberKey','toggleMember','selectOnlyMember','changePayer','changeEntryType','computeShares','saveExpense'])
        vm.runInContext(functions[name], context);
      context.toggleMember('m2');
      context.toggleMember('m1');
      assert.equal(context.paidBy, 'm1');
      context.changePayer('m2');
      context.changePayer('m1');
      context.changeEntryType(false);
      assert.deepEqual([...context.selectedMembers], ['m2']);
      context.selectedMembers = ['m1','m2'];
      context.splitMode = 'percent';
      context.setSplitMode = mode => { context.splitMode = mode; };
      context.setSplitValues = values => { context.splitValues = values; };
      context.selectOnlyMember('m2');
      assert.equal(context.splitMode, 'equal');
      assert.deepEqual(Object.keys(context.splitValues), []);
      context.splitPreview = context.computeShares(1000, context.splitMode, people(context.selectedMembers), context.splitValues);
      await context.saveExpense();
    } else {
      const fields = {tripExpenseAmount:'1000', tripExpenseDate:'2026-12-16', tripExpenseDetails:'Taxi'};
      Object.assign(context, {
        document:{getElementById: key => key in fields ? {value:fields[key]} : null, querySelectorAll:()=>[]},
        _tripDetail:{members}, _selectedTripId:1, _tripExpPaidBy:'m1', _tripExpSel:new Set(['m1']),
        _tripExpMode:'equal', _tripExpIsSettlement:false, _currentUser:context.currentUser,
        _memberKey:m=>'m'+m.id, tripRefreshSelectionChips:noop, tripUpdateSplitInputs:noop,
        getTripExpenseEffectiveRate:()=>1, api:persist, closeModal:noop, toast:noop, openTripDetail:noop,
      });
      for (const name of ['_tripSelectedPeopleFrom','_tripSelectedPeople','tripToggleMember','tripSelectOnlyMember','tripSetSplitMode','_autoFillSplitValues','tripExpenseChangePaidBy','tripHandleAmountChange','computeShares','saveTripExpenseModal'])
        vm.runInContext(functions[name], context);
      context.tripToggleMember('m2');
      context.tripToggleMember('m1');
      context.tripExpenseChangePaidBy('m2');
      context.tripExpenseChangePaidBy('m1');
      assert.deepEqual([...context._tripExpSel], ['m2']);
      context.tripToggleMember('m1');
      context.tripSetSplitMode('percent');
      context.tripSelectOnlyMember('m2');
      assert.equal(context._tripExpMode, 'equal');
      assert.deepEqual(Object.keys(context._tripExpValues), []);
      await context.saveTripExpenseModal();
    }
    assert.equal(body.paid_by_name,'A');
    assert.deepEqual(Array.from(body.splits, s => [s.member_name, s.share_amount]), [['B',1000]]);
    const {tripDetailModel} = require('../public/js/trip-detail-model');
    assert.deepEqual(tripDetailModel({members, expenses:[body]}).transfers,[{from:'B',to:'A',amount:1000}]);
    const percent = context.computeShares(1000,'percent',people(['m1','m2']),{m1:'0',m2:'100'});
    assert.deepEqual(Array.from(percent.shares, s => s.share), [0,1000]);
  });

  for (const scenario of [
    { name: 'new expense without type', expense: true, editing: false, details: 'Flight' },
    { name: 'edited expense without type', expense: true, editing: true, details: 'Taxi' },
    { name: 'select settlement with blank expense fields', editing: false, details: '' },
    { name: 'select settlement with existing expense fields', editing: true, details: 'Taxi' },
  ]) test(`${platform}: ${scenario.name}`, async () => {
    const { expense, editing, details } = scenario;
    const preview = { valid: true, shares: [{ key: "m10", name: "Deepak", share: 1255 }] };
    const payloads = [], notices = [];
    const members = [{ id: 10, member_name: 'Deepak' }, { id: 20, member_name: 'Himanshu' }];
    const context = vm.createContext({
      console, Set, Number, parseFloat, parseInt,
      computeShares: () => { assert.ok(expense); return preview; }, _tripExpValues: {},
      splitPreview: preview, splitMode: 'equal', paymentSourceMode: 'none',
    });
    const persist = async (url, options) => { payloads.push({ url, body: options.body || options }); return { success: true }; };
    if (platform === 'web') {
      const fields = Object.fromEntries(Object.entries({ tripExpenseAmount: '1255', tripExpenseOrigAmount: '1255', tripExpensePrice: '1255', tripExpenseQty: '1', tripExpenseDetails: details, tripExpenseDate: '2026-11-13', tripExpenseOrigCurrency: 'INR', tripExpenseSave: '', tripExpenseDetailsRow: '', tripSettlementDetailsRow: '' }).map(([key, value]) => [key, { value, style: {} }]));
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
      if (!expense) {
        context.tripExpenseSetEntryKind('settlement');
        assert.equal(payloads.length, 0);
        assert.equal(context._tripExpIsSettlement, true);
        assert.deepEqual([...context._tripExpSel], ['m20']);
        assert.equal(fields.tripExpenseSave.textContent, 'Save payment');
        assert.equal(fields.tripExpenseAmount.value, '1255');
        assert.equal(fields.tripExpenseDetailsRow.style.display, 'none');
        assert.equal(fields.tripSettlementDetailsRow.style.display, '');
        if (!editing) {
          const date = fields.tripExpenseDate.value;
          fields.tripExpenseDate.value = '';
          await context.saveTripExpenseModal();
          assert.deepEqual(notices, ['Date is required']);
          assert.equal(payloads.length, 0);
          notices.length = 0;
          fields.tripExpenseDate.value = date;
        }
      }
      await context.saveTripExpenseModal(editing ? 99 : null);
    } else {
      Object.assign(context, {
        selectedTrip: { id: 1 }, expenseModal: { id: editing ? 99 : null, amount: '1255', details, expense_date: '2026-11-13' },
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
      if (!expense) {
        context.changeEntryType(true);
        assert.equal(payloads.length, 0);
        assert.equal(context.isSettlementEntry, true);
        assert.deepEqual(context.selectedMembers, ['m20']);
      }
      await context.saveExpense();
    }
    if (!expense) assert.ok(notices.every(message => message === 'Payment added' || message === 'Payment updated'));
    assert.equal(payloads.length, 1);
    const { body, url } = payloads[0];
    assert.equal(url, `/api/trips/1/expenses${editing ? '/99' : ''}`);
    if (expense) {
      assert.equal(body.details, details);
      assert.equal(body.split_mode, 'equal');
      assert.equal(body.expense_type, undefined);
      assert.equal(Number(body.amount), 1255);
      return;
    }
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

test('trip API accepts details without type, defaults settlement labels and protects booked currency on update', async () => {
  const normalizers = functionsFrom(path.resolve(__dirname, '../db/postgres-core.js'));
  const routes = fs.readFileSync(path.resolve(__dirname, '../routes/api.js'), 'utf8');
  const saved = [];
  const handlers = {};
  const persist = (_userId, _recordId, payload) => {
    saved.push(context.normalizeTripExpensePayload(payload));
    return 99;
  };
  const context = vm.createContext({
    ...require('../public/js/trip-expense-currency'),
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
  res.statusCode = 200;
  const entry = { ...req.body, details: 'Taxi', split_mode: 'equal', splits: [] };
  await handlers.post({ ...req, body: entry }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(saved.at(-1).expense_type, 'Other');

  // Older mobile builds supply calculated shares without split_values.
  const percent = { ...entry, amount: 1000, expense_type: 'Travel', split_mode: 'percent',
    splits: [{ member_key: 'm10', member_name: 'Deepak', share_amount: 0 },
      { member_key: 'm20', member_name: 'Himanshu', share_amount: 1000 }] };
  for (const handler of [handlers.post, handlers.put]) {
    await handler({ ...req, body: percent }, res);
    assert.equal(res.statusCode, 200);
    const payload = saved.at(-1);
    assert.deepEqual({...payload.split_values}, {'10':0,'20':100});
    assert.deepEqual(Array.from(payload.splits, s => s.share_amount), [0,1000]);
    const members = [{id:10,member_name:'Deepak'},{id:20,member_name:'Himanshu'}];
    const {tripDetailModel} = require('../public/js/trip-detail-model');
    assert.deepEqual(tripDetailModel({members, expenses:[payload]}).transfers,
      [{from:'Himanshu',to:'Deepak',amount:1000}]);
  }
  for (const invalid of [-1, '', null, undefined, 'abc']) {
    assert.throws(() => context.normalizeTripExpensePayload({...percent,
      splits:[{...percent.splits[0], share_amount:invalid},percent.splits[1]]}), /Share amount/);
  }
  assert.throws(() => context.normalizeTripExpensePayload({...percent, split_mode:'settlement'}), /Share amount/);
  assert.throws(() => context.normalizeTripExpensePayload({...percent, amount:0.01, splits:[percent.splits[0]]}), /Split total/);

  const locked = { ...entry, expense_type: 'Travel', original_currency_code: 'USD',
    original_amount: '10000', amount: '825000.01', conversion_rate: '82.5' };
  const stale = { ...entry, original_amount: 10000, amount: 900000, conversion_rate: 90 };
  const edited = context.normalizeTripExpensePayload(stale, 'INR', locked);
  assert.equal(edited.amount, 825000.01);
  assert.equal(edited.conversion_rate, 82.5);
  assert.equal(edited.expense_type, 'Travel');
  assert.equal(edited.original_currency_code, 'USD');
  assert.equal(context.normalizeTripExpensePayload({ ...stale, original_amount: 20 }, 'INR', locked).amount, 1650);
});
