function reminderPhone(value) {
  const raw = String(value || '').trim();
  if (!/^[+\d() -]+$/.test(raw)) return '';
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  if (digits.length === 10) return '91' + digits;
  if (/^0\d{10}$/.test(digits)) return '91' + digits.slice(1);
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : '';
}

function createReminderSession(detail, month, formatMoney) {
  const society = detail.society.name || 'your society';
  const template = `Hi {name}, this is a gentle reminder from ${society}. Your maintenance of {amount} for {month} (unit {unit}) is still pending. Please pay via UPI using the society QR and reply here once done. Thank you!`;
  const rows = (detail.members || [])
    .filter(m => m.is_active !== false && m.selected_month_request_status !== 'pending' && !Number(m.selected_month_amount))
    .map(m => {
      const phones = [...new Set([m.phone_number, ...(Array.isArray(m.phone_numbers) ? m.phone_numbers : [])].filter(Boolean))];
      const phone = phones.map(reminderPhone).find(Boolean) || '';
      const due = Number(m.selected_month_pending || 0);
      const name = String(m.member_name || 'Member').trim();
      return {
        id: m.id, name, phones, phone, due,
        unit: String(m.unit_label || '—'), first: name.split(/\s+/)[0],
        amount: formatMoney(due).replace(/\.00$/, ''),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  const state = {
    template, message: template, rows, month,
    selected: new Set(rows.filter(r => r.phone && r.due > 0).map(r => r.id)),
    sent: new Set(), opened: new Set(), previewId: null,
    text(row) {
      const fields = { name: row.first, month, amount: row.amount, unit: row.unit };
      return state.message.replace(/\{(name|month|amount|unit)\}/g, (_, key) => fields[key]);
    },
    url(row) {
      return `https://wa.me/${row.phone}?text=${encodeURIComponent(state.text(row))}`;
    },
    select(row, checked) {
      if (checked && row.phone) state.selected.add(row.id);
      else state.selected.delete(row.id);
      state.previewId = checked ? row.id : null;
    },
    selectAll(checked) {
      state.selected = new Set(checked ? rows.filter(r => r.phone && r.due > 0).map(r => r.id) : []);
      state.previewId = null;
    },
    history: [], counts: new Map(), attempts: new Map(),
    begin(row) {
      state.select(row, true);
      state.opened.add(row.id);
      if (!state.attempts.has(row.id)) state.attempts.set(row.id, {
        action: 'confirm', member_id: row.id, phone_suffix: row.phone.slice(-4),
        send_id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      });
    },
    applyHistory(result, entry) {
      if (!result?.success || !Array.isArray(result.history))
        throw new Error(result?.error || 'Could not load reminder history.');
      state.history = result.history;
      state.counts.clear();
      state.sent.clear();
      for (const log of state.history) {
        if (log.undone_at) continue;
        const id = String(log.member_id);
        state.counts.set(id, (state.counts.get(id) || 0) + 1);
      }
      for (const row of rows) {
        row.count = state.counts.get(String(row.id)) || 0;
        if (row.count) state.sent.add(row.id);
      }
      if (entry?.action === 'confirm') {
        state.opened.delete(entry.member_id);
        state.attempts.delete(entry.member_id);
      }
      state.previewId = null;
    },
    summary() {
      const count = state.history.filter(log => !log.undone_at).length;
      return 'History · ' + count + ' sent to ' + state.counts.size + ' members';
    },
    describe(log) {
      return log.member_name + (log.unit_label ? ' · Unit ' + log.unit_label : '') +
        ' · …' + log.phone_suffix + ' · ' + new Date(log.confirmed_at).toLocaleString() + (log.undone_at ? ' · Undone' : '');
    },
    progress() {
      const chosen = rows.filter(r => state.selected.has(r.id));
      const pending = chosen.filter(r => !state.sent.has(r.id));
      const total = chosen.length;
      const sent = total - pending.length;
      const next = chosen.find(r => state.opened.has(r.id)) || pending[0];
      const preview = rows.find(r => r.id === state.previewId) || next || chosen[0] || rows[0];
      return { total, sent, left: pending.length, next, preview, percent: total ? Math.round(100 * sent / total) : 0 };
    },
  };
  return state;
}

function societyReminderDialog() {
  const detail = _societyDetail;
  const path = '/api/societies/' + Number(detail.society.id) + '/whatsapp-history?month=' + encodeURIComponent(_societyMonth);
  let busy = false, loaded = false;
  const state = createReminderSession(detail, societyMonthLabel(_societyMonth), fmtCur);
  openSocietyForm('reminders', 'WhatsApp payment reminders',
    state.month + ' · Opens WhatsApp with the message ready — you just tap Send', `
    <div class="wa-columns">
      <section>
        <div class="sf-line"><label for="waMessage">Message</label><button id="waReset">Reset to default</button></div>
        <textarea id="waMessage" class="fi" rows="5"></textarea>
        <div class="wa-insert">Insert
          ${['name','amount','month','unit'].map(key => `<button data-insert="{${key}}">{${key}}</button>`).join('')}
        </div>
        <div class="sf-line"><div id="waPreviewLabel"></div><button id="waAgain" hidden>Open again</button></div>
        <div class="wa-chat"><div class="wa-bubble"><span id="waPreview"></span><small>${new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})} ✓✓</small></div></div>
      </section>
      <section>
        <div class="sf-line"><div>Recipients <span id="waCount"></span></div>
          <div><button id="waAll">Tick all</button> <button id="waClear">Clear</button></div>
        </div>
        <div class="sf-line wa-stats"><span id="waSent"></span><span id="waPercent"></span></div>
        <div class="sc-track"><i id="waBar"></i></div>
        <div class="wa-list">
          ${state.rows.map((row, index) => `<div data-index="${index}" class="wa-entry">
            <div class="wa-row">
              <input type="checkbox" aria-label="Select ${escHtml(row.name)}">
              <button class="wa-person" data-amount="${escHtml(row.amount)}" data-action="preview"><b>${escHtml(row.name)}</b> · Unit ${escHtml(row.unit)}<small></small></button>
              <strong>${escHtml(row.amount)}</strong>
              <button class="wa-send" data-action="send"></button>
            </div>
          </div>`).join('') || '<p>No outstanding reminders.</p>'}
        </div>
        <div id="waError" role="alert"></div><button id="waRetry" hidden>Retry history</button>
        <details class="wa-history"><summary id="waSummary"></summary><div id="waLog"></div></details>
        <small class="wa-help">Members with nothing due start unticked. After sending in WhatsApp, mark the reminder sent here.</small>
      </section>
    </div>
    <div class="fa"><span id="waRemaining" aria-live="polite"></span>
      <button class="btn btn-g" onclick="closeModal()">Done</button>
      <button class="btn btn-p" id="waNext"></button>
    </div>`);
  const modal = document.getElementById('modalContent');
  const el = id => modal.querySelector('#wa' + id);
  const message = el('Message');
  const list = modal.querySelector('.wa-list');
  const entries = [...list.querySelectorAll('.wa-entry')];
  message.value = state.message;

  function update() {
    const { total, sent, left, next, preview, percent } = state.progress();
    const ready = loaded && !busy && !!state.message.trim();
    el('PreviewLabel').textContent = preview ? 'Preview · ' + preview.name : 'Preview';
    el('Preview').textContent = preview ? state.text(preview) : '';
    el('Again').hidden = !ready || !preview || !state.opened.has(preview.id);
    el('Count').textContent = '· ' + total + ' ticked';
    el('Sent').textContent = `Sent ${sent} of ${total}`;
    el('Percent').textContent = percent + '%';
    el('Bar').style.width = percent + '%';
    el('Remaining').textContent = !total ? 'Tick recipients' : left ? left + ' left to send' : 'All reminders marked sent';
    el('Next').disabled = !next || !ready;
    el('Next').textContent = !next ? 'Send next' : state.opened.has(next.id) ? `Mark ${next.first} sent ✓` : `Send to ${next.first}  ›`;
    entries.forEach((entry, index) => {
      const row = state.rows[index];
      const check = entry.querySelector('input[type=checkbox]');
      check.disabled = !row.phone;
      check.checked = state.selected.has(row.id);
      const phone = entry.querySelector('small');
      phone.textContent = row.phone ? '+' + row.phone.replace(/^91(?=\d{10}$)/, '91 ') : 'No mobile number saved';
      if (row.count) phone.textContent += ' · Sent ×' + row.count;
      const button = entry.querySelector('.wa-send');
      const opened = state.opened.has(row.id);
      const done = state.sent.has(row.id);
      button.classList.toggle('wa-missing', !row.phone);
      button.classList.toggle('wa-done', done);
      button.disabled = !!row.phone && (busy || !loaded || (!opened && !ready));
      button.textContent = !row.phone ? 'Add number' : opened ? 'Mark sent' : done ? 'Resend' : 'Send';
      button.title = button.textContent;
    });
  }

  async function sync(entry) {
    if (busy) return;
    busy = true;
    el('Error').textContent = '';
    el('Retry').hidden = true;
    update();
    try {
      const result = await api(path, entry ? { method: 'POST', body: entry } : {});
      state.applyHistory(result, entry);
      loaded = true;
      el('Summary').textContent = state.summary();
      el('Log').replaceChildren(...state.history.map(log => {
        const line = document.createElement('div');
        line.textContent = state.describe(log);
        if (!log.undone_at) {
          const undo = document.createElement('button');
          undo.textContent = 'Undo';
          undo.onclick = () => {
            if (confirm('Undo this send confirmation for ' + log.member_name + '?'))
              sync({ action: 'undo', send_id: log.send_id });
          };
          line.append(undo);
        }
        return line;
      }));
    } catch (error) {
      el('Error').textContent = error.message || 'Could not sync history.';
      el('Retry').hidden = false;
      el('Retry').onclick = () => sync(entry);
    } finally {
      busy = false;
      update();
    }
  }

  function send(row) {
    if (!row?.phone || !state.message.trim()) return;
    window.open(state.url(row), '_blank', 'noopener,noreferrer');
    state.begin(row);
    update();
  }

  function editPhone(entry, row) {
    if (entry.querySelector('.wa-edit')) return;
    const editor = document.createElement('div');
    editor.className = 'wa-edit';
    editor.innerHTML = `<small>Saving this number also enables member portal sign-in.</small>
      <input class="fi" type="tel" aria-label="Mobile number" placeholder="Mobile number">
      <button>Save</button><button>Cancel</button><small role="alert"></small>`;
    entry.append(editor);
    const input = editor.querySelector('input');
    const [save, cancel] = editor.querySelectorAll('button');
    input.focus();
    cancel.onclick = () => editor.remove();
    save.onclick = async () => {
      const phone = reminderPhone(input.value);
      const error = editor.querySelector('[role=alert]');
      if (!phone) { error.textContent = 'Enter a valid mobile number.'; return; }
      save.disabled = cancel.disabled = true;
      try {
        const numbers = [phone, ...row.phones];
        const result = await api(`/api/societies/${Number(detail.society.id)}/members/${Number(row.id)}`,
          { method: 'PUT', body: { phone_numbers: numbers } });
        if (!result?.success) throw new Error(result?.error || 'Could not save number.');
        for (const group of [detail.members, detail.payment_status?.pending_members]) {
          const member = group?.find(m => m.id === row.id);
          if (member) Object.assign(member, { phone_number: phone, phone_numbers: numbers });
        }
        row.phone = phone;
        state.select(row, row.due > 0);
        editor.remove();
        if (modal.contains(list)) update();
      } catch (err) {
        error.textContent = err.message;
        save.disabled = cancel.disabled = false;
      }
    };
  }

  list.onchange = e => {
    if (e.target.type !== 'checkbox') return;
    state.select(state.rows[e.target.closest('.wa-entry').dataset.index], e.target.checked);
    update();
  };
  list.onclick = e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    const entry = e.target.closest('.wa-entry');
    const row = state.rows[entry.dataset.index];
    if (action === 'preview') state.previewId = row.id;
    else if (!row.phone) return editPhone(entry, row);
    else if (state.opened.has(row.id)) return sync(state.attempts.get(row.id));
    else return send(row);
    update();
  };
  el('Again').onclick = () => send(state.progress().preview);
  el('Next').onclick = () => {
    const { next } = state.progress();
    if (!next) return;
    if (state.opened.has(next.id)) return sync(state.attempts.get(next.id));
    else send(next);
  };
  message.oninput = () => { state.message = message.value; update(); };
  el('Reset').onclick = () => { message.value = state.template; message.oninput(); };
  modal.querySelectorAll('[data-insert]').forEach(button => button.onclick = () => {
    message.setRangeText(button.dataset.insert, message.selectionStart, message.selectionEnd, 'end');
    message.focus();
    message.oninput();
  });
  el('All').onclick = () => { state.selectAll(true); update(); };
  el('Clear').onclick = () => { state.selectAll(false); update(); };
  el('Summary').textContent = 'Loading history…';
  sync();
}
