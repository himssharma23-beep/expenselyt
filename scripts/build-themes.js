#!/usr/bin/env node
'use strict';

// Builds public/css/themes/<theme>.css for every theme except Forest (the colours the CSS is written in).
// Each file repeats only the declarations whose colours change, scoped to html[data-theme="<theme>"],
// so it loads after the app's stylesheets and recolours them. Run after editing any CSS:
//   node scripts/build-themes.js        (npm run build runs it too)
// --check exits 1 when a theme file is out of date (used by the tests).

const fs = require('fs');
const path = require('path');
const { THEMES, mapValue, mapIconValue, roleForProperty } = require('../public/js/theme-colors');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'css', 'themes');
const APP_HTML = path.join(ROOT, 'views', 'app.html');

// The stylesheets the app page loads, in page order.
function appStylesheets() {
  const html = fs.readFileSync(APP_HTML, 'utf8');
  const out = [];
  const re = /href="\/css\/([a-z0-9-]+\.css)(?:\?[^"]*)?"/g;
  let m;
  while ((m = re.exec(html))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

// ── A small CSS parser: rules, nested at-rules, comments and strings. ───────
function stripComments(css) {
  let out = '', i = 0, quote = '';
  while (i < css.length) {
    const c = css[i];
    if (quote) { out += c; if (c === '\\') { out += css[i + 1] || ''; i += 2; continue; } if (c === quote) quote = ''; i++; continue; }
    if (c === '"' || c === "'") { quote = c; out += c; i++; continue; }
    if (c === '/' && css[i + 1] === '*') { const end = css.indexOf('*/', i + 2); i = end < 0 ? css.length : end + 2; continue; }
    out += c; i++;
  }
  return out;
}

// Index of the brace that closes the one at `open`.
function matchBrace(css, open) {
  let depth = 0, quote = '';
  for (let i = open; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === '\\') { i++; continue; } if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
  }
  return css.length - 1;
}

function parse(css) {
  const nodes = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    const semi = css.indexOf(';', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim();
    // A statement at-rule (@import, @charset) before the next block.
    if (semi >= 0 && semi < open && css.slice(i, semi).trim().startsWith('@')) { i = semi + 1; continue; }
    const close = matchBrace(css, open);
    const body = css.slice(open + 1, close);
    if (head.startsWith('@')) {
      const name = head.slice(1).split(/[\s(]/)[0].toLowerCase();
      if (['media', 'supports', 'layer', 'container', 'document'].includes(name)) nodes.push({ type: 'at', head, children: parse(body) });
      // @keyframes, @font-face, @page: left as they are.
    } else if (head) {
      nodes.push({ type: 'rule', selector: head, body });
    }
    i = close + 1;
  }
  return nodes;
}

function splitTop(text, sep) {
  const parts = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { cur += c; if (c === '\\') { cur += text[++i] || ''; continue; } if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

function scopeSelector(sel, theme) {
  const root = `html[data-theme="${theme}"]`;
  return splitTop(sel, ',').map((s) => {
    s = s.trim();
    if (/^:root\b/.test(s)) return root + s.slice(5);
    if (/^html\b/.test(s)) return root + s.slice(4);
    return `${root} ${s}`;
  }).join(',\n');
}

const HAS_COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|\bwhite\b|\bblack\b/;
// Declarations whose values never hold a colour, even when a word like "white" appears (white-space: nowrap).
const SKIP_PROPS = /^(white-space|font|font-family|content|grid-template-areas|transition|animation|will-change|cursor|filter|backdrop-filter|mask|clip-path)$/i;

// Colour variables and their Forest values, from every rule that defines them (first one wins).
// A variable gets one value per theme, mapped for its usual job (text for --t1, background for --bg…).
// Where a declaration uses it for another job (background: var(--em)), the value mapped for that job is
// written in instead, which matters in Midnight where text and background versions differ.
const VARS = new Map();
function collectVars(nodes) {
  for (const n of nodes) {
    if (n.type === 'at') { collectVars(n.children); continue; }
    for (const raw of splitTop(n.body, ';')) {
      const idx = raw.indexOf(':');
      if (idx < 0) continue;
      const prop = raw.slice(0, idx).trim();
      const value = raw.slice(idx + 1).trim();
      if (/^--[\w-]+$/.test(prop) && !VARS.has(prop) && /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))$/.test(value)) VARS.set(prop, value);
    }
  }
}
const VAR_RE = /var\((--[\w-]+)\)/g;
// var(--x) written out as its Forest colour, so an icon rule can recolour it like a literal.
function forestVars(value) {
  return value.replace(/var\((--[\w-]+)\)/g, (m, name) => VARS.get(name) || m);
}
function resolveVars(value, theme, role) {
  if (role === 'auto' || role === 'shadow' || !VAR_RE.test(value)) return value;
  VAR_RE.lastIndex = 0;
  let changed = false;
  const next = value.replace(VAR_RE, (m, name) => {
    const forest = VARS.get(name);
    if (!forest) return m;
    const own = mapValue(forest, theme, roleForProperty(name));
    const wanted = mapValue(forest, theme, role);
    if (own === wanted) return m;
    changed = true;
    return wanted;
  });
  return changed ? next : value;
}

// Properties that paint. Inside a theme file every paint declaration of a rule is repeated, changed or
// not: the theme scope adds the same specificity to all of them, so the order the app's CSS relies on
// (.tab, then .tab.on) still holds. Repeating only the changed ones would let a recoloured base rule
// beat an untouched state rule.
const PAINT = /^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|box-shadow|text-shadow|caret-color|text-decoration(-color)?|column-rule(-color)?|accent-color|stop-color|-webkit-text-fill-color|-webkit-tap-highlight-color)$/i;

// Icon rules: the last part of every selector in the list names an icon (.trip-ledger-stat-icon,
// .dsh-qa-i, .skd-mh-ic…). Bare <i> and <svg> are left out: the app also uses them for bars and legend dots. Their decorative colours take the theme's icon colour (mapIconColor).
// Toasts, confirms and warnings keep their signal colours.
const ICON_CLASS = /(^|[-_])(ic|ico|icon|icons|i|ti|ticon|glyph|emoji|avatar-ic)$|^(ic|icon|ico)([-_]|$)/i;
const ICON_SKIP = /toast|confirm|warn|alert|overdue|error|danger|\bdel\b|-del\b|is-red|badge/i;
function isIconSelector(sel) {
  const parts = splitTop(sel, ',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return false;
  return parts.every((p) => {
    if (ICON_SKIP.test(p)) return false;
    const last = p.split(/[\s>+~]+/).filter(Boolean).pop() || '';
    const base = last.replace(/::?[\w-]+(\([^)]*\))?/g, '');
    const classes = (base.match(/\.[\w-]+/g) || []).map((c) => c.slice(1));
    return classes.some((c) => ICON_CLASS.test(c));
  });
}

function themeDecls(body, theme, icon = false) {
  const out = [];
  let changed = false;
  for (const raw of splitTop(body, ';')) {
    const idx = raw.indexOf(':');
    if (idx < 0) continue;
    const prop = raw.slice(0, idx).trim();
    let value = raw.slice(idx + 1).trim();
    if (!prop || !value || SKIP_PROPS.test(prop) || /url\(/i.test(value)) continue;
    const custom = /^--/.test(prop);
    if (custom ? !HAS_COLOR.test(value) : !PAINT.test(prop)) continue;
    const important = /!important\s*$/i.test(value);
    if (important) value = value.replace(/\s*!important\s*$/i, '');
    const role = roleForProperty(prop);
    const iconed = icon && !custom && role !== 'shadow' && role !== 'auto' ? mapIconValue(forestVars(value), theme, role === 'fg' ? 'fg' : 'bg') : value;
    const next = custom ? mapValue(value, theme, role) : mapValue(resolveVars(iconed, theme, role), theme, role);
    if (next !== value) changed = true;
    out.push(`${prop}: ${next}${important ? ' !important' : ''}`);
  }
  return changed || out.length ? out : [];
}

function emit(nodes, theme, indent = '') {
  let css = '';
  for (const n of nodes) {
    if (n.type === 'rule') {
      const decls = themeDecls(n.body, theme, isIconSelector(n.selector));
      if (decls.length) css += `${indent}${scopeSelector(n.selector, theme).replace(/\n/g, '\n' + indent)} { ${decls.join('; ')}; }\n`;
    } else {
      const inner = emit(n.children, theme, indent + '  ');
      if (inner) css += `${indent}${n.head} {\n${inner}${indent}}\n`;
    }
  }
  return css;
}

// Hand-written finishing touches the automatic mapping cannot guess: where a theme's menu differs in kind
// (Midnight's near-black menu, Paper's white menu), not just in hue.
const EXTRA = {
  midnight: `
html[data-theme="midnight"] { color-scheme: dark; }
html[data-theme="midnight"] .sidebar.sbx { background: linear-gradient(180deg, #0E1319 0%, #0B0F14 100%); --sbx-gold: #34D399; --sbx-mint: #6EE7B7; --sbx-fg: #C9D1DC; }
html[data-theme="midnight"] .sbx-add, html[data-theme="midnight"] .sbx-row.on .sbx-ic { color: #062A1C; }
html[data-theme="midnight"] .sbx-pill.is-gold { color: #062A1C; }
html[data-theme="midnight"] .dsh-qa-i.is-gold { color: #173F2C; }
html[data-theme="midnight"] .app-mobile-topbar { background: #0E1319; }
html[data-theme="midnight"] input, html[data-theme="midnight"] select, html[data-theme="midnight"] textarea { color-scheme: dark; }
`,
  paper: `
html[data-theme="paper"] .sidebar.sbx { background: #FFFFFF; color: #2A2520; border-right: 1px solid #ECE6DE; --sbx-gold: #C2532B; --sbx-mint: #8F3A1A; --sbx-fg: #4A423B; --sbx-line: rgba(42,37,32,.1); }
html[data-theme="paper"] .sbx-ib { background: rgba(42,37,32,.05); color: #2A2520; }
html[data-theme="paper"] .sbx-ib:hover, html[data-theme="paper"] .sbx-row:hover, html[data-theme="paper"] .sbx-help:hover, html[data-theme="paper"] .sbx-me:hover, html[data-theme="paper"] .sbx-pin:hover { background: rgba(42,37,32,.06); }
html[data-theme="paper"] .sbx-row.on { background: #F6E7DF; }
html[data-theme="paper"] .sbx-ic { background: rgba(42,37,32,.05); color: #6B6259; }
html[data-theme="paper"] .sbx-add, html[data-theme="paper"] .sbx-row.on .sbx-ic, html[data-theme="paper"] .sbx-pill.is-gold { color: #FFFFFF; }
html[data-theme="paper"] .sbx-pill.is-soft { background: rgba(42,37,32,.08); color: #2A2520; }
html[data-theme="paper"] .sbx-me { background: rgba(42,37,32,.04); color: #2A2520; }
html[data-theme="paper"] .sbx-dot.is-soft { background: #6B6259; }
html[data-theme="paper"] .sbx-nav::-webkit-scrollbar-thumb { background: rgba(42,37,32,.18); }
html[data-theme="paper"] .sidebar.sbx * { border-color: rgba(42,37,32,.1); }
html[data-theme="paper"] .sbx-row.on .sbx-it { color: #8F3A1A; }
html[data-theme="paper"] .sbx-help, html[data-theme="paper"] .sbx-none, html[data-theme="paper"] .sbx-gh { color: #4A423B; }
html[data-theme="paper"] .sbx-gh:not(.is-static):hover { color: #2A2520; }
html[data-theme="paper"] .sbx-av { background: #C2532B; }
html[data-theme="paper"] .sbx-av b { color: #FFFFFF; }
html[data-theme="paper"] .sbx-q { background: rgba(42,37,32,.05); color: #2A2520; }
html[data-theme="paper"] .sidebar.sbx input { color: #2A2520; }
html[data-theme="paper"] .sidebar.sbx input::placeholder { color: #8A8178; }
html[data-theme="paper"] .app-mobile-topbar { background: #FFFFFF; color: #2A2520; border-bottom: 1px solid #ECE6DE; }
`,
};

function build(theme) {
  let css = `/* Generated by scripts/build-themes.js from the app stylesheets. Do not edit by hand. */\n`;
  const sheets = appStylesheets().map((file) => [file, parse(stripComments(fs.readFileSync(path.join(ROOT, 'public', 'css', file), 'utf8')))]);
  VARS.clear();
  sheets.forEach(([, nodes]) => collectVars(nodes));
  for (const [file, nodes] of sheets) {
    const out = emit(nodes, theme);
    if (out) css += `\n/* ${file} */\n${out}`;
  }
  return css + (EXTRA[theme] || '');
}

// Browser-tab logo for each theme: public/favicons/<theme>.svg, made from public/favicon.svg (Forest).
// The tile and the six bars take the theme's colours; the gold arrow and coin stay, they are the mark.
const FAVICON = path.join(ROOT, 'public', 'favicon.svg');
const FAVICON_DIR = path.join(ROOT, 'public', 'favicons');
const FAVICON_COLORS = {
  // [tile light, tile dark, bar top, bar bottom]
  midnight: ['#1E2733', '#07090C', '#5EEAB0', '#0E9F6E'],
  ocean: ['#3B6CB5', '#0E2148', '#A5DBFF', '#3D93DB'],
  plum: ['#6C4DB3', '#22143D', '#DCCBFF', '#9A78E6'],
  paper: ['#DB6E45', '#7A2E12', '#FFF1E8', '#F5C3A8'],
  graphite: ['#3C4754', '#12171D', '#6FF0DC', '#14A394'],
};
function favicon(theme) {
  const [tileA, tileB, barTop, barBottom] = FAVICON_COLORS[theme];
  let svg = fs.readFileSync(FAVICON, 'utf8');
  svg = svg.replace(/(<linearGradient id="bg"[\s\S]*?<\/linearGradient>)/, (block) => {
    let i = 0;
    return block.replace(/stop-color="#[0-9A-Fa-f]{6}"/g, () => `stop-color="${i++ === 0 ? tileA : tileB}"`);
  });
  svg = svg.replace(/(<linearGradient id="bar\d"[\s\S]*?<\/linearGradient>)/g, (block) => {
    let i = 0;
    return block.replace(/stop-color="#[0-9A-Fa-f]{6}"/g, () => `stop-color="${i++ === 0 ? barTop : barBottom}"`);
  });
  return svg;
}

function main() {
  const check = process.argv.includes('--check');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let stale = 0;
  for (const t of THEMES) {
    if (t.id === 'forest') continue;
    const icon = path.join(FAVICON_DIR, `${t.id}.svg`);
    const iconSvg = favicon(t.id);
    if (check) { if (!fs.existsSync(icon) || fs.readFileSync(icon, 'utf8') !== iconSvg) { stale++; console.error(`out of date: ${path.relative(ROOT, icon)}`); } }
    else { fs.mkdirSync(FAVICON_DIR, { recursive: true }); fs.writeFileSync(icon, iconSvg); }
    const file = path.join(OUT_DIR, `${t.id}.css`);
    const css = build(t.id);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (check) { if (current !== css) { stale++; console.error(`out of date: ${path.relative(ROOT, file)}`); } continue; }
    fs.writeFileSync(file, css);
    console.log(`${path.relative(ROOT, file)}  ${(css.length / 1024).toFixed(0)} KB`);
  }
  if (check && stale) process.exit(1);
}

if (require.main === module) main();
module.exports = { favicon, build, parse, stripComments, scopeSelector, themeDecls, appStylesheets, isIconSelector };
