// ═══════════════════════════════════════════════════════════
// Utility Functions
// ═══════════════════════════════════════════════════════════

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CURRENCY_LOCALE_MAP = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'de-DE',
  GBP: 'en-GB',
  AED: 'en-AE',
  CAD: 'en-CA',
  AUD: 'en-AU',
  SGD: 'en-SG',
  JPY: 'ja-JP',
  CNY: 'zh-CN',
};
const REGION_CURRENCY_MAP = {
  IN: 'INR', US: 'USD', GB: 'GBP', AE: 'AED', AU: 'AUD', CA: 'CAD', SG: 'SGD',
  JP: 'JPY', CN: 'CNY', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR',
};
window.__currencyPrefs = { currencyCode: 'INR', localeCode: 'en-IN', timeZone: null };
const MOJIBAKE_REPLACEMENTS = [
  ['Ã¢Å½â„¢', ''],
  ['âŽ™', ''],
  ['Ã¢â‚¬Âº', '>'],
  ['â€º', '>'],
  ['Ã¢â‚¬Â¦', '...'],
  ['Ã¢â‚¬Â¢', ' · '],
  ['Ã¢â‚¬â€', '-'],
  ['Ã¢â‚¬Â¢Ã¢â‚¬Â¢', '**'],
  ['Ã¢â‚¬â€', '-'],
  ['â‚¬â€', '-'],
  ['â€”', '-'],
  ['â€“', '-'],
  ['Ã‚Â·', ' · '],
  ['Â·', ' · '],
  ['â€¢', ' · '],
  ['â€¦', '...'],
  ['â†', '<-'],
  ['â†’', '->'],
  ['â†“', ''],
  ['Ã¢â€ â€œ', ''],
  ['Ã¢â€žÂ¹', 'Rs'],
  ['â‚¹', 'Rs'],
  ['Â ', ' '],
  ['Â', ''],
  ['âœ“', 'OK'],
  ['âœ•', 'x'],
  ['âš ', '!'],
  ['â„¹', 'i'],
];

function escHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function repairMojibakeText(value) {
  let text = String(value ?? '');
  for (const [from, to] of MOJIBAKE_REPLACEMENTS) text = text.split(from).join(to);
  // Direct fallbacks for common mojibake that still appears in UI labels/buttons.
  text = text
    .replace(/Â·/g, ' · ')
    .replace(/â†’/g, '->')
    .replace(/â†/g, '<-')
    .replace(/â€¦/g, '...')
    .replace(/â€”/g, '-')
    .replace(/ï¿½/g, '-')
    .replace(/Ã¢â‚¬Â¢Ã¢â‚¬Â¢/g, '••');
  // Additional fallback fixes for patterns that frequently survive replacement tables.
  text = text
    .replace(/\u00c2\u00b7/g, ' \u00b7 ')
    .replace(/\u00e2\u2020\u2018/g, '\u2191')
    .replace(/\u00e2\u2020\u201c/g, '\u2193')
    .replace(/\u00e2\u2020\u2019/g, '\u2192')
    .replace(/\u00e2\u2020\u0090/g, '\u2190')
    .replace(/\u00e2\u20ac\u201d/g, '-')
    .replace(/\u00e2\u20ac\u201c/g, '-')
    .replace(/\u00e2\u20ac\u00a2/g, ' \u00b7 ')
    .replace(/\u00e2\u20ac\u00a6/g, '...')
    .replace(/\u00e2\u0153\u201c/g, 'OK')
    .replace(/\u00e2\u0153\u2022/g, 'x')
    .replace(/\u00e2\u0161\u00a0/g, '!')
    .replace(/\u00e2\u02c6\u017e/g, 'infinity')
    .replace(/\u00c3\u00b0\u00c5\u00b8\u00e2\u20ac\u009d\u00e2\u20ac\u201d/g, 'Share')
    .replace(/\u00c3\u00b0\u00c5\u00b8\u00e2\u20ac\u2122\u00c2\u00b3/g, 'Card')
    .replace(/\u00c3\u00b0\u00c5\u00b8\u00e2\u20ac\u0153\u00e2\u20ac\u00b9/g, 'Tracker');
  return text.replace(/\s{2,}/g, ' ');
}

function repairMojibakeInNode(root) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    const fixed = repairMojibakeText(root.nodeValue);
    if (fixed !== root.nodeValue) root.nodeValue = fixed;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;

  ['placeholder', 'title', 'aria-label'].forEach((attr) => {
    const current = root.getAttribute(attr);
    if (!current) return;
    const fixed = repairMojibakeText(current);
    if (fixed !== current) root.setAttribute(attr, fixed);
  });

  if (root instanceof HTMLInputElement) {
    const type = (root.type || '').toLowerCase();
    if (['button', 'submit', 'reset'].includes(type)) {
      const fixed = repairMojibakeText(root.value);
      if (fixed !== root.value) root.value = fixed;
    }
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current;
  while ((current = walker.nextNode())) {
    const fixed = repairMojibakeText(current.nodeValue);
    if (fixed !== current.nodeValue) current.nodeValue = fixed;
  }
}

function startMojibakeRepairObserver() {
  const activate = () => {
    repairMojibakeInNode(document.body);
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => repairMojibakeInNode(node));
        if (mutation.type === 'characterData' && mutation.target) repairMojibakeInNode(mutation.target);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  };

  if (document.body) activate();
  else document.addEventListener('DOMContentLoaded', activate, { once: true });
}

// Next year back to 2018, plus any later year that has entries (EMI installments run years ahead).
function getYears(dataYears = []) {
  const y = new Date().getFullYear();
  const base = Array.from({length: y - 2016}, (_, i) => y + 1 - i);
  const later = (Array.isArray(dataYears) ? dataYears : []).map(Number).filter((n) => Number.isInteger(n) && n > y + 1 && n <= 2100);
  return [...new Set([...later, ...base])].sort((p, q) => q - p);
}

function pad2(value) {
  return String(Number(value || 0)).padStart(2, '0');
}

function dateOnlyFromDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function dateOnlyFromValue(value) {
  if (!value && value !== 0) return '';
  if (value instanceof Date) return dateOnlyFromDate(value);
  if (typeof value === 'number' && Number.isFinite(value)) return dateOnlyFromDate(new Date(value));
  if (typeof value === 'object') {
    const year = Number(value.year ?? value.y);
    const month = Number(value.month ?? value.m);
    const day = Number(value.day ?? value.d);
    if (year && month && day) return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
    if (value.date != null) return dateOnlyFromValue(value.date);
    if (value.value != null) return dateOnlyFromValue(value.value);
  }
  const raw = String(value || '').trim();
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : dateOnlyFromDate(parsed);
}

function monthKeyFromValue(value) {
  const dateOnly = dateOnlyFromValue(value || new Date());
  return /^\d{4}-\d{2}-\d{2}$/.test(dateOnly) ? dateOnly.slice(0, 7) : '';
}

function todayStr() { return dateOnlyFromDate(new Date()); }
function currentMonthStr() { return monthKeyFromValue(new Date()); }

function normalizeLocaleCode(locale, currencyCode = 'INR') {
  const cleaned = String(locale || '').trim().replace(/_/g, '-');
  if (/^[a-z]{2,3}(?:-[A-Z]{2})?$/i.test(cleaned)) return cleaned;
  return CURRENCY_LOCALE_MAP[currencyCode] || 'en-US';
}

function normalizeCurrencyCode(code) {
  const cleaned = String(code || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : null;
}

const TIMEZONE_REGION_MAP = {
  'asia/kolkata': 'IN',
  'asia/calcutta': 'IN',
  'asia/dubai': 'AE',
  'asia/singapore': 'SG',
  'asia/tokyo': 'JP',
  'asia/shanghai': 'CN',
  'asia/hong_kong': 'CN',
  'europe/london': 'GB',
  'europe/dublin': 'IE',
  'europe/berlin': 'DE',
  'europe/paris': 'FR',
  'europe/madrid': 'ES',
  'europe/rome': 'IT',
  'europe/amsterdam': 'NL',
  'america/new_york': 'US',
  'america/chicago': 'US',
  'america/denver': 'US',
  'america/los_angeles': 'US',
  'america/phoenix': 'US',
  'america/toronto': 'CA',
  'america/vancouver': 'CA',
  'australia/sydney': 'AU',
  'australia/melbourne': 'AU',
  'australia/perth': 'AU',
};

function inferRegionFromTimeZone(timeZone) {
  const normalized = String(timeZone || '').trim().toLowerCase();
  if (!normalized) return '';
  return TIMEZONE_REGION_MAP[normalized] || '';
}

function deriveCurrencyPrefs(locale, timeZone) {
  const localeCode = normalizeLocaleCode(locale, 'USD');
  const region = localeCode.includes('-') ? localeCode.split('-')[1].toUpperCase() : '';
  const zoneRegion = inferRegionFromTimeZone(timeZone);
  let currencyCode = REGION_CURRENCY_MAP[region] || REGION_CURRENCY_MAP[zoneRegion] || null;
  if (!currencyCode && /kolkata|calcutta|india/i.test(String(timeZone || ''))) currencyCode = 'INR';
  currencyCode = currencyCode || 'USD';
  return {
    currencyCode,
    localeCode: CURRENCY_LOCALE_MAP[currencyCode] || localeCode,
    timeZone: String(timeZone || '').trim() || null,
  };
}

function detectCurrencyPrefs() {
  try {
    const options = Intl.DateTimeFormat().resolvedOptions();
    return deriveCurrencyPrefs(navigator.language || options.locale, options.timeZone);
  } catch (_err) {
    return { currencyCode: 'INR', localeCode: 'en-IN', timeZone: null };
  }
}

function setCurrencyPrefs(source) {
  const fallback = detectCurrencyPrefs();
  const currencyCode = normalizeCurrencyCode(source?.currency_code || source?.currencyCode) || fallback.currencyCode;
  const localeCode = normalizeLocaleCode(source?.locale_code || source?.localeCode, currencyCode);
  const timeZone = String(source?.time_zone || source?.timeZone || fallback.timeZone || '').trim() || null;
  window.__currencyPrefs = { currencyCode, localeCode, timeZone };
  return window.__currencyPrefs;
}

function getCurrencyPrefsForCode(currencyCode, localeCode) {
  const safeCurrency = normalizeCurrencyCode(currencyCode) || detectCurrencyPrefs().currencyCode;
  return {
    currency_code: safeCurrency,
    locale_code: normalizeLocaleCode(localeCode, safeCurrency),
    time_zone: detectCurrencyPrefs().timeZone,
  };
}

// Consistent member key for trip members:
// friend member → String(friend_id), app-user member → 'u'+linked_user_id, owner → 'self'
function _memberKey(m) {
  if (m.friend_id != null) return String(m.friend_id);
  if (m.linked_user_id != null) return 'u' + m.linked_user_id;
  if (m.id != null) return 'm' + m.id;
  return 'self';
}

function fmtDate(d) {
  if (!d) return "";
  const raw = String(d).trim();
  const dateOnly = dateOnlyFromValue(raw);
  const isCalendarDate = /^\d{4}-\d{2}-\d{2}$/.test(dateOnly);
  const dt = new Date(isCalendarDate ? `${dateOnly}T00:00:00Z` : raw);
  if (Number.isNaN(dt.getTime())) return raw;
  const formatOptions = { day:"2-digit", month:"short", year:"numeric" };
  const timeZone = isCalendarDate ? 'UTC' : window.__currencyPrefs?.timeZone;
  if (timeZone) formatOptions.timeZone = timeZone;
  return dt.toLocaleDateString(window.__currencyPrefs?.localeCode || "en-IN", formatOptions);
}

function fmtCur(n) {
  const value = Number(n || 0);
  const { currencyCode, localeCode } = window.__currencyPrefs || { currencyCode: 'INR', localeCode: 'en-IN' };
  try {
    return new Intl.NumberFormat(localeCode || 'en-IN', {
      style: 'currency',
      currency: currencyCode || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch (_err) {
    return `${value < 0 ? "- " : ""}${currencyCode || 'INR'} ${Math.abs(value).toFixed(2)}`;
  }
  const neg = n < 0, abs = Math.abs(n);
  const [int, dec] = abs.toFixed(2).split(".");
  let f;
  if (int.length <= 3) f = int;
  else {
    const l3 = int.slice(-3), rest = int.slice(0, -3), g = [];
    for (let i = rest.length; i > 0; i -= 2) g.unshift(rest.slice(Math.max(0, i-2), i));
    f = g.join(",") + "," + l3;
  }
  return `${neg ? "- " : ""}₹ ${f}.${dec}`;
}

function amountWords(n) {
  const { currencyCode } = window.__currencyPrefs || { currencyCode: 'INR' };
  if (currencyCode !== 'INR') return `${fmtCur(n)} total`;
  const ones=["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const tens=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  const tw=(n)=>n<20?ones[n]:tens[Math.floor(n/10)]+(n%10?"-"+ones[n%10]:"");
  const th=(n)=>n>=100?ones[Math.floor(n/100)]+" Hundred"+(n%100?" "+tw(n%100):""):tw(n);
  const [ip,dp]=Math.abs(n).toFixed(2).split(".");
  const num=parseInt(ip), p=parseInt(dp);
  if(num===0&&p===0) return "Zero Rupees";
  let w="";
  const cr=Math.floor(num/10000000), lk=Math.floor((num%10000000)/100000), tk=Math.floor((num%100000)/1000), r=num%1000;
  if(cr) w+=th(cr)+" Crore "; if(lk) w+=tw(lk)+" Lakh "; if(tk) w+=tw(tk)+" Thousand "; if(r) w+=th(r);
  w=w.trim()+" Rupees"; if(p>0) w+=" and "+tw(p)+" Paise"; return w+" Only";
}

function balColor(n) { return n < 0 ? 'var(--red)' : n > 0 ? 'var(--green)' : 'var(--t3)'; }
function balColorLight(n) { return n < 0 ? '#FF8A8A' : n > 0 ? '#7EEAB0' : '#fff'; }

// ─── API Helper ──────────────────────────────────────────────
async function api(url, opts = {}) {
  try {
    const detectedTimeZone = window.__currencyPrefs?.timeZone || detectCurrencyPrefs().timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const detectedLocale = window.__currencyPrefs?.localeCode || navigator.language || Intl.DateTimeFormat().resolvedOptions().locale || 'en-IN';
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', 'X-Client-Timezone': detectedTimeZone, 'X-Client-Locale': detectedLocale, ...opts.headers },
      ...opts,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) { window.location.href = '/login'; return; }
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      return {
        success: false,
        error: res.status === 404
          ? 'API route not found. The server may need a restart.'
          : (text?.trim() || `Request failed with status ${res.status}`),
        status: res.status,
      };
    }
    const data = await res.json();
    if (res.ok) return data;
    return {
      success: false,
      status: res.status,
      ...data,
    };
  } catch (err) {
    console.error('[api] Error calling', url, err);
    return {
      success: false,
      error: err?.message || 'Network request failed',
    };
  }
}

// ─── Toast Notifications ─────────────────────────────────────
function toast(message, type = 'info', duration = 3500) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);
  }

  const icons = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<span class="toast-icon">${icons[type] || icons.info}</span><span class="toast-msg">${message}</span><button class="toast-close" onclick="this.parentElement.remove()">✕</button>`;
  container.appendChild(t);

  // Trigger animation
  requestAnimationFrame(() => t.classList.add('toast-show'));

  // Auto remove
  setTimeout(() => {
    t.classList.remove('toast-show');
    t.addEventListener('transitionend', () => t.remove(), { once: true });
  }, duration);
}

// Confirm dialog replacement — centered overlay, returns a Promise
// message is HTML: escape user data. Options: title, confirmText, cancelText, icon (text) and tone ('whatsapp').
function confirmDialog(message, options = {}) {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay' + (options.tone ? ' confirm-' + options.tone : '');
    overlay.innerHTML = `
      <div class="confirm-box" role="alertdialog" aria-modal="true" aria-describedby="confirmMsg" ${options.title ? 'aria-labelledby="confirmTitle"' : ''}>
        <div class="confirm-icon" aria-hidden="true">${escHtml(options.icon || '⚠')}</div>
        ${options.title ? `<div class="confirm-title" id="confirmTitle">${escHtml(options.title)}</div>` : ''}
        <div class="confirm-msg" id="confirmMsg">${message}</div>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn-yes">${escHtml(options.confirmText || 'Yes, proceed')}</button>
          <button type="button" class="confirm-btn-no">${escHtml(options.cancelText || 'Cancel')}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('confirm-show'));

    let done = false;
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
      else if (e.key === 'Tab') {
        // Keep keyboard focus inside the dialog.
        const [first, last] = [overlay.querySelector('.confirm-btn-yes'), overlay.querySelector('.confirm-btn-no')];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    const close = (result) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.classList.remove('confirm-show');
      overlay.style.pointerEvents = 'none';
      // Remove even when transitions are disabled and transitionend never fires.
      setTimeout(() => overlay.remove(), 260);
      if (previous && document.contains(previous)) previous.focus?.();
      resolve(result);
    };
    overlay.querySelector('.confirm-btn-yes').onclick = () => close(true);
    overlay.querySelector('.confirm-btn-no').onclick  = () => close(false);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(false); });
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('.confirm-btn-yes').focus();
  });
}

// Modal Helper
function openModal(title, bodyHTML) {
  const headerActions = window.__modalHeaderActionsHTML || '';
  const extraModalClass = String(window.__modalClassName || '').trim();
  const extraOverlayClass = String(window.__modalOverlayClassName || '').trim();
  window.__modalHeaderActionsHTML = '';
  const modal = document.getElementById('modalContent');
  modal.className = `modal${extraModalClass ? ` ${extraModalClass}` : ''}`;
  modal.innerHTML = `
    <div class="modal-head"><h3>${title}</h3><div class="modal-head-actions">${headerActions}<button onclick="closeModal()">x</button></div></div>
    <div class="modal-body">${bodyHTML}</div>`;
  document.body.classList.add('modal-open');
  const overlay = document.getElementById('modalOverlay');
  overlay.className = `overlay${extraOverlayClass ? ` ${extraOverlayClass}` : ''}`;
  overlay.style.display = 'flex';
  overlay.scrollTop = 0;
  repairMojibakeInNode(modal);
}

function bindModalSubmit(handler) {
  const body = document.querySelector('#modalContent .modal-body');
  if (!body || typeof handler !== 'function') return;
  body.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    const tag = (event.target?.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'BUTTON') return;
    event.preventDefault();
    handler();
  });
}

// showModal: places raw HTML inside a padded modal wrapper
function showModal(html) {
  const extraModalClass = String(window.__modalClassName || '').trim();
  const extraOverlayClass = String(window.__modalOverlayClassName || '').trim();
  const modal = document.getElementById('modalContent');
  modal.className = `modal${extraModalClass ? ` ${extraModalClass}` : ''}`;
  modal.innerHTML = '<div class="modal-inner">' + html + '</div>';
  document.body.classList.add('modal-open');
  const overlay = document.getElementById('modalOverlay');
  overlay.className = `overlay${extraOverlayClass ? ` ${extraOverlayClass}` : ''}`;
  overlay.style.display = 'flex';
  overlay.scrollTop = 0;
  repairMojibakeInNode(modal);
}

function closeModal(e) {
  if (e && e.target !== e.currentTarget) return;
  window.__modalHeaderActionsHTML = '';
  window.__modalClassName = '';
  window.__modalOverlayClassName = '';
  document.body.classList.remove('modal-open');
  const modal = document.getElementById('modalContent');
  modal.className = 'modal';
  const overlay = document.getElementById('modalOverlay');
  overlay.className = 'overlay';
  overlay.style.display = 'none';
}
setCurrencyPrefs(window.__currencyPrefs);
startMojibakeRepairObserver();

function whatsappTemplateBadge(title,info) {
  const tone=info?.approved ? 'ready' : ['review','blocked'].includes(info?.tone) ? info.tone : 'review';
  const icon={ready:'🟢',review:'🟡',blocked:'🔴'}[tone];
  const effect={ready:'Ready to send',review:'Sending disabled until Meta approves it.',
    blocked:'Sending disabled. Fix the template in WhatsApp Manager.'}[tone];
  return `<div class="wc-template ${tone}" data-tone="${tone}">
    <strong><span aria-hidden="true">${icon}</span> ${escHtml(title)} · ${escHtml(info?.label || 'Unable to verify')}</strong>
    <small>${info ? escHtml(info.name+' ('+info.language+')') : ''}</small>
    <small>${effect} ${escHtml(info?.reason || '')}</small>
  </div>`;
}

function whatsappConfirm(title,html,confirmText) {
  return confirmDialog(html,{title,confirmText,cancelText:'Cancel',icon:'💬',tone:'whatsapp'});
}

// Why a Cloud API send button is disabled, in the order the user has to fix it. Empty means sendable.
function whatsappSendBlocker(info,consent,lastStatus) {
  if (!info?.approved) return info?.tone==='blocked'
    ? 'Template '+String(info.label||'unavailable').toLowerCase()+'. Fix it in WhatsApp Manager.'
    : 'Waiting for Meta to approve the template. Sending turns on automatically.';
  if (!consent) return 'Record consent to enable sending.';
  if (['queued','sending'].includes(lastStatus)) return 'Sending now. Refresh for the result.';
  return '';
}
