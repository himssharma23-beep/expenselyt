let captureState = null;
let captureItems = [];
let captureAdminUser = null;
let captureBusy = false;
async function refreshCaptureAvailability() {
  try {
    const response = await fetch('/api/capture/access',{credentials:'same-origin',signal:AbortSignal.timeout(2500)});
    if(!response.ok) return;
    window.captureAvailability = await response.json();
    const button = document.querySelector('[data-tab="smartcapture"]');
    if(button) button.style.display = Object.values(window.captureAvailability.permissions || {}).some(Boolean) ? '' : 'none';
    if(window.SidebarUi) window.SidebarUi.renderCounts();
  } catch (_) { /* Optional feature stays hidden; normal pages are already loaded. */ }
}
async function captureRequest(path, options = {}) {
  const response = await fetch('/api/capture'+path, { credentials:'same-origin', ...options,
    headers:options.body instanceof FormData ? {} : {'Content-Type':'application/json'},
    body:options.body instanceof FormData ? options.body : options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json();
  if(!response.ok) throw new Error(data.error || 'Capture request failed.');
  return data;
}
async function captureRun(work) {
  if(captureBusy) return;
  captureBusy = true;
  try { await work(); } catch(e) { toast(escHtml(e.message),'error'); }
  finally { captureBusy = false; }
}
// Admin: which capture methods a user may use. Grouped switches, presets and a live count.
const CAPTURE_GROUPS = [
  ['Quick entry', ['manual', 'clipboard', 'voice']],
  ['Email', ['email_gmail', 'email_outlook', 'email_forward']],
  ['Phone', ['android_notification', 'android_sms', 'ios_shortcut']],
  ['Files', ['receipt_image', 'statement_import']],
  ['AI & automation', ['ai_read', 'auto_save']],
];
const CAPTURE_PRESET = { basic: ['manual', 'clipboard', 'receipt_image', 'statement_import'], email: ['manual', 'clipboard', 'email_gmail', 'ai_read'] };
const CAPTURE_METHOD_ICON = { manual: 'text', clipboard: 'text', voice: 'mic', email_gmail: 'mail', email_outlook: 'mail', email_forward: 'mail', android_notification: 'phone', android_sms: 'phone', ios_shortcut: 'phone', receipt_image: 'receipt', statement_import: 'file', ai_read: 'spark', auto_save: 'check' };
function capturePermCount() {
  const boxes = [...document.querySelectorAll('[data-capture-permission]')];
  const el = document.getElementById('capturePermCount');
  if (el) el.textContent = boxes.filter(b => b.checked).length + ' of ' + boxes.length + ' on';
}
function capturePermPreset(name) {
  const keep = name === 'all' ? null : (CAPTURE_PRESET[name] || []);
  document.querySelectorAll('[data-capture-permission]').forEach(b => { b.checked = keep ? keep.includes(b.dataset.capturePermission) : true; });
  capturePermCount();
}
async function showCapturePermissions(userId) {
  return captureRun(async () => {
    const data = await captureRequest('/admin/users/'+userId);
    captureAdminUser = Number(userId);
    const configured = data.configured || {};
    const listed = new Set(CAPTURE_GROUPS.flatMap(g => g[1]));
    const groups = CAPTURE_GROUPS.map(([title, keys]) => [title, keys.filter(k => Object.hasOwn(data.methods, k))]);
    const extra = Object.keys(data.methods).filter(k => !listed.has(k));
    if (extra.length) groups.push(['Other', extra]);
    const row = key => {
      const missing = Object.hasOwn(configured, key) && !configured[key];
      return `<label class="scx-prow">
        <span class="scx-prow-ic">${captureSvg(CAPTURE_METHOD_ICON[key] || 'text', 16)}</span>
        <span class="scx-method-txt"><b>${escHtml(data.methods[key])}</b><small>${escHtml(CAPTURE_HINT[key] || '')}${missing ? ' · <em>server keys not set</em>' : ''}</small></span>
        <input type="checkbox" class="scx-switch" data-capture-permission="${key}" ${data.permissions[key] ? 'checked' : ''} onchange="capturePermCount()">
      </label>`;
    };
    window.__modalClassName = 'scx-pmodal';
    openModal(`<span class="skd-mh"><span class="skd-mh-ic">${captureSvg('check', 17)}</span><span class="skd-mh-t"><b>Smart Capture access</b><small>User #${Number(userId)} · choose what they can use</small></span></span>`, `<div class="scx-review scx-perm">
      <div class="scx-perm-bar">
        <span class="scx-pill is-good" id="capturePermCount"></span>
        <span class="scx-perm-presets"><button type="button" class="scx-btn is-ghost" onclick="capturePermPreset('basic')">Basic</button><button type="button" class="scx-btn is-ghost" onclick="capturePermPreset('email')">Email + AI</button><button type="button" class="scx-btn is-ghost" onclick="capturePermPreset('all')">All</button><button type="button" class="scx-btn is-ghost" onclick="capturePermPreset('none')">None</button></span>
      </div>
      <p class="scx-note">Everything is off by default. After you allow a method, the user still turns it on and grants access to their phone or mailbox themselves.</p>
      <div class="scx-pgroups">${groups.filter(g => g[1].length).map(([title, keys]) => `<section class="scx-pgroup"><h4>${escHtml(title)}</h4>${keys.map(row).join('')}</section>`).join('')}</div>
      <div class="modal-footer"><button class="btn btn-s" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="saveCapturePermissions()">Save permissions</button></div>
    </div>`);
    capturePermCount();
  });
}
async function saveCapturePermissions() {
  return captureRun(async () => {
    const permissions = Object.fromEntries([...document.querySelectorAll('[data-capture-permission]')].map(el => [el.dataset.capturePermission,el.checked]));
    await captureRequest('/admin/users/'+captureAdminUser,{method:'PUT',body:{permissions}});
    closeModal(); toast('Capture permissions saved.','success');
  });
}
// ── Smart Capture page ──────────────────────────────────────────────────────────────────────────
// Header with counts, the review inbox as the main column; Gmail, quick add and capture settings on
// the side. Styles: public/css/capture.css (scx-).
const CAPTURE_SOURCE = {
  manual: ['Typed', 'text'], clipboard: ['Pasted', 'text'], android_notification: ['Notification', 'phone'], android_sms: ['SMS', 'phone'],
  ios_shortcut: ['Shortcut', 'phone'], email_gmail: ['Gmail', 'mail'], email_outlook: ['Outlook', 'mail'], email_forward: ['Forwarded email', 'mail'],
  receipt_image: ['Receipt', 'receipt'], statement_import: ['Statement', 'file'], voice: ['Voice', 'mic'],
};
const CAPTURE_HINT = {
  manual: 'Paste or type a bank alert to read it', clipboard: 'Import what you copied', android_notification: 'Bank and UPI app notifications (phone app)',
  android_sms: 'Bank SMS (Android app)', ios_shortcut: 'Apple Shortcuts automation', email_gmail: 'Reads alerts from the bank senders you choose',
  email_outlook: 'Reads alerts from the bank senders you choose', email_forward: 'Forward bank emails to a private address',
  receipt_image: 'Photo or screenshot of a bill', statement_import: 'CSV, Excel or PDF bank statement', voice: 'Say what you spent',
  ai_read: 'Reads unusual formats and suggests a category', auto_save: 'Adds very confident debits without review',
};
const CAPTURE_ICON = {
  mail: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  file: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 13h5M10 17h5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  sync: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-14 5.3L4 15"/><path d="M4 20v-5h5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  inbox: '<path d="M4 13h4l2 3h4l2-3h4"/><path d="M5 5h14l1 8v6H4v-6z"/>',
};
function captureSvg(name, size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CAPTURE_ICON[name] || CAPTURE_ICON.text}</svg>`;
}
function captureMoney(item) {
  const value = Number(item.amount || 0);
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: item.currency || 'INR', maximumFractionDigits: 2 }).format(value); }
  catch (_) { return `${escHtml(item.currency || '')} ${value.toFixed(2)}`; }
}
function captureWhen(value) {
  if (!value) return '';
  const d = new Date(String(value).length === 10 ? value + 'T00:00:00' : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function captureAgo(value) {
  if (!value) return 'never';
  const mins = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (!Number.isFinite(mins)) return 'never';
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  if (mins < 1440) return Math.round(mins / 60) + ' h ago';
  return captureWhen(value);
}
const CAPTURE_DIRECTION = { debit: ['Spent', 'is-out'], credit: ['Received', 'is-in'], refund: ['Refund', 'is-in'], transfer: ['Transfer', 'is-mute'], pending: ['Not completed', 'is-warn'] };

function captureInboxRow(item, state) {
  const [srcLabel, srcIcon] = CAPTURE_SOURCE[item.source] || [state.methods[item.source] || item.source, 'text'];
  const [dirLabel, dirClass] = CAPTURE_DIRECTION[item.transaction_direction] || [item.transaction_direction || 'Payment', 'is-mute'];
  const canAdd = item.transaction_direction === 'debit';
  return `<article class="scx-item">
    <div class="scx-item-ic">${captureSvg(srcIcon, 18)}</div>
    <div class="scx-item-main">
      <div class="scx-item-top"><b>${escHtml(item.item_name || 'Payment')}</b><span class="scx-amt ${dirClass}">${canAdd ? '−' : ''}${captureMoney(item)}</span></div>
      <div class="scx-item-meta">
        <span>${escHtml(captureWhen(item.purchase_date))}</span><i></i>
        <span>${escHtml(srcLabel)}</span>
        <span class="scx-tag ${dirClass}">${escHtml(dirLabel)}</span>
        ${item.category ? `<span class="scx-tag">${escHtml(item.category)}</span>` : ''}
        ${Number(item.confidence) >= 90 ? '<span class="scx-tag is-good">High match</span>' : ''}
      </div>
      ${item.possible_duplicate_id ? '<div class="scx-warn">Possible duplicate: check your existing entries before adding.</div>' : ''}
      ${item.parsed_text ? `<details class="scx-raw"><summary>Original message</summary><p>${escHtml(String(item.parsed_text).slice(0, 400))}</p></details>` : ''}
    </div>
    <div class="scx-item-act">
      <button class="scx-btn is-main" onclick="captureReview(${Number(item.id)})">${canAdd ? 'Review & add' : 'Review'}</button>
      <button class="scx-btn is-ghost" onclick="captureIgnore(${Number(item.id)})">Ignore</button>
    </div>
  </article>`;
}

function captureMailboxCard(key, state) {
  const label = key === 'email_gmail' ? 'Gmail' : 'Outlook';
  const box = state.mailboxes.find((m) => m.method === key);
  const ready = !Object.hasOwn(state.configured, key) || state.configured[key];
  const status = !ready ? ['Setup needed', 'is-warn'] : box ? (box.last_error ? ['Needs attention', 'is-bad'] : ['Connected', 'is-good']) : ['Not connected', 'is-mute'];
  return `<section class="scx-card scx-mail">
    <div class="scx-card-head">
      <div class="scx-card-ic">${captureSvg('mail', 18)}</div>
      <div class="scx-card-title"><b>${label}</b><span>${box ? escHtml(box.email) : 'Bank alert emails, read automatically'}</span></div>
      <span class="scx-pill ${status[1]}">${status[0]}</span>
    </div>
    ${box ? `<div class="scx-mail-sync">${captureSvg('sync', 13)} Last checked ${escHtml(captureAgo(box.last_sync_at))}</div>` : ''}
    ${box && box.last_error ? `<div class="scx-error">${escHtml(box.last_error)}</div>` : ''}
    ${!ready ? '<p class="scx-note">The server is missing its Google keys. Ask your administrator to finish the Gmail setup.</p>' : `
    <label class="scx-field"><span>Bank sender addresses</span>
      <input class="scx-input" id="captureSenders" placeholder="e.g. alerts@yourbank.com, cards@yourbank.com" autocomplete="off" spellcheck="false">
      <small>Open a bank alert in your inbox and copy the address in <b>From</b>. Only these senders are read, last 30 days.</small>
    </label>
    <div class="scx-row-btns">
      <button class="scx-btn is-main" onclick="captureConnectEmail('${key}')">${box ? 'Reconnect' : 'Connect ' + label}</button>
      ${box ? `<button class="scx-btn" onclick="captureSyncEmail('${key}')">${captureSvg('sync', 14)} Sync now</button>
      <button class="scx-btn is-ghost is-danger" onclick="captureDisconnectEmail('${key}')">Disconnect</button>` : ''}
    </div>`}
  </section>`;
}

function captureQuickAdd(state, enabled) {
  const files = ['receipt_image', 'statement_import', 'voice'].filter(enabled);
  const text = enabled('manual') || enabled('clipboard');
  if (!text && !files.length) return '';
  const accept = { receipt_image: 'image/*', voice: 'audio/*', statement_import: '.csv,.xlsx,.xls,.pdf' };
  const icon = { receipt_image: 'receipt', voice: 'mic', statement_import: 'file' };
  return `<section class="scx-card">
    <div class="scx-card-head"><div class="scx-card-ic">${captureSvg('text', 18)}</div><div class="scx-card-title"><b>Add from a message or file</b><span>${enabled('ai_read') ? 'AI reading is on' : 'Read by rules · turn on AI for unusual formats'}</span></div></div>
    ${text ? `<textarea class="scx-input scx-text" id="captureText" rows="4" placeholder="Paste a bank SMS, UPI alert or payment email…"></textarea>
    <div class="scx-row-btns">
      ${enabled('manual') ? `<button class="scx-btn is-main" onclick="captureSubmitText('manual')">${captureSvg('spark', 14)} Read transaction</button>` : ''}
      ${enabled('clipboard') ? `<button class="scx-btn" onclick="capturePaste()">Paste clipboard</button><button class="scx-btn is-ghost" onclick="captureSubmitText('clipboard')">Import pasted</button>` : ''}
    </div>` : ''}
    ${files.length ? `<div class="scx-files">${files.map((key) => `<label class="scx-file">${captureSvg(icon[key], 18)}<b>${escHtml((CAPTURE_SOURCE[key] || [state.methods[key]])[0])}</b><small>${escHtml(CAPTURE_HINT[key] || '')}</small><input type="file" accept="${accept[key]}" onchange="captureImport('${key}',this)"></label>`).join('')}</div>` : ''}
    ${enabled('statement_import') ? '<p class="scx-note">Statements: date, description, debit/credit (or amount + type), optional reference. Up to 200 rows; PDFs need selectable text.</p>' : ''}
  </section>`;
}

function captureMethodsCard(state, enabled) {
  const keys = Object.keys(state.methods).filter((key) => state.permissions[key]);
  return `<section class="scx-card">
    <div class="scx-card-head"><div class="scx-card-ic">${captureSvg('check', 18)}</div><div class="scx-card-title"><b>Capture methods</b><span>Turn on the ways you want to capture</span></div></div>
    ${keys.length ? `<div class="scx-methods">${keys.map((key) => {
      const missing = Object.hasOwn(state.configured, key) && !state.configured[key];
      return `<label class="scx-method${missing ? ' is-off' : ''}">
        <span class="scx-method-txt"><b>${escHtml(state.methods[key])}</b><small>${missing ? 'Server setup needed' : escHtml(CAPTURE_HINT[key] || '')}</small></span>
        <input type="checkbox" class="scx-switch" ${state.preferences[key] ? 'checked' : ''} ${missing ? 'disabled' : ''} onchange="captureToggle('${key}',this.checked)">
      </label>`;
    }).join('')}</div>` : '<p class="scx-note">No capture methods are enabled for your account yet. Ask your administrator.</p>'}
    ${enabled('ios_shortcut') || enabled('email_forward') ? `<div class="scx-row-btns scx-setup">
      ${enabled('ios_shortcut') ? `<button class="scx-btn" onclick="captureGenerateToken('ios_shortcut')">iPhone Shortcut setup</button><button class="scx-btn is-ghost" onclick="captureRevokeToken('ios_shortcut')">Revoke</button>` : ''}
      ${enabled('email_forward') ? `<button class="scx-btn" onclick="captureGenerateToken('email_forward')">Forwarding address</button><button class="scx-btn is-ghost" onclick="captureRevokeToken('email_forward')">Revoke</button>` : ''}
    </div>` : ''}
    <p class="scx-note">Android SMS and notification capture are set up in the phone app.</p>
  </section>`;
}

async function loadTransactionCapture() {
  try {
    const [state,items] = await Promise.all([captureRequest('/methods'),captureRequest('/items')]);
    captureState = state; captureItems = items.items;
    const enabled = key => state.permissions[key] && state.preferences[key];
    const pending = captureItems.filter(i => i.status === 'pending');
    const done = captureItems.filter(i => i.status !== 'pending');
    const added = done.filter(i => i.status === 'added').length;
    const connected = state.mailboxes.length;
    const activeCount = Object.keys(state.methods).filter(enabled).length;
    const mailKeys = ['email_gmail','email_outlook'].filter(key => state.permissions[key] && (state.preferences[key] || state.mailboxes.some(m => m.method === key)));
    document.getElementById('main').innerHTML = `<div class="tab-content scx-page">
      <section class="scx-hero">
        <div class="scx-hero-top">
          <div class="scx-hero-title"><h1>Smart Capture</h1><span>Bank alerts, emails, receipts and statements land here for one-tap review.</span></div>
          <div class="scx-hero-actions">
            ${state.mailboxes.length ? `<button class="scx-hbtn" onclick="captureSyncEmail('${escHtml(state.mailboxes[0].method)}')">${captureSvg('sync', 15)} Sync email</button>` : ''}
            <button class="scx-hbtn" onclick="loadTransactionCapture()">${captureSvg('refresh', 15)} Refresh</button>
          </div>
        </div>
        <div class="scx-kpis">
          <div class="scx-kpi is-hot"><small>To review</small><b>${pending.length}</b></div>
          <div class="scx-kpi"><small>Added to expenses</small><b>${added}</b></div>
          <div class="scx-kpi"><small>Email inboxes</small><b>${connected}</b></div>
          <div class="scx-kpi"><small>Methods on</small><b>${activeCount}</b></div>
        </div>
      </section>
      <div class="scx-grid">
        <div class="scx-col">
          <section class="scx-panel">
            <div class="scx-panel-head"><h2>Review inbox</h2><span>${pending.length ? pending.length + ' waiting' : 'All caught up'}</span></div>
            ${pending.length ? `<div class="scx-list">${pending.map(item => captureInboxRow(item, state)).join('')}</div>` : `<div class="scx-empty">${captureSvg('inbox', 34)}<b>No pending transactions</b><span>New payments from your connected sources will show up here to confirm.</span></div>`}
          </section>
          ${done.length ? `<section class="scx-panel">
            <div class="scx-panel-head"><h2>Recently processed</h2><span>Last ${Math.min(done.length, 20)}</span></div>
            <div class="scx-recent">${done.slice(0, 20).map(i => `<div class="scx-rrow"><span class="scx-rname">${escHtml(i.item_name || 'Payment')}</span><span class="scx-rmeta">${escHtml(captureWhen(i.purchase_date))} · ${escHtml((CAPTURE_SOURCE[i.source] || [i.source])[0])}</span><span class="scx-ramt">${captureMoney(i)}</span><span class="scx-tag ${i.status === 'added' ? 'is-good' : 'is-mute'}">${i.status === 'added' ? 'Added' : 'Ignored'}</span></div>`).join('')}</div>
          </section>` : ''}
        </div>
        <aside class="scx-side">
          ${mailKeys.map(key => captureMailboxCard(key, state)).join('')}
          ${captureQuickAdd(state, enabled)}
          ${captureMethodsCard(state, enabled)}
          <p class="scx-privacy">AI reading sends the selected transaction text to the configured AI provider. Card numbers and OTPs are removed first.</p>
        </aside>
      </div>
    </div>`;
  } catch(e) { document.getElementById('main').innerHTML = '<div class="tab-content">'+escHtml(e.message)+'</div>'; }
}
async function captureToggle(key,value) { return captureRun(async () => { await captureRequest('/preferences',{method:'PUT',body:{preferences:{[key]:value}}}); await loadTransactionCapture(); }); }
async function capturePaste() { return captureRun(async () => { document.getElementById('captureText').value = await navigator.clipboard.readText(); }); }
async function captureSubmitText(method) {
  return captureRun(async () => { const text = document.getElementById('captureText').value; await captureRequest('/items',{method:'POST',body:{method,text,ai:!!captureState.preferences.ai_read}}); await loadTransactionCapture(); });
}
async function captureImport(method,input) {
  const file = input.files[0]; if(!file) return;
  return captureRun(async () => { const body = new FormData(); body.append('file',file); body.append('ai',captureState.preferences.ai_read ? 'true' : 'false'); const result = await captureRequest('/import/'+method,{method:'POST',body}); toast(`${result.items.length} suggestions, ${result.skipped.length} skipped.`,'success'); await loadTransactionCapture(); });
}
async function captureGenerateToken(method) {
  return captureRun(async () => {
    const result = await captureRequest('/tokens/'+method,{method:'POST'});
    const value = result.address || `URL: ${result.endpoint}\nMethod: POST\nAuthorization: Bearer ${result.token}\nContent-Type: application/json\nJSON: {"text":"<Shortcut Input>","ai":false}`;
    openModal(method === 'email_forward' ? 'Forwarding address' : 'Apple Shortcuts setup',`<p>Keep these details private. Generating another token revokes the previous one.</p><textarea class="fi" id="captureSetupSecret" rows="8" readonly>${escHtml(value)}</textarea><p>${method === 'email_forward' ? 'Create an email rule that forwards transaction alerts to this address.' : 'Create an Apple Shortcuts Message, supported Notification (iOS 27), or Wallet automation. Use Get Contents of URL and pass the available transaction text as the JSON text field.'}</p><button class="btn btn-s" onclick="navigator.clipboard.writeText(document.getElementById('captureSetupSecret').value)">Copy</button><button class="btn btn-p" onclick="closeModal()">Close</button>`);
  });
}
async function captureRevokeToken(method) { return captureRun(async () => { await captureRequest('/tokens/'+method,{method:'DELETE'}); toast('Capture token revoked.','success'); }); }
async function captureConnectEmail(method) { return captureRun(async () => { const result = await captureRequest('/email/'+method+'/connect',{method:'POST',body:{senders:document.getElementById('captureSenders').value}}); window.location.assign(result.url); }); }
async function captureSyncEmail(method) { return captureRun(async () => { const result = await captureRequest('/email/'+method+'/sync',{method:'POST'}); toast(`${result.imported} imported, ${result.skipped} skipped.${result.has_more ? ' Sync again for more.' : ''}`,'success'); await loadTransactionCapture(); }); }
async function captureDisconnectEmail(method) { return captureRun(async () => { await captureRequest('/email/'+method,{method:'DELETE'}); await loadTransactionCapture(); }); }
async function captureIgnore(id) { return captureRun(async () => { await captureRequest('/items/'+id,{method:'PATCH',body:{status:'ignored'}}); await loadTransactionCapture(); }); }
async function captureReview(id) {
  return captureRun(async () => {
    const item = captureItems.find(i => Number(i.id) === id);
    const bankResult = await api('/api/banks'), cardResult = await api('/api/cc/cards');
    const [dirLabel] = CAPTURE_DIRECTION[item.transaction_direction] || [item.transaction_direction || 'Payment'];
    openModal('Review transaction',`<div class="scx-review">
      <div class="scx-review-top"><span class="scx-tag">${escHtml(dirLabel)}</span><span class="scx-tag">${escHtml((CAPTURE_SOURCE[item.source] || [item.source])[0])}</span>${item.transaction_direction !== 'debit' ? '<span class="scx-note">Only money spent can be added. Credits, refunds, transfers and failed payments stay out of expenses.</span>' : ''}</div>
      ${item.possible_duplicate_id ? '<div class="scx-warn">Possible duplicate. Check your expenses first.</div>' : ''}
      <div class="scx-form">
        <label class="scx-field is-wide"><span>Name</span><input class="fi" id="captureName" value="${escHtml(item.item_name)}"></label>
        <label class="scx-field"><span>Amount</span><input class="fi" id="captureAmount" type="number" min="0.01" step="0.01" value="${Number(item.amount)}"></label>
        <label class="scx-field"><span>Date</span><input class="fi" id="captureDate" type="date" value="${escHtml(item.purchase_date)}"></label>
        <label class="scx-field is-wide"><span>Category</span><input class="fi" id="captureCategory" value="${escHtml(item.category)}" placeholder="e.g. Food"></label>
        <label class="scx-field"><span>Paid from bank</span><select class="fi" id="captureBank"><option value="">None</option>${(bankResult.banks || []).map(b => `<option value="${Number(b.id)}" ${Number(item.bank_account_id) === Number(b.id) ? 'selected' : ''}>${escHtml(b.bank_name)} ${escHtml(b.account_name || '')}</option>`).join('')}</select></label>
        <label class="scx-field"><span>Or credit card</span><select class="fi" id="captureCard"><option value="">None</option>${(cardResult.cards || []).map(c => `<option value="${Number(c.id)}" ${Number(item.card_id) === Number(c.id) ? 'selected' : ''}>${escHtml(c.card_name)} **${escHtml(c.last4)}</option>`).join('')}</select></label>
      </div>
      <label class="scx-confirm"><input id="captureConfirmed" type="checkbox"> I confirm this is an expense and I have checked for duplicates.</label>
      <div class="modal-footer"><button class="btn btn-s" onclick="closeModal()">Cancel</button><button class="btn btn-p" onclick="captureConfirm(${id})">Add expense</button></div>
    </div>`);
  });
}
async function captureConfirm(id) {
  return captureRun(async () => {
    if(!document.getElementById('captureConfirmed').checked) throw new Error('Confirm this expense first.');
    await captureRequest('/items/'+id+'/confirm',{method:'POST',body:{item_name:document.getElementById('captureName').value,amount:Number(document.getElementById('captureAmount').value),purchase_date:document.getElementById('captureDate').value,category:document.getElementById('captureCategory').value,bank_account_id:Number(document.getElementById('captureBank').value) || null,card_id:Number(document.getElementById('captureCard').value) || null,confirm_expense:true}});
    closeModal(); await loadTransactionCapture();
  });
}
