'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = fs.readFileSync(path.join(__dirname, '../public/js/planner-ui.js'), 'utf8');

test('planner pay: a bank is required only when the user has bank accounts', () => {
  assert.match(web, /if \(!bankId && hasBanks\) \{ toast\('Pick a bank to deduct from'/);
  assert.doesNotMatch(web, /if \(!bankId\) \{ toast/);
  assert.match(web, /No bank account added, so this is recorded as paid without changing any bank balance\./);
  assert.doesNotMatch(web, /Add a bank account first\. Payments are taken from a bank balance\./);
});

test('planner pay without a bank sends bank_account_id null, which the server accepts', () => {
  const ops = fs.readFileSync(path.join(__dirname, '../db/postgres-ops.js'), 'utf8');
  const start = ops.indexOf('async function payMonthlyPayment(');
  const body = ops.slice(start, ops.indexOf('\n}\n', start));
  assert.match(body, /if \(nextBankId && paid > 0\) await adjustBankBalance/);
  assert.doesNotMatch(body, /bank.*required/i);
});
