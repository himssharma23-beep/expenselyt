const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSocietyPdfHtml } = require('../utils/shared-pdf-html');

test('function PDF reconciles contributions and payments by bank, including historical entries', () => {
  const detail = { functions: [
    { id: 1, bank_accounts: ['Other function'] },
    {
      id: 2,
      bank_accounts: ['A & B', 'Unused'],
      contributors: [
        { amount: 50.10, bank_name: 'A & B' },
        { amount: 30.20, bank_name: 'A & B' },
        { amount: 10 },
      ],
      expenses: [
        { amount: 5.25, bank_name: 'A & B' },
        { amount: 15, bank_name: 'Former bank' },
        { amount: 2 },
      ],
    },
  ] };
  const html = buildSocietyPdfHtml('function_detail', detail, { function_id: 2 });
  assert.doesNotMatch(html, /Other function/);
  assert.match(html, /Received in/);
  assert.match(html, /Paid from/);
  const summary = html.slice(html.indexOf('Bank Summary'), html.indexOf('Function Details'));
  const rows = [...summary.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1).map(match =>
    [...match[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(cell => cell[1].replace(/₹/g, '')));
  assert.deepEqual(rows, [
    ['A &amp; B', '80.30', '5.25', '75.05'],
    ['Unused', '0.00', '0.00', '0.00'],
    ['Unassigned', '10.00', '2.00', '8.00'],
    ['Former bank', '0.00', '15.00', '-15.00'],
  ]);
});
