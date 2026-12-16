const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const finance = require('../db/live-split-finance');

const source = fs.readFileSync('db/postgres-core.js', 'utf8');
const extract = (name, next) => source.slice(source.indexOf(`async function ${name}(`), source.indexOf(`async function ${next}(`));

test('posting a saved split includes the category on the personal expense and avoids duplicates', async () => {
  const expenses = new Map();
  const context = vm.createContext({
    require: () => finance,
    formatDateOnlyValue: value => value,
    syncGroupFinance: async () => {},
    addExpense: async (userId, expense) => {
      expenses.set(userId, { ...expense, id: expenses.size + 1 });
      return expenses.get(userId).id;
    },
    withTransaction: work => work({ query: async (sql, params) => {
      if (sql.includes('FROM live_split_groups')) return { rows: [{ user_id: 1, split_mode: 'equal', total_amount: 100, details: 'Dinner', divide_date: '2026-12-11' }] };
      if (sql.includes('FROM live_split_splits')) return { rows: [{ linked_user_id: 2, share_amount: 40 }] };
      return { rows: expenses.has(params[0]) ? [expenses.get(params[0])] : [] };
    } }),
  });
  vm.runInContext(extract('addLiveSplitShareToExpense', 'syncGroupFinance'), context);
  await context.addLiveSplitShareToExpense(1, 5, { category: 'Food' });
  await context.addLiveSplitShareToExpense(2, 5, { category: 'Dining', is_extra: true });
  assert.equal(expenses.get(1).category, 'Food');
  assert.equal(expenses.get(1).amount, 60);
  assert.equal(expenses.get(2).category, 'Dining');
  assert.equal(expenses.get(2).amount, 40);
  assert.equal(expenses.get(2).is_extra, true);
  assert.equal((await context.addLiveSplitShareToExpense(1, 5, {})).already_added, true);
  assert.equal(expenses.get(1).category, 'Food');
});

test('posting a trip saves the category and retains the existing category when omitted on an update', async () => {
  const writes = [];
  let existingId;
  const context = vm.createContext({
    normalizeAmount: Number, normalizeOptionalText: value => String(value || '').trim() || null,
    getLiveSplitTripAccessRow: async () => ({ name: 'Trip' }),
    getLiveSplitTripExpenseStats: async () => ({ total_amount: 100, my_share_amount: 50, latest_divide_date: '2026-12-11' }),
    withTransaction: work => work({ query: async (sql, values) => {
      if (sql.includes('SELECT id')) return { rows: existingId ? [{ id: existingId }] : [] };
      writes.push({ sql, values });
      return { rows: [{ id: 9 }] };
    } }),
  });
  vm.runInContext(extract('addLiveSplitTripToExpense', 'getLiveSplitGroups'), context);
  await context.addLiveSplitTripToExpense(1, 4, { category: 'Travel' });
  assert.equal(writes[0].values[2], 'Travel');
  await context.addLiveSplitTripToExpense(1, 4, {});
  assert.equal(writes[1].values[2], 'Live Split Trip');
  existingId = 9;
  await context.addLiveSplitTripToExpense(1, 4, {});
  assert.match(writes[2].sql, /category = COALESCE\(\$2, category, 'Live Split Trip'\)/);
  assert.equal(writes[2].values[1], null);
});
