'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'db/postgres-core.js'), 'utf8');

function guardFn() {
  const start = core.indexOf('function yearGuardSql(');
  const end = core.indexOf('\n}\n', start) + 2;
  return vm.runInNewContext(`(${core.slice(start, end)})`);
}

test('EMI expenses pass the year guard up to 2100; other entries stop two years ahead', () => {
  const sql = guardFn()();
  const cap = new Date().getFullYear() + 2;
  assert.match(sql, new RegExp(`BETWEEN 2018 AND ${cap}`));
  assert.match(sql, /source = 'emi' AND EXTRACT\(YEAR FROM purchase_date\)::int BETWEEN 2018 AND 2100/);
  assert.ok(sql.startsWith('(') && sql.endsWith(')'), 'wrapped so AND/OR around it stays correct');
  assert.match(guardFn()('e'), /e\.source = 'emi' AND EXTRACT\(YEAR FROM e\.purchase_date\)/);
});

test('expense list and dashboard years use the shared guard, not their own cap', () => {
  assert.match(core, /let where = \[`user_id = \$1`, yearGuardSql\('e'\)\];/);
  assert.doesNotMatch(core, /BETWEEN 2018 AND \$2 AND deleted_at IS NULL/);
});

test('every EMI installment becomes an expense, however long the loan', () => {
  const fin = fs.readFileSync(path.join(root, 'db/postgres-finance.js'), 'utf8');
  const start = fin.indexOf('async function insertEmiExpenses(');
  const body = fin.slice(start, fin.indexOf('\n}\n', start));
  assert.match(body, /for \(const inst of installments\)/);
  assert.doesNotMatch(body, /slice\(0, *\d+\)\s*\)\s*{/);
});

test('web year filter lists later years that have entries', () => {
  const src = fs.readFileSync(path.join(root, 'public/js/utils.js'), 'utf8').replace(/\r\n/g, '\n');
  const start = src.indexOf('function getYears(');
  const getYears = vm.runInNewContext(`(${src.slice(start, src.indexOf('\n}\n', start) + 2)})`);
  const y = new Date().getFullYear();
  const years = getYears([y + 3, y + 2, 2026, 'x']);
  assert.equal(years[0], y + 3);
  assert.ok(years.includes(y + 2) && years.includes(y + 1) && years.includes(2018));
  assert.equal(new Set(years).size, years.length);
  assert.deepEqual(getYears(), getYears([]));
});
