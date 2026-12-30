// WhatsApp messages and replies inbox, and delivery status (ticks), for the society, tenant and Live Split pages.
// Buttons marked data-wa-inbox="society|tenant|live_split" data-wa-id="<id>" stay hidden until the server
// says WhatsApp Cloud is on for that society/building/user or it already has replies.

// Delivery status as WhatsApp shows it. Meta only reports "read" when the person has read receipts on.
const WA_STATUS = {
  queued: { tick: '🕓', label: 'Queued', tone: 'wait' },
  sending: { tick: '🕓', label: 'Sending', tone: 'wait' },
  accepted: { tick: '✓', label: 'Sent', tone: 'sent' },
  sent: { tick: '✓', label: 'Sent', tone: 'sent' },
  delivered: { tick: '✓✓', label: 'Delivered', tone: 'delivered' },
  read: { tick: '✓✓', label: 'Read', tone: 'read' },
  failed: { tick: '✕', label: 'Failed', tone: 'failed' },
  unknown: { tick: '?', label: 'Unconfirmed', tone: 'wait' },
  cancelled: { tick: '–', label: 'Cancelled', tone: 'wait' },
};
const WA_NOT_READ = ['accepted', 'sent', 'delivered'];

function waStatusInfo(status) {
  return WA_STATUS[status] || { tick: '?', label: String(status || 'Unknown'), tone: 'wait' };
}

// at: when the status last changed (updated_at). error: Meta error code for failures.
function waStatusHtml(status, at, error) {
  const info = waStatusInfo(status);
  const when = at ? waInboxTime(at) : '';
  const title = info.label + (when ? ' · ' + when : '') + (status === 'delivered' ? ' · not read yet, or read receipts are off' : '');
  return `<span class="wa-tick wa-tick-${info.tone}" title="${escHtml(title)}"><i aria-hidden="true">${info.tick}</i>${escHtml(info.label)}${error ? ' · ' + escHtml(String(error)) : ''}${when ? `<small>${escHtml(when)}</small>` : ''}</span>`;
}

// statuses: the latest status per person. Returns counts and a chip row.
function waStatusSummary(statuses) {
  const counts = { read: 0, delivered: 0, sent: 0, failed: 0, waiting: 0 };
  for (const status of statuses) {
    const tone = waStatusInfo(status).tone;
    if (tone === 'read') counts.read += 1;
    else if (tone === 'delivered') counts.delivered += 1;
    else if (tone === 'sent') counts.sent += 1;
    else if (tone === 'failed') counts.failed += 1;
    else counts.waiting += 1;
  }
  const chips = [['read', 'Read', '✓✓'], ['delivered', 'Delivered', '✓✓'], ['sent', 'Sent', '✓'], ['failed', 'Failed', '✕'], ['waiting', 'Pending', '🕓']]
    .filter(([key]) => counts[key])
    .map(([key, label, tick]) => `<span class="wa-chip wa-tick-${key === 'waiting' ? 'wait' : key}"><i aria-hidden="true">${tick}</i>${counts[key]} ${label.toLowerCase()}</span>`).join('');
  return { counts, notRead: counts.delivered + counts.sent, html: statuses.length ? `<div class="wa-sum">${chips}</div>` : '' };
}

const WA_INBOX_PATHS = {
  society: id => '/api/societies/' + Number(id) + '/whatsapp-inbox',
  tenant: id => '/api/tenants/buildings/' + Number(id) + '/whatsapp-inbox',
  live_split: () => '/api/live-split/whatsapp-inbox',
};

function waInboxTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const yesterday = new Date(today.getTime() - 86400000).toDateString() === date.toDateString();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  if (yesterday) return 'Yesterday ' + time;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ' ' + time;
}

function waInboxPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^91\d{10}$/.test(digits) ? '+91 ' + digits.slice(2, 7) + ' ' + digits.slice(7) : digits ? '+' + digits : '';
}

function waInboxSetBadge(button, unread) {
  const badge = button.querySelector('.wai-badge');
  if (badge) {
    badge.textContent = unread > 99 ? '99+' : String(unread || '');
    badge.hidden = !unread;
  }
  button.setAttribute('aria-label', (button.dataset.waInbox === 'live_split' ? 'WhatsApp log' : 'WhatsApp messages') + (unread ? ', ' + unread + ' unread repl' + (unread === 1 ? 'y' : 'ies') : ''));
}

// Pages re-render often (filters, search), so counts are reused for 20 seconds.
const waInboxCounts = new Map();
async function refreshWhatsAppInboxButtons(root = document) {
  const buttons = [...root.querySelectorAll('[data-wa-inbox]')];
  await Promise.all(buttons.map(async (button) => {
    const path = WA_INBOX_PATHS[button.dataset.waInbox];
    if (!path) return;
    try {
      const url = path(button.dataset.waId) + '?count=1';
      const cached = waInboxCounts.get(url);
      const result = cached && Date.now() - cached.at < 20000 ? cached.result : await api(url);
      if (!result?.success) return;
      if (!cached || cached.result !== result) waInboxCounts.set(url, { at: Date.now(), result });
      button.hidden = !(result.enabled || result.total > 0);
      waInboxSetBadge(button, result.unread);
    } catch { /* The button simply stays hidden. */ }
  }));
}

function waInboxOutText(message, portal) {
  const parts = [message.text];
  if (message.month && typeof societyMonthLabel === 'function' && portal === 'society') parts.push(societyMonthLabel(message.month));
  else if (message.month && typeof tenantMonthLabel === 'function' && portal === 'tenant') parts.push(tenantMonthLabel(message.month));
  else if (message.month) parts.push(message.month);
  if (Number(message.amount) > 0) {
    parts.push(message.currency && typeof formatLiveSplitMoney === 'function'
      ? formatLiveSplitMoney(message.amount, message.currency) : fmtCur(message.amount));
  }
  return parts.filter(Boolean).join(' · ');
}

const WA_INBOX_COPY = {
  society: { title: 'WhatsApp messages', party: 'member', label: 'Unit', empty: "Reminders and receipts sent to members on WhatsApp, whether they were read, and members' replies show up here." },
  tenant: { title: 'WhatsApp messages', party: 'tenant', label: 'Room', empty: "Bills, reminders and receipts sent to tenants on WhatsApp, whether they were read, and tenants' replies show up here." },
  live_split: { title: 'WhatsApp log', party: 'friend', label: '', empty: 'WhatsApp messages you send to friends, whether they read them, and their replies show up here.' },
};

async function openWhatsAppInbox(portal, id, placeName) {
  const path = WA_INBOX_PATHS[portal];
  const copy = WA_INBOX_COPY[portal];
  if (!path || !copy) return;
  const button = document.querySelector(`[data-wa-inbox="${portal}"][data-wa-id="${Number(id) || 0}"]`);
  openModal(`<span class="wai-title"><span class="wai-mark" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 21l1.3-4.7A9.5 9.5 0 1 1 8 20z"/></svg></span><span>${copy.title}<small>${escHtml(placeName || '')}</small></span></span>`,
    `<div class="wai" data-view="list"><div class="wai-status" role="status">Loading…</div></div>`);
  const modal = document.getElementById('modalContent');
  modal.classList.add('wai-modal');
  const root = modal.querySelector('.wai');
  let data;
  try {
    data = await api(path(id));
    if (!data?.success) throw new Error(data?.error || 'Unable to load WhatsApp messages.');
  } catch (error) {
    root.innerHTML = `<div class="wai-status" role="alert">${escHtml(error.message || 'Unable to load WhatsApp messages.')}</div>`;
    return;
  }
  const threads = data.threads || [];
  if (!threads.length) {
    root.innerHTML = `<div class="wai-empty"><b>No messages yet</b><span>${copy.empty} The last ${Number(data.days) || 90} days are kept.</span></div>`;
    return;
  }

  const unreadTotal = threads.reduce((sum, t) => sum + t.unread, 0);
  const summary = waStatusSummary(threads.map(t => t.last_status).filter(Boolean));
  const replied = threads.filter(t => t.messages.some(m => m.dir === 'in')).length;
  const filters = [['all', 'All', threads.length], ['replies', 'Replies', replied], ['unread', 'Not read yet', summary.notRead]];
  let filter = 'all';
  root.innerHTML = `
    <aside class="wai-list">
      <div class="wai-list-head">
        <div class="wai-list-title"><b>${threads.length} conversation${threads.length === 1 ? '' : 's'}</b>${unreadTotal ? `<span>${unreadTotal} new</span>` : ''}</div>
        ${summary.html}
        <div class="wai-filters" role="group" aria-label="Show">${filters.map(([key, label, count]) =>
          `<button data-filter="${key}" aria-pressed="${key === 'all'}">${label} · ${count}</button>`).join('')}</div>
      </div>
      ${threads.map((t, i) => {
        const lastIn = [...t.messages].reverse().find(m => m.dir === 'in');
        const lastOut = [...t.messages].reverse().find(m => m.dir === 'out');
        const sub = lastIn ? `<span>${escHtml(lastIn.text || '')}</span>`
          : lastOut ? `<span>${escHtml(lastOut.text)}</span>` : '';
        return `<button class="wai-item${t.unread ? ' wai-new' : ''}" data-index="${i}">
          <span class="wai-avatar" aria-hidden="true">${escHtml(String(t.name || '?').trim().slice(0, 1).toUpperCase())}</span>
          <span class="wai-item-main"><span class="wai-item-top"><b>${escHtml(t.name)}</b><small>${escHtml(waInboxTime(t.last_at))}</small></span>
            <span class="wai-item-sub">${t.label && copy.label ? `<em>${copy.label} ${escHtml(t.label)}</em>` : ''}${sub}</span>
            ${t.last_status ? `<span class="wai-item-status">${waStatusHtml(t.last_status)}</span>` : ''}</span>
          ${t.unread ? `<i class="wai-dot">${t.unread}</i>` : ''}
        </button>`;
      }).join('')}
      <p class="wai-none" hidden>Nothing here.</p>
    </aside>
    <section class="wai-thread" aria-live="polite"></section>`;

  const items = [...root.querySelectorAll('.wai-item')];
  root.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => {
    filter = b.dataset.filter;
    root.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    items.forEach(item => {
      const t = threads[item.dataset.index];
      item.hidden = filter === 'replies' ? !t.messages.some(m => m.dir === 'in')
        : filter === 'unread' ? !WA_NOT_READ.includes(t.last_status) : false;
    });
    root.querySelector('.wai-none').hidden = items.some(item => !item.hidden);
  });

  const thread = root.querySelector('.wai-thread');
  function show(index) {
    const t = threads[index];
    items.forEach(item => item.setAttribute('aria-current', String(item.dataset.index === String(index))));
    const phone = String(t.phone || '').replace(/\D/g, '');
    const replyText = encodeURIComponent('Hi ' + String(t.name || '').split(/\s+/)[0] + ', ');
    const details = [t.label && copy.label ? copy.label + ' ' + escHtml(t.label) : '', escHtml(waInboxPhone(t.phone))].filter(Boolean).join(' · ')
      + (t.party_id ? '' : ' · not linked to a ' + copy.party);
    thread.innerHTML = `
      <header class="wai-thread-head">
        <button class="wai-back" aria-label="Back to conversations">‹</button>
        <span class="wai-avatar" aria-hidden="true">${escHtml(String(t.name || '?').trim().slice(0, 1).toUpperCase())}</span>
        <span><b>${escHtml(t.name)}</b><small>${details}</small></span>
        ${phone ? `<a class="wai-reply" target="_blank" rel="noopener" href="https://wa.me/${escHtml(phone)}?text=${replyText}">Reply on WhatsApp</a>` : ''}
      </header>
      <div class="wai-chat">${t.messages.map(m => m.dir === 'out'
        ? `<div class="wai-out"><span>${escHtml(waInboxOutText(m, portal))}</span><small>${escHtml(waInboxTime(m.at))} ${waStatusHtml(m.status, m.status !== 'accepted' ? m.status_at : null)}</small></div>`
        : `<div class="wai-in${m.unread ? ' wai-in-new' : ''}"><span>${escHtml(m.text || '')}</span><small>${escHtml(waInboxTime(m.at))}</small></div>`).join('')}</div>
      <p class="wai-note">${phone ? '“Reply on WhatsApp” opens a chat from your own WhatsApp, not the business number. ' : ''}“Delivered” without “Read” can also mean the person has read receipts turned off.</p>`;
    thread.querySelector('.wai-back').onclick = () => { root.dataset.view = 'list'; };
    root.dataset.view = 'thread';
    const chat = thread.querySelector('.wai-chat');
    chat.scrollTop = chat.scrollHeight;
  }
  items.forEach(item => { item.onclick = () => show(Number(item.dataset.index)); });
  if (window.matchMedia('(min-width: 721px)').matches) { show(0); }
  else root.dataset.view = 'list';

  if (unreadTotal) {
    // Opening the inbox counts as reading it. The "new" marks stay until it is reopened.
    try {
      const result = await api(path(id), { method: 'POST', body: { type: 'read' } });
      if (result?.success) {
        waInboxCounts.delete(path(id) + '?count=1');
        if (button) waInboxSetBadge(button, result.unread);
      }
    } catch { /* Stays unread; try again next time. */ }
  }
}

window.openWhatsAppInbox = openWhatsAppInbox;
window.refreshWhatsAppInboxButtons = refreshWhatsAppInboxButtons;
window.waStatusHtml = waStatusHtml;
window.waStatusSummary = waStatusSummary;
window.waStatusInfo = waStatusInfo;
window.WA_NOT_READ = WA_NOT_READ;
