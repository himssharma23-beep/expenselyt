'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const T = require('../public/js/theme-colors');
const root = path.join(__dirname, '..');

const lum = (hex) => {
  const p = T.parse(hex);
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(p.r) + 0.7152 * f(p.g) + 0.0722 * f(p.b);
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('six themes, Forest by default; unknown ids fall back to Forest', () => {
  assert.deepEqual(T.IDS, ['forest', 'midnight', 'ocean', 'plum', 'paper', 'graphite']);
  assert.equal(T.normalizeTheme('OCEAN'), 'ocean');
  assert.equal(T.normalizeTheme('neon'), 'forest');
  assert.equal(T.normalizeTheme(null), 'forest');
});

test('Forest leaves every colour exactly as written', () => {
  for (const c of ['#145A3C', '#fff', 'rgba(0,0,0,.2)', '#F2CD72']) assert.equal(T.mapColor(c, 'forest', 'bg'), c);
});

test('light themes move the brand green and gold, keep greys, reds and money-in green', () => {
  assert.equal(T.mapColor('#145A3C', 'ocean', 'bg'), '#142E5A');
  assert.equal(T.mapColor('#FFFFFF', 'ocean', 'bg'), '#FFFFFF');
  assert.equal(T.mapColor('#1A1D24', 'plum', 'fg'), '#1A1D24');
  assert.equal(T.mapColor('#C94444', 'paper', 'fg'), '#C94444');
  assert.equal(T.mapColor('#1D8A52', 'ocean', 'fg'), '#1D8A52', 'positive amounts stay green');
  assert.notEqual(T.mapColor('#F2CD72', 'plum', 'bg'), '#F2CD72');
  assert.match(T.mapColor('rgba(20,90,60,.1)', 'ocean', 'bg'), /^rgba\(\d+, \d+, \d+, 0\.1\)$/);
});

test('Midnight: dark surfaces, light text, cards a step above the page, readable pairs', () => {
  const page = T.mapColor('#F4F5F7', 'midnight', 'bg');
  const card = T.mapColor('#FFFFFF', 'midnight', 'bg');
  const text = T.mapColor('#1A1D24', 'midnight', 'fg');
  const muted = T.mapColor('#5F6B7A', 'midnight', 'fg');
  assert.ok(lum(page) < 0.03 && lum(card) < 0.03, 'surfaces are dark');
  assert.ok(lum(card) > lum(page), 'cards are lighter than the page');
  assert.ok(contrast(text, card) >= 7, 'body text');
  assert.ok(contrast(muted, card) >= 4.5, 'secondary text');
  assert.ok(contrast(T.mapColor('#145A3C', 'midnight', 'fg'), card) >= 4.5, 'brand green text');
  assert.ok(contrast(T.mapColor('#FFFFFF', 'midnight', 'fg'), T.mapColor('#145A3C', 'midnight', 'bg')) >= 4.5, 'white on a green button');
  assert.equal(T.mapColor('#F2CD72', 'midnight', 'bg'), '#F2CD72', 'gold buttons stay gold');
  assert.equal(T.mapColor('rgba(0,0,0,.2)', 'midnight', 'shadow'), 'rgba(0,0,0,.2)');
});

test('roles come from the CSS property or the variable name', () => {
  assert.equal(T.roleForProperty('background-color'), 'bg');
  assert.equal(T.roleForProperty('border-top'), 'border');
  assert.equal(T.roleForProperty('color'), 'fg');
  assert.equal(T.roleForProperty('box-shadow'), 'shadow');
  assert.equal(T.roleForProperty('backgroundColor'), 'bg');
  assert.equal(T.roleForProperty('borderBottomColor'), 'border');
  assert.equal(T.roleForProperty('--t2'), 'fg');
  assert.equal(T.roleForProperty('--bg'), 'bg');
  assert.equal(T.roleForProperty('--border-l'), 'border');
});

test('mapValue recolours gradients and leaves words like white-space alone', () => {
  const v = T.mapValue('linear-gradient(180deg, #1B5E3F 0%, #164E35 100%)', 'plum', 'bg');
  assert.doesNotMatch(v, /#1B5E3F|#164E35/);
  assert.match(v, /^linear-gradient\(180deg, #[0-9A-F]{6} 0%, #[0-9A-F]{6} 100%\)$/);
});

test('theme stylesheets are generated and up to date', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/build-themes.js'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || 'run node scripts/build-themes.js');
  for (const id of T.IDS.filter((x) => x !== 'forest')) {
    const css = fs.readFileSync(path.join(root, `public/css/themes/${id}.css`), 'utf8');
    assert.match(css, new RegExp(`html\\[data-theme="${id}"\\]`));
    assert.doesNotMatch(css, /url\(/, 'no relative urls copied into /css/themes/');
  }
});

test('the build keeps a state rule after its base rule (selected tab beats plain tab)', () => {
  const css = fs.readFileSync(path.join(root, 'public/css/themes/ocean.css'), 'utf8');
  const base = css.indexOf('html[data-theme="ocean"] .dsh-seg button {');
  const on = css.indexOf('html[data-theme="ocean"] .dsh-seg button.on {');
  assert.ok(base > 0 && on > base, 'both rules are repeated, in source order');
  assert.match(css.slice(on, css.indexOf('}', on)), /color: #fff/);
});

test('app page loads the theme scripts after every stylesheet', () => {
  const html = fs.readFileSync(path.join(root, 'views/app.html'), 'utf8');
  const lastCss = html.lastIndexOf('rel="stylesheet"');
  assert.ok(html.indexOf('/js/theme-colors.js') > lastCss);
  assert.ok(html.indexOf('/js/theme-runtime.js') > html.indexOf('/js/theme-colors.js'));
  assert.ok(html.indexOf('/js/theme-runtime.js') < html.indexOf('</head>'));
  assert.match(fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8'), /AppTheme\.syncFromUser\(user\)/);
});

test('profile shows six theme tiles with the current one selected', () => {
  global.window = { AppTheme: { current: 'plum', themes: T.THEMES } };
  delete require.cache[require.resolve('../public/js/profile-ui.js')];
  const ui = require('../public/js/profile-ui.js');
  const html = ui.themeTiles();
  assert.equal((html.match(/data-theme-id=/g) || []).length, 6);
  assert.match(html, /class="prf-theme on" role="radio" aria-checked="true" data-theme-id="plum"/);
  assert.match(html, /data-theme-keep/);
  assert.match(html, /Midnight <em>DARK<\/em>/);
  delete global.window;
});

test('server stores the theme per user and returns it with /api/auth/me', () => {
  const auth = fs.readFileSync(path.join(root, 'routes/auth.js'), 'utf8');
  assert.match(auth, /router\.put\('\/api\/auth\/theme', requireAuth/);
  assert.match(auth, /ui_theme: uiTheme/);
  const db = fs.readFileSync(path.join(root, 'db/user-theme.js'), 'utf8');
  assert.match(db, /if \(!IDS\.includes\(value\)\)/);
  assert.match(fs.readFileSync(path.join(root, 'db/schema.postgres.sql'), 'utf8'), /CREATE TABLE IF NOT EXISTS user_ui_prefs/);
});

test('icons take the theme colour; red, money-in green and brand marks keep theirs', () => {
  const hue = (hex) => {
    const p = T.parse(hex); const r = p.r / 255, g = p.g / 255, b = p.b / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  assert.equal(T.mapIconColor('#2F55B5', 'forest'), '#2F55B5');
  for (const [theme, want] of [['ocean', 216], ['plum', 262], ['paper', 16], ['graphite', 176], ['midnight', 158]]) {
    for (const c of ['#2F55B5', '#8E5BA8', '#B7791F']) assert.ok(Math.abs(hue(T.mapIconColor(c, theme, 'fg')) - want) < 4, `${c} in ${theme}`);
    assert.ok(Math.abs(hue(T.mapIconColor('#E8EEFB', theme, 'bg')) - want) < 6, `tile in ${theme}`);
    for (const keep of ['#1DA851', '#25D366', '#DB4437']) {
      assert.equal(T.mapIconColor(keep, theme), keep);
      assert.equal(T.mapColor(keep, theme, 'fg'), keep);
    }
    assert.equal(T.mapIconColor('#16A34A', theme), T.mapColor('#16A34A', theme, 'fg'));
  }
  assert.equal(T.mapIconColor('#B42318', 'ocean'), '#B42318');
  assert.equal(T.mapColor('#2F55B5', 'ocean', 'fg'), '#2F55B5'); // plain (non-icon) blue text is unchanged
});

test('theme stylesheets recolour icon rules only; each theme has its own tab logo', () => {
  const { isIconSelector, favicon } = require('../scripts/build-themes.js');
  assert.ok(isIconSelector('.trip-ledger-stat-blue .trip-ledger-stat-icon'));
  assert.ok(isIconSelector('.dsh-kpi.is-b .dsh-ti'));
  assert.ok(!isIconSelector('.cc-bar i.cc-warm'));
  assert.ok(!isIconSelector('.toast-warning .toast-icon'));
  assert.ok(!isIconSelector('.tenant-profile-metric.accent-blue'));
  const ocean = fs.readFileSync(path.join(root, 'public/css/themes/ocean.css'), 'utf8');
  assert.match(ocean, /\.trip-ledger-stat-amber \.trip-ledger-stat-icon \{ background: #E1EAF7; color: #1E5DBB; \}/);
  for (const t of T.THEMES.filter((x) => x.id !== 'forest')) {
    const file = path.join(root, 'public/favicons', `${t.id}.svg`);
    assert.equal(fs.readFileSync(file, 'utf8'), favicon(t.id));
    assert.doesNotMatch(favicon(t.id), /#3F8451|#44CF72/);
    assert.match(favicon(t.id), /#FFD56B/); // the gold arrow stays
  }
  const runtime = fs.readFileSync(path.join(root, 'public/js/theme-runtime.js'), 'utf8');
  assert.match(runtime, /\/favicons\/\$\{theme\}\.svg/);
  assert.match(runtime, /link\[rel~="icon"\]/);
  assert.match(runtime, /T\.mapIconValue\(value, theme/);
});
