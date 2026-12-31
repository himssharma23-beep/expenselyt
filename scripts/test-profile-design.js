// Renders the Profile settings pop-up with sample data in a headless browser and checks the hero, tabs,
// unsaved-changes state, validation, the save calls, the device list (groups, inactive logout), the typed
// account-delete confirm and the phone layout.
// Usage: node scripts/test-profile-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/profile-ui.js');

const NOW = Date.parse('2026-12-30T20:15:00Z');
// Pure helpers.
{
  assert.equal(ui.initials('Himanshu Sharma'), 'HS');
  assert.equal(ui.initials(''), 'U');
  assert.equal(ui.pwStrength(''), 0);
  assert.equal(ui.pwStrength('abc'), 1);
  assert.equal(ui.pwStrength('abcdef'), 1);
  assert.equal(ui.pwStrength('Abcdefghij'), 3);
  assert.equal(ui.pwStrength('Abcdefgh1!'), 4);
  assert.ok(ui.phoneOk('+91 98765 43210'));
  assert.ok(!ui.phoneOk('+91 987'));
  assert.equal(ui.relTime('2026-12-30T20:05:00Z', NOW), '10 min ago');
  assert.equal(ui.relTime('2026-12-27T20:15:00Z', NOW), '3 days ago');
  assert.ok(ui.isStale({ last_seen_at: '2026-07-04T21:16:00Z' }, NOW));
  assert.ok(!ui.isStale({ current: true, last_seen_at: '2026-07-04T21:16:00Z' }, NOW));
  const g = ui.groupSessions([{ kind: 'browser', last_seen_at: '2026-12-30T20:00:00Z' }, { kind: 'mobile', created_at: '2026-05-01T08:00:00Z' }], NOW);
  assert.deepEqual([g.web.length, g.mobile.length, g.stale.length, g.total], [1, 1, 1, 2]);
  assert.equal(ui.validate({ name: ' ', email: 'a@b.co' }).tab, 'profile');
  assert.equal(ui.validate({ name: 'A', email: 'nope' }).error, 'Enter a valid email');
  assert.equal(ui.validate({ name: 'A', email: 'a@b.co', mobile: '12' }).error, 'Mobile number looks incomplete');
  assert.equal(ui.validate({ name: 'A', email: 'a@b.co', new1: 'abcdef', new2: 'abcdef' }).error, 'Enter your current password');
  assert.equal(ui.validate({ name: 'A', email: 'a@b.co', cur0: 'x', new1: 'abc', new2: 'abc' }).tab, 'sec');
  assert.equal(ui.validate({ name: 'A', email: 'a@b.co', cur0: 'x', new1: 'abcdef', new2: 'abcdeg' }).error, 'New passwords don’t match');
  assert.equal(ui.validate({ name: 'A', email: 'a@b.co', mobile: '+91 98765 43210', cur0: 'x', new1: 'abcdef', new2: 'abcdef' }), null);
}

// app.js no longer carries the old copies; the module loads before app.js.
{
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  for (const n of ['showProfileSettings', 'saveProfileSettings', 'deleteOwnAccount', 'loadProfileWhatsAppOptIn', 'renderActiveLoginSessions', 'loadActiveLoginSessions', 'logoutSingleDevice', 'logoutOtherDevices', 'uploadCurrentProfilePhoto', 'formatAuditMeta', 'formatSessionStamp']) {
    assert.ok(!new RegExp(`^(async )?function ${n}\\(`, 'm').test(app), `app.js no longer defines ${n}`);
  }
  assert.ok(app.includes('onclick="showProfileSettings()"'), 'sidebar still opens the pop-up');
  const html = fs.readFileSync('views/app.html', 'utf8');
  assert.ok(html.indexOf('/js/profile-ui.js') > 0 && html.indexOf('/js/profile-ui.js') < html.indexOf('/js/app.js'), 'profile-ui.js loads before app.js');
  assert.ok(html.includes('/css/profile.css'), 'profile.css is linked');
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modalOverlay" class="overlay" style="display:none"><div id="modalContent" class="modal"></div></div>');
    for (const css of ['app.css', 'profile.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `
      const iso = (d) => new Date(Date.now() - d * 864e5).toISOString();
      var currentTab = 'expenses', _incomePref = false, loadedExpenses = 0;
      var _currentUser = { id: 1, display_name: 'Himanshu Sharma', username: 'him', email: 'him@example.com', mobile: '', role: 'admin', currency_code: 'INR', avatar_url: '', created_at: '2026-03-25T10:00:00Z', updated_at: '2026-08-10T10:00:00Z', updated_by: 1 };
      window._currentUser = _currentUser;
      window.__calls = []; window.__toasts = []; window.__confirm = true;
      window.__wa = { success: true, server: true, optin: { mobile_valid: false, opted_in: false, mobile_suffix: '' } };
      window.__sessions = [
        { id: 'w1', kind: 'browser', label: 'Chrome on Windows', subtitle: 'Chrome - Windows', current: true, created_at: iso(35), last_seen_at: iso(0) },
        { id: 'w2', kind: 'browser', label: 'Safari on macOS', subtitle: 'Safari - macOS', created_at: iso(60), last_seen_at: iso(0.02) },
        { id: 'm1', kind: 'mobile', label: 'iOS app', subtitle: 'Expense Lite AI Mobile - ios', created_at: iso(70), last_seen_at: iso(3) },
        { id: 'm2', kind: 'mobile', label: 'Android app', subtitle: 'Expense Lite AI Mobile - android', created_at: iso(200), last_seen_at: iso(180) },
      ];
      function getShowExpensePageIncomeHistoryPreference(){ return _incomePref; }
      function setShowExpensePageIncomeHistoryPreference(v){ _incomePref = !!v; }
      function getCurrencyPrefsForCode(c, l){ return { currency_code: c, locale_code: l || 'en-IN' }; }
      function setCurrencyPrefs(){}
      function loadExpenses(){ loadedExpenses++; }
      async function refreshCurrentUser(){ return _currentUser; }
      function toast(m, t){ window.__toasts.push([m, t]); }
      confirmDialog = async () => window.__confirm;
      async function api(url, opts = {}) {
        const method = opts.method || 'GET';
        window.__calls.push([method, url, opts.body || null]);
        if (url === '/api/auth/sessions') return { success: true, sessions: window.__sessions, summary: { total: window.__sessions.length } };
        if (url === '/api/auth/logout-session') { window.__sessions = window.__sessions.filter(s => s.id !== opts.body.session_id); return { success: true }; }
        if (url === '/api/auth/logout-other-sessions') { const n = window.__sessions.length - 1; window.__sessions = window.__sessions.filter(s => s.current); return { success: true, revoked_count: n }; }
        if (url === '/api/live-split/whatsapp' && method === 'GET') return window.__wa;
        if (url === '/api/live-split/whatsapp') { window.__wa = { success: true, server: true, optin: { mobile_valid: true, opted_in: opts.body.enabled, mobile_suffix: '3210' } }; return window.__wa; }
        if (url === '/api/auth/profile' && method === 'PUT') { Object.assign(_currentUser, { display_name: opts.body.display_name, email: opts.body.email, mobile: opts.body.mobile, currency_code: opts.body.currency_code }); return { success: true, user: _currentUser }; }
        if (url === '/api/auth/change-password') return opts.body.current_password === 'bad' ? { error: 'Current password is incorrect' } : { success: true };
        if (url === '/api/auth/profile' && method === 'DELETE') return { success: true, redirect: '#deleted' };
        return { success: true };
      }
    ` });
    await page.addScriptTag({ path: 'public/js/profile-ui.js' });
    const settle = () => page.evaluate(() => new Promise((r) => setTimeout(r, 30)));
    const text = (sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, ' ').trim());
    const type = async (sel, val) => { await page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, val); };

    await page.evaluate(() => showProfileSettings());
    await settle();
    // Hero, tabs, idle footer.
    assert.equal(await text('#prfHeroName'), 'Himanshu Sharma');
    assert.equal(await text('#prfHeroMail'), 'him@example.com · Admin');
    assert.deepEqual(await page.$$eval('.prf-chip', (els) => els.map((x) => x.textContent)), ['Admin', 'INR', 'Since 25 Mar 2026']);
    assert.equal(await text('#prfHeroAv'), 'HS');
    assert.deepEqual(await page.$$eval('#prfTabs button', (els) => els.map((x) => x.textContent)), ['Profile', 'Security', 'Devices · 4', 'Preferences']);
    assert.equal(await text('#prfStat'), 'All changes saved');
    assert.equal(await text('#prfCancel'), 'Close');
    assert.ok(await page.$eval('#prfSave', (b) => b.classList.contains('is-idle')));
    // WhatsApp row is disabled until a valid number is saved.
    assert.ok(await page.$eval('#pfWhatsAppOptInToggle', (b) => b.disabled));
    assert.match(await text('#pfWhatsAppOptIn'), /Save a valid mobile number above first/);
    assert.equal(await text('#prfPicL'), 'No picture — initials shown');
    assert.ok(await page.$eval('#prfPicRm', (b) => b.hidden));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'profile-desktop.png') });

    // Editing marks the form dirty and live-updates the hero.
    await type('#pfName', 'Himanshu S');
    assert.equal(await text('#prfStat'), 'Unsaved changes');
    assert.equal(await text('#prfCancel'), 'Discard');
    assert.equal(await text('#prfHeroName'), 'Himanshu S');
    // Invalid mobile → inline error, stays on Profile, nothing saved.
    await type('#pfMobile', '+91 98');
    await page.click('#prfSave');
    await settle();
    assert.equal(await text('#prfStat'), 'Mobile number looks incomplete');
    assert.ok(!(await page.evaluate(() => window.__calls.some((c) => c[0] === 'PUT'))));
    await type('#pfMobile', '+91 98765 43210');

    // Security tab: meter + mismatch, then validation sends you there.
    await page.click('#prfTabs [data-ptab="sec"]');
    assert.ok(await page.$eval('[data-pane="profile"]', (p) => p.hidden));
    assert.equal(await text('#prfMeterL'), 'Leave blank to keep current');
    await type('#pfNewPwd', 'Abcdefgh1!');
    assert.equal(await text('#prfMeterL'), 'Strong');
    await type('#pfConfirmPwd', 'Abcdefgh1?');
    assert.equal(await text('#prfMeterL'), 'Passwords don’t match');
    await page.click('#prfShowPw');
    assert.equal(await page.$eval('#pfNewPwd', (i) => i.type), 'text');
    await page.click('#prfTabs [data-ptab="profile"]');
    await page.click('#prfSave');
    await settle();
    assert.equal(await text('#prfStat'), 'Enter your current password');
    assert.ok(!(await page.$eval('[data-pane="sec"]', (p) => p.hidden)), 'jumps to Security');
    // Audit block.
    assert.match(await page.$eval('.prf-audit', (el) => el.innerText.replace(/\s+/g, ' ')), /Created 25 Mar 2026 Modified 10 Aug 2026 by #1 Deleted Not deleted/);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'profile-security.png') });

    // Wrong current password → server error shown, profile already saved.
    await type('#pfCurrentPwd', 'bad');
    await type('#pfConfirmPwd', 'Abcdefgh1!');
    await page.click('#prfSave');
    await settle();
    assert.equal(await text('#prfStat'), 'Current password is incorrect');
    const put = await page.evaluate(() => window.__calls.find((c) => c[0] === 'PUT'));
    assert.deepEqual(put[2], { display_name: 'Himanshu S', email: 'him@example.com', mobile: '+91 98765 43210', avatar_url: '', currency_code: 'INR', locale_code: 'en-IN' });

    // Good password → save re-opens with a clean state and the same tab.
    await type('#pfCurrentPwd', 'right');
    await page.click('#prfSave');
    await settle();
    assert.equal(await text('#prfStat'), 'All changes saved');
    assert.ok(!(await page.$eval('[data-pane="sec"]', (p) => p.hidden)));
    assert.equal(await page.$eval('#pfNewPwd', (i) => i.value), '');
    const pw = await page.evaluate(() => window.__calls.filter((c) => c[1] === '/api/auth/change-password').pop());
    assert.deepEqual(pw[2], { current_password: 'right', new_password: 'Abcdefgh1!' });
    assert.deepEqual(await page.evaluate(() => window.__toasts.pop()), ['Profile saved · password changed', 'success']);
    assert.equal(await page.evaluate(() => loadedExpenses), 1);

    // Preferences switch is part of Save.
    await page.click('#prfTabs [data-ptab="pref"]');
    await page.click('#pfShowExpenseIncomeHistory');
    assert.equal(await page.$eval('#pfShowExpenseIncomeHistory', (b) => b.getAttribute('aria-checked')), 'true');
    assert.equal(await text('#prfStat'), 'Unsaved changes');
    await page.click('#prfSave');
    await settle();
    assert.equal(await page.evaluate(() => _incomePref), true);
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'PUT').length), 1, 'pref-only save does not PUT the profile');

    // WhatsApp toggle saves straight away once the number is saved.
    await page.evaluate(() => { window.__wa = { success: true, server: true, optin: { mobile_valid: true, opted_in: false, mobile_suffix: '3210' } }; showProfileSettings(); });
    await settle();
    assert.ok(!(await page.$eval('#pfWhatsAppOptInToggle', (b) => b.disabled)));
    await page.click('#pfWhatsAppOptInToggle');
    await settle();
    assert.equal(await page.$eval('#pfWhatsAppOptInToggle', (b) => b.getAttribute('aria-checked')), 'true');
    assert.match(await text('#pfWhatsAppOptIn'), /…3210/);

    // Picture: chosen file previews and shows Remove; Remove clears it.
    await page.evaluate(() => { const dt = new DataTransfer(); const b = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQCrvvDLAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0)); dt.items.add(new File([b], 'me.png', { type: 'image/png' })); const i = document.getElementById('pfPhoto'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle();
    assert.equal(await text('#prfPicL'), 'me.png — save to upload');
    assert.ok(await page.$eval('#prfHeroAv img', (img) => img.src.startsWith('blob:')));
    await page.click('#prfPicRm');
    assert.equal(await text('#prfPicL'), 'No picture — initials shown');
    assert.equal(await text('#prfStat'), 'All changes saved');

    // Devices: groups, tags, inactive + others logout.
    await page.click('#prfTabs [data-ptab="dev"]');
    assert.deepEqual(await page.$$eval('.prf-grp > .prf-sec', (els) => els.map((x) => x.textContent)), ['BROWSERS · 2', 'MOBILE APP · 2']);
    assert.deepEqual(await page.$$eval('.prf-counts > span', (els) => els.map((x) => x.textContent)), ['Active logins 4', 'Browser 2', 'Mobile 2']);
    assert.match(await text('.prf-dev.is-cur'), /THIS DEVICE/);
    assert.match(await text('.prf-dev.is-cur'), /Log out here/);
    assert.equal(await page.$$eval('.prf-tag.is-amb', (els) => els.map((x) => x.textContent).join()), 'Inactive 6 mo');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'profile-devices.png') });
    await page.click('.prf-dev-bar .prf-amb');
    await settle();
    assert.equal(await text('#prfTabs [data-ptab="dev"]'), 'Devices · 3');
    assert.equal(await page.$$eval('.prf-tag.is-amb', (els) => els.length), 0);
    await page.click('.prf-dev-bar .prf-red');
    await settle();
    assert.equal(await text('#prfTabs [data-ptab="dev"]'), 'Devices · 1');
    assert.equal(await page.$('.prf-dev-bar .prf-red'), null, 'no “others” button once alone');

    // Typed delete confirm.
    await page.click('#prfTabs [data-ptab="sec"]');
    await page.click('#prfDelAsk');
    assert.ok(await page.$eval('#prfDelYes', (b) => b.disabled));
    await type('#prfDelIn', 'delete');
    assert.ok(await page.$eval('#prfDelYes', (b) => b.disabled));
    await type('#prfDelIn', 'DELETE');
    assert.ok(!(await page.$eval('#prfDelYes', (b) => b.disabled)));
    await page.click('#prfDelYes');
    await settle();
    assert.ok(await page.evaluate(() => window.__calls.some((c) => c[0] === 'DELETE' && c[1] === '/api/auth/profile')));

    // Phone layout: nothing wider than the screen.
    await page.evaluate(() => showProfileSettings('dev'));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await settle();
    for (const tab of ['profile', 'sec', 'dev', 'pref']) {
      await page.click(`#prfTabs [data-ptab="${tab}"]`);
      const wide = await page.evaluate(() => [...document.querySelectorAll('#modalContent *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.offsetParent).map((el) => el.className || el.tagName));
      assert.deepEqual(wide.filter((c) => !/prf-tabs|prf-file/.test(String(c))), [], `no overflow on ${tab}`);
      if (shotDir) await page.screenshot({ path: path.join(shotDir, `profile-phone-${tab}.png`) });
    }
    assert.equal(await page.$eval('.prf-dev-m', (el) => getComputedStyle(el).display), 'none');

    assert.deepEqual(errors, []);
    console.log('profile design test passed');
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err); process.exit(1); });
