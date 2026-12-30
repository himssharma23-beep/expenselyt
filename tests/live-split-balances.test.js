const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeRows, friendBalance } = require('../public/js/live-split-balances');

const me = { id: 1, display_name: 'Himanshu', username: 'himanshu', email: 'h@example.com' };
const friends = [
  { id: 10, name: 'Deepak', linked_user_id: 100, linked_user_display_name: 'Deepak Kataria' },
  { id: 11, name: 'Saurav', linked_user_id: null },
  { id: 12, name: 'Harpreet', linked_user_id: 200, linked_user_display_name: 'Harpreet Singh' },
];
const ctx = { me, friends };
const balance = (groups, shared, friend) => friendBalance(computeRows(friends, groups, shared, ctx).rows, friend, ctx);

test('unregistered friends get a balance (the old server summary dropped them)', () => {
  const groups = [{ split_mode: 'equal', paid_by: 'You', total_amount: 300,
    splits: [{ friend_id: 11, friend_name: 'Saurav', share_amount: 150 }] }];
  assert.equal(balance(groups, [], { id: 11 }), 150);
});

test('a friend who paid without a share of their own is charged the viewer share', () => {
  // Saurav paid, only Deepak and the viewer were split. The viewer owes Saurav their own share.
  const groups = [{ split_mode: 'equal', paid_by: 'Saurav', total_amount: 200,
    splits: [{ friend_id: 10, friend_name: 'Deepak', linked_user_id: 100, share_amount: 100 }] }];
  assert.equal(balance(groups, [], { id: 11 }), -100);
});

test('a shared payer-only entry from a friend counts the full amount', () => {
  const shared = [{ owner_user_id: 200, owner_name: 'Harpreet Singh', paid_by: 'You', total_amount: 500,
    friend_id: 55, friend_name: 'Himanshu', target_user_id: 1, split_mode: 'equal', splits: [] }];
  assert.equal(balance([], shared, { id: 12, linked_user_id: 200 }), -500);
});

test('settlements reduce the balance', () => {
  const groups = [
    { split_mode: 'equal', paid_by: 'You', total_amount: 400, splits: [{ friend_id: 10, friend_name: 'Deepak', linked_user_id: 100, share_amount: 200 }] },
    { split_mode: 'settlement', paid_by: 'Deepak', total_amount: 50, splits: [{ friend_id: 10, friend_name: 'Deepak', linked_user_id: 100, share_amount: 50 }] },
  ];
  assert.equal(balance(groups, [], { id: 10, linked_user_id: 100 }), 150);
});

test('monthly summary lists each currency like the home page and converts the totals', async t => {
  const auth = require.resolve('../db/postgres-auth'), core = require.resolve('../db/postgres-core');
  const summaryPath = require.resolve('../utils/live-split-summary');
  const saved = [auth, core, summaryPath].map(p => require.cache[p]);
  let rates = [{ currency_code: 'INR', rate_to_inr: 1 }, { currency_code: 'CAD', rate_to_inr: 60 }];
  require.cache[auth] = { id: auth, loaded: true, exports: { findUserById: async () => ({ ...me, currency_code: 'INR' }) } };
  require.cache[core] = { id: core, loaded: true, exports: {
    getLiveSplitFriends: async () => friends,
    getLiveSplitGroups: async () => [
      { split_mode: 'equal', paid_by: 'You', total_amount: 300, currency_code: 'INR', splits: [{ friend_id: 11, friend_name: 'Saurav', share_amount: 150 }] },
      { split_mode: 'equal', paid_by: 'Deepak', total_amount: 20, currency_code: 'CAD', splits: [{ friend_id: 10, friend_name: 'Deepak', linked_user_id: 100, share_amount: 10 }] },
    ],
    getReceivedLiveSplitShares: async () => [],
    getAdminCurrencyRates: async () => rates,
  } };
  delete require.cache[summaryPath];
  t.after(() => [auth, core, summaryPath].forEach((p, i) => { if (saved[i]) require.cache[p] = saved[i]; else delete require.cache[p]; }));
  const { getLiveSplitBalanceSummaryForUser } = require('../utils/live-split-summary');
  const summary = await getLiveSplitBalanceSummaryForUser(1);
  assert.deepEqual(summary.rows.map(row => [row.name, row.amount, row.currency_code]),
    [['Deepak Kataria', -10, 'CAD'], ['Saurav', 150, 'INR']]);
  assert.deepEqual(summary.totals, { oweToMe: 150, iOwe: 600, owedCount: 1, oweCount: 1 });
  rates = [];
  const partial = await getLiveSplitBalanceSummaryForUser(1);
  assert.deepEqual(partial.totals, { oweToMe: 150, iOwe: 0, owedCount: 1, oweCount: 1 }, 'without a CAD rate the totals cover INR only');
});
