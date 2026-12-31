/* Manage categories redesign. Loads AFTER app.js and replaces only the manager / editor markup; all
   category state, API calls and the expense-form picker stay in app.js. */
(function () {
  'use strict';
  const root = window;
  if (typeof root.renderExpenseCategoryManagerHtml !== 'function') return;

  const esc = (v) => escHtml(v == null ? '' : String(v));
  const arg = (v) => esc(JSON.stringify(String(v ?? '')));
  const ctx = { q: '', filter: 'all', focusKey: '' };
  const PALETTE = [
    ['#E3F1E8', '#1B5E3F'], ['#F1E6F5', '#7A3F8F'], ['#E4EBFA', '#2F4FA3'], ['#FBE9E2', '#A2472B'],
    ['#FFF3D9', '#8A5A06'], ['#E1F3F1', '#1F6E64'], ['#FCE7EE', '#A23560'], ['#ECEFF3', '#46505E'],
  ];
  const ICON = {
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>',
    del: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  };
  function tone(name) {
    let h = 0;
    const s = String(name || '').toLowerCase();
    for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function iconOf(cat) {
    const icon = String(cat?.icon || '').trim();
    if (icon && icon !== '📦') return icon;
    try { return suggestExpenseCategoryIcon(cat?.name || '') || '📦'; } catch (_e) { return '📦'; }
  }
  const lib = () => (Array.isArray(_expenseCategoryLibrary) ? _expenseCategoryLibrary : []);
  const isMine = (c) => !c.is_global;

  /* ------------------------------------------------------------------ editor */
  root.renderExpenseCategoryEditorIconOptions = function (name = '', currentIcon = '') {
    const selected = String(currentIcon || '').trim();
    return expenseCategoryEditorIconOptions(name, currentIcon).map((icon) =>
      `<button type="button" class="ctx-icopt ${selected === icon ? 'is-on' : ''}" onclick='selectExpenseCategoryEditorIcon(${JSON.stringify(String(icon)).replace(/'/g, '&#39;')})' title="Use ${esc(icon)}" aria-label="Use icon ${esc(icon)}">${esc(icon)}</button>`).join('');
  };

  root.renderExpenseCategoryEditor = function (editor, category = null, subcategory = null) {
    if (!editor) return '';
    const isSub = editor.type.includes('subcategory');
    const adding = editor.type.endsWith('add');
    const title = adding ? (isSub ? 'New subcategory' : 'New category') : (isSub ? 'Rename subcategory' : 'Edit category');
    const where = isSub && category ? ` in <b>${esc(category.name)}</b>` : '';
    const currentIcon = String(editor.icon || suggestExpenseCategoryIcon(editor.name || '')).trim() || '📦';
    const keys = "if(event.key==='Enter'){event.preventDefault();saveExpenseCategoryEditor()}else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelExpenseCategoryEditor()}";
    return `
      <div class="ctx-ed ${isSub ? 'is-sub' : ''}">
        <div class="ctx-ed-h">${title}${where}</div>
        <div class="ctx-ed-row">
          ${isSub ? '' : `<span class="ctx-ed-prev" id="expenseCategoryEditorIconPreview" aria-hidden="true">${esc(currentIcon)}</span>`}
          <input class="ctx-in" id="expenseCategoryEditorName" value="${esc(editor.name || '')}" maxlength="80" placeholder="${isSub ? 'e.g. Lunch' : 'e.g. Food'}" oninput="expenseCategoryEditorNameChanged(this.value)" onkeydown="${keys}" aria-label="${isSub ? 'Subcategory name' : 'Category name'}" autocomplete="off">
          ${isSub ? '' : `<input class="ctx-in ctx-in-ic" id="expenseCategoryEditorIcon" value="${esc(currentIcon)}" maxlength="12" oninput="expenseCategoryEditorIconChanged(this.value)" onkeydown="${keys}" aria-label="Icon" title="Type or paste any emoji">`}
          <button type="button" class="ctx-btn p" onclick="saveExpenseCategoryEditor()">${adding ? 'Add' : 'Save'}</button>
          <button type="button" class="ctx-btn" onclick="cancelExpenseCategoryEditor()">Cancel</button>
        </div>
        ${isSub ? '' : `<div class="ctx-icons" id="expenseCategoryEditorIconOptions">${root.renderExpenseCategoryEditorIconOptions(editor.name || '', currentIcon)}</div>`}
        ${editor.error ? `<div class="ctx-err" role="alert">${esc(editor.error)}</div>` : ''}
        ${subcategory ? `<div class="ctx-ed-note">Renaming <b>${esc(subcategory.name)}</b></div>` : ''}
      </div>`;
  };

  /* ------------------------------------------------------------------ manager */
  function card(category, editor) {
    const key = String(category.id);
    const subs = Array.isArray(category.subcategories) ? category.subcategories : [];
    const expanded = String(_expenseCategoryPickerState.expanded || '') === key;
    const catEditor = editor && editor.type === 'category-edit' && String(editor.categoryId) === key ? root.renderExpenseCategoryEditor(editor, category) : '';
    const subAdd = editor && editor.type === 'subcategory-add' && String(editor.categoryId) === key ? root.renderExpenseCategoryEditor(editor, category) : '';
    const [bg, fg] = tone(category.name);
    const hay = [category.name, ...subs.map((s) => s.name)].join(' ').toLowerCase();
    const mine = isMine(category);
    const mineSubs = subs.filter((s) => !s.is_global).length;
    const meta = [
      subs.length ? `${subs.length} ${subs.length === 1 ? 'subcategory' : 'subcategories'}` : 'No subcategories',
      !mine && mineSubs ? `${mineSubs} yours` : '',
    ].filter(Boolean).join(' · ');
    const shown = subs.slice(0, 4);
    return `
      <div class="ctx-card ${expanded || catEditor || subAdd ? 'is-open' : ''}" data-hay="${esc(hay)}" data-kind="${mine ? 'mine' : 'default'}" data-id="${esc(key)}">
        <div class="ctx-row">
          <span class="ctx-ic" style="background:${bg};color:${fg}" aria-hidden="true">${esc(iconOf(category))}</span>
          <button type="button" class="ctx-main" onclick='toggleExpenseCategoryExpanded(${arg(key)})' aria-expanded="${expanded}" aria-label="${esc(category.name)}, ${esc(meta)}">
            <span class="ctx-name"><b>${esc(category.name)}</b><span class="ctx-badge ${mine ? 'mine' : ''}">${mine ? 'Yours' : 'Default'}</span></span>
            <small>${esc(meta)}</small>
          </button>
          <div class="ctx-acts">
            ${category.can_add_subcategories ? `<button type="button" class="ctx-ib" title="Add subcategory" aria-label="Add subcategory to ${esc(category.name)}" onclick='beginAddExpenseSubcategory(${arg(key)})'>${ICON.plus}</button>` : ''}
            ${category.can_edit ? `<button type="button" class="ctx-ib" title="Edit category" aria-label="Edit ${esc(category.name)}" onclick='beginEditExpenseCategory(${arg(key)})'>${ICON.edit}</button>` : ''}
            ${category.can_delete ? `<button type="button" class="ctx-ib d" title="Delete category" aria-label="Delete ${esc(category.name)}" onclick='removeExpenseCategory(${arg(key)})'>${ICON.del}</button>` : ''}
            <button type="button" class="ctx-ib ctx-chev ${expanded ? 'is-up' : ''}" title="${expanded ? 'Collapse' : 'Show subcategories'}" aria-label="${expanded ? 'Collapse' : 'Expand'} ${esc(category.name)}" onclick='toggleExpenseCategoryExpanded(${arg(key)})'>${ICON.down}</button>
          </div>
        </div>
        ${catEditor}
        ${expanded ? `
          <div class="ctx-subs">
            ${subs.map((sub) => {
              const editing = editor && editor.type === 'subcategory-edit' && Number(editor.subcategoryId) === Number(sub.id);
              if (editing) return `<div class="ctx-subed">${root.renderExpenseCategoryEditor(editor, category, sub)}</div>`;
              return `<span class="ctx-sub ${sub.is_global ? '' : 'mine'}" data-hay="${esc(String(sub.name).toLowerCase())}">
                <span class="ctx-sub-n">${esc(sub.name)}</span>${sub.is_global ? '' : '<i class="ctx-dot" title="Yours"></i>'}
                ${sub.can_edit ? `<button type="button" class="ctx-mini" title="Rename" aria-label="Rename ${esc(sub.name)}" onclick="beginEditExpenseSubcategory(${Number(category.id)}, ${Number(sub.id)})">${ICON.edit}</button>` : ''}
                ${sub.can_delete ? `<button type="button" class="ctx-mini d" title="Delete" aria-label="Delete ${esc(sub.name)}" onclick="removeExpenseSubcategory(${Number(sub.id)})">${ICON.del}</button>` : ''}
              </span>`;
            }).join('')}
            ${!subs.length && !subAdd ? '<span class="ctx-nosub">No subcategories yet.</span>' : ''}
            ${category.can_add_subcategories && !subAdd ? `<button type="button" class="ctx-subadd" onclick='beginAddExpenseSubcategory(${arg(key)})'>${ICON.plus}Add subcategory</button>` : ''}
          </div>
          ${subAdd}` : (subs.length ? `
          <div class="ctx-chips">${shown.map((s) => `<span class="${s.is_global ? '' : 'mine'}">${esc(s.name)}</span>`).join('')}${subs.length > shown.length ? `<button type="button" class="ctx-more" onclick='toggleExpenseCategoryExpanded(${arg(key)})'>+${subs.length - shown.length} more</button>` : ''}</div>` : '')}
      </div>`;
  }

  root.renderExpenseCategoryManagerHtml = function (standalone = false) {
    const editor = _expenseCategoryPickerState.editor;
    const all = lib();
    const mineCount = all.filter(isMine).length;
    const subCount = all.reduce((n, c) => n + (c.subcategories?.length || 0), 0);
    const seg = (key, label, n) => `<button type="button" class="${ctx.filter === key ? 'is-on' : ''}" onclick="ctxCatFilter('${key}')" aria-pressed="${ctx.filter === key}">${label} <span>${n}</span></button>`;
    const list = ctx.filter === 'mine' ? all.filter(isMine) : ctx.filter === 'default' ? all.filter((c) => !isMine(c)) : all;
    return `
      <div class="ctx ${standalone ? 'is-standalone' : ''}">
        <div class="ctx-bar">
          <label class="ctx-search">${ICON.search}<input id="ctxCatSearch" type="search" value="${esc(ctx.q)}" placeholder="Search categories & subcategories" oninput="ctxCatSearch(this.value)" aria-label="Search categories" autocomplete="off"></label>
          <div class="ctx-seg" role="group" aria-label="Show">${seg('all', 'All', all.length)}${seg('default', 'Default', all.length - mineCount)}${seg('mine', 'Yours', mineCount)}</div>
          <button type="button" class="ctx-btn p ctx-addbtn" onclick="beginAddExpenseCategory()">${ICON.plus}Add category</button>
          ${standalone ? '' : '<button type="button" class="ctx-btn" onclick="toggleExpenseCategoryManager()">Back</button>'}
        </div>
        <div class="ctx-sum"><span><b>${all.length}</b> categories</span><span><b>${subCount}</b> subcategories</span><span><b>${mineCount}</b> yours</span><em>Defaults are shared with everyone · yours are private</em></div>
        ${editor && editor.type === 'category-add' ? `<div class="ctx-addwrap">${root.renderExpenseCategoryEditor(editor)}</div>` : ''}
        <div class="expense-cat-list ctx-grid">
          ${list.map((c) => card(c, editor)).join('')}
        </div>
        <div class="ctx-none" ${list.length ? 'hidden' : ''}>${ctx.filter === 'mine' && !mineCount ? 'You have no custom categories yet. <button type="button" class="ctx-link" onclick="beginAddExpenseCategory()">Add one</button>' : 'No categories match your search.'}</div>
      </div>`;
  };

  /* ------------------------------------------------------------------ search / filter (no re-render while typing) */
  function applySearch() {
    const wrap = document.querySelector('.ctx');
    if (!wrap) return;
    const q = ctx.q.trim().toLowerCase();
    let visible = 0;
    wrap.querySelectorAll('.ctx-card').forEach((el) => {
      const hit = !q || String(el.dataset.hay || '').includes(q) || el.classList.contains('is-open') && !!el.querySelector('.ctx-ed');
      el.hidden = !hit;
      if (hit) visible += 1;
      el.querySelectorAll('.ctx-sub').forEach((s) => s.classList.toggle('is-hit', !!q && String(s.dataset.hay || '').includes(q)));
    });
    const none = wrap.querySelector('.ctx-none');
    if (none) none.hidden = visible > 0;
  }
  root.ctxCatSearch = function (value) {
    ctx.q = String(value || '');
    applySearch();
  };
  root.ctxCatFilter = function (key) {
    ctx.filter = ['mine', 'default'].includes(key) ? key : 'all';
    renderExpenseCategoryPanel();
  };

  const origRender = root.renderExpenseCategoryPanel;
  root.renderExpenseCategoryPanel = function () {
    const active = document.activeElement;
    const searchFocused = active && active.id === 'ctxCatSearch';
    origRender();
    if (!_expenseCategoryPickerState.manage) return;
    applySearch();
    const editor = _expenseCategoryPickerState.editor;
    const key = editor ? `${editor.type}:${editor.categoryId || ''}:${editor.subcategoryId || ''}` : '';
    if (key && key !== ctx.focusKey) {
      const input = document.getElementById('expenseCategoryEditorName');
      if (input) { input.focus({ preventScroll: false }); input.setSelectionRange?.(input.value.length, input.value.length); }
    } else if (searchFocused) {
      const s = document.getElementById('ctxCatSearch');
      if (s) { s.focus({ preventScroll: true }); s.setSelectionRange?.(s.value.length, s.value.length); }
    }
    ctx.focusKey = key;
  };

  const origShow = root.showExpenseCategoriesManager;
  root.showExpenseCategoriesManager = function () {
    ctx.q = '';
    ctx.filter = 'all';
    ctx.focusKey = '';
    const p = origShow.apply(this, arguments);
    document.getElementById('modalContent')?.classList.add('ctx-modal');
    return p;
  };

  /* ------------------------------------------------------------------ styled confirms */
  const ask = (msg, title, ok) => (typeof confirmDialog === 'function'
    ? confirmDialog(esc(msg), { title, icon: '🗑', tone: 'danger', confirmText: ok, cancelText: 'Cancel' })
    : Promise.resolve(window.confirm(msg)));
  function apply(data) {
    _expenseCategories = (data?.categories || []).filter(Boolean);
    _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
  }
  root.removeExpenseCategory = async function (categoryId) {
    const cat = lib().find((c) => String(c.id) === String(categoryId));
    const n = cat?.subcategories?.length || 0;
    if (!(await ask(`Delete “${cat?.name || 'this category'}”${n ? ` and its ${n} subcategor${n === 1 ? 'y' : 'ies'}` : ''}? Existing expenses keep their text.`, 'Delete category?', 'Delete'))) return;
    const selected = String(_expenseCategoryPickerState.category || '').trim().toLowerCase();
    try {
      const data = await api(`/api/expenses/categories/${categoryId}`, { method: 'DELETE' });
      if (data && data.success === false) throw new Error(data.error || 'Could not delete category');
      apply(data);
      const still = lib().some((c) => Number(c.id) === Number(categoryId) || String(c.name || '').trim().toLowerCase() === selected);
      if (selected && !still) clearExpenseCategorySelection();
      toast('Category deleted', 'success');
      renderExpenseCategoryPanel();
    } catch (err) {
      toast(err.message || 'Could not delete category', 'error');
    }
  };
  root.removeExpenseSubcategory = async function (subcategoryId) {
    const sub = lib().flatMap((c) => c.subcategories || []).find((s) => Number(s.id) === Number(subcategoryId));
    if (!(await ask(`Delete subcategory “${sub?.name || ''}”?`, 'Delete subcategory?', 'Delete'))) return;
    try {
      const data = await api(`/api/expenses/subcategories/${subcategoryId}`, { method: 'DELETE' });
      if (data && data.success === false) throw new Error(data.error || 'Could not delete subcategory');
      apply(data);
      if (String(_expenseCategoryPickerState.subcategory || '').trim()) _expenseCategoryPickerState.subcategory = '';
      toast('Subcategory deleted', 'success');
      renderExpenseCategoryPanel();
    } catch (err) {
      toast(err.message || 'Could not delete subcategory', 'error');
    }
  };
}());
