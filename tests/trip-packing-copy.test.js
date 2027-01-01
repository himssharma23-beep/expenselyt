const test = require('node:test');
const assert = require('node:assert/strict');

// trip-checklist.js is a browser script; its copy helper is exported for Node.
const { tripPackingItemsToCopy } = require('../public/js/trip-checklist.js');

test('copying packing items skips ones already listed and repeats', () => {
  const source = [{ title: 'Passport' }, { title: '  charger ' }, { title: 'Sunscreen' }, { title: 'sunscreen' }, { title: '' }, { title: 'Power   bank' }];
  const current = [{ title: 'passport' }, { title: 'power bank' }];
  assert.deepEqual(tripPackingItemsToCopy(source, current), ['charger', 'Sunscreen']);
  assert.deepEqual(tripPackingItemsToCopy(source, []), ['Passport', 'charger', 'Sunscreen', 'Power   bank']);
  assert.deepEqual(tripPackingItemsToCopy([], current), []);
});
