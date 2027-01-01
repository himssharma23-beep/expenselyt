// Applies the user's theme on the web app. Loaded synchronously at the end of <head>, after theme-colors.js,
// so the theme stylesheet is in place before the first paint (no flash of the green theme).
// The theme stylesheets (public/css/themes/*.css) recolour the CSS files; this script recolours the
// inline style="" colours and SVG paint that app scripts write into the page.
(function () {
  'use strict';
  const T = window.ThemeColors;
  if (!T) return;
  const KEY = 'em.theme';
  const CSS_VERSION = '20270101i1';
  const META_COLOR = { forest: '#145A3C', midnight: '#0B0F14', ocean: '#1E3A6E', plum: '#3F2A6B', paper: '#FFFFFF', graphite: '#1F2630' };

  let saved = 'forest';
  try { saved = T.normalizeTheme(localStorage.getItem(KEY)); } catch (_e) {}
  let theme = saved;

  const html = document.documentElement;
  html.setAttribute('data-theme', theme);
  if (theme !== 'forest' && document.readyState === 'loading') {
    // Parser-inserted, so the page waits for it like the other stylesheets.
    document.write(`<link rel="stylesheet" id="themeCss" href="/css/themes/${theme}.css?v=${CSS_VERSION}">`);
  }

  // The theme-color bar and the browser-tab logo (public/favicons/<theme>.svg, built by build-themes.js).
  function setMeta() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', META_COLOR[theme] || META_COLOR.forest);
    const href = theme === 'forest' ? '/favicon.svg' : `/favicons/${theme}.svg?v=${CSS_VERSION}`;
    document.querySelectorAll('link[rel~="icon"]').forEach((link) => { if (link.getAttribute('href') !== href) link.setAttribute('href', href); });
    // The logo shown in the page (top bar, menu) too.
    document.querySelectorAll('img[src="/favicon.svg"], img[data-theme-logo]').forEach((img) => { img.setAttribute('data-theme-logo', '1'); if (img.getAttribute('src') !== href) img.setAttribute('src', href); });
  }
  setMeta();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setMeta);

  // ── inline colours ──────────────────────────────────────────────────────
  const written = new WeakMap();
  const HAS_COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

  function mapStyle(styleText, icon) {
    return styleText.split(';').map((part) => {
      const idx = part.indexOf(':');
      if (idx < 0) return part;
      const prop = part.slice(0, idx);
      const value = part.slice(idx + 1);
      if (!HAS_COLOR.test(value) || /url\(/i.test(value)) return part;
      const role = T.roleForProperty(prop.trim());
      if (icon && role !== 'shadow' && role !== 'auto') return prop + ':' + T.mapValue(T.mapIconValue(value, theme, role === 'fg' ? 'fg' : 'bg'), theme, role);
      return prop + ':' + T.mapValue(value, theme, role);
    }).join(';');
  }

  // Icons (class names like .ntf-ic, .dsh-qa-i, .x-icon) take the theme's icon colour, as in the theme
  // stylesheets. Category and habit icons keep the colour the user picked; signal icons keep theirs.
  const ICON_CLASS = /(^|[-_])(ic|ico|icon|icons|i|ti|ticon|glyph|emoji)$|^(ic|icon|ico)([-_]|$)/i;
  const ICON_SKIP = /toast|confirm|warn|alert|overdue|error|danger|cat|ctx-|rpx-|skd-mh|habit|badge|swatch|color/i;
  function iconClass(node) {
    if (!node || !node.classList) return false;
    let hit = false;
    for (const c of node.classList) { if (ICON_SKIP.test(c)) return false; if (ICON_CLASS.test(c)) hit = true; }
    return hit;
  }
  function isIcon(el) {
    if (iconClass(el)) return true;
    // SVG paint inside an icon element.
    if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
      const svg = el.ownerSVGElement || el;
      return iconClass(svg) || iconClass(svg.parentElement);
    }
    return false;
  }

  function remapEl(el) {
    if (el.nodeType !== 1) return;
    if (el.closest && el.closest('[data-theme-keep]')) return; // previews that must show their real colours
    const style = el.getAttribute('style');
    if (style && HAS_COLOR.test(style) && written.get(el) !== style) {
      const next = mapStyle(style, isIcon(el));
      written.set(el, next);
      if (next !== style) el.setAttribute('style', next);
    }
    if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
      for (const attr of ['fill', 'stroke', 'stop-color']) {
        const v = el.getAttribute(attr);
        if (v && HAS_COLOR.test(v) && el.getAttribute('data-tc-' + attr) !== v) {
          const role = attr === 'stop-color' ? 'bg' : 'fg';
          const next = isIcon(el) ? T.mapValue(T.mapIconValue(v, theme, role), theme, role) : T.mapValue(v, theme, role);
          el.setAttribute('data-tc-' + attr, next);
          if (next !== v) el.setAttribute(attr, next);
        }
      }
    }
  }

  function remapTree(rootEl) {
    if (!rootEl || rootEl.nodeType !== 1) return;
    remapEl(rootEl);
    rootEl.querySelectorAll('[style], svg [fill], svg [stroke], svg [stop-color]').forEach(remapEl);
  }

  let observer = null;
  function startObserver() {
    if (observer || theme === 'forest') return;
    observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') remapEl(r.target);
        else r.addedNodes.forEach(remapTree);
      }
    });
    observer.observe(html, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'fill', 'stroke'] });
    if (document.body) remapTree(document.body);
  }
  // Chart.js draws on a canvas: give it readable text and grid lines in the dark theme.
  if (theme === 'midnight' && window.Chart && window.Chart.defaults) {
    window.Chart.defaults.color = '#A1ABBB';
    window.Chart.defaults.borderColor = '#303945';
  }
  if (theme !== 'forest') {
    startObserver();
    document.addEventListener('DOMContentLoaded', () => remapTree(document.body));
  }

  // Chart colours come from script, not CSS.
  function chartColor(c, role) { return typeof c === 'string' ? T.mapColor(c, theme, role) : c; }

  // ── switching ───────────────────────────────────────────────────────────
  function remember(id) { try { localStorage.setItem(KEY, id); } catch (_e) {} }

  // Show a theme. From Forest it can be applied in place; between two other themes the inline colours
  // have already been rewritten once, so the page reloads to start from the original colours.
  function apply(id) {
    const next = T.normalizeTheme(id);
    if (next === theme) return;
    remember(next);
    if (theme !== 'forest' || next === 'forest') { location.reload(); return; }
    theme = next;
    html.setAttribute('data-theme', theme);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'themeCss';
    link.href = `/css/themes/${theme}.css?v=${CSS_VERSION}`;
    document.head.appendChild(link);
    setMeta();
    startObserver();
  }

  // Save on the account (so the phone app follows), then show it.
  async function choose(id) {
    const next = T.normalizeTheme(id);
    const res = await fetch('/api/auth/theme', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ theme: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Could not save the theme.');
    apply(next);
    return next;
  }

  // The account's theme wins over this browser's copy (it may have been changed on the phone).
  function syncFromUser(user) {
    if (!user || !user.ui_theme) return;
    const id = T.normalizeTheme(user.ui_theme);
    if (id !== theme) apply(id);
    else remember(id);
  }

  window.AppTheme = {
    get current() { return theme; },
    themes: T.THEMES,
    apply,
    choose,
    syncFromUser,
    chartColor,
  };
})();
