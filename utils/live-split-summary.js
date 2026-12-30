const pgAuth = require('../db/postgres-auth');
const pgCore = require('../db/postgres-core');

// options.currency limits the balances to splits in one currency, exactly like the Live Split currency switcher.
// Without it every currency is added together, as before.
async function getLiveSplitBalanceSummaryForUser(userId, options = {}) {
  const [user, friends, allGroups, allSharedGroups] = await Promise.all([
    pgAuth.findUserById(userId),
    pgCore.getLiveSplitFriends(userId),
    pgCore.getLiveSplitGroups(userId),
    pgCore.getReceivedLiveSplitShares(userId),
  ]);
  let groups = Array.isArray(allGroups) ? allGroups : [];
  let sharedGroups = Array.isArray(allSharedGroups) ? allSharedGroups : [];
  let currency = null;
  if (options.currency !== undefined) {
    const { liveSplitCurrencyScope } = require('../public/js/live-split-currency');
    const scope = liveSplitCurrencyScope(groups, sharedGroups, [], user?.currency_code || 'INR',
      String(options.currency || '').trim().toUpperCase());
    ({ groups, sharedGroups, currency } = scope);
  }
  const summary = pgCore.computeLiveSplitDashboardSummary(
    userId,
    Array.isArray(friends) ? friends : [],
    groups,
    sharedGroups
  );
  return {
    user,
    currency,
    rows: Array.isArray(summary?.rows) ? summary.rows : [],
    totals: {
      oweToMe: Number(summary?.totals?.oweToMe || 0),
      iOwe: Number(summary?.totals?.iOwe || 0),
      owedCount: Number(summary?.totals?.owedCount || 0),
      oweCount: Number(summary?.totals?.oweCount || 0),
    },
  };
}

module.exports = {
  getLiveSplitBalanceSummaryForUser,
};
