'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Load postgres-finance with the database stubbed. `rows(sql, params)` answers each query.
function loadFinance(rows) {
  const dbPath = require.resolve(path.join(__dirname, '../db/postgres'));
  const opsPath = require.resolve(path.join(__dirname, '../db/postgres-ops'));
  const finPath = require.resolve(path.join(__dirname, '../db/postgres-finance'));
  const saved = { db: require.cache[dbPath], ops: require.cache[opsPath], fin: require.cache[finPath] };
  const calls = [];
  const stub = (file, exports) => { require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
  stub(dbPath, {
    query: async (sql, params) => { calls.push({ sql, params }); return { rows: rows(sql, params) }; },
    withTransaction: async (fn) => fn({ query: async () => ({ rows: [] }) }),
  });
  stub(opsPath, {});
  delete require.cache[finPath];
  const finance = require(finPath);
  const restore = () => {
    for (const [file, mod] of [[dbPath, saved.db], [opsPath, saved.ops], [finPath, saved.fin]]) {
      if (mod) require.cache[file] = mod; else delete require.cache[file];
    }
  };
  return { finance, restore, calls };
}

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const shift = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

test('current month planner carries last month\'s unpaid dues as real rows', async () => {
  const month = thisMonth();
  const prev = shift(month, -1);
  const { finance, restore, calls } = loadFinance((sql) => {
    if (sql.includes('FROM monthly_payments')) {
      return [
        { id: 41, month: prev, name: 'Electricity', amount: '2400', paid_amount: '400', status: 'partial', due_date: `${prev}-05` },
        { id: 42, month: prev, name: 'Fully paid by amount', amount: '500', paid_amount: '500', status: 'partial', due_date: `${prev}-06` },
      ];
    }
    if (sql.includes('FROM emi_installments')) {
      return [
        { id: 7, emi_name: 'Car', emi_status: 'active', emi_amount: '12000', paid_amount: '0', due_date: `${prev}-10`, emi_record_id: 3 },
        { id: 8, emi_name: 'Done', emi_status: 'active', emi_amount: '1000', paid_amount: '1000', due_date: `${prev}-12`, emi_record_id: 4 },
      ];
    }
    return [];
  });
  const billing = { getCcDuesForMonth: async () => [{ id: 90, card_name: 'Amex', status: 'billed', net_payable: 3000, paid_amount: 0 }] };
  try {
    const out = await finance.getCarryForwardForMonth(5, month, billing);
    assert.deepEqual(out.payments.map((p) => [p.id, p.amount, p.paid_amount, p.carry_forward_from]), [[41, 2400, 400, prev]]);
    assert.deepEqual(out.emiDues.map((e) => [e.id, e.carry_forward_from]), [[7, prev]]);
    assert.deepEqual(out.ccDues.map((c) => [c.id, c.is_carry_forward]), [[90, 1]]);
    const paySql = calls.find((c) => c.sql.includes('FROM monthly_payments'));
    assert.deepEqual(paySql.params, [5, prev]);
    assert.match(paySql.sql, /is_skipped/);
    assert.ok(!calls.some((c) => /INSERT INTO monthly_payments/.test(c.sql)), 'never generates last month\'s payments');
  } finally {
    restore();
  }
});

test('past months do not carry anything in', async () => {
  const { finance, restore, calls } = loadFinance(() => [{ id: 1, amount: '10', paid_amount: '0', status: 'pending' }]);
  try {
    const out = await finance.getCarryForwardForMonth(5, shift(thisMonth(), -2), null);
    assert.deepEqual(out, { payments: [], emiDues: [], ccDues: [] });
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test('monthly planner route merges carried dues into the lists the apps already read', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '../routes/api.js'), 'utf8');
  const route = src.slice(src.indexOf("router.get('/planner/monthly'"), src.indexOf("router.post('/planner/monthly'"));
  assert.match(route, /getCarryForwardForMonth\(req\.session\.userId, month, getBillingDb\(\)\)/);
  assert.match(route, /payments: merge\(carried\.payments, payments\)/);
  assert.match(route, /emiDues: merge\(carried\.emiDues, emiDues\)/);
  assert.match(route, /ccDues: merge\(carried\.ccDues, ccDues\)/);
});
