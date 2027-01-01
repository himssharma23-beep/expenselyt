// Six app themes and the colour converter behind them.
// The same file runs in the browser (window.ThemeColors), in Node (build script, tests) and in the
// mobile app (copied to src/theme/themeColors.js). Keep the copies identical.
//
// Every colour in the app was written for the Forest theme. mapColor(colour, themeId, role) turns one of
// those colours into the matching colour of another theme. role says what the colour paints:
//   'bg'     a background (cards, buttons, page)
//   'fg'     text, icons, SVG fill/stroke, focus rings
//   'border' a border or divider
//   'shadow' a shadow (left alone apart from hue)
//   'auto'   unknown: light colours are treated as backgrounds, dark ones as text
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ThemeColors = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const THEMES = [
    { id: 'forest', name: 'Forest', mode: 'light', blurb: 'Deep green with gold. The original look.', swatch: ['#1B5E3F', '#F2CD72', '#F4F5F7'] },
    { id: 'midnight', name: 'Midnight', mode: 'dark', blurb: 'Dark mode, easy on the eyes at night.', swatch: ['#0B0F14', '#34D399', '#11161D'] },
    { id: 'ocean', name: 'Ocean', mode: 'light', blurb: 'Navy and sky blue, calm and businesslike.', swatch: ['#1E3A6E', '#7CC4FA', '#F2F5FA'] },
    { id: 'plum', name: 'Plum', mode: 'light', blurb: 'Rich purple with warm amber buttons.', swatch: ['#3F2A6B', '#F4B860', '#F6F4FA'] },
    { id: 'paper', name: 'Paper', mode: 'light', blurb: 'All white with a terracotta accent.', swatch: ['#FFFFFF', '#C2532B', '#FAF8F5'] },
    { id: 'graphite', name: 'Graphite', mode: 'light', blurb: 'Charcoal menu with a teal accent.', swatch: ['#1F2630', '#2DD4BF', '#F3F4F6'] },
  ];
  const DEFAULT_THEME = 'forest';
  const IDS = THEMES.map((t) => t.id);
  const normalizeTheme = (id) => (IDS.includes(String(id || '').trim().toLowerCase()) ? String(id).trim().toLowerCase() : DEFAULT_THEME);

  // Light themes: brand greens turn to the theme's hue; the gold accent turns to the theme's accent.
  // dark: very dark brand greens (menus, primary buttons) get this hue/saturation instead.
  const SPEC = {
    ocean: { hue: 218, sat: 1.0, accent: { h: 206, s: 90 } },
    plum: { hue: 262, sat: 0.85, accent: { h: 36, s: 88 } },
    paper: { hue: 16, sat: 0.9, accent: { h: 18, s: 78 } },
    graphite: { hue: 176, sat: 0.9, accent: { h: 172, s: 66 }, dark: { h: 214, s: 0.22 } },
  };
  // Greens that mean "money in / success". They stay green in every light theme.
  const SEMANTIC_GREEN = new Set(['#1d8a52', '#16a34a', '#15803d', '#22c55e', '#167a47', '#1f9d55', '#2f7d4a', '#10b981', '#059669', '#0f9d58', '#2e7d32', '#4caf50']);

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function parse(input) {
    const s = String(input || '').trim().toLowerCase();
    let m = /^#([0-9a-f]{3,8})$/.exec(s);
    if (m) {
      let h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1, hex: true };
    }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
    if (m) {
      let a = m[4] == null ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      return { r: +m[1], g: +m[2], b: +m[3], a: clamp(a, 0, 1), hex: false };
    }
    if (s === 'white') return { r: 255, g: 255, b: 255, a: 1, hex: true };
    if (s === 'black') return { r: 0, g: 0, b: 0, a: 1, hex: true };
    return null;
  }

  function toHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h, s: s * 100, l: l * 100 };
  }

  function fromHsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
  }

  function format(rgb, a, preferHex) {
    if (a >= 0.999 && preferHex !== false) {
      return '#' + [rgb.r, rgb.g, rgb.b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
    }
    const alpha = Math.round(a * 1000) / 1000;
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }

  const isGreen = (c) => c.h >= 95 && c.h <= 178 && c.s >= 3;
  const isGold = (c) => c.h >= 38 && c.h <= 52 && c.s >= 55 && c.l >= 55 && c.l <= 88;

  function mapLight(c, spec, original) {
    if (isGold(c)) return { h: spec.accent.h, s: Math.min(100, spec.accent.s), l: c.l };
    if (!isGreen(c)) return c;
    if (SEMANTIC_GREEN.has(original)) return c;
    if (spec.dark && c.l < 30 && c.s > 12) return { h: spec.dark.h, s: c.s * spec.dark.s, l: c.l + 2 };
    return { h: spec.hue, s: c.s * spec.sat, l: c.l };
  }

  // Midnight: a dark theme. Light backgrounds go dark (cards a step lighter than the page), dark text
  // goes light, borders go to a quiet slate. Strong colours used as backgrounds (buttons, badges) stay.
  const MID_HUE = 215;
  function mapDark(c, role, a) {
    if (a < 0.9 || role === 'shadow') return c; // overlays and shadows read the same on dark
    // Greys (including the app's slightly green or blue tinted greys) versus real colours.
    const tinted = !(c.s < 22 || (c.l < 20 && c.s < 40) || (isGreen(c) && c.s < 30 && c.l > 80));
    if (role === 'auto') role = c.l >= 78 ? 'bg' : 'fg';
    if (role === 'bg') {
      if (c.l < 60) return !tinted ? { h: MID_HUE, s: 18, l: Math.max(c.l, 8) } : c;
      if (tinted && c.s >= 55 && c.l <= 82) return c; // strong fills (gold buttons, badges) read fine on dark
      let l;
      if (c.l >= 98.5) l = 14;
      else if (c.l >= 94.5) l = 10;
      else l = 14 + (94.5 - c.l) * 0.5;
      return tinted ? { h: c.h, s: Math.min(c.s, 42), l: l + 3 } : { h: MID_HUE, s: 18, l };
    }
    if (role === 'border') {
      if (c.l < 55 && tinted) return { h: c.h, s: c.s, l: Math.max(c.l, 55) };
      if (c.l < 40) return c;
      return tinted ? { h: c.h, s: Math.min(c.s, 35), l: 26 } : { h: MID_HUE, s: 18, l: 23 };
    }
    // fg
    if (!tinted) {
      if (c.l >= 92) return { h: MID_HUE, s: 22, l: 93 };
      if (c.l >= 75) return { h: c.h, s: Math.min(c.s, 30), l: c.l }; // light text already sits on a dark panel
      if (c.l > 60) return { h: MID_HUE, s: 12, l: 58 };
      return { h: MID_HUE, s: 16, l: 100 - c.l * 0.75 };
    }
    return { h: c.h, s: c.s, l: Math.max(c.l, 66) };
  }

  const cache = new Map();
  // Colours this module produced, per theme. A colour that already went through the mapping (a prop
  // handed from one component to the next) is returned as it is, never mapped twice.
  const produced = new Map();
  function mapColor(input, themeId, role = 'auto') {
    const theme = normalizeTheme(themeId);
    if (theme === 'forest') return input;
    const key = theme + '|' + role + '|' + input;
    if (cache.has(key)) return cache.get(key);
    const done = produced.get(theme);
    if (done && done.has(String(input).toUpperCase())) return input;
    const p = parse(input);
    let out = input;
    if (p) {
      const hsl = toHsl(p);
      const original = format(p, 1).toLowerCase();
      // Brand marks (WhatsApp, Google…) keep their own colours in every theme.
      const next = BRAND_KEEP.has(original) ? hsl : theme === 'midnight' ? mapDark(hsl, role, p.a) : mapLight(hsl, SPEC[theme], original);
      out = next === hsl ? input : format(fromHsl(next.h, next.s, next.l), p.a, p.hex);
    }
    if (cache.size > 20000) cache.clear();
    cache.set(key, out);
    if (out !== input) {
      if (!produced.has(theme)) produced.set(theme, new Set());
      produced.get(theme).add(String(out).toUpperCase());
    }
    return out;
  }

  // Every colour inside a CSS value (gradients, shadows, borders) mapped in place.
  const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b/g;
  function mapValue(value, themeId, role = 'auto') {
    if (normalizeTheme(themeId) === 'forest' || !value) return value;
    return String(value).replace(COLOR_RE, (m) => mapColor(m, themeId, role));
  }

  // Icons. In every theme but Forest, decorative icon colours (the blue, purple, amber, pink… of menu and
  // stat tiles) take the theme's icon colour, so icons follow the theme. role 'fg' is the glyph, 'bg' its
  // tile. Colours with a meaning keep it: red (delete, danger, overdue), the money-in greens, and brand
  // marks (WhatsApp, Google). Greys, greens and gold go through mapColor as everywhere else.
  const ICON = {
    ocean: { h: 216, s: 72 },
    plum: { h: 262, s: 60 },
    paper: { h: 16, s: 68 },
    graphite: { h: 176, s: 70 },
    midnight: { h: 158, s: 64 },
  };
  const BRAND_KEEP = new Set(['#25d366', '#1da851', '#128c7e', '#075e54', '#db4437', '#4285f4', '#ea4335', '#fbbc05', '#34a853', '#1877f2', '#e1306c']);
  const luminance = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const iconCache = new Map();
  function mapIconColor(input, themeId, role = 'fg') {
    const theme = normalizeTheme(themeId);
    if (theme === 'forest' || input == null) return input;
    const key = theme + '|' + role + '|' + input;
    if (iconCache.has(key)) return iconCache.get(key);
    const done = produced.get(theme);
    let out = input;
    const p = parse(input);
    if (p && !(done && done.has(String(input).toUpperCase()))) {
      const c = toHsl(p);
      const original = format(p, 1).toLowerCase();
      const meaningful = BRAND_KEEP.has(original) || SEMANTIC_GREEN.has(original) || ((c.h <= 14 || c.h >= 338) && c.s >= 30);
      const decorative = !meaningful && c.s >= 20 && c.l > 6 && c.l < 98 && !isGreen(c) && !isGold(c) && p.a >= 0.5;
      if (BRAND_KEEP.has(original)) out = input;
      else if (!decorative) out = mapColor(input, theme, role);
      else {
        const t = ICON[theme];
        let next;
        if (theme === 'midnight') {
          if (role === 'bg') next = c.l >= 78 ? { h: t.h, s: 34, l: 17 } : { h: t.h, s: Math.min(c.s, t.s), l: Math.min(c.l, 40) };
          else next = { h: t.h, s: Math.min(c.s, t.s + 6), l: Math.max(c.l, 64) };
        } else {
          next = { h: t.h, s: Math.min(c.s, c.l >= 85 ? 60 : t.s), l: c.l };
          // A glyph stays readable on a white or pale tile: teal and sky hues are brighter than blue at
          // the same lightness, so darken until the contrast with white is at least 3.5:1.
          if (role === 'fg') while (next.l > 10 && luminance(fromHsl(next.h, next.s, next.l)) > 0.25) next.l -= 2;
        }
        out = format(fromHsl(next.h, next.s, next.l), p.a, p.hex);
        if (!produced.has(theme)) produced.set(theme, new Set());
        produced.get(theme).add(String(out).toUpperCase());
      }
    }
    if (iconCache.size > 5000) iconCache.clear();
    iconCache.set(key, out);
    return out;
  }
  const ICON_COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
  function mapIconValue(value, themeId, role = 'fg') {
    if (normalizeTheme(themeId) === 'forest' || !value) return value;
    return String(value).replace(ICON_COLOR_RE, (m) => mapIconColor(m, themeId, role));
  }

  // What a CSS property (or React Native style key) paints.
  function roleForProperty(prop) {
    const p = String(prop || '').trim();
    if (/^--/.test(p)) {
      const n = p.toLowerCase();
      if (/(^|-)(bd|border|line|edge|br|rule|divider|outline)s?(-|$)/.test(n)) return 'border';
      if (/shadow/.test(n)) return 'shadow';
      if (/(^|-)(bg|surface|card|white|paper|base|panel|wash|soft|tint|fill|xl|l|light|ground|page|chip|pill)(-|$)/.test(n)) return 'bg';
      if (/(^|-)(t1|t2|t3|ink|text|mute|muted|fg|d|dark|title|label)(-|$)/.test(n)) return 'fg';
      return 'auto';
    }
    const k = p.toLowerCase().replace(/-/g, '');
    if (k.startsWith('background')) return 'bg';
    if (k.startsWith('border') || k === 'columnrulecolor') return 'border';
    if (k.includes('shadow')) return 'shadow';
    if (k === 'color' || k === 'fill' || k === 'stroke' || k.endsWith('color') || k === 'outline') return k === 'stopcolor' ? 'bg' : 'fg';
    return 'auto';
  }

  return { THEMES, DEFAULT_THEME, IDS, normalizeTheme, mapColor, mapValue, mapIconColor, mapIconValue, roleForProperty, parse };
});
