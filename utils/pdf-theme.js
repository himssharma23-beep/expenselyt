'use strict';

// PDF colours for each app theme. PDFs are printed on white paper in every theme, Midnight included:
// the theme shows in the header band, headings, table heads and accents.
//
// Templates embed the Forest variables between PDF_VARS markers; finalizePdfHtml() swaps in the user's
// theme, turns every page portrait and converts any colour a template still writes directly.
const { normalizeTheme, mapValue, roleForProperty, DEFAULT_THEME } = require('../public/js/theme-colors');

const PALETTES = {
  forest: {
    ink: '#15472F', ink2: '#1F6B47', onInk: '#FFFFFF', onInk2: 'rgba(255,255,255,0.78)', inkLine: 'transparent',
    brand: '#F2CD72', accent: '#1B5E3F', accentText: '#17573A', soft: '#EAF4EE', soft2: '#F6FAF7',
    line: '#DDE7E1', text: '#18241E', muted: '#6A786F',
  },
  midnight: {
    ink: '#0B0F14', ink2: '#1C2633', onInk: '#F1F5F9', onInk2: 'rgba(241,245,249,0.72)', inkLine: 'transparent',
    brand: '#34D399', accent: '#0E9F6E', accentText: '#0B7A56', soft: '#E9F8F1', soft2: '#F7F9FB',
    line: '#E2E8F0', text: '#111827', muted: '#64748B',
  },
  ocean: {
    ink: '#1E3A6E', ink2: '#2A5597', onInk: '#FFFFFF', onInk2: 'rgba(255,255,255,0.78)', inkLine: 'transparent',
    brand: '#7CC4FA', accent: '#2563B0', accentText: '#1E4A8C', soft: '#EAF1FB', soft2: '#F6F9FD',
    line: '#DCE5F1', text: '#14213A', muted: '#64708A',
  },
  plum: {
    ink: '#3F2A6B', ink2: '#5B3F96', onInk: '#FFFFFF', onInk2: 'rgba(255,255,255,0.78)', inkLine: 'transparent',
    brand: '#F4B860', accent: '#6A4BB0', accentText: '#4E3589', soft: '#F1ECFA', soft2: '#FAF8FD',
    line: '#E6DFF2', text: '#221A33', muted: '#716A80',
  },
  paper: {
    ink: '#FFF6F0', ink2: '#FBE9DE', onInk: '#2B1B12', onInk2: '#7D6354', inkLine: '#EFDCCF',
    brand: '#C2532B', accent: '#C2532B', accentText: '#9A3E1E', soft: '#FBEFE8', soft2: '#FDF9F6',
    line: '#EFE3DA', text: '#2A211C', muted: '#857468',
  },
  graphite: {
    ink: '#1F2630', ink2: '#334050', onInk: '#FFFFFF', onInk2: 'rgba(255,255,255,0.76)', inkLine: 'transparent',
    brand: '#2DD4BF', accent: '#0F9488', accentText: '#0B7068', soft: '#E7F6F4', soft2: '#F6F8F9',
    line: '#E1E5EA', text: '#18202A', muted: '#667180',
  },
};

const VARS_START = '/*PDF_VARS*/';
const VARS_END = '/*END_PDF_VARS*/';

function pdfPalette(theme) {
  return PALETTES[normalizeTheme(theme)] || PALETTES[DEFAULT_THEME];
}

function pdfThemeVars(theme = DEFAULT_THEME) {
  const p = pdfPalette(theme);
  return `${VARS_START}:root{--ink:${p.ink};--ink2:${p.ink2};--on-ink:${p.onInk};--on-ink2:${p.onInk2};--ink-line:${p.inkLine};`
    + `--brand:${p.brand};--accent:${p.accent};--accent-text:${p.accentText};--soft:${p.soft};--soft2:${p.soft2};`
    + `--line:${p.line};--text:${p.text};--muted:${p.muted};--good:#15803D;--bad:#C2410C;--warn:#B45309;--info:#1D4ED8}${VARS_END}`;
}

// Page frame shared by the app's PDF templates: A4 portrait, footer with the date and page numbers.
function pdfPageCss(generatedLabel = '') {
  const label = String(generatedLabel || '').replace(/["\\\n\r]/g, ' ');
  return `@page { size: A4 portrait; margin: 11mm 10mm 13mm;
    @bottom-left { content: "${label}"; font: 7px "Segoe UI", Arial, sans-serif; color: #8A949C; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7px "Segoe UI", Arial, sans-serif; color: #8A949C; } }`;
}

// ── colour conversion for whatever a template still writes directly ─────────────────────────────
function hexToHsl(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6) return null;
  const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue;
  if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0));
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  return { h: hue * 60, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

// Midnight on paper: dark brand greens (header bands, table heads) become near-black slate; lighter
// greens already match Midnight's emerald accent and stay.
function midnightPaperValue(value) {
  return String(value).replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g, (hex) => {
    const c = hexToHsl(hex);
    if (!c) return hex;
    if (c.h >= 95 && c.h <= 178 && c.s >= 18 && c.l < 34) return hslToHex(216, 28, Math.max(7, c.l * 0.55));
    return hex;
  });
}

function convertCss(css, theme) {
  return css.replace(/([a-zA-Z-]+)(\s*:\s*)([^;{}"]+)/g, (m, prop, sep, value) => {
    if (!/#|rgb|white|black/i.test(value)) return m;
    const next = theme === 'midnight' ? midnightPaperValue(value) : mapValue(value, theme, roleForProperty(prop));
    return prop + sep + next;
  });
}

function finalizePdfHtml(html, theme) {
  const id = normalizeTheme(theme);
  let out = String(html || '').replace(/size:\s*A4\s+landscape/gi, 'size: A4 portrait');
  if (id === DEFAULT_THEME) return out;

  // Style blocks (except the theme variables and blocks marked data-pdf-keep, such as map legends
  // where green means "paid") and inline style attributes.
  out = out.replace(/<style(\s[^>]*)?>([\s\S]*?)<\/style>/gi, (m, attrs = '', css) => {
    if (/data-pdf-keep/i.test(attrs)) return m;
    const parts = css.split(VARS_START);
    const converted = parts.map((part, index) => {
      if (index === 0) return convertCss(part, id);
      const end = part.indexOf(VARS_END);
      if (end < 0) return VARS_START + convertCss(part, id);
      return VARS_START + part.slice(0, end + VARS_END.length) + convertCss(part.slice(end + VARS_END.length), id);
    }).join('');
    return `<style${attrs}>${converted}</style>`;
  });
  out = out.replace(/\sstyle="([^"]*)"/gi, (m, css) => ` style="${convertCss(css, id)}"`);
  // Theme variables last, so they are never converted twice.
  out = out.replace(/\/\*PDF_VARS\*\/[\s\S]*?\/\*END_PDF_VARS\*\//g, pdfThemeVars(id));
  return out;
}

module.exports = { PALETTES, pdfPalette, pdfThemeVars, pdfPageCss, finalizePdfHtml, midnightPaperValue };
