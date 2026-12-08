const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

test('expense balances refresh from bank accounts and appear in account choices', async () => {
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  const source = app.slice(app.indexOf('function expenseBankName('), app.indexOf('async function loadExpenses()'));
  const container = { innerHTML: '' };
  const requests = [];
  const context = vm.createContext({
    _bankAccounts: [],
    api: () => new Promise(resolve => requests.push(resolve)),
    document: { getElementById: () => container },
    fmtCur: value => `$${Number(value).toFixed(2)}`,
    escHtml: text => text.replaceAll('&', '&amp;'),
  });
  vm.runInContext(source, context);
  assert.equal(context.renderExpenseBankBalances([]), '');

  const oldRefresh = context.refreshExpenseBanks();
  const refreshAfterSave = context.refreshExpenseBanks();
  requests[1]({ accounts: [
    { id: 1, bank_name: 'Bank & Co', account_name: 'Everyday', balance: '95.50', is_default: true },
    { id: 2, bank_name: 'Savings', balance: 0 },
  ] });
  await refreshAfterSave;
  requests[0]({ accounts: [{ id: 1, bank_name: 'Bank & Co', balance: 100 }] });
  await oldRefresh;

  assert.match(container.innerHTML, /Bank &amp; Co - Everyday<\/span><strong>\$95\.50/);
  assert.match(container.innerHTML, /Savings<\/span><strong>\$0\.00/);
  const options = context.expenseBankOptionsHtml(1, 'None');
  assert.match(options, /value="1" selected>Bank &amp; Co - Everyday \(Default\) · \$95\.50/);
  assert.match(options, /value="2" >Savings · \$0\.00/);
});
