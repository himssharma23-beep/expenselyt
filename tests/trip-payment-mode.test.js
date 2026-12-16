const { test } = require('node:test');
const assert = require('node:assert/strict');
const trips = new Map();
const expenses = new Map();
const bankPayments = [];
const cardPayments = [];
const query = async (sql, args = []) => {
  const rows = [];
  if (sql.includes('INSERT INTO trips (')) {
    const id = trips.size + 1;
    const trip = { id, user_id: args[0], destination: args[1], start_date: args[2], status: args[4], show_payment_mode: args[9] };
    trips.set(id, trip);
    rows.push(trip);
  } else if (sql.includes('SELECT * FROM trips WHERE')) {
    const trip = trips.get(args[0]);
    if (trip?.user_id === args[1]) rows.push(trip);
  } else if (sql.includes('UPDATE trips') && sql.includes('show_payment_mode')) {
    const trip = trips.get(args[8]);
    trip.show_payment_mode = args[10] ?? trip.show_payment_mode;
  } else if (sql.includes('INSERT INTO trip_expenses (')) {
    const id = expenses.size + 1;
    const entry = { id, trip_id: args[0], amount: args[4], bank_account_id: args[15], card_id: args[16] };
    expenses.set(id, entry);
    rows.push(entry);
  } else if (sql.includes('SELECT * FROM trip_expenses WHERE')) {
    rows.push(expenses.get(args[0]));
  } else if (sql.includes('UPDATE trip_expenses')) {
    const entry = expenses.get(args[17]);
    Object.assign(entry, { bank_account_id: args[14], card_id: args[15] });
  }
  return { rows };
};
for (const [name, exports] of [
  ['../db/postgres', { query, withTransaction: fn => fn({ query }) }],
  ['../db/postgres-billing', { getCcTxnBySource: async () => null, addCcTxn: async (_, payment) => cardPayments.push(payment) }],
  ['../db/source-bank-payment', { syncSourceBankPayment: async (_, adjust, payment) => bankPayments.push(payment) }],
]) require.cache[require.resolve(name)] = { loaded: true, exports };
const { createTrip, updateTrip, addTripExpense, updateTripExpense } = require('../db/postgres-core');

test('payment mode is per trip, defaults on, and hiding it keeps existing payment links', async () => {
  const input = { destination: 'Bangkok', start_date: '2026-12-16' };
  const visible = await createTrip(7, input);
  const hidden = await createTrip(7, { ...input, show_payment_mode: false });
  assert.equal(trips.get(visible).show_payment_mode, true);
  assert.equal(trips.get(hidden).show_payment_mode, false);
  await updateTrip(7, hidden, { notes: 'New dates' });
  assert.equal(trips.get(hidden).show_payment_mode, false);
  const item = { details: 'Taxi', amount: 100, expense_date: input.start_date, bank_account_id: 11 };
  await addTripExpense(7, hidden, item);
  assert.equal(bankPayments.at(-1).bankId, null);
  const id = await addTripExpense(7, visible, item);
  assert.equal(bankPayments.at(-1).bankId, 11);
  const card = { ...item, bank_account_id: null, card_id: 12 };
  await addTripExpense(7, hidden, card);
  assert.equal(cardPayments.length, 0);
  const cardId = await addTripExpense(7, visible, card);
  await updateTrip(7, visible, { show_payment_mode: false });
  await updateTripExpense(7, cardId, { ...item, bank_account_id: null, card_id: null });
  assert.equal(expenses.get(cardId).card_id, 12);
  assert.equal(cardPayments.at(-1).card_id, 12);
  await updateTripExpense(7, id, { ...item, details: 'Airport taxi', bank_account_id: null });
  assert.equal(expenses.get(id).bank_account_id, 11);
  assert.equal(bankPayments.at(-1).bankId, 11);
  await updateTrip(7, hidden, { show_payment_mode: true });
  await addTripExpense(7, hidden, item);
  assert.equal(bankPayments.at(-1).bankId, 11);
  await assert.rejects(addTripExpense(8, visible, item), /Trip not found/);
});
