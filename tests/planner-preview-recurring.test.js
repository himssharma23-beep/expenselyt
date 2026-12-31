'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Load postgres-finance with the database and ops layer replaced by stubs.
function loadFinance(recurringEntries) {
  const dbPath = require.resolve(path.join(__dirname, '../db/postgres'));
  const opsPath = require.resolve(path.join(__dirname, '../db/postgres-ops'));
  const finPath = require.resolve(path.join(__dirname, '../db/postgres-finance'));
  const saved = { db: require.cache[dbPath], ops: require.cache[opsPath], fin: require.cache[finPath] };
  const stub = (file, exports) => { require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
  stub(dbPath, { query: async () => ({ rows: [] }), withTransaction: async (fn) => fn({ query: async () => ({ rows: [] }) }) });
  stub(opsPath, {
    getDefaultPayments: async () => [],
    getRecurringEntries: async () => recurringEntries,
    getDailyTrackerPlannerItems: async () => [],
    getBankAccounts: async () => [{ id: 1, bank_name: 'HDFC', is_default: 1 }, { id: 2, bank_name: 'SBI', is_default: 0 }],
    getMonthlyPayments: async () => [],
  });
  delete require.cache[finPath];
  const finance = require(finPath);
  const restore = () => {
    for (const [file, mod] of [[dbPath, saved.db], [opsPath, saved.ops], [finPath, saved.fin]]) {
      if (mod) require.cache[file] = mod; else delete require.cache[file];
    }
  };
  return { finance, restore };
}

test('planner preview puts a recurring payment on its own day and bank', async () => {
  const { finance, restore } = loadFinance([
    { id: 7, type: 'expense', description: 'Home Loan', amount: '63460', interval_months: 1, due_day: 10, bank_account_id: 2, is_active: true },
    { id: 8, type: 'expense', description: 'Car wash', amount: '800', interval_months: 1, due_day: 1, bank_account_id: null, is_active: true },
    { id: 9, type: 'expense', description: 'Netflix', amount: '649', interval_months: 1, due_day: 1, card_id: 4, is_active: true },
    { id: 10, type: 'expense', description: 'Mummy LIC', amount: '1531', interval_months: 3, start_month: '2026-10', due_day: 1, bank_account_id: 1, is_active: true },
    { id: 11, type: 'expense', description: 'LIC off-cycle', amount: '1051', interval_months: 3, start_month: '2026-11', due_day: 1, bank_account_id: 1, is_active: true },
  ]);
  try {
    const preview = await finance.getPreviewDataForMonth(5, '2027-01', null);
    const rec = Object.fromEntries(preview.projectedDefaults.filter((p) => p.recurring_entry_id).map((p) => [p.name, p]));
    assert.equal(rec['Home Loan'].due_date, '2027-01-10');
    assert.equal(rec['Home Loan'].bank_account_id, 2);
    assert.equal(rec['Car wash'].due_date, '2027-01-01');
    assert.equal(rec['Car wash'].bank_account_id, null);
    assert.equal(rec['Mummy LIC'].bank_account_id, 1, 'quarterly entry due this month');
    assert.ok(!rec.Netflix, 'card recurring goes into the card bill, not the bank list');
    assert.ok(!rec['LIC off-cycle'], 'quarterly entry not due this month');
  } finally {
    restore();
  }
});

test('planner preview clamps the due day the same way as the current month', async () => {
  const { finance, restore } = loadFinance([
    { id: 1, type: 'expense', description: 'Late', amount: '10', interval_months: 1, due_day: 31, bank_account_id: 1, is_active: true },
  ]);
  try {
    const preview = await finance.getPreviewDataForMonth(5, '2027-02', null);
    assert.equal(preview.projectedDefaults.find((p) => p.name === 'Late').due_date, '2027-02-28');
  } finally {
    restore();
  }
});
