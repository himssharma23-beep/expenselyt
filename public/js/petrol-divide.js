(function () {
  window.__petrolDivideLoaded = true;
  let petrolMonth = typeof currentMonthStr === 'function' ? currentMonthStr() : `${todayStr().slice(0, 7)}`;
  let petrolData = null;
  let petrolMonths = [];
  let monthOpened = false;
  let entryEditId = null;
  let petrolTab = 'real';
  let pickMonth = petrolMonth;
  let petrolShareUrl = '';
  let draft = {};

  const n = (v) => {
    const val = Number(v);
    return Number.isFinite(val) ? val : 0;
  };
  const r1 = (v) => Math.round(n(v) * 10) / 10;
  const r2 = (v) => Math.round(n(v) * 100) / 100;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const TILES = ['#B4533A', '#2F55B5', '#8E5BA8', '#C27C0E', '#2F7A6B', '#B4235F', '#5C6BC0', '#3B7EA1', '#6B7A71'];
  const ROUTES = ['Home to office', 'Office to home'];
  const today = () => (typeof todayStr === 'function' ? todayStr() : (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date()));
  const monthName = (key) => {
    const m = String(key || '').match(/^(\d{4})-(\d{2})$/);
    return m ? `${MONTH[Number(m[2]) - 1]} ${m[1]}` : String(key || '');
  };
  const hasFakePerm = () => (typeof canAccessFeature === 'function' ? canAccessFeature('petrol_fake') : true);
  const fakeOn = () => hasFakePerm() && !!petrolData?.month?.fake_entries_enabled;
  const initials = (name) => {
    const w = String(name || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  };
  const tileOf = (id, name) => {
    if (!(Number(id) > 0)) return '#1B5E3F';
    let h = 0;
    for (const c of String(name || id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return TILES[h % TILES.length];
  };
  const avatar = (id, name, cls = '') => `<span class="pt-av ${cls}" style="background:${tileOf(id, name)}" aria-hidden="true">${escHtml(Number(id) > 0 ? initials(name) : 'ME')}</span>`;
  const currencySymbol = () => String(fmtCur(0)).replace(/[\d.,\s ]/g, '') || '₹';

  const ICONS = {
    pump: '<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16"/><path d="M3 21h13"/><path d="M7 7h5v4H7z"/><path d="M15 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M4 7h16"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    share: '<path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
    pdf: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    fake: '<path d="M4 9c3-3 5 3 8 0s5 3 8 0"/><path d="M4 15c3-3 5 3 8 0s5 3 8 0"/>',
    alert: '<path d="M12 8v5"/><path d="M12 16.5v.5"/><circle cx="12" cy="12" r="9"/>',
  };
  const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  const toDateInputValue = (raw, monthKey) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    const monthMatch = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
    const monthYear = monthMatch ? Number(monthMatch[1]) : new Date().getFullYear();
    const monthFromKey = monthMatch ? Number(monthMatch[2]) : null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    const dmyMatch = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
    if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
    const namedMonthMatch = s.match(/^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3})\s+(\d{1,2})$/);
    if (namedMonthMatch) {
      const map = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
      const mm = map[String(namedMonthMatch[1] || '').toLowerCase()] || monthFromKey || 1;
      const dd = Math.max(1, Math.min(31, Number(namedMonthMatch[2] || 1)));
      return `${monthYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    const dayOnlyMatch = s.match(/(\d{1,2})$/);
    if (dayOnlyMatch && monthFromKey) {
      const dd = Math.max(1, Math.min(31, Number(dayOnlyMatch[1] || 1)));
      return `${monthYear}-${String(monthFromKey).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2010) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
    return '';
  };
  const monthBounds = (monthKey) => {
    const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return { min: '', max: '' };
    const lastDay = new Date(Number(m[1]), Number(m[2]), 0).getDate();
    return { min: `${m[1]}-${m[2]}-01`, max: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}` };
  };
  const shiftDate = (ymd, days) => {
    const d = new Date(`${ymd}T00:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const cleanFakeSuffix = (remarks) => String(remarks || '').replace(/\s*\(fake\)\s*$/i, '').trim();
  const friendLabel = (friend) => {
    const linked = friend?.linked_user_display_name || friend?.linked_user_username;
    return linked && linked !== friend.name ? `${friend.name} (${linked})` : String(friend?.name || 'Friend');
  };

  // ---------- Shared pop-up shell (same look as the bank and Live Split pop-ups) ----------
  function petrolPopup({ title, sub = '', mark = 'pump', tone = '', wide = false, body, footer }) {
    openModal(escHtml(title), `${body}<div class="fa">${footer}</div>`);
    const modal = document.getElementById('modalContent');
    modal.classList.add('pt-pop');
    if (wide) modal.classList.add('pt-pop-wide');
    const heading = modal.querySelector('.modal-head h3');
    heading.insertAdjacentHTML('beforebegin', `<span class="pt-mark ${tone}">${icon(mark, 20)}</span>`);
    if (sub) heading.insertAdjacentHTML('beforeend', `<small>${escHtml(sub)}</small>`);
    const close = modal.querySelector('.modal-head-actions button:last-child');
    if (close) { close.setAttribute('aria-label', 'Close'); close.textContent = '✕'; }
    modal.append(modal.querySelector('.modal-body > .fa'));
    return modal;
  }
  const popError = (msg) => {
    const el = document.querySelector('.pt-pop .pt-err');
    if (el) el.textContent = msg || '';
    if (msg) toast(msg, 'warning');
    return false;
  };
  const footer = (cta, action, { tone = '', cancel = 'Cancel' } = {}) => `<span class="pt-err" role="alert"></span>
    <button type="button" class="btn btn-g" onclick="closeModal()">${escHtml(cancel)}</button>
    ${cta ? `<button type="button" class="btn btn-p ${tone}" onclick="${action}">${cta}</button>` : ''}`;

  // ---------- Months list ----------
  function monthTileHtml(m) {
    const key = String(m.month_key);
    const [y, mm] = key.split('-');
    const members = Number(m.members_count || 0);
    const fake = hasFakePerm() && m.fake_entries_enabled;
    const share = m.my_share != null ? m.my_share : m.total_amount;
    return `<article class="pt-tile${key === today().slice(0, 7) ? ' pt-now' : ''}" data-month-key="${escHtml(key)}">
      <button type="button" class="pt-open" onclick="petrolOpenMonth('${escHtml(key)}')" aria-label="Open ${escHtml(monthName(key))}">
        <span class="pt-line">
          <span class="pt-cal"><b>${MON[Number(mm) - 1].toUpperCase()}</b><i>'${escHtml(y.slice(2))}</i></span>
          <span class="pt-grow"><strong>${escHtml(monthName(key))}</strong><small class="pt-mono">${fmtCur(m.petrol_price || 0)} / litre</small></span>
          ${fake ? `<span class="pt-badge">Fake ${n(m.fake_increase_pct)}%</span>` : ''}
        </span>
        <span class="pt-tile-amt pt-mono">${fmtCur(share || 0)}</span>
        <small>My share this month</small>
        <span class="pt-pills"><span>${Number(m.entries_count || 0)} entries</span><span>${members ? `${members} member${members === 1 ? '' : 's'}` : 'Only me'}</span></span>
      </button>
      <div class="pt-tact">
        <button type="button" class="pt-ib" title="Edit month" aria-label="Edit ${escHtml(monthName(key))}" onclick="petrolEditMonth('${escHtml(key)}')">${icon('edit', 13)}</button>
        <button type="button" class="pt-ib pt-del" title="Delete month" aria-label="Delete ${escHtml(monthName(key))}" onclick="petrolDeleteMonth('${escHtml(key)}')">${icon('trash', 13)}</button>
      </div>
    </article>`;
  }

  // This month if it isn't added yet, otherwise the month after the newest one.
  function nextFreeMonth() {
    const has = (key) => petrolMonths.some((m) => m.month_key === key);
    const now = today().slice(0, 7);
    if (!has(now)) return now;
    const newest = petrolMonths.map((m) => m.month_key).sort().pop();
    const [y, m] = newest.split('-').map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }

  function renderListOnly() {
    const latest = petrolMonths[0];
    const oldest = petrolMonths[petrolMonths.length - 1];
    const year = latest ? latest.month_key.slice(0, 4) : today().slice(0, 4);
    const yearShare = petrolMonths.filter((m) => m.month_key.slice(0, 4) === year)
      .reduce((s, m) => s + n(m.my_share != null ? m.my_share : m.total_amount), 0);
    const range = latest ? (latest === oldest ? monthName(latest.month_key)
      : `${MON[Number(oldest.month_key.slice(5)) - 1]} ${oldest.month_key.slice(0, 4) === year ? '' : `${oldest.month_key.slice(0, 4)} `}– ${MON[Number(latest.month_key.slice(5)) - 1]} ${year}`) : 'No months yet';
    const stats = [
      ['Months', String(petrolMonths.length), range],
      [`${year} my share`, fmtCur(yearShare), 'All months this year'],
      ['Latest price', latest ? fmtCur(latest.petrol_price) : '—', latest ? `per litre · ${MON[Number(latest.month_key.slice(5)) - 1]}` : 'per litre'],
      ['Entries', String(petrolMonths.reduce((s, m) => s + Number(m.entries_count || 0), 0)), hasFakePerm() ? 'Original + fake' : 'All months'],
    ];
    if (petrolMonths.some((m) => m.month_key === pickMonth)) pickMonth = nextFreeMonth();
    const pickName = monthName(pickMonth);
    document.getElementById('main').innerHTML = `
      <div class="tab-content pt">
        <section class="pt-hero">
          <div class="pt-head">
            <div class="pt-line">
              <span class="pt-hero-mark">${icon('pump', 22)}</span>
              <div><h1>Petrol months</h1><p>Daily commute log, split with Live Split friends</p></div>
            </div>
            <div class="pt-line pt-add">
              <input id="petrolMonthKey" type="month" aria-label="Month to add" value="${escHtml(pickMonth)}" onchange="petrolPickMonth(this.value)">
              <button type="button" class="pt-light" onclick="petrolCreateMonth()">${icon('plus', 14)}Add month</button>
            </div>
          </div>
          <div class="pt-stats">${stats.map(([k, v, s]) => `<div><small>${escHtml(k)}</small><b class="pt-mono">${escHtml(v)}</b><span>${escHtml(s)}</span></div>`).join('')}</div>
        </section>
        <div class="pt-bar"><strong>My months</strong><span>Tap a month to open its daily entries</span></div>
        <div class="pt-grid">
          ${petrolMonths.map(monthTileHtml).join('')}
          <button type="button" class="pt-new" onclick="petrolCreateMonth()"><span>+</span>Add ${escHtml(pickName)}</button>
        </div>
      </div>`;
  }

  // ---------- Month detail ----------
  function entryRowHtml(entry, isFake) {
    const date = toDateInputValue(entry.entry_date, petrolMonth) || entry.entry_date;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : null;
    const remark = cleanFakeSuffix(entry.remarks) || '—';
    const people = entry.members || [];
    const count = Math.max(1, people.length);
    const self = people.find((p) => !(Number(p.friend_id) > 0));
    const dot = /office to home/i.test(remark) ? 'pt-dot-home' : /home to office/i.test(remark) ? 'pt-dot-office' : 'pt-dot-other';
    const shareText = count > 1 ? `${count} × ${fmtCur(people[people.length - 1]?.share_amount || 0)}` : `You: ${fmtCur(self?.share_amount ?? entry.amount_used)}`;
    const title = people.map((p) => `${Number(p.friend_id) > 0 ? p.friend_name : 'You'}: ${fmtCur(p.share_amount)}`).join('\n');
    return `<div class="pt-row" data-entry-id="${Number(entry.id)}">
      <span class="pt-date"><b>${d ? `${d.getDate()} ${MON[d.getMonth()]}` : escHtml(date)}</b><small>${d ? DOW[d.getDay()] : ''}<span class="pt-mob"> · ${escHtml(remark)}</span></small></span>
      <span class="pt-wide pt-remark"><i class="${dot}"></i>${escHtml(remark)}</span>
      <span class="pt-wide pt-mono">${n(entry.distance_km).toFixed(1)} km</span>
      <span class="pt-wide pt-mono pt-soft">${n(entry.average_kmpl).toFixed(1)}</span>
      <span class="pt-wide pt-mono">${n(entry.petrol_used_litre).toFixed(2)} L</span>
      <span class="pt-amt"><b class="pt-mono">${fmtCur(entry.amount_used)}</b><small class="pt-mob">${n(entry.distance_km).toFixed(1)} km · ${n(entry.petrol_used_litre).toFixed(2)} L · ${escHtml(shareText)}</small></span>
      <span class="pt-wide pt-share" title="${escHtml(title)}"><span class="pt-stack">${people.slice(0, 4).map((p) => avatar(p.friend_id, p.friend_name)).join('')}</span><span class="pt-mono">${escHtml(shareText)}</span></span>
      <span class="pt-acts">
        ${isFake ? '' : `<button type="button" class="pt-ib" title="Edit entry" aria-label="Edit entry ${escHtml(date)}" onclick="petrolOpenEntryModal(${Number(entry.id)})">${icon('edit', 13)}</button>`}
        <button type="button" class="pt-ib pt-del" title="Delete entry" aria-label="Delete entry ${escHtml(date)}" onclick="petrolDeleteEntry(${Number(entry.id)})">${icon('trash', 13)}</button>
      </span>
    </div>`;
  }

  function renderDetail() {
    const month = petrolData?.month || { month_key: petrolMonth };
    const entries = petrolData?.entries || [];
    const perm = hasFakePerm();
    const fakeEnabled = fakeOn();
    if (petrolTab === 'fake' && !fakeEnabled) petrolTab = 'real';
    const isFake = petrolTab === 'fake';
    const real = entries.filter((e) => !e.is_fake);
    const fake = entries.filter((e) => !!e.is_fake);
    const realTotal = r2(real.reduce((s, e) => s + n(e.amount_used), 0));
    const fakeTotal = r2(fake.reduce((s, e) => s + n(e.amount_used), 0));
    const totals = Array.isArray(petrolData?.totals) ? petrolData.totals : [];
    const selfRow = totals.find((t) => !(Number(t.friend_id) > 0));
    const pct = n(month.fake_increase_pct);
    const memberCount = (petrolData?.month_members || []).length;
    const kpis = perm ? [
      ['Real total', fmtCur(realTotal), `${real.length} original entries`, ''],
      ['My share', fmtCur(selfRow?.real_total || 0), 'What you pay', 'pt-gold'],
      ['Fake total', fakeEnabled ? fmtCur(fakeTotal) : 'Off', fakeEnabled ? `+${pct}% on distance` : 'Turn on in Edit month', 'pt-lilac'],
      ['Extra added', fakeEnabled ? fmtCur(fakeTotal - realTotal) : '—', 'Fake − real', ''],
    ] : [
      ['Real total', fmtCur(realTotal), `${real.length} entries`, ''],
      ['My share', fmtCur(selfRow?.real_total || 0), 'What you pay', 'pt-gold'],
      ['Distance', `${r1(real.reduce((s, e) => s + n(e.distance_km), 0))} km`, 'This month', ''],
      ['Petrol', `${r2(real.reduce((s, e) => s + n(e.petrol_used_litre), 0)).toFixed(2)} L`, 'This month', ''],
    ];
    const people = totals.length ? totals.map((row) => {
      const id = Number(row.friend_id);
      const finalReal = n(row.real_total) + n(row.adjustment);
      const extra = n(row.fake_total) - n(row.real_total);
      const inner = `<span class="pt-line">${avatar(id, row.friend_name)}<strong class="pt-grow">${escHtml(id > 0 ? row.friend_name : 'You')}</strong><b class="pt-mono">${fmtCur(finalReal)}</b></span>
        ${fakeEnabled ? `<span class="pt-pair"><span>Fake <b class="pt-mono pt-purple">${fmtCur(n(row.fake_total) + n(row.adjustment))}</b></span><span>Extra <b class="pt-mono ${extra > 0 ? 'pt-rust' : ''}">${fmtCur(extra)}</b></span></span>` : ''}
        ${id > 0 ? `<small class="pt-adj">${n(row.adjustment) ? `Adjusted ${n(row.adjustment) > 0 ? '+' : ''}${fmtCur(row.adjustment)} · real ${fmtCur(row.real_total)}` : 'Tap to add an adjustment'}</small>` : ''}`;
      return id > 0
        ? `<button type="button" class="pt-person" onclick="petrolOpenAdjustmentModal(${id})" aria-label="Adjust ${escHtml(row.friend_name)}">${inner}</button>`
        : `<div class="pt-person">${inner}</div>`;
    }).join('') : '<p class="pt-muted">No member totals yet. Add a trip to see each share.</p>';
    const list = (isFake ? fake : real).slice().sort((a, b) => String(a.entry_date).localeCompare(String(b.entry_date)) || a.id - b.id);
    const sum = (k) => list.reduce((s, e) => s + n(e[k]), 0);
    const myShare = list.reduce((s, e) => s + n((e.members || []).find((p) => !(Number(p.friend_id) > 0))?.share_amount), 0);
    const tabs = perm ? `<div class="pt-seg" role="tablist" aria-label="Entry type">
        <button type="button" role="tab" aria-selected="${!isFake}" onclick="petrolSwitchTab('real')">Original <span class="pt-mono">${fmtCur(realTotal)}</span></button>
        <button type="button" role="tab" class="pt-fake-tab" aria-selected="${isFake}" onclick="petrolSwitchTab('fake')">Fake <span class="pt-mono">${fakeEnabled ? fmtCur(fakeTotal) : 'off'}</span></button>
      </div>` : '<strong>Daily entries</strong>';
    const actions = isFake
      ? `<span class="pt-note">Auto-copied from originals at +${pct}% · you can delete rows here</span>`
      : `<button type="button" onclick="petrolOpenImportModal()">${icon('upload', 14)}<span>Import Excel</span></button>
        ${perm ? `<button type="button" class="pt-purple-btn" onclick="petrolOpenGenerateFakeModal()">${icon('fake', 14)}<span>${fakeEnabled ? `Fake +${pct}%` : 'Generate fake'}</span></button>` : ''}
        <button type="button" class="pt-primary" onclick="petrolOpenEntryModal()">${icon('plus', 14)}<span>Entry</span></button>`;
    const body = list.length ? `<div class="pt-table">
        <div class="pt-row pt-th"><span>Date</span><span class="pt-wide">Remarks</span><span class="pt-wide">Km</span><span class="pt-wide">Avg</span><span class="pt-wide">Petrol</span><span>Amount</span><span class="pt-wide">Share</span><span></span></div>
        ${list.map((e) => entryRowHtml(e, isFake)).join('')}
        <div class="pt-row pt-total"><span>Total</span><span class="pt-wide">${list.length} trips</span><span class="pt-wide pt-mono">${r1(sum('distance_km')).toFixed(1)} km</span><span class="pt-wide"></span><span class="pt-wide pt-mono">${r2(sum('petrol_used_litre')).toFixed(2)} L</span><span class="pt-mono">${fmtCur(sum('amount_used'))}</span><span class="pt-wide pt-mono">You ${fmtCur(myShare)}</span><span></span></div>
      </div>` : `<div class="pt-empty"><strong>${isFake ? 'No fake entries' : 'No trips yet'}</strong><span>${isFake ? 'Fake entries copy your originals automatically.' : 'Add your first trip, or import them from Excel.'}</span></div>`;

    document.getElementById('main').innerHTML = `
      <div class="tab-content pt">
        <section class="pt-hero">
          <div class="pt-head">
            <div class="pt-line">
              <button type="button" class="pt-back" onclick="petrolBackToList()" aria-label="Back to months">${icon('back', 16)}</button>
              <div><h1>${escHtml(monthName(month.month_key || petrolMonth))}</h1><p class="pt-mono">${fmtCur(month.petrol_price || 0)} / litre · ${memberCount ? `${memberCount} member${memberCount === 1 ? '' : 's'} + you` : 'only you'}</p></div>
            </div>
            <div class="pt-line pt-hero-acts">
              <button type="button" onclick="petrolEditMonth('${escHtml(month.month_key || petrolMonth)}')">${icon('edit', 13)}Edit month</button>
              <button type="button" onclick="petrolOpenShareModal('${isFake ? 'fake' : 'real'}')">${icon('share', 13)}Share</button>
              <button type="button" onclick="petrolDownloadPdf('${isFake ? 'fake' : 'real'}')">${icon('pdf', 13)}PDF</button>
            </div>
          </div>
          <div class="pt-stats">${kpis.map(([k, v, s, c]) => `<div><small>${escHtml(k)}</small><b class="pt-mono ${c}">${escHtml(v)}</b><span>${escHtml(s)}</span></div>`).join('')}</div>
        </section>
        <section class="pt-panel">
          <strong>Each member this month</strong>
          <div class="pt-people">${people}</div>
        </section>
        <section class="pt-panel pt-entries">
          <div class="pt-entries-head">${tabs}<div class="pt-line pt-acts-bar">${actions}</div></div>
          ${body}
        </section>
      </div>`;
  }

  function render() {
    if (!monthOpened || !petrolData) renderListOnly();
    else renderDetail();
  }

  async function refreshMonths() {
    const res = await api('/api/petrol-divide/months');
    if (res?.error) {
      toast(res.error, 'error');
      return;
    }
    petrolMonths = Array.isArray(res?.months) ? res.months : [];
  }

  async function refresh() {
    if (typeof currentTab !== 'undefined' && currentTab !== 'petroldivide') return;
    try {
      await refreshMonths();
      if (monthOpened) {
        const next = await api(`/api/petrol-divide?month=${encodeURIComponent(petrolMonth)}`);
        if (next?.error) toast(next.error, 'error');
        else if (next?.month) petrolData = next;
      }
      render();
    } catch (err) {
      console.error('[petroldivide] refresh failed', err);
      const main = document.getElementById('main');
      if (main) {
        main.innerHTML = `<div class="tab-content pt"><section class="pt-panel"><strong class="pt-red">Could not load petrol months</strong><p class="pt-muted">${escHtml(String(err?.message || 'Unknown error'))}</p></section></div>`;
      }
    }
  }

  async function loadPetrolDivide() {
    monthOpened = false;
    petrolData = null;
    entryEditId = null;
    petrolTab = 'real';
    await refresh();
  }

  async function petrolBackToList() {
    monthOpened = false;
    petrolData = null;
    entryEditId = null;
    render();
  }

  async function petrolOpenMonth(monthKey) {
    petrolMonth = String(monthKey || '').trim();
    if (!/^\d{4}-\d{2}$/.test(petrolMonth)) return toast('Select a valid month', 'warning');
    monthOpened = true;
    entryEditId = null;
    petrolTab = 'real';
    await refresh();
  }

  function petrolSwitchTab(tab) {
    if (tab === 'fake' && !fakeOn()) return petrolOpenGenerateFakeModal();
    petrolTab = tab === 'fake' ? 'fake' : 'real';
    renderDetail();
  }

  function petrolPickMonth(value) {
    if (/^\d{4}-\d{2}$/.test(String(value || ''))) pickMonth = value;
    const add = document.querySelector('.pt-new');
    const exists = petrolMonths.some((m) => m.month_key === pickMonth);
    if (add) add.lastChild.textContent = `${exists ? 'Open' : 'Add'} ${monthName(pickMonth)}`;
  }

  // ---------- Month pop-up ----------
  async function petrolCreateMonth() {
    const monthKey = String(document.getElementById('petrolMonthKey')?.value || pickMonth).trim();
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return toast('Select a valid month', 'warning');
    if (petrolMonths.some((m) => m.month_key === monthKey)) return petrolOpenMonth(monthKey);
    await showMonthConfigModal(monthKey, true);
  }

  async function petrolEditMonth(monthKey) {
    await showMonthConfigModal(monthKey, false);
  }

  function monthChipsHtml() {
    return draft.friends.map((f) => {
      const id = Number(f.id);
      const on = draft.members.includes(id);
      return `<button type="button" class="pt-chip" aria-pressed="${on}" data-friend="${id}" onclick="petrolToggleMember(${id})">${avatar(id, f.name)}${escHtml(friendLabel(f))}</button>`;
    }).join('') || '<p class="pt-muted">No Live Split friends yet. Add friends in Live Split to share trips.</p>';
  }

  function refreshMonthDraft() {
    const wrap = document.getElementById('ptMonthChips');
    if (wrap) wrap.innerHTML = monthChipsHtml();
    const count = draft.members.length;
    const c = document.getElementById('ptMonthCount');
    if (c) c.textContent = count ? `${count} + you` : 'Only you';
    const hint = document.getElementById('ptMonthHint');
    if (hint) hint.textContent = count ? `Trips can be split with these ${count} friend${count === 1 ? '' : 's'}.` : 'No friends picked. This month is only for you.';
    const fake = document.getElementById('petrolMonthFakeEnabled');
    const note = document.getElementById('ptFakeNote');
    if (fake && note) {
      const turningOff = draft.wasFake && !fake.checked;
      note.textContent = turningOff ? 'Turning this off removes this month’s fake entries and stops auto-generation. Originals are kept.'
        : fake.checked ? 'A fake copy of every trip is kept in sync with your originals.' : 'Off. Only original entries.';
      note.classList.toggle('pt-red', turningOff);
      fake.closest('.pt-check').classList.toggle('pt-on', fake.checked);
    }
  }

  async function showMonthConfigModal(monthKey, isCreate) {
    const monthData = await api(`/api/petrol-divide?month=${encodeURIComponent(monthKey)}`);
    if (monthData?.error || !monthData?.month) {
      toast(monthData?.error || 'Could not load month', 'error');
      return;
    }
    draft = {
      monthKey,
      isCreate,
      friends: monthData.live_split_friends || [],
      members: (monthData.month_members || []).map((m) => Number(m.friend_id)).filter((id) => id > 0),
      wasFake: !!monthData.month.fake_entries_enabled,
    };
    const price = n(monthData.month.petrol_price);
    petrolPopup({
      title: isCreate ? 'Add month' : 'Edit month',
      sub: monthName(monthKey),
      wide: true,
      body: `<div class="pt-form">
        <label class="pt-label">Petrol price per litre
          <span class="pt-money"><span>${escHtml(currencySymbol())}</span><input id="petrolEditPrice" type="number" inputmode="decimal" min="0" step="0.01" value="${price || ''}" placeholder="97.82"></span>
        </label>
        <div class="pt-field">
          <div class="pt-split"><span class="pt-label">Members (Live Split friends)</span><small id="ptMonthCount"></small></div>
          <div class="pt-chips" id="ptMonthChips"></div>
          <small id="ptMonthHint" class="pt-hint"></small>
        </div>
        ${hasFakePerm() ? `<label class="pt-check">
          <input type="checkbox" id="petrolMonthFakeEnabled" ${draft.wasFake ? 'checked' : ''} onchange="petrolRefreshMonthDraft()">
          <span><strong>Keep fake entries for this month</strong><small id="ptFakeNote"></small></span>
        </label>` : ''}
      </div>`,
      footer: footer(isCreate ? 'Create month' : 'Save month', `petrolSaveMonthConfigFromModal('${escHtml(monthKey)}', ${isCreate})`),
    });
    refreshMonthDraft();
    bindModalSubmit(() => petrolSaveMonthConfigFromModal(monthKey, isCreate));
  }

  function petrolToggleMember(id) {
    draft.members = draft.members.includes(id) ? draft.members.filter((x) => x !== id) : [...draft.members, id];
    refreshMonthDraft();
  }

  async function petrolSaveMonthConfigFromModal(monthKey, openAfterSave) {
    const price = n(document.getElementById('petrolEditPrice')?.value);
    if (!(price > 0)) return popError('Enter the petrol price');
    const fakeBox = document.getElementById('petrolMonthFakeEnabled');
    const data = await api('/api/petrol-divide/config', {
      method: 'PUT',
      body: {
        month_key: monthKey,
        petrol_price: price,
        member_friend_ids: draft.members,
        self_only: !draft.members.length,
        ...(fakeBox ? { fake_entries_enabled: fakeBox.checked } : {}),
      },
    });
    if (data?.error || !data?.month) return popError(data?.error || 'Could not save month');
    closeModal();
    toast(openAfterSave ? `${monthName(monthKey)} created` : `${monthName(monthKey)} saved`, 'success');
    petrolMonth = monthKey;
    if (openAfterSave) { monthOpened = true; petrolTab = 'real'; }
    await refresh();
  }

  async function petrolDeleteMonth(monthKey) {
    const m = petrolMonths.find((x) => x.month_key === monthKey);
    const ok = await confirmDialog(`Delete ${escHtml(monthName(monthKey))}${m ? ` and its ${Number(m.entries_count || 0)} entries` : ''}?<br><small>Original and fake entries and adjustments all go. This can’t be undone.</small>`,
      { title: 'Delete month?', confirmText: 'Delete', icon: '!' });
    if (!ok) return;
    const data = await api(`/api/petrol-divide/months/${encodeURIComponent(monthKey)}`, { method: 'DELETE' });
    if (data?.error) return toast(data.error, 'error');
    if (petrolMonth === monthKey) {
      monthOpened = false;
      petrolData = null;
    }
    toast(`${monthName(monthKey)} deleted`, 'success');
    await refresh();
  }

  // ---------- Entry pop-up ----------
  function entryCalc() {
    const km = r1(document.getElementById('petrolEntryDistance')?.value);
    const avg = r1(document.getElementById('petrolEntryAverage')?.value);
    const price = n(petrolData?.month?.petrol_price);
    const lit = avg > 0 ? r2(km / avg) : 0;
    const amt = r2(lit * price);
    const count = draft.members.length + 1;
    const base = r2(amt / count);
    return { km, avg, price, lit, amt, base, self: r2(amt - base * (count - 1)) };
  }

  function refreshEntryDraft() {
    const c = entryCalc();
    const remark = String(document.getElementById('petrolEntryRemarks')?.value || '').trim();
    const date = document.getElementById('petrolEntryDate')?.value || '';
    document.querySelectorAll('.pt-pop [data-route]').forEach((b) => {
      const r = b.dataset.route;
      b.setAttribute('aria-pressed', String(r === 'Other' ? !ROUTES.some((x) => x.toLowerCase() === remark.toLowerCase()) : r.toLowerCase() === remark.toLowerCase()));
    });
    document.querySelectorAll('.pt-pop [data-day]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.day === date)));
    document.querySelectorAll('.pt-pop [data-friend]').forEach((b) => b.setAttribute('aria-pressed', String(draft.members.includes(Number(b.dataset.friend)))));
    const calc = document.getElementById('ptCalc');
    if (calc) {
      const names = draft.friends.filter((f) => draft.members.includes(Number(f.id)));
      calc.innerHTML = `<small>This trip</small>
        <div><span>Distance</span><b class="pt-mono">${c.km.toFixed(1)} km</b></div>
        <div><span>Petrol used</span><b class="pt-mono">${c.lit.toFixed(2)} L</b></div>
        <div><span>Price</span><b class="pt-mono">${fmtCur(c.price)} / L</b></div>
        <p><span>Amount</span><b class="pt-mono" id="ptCalcAmt">${fmtCur(c.amt)}</b></p>
        <small>Split</small>
        <div><span>You</span><b class="pt-mono">${fmtCur(c.self)}</b></div>
        ${names.map((f) => `<div><span>${escHtml(f.name)}</span><b class="pt-mono">${fmtCur(c.base)}</b></div>`).join('')}`;
    }
    const cta = document.querySelector('.pt-pop .fa .btn-p');
    if (cta) cta.textContent = `${entryEditId ? 'Save trip' : 'Add trip'}${c.amt ? ` · ${fmtCur(c.amt)}` : ''}`;
  }

  async function petrolOpenEntryModal(entryId) {
    entryEditId = entryId ? Number(entryId) : null;
    const entry = entryEditId ? (petrolData?.entries || []).find((e) => Number(e.id) === entryEditId) : null;
    const friends = petrolData?.live_split_friends || [];
    const monthIds = (petrolData?.month_members || []).map((m) => Number(m.friend_id)).filter((id) => id > 0);
    const entryIds = entry ? (entry.members || []).map((m) => Number(m.friend_id)).filter((id) => id > 0) : monthIds;
    const pool = new Set([...monthIds, ...entryIds]);
    const poolFriends = pool.size ? friends.filter((f) => pool.has(Number(f.id))) : friends;
    draft = { friends: poolFriends, members: entryIds.filter((id) => poolFriends.some((f) => Number(f.id) === id)) };
    const { min, max } = monthBounds(petrolMonth);
    const t = today();
    const defaultDate = t.slice(0, 7) === petrolMonth ? t : min;
    const picked = entry ? toDateInputValue(entry.entry_date, petrolMonth) : defaultDate;
    const dateVal = String(picked || '').slice(0, 7) === petrolMonth ? picked : defaultDate;
    const lastReal = (petrolData?.entries || []).filter((e) => !e.is_fake).sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)) || b.id - a.id)[0];
    const remark = entry ? cleanFakeSuffix(entry.remarks) : 'Home to office';
    const days = [[t, 'Today'], [shiftDate(t, -1), 'Yesterday']].filter(([d]) => d.slice(0, 7) === petrolMonth);
    petrolPopup({
      title: entry ? 'Edit trip' : 'Add trip',
      sub: `${monthName(petrolMonth)} · ${fmtCur(petrolData?.month?.petrol_price || 0)}/litre`,
      wide: true,
      body: `<div class="pt-trip">
        <div class="pt-form">
          <div class="pt-line pt-wrap">
            <input id="petrolEntryDate" type="date" aria-label="Date" value="${escHtml(dateVal)}" min="${escHtml(min)}" max="${escHtml(max)}" oninput="petrolRefreshEntryDraft()">
            ${days.map(([d, l]) => `<button type="button" class="pt-chip pt-pill" data-day="${d}" onclick="petrolSetEntryDate('${d}')">${l}</button>`).join('')}
          </div>
          <div class="pt-field">
            <span class="pt-label">Trip</span>
            <div class="pt-routes">${[...ROUTES, 'Other'].map((r) => `<button type="button" class="pt-chip" data-route="${r}" onclick="setPetrolEntryRemark('${r === 'Other' ? '' : r}')">${r}</button>`).join('')}</div>
            <input id="petrolEntryRemarks" type="text" aria-label="Remarks" placeholder="Remarks, e.g. Office commute" value="${escHtml(remark)}" oninput="petrolRefreshEntryDraft()">
          </div>
          <div class="pt-two">
            <label class="pt-label">Distance (km)<input id="petrolEntryDistance" class="pt-mono" type="number" inputmode="decimal" min="0" step="0.1" placeholder="56" value="${entry ? n(entry.distance_km).toFixed(1) : ''}" oninput="petrolRefreshEntryDraft()"></label>
            <label class="pt-label">Average (km / litre)<input id="petrolEntryAverage" class="pt-mono" type="number" inputmode="decimal" min="0" step="0.1" placeholder="45" value="${entry ? n(entry.average_kmpl).toFixed(1) : lastReal ? n(lastReal.average_kmpl).toFixed(1) : ''}" oninput="petrolRefreshEntryDraft()"></label>
          </div>
          <div class="pt-field">
            <div class="pt-split"><span class="pt-label">Who rode along</span><button type="button" class="pt-link" onclick="clearMultiSelect()">Only me</button></div>
            <div class="pt-chips">${poolFriends.map((f) => `<button type="button" class="pt-chip" data-friend="${Number(f.id)}" onclick="petrolToggleRider(${Number(f.id)})">${avatar(f.id, f.name)}${escHtml(friendLabel(f))}</button>`).join('') || '<p class="pt-muted">No Live Split friends yet.</p>'}</div>
            <small class="pt-hint">Nobody picked means a trip just for you. ${pool.size ? 'Friends come from this month’s member list.' : ''}</small>
          </div>
        </div>
        <aside id="ptCalc" class="pt-calc" aria-live="polite"></aside>
      </div>`,
      footer: footer('Add trip', 'petrolSaveEntryFromModal()'),
    });
    refreshEntryDraft();
    bindModalSubmit(petrolSaveEntryFromModal);
  }

  function petrolToggleRider(id) {
    draft.members = draft.members.includes(id) ? draft.members.filter((x) => x !== id) : [...draft.members, id];
    refreshEntryDraft();
  }

  function clearMultiSelect() {
    draft.members = [];
    refreshEntryDraft();
  }

  function setPetrolEntryRemark(value) {
    const input = document.getElementById('petrolEntryRemarks');
    if (!input) return;
    input.value = String(value || '');
    if (!value) input.focus();
    refreshEntryDraft();
  }

  function petrolSetEntryDate(value) {
    const input = document.getElementById('petrolEntryDate');
    if (input) input.value = value;
    refreshEntryDraft();
  }

  async function petrolSaveEntryFromModal() {
    try {
      const entryDate = toDateInputValue(document.getElementById('petrolEntryDate')?.value || '', petrolMonth);
      if (String(entryDate).slice(0, 7) !== String(petrolMonth)) return popError(`Pick a date in ${monthName(petrolMonth)}`);
      const c = entryCalc();
      if (!(c.km > 0)) return popError('Enter the distance');
      if (!(c.avg > 0)) return popError('Enter the average (km per litre)');
      const payload = {
        month_key: petrolMonth,
        entry_date: entryDate,
        remarks: String(document.getElementById('petrolEntryRemarks')?.value || '').trim(),
        distance_km: c.km,
        average_kmpl: c.avg,
        member_friend_ids: draft.members,
      };
      const data = entryEditId
        ? await api(`/api/petrol-divide/entries/${entryEditId}`, { method: 'PUT', body: payload })
        : await api('/api/petrol-divide/entries', { method: 'POST', body: payload });
      if (!data) return popError('Network error while saving the trip');
      if (data?.error || !data?.month) return popError(data?.error || 'Could not save the trip');
      const wasEdit = !!entryEditId;
      closeModal();
      entryEditId = null;
      petrolTab = 'real';
      toast(`${wasEdit ? 'Trip updated' : 'Trip added'} · ${fmtCur(c.amt)}${fakeOn() ? ' · fake copy updated' : ''}`, 'success');
      await refresh();
    } catch (err) {
      popError(err?.message || 'Could not save the trip');
    }
  }

  async function petrolDeleteEntry(entryId) {
    try {
      const entry = (petrolData?.entries || []).find((e) => Number(e.id) === Number(entryId));
      const isFake = !!entry?.is_fake;
      const label = entry ? `“${escHtml(cleanFakeSuffix(entry.remarks) || 'trip')}” on ${escHtml(toDateInputValue(entry.entry_date, petrolMonth).split('-').reverse().join('-'))} (${fmtCur(entry.amount_used)})` : 'this trip';
      const ok = await confirmDialog(isFake
        ? 'Remove this row from the fake list only?<br><small>The original trip stays. Regenerating fake entries brings it back.</small>'
        : `Delete ${label}?<br><small>${fakeOn() ? 'Its fake copy goes too.' : 'This can’t be undone.'}</small>`,
      { title: isFake ? 'Delete fake row?' : 'Delete trip?', confirmText: 'Delete', icon: '!' });
      if (!ok) return;
      const data = await api(`/api/petrol-divide/entries/${entryId}`, { method: 'DELETE' });
      if (!data) return toast('Network error while deleting entry', 'error');
      if (data?.error || !data?.month) return toast(data?.error || 'Could not delete entry', 'error');
      toast(isFake ? 'Fake row removed' : 'Trip deleted', 'success');
      await refresh();
    } catch (err) {
      toast(err?.message || 'Could not delete entry', 'error');
    }
  }

  // ---------- Fake entries ----------
  function fakePreview(pct) {
    const mult = 1 + n(pct) / 100;
    const real = (petrolData?.entries || []).filter((e) => !e.is_fake);
    let realT = 0;
    let fakeT = 0;
    real.forEach((e) => {
      realT += n(e.amount_used);
      const dist = r1(n(e.distance_km) * mult);
      const avg = r1(Math.max(0.1, n(e.average_kmpl) * (1 - n(pct) / 100)));
      const price = r2(n(e.petrol_price || petrolData?.month?.petrol_price) * mult);
      fakeT += r2(r2(dist / avg) * price);
    });
    return { real: r2(realT), fake: r2(fakeT), count: real.length };
  }

  function refreshFakeDraft() {
    const pct = n(document.getElementById('petrolFakePct')?.value);
    const p = fakePreview(pct);
    document.querySelectorAll('.pt-pop [data-pct]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.pct) === pct)));
    const k = document.getElementById('ptFakeKpis');
    if (k) k.innerHTML = `<div><span>Real</span><b class="pt-mono">${fmtCur(p.real)}</b></div><div><span>Fake</span><b class="pt-mono pt-purple">${fmtCur(p.fake)}</b></div><div><span>Extra</span><b class="pt-mono pt-rust">${fmtCur(p.fake - p.real)}</b></div>`;
    const cta = document.querySelector('.pt-pop .fa .btn-p');
    if (cta) cta.textContent = `${fakeOn() ? 'Update' : 'Generate'} at +${pct}%`;
  }

  function petrolOpenGenerateFakeModal() {
    if (!hasFakePerm()) return;
    const currentPct = n(petrolData?.month?.fake_increase_pct || 0);
    const real = (petrolData?.entries || []).filter((e) => !e.is_fake).length;
    petrolPopup({
      title: 'Generate fake entries',
      sub: `${monthName(petrolMonth)} · ${real} original trip${real === 1 ? '' : 's'}`,
      mark: 'fake',
      tone: 'pt-violet',
      body: `<div class="pt-form">
        <label class="pt-label">Increase entries by
          <span class="pt-money pt-big"><input id="petrolFakePct" class="pt-mono" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${currentPct}" oninput="petrolRefreshFakeDraft()"><span>%</span></span>
        </label>
        <div class="pt-chips">${[0, 5, 10, 15, 20].map((v) => `<button type="button" class="pt-chip pt-pill pt-violet-chip" data-pct="${v}" onclick="petrolSetFakePct(${v})">${v}%</button>`).join('')}</div>
        <div class="pt-kpis" id="ptFakeKpis"></div>
        <small class="pt-hint">Each trip’s distance and price go up by this %, and the average goes down by it, so petrol and amount follow. Fake entries update by themselves when you change the originals. Turn them off in Edit month.</small>
      </div>`,
      footer: footer('Generate', 'petrolGenerateFakeFromModal()', { tone: 'pt-violet-btn' }),
    });
    refreshFakeDraft();
    bindModalSubmit(petrolGenerateFakeFromModal);
  }

  function petrolSetFakePct(v) {
    const input = document.getElementById('petrolFakePct');
    if (input) input.value = v;
    refreshFakeDraft();
  }

  async function petrolGenerateFakeFromModal() {
    try {
      const pct = n(document.getElementById('petrolFakePct')?.value);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return popError('Use 0 to 100%');
      const data = await api('/api/petrol-divide/fake/generate', {
        method: 'POST',
        body: { month_key: petrolMonth, increase_pct: pct },
      });
      if (!data) return popError('Network error while generating fake entries');
      if (data?.error || !data?.month) return popError(data?.error || 'Could not save fake %');
      closeModal();
      petrolData = data;
      petrolTab = 'fake';
      toast(`Fake entries at +${pct}%`, 'success');
      await refreshMonths();
      render();
    } catch (err) {
      popError(err?.message || 'Could not generate fake entries');
    }
  }

  // ---------- Member adjustment ----------
  function petrolOpenAdjustmentModal(friendId) {
    const fid = Number(friendId);
    if (!(fid > 0)) return;
    const row = (petrolData?.totals || []).find((r) => Number(r.friend_id) === fid);
    const adj = (petrolData?.adjustments || []).find((a) => Number(a.friend_id) === fid);
    if (!row) return;
    petrolPopup({
      title: `Adjust ${row.friend_name || 'member'}`,
      sub: `${monthName(petrolMonth)} · real ${fmtCur(row.real_total || 0)}${fakeOn() ? ` · fake ${fmtCur(row.fake_total || 0)}` : ''}`,
      mark: 'edit',
      body: `<div class="pt-form">
        <label class="pt-label">Adjustment amount
          <span class="pt-money"><span>${escHtml(currencySymbol())}</span><input id="petrolAdjAmt" class="pt-mono" type="number" inputmode="decimal" step="0.01" value="${n(adj?.adjust_amount || 0) || ''}" placeholder="0"></span>
        </label>
        <label class="pt-label">Note<input id="petrolAdjNote" type="text" value="${escHtml(String(adj?.note || ''))}" placeholder="Round off"></label>
        <small class="pt-hint">Use a minus amount to reduce what they owe. It is added to both the real and fake totals.</small>
      </div>`,
      footer: footer('Save adjustment', `petrolSaveAdjustmentFromModal(${fid})`),
    });
    bindModalSubmit(() => petrolSaveAdjustmentFromModal(fid));
  }

  async function petrolSaveAdjustmentFromModal(friendId) {
    try {
      const fid = Number(friendId);
      if (!(fid > 0)) return;
      const amt = n(document.getElementById('petrolAdjAmt')?.value);
      const note = String(document.getElementById('petrolAdjNote')?.value || '').trim();
      const existing = Array.isArray(petrolData?.adjustments) ? petrolData.adjustments : [];
      const merged = [];
      let found = false;
      for (const item of existing) {
        const id = Number(item.friend_id || 0);
        if (!(id > 0)) continue;
        if (id === fid) {
          found = true;
          if (Math.abs(amt) > 0.0001 || note) merged.push({ friend_id: fid, adjust_amount: amt, note });
        } else {
          merged.push({ friend_id: id, adjust_amount: n(item.adjust_amount), note: String(item.note || '') });
        }
      }
      if (!found && (Math.abs(amt) > 0.0001 || note)) merged.push({ friend_id: fid, adjust_amount: amt, note });
      const data = await api('/api/petrol-divide/adjustments', {
        method: 'PUT',
        body: { month_key: petrolMonth, adjustments: merged },
      });
      if (!data || data?.error || !data?.month) return popError(data?.error || 'Could not save adjustment');
      closeModal();
      petrolData = data;
      toast('Adjustment saved', 'success');
      await refreshMonths();
      render();
    } catch (err) {
      popError(err?.message || 'Could not save adjustment');
    }
  }

  // ---------- PDF and share links ----------
  async function petrolDownloadPdf(kind = 'real') {
    return downloadSharedWebReport('petrolDownloadPdf', [kind], { petrolData, petrolMonth });
  }

  const SHARE_KINDS = [
    ['entries:real', 'Daily entries', 'Original trips'],
    ['entries:fake', 'Fake entries', ''],
    ['summary', 'Member totals', 'Each person’s share'],
  ];

  function petrolOpenShareModal(mode = 'real') {
    petrolShareUrl = '';
    draft = { share: String(mode).toLowerCase() === 'fake' && fakeOn() ? 'entries:fake' : 'entries:real', mode: String(mode).toLowerCase() === 'fake' && fakeOn() ? 'fake' : 'real' };
    const kinds = SHARE_KINDS.filter(([k]) => k !== 'entries:fake' || hasFakePerm());
    petrolPopup({
      title: 'Share link',
      sub: monthName(petrolMonth),
      mark: 'share',
      body: `<div class="pt-form">
        <div class="pt-kinds" role="radiogroup" aria-label="What to share">${kinds.map(([k, l, s]) => `<button type="button" role="radio" class="pt-kind" data-kind="${k}" aria-checked="${draft.share === k}" onclick="petrolShareKind('${k}')"><strong>${l}</strong><small>${s || (fakeOn() ? `At +${n(petrolData?.month?.fake_increase_pct)}%` : 'Fake is off')}</small></button>`).join('')}</div>
        <label class="pt-label">Link expires (optional)<input id="petrolShareExpiry" type="date" min="${escHtml(today())}"></label>
        <div id="petrolShareLinkOut" class="pt-link-box" hidden></div>
      </div>`,
      footer: footer('Generate link', 'petrolCreateShareLinkFromModal()', { cancel: 'Close' }),
    });
  }

  function petrolShareKind(kind) {
    draft.share = kind;
    document.querySelectorAll('.pt-pop [data-kind]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === kind)));
  }

  async function petrolCreateShareLinkFromModal() {
    try {
      if (draft.share === 'entries:fake' && !fakeOn()) return popError('Turn on fake entries first');
      const expiry = String(document.getElementById('petrolShareExpiry')?.value || '').trim();
      const payload = {
        month_key: petrolMonth,
        view_mode: draft.share === 'summary' ? draft.mode : draft.share.split(':')[1],
        share_type: draft.share === 'summary' ? 'summary' : 'entries',
        expires_at: expiry || null,
      };
      const data = await api('/api/petrol-divide/share-link', { method: 'POST', body: payload });
      if (!data || data?.error || !data?.url) return popError(data?.error || 'Could not generate link');
      petrolShareUrl = String(data.url || '').trim();
      const out = document.getElementById('petrolShareLinkOut');
      if (out) {
        out.hidden = false;
        out.innerHTML = `<b class="pt-mono">${escHtml(petrolShareUrl)}</b>
          <small>${expiry ? `Expires ${escHtml(expiry.split('-').reverse().join('-'))}` : 'No expiry'}</small>
          <div class="pt-line pt-wrap">
            <button type="button" class="btn btn-g" onclick="petrolCopyShareLink()">Copy link</button>
            <a class="btn pt-wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Petrol ${monthName(petrolMonth)}: ${petrolShareUrl}`)}">WhatsApp</a>
            <button type="button" class="btn btn-g" onclick="petrolShareLinkNative()">More…</button>
          </div>`;
      }
      const cta = document.querySelector('.pt-pop .fa .btn-p');
      if (cta) cta.textContent = 'New link';
      toast('Share link ready', 'success');
    } catch (err) {
      popError(err?.message || 'Could not generate link');
    }
  }

  async function petrolCopyShareLink() {
    try {
      if (!petrolShareUrl) return toast('Generate link first', 'warning');
      await navigator.clipboard.writeText(petrolShareUrl);
      toast('Link copied', 'success');
    } catch (_err) {
      toast('Could not copy link', 'error');
    }
  }

  async function petrolShareLinkNative() {
    try {
      if (!petrolShareUrl) return toast('Generate link first', 'warning');
      if (navigator.share) {
        await navigator.share({ title: `Petrol ${monthName(petrolMonth)}`, text: petrolShareUrl, url: petrolShareUrl });
      } else {
        await navigator.clipboard.writeText(petrolShareUrl);
        toast('Link copied (sharing isn’t available here)', 'success');
      }
    } catch (_err) {
      toast('Could not share link', 'error');
    }
  }

  // ---------- Excel import ----------
  function petrolOpenImportModal() {
    const currentUserName = String(window.currentUser?.display_name || window.currentUser?.username || window._currentUser?.display_name || '').trim();
    const initial = (currentUserName.charAt(0) || 'H').toUpperCase();
    petrolPopup({
      title: 'Import from Excel',
      sub: monthName(petrolMonth),
      mark: 'upload',
      body: `<div class="pt-form">
        <label class="pt-drop">
          ${icon('upload', 26)}
          <strong id="ptImportName">Choose an Excel file</strong>
          <small>Excel (.xlsx, .xls) or CSV</small>
          <input id="petrolImportFile" type="file" accept=".xlsx,.xls,.csv" onchange="petrolImportPicked(this)">
        </label>
        <div class="pt-cols">
          <small>Expected columns</small>
          <div class="pt-chips">${['Date', 'Remarks', 'Petrol price', 'Distance (km)', 'Members'].map((c) => `<span class="pt-mono">${c}</span>`).join('')}</div>
          <small class="pt-hint">Members as initials, e.g. “${escHtml(initial)}DS” where ${escHtml(initial)} is you.</small>
        </div>
        <div class="pt-two">
          <label class="pt-label">Default average (km/l)<input id="petrolImportAvg" class="pt-mono" type="number" inputmode="decimal" step="0.1" min="0.1" placeholder="10.0"></label>
          <label class="pt-label">Your initial<input id="petrolImportSelfInitial" class="pt-mono pt-upper" type="text" maxlength="1" value="${escHtml(initial)}" placeholder="H"></label>
        </div>
        <small class="pt-hint">The average is used only for rows where it’s missing.</small>
      </div>`,
      footer: footer('Import', 'petrolImportExcelFromModal()'),
    });
  }

  function petrolImportPicked(input) {
    const file = input?.files?.[0];
    const name = document.getElementById('ptImportName');
    if (name) name.textContent = file ? file.name : 'Choose an Excel file';
    input.closest('.pt-drop')?.classList.toggle('pt-on', !!file);
  }

  async function petrolImportExcelFromModal() {
    try {
      const file = document.getElementById('petrolImportFile')?.files?.[0];
      if (!file) return popError('Choose an Excel file first');
      const avg = n(document.getElementById('petrolImportAvg')?.value);
      const selfInitial = String(document.getElementById('petrolImportSelfInitial')?.value || '').trim().charAt(0).toUpperCase() || 'H';
      const fd = new FormData();
      fd.append('file', file);
      fd.append('month_key', petrolMonth);
      if (avg > 0) fd.append('default_average_kmpl', String(avg));
      fd.append('self_initial', selfInitial);
      const res = await fetch('/api/petrol-divide/import-excel', { method: 'POST', credentials: 'include', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) return popError(data?.error || 'Import failed');
      closeModal();
      petrolData = data || null;
      petrolTab = 'real';
      const skipped = Number(data?.skipped || 0);
      const imported = Number(data?.imported || 0);
      if (skipped > 0) {
        const first = Array.isArray(data?.skipped_rows) && data.skipped_rows.length
          ? ` First issue: Row ${data.skipped_rows[0].row} - ${data.skipped_rows[0].reason}` : '';
        toast(`Imported ${imported}, skipped ${skipped}.${first}`, 'warning');
      } else {
        toast(`Imported ${imported} entries into ${monthName(petrolMonth)}`, 'success');
      }
      await refreshMonths();
      render();
    } catch (err) {
      popError(err?.message || 'Import failed');
    }
  }

  window.loadPetrolDivide = loadPetrolDivide;
  window.petrolBackToList = petrolBackToList;
  window.petrolOpenMonth = petrolOpenMonth;
  window.petrolSwitchTab = petrolSwitchTab;
  window.petrolPickMonth = petrolPickMonth;
  window.petrolCreateMonth = petrolCreateMonth;
  window.petrolEditMonth = petrolEditMonth;
  window.petrolToggleMember = petrolToggleMember;
  window.petrolRefreshMonthDraft = refreshMonthDraft;
  window.petrolSaveMonthConfigFromModal = petrolSaveMonthConfigFromModal;
  window.petrolDeleteMonth = petrolDeleteMonth;
  window.petrolOpenEntryModal = petrolOpenEntryModal;
  window.petrolRefreshEntryDraft = refreshEntryDraft;
  window.petrolToggleRider = petrolToggleRider;
  window.petrolSetEntryDate = petrolSetEntryDate;
  window.petrolSaveEntryFromModal = petrolSaveEntryFromModal;
  window.petrolDeleteEntry = petrolDeleteEntry;
  window.petrolOpenGenerateFakeModal = petrolOpenGenerateFakeModal;
  window.petrolRefreshFakeDraft = refreshFakeDraft;
  window.petrolSetFakePct = petrolSetFakePct;
  window.petrolGenerateFakeFromModal = petrolGenerateFakeFromModal;
  window.petrolOpenAdjustmentModal = petrolOpenAdjustmentModal;
  window.petrolSaveAdjustmentFromModal = petrolSaveAdjustmentFromModal;
  window.petrolDownloadPdf = petrolDownloadPdf;
  window.petrolOpenShareModal = petrolOpenShareModal;
  window.petrolShareKind = petrolShareKind;
  window.petrolCreateShareLinkFromModal = petrolCreateShareLinkFromModal;
  window.petrolCopyShareLink = petrolCopyShareLink;
  window.petrolShareLinkNative = petrolShareLinkNative;
  window.petrolOpenImportModal = petrolOpenImportModal;
  window.petrolImportPicked = petrolImportPicked;
  window.petrolImportExcelFromModal = petrolImportExcelFromModal;
  window.clearMultiSelect = clearMultiSelect;
  window.setPetrolEntryRemark = setPetrolEntryRemark;
})();
