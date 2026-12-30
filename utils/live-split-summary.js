const pgAuth = require('../db/postgres-auth');
const pgCore = require('../db/postgres-core');
const {
  liveSplitCurrencyScope,
  liveSplitCurrencySections,
  liveSplitHomeRows,
  liveSplitConvertedTotals,
} = require('../public/js/live-split-currency');
const { computeRows, visibleRows, friendBalance } = require('../public/js/live-split-balances');

// Balances use the same calculation as the Live Split page (public/js/live-split-balances.js),
// so emails, notifications and WhatsApp messages always show the amounts on the friend rows.
async function loadLiveSplitData(userId) {
  const [user, friends, groups, sharedGroups] = await Promise.all([
    pgAuth.findUserById(userId),
    pgCore.getLiveSplitFriends(userId),
    pgCore.getLiveSplitGroups(userId),
    pgCore.getReceivedLiveSplitShares(userId),
  ]);
  const allFriends = Array.isArray(friends) ? friends : [];
  return {
    user,
    friends: allFriends,
    groups: Array.isArray(groups) ? groups : [],
    sharedGroups: Array.isArray(sharedGroups) ? sharedGroups : [],
    preferred: String(user?.currency_code || 'INR').toUpperCase(),
    ctx: {
      me: { id: Number(userId), display_name: user?.display_name, username: user?.username, email: user?.email },
      friends: allFriends,
    },
  };
}

const r2 = value => Math.round((Number(value) || 0) * 100) / 100;
const sumOwed = rows => rows.filter(row => row.amount > 0).reduce((sum, row) => sum + row.amount, 0);
const sumOwe = rows => rows.filter(row => row.amount < 0).reduce((sum, row) => sum - row.amount, 0);
const countTotals = (rows, oweToMe, iOwe) => ({
  oweToMe: r2(oweToMe),
  iOwe: r2(iOwe),
  owedCount: rows.filter(row => row.amount > 0.004).length,
  oweCount: rows.filter(row => row.amount < -0.004).length,
});

// options.currency limits the balances to splits in one currency, exactly like the Live Split currency switcher.
// Without it, every currency is listed like the Live Split home page: each row carries its currency_code, and the
// totals are converted to the user's currency with the saved rates (or cover only that currency if a rate is missing).
async function getLiveSplitBalanceSummaryForUser(userId, options = {}) {
  const data = await loadLiveSplitData(userId);
  const { user, friends, ctx, preferred } = data;
  if (options.currency !== undefined) {
    const scope = liveSplitCurrencyScope(data.groups, data.sharedGroups, [], preferred,
      String(options.currency || '').trim().toUpperCase());
    const rows = visibleRows(computeRows(friends, scope.groups, scope.sharedGroups, ctx).rows, ctx)
      .map(row => ({ ...row, currency_code: scope.currency }));
    return { user, currency: scope.currency, rows, totals: countTotals(rows, sumOwed(rows), sumOwe(rows)) };
  }
  const sections = liveSplitCurrencySections(data.groups, data.sharedGroups, [], preferred).map(section => ({
    ...section,
    rows: visibleRows(computeRows(friends, section.groups, section.sharedGroups, ctx).rows, ctx),
  }));
  const rows = liveSplitHomeRows(sections, preferred).filter(row => Math.abs(Number(row.amount) || 0) > 0.004);
  let rates = [];
  if (rows.some(row => row.currency_code !== preferred)) {
    rates = await Promise.resolve(pgCore.getAdminCurrencyRates()).catch(() => []);
  }
  const converted = liveSplitConvertedTotals(rows, preferred, rates);
  // Largest balances first, compared in the user's own currency where a rate allows it.
  const rateOf = new Map([['INR', 1], ...(rates || []).filter(rate => Number(rate.rate_to_inr) > 0)
    .map(rate => [String(rate.currency_code).toUpperCase(), Number(rate.rate_to_inr)])]);
  const weight = row => {
    const from = rateOf.get(row.currency_code), to = rateOf.get(preferred);
    return Math.abs(row.amount) * (row.currency_code === preferred || !from || !to ? 1 : from / to);
  };
  rows.sort((a, b) => weight(b) - weight(a) || String(a.name).localeCompare(String(b.name)));
  const own = rows.filter(row => row.currency_code === preferred);
  const totals = converted.complete
    ? countTotals(rows, converted.oweToMe, converted.iOwe)
    : countTotals(rows, sumOwed(own), sumOwe(own));
  return { user, currency: preferred, rows, totals };
}

// One friend's balance exactly as the Live Split page shows it on their row.
// friend is { id, linked_user_id }. The currency matches the Live Split currency switcher.
async function getLiveSplitFriendBalance(userId, friend, requestedCurrency) {
  const { user, friends, groups, sharedGroups, ctx, preferred } = await loadLiveSplitData(userId);
  const scope = liveSplitCurrencyScope(groups, sharedGroups, [], preferred, String(requestedCurrency || '').trim().toUpperCase());
  const { rows } = computeRows(friends, scope.groups, scope.sharedGroups, ctx);
  return { user, currency: scope.currency, amount: friendBalance(rows, friend, ctx) };
}

module.exports = {
  getLiveSplitBalanceSummaryForUser,
  getLiveSplitFriendBalance,
};
