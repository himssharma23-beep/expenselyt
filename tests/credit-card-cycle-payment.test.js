const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync('db/postgres-billing.js', 'utf8');
const start = source.indexOf('async function closeCcCycle(');
const end = source.indexOf('async function importHistoricalCycles(', start);

test('card cycle payments debit the selected bank for the increase and reject stale payments', async () => {
  let cycle = { card_id: 8, total_amount: '200.00', paid_amount: '50.00' };
  const debits = [];
  const context = vm.createContext({
    num: Number,
    roundMoney: value => Math.round(value * 100) / 100,
    normalizeBankAccountId: id => Number(id) || null,
    getDefaultBankAccountId: async () => 7,
    getOrCreateCurrentCycle: async () => {},
    validationError: message => Object.assign(new Error(message), { statusCode: 400 }),
    adjustBankBalance: async (user, bank, amount) => {
      if (bank === 11) return false;
      debits.push([user, bank, amount]);
      return true;
    },
    withTransaction: async work => {
      let pendingCycle = cycle;
      await work({ query: async (sql, params) => {
        if (sql.includes('SELECT')) {
          assert.match(sql, /WHERE id = \$1 AND user_id = \$2 LIMIT 1 FOR UPDATE/);
          return { rows: [cycle] };
        }
        pendingCycle = { ...cycle, status: params[0], paid_amount: params[1], paid_date: params[2] };
      } });
      cycle = pendingCycle;
    },
  });
  vm.runInContext(source.slice(start, end), context);
  await assert.rejects(context.closeCcCycle(1, 2, 200, '2026-12-11', 11, 50), /bank account is unavailable/);
  assert.equal(cycle.paid_amount, '50.00');
  await context.closeCcCycle(1, 2, 200, '2026-12-11', 9, 50);
  assert.equal(cycle.status, 'paid');
  assert.equal(cycle.paid_date, '2026-12-11');
  assert.deepEqual(debits, [[1, 9, -150]]);

  await assert.rejects(context.closeCcCycle(1, 2, 150, '2026-12-11', 9, 50), { statusCode: 409 });
  assert.equal(cycle.paid_amount, 200);
  assert.equal(debits.length, 1);

  await context.closeCcCycle(1, 2, 200, '2026-12-11');
  assert.equal(debits.length, 1);
});
