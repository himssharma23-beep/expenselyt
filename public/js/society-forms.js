// Keep the existing inputs as the source of truth for editing and submission.
function openSocietyForm(kind, title, description, html) {
  openModal(title, html);
  const modal = document.getElementById('modalContent');
  modal.classList.add('sf', 'sf-' + kind);
  const body = modal.querySelector('.modal-body');
  const header = modal.querySelector('.modal-head');
  const icon = {
    reminders: 'M5 16a8 8 0 1 1 3 3l-5 2z',
    function: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M12 13v5 M9.5 15.5h5',
    contributor: 'M15 20v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 7v6 M16 10h6',
    expense: 'M5 3h14v18l-4-2-3 2-3-2-4 2z M9 8h6 M9 12h5',
    election: 'M3 12h18v9H3z M7 12l-2-4 10-5 4 9 M9 16h6',
    pdf: 'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4',
  }[kind] || 'M3 21h18 M5 21V8l7-5 7 5v13 M10 21v-7h4v7';
  header.insertAdjacentHTML('afterbegin', `<svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${icon}"/></svg>`);
  const subtitle = document.createElement('small');
  subtitle.textContent = description || '';
  header.querySelector('h3').append(subtitle);
  const close = header.querySelector('button[onclick="closeModal()"]');
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  const footer = body.querySelector(':scope > .fa');
  if (footer) {
    modal.append(footer);
    const submit = footer.querySelector('.btn-p');
    if (submit) footer.append(submit);
  }

  const field = id => body.querySelector('#' + id);
  function choice(select) {
    const group = document.createElement('div');
    group.className = select.id === 'functionEntryBank' ? 'sf-banks' : 'sf-segment';
    const label = select.closest('label');
    const caption = label.firstChild.textContent.trim();
    const wrap = document.createElement('div');
    wrap.className = 'fl full';
    label.replaceWith(wrap);
    if (select.id !== 'societyFunctionContributorType') wrap.append(caption);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', caption);
    wrap.append(select, group);
    select.hidden = true;
    const options = [...select.options];
    if (select.id === 'functionEntryBank') options.push(options.shift());
    for (const option of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = option.textContent;
      btn.value = option.value;
      btn.onclick = () => {
        select.value = btn.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      };
      group.append(btn);
    }
    const sync = () => Array.from(group.children).forEach(btn => btn.setAttribute('aria-pressed', String(btn.value === select.value)));
    select.addEventListener('change', sync);
    sync();
  }
  body.querySelectorAll('#societyFunctionStatus,#societyMemberType,#societyFunctionContributorType,#functionEntryBank,#societyPdfExpenseScope').forEach(choice);

  function presets(input, values, currency) {
    const bar = document.createElement('div');
    bar.className = 'sf-presets full';
    for (const value of values) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = currency ? fmtCur(value).replace(/\.00$/, '') : value;
      button.onclick = () => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      bar.append(button);
    }
    const update = () => Array.from(bar.children).forEach((b,i) => b.setAttribute('aria-pressed', String(input.value === String(values[i]))));
    input.addEventListener('input', update);
    update();
    input.closest('label').after(bar);
  }
  if (field('societyMemberDue')) presets(field('societyMemberDue'), [500,700,1000,1500], true);
  if (field('societyContributionAmount')) presets(field('societyContributionAmount'), [500,700,1000,1500], true);
  if (field('societyFunctionContributorAmount')) presets(field('societyFunctionContributorAmount'), [500,1100,2100,5100,11000], true);
  if (field('societyFunctionExpenseCategory')) presets(field('societyFunctionExpenseCategory'), ['Tent','Sound','Food & halwai','Decor','Printing','Other'], false);

  for (const input of body.querySelectorAll('input[type=file]')) {
    if (!input.closest('label')) continue;
    const drop = document.createElement('span');
    drop.className = 'sf-upload';
    const hint = document.createElement('span');
    const original = kind === 'import' ? 'Choose spreadsheet' : input.id === 'societyFunctionImage' ? 'Upload poster' : input.id === 'societyQrFile' ? 'Choose QR image' : 'Upload photo or PDF';
    hint.textContent = original;
    input.before(drop);
    drop.innerHTML = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/></svg>';
    drop.append(input, hint);
    input.addEventListener('change', () => {
      hint.textContent = input.files[0]?.name || original;
      drop.querySelector('img')?.remove();
      if (!input.files[0]?.type.startsWith('image/')) return;
      const reader = new FileReader();
      const file = input.files[0];
      reader.onload = () => {
        if (file !== input.files[0]) return;
        const img = new Image();
        img.alt = 'Selected image';
        img.src = reader.result;
        drop.prepend(img);
      };
      reader.readAsDataURL(file);
    });
  }
  if (kind === 'function') {
    const preview = () => {
      const date = new Date(field('societyFunctionDate').value + 'T12:00:00');
      field('sfDay').textContent = isNaN(date) ? '—' : date.getDate();
      field('sfMonth').textContent = isNaN(date) ? '' : date.toLocaleString('en', { month:'short' });
      field('sfName').textContent = field('societyFunctionName').value || 'Function name';
      field('sfStatus').textContent = field('societyFunctionStatus').selectedOptions[0]?.textContent || '';
      field('sfBudget').textContent = field('societyFunctionBudget').value ? fmtCur(Number(field('societyFunctionBudget').value)) : 'Not set';
    };
    body.addEventListener('input', preview);
    body.addEventListener('change', preview);
    preview();
  }
  if (kind === 'society') {
    const tabs = body.querySelectorAll('.sf-tabs button');
    const panels = body.querySelectorAll('.sf-settings');
    tabs.forEach((tab, index) => {
      tab.onclick = () => {
        tabs.forEach((button,i) => button.setAttribute('aria-pressed', String(i === index)));
        panels.forEach((panel,i) => panel.hidden = i !== index);
        body.scrollTop = 0;
      };
    });
    tabs[0].click();
  }
  if (kind === 'election') {
    const candidates = [...body.querySelectorAll('.society-election-candidate')];
    const filter = () => {
      const needle = field('sfCandidateQuery').value.toLowerCase().trim();
      candidates.forEach(c => {
        const row = c.closest('label');
        row.hidden = (!c.checked && field('sfHideInactive').checked && row.dataset.inactive === 'true') || !row.textContent.toLowerCase().includes(needle);
      });
      field('sfSelected').textContent = candidates.filter(c => c.checked).length + ' selected · min 2';
    };
    field('sfCandidateQuery').oninput = filter;
    body.addEventListener('change', filter);
    filter();
    body.querySelectorAll('[data-days]').forEach(button => button.onclick = () => {
      const start = field('societyElectionOpen');
      if (!start.value) start.value = todayStr();
      field('societyElectionClose').valueAsNumber = start.valueAsNumber + Number(button.dataset.days) * 86400000;
    });
  }
  if (kind === 'pdf') {
    const months = [...body.querySelectorAll('.society-pdf-matrix-month')];
    const summary = () => {
      const chosen = [...body.querySelectorAll('.sf-include input:checked')].map(input => input.nextElementSibling.textContent);
      if (field('societyPdfIncludeExpenses').checked) chosen.push(field('societyPdfExpenseScope').selectedOptions[0].textContent);
      field('sfPdfPreview').textContent = chosen.length ? 'Your PDF · ' + chosen.join(' · ') : 'Choose at least one section';
      field('sfMonthCount').textContent = months.filter(m => m.checked).length + ' of ' + months.length;
    };
    body.querySelectorAll('[data-period]').forEach(button => button.onclick = () => {
      const keys = months.map(m => m.value).sort().slice(-6);
      const period = button.dataset.period;
      months.forEach(m => m.checked = period === 'all' || (period === 'recent' && keys.includes(m.value)) || m.value.startsWith(period + '-'));
      summary();
    });
    body.addEventListener('change', summary);
    summary();
  }
}

function societyTagEditor(id, values, placeholder) {
  const tag = value => `<span class="sf-tag">${escHtml(value)}<input type="hidden" value="${escHtml(value)}"><button type="button" aria-label="Remove ${escHtml(value)}" onclick="this.parentElement.remove()">×</button></span>`;
  return `<div class="sf-tags" id="${id}">${values.map(tag).join('')}
    <span class="sf-draft"><input aria-label="${placeholder}" placeholder="${placeholder}" onkeydown="if(event.key==='Enter'){event.preventDefault();event.stopPropagation();this.nextElementSibling.click()}">
      <button type="button" onclick="addSocietyTag(this)">Add</button></span></div>`;
}

function addSocietyTag(button) {
  const draft = button.previousElementSibling;
  const list = button.closest('.sf-tags');
  const values = list.id === 'functionBanks' ? [draft.value.trim()] : parseSocietyMemberPhoneInput(draft.value);
  if (!values.length || !values[0]) return draft.focus();
  const container = document.createElement('div');
  container.innerHTML = societyTagEditor(list.id, values, '');
  list.lastElementChild.before(...container.querySelectorAll('.sf-tag'));
  draft.value = '';
  draft.focus();
}
