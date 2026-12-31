const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync('db/postgres-core.js','utf8');
const start=source.indexOf('async function getExpenses(');
const end=source.indexOf('async function getExpenseCategories(',start);
assert.ok(start>=0&&end>start);

test('expense list and edit payload preserve November 1 instead of serializing October 31',async()=>{
  // pg parses DATE as server-local midnight. This instant reproduces Asia/Kolkata.
  const localMidnight=new Date('2026-11-01T00:00:00+05:30');
  assert.equal(JSON.parse(JSON.stringify(localMidnight)).slice(0,10),'2026-10-31');
  const calls=[];
  const context=vm.createContext({
    num:value=>Number(value||0),yearGuardSql:()=> 'TRUE',
    query:async(sql,params)=>{
      calls.push({sql,params});
      // Model the pg result type: to_char is text, a raw DATE is a Date object.
      const date=sql.includes("to_char(e.purchase_date, 'YYYY-MM-DD') AS purchase_date")?'2026-11-01':localMidnight;
      return {rows:[{id:7,purchase_date:date,amount:'649.00'}]};
    }
  });
  vm.runInContext(source.slice(start,end),context);
  const list=await context.getExpenses(1,{year:2026,month:11});
  const detail=await context.getExpenseById(1,7);
  for(const row of [list[0],detail]){
    const payload=JSON.parse(JSON.stringify(row));
    assert.equal(payload.purchase_date,'2026-11-01');
    assert.equal(payload.amount,649);
  }
  assert.match(calls[0].sql,/to_char\(purchase_date, 'MM'\) = \$3/);
  assert.match(calls[0].sql,/ORDER BY e\.purchase_date DESC, e\.id DESC/);
  assert.deepEqual(Array.from(calls[0].params),[1,'2026','11']);
});

test('failed expense request shows a retry message instead of a zero total and undefined count',async()=>{
  const app=fs.readFileSync('public/js/app.js','utf8');
  const start=app.indexOf('async function loadExpenses()');
  const stop=app.indexOf('  if (!_expenseCategories.length)',start);
  assert.ok(start>=0&&stop>start);
  const main={innerHTML:''};
  const context=vm.createContext({expFilters:{year:2026,month:10,spendType:'all'},_ccCards:[{}],refreshExpenseBanks:async()=>{},document:{getElementById:()=>main},escHtml:value=>value,api:async()=>({success:false,error:'Expenses are temporarily unavailable'})});
  vm.runInContext(app.slice(start,stop)+'}',context);
  await context.loadExpenses();
  assert.match(main.innerHTML,/Could not load expenses/);
  assert.match(main.innerHTML,/Expenses are temporarily unavailable/);
  assert.match(main.innerHTML,/Retry/);
  assert.doesNotMatch(main.innerHTML,/undefined|TOTAL EXPENSES/);
});

test('expense display keeps calendar dates stable across month and year boundaries',()=>{
  const context=vm.createContext({window:{__currencyPrefs:{localeCode:'en-IN',timeZone:'America/Toronto'}},document:{body:null,addEventListener(){}},Date,Intl});
  vm.runInContext(fs.readFileSync('public/js/utils.js','utf8'),context);
  for(const [date,expected] of [['2026-12-01','01 Dec 2026'],['2026-12-01T00:00:00.000Z','01 Dec 2026'],['2027-01-01','01 Jan 2027'],['2026-10-31','31 Oct 2026']]){
    assert.equal(context.fmtDate(date),expected);
  }
});

test('creating and editing an expense sends the selected calendar date to PostgreSQL', async () => {
  const writes = [];
  const client = {
    query: async (sql, params) => {
      writes.push({ sql, params });
      return { rows: [{ id: 7 }] };
    },
  };
  const context = vm.createContext({
    num: Number, normalizeText: String, normalizeOptionalText: String, normalizeAmount: Number,
    normalizeBankAccountId: () => null, getExpenseById: async () => ({ id: 7, amount: 25 }),
    withTransaction: async (callback) => callback(client),
  });
  vm.runInContext(source.slice(source.indexOf('function normalizeDateValue('), source.indexOf('function formatDateOnlyValue(')), context);
  vm.runInContext(source.slice(source.indexOf('async function addExpense('), source.indexOf('async function deleteExpense(')), context);

  const expense = { item_name: 'Groceries', amount: 25, purchase_date: '2026-12-01' };
  assert.equal(await context.addExpense(1, expense), 7);
  await context.updateExpense(1, 7, { ...expense, purchase_date: '2027-01-01' });
  assert.match(writes[0].sql, /INSERT INTO expenses .*purchase_date/);
  assert.equal(writes[0].params[5], '2026-12-01');
  assert.match(writes[1].sql, /purchase_date = \$5/);
  assert.equal(writes[1].params[4], '2027-01-01');
});

test('dashboard and financial lookups return the saved expense date as text', async () => {
  const date = '2026-12-01';
  const databaseMidnight = new Date(`${date}T00:00:00+05:30`);
  const query = async (sql, params) => {
    if (!sql.includes('FROM expenses') || !sql.includes('ORDER BY')) return { rows: [] };
    const recentOrExact = sql.includes('LIMIT 5') || sql.includes('LIMIT 30') || sql.includes('AND purchase_date = $2');
    if (!recentOrExact) return { rows: [] };
    if (sql.includes('AND purchase_date = $2')) assert.equal(params[1], date);
    const returnsText = /to_char\((?:e\.)?purchase_date, 'YYYY-MM-DD'\) AS purchase_date/.test(sql);
    return { rows: [{ purchase_date: returnsText ? date : databaseMidnight, amount: '25.00' }] };
  };
  const context = vm.createContext({
    query, num: Number, yearGuardSql: () => 'TRUE', _localDate: () => date, todayIso: () => date,
    pgOpsDb: { getBankAccounts: async () => [] },
    getLiveSplitFriends: async () => [], getLiveSplitGroups: async () => [], getReceivedLiveSplitShares: async () => [],
    computeLiveSplitDashboardSummary: () => ({ totals: { oweToMe: 0, iOwe: 0 }, rows: [] }),
    require: (name) => {
      assert.equal(name, '../utils/live-split-summary');
      return { getLiveSplitBalanceSummaryForUser: async () => ({ totals: { oweToMe: 12, iOwe: 3, owedCount: 1, oweCount: 1 }, rows: [] }) };
    },
  });
  vm.runInContext(source.slice(source.indexOf('async function getDashboardData('), source.indexOf('async function getPublicSiteStats(')), context);
  const finance = fs.readFileSync('db/postgres-finance.js', 'utf8');
  vm.runInContext(finance.slice(finance.indexOf('async function getUserFinancialSummary('), finance.indexOf('module.exports =')), context);

  const dashboard = await context.getDashboardData(1, 2026);
  assert.deepEqual([dashboard.totalOwed, dashboard.totalOwe, dashboard.owedCount, dashboard.oweCount], [12, 3, 1, 1]);
  const summary = await context.getUserFinancialSummary(1);
  const detail = await context.getExpensesForDate(1, date);
  for (const row of [dashboard.recentExpenses[0], summary.recent_expenses[0], detail.expenses[0]]) {
    assert.equal(JSON.parse(JSON.stringify(row)).purchase_date, date);
  }
});
