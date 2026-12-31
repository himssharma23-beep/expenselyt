'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { EFFECTIVE_PLAN_ID_SQL } = require('../db/effective-plan');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('effective plan: latest active subscription, else the free signup plan', () => {
  assert.match(EFFECTIVE_PLAN_ID_SQL, /COALESCE/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /es\.user_id = \$1/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /es\.status = 'active'/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /es\.end_date IS NULL OR es\.end_date >= CURRENT_DATE/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /ORDER BY es\.id DESC\s+LIMIT 1/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /ep\.is_free = TRUE AND ep\.is_active = TRUE/);
  assert.match(EFFECTIVE_PLAN_ID_SQL, /ORDER BY ep\.auto_assign_on_signup DESC/);
});

test('no access query adds up every free plan and every subscription any more', () => {
  for (const rel of ['db/postgres-auth.js', 'db/postgres-ops.js', 'utils/live-split-whatsapp.js']) {
    const src = read(rel);
    assert.doesNotMatch(src, /is_free\s*=\s*TRUE AND p\.is_active\s*=\s*TRUE\)\s*OR s\.id IS NOT NULL/, rel);
    assert.match(src, /EFFECTIVE_PLAN_ID_SQL/, rel);
  }
});

test('pages, AI modes, Live Split, WhatsApp and voice AI all read the effective plan', () => {
  const auth = read('db/postgres-auth.js');
  const body = (name) => {
    const start = auth.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, name);
    const next = auth.indexOf('\nasync function ', start + 10);
    return auth.slice(start, next < 0 ? undefined : next);
  };
  for (const name of ['getUserAccessiblePages', 'getUserAiLookupModes', 'getUserLiveSplitAccess', 'getUserVoiceAiAccess']) {
    assert.match(body(name), /p\.id = \$\{EFFECTIVE_PLAN_ID_SQL\}/, name);
  }
  assert.match(read('utils/live-split-whatsapp.js'), /p\.id = \$\{EFFECTIVE_PLAN_ID_SQL\}/);
});

test('Tenants needs its own plan page; having Societies is not enough', () => {
  const app = read('public/js/app.js');
  assert.doesNotMatch(app, /tab === 'tenants'\) return _accessiblePages\.includes\('tenants'\) \|\| _accessiblePages\.includes\('societies'\)/);
});
